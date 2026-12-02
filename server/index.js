/**
 * Chat Slimmer — SillyTavern 服务端插件 v1.3.0
 * 扫描 / 分析 / 清理聊天记录中的膨胀冗余字段，并管理 chat 备份与 .pre-slim.bak。
 * 授权：所有文件操作被限制在 SillyTavern/data 目录内。
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const DATA_DIR = path.join(ROOT, 'data');
const VERSION = '1.3.0';

export const info = {
    id: 'chat-slimmer',
    name: 'Chat Slimmer',
    description: '扫描、分析并按需清理 SillyTavern 聊天 JSONL 字段，校验正文并管理聊天备份。',
};

/* ─────────────────────────── 规则 ─────────────────────────── */

export const DEFAULT_RULES = {
    lwbSnapHistory: true,      // 默认清理旧快照，保留最近 N 个
    lwbSnapKeep: 2,
    catgodOracleHistory: true, // 默认清理旧上下文，保留最近 N 条
    catgodOracleKeep: 3,
    hashSheets: false,         // 历史表格数据；默认不清理
    tableEditMatches: false,   // 表格编辑状态；默认不清理
    acuOriginalContent: false, // 保留 ACU 优化前原文，需手动开启清理
    trimSwipeInfo: false,      // 保留各 swipe 元数据及索引对齐
    dropEmptyDuplicate: false, // 删空消息 / 完全重复消息
};

export const RULES_META = [
    { key: 'lwbSnapHistory', label: 'LWB_SNAP 历史世界书快照', note: '减少后会丢失较早楼层的变量/规则回滚点；默认清理旧快照', risk: 'medium' },
    { key: 'catgodOracleHistory', label: 'catgod_oracle 历史生成上下文', note: '删除后无法回看较早回复当时的上下文；默认清理旧上下文', risk: 'medium' },
    { key: 'hashSheets', label: 'hash_sheets 历史表格数据', note: '可能保存表格历史；默认不清理', risk: 'medium' },
    { key: 'tableEditMatches', label: 'tableEditMatches 编辑匹配状态', note: '扩展使用的匹配状态；默认不清理', risk: 'low' },
    { key: 'acuOriginalContent', label: '_acu_original_content 原文备份', note: '删除后无法撤销相应历史正文优化；默认保留', risk: 'medium' },
    { key: 'trimSwipeInfo', label: 'swipe_info 非当前版本元数据', note: '保留数组索引，只清理非当前版本内容；默认关闭', risk: 'medium' },
    { key: 'dropEmptyDuplicate', label: '空消息 / 完全重复消息', note: '正文为空的占位与被前一条完全相同的消息', risk: 'medium' },
];

const activeFiles = new Set();
const deletingFiles = new Set();

function lockKey(p) {
    const resolved = path.resolve(p);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isPathWithin(parent, child) {
    const relative = path.relative(path.resolve(parent), path.resolve(child));
    return relative !== '' && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

/* ─────────────────────────── 工具 ─────────────────────────── */

function isUnderData(p) {
    const r = path.resolve(p);
    const d = path.resolve(DATA_DIR);
    return r === d || r.startsWith(d + path.sep);
}

function guard(p) {
    if (typeof p !== 'string' || !p) throw new Error('缺少 file 参数');
    const abs = path.resolve(p);
    if (!isUnderData(abs)) throw new Error('路径越界：只允许操作 SillyTavern/data 下的文件');
    if (!abs.toLowerCase().endsWith('.jsonl')) throw new Error('只处理 .jsonl 聊天文件');
    return abs;
}

async function guardChatFile(p) {
    const abs = guard(p);
    let st;
    try { st = await fsp.lstat(abs); } catch { throw new Error('聊天文件不存在'); }
    if (!st.isFile() || st.isSymbolicLink()) throw new Error('目标不是普通聊天文件');

    const users = await listUserDirs();
    for (const user of users) {
        if (!user.chatsDir) continue;
        const chatsRoot = path.resolve(user.chatsDir);
        if (!isPathWithin(chatsRoot, abs)) continue;
        // Check the resolved path as well, so a junction/symlink cannot point outside chats.
        let realData, realRoot, realFile;
        try {
            realData = await fsp.realpath(DATA_DIR);
            realRoot = await fsp.realpath(chatsRoot);
            realFile = await fsp.realpath(abs);
        } catch {
            continue;
        }
        // The resolved chat root must remain inside data and still be a chats directory.
        if (isPathWithin(realData, realRoot)
            && path.basename(realRoot).toLowerCase() === 'chats'
            && isPathWithin(realRoot, realFile)
            && path.extname(abs).toLowerCase() === '.jsonl') {
            return abs;
        }
    }
    throw new Error('只允许删除 data/*/chats/ 下的 .jsonl 聊天记录');
}

const mb = (n) => Math.round((n / 1048576) * 100) / 100;

function dump(o) {
    return JSON.stringify(o);
}

async function* iterLines(file) {
    const stream = fs.createReadStream(file, { encoding: 'utf8', highWaterMark: 1 << 20 });
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    try {
        for await (const line of rl) yield line;
    } finally {
        rl.close();
        stream.destroy();
    }
}

async function exists(p) {
    try { await fsp.access(p); return true; } catch { return false; }
}

async function listUserDirs() {
    const out = [];
    let entries = [];
    try { entries = await fsp.readdir(DATA_DIR, { withFileTypes: true }); } catch { return out; }
    for (const e of entries) {
        if (!e.isDirectory() || e.name.startsWith('_')) continue;
        const base = path.join(DATA_DIR, e.name);
        const chats = path.join(base, 'chats');
        const backups = path.join(base, 'backups');
        out.push({
            user: e.name,
            chatsDir: (await exists(chats)) ? chats : null,
            backupsDir: (await exists(backups)) ? backups : null,
        });
    }
    return out;
}

async function walkExt(dir, ext) {
    const out = [];
    if (!dir) return out;
    async function walk(d) {
        let entries = [];
        try { entries = await fsp.readdir(d, { withFileTypes: true }); } catch { return; }
        for (const e of entries) {
            const p = path.join(d, e.name);
            if (e.isDirectory()) await walk(p);
            else if (e.isFile() && e.name.endsWith(ext)) {
                const st = await fsp.stat(p);
                out.push({ path: p, size: st.size, mtime: st.mtimeMs });
            }
        }
    }
    await walk(dir);
    return out;
}

/* ─────────────────────────── 分析 ─────────────────────────── */

async function analyzeFile(file, rules = DEFAULT_RULES) {
    const st = await fsp.stat(file);
    const fields = new Map();
    const metaKeys = new Map();
    let rows = 0, badRows = 0, mesBytes = 0, oracleRows = 0;
    let lwbNumericEntries = 0, lwbTotalEntries = 0;
    let swipeTrimBytes = 0;
    const add = (m, k, v) => m.set(k, (m.get(k) || 0) + v);

    for await (const line of iterLines(file)) {
        rows++;
        let o;
        try { o = JSON.parse(line); } catch { badRows++; continue; }
        if (rows === 1 && o && o.chat_metadata) {
            for (const [k, v] of Object.entries(o.chat_metadata)) {
                add(metaKeys, k, Buffer.byteLength(JSON.stringify(v) ?? ''));
            }
            const snap = o.chat_metadata.LWB_SNAP;
            if (snap && typeof snap === 'object') {
                const keys = Object.keys(snap);
                lwbTotalEntries = keys.length;
                lwbNumericEntries = keys.filter((k) => /^\d+$/.test(k)).length;
            }
            continue;
        }
        for (const [k, v] of Object.entries(o)) {
            const sz = Buffer.byteLength(JSON.stringify(v) ?? '');
            add(fields, k, sz);
            if (k === 'mes') mesBytes += sz;
        }
        if (o.extra && typeof o.extra === 'object') {
            for (const [k, v] of Object.entries(o.extra)) {
                add(fields, 'extra.' + k, Buffer.byteLength(JSON.stringify(v) ?? ''));
            }
            if (o.extra.catgod_oracle) oracleRows++;
        }
        if (Array.isArray(o.swipe_info) && o.swipe_info.length > 1) {
            const totalSz = Buffer.byteLength(JSON.stringify(o.swipe_info) ?? '');
            const sid = Number.isInteger(o.swipe_id) ? o.swipe_id : 0;
            const keepSz = (sid >= 0 && sid < o.swipe_info.length)
                ? Buffer.byteLength(JSON.stringify(o.swipe_info[sid]) ?? '')
                : 0;
            swipeTrimBytes += Math.max(0, totalSz - keepSz);
        }
    }

    const top = (m, n = 12) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n)
        .map(([k, v]) => ({ key: k, mb: mb(v) }));

    const lwbKeep = Math.max(0, Number(rules.lwbSnapKeep ?? 2));
    const oracleKeep = Math.max(0, Number(rules.catgodOracleKeep ?? 3));
    const lwbBytes = metaKeys.get('LWB_SNAP') || 0;
    const oracleBytes = fields.get('extra.catgod_oracle') || 0;

    let reclaim = 0;
    if (rules.lwbSnapHistory && lwbNumericEntries > lwbKeep) {
        reclaim += lwbBytes * (1 - lwbKeep / Math.max(lwbNumericEntries, 1));
    }
    if (rules.catgodOracleHistory && oracleRows > oracleKeep) {
        reclaim += oracleBytes * (1 - oracleKeep / Math.max(oracleRows, 1));
    }
    if (rules.hashSheets) reclaim += (fields.get('hash_sheets') || 0);
    if (rules.tableEditMatches) reclaim += (fields.get('tableEditMatches') || 0);
    if (rules.acuOriginalContent) reclaim += (fields.get('extra._acu_original_content') || 0);
    if (rules.trimSwipeInfo) reclaim += swipeTrimBytes;

    return {
        path: file,
        name: path.basename(file),
        sizeMB: mb(st.size),
        mtime: st.mtimeMs,
        rows, badRows, mesMB: mb(mesBytes),
        lwbEntries: lwbTotalEntries, lwbNumericEntries, oracleRows,
        topMeta: top(metaKeys), topFields: top(fields),
        reclaimMB: mb(reclaim),
        afterMB: mb(Math.max(0, st.size - reclaim)),
    };
}

/* ─────────────────────────── 清理 ─────────────────────────── */

async function slimFile(file, rules, { overwrite = false, backup = true, verify = true } = {}) {
    const key = lockKey(file);
    if (activeFiles.has(key) || deletingFiles.has(key)) {
        const err = new Error('该文件正在清理或删除中，请稍后再试');
        err.statusCode = 409;
        throw err;
    }
    activeFiles.add(key);

    const t0 = Date.now();
    const tmp = `${file}.${process.pid}.${Date.now()}.slimtmp`;
    let ws = null;

    try {
        const st = await fsp.stat(file);
        const srcSize = st.size;

        // pass 0：定位需要保留的 catgod_oracle 行（最后 N 个）
        const oracleRows = [];
        if (rules.catgodOracleHistory) {
            let i = 0;
            for await (const line of iterLines(file)) {
                if (i > 0) {
                    try {
                        const row = JSON.parse(line);
                        if (row?.extra && Object.prototype.hasOwnProperty.call(row.extra, 'catgod_oracle')) oracleRows.push(i);
                    } catch { /* malformed lines are preserved by the rewrite pass */ }
                }
                i++;
            }
        }
        const requestedOracleKeep = Number(rules.catgodOracleKeep ?? 3);
        const oracleKeep = Number.isFinite(requestedOracleKeep) ? Math.max(0, Math.floor(requestedOracleKeep)) : 3;
        const keepOracle = new Set(oracleKeep === 0 ? [] : oracleRows.slice(-oracleKeep));

        ws = fs.createWriteStream(tmp, { encoding: 'utf8' });
        const write = (s) => new Promise((res, rej) => {
            const onErr = (e) => rej(e);
            ws.once('error', onErr);
            const ok = ws.write(s);
            if (ok) { ws.removeListener('error', onErr); res(); }
            else ws.once('drain', () => { ws.removeListener('error', onErr); res(); });
        });

        const beforeMesHash = crypto.createHash('sha256');
        const afterMesHash = crypto.createHash('sha256');
        const removed = { lwbSnap: 0, catgodOracle: 0, hashSheets: 0, tableEditMatches: 0, acuOriginalContent: 0, swipeInfo: 0, emptyDup: 0 };
        let rows = 0, msgs = 0;
        let prevKey = null;

        for await (const line of iterLines(file)) {
            const i = rows++;
            let o;
            try { o = JSON.parse(line); } catch { await write(line + '\n'); continue; }

            if (i === 0 && o && o.chat_metadata) {
                const md = o.chat_metadata;
                const snap = md.LWB_SNAP;
                if (rules.lwbSnapHistory && snap && typeof snap === 'object') {
                    const idx = Object.keys(snap).filter((k) => /^\d+$/.test(k)).sort((a, b) => Number(a) - Number(b));
                    const keep = Math.max(0, Number(rules.lwbSnapKeep ?? 2));
                    const drop = idx.slice(0, Math.max(0, idx.length - keep));
                    for (const k of drop) delete snap[k];
                    removed.lwbSnap = drop.length;
                }
                await write(dump(o) + '\n');
                continue;
            }

            // 空 / 重复消息（先跳过被删条目，再做正文哈希，确保其余条目逐字一致）
            if (rules.dropEmptyDuplicate) {
                const mes = typeof o.mes === 'string' ? o.mes : '';
                const key = (o.is_user ? 'u:' : 'a:') + crypto.createHash('md5').update(mes).digest('hex');
                if (!mes.trim() || key === prevKey) { removed.emptyDup++; continue; }
                prevKey = key;
            }

            if (verify && typeof o.mes === 'string') beforeMesHash.update(o.mes);

            for (const k of ['hash_sheets', 'tableEditMatches']) {
                if (rules[k === 'hash_sheets' ? 'hashSheets' : 'tableEditMatches'] && k in o) {
                    delete o[k];
                    if (k === 'hash_sheets') removed.hashSheets++; else removed.tableEditMatches++;
                }
            }

            if (o.extra && typeof o.extra === 'object') {
                if (rules.acuOriginalContent && '_acu_original_content' in o.extra) {
                    delete o.extra._acu_original_content;
                    removed.acuOriginalContent++;
                }
                if (rules.catgodOracleHistory && 'catgod_oracle' in o.extra && !keepOracle.has(i)) {
                    delete o.extra.catgod_oracle;
                    removed.catgodOracle++;
                }
            }

            if (rules.trimSwipeInfo && Array.isArray(o.swipe_info) && o.swipe_info.length > 1) {
                const sid = Number.isInteger(o.swipe_id) ? o.swipe_id : 0;
                if (sid >= 0 && sid < o.swipe_info.length) {
                    // Keep indices aligned with swipes and swipe_id; remove content without shifting slots.
                    for (let swipeIndex = 0; swipeIndex < o.swipe_info.length; swipeIndex++) {
                        if (swipeIndex !== sid && o.swipe_info[swipeIndex] != null) {
                            o.swipe_info[swipeIndex] = null;
                            removed.swipeInfo++;
                        }
                    }
                }
            }

            if (verify && typeof o.mes === 'string') afterMesHash.update(o.mes);
            msgs++;
            await write(dump(o) + '\n');
        }

        await new Promise((res, rej) => ws.end((err) => (err ? rej(err) : res())));
        ws = null;

        const outSize = (await fsp.stat(tmp)).size;
        const verifyOk = verify ? beforeMesHash.digest('hex') === afterMesHash.digest('hex') : null;

        if (!Object.values(removed).some((value) => Number(value) > 0)) {
            return {
                ok: true, skipped: true, reason: 'no_changes', file,
                beforeMB: mb(srcSize), afterMB: mb(srcSize), savedMB: 0, ratio: 0,
                rows, msgs, removed, verifyOk,
                elapsedMs: Date.now() - t0,
            };
        }

        if (verify && verifyOk === false) {
            throw new Error('正文 SHA-256 校验不一致，已中止落盘并保留原文件');
        }

        // 落盘
        let target = file;
        if (!overwrite) {
            const sourceName = path.basename(file).replace(/\.jsonl$/i, '');
            const marker = '【已瘦身】 ';
            // Normalize legacy and already-cleaned names to one base name.
            const baseName = sourceName
                .replace(/^【已瘦身】\s*/u, '')
                .replace(/\.slim$/i, '')
                .replace(/（瘦身(?:\d+)?）$/u, '')
                .replace(/（再次清理）$/u, '');

            // Always make a new output; never delete an earlier result or the input.
            let suffix = 1;
            do {
                const versionTag = suffix === 1 ? '（瘦身）' : '（瘦身' + suffix + '）';
                target = path.join(path.dirname(file), marker + baseName + versionTag + '.jsonl');
                suffix++;
            } while (path.resolve(target) === path.resolve(file) || await exists(target));
            await fsp.rename(tmp, target);
        } else {
            let backupTemp = null;
            let backupOld = null;
            const bak = file.replace(/\.jsonl$/i, '') + '.pre-slim.bak';
            if (backup) {
                backupTemp = bak + '.' + process.pid + '.' + Date.now() + '.tmp';
                backupOld = bak + '.' + process.pid + '.' + Date.now() + '.old';
                await fsp.copyFile(file, backupTemp);
                try {
                    if (await exists(bak)) await fsp.rename(bak, backupOld);
                    await fsp.rename(backupTemp, bak);
                    if (await exists(backupOld)) await fsp.rm(backupOld, { force: true });
                } catch (error) {
                    if (await exists(backupOld) && !(await exists(bak))) await fsp.rename(backupOld, bak).catch(() => {});
                    throw error;
                } finally {
                    if (backupTemp && await exists(backupTemp)) await fsp.rm(backupTemp, { force: true }).catch(() => {});
                }
            }
            const oldFile = file + '.' + process.pid + '.' + Date.now() + '.oldtmp';
            await fsp.rename(file, oldFile);
            try {
                await fsp.rename(tmp, file);
            } catch (error) {
                if (await exists(oldFile) && !(await exists(file))) await fsp.rename(oldFile, file).catch(() => {});
                throw error;
            }
            await fsp.rm(oldFile, { force: true }).catch(() => {});
            target = file;
        }

        return {
            ok: true,
            file: target,
            source: file,
            overwritten: overwrite,
            beforeMB: mb(srcSize),
            afterMB: mb(outSize),
            savedMB: mb(srcSize - outSize),
            ratio: srcSize ? Math.round((1 - outSize / srcSize) * 1000) / 10 : 0,
            rows, msgs, removed, verifyOk,
            elapsedMs: Date.now() - t0,
        };
    } finally {
        if (ws) { try { ws.destroy(); } catch {} }
        if (await exists(tmp)) { try { await fsp.rm(tmp, { force: true }); } catch {} }
        activeFiles.delete(key);
    }
}

/* Backup recovery always creates a new chat; original snapshots stay untouched. */
async function recoverySource(file, req) {
    const abs = guard(file);
    const stat = await fsp.lstat(abs);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('请选择普通 JSONL 自动备份文件');
    const realData = await fsp.realpath(DATA_DIR);
    const realFile = await fsp.realpath(abs);
    for (const user of await listUserDirs()) {
        if (!user.backupsDir || !isPathWithin(user.backupsDir, abs)) continue;
        const root = await fsp.realpath(user.backupsDir);
        if (!isPathWithin(realData, root) || !isPathWithin(root, realFile)) continue;
        if (req.user?.directories?.backups && lockKey(req.user.directories.backups) !== lockKey(user.backupsDir)) {
            throw new Error('请选择当前登录用户的备份');
        }
        return { file: abs, user, stat };
    }
    throw new Error('请选择 data/<用户>/backups/ 内的 JSONL 自动备份');
}

async function previewBackup(file) {
    const handle = await fsp.open(file, 'r');
    try {
        const stat = await handle.stat();
        const length = Math.min(stat.size, 256 * 1024);
        const buf = Buffer.alloc(length);
        const { bytesRead } = await handle.read(buf, 0, length, stat.size - length);
        const lines = buf.subarray(0, bytesRead).toString('utf8').split(/\r?\n/);
        if (stat.size > length) lines.shift(); // Discard a potentially incomplete first row.
        const messages = [];
        for (const line of lines) {
            try {
                const row = JSON.parse(line);
                if (typeof row?.mes !== 'string') continue;
                messages.push({ name: String(row.name || ''), isUser: !!row.is_user,
                    date: String(row.send_date || ''), text: row.mes.slice(-1200) });
            } catch { /* Full validation happens before recovery is published. */ }
        }
        return { messages: messages.slice(-8), tailOnly: stat.size > length, mb: mb(stat.size) };
    } finally { await handle.close(); }
}

async function validateRecovery(file) {
    let rows = 0, messages = 0;
    for await (const line of iterLines(file)) {
        if (!line.trim()) continue;
        let row;
        try { row = JSON.parse(line.replace(/^\uFEFF/, '')); }
        catch { throw new Error(`备份第 ${rows + 1} 行 JSON 损坏，恢复已中止`); }
        if (rows === 0) {
            if (!row || typeof row !== 'object' || !row.chat_metadata || typeof row.chat_metadata !== 'object' || Array.isArray(row.chat_metadata)) {
                throw new Error('不是可恢复的角色聊天备份（缺少 chat_metadata 头部）；群聊格式暂未支持');
            }
        } else {
            if (!row || typeof row.mes !== 'string') throw new Error(`备份第 ${rows + 1} 行缺少消息正文`);
            messages++;
        }
        rows++;
    }
    if (!messages) throw new Error('备份没有可恢复的消息');
    return messages;
}

async function fileDigest(file) {
    const hash = crypto.createHash('sha256');
    for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
    return hash.digest('hex');
}

async function restoreBackup(req) {
    const source = await recoverySource(req.body?.file, req);
    const character = req.body?.character;
    if (typeof character !== 'string' || !character.trim() || character === '.' || character === '..'
        || /[\\/<>:"|?*\x00-\x1f]/.test(character) || /[. ]$/.test(character)) {
        throw new Error('请选择一个有效的目标角色卡目录');
    }
    const chatsRoot = path.join(DATA_DIR, source.user.user, 'chats');
    const destination = path.join(chatsRoot, character);
    // Existing character chat folders only: no arbitrary directory creation through this API.
    const realData = await fsp.realpath(DATA_DIR);
    const realRoot = await fsp.realpath(chatsRoot);
    const realDest = await fsp.realpath(destination);
    if (!isPathWithin(realData, realRoot) || path.basename(realRoot).toLowerCase() !== 'chats'
        || !isPathWithin(realRoot, realDest) || lockKey(path.dirname(realDest)) !== lockKey(realRoot)
        || !(await fsp.stat(realDest)).isDirectory()) throw new Error('目标角色聊天目录无效');
    const key = lockKey(source.file);
    if (activeFiles.has(key) || deletingFiles.has(key)) throw new Error('备份正在使用中，请稍后再试');
    activeFiles.add(key);
    const id = crypto.randomUUID();
    const temp = path.join(realDest, `.recovery-${id}.tmp`);
    const name = `恢复-${new Date().toISOString().replace(/[:.]/g, '-')}-${id.slice(0, 8)}.jsonl`;
    const target = path.join(realDest, name);
    try {
        await recoverySource(source.file, req);
        await fsp.copyFile(source.file, temp, fs.constants.COPYFILE_EXCL);
        const messages = await validateRecovery(temp);
        const [sourceHash, restoredHash] = await Promise.all([fileDigest(source.file), fileDigest(temp)]);
        if (sourceHash !== restoredHash) throw new Error('备份在恢复期间发生变化，请重新选择备份');
        // link is atomic and fails if target exists; it never replaces another chat.
        const size = (await fsp.stat(temp)).size;
        await fsp.link(temp, target);
        return { ok: true, name, user: source.user.user, character, messages, mb: mb(size) };
    } finally {
        try { await fsp.rm(temp, { force: true }); }
        catch (e) { console.warn('[chat-slimmer] recovery temp cleanup failed', e); }
        activeFiles.delete(key);
    }
}

/* ─────────────────────────── 路由 ─────────────────────────── */

export async function init(router) {
    router.get('/health', (req, res) => {
        res.json({ ok: true, version: VERSION, dataDir: DATA_DIR, rules: RULES_META, defaults: DEFAULT_RULES });
    });

    router.get('/backups', async (req, res) => {
        try {
            const users = [];
            for (const user of await listUserDirs()) {
                if (req.user?.directories?.backups && lockKey(req.user.directories.backups) !== lockKey(user.backupsDir || '')) continue;
                const files = await walkExt(user.backupsDir, '.jsonl');
                const characters = [];
                if (user.chatsDir) {
                    for (const item of await fsp.readdir(user.chatsDir, { withFileTypes: true })) {
                        if (item.isDirectory()) characters.push(item.name);
                    }
                }
                users.push({ user: user.user, characters: characters.sort(), backups: files.sort((a,b) => b.mtime-a.mtime)
                    .map(f => ({ path: f.path, name: path.basename(f.path), mb: mb(f.size), mtime: f.mtime })) });
            }
            res.json({ ok: true, users });
        } catch (e) { res.status(400).json({ ok: false, error: String(e.message || e) }); }
    });
    router.post('/backup-preview', async (req, res) => {
        try {
            const source = await recoverySource(req.body?.file, req);
            res.json({ ok: true, ...(await previewBackup(source.file)) });
        } catch (e) { res.status(400).json({ ok: false, error: String(e.message || e) }); }
    });
    router.post('/restore-backup', async (req, res) => {
        try { res.json(await restoreBackup(req)); }
        catch (e) { res.status(400).json({ ok: false, error: String(e.message || e) }); }
    });

    // 扫描所有用户目录下的 chat、.pre-slim.bak 与 backups
    router.get('/scan', async (req, res) => {
        try {
            const users = await listUserDirs();
            const result = [];
            for (const u of users) {
                const chats = await walkExt(u.chatsDir, '.jsonl');
                const baks = await walkExt(u.chatsDir, '.pre-slim.bak');
                const backups = await walkExt(u.backupsDir, '.jsonl');
                const chatTotal = chats.reduce((a, b) => a + b.size, 0);
                const bakTotal = baks.reduce((a, b) => a + b.size, 0);
                const backupTotal = backups.reduce((a, b) => a + b.size, 0);
                result.push({
                    user: u.user,
                    chatsDir: u.chatsDir,
                    backupsDir: u.backupsDir,
                    chatCount: chats.length,
                    chatMB: mb(chatTotal),
                    bakCount: baks.length,
                    bakMB: mb(bakTotal),
                    backupCount: backups.length,
                    backupMB: mb(backupTotal),
                    totalMB: mb(chatTotal + backupTotal),
                    chats: chats.sort((a, b) => b.size - a.size)
                        .map((f) => {
                            const rel = u.chatsDir ? path.relative(u.chatsDir, f.path) : path.basename(f.path);
                            const parts = rel.split(path.sep);
                            return {
                                path: f.path,
                                name: path.basename(f.path),
                                char: parts.length > 1 ? parts.slice(0, -1).join('/') : '',
                                mb: mb(f.size),
                                mtime: f.mtime,
                            };
                        }),
                });
            }
            res.json({ ok: true, users: result });
        } catch (e) {
            console.error('[chat-slimmer] scan failed', e);
            res.status(500).json({ ok: false, error: String(e?.message || e) });
        }
    });

    // 分析单个文件（支持按当前规则估算回收量）
    router.post('/analyze', async (req, res) => {
        try {
            const file = guard(req.body?.file);
            const rules = { ...DEFAULT_RULES, ...(req.body?.rules || {}) };
            res.json({ ok: true, report: await analyzeFile(file, rules) });
        } catch (e) {
            res.status(400).json({ ok: false, error: String(e?.message || e) });
        }
    });

    // 删除单个聊天文件。服务端再次确认路径位于 data/*/chats/，不接受备份目录。
    router.post('/delete-chat', async (req, res) => {
        let file = null;
        let ownedKey = null;
        try {
            file = await guardChatFile(req.body?.file);
            const requestedName = String(req.body?.name || '');
            if (!requestedName || requestedName !== path.basename(file)) {
                return res.status(400).json({ ok: false, error: '文件名确认不匹配' });
            }
            const key = lockKey(file);
            if (activeFiles.has(key) || deletingFiles.has(key)) {
                const err = new Error('该文件正在清理或删除中，请稍后再试');
                err.statusCode = 409;
                throw err;
            }
            deletingFiles.add(key);
            ownedKey = key;
            // Re-check immediately after acquiring the lock to reduce race windows.
            await guardChatFile(file);
            await fsp.rm(file, { force: false });
            return res.json({ ok: true, file, name: requestedName });
        } catch (e) {
            console.error('[chat-slimmer] delete chat failed', e);
            res.status(e?.statusCode || 400).json({ ok: false, error: String(e?.message || e) });
        } finally {
            if (ownedKey) deletingFiles.delete(ownedKey);
        }
    });

    // 清理单个文件
    router.post('/slim', async (req, res) => {
        try {
            const file = guard(req.body?.file);
            const rules = { ...DEFAULT_RULES, ...(req.body?.rules || {}) };
            const out = await slimFile(file, rules, {
                overwrite: !!req.body?.overwrite,
                backup: req.body?.backup !== false,
                verify: req.body?.verify !== false,
            });
            console.log(`[chat-slimmer] ${path.basename(file)} ${out.beforeMB}MB -> ${out.afterMB}MB (verify=${out.verifyOk})`);
            res.json(out);
        } catch (e) {
            console.error('[chat-slimmer] slim failed', e);
            res.status(e?.statusCode || 500).json({ ok: false, error: String(e?.message || e) });
        }
    });

    // 批量清理（先分析，超阈值才动）
    router.post('/slim-all', async (req, res) => {
        try {
            const rules = { ...DEFAULT_RULES, ...(req.body?.rules || {}) };
            const minMB = Number(req.body?.minMB ?? 20);
            const overwrite = !!req.body?.overwrite;
            const users = await listUserDirs();
            const results = [];
            for (const u of users) {
                for (const f of await walkExt(u.chatsDir, '.jsonl')) {
                    if (f.size / 1048576 < minMB) continue;
                    try {
                        results.push(await slimFile(f.path, rules, { overwrite, backup: true, verify: true }));
                    } catch (e) {
                        results.push({ ok: false, file: f.path, error: String(e?.message || e) });
                    }
                }
            }
            res.json({ ok: true, results });
        } catch (e) {
            res.status(500).json({ ok: false, error: String(e?.message || e) });
        }
    });

    // 清理覆盖时留下的 .pre-slim.bak 临时备份
    router.post('/purge-baks', async (req, res) => {
        try {
            const dryRun = req.body?.dryRun !== false;
            const users = await listUserDirs();
            let deleteCount = 0, deleteBytes = 0;
            const sample = [];
            for (const u of users) {
                for (const f of await walkExt(u.chatsDir, '.pre-slim.bak')) {
                    deleteCount++;
                    deleteBytes += f.size;
                    if (sample.length < 20) sample.push(path.basename(f.path));
                    if (!dryRun) await fsp.rm(f.path, { force: true });
                }
            }
            res.json({ ok: true, deleteCount, deleteMB: mb(deleteBytes), dryRun, sample });
        } catch (e) {
            res.status(500).json({ ok: false, error: String(e?.message || e) });
        }
    });

    // 备份清理：每个 chat 只保留最新 N 个
    router.post('/purge-backups', async (req, res) => {
        try {
            const keep = Math.max(1, Number(req.body?.keep ?? 1));
            const dryRun = req.body?.dryRun !== false;
            const users = await listUserDirs();
            const report = [];
            for (const u of users) {
                if (!u.backupsDir) continue;
                const files = await walkExt(u.backupsDir, '.jsonl');
                const groups = new Map();
                for (const f of files) {
                    const base = path.basename(f.path).replace(/_(\d{8}-\d{6})\.jsonl$/i, '');
                    if (!groups.has(base)) groups.set(base, []);
                    groups.get(base).push(f);
                }
                let delCount = 0, delBytes = 0;
                const del = [];
                for (const [base, arr] of groups) {
                    arr.sort((a, b) => b.mtime - a.mtime);
                    const k = /^settings/i.test(base) ? Math.max(keep, 1) : keep;
                    for (const f of arr.slice(k)) { del.push(f.path); delCount++; delBytes += f.size; }
                }
                if (!dryRun) for (const p of del) {
                    if (activeFiles.has(lockKey(p))) throw new Error('有备份正在恢复，请稍后清理备份');
                    await fsp.rm(p, { force: true });
                }
                report.push({
                    user: u.user, groups: groups.size, files: files.length,
                    keepPerChat: keep, deleteCount: delCount, deleteMB: mb(delBytes), dryRun,
                    sample: del.slice(0, 20).map((p) => path.basename(p)),
                });
            }
            res.json({ ok: true, report });
        } catch (e) {
            console.error('[chat-slimmer] purge failed', e);
            res.status(500).json({ ok: false, error: String(e?.message || e) });
        }
    });
}

export async function exit() { }