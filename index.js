/**
 * Chat Slimmer — 前端面板 v1.3.0
 * 依赖服务端插件 plugins/chat-slimmer（提供 /api/plugins/chat-slimmer/*）
 */
(function () {
    'use strict';

    const API = '/api/plugins/chat-slimmer';
    const LIMIT_MB = 500;
    const MODULE = 'chat-slimmer';

    const DEFAULT_SETTINGS = {
        rules: {
            lwbSnapHistory: true, lwbSnapKeep: 2,
            catgodOracleHistory: true, catgodOracleKeep: 3,
            hashSheets: false, tableEditMatches: false,
            acuOriginalContent: false, trimSwipeInfo: false,
            dropEmptyDuplicate: false,
        },
        overwrite: false,
        backup: true,
        keepBak: 1,
        settingsVersion: 3,
    };

    const HELP_TEXTS = {
        currentChat: {
            title: '当前角色卡全部聊天',
            body: '点击后会切换到当前角色卡的全部聊天记录，并自动勾选、滚动到酒馆正在使用的那一条。列表里的每个聊天都可以单独分析或清理；此操作只改变显示和选择，不会修改文件。',
        },
        allChats: {
            title: '显示全部聊天',
            body: '退出当前角色卡筛选，显示所有用户、所有角色卡下的聊天文件。只改变列表范围，不会修改文件。',
        },
        scan: {
            title: '扫描',
            body: '扫描 SillyTavern data 目录下所有用户的聊天记录（.jsonl）、自动备份（backups）以及 .pre-slim.bak 临时备份，统计总体积和每个文件的大小。只读操作，不会改动任何文件。',
        },
        selectBig: {
            title: '选中 >20MB',
            body: '一键勾选列表中体积大于等于 20 MB 的聊天文件，方便批量清理膨胀的大文件。',
        },
        slimSelected: {
            title: '清理所选',
            body: '按下方勾选的「清理规则」对所有已选中文件执行瘦身。清理时会自动校验每条消息的正文（mes），若发现任何正文不一致会立即中止，确保对话内容一个字不丢。',
        },
        overwrite: {
            title: '覆盖原文件',
            body: '不勾选（默认）：保留原文件，在同目录生成带 .slim.jsonl 后缀的新文件（需在酒馆「管理聊天文件」里切换到 .slim 版本，或手动删除旧大文件才能真正腾出空间）。\n\n勾选后：直接用清理后的版本替换原文件，体积立刻下降。若清理的是当前正在打开的聊天，会自动重载当前聊天防止旧内存写回。',
        },
        backup: {
            title: '覆盖前留 .bak',
            body: '仅在勾选「覆盖原文件」时生效。替换原文件前，先把原文件重命名为 *.pre-slim.bak 留作后悔药。测试确认新聊天能正常打开、总结后，可在顶部概览栏点「清理」删掉 .bak 释放空间。',
        },
        lwbSnap: {
            title: 'LWB_SNAP 历史快照（小白X变量快照）',
            body: 'LittleWhiteBox 会在 LWB_SNAP 中保存按消息索引的变量和规则快照。清理较早快照会减少历史楼层的回滚能力；默认开启清理，保留最近状态。若需要保留更早状态，可手动关闭或提高保留数量。',
        },
        catgodOracle: {
            title: 'catgod_oracle 历史上下文',
            body: '记录 AI 回复当时的提示词上下文。删除较早记录会失去回看或排查旧回复的材料；默认开启清理；若要保留较早上下文，可关闭或提高保留数量。',
        },
        hashSheets: {
            title: 'hash_sheets 表格历史数据',
            body: '表格扩展会读取此字段恢复或显示历史表格内容；它不一定只是缓存。默认关闭清理。只有确认不需要历史表格版本并另有导出副本时，再手动勾选。',
        },
        tableEditMatches: {
            title: 'tableEditMatches 编辑匹配状态',
            body: '表格扩展会用它比较匹配结果；删除后扩展可能重新计算。默认保留，确认不需要后再手动勾选清理。',
        },
        acuOriginalContent: {
            title: '_acu_original_content 原文备份',
            body: '数据库插件（shujuku / ACU）执行「正文优化」时保存的优化前原文备份，仅用于对某条历史消息「撤销/重做正文优化」。\n\n不参与填表、交火索引和一键追平总结；如果不打算撤销历史正文优化，勾选清理即可。',
        },
        trimSwipeInfo: {
            title: 'swipe_info 非当前版本元数据',
            body: '清理非当前 swipe 的附加元数据，同时保留数组长度和索引位置以避免与 swipes / swipe_id 错位。其他 swipe 的元数据会丢失；默认关闭。',
        },
        dropEmptyDuplicate: {
            title: '空消息 / 完全重复消息（谨慎）',
            body: '删除正文完全为空，或与上一条消息时间/内容完全重复的冗余楼层。注意：这会减少消息总楼层数，默认不勾选；仅在确认聊天里有异常重复刷屏楼层时使用。',
        },
        deleteChat: {
            title: '删除聊天记录（不可恢复）',
            body: '删除按钮只针对 data/*/chats/ 下的聊天 JSONL，不会删除 backups。点击后会连续确认两次：第一次确认删除，第二次要求输入完整文件名。删除前请确认已有可用备份；删除当前正在打开的聊天会被阻止。',
        },
        autoBackup: {
            title: '自动备份管理',
            body: 'SillyTavern 每次聊天都会在 backups 目录生成完整快照（默认最多保留 50 份，一个 500 MB 的聊天光备份就能占 25 GB）。\n\n这里可以按聊天分组，只保留最新 N 份备份，删掉其余旧快照。「预演」只统计不删除，「执行删除」才会真正清理。',
        },
    };

    const STATE = {
        scan: null,
        recoveryUsers: null,
        rules: { ...DEFAULT_SETTINGS.rules },
        overwrite: false,
        backup: true,
        keepBak: 1,
        settingsVersion: 3,
        selected: new Set(),
        scopeCharacter: null,
        scopeLabel: '',
        busy: false,
    };

    const $ = (sel, root = document) => root.querySelector(sel);
    const fmtMB = (n) => (n >= 1024 ? (n / 1024).toFixed(2) + ' GB' : (n ?? 0).toFixed(1) + ' MB');
    const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

    function getCtx() {
        try { return SillyTavern.getContext(); } catch { return null; }
    }

    function headers() {
        const ctx = getCtx();
        return ctx?.getRequestHeaders ? ctx.getRequestHeaders() : { 'Content-Type': 'application/json' };
    }

    function loadSettings() {
        const ctx = getCtx();
        const bag = ctx?.extensionSettings;
        if (!bag) return;
        const saved = bag[MODULE];
        if (saved && typeof saved === 'object') {
            const settingsVersion = Number(saved.settingsVersion || 0);
            STATE.rules = { ...DEFAULT_SETTINGS.rules, ...(saved.rules || {}) };
            STATE.overwrite = !!saved.overwrite;
            STATE.backup = saved.backup !== false;
            STATE.keepBak = Math.max(1, Number(saved.keepBak ?? 1));
            if (settingsVersion < 3) {
                // v1.1.9 defaults to removing old history snapshots and generated context.
                STATE.rules.lwbSnapHistory = true;
                STATE.rules.catgodOracleHistory = true;
                for (const key of ['hashSheets', 'tableEditMatches', 'acuOriginalContent', 'trimSwipeInfo']) {
                    STATE.rules[key] = false;
                }
                STATE.settingsVersion = 3;
                saveSettings();
            } else {
                STATE.settingsVersion = settingsVersion;
            }
        }
    }

    function saveSettings() {
        const ctx = getCtx();
        if (!ctx?.extensionSettings) return;
        ctx.extensionSettings[MODULE] = {
            rules: { ...STATE.rules },
            overwrite: STATE.overwrite,
            backup: STATE.backup,
            keepBak: STATE.keepBak,
            settingsVersion: STATE.settingsVersion,
        };
        ctx.saveSettingsDebounced?.();
    }

    function normalizeCharacterKey(value) {
        let text = String(value ?? '').split(/[\\/]/).pop().replace(/\.(?:png|webp|jpe?g)$/i, '');
        try { text = decodeURIComponent(text); } catch {}
        return text;
    }

    function getCurrentCharacterInfo() {
        const ctx = getCtx();
        if (!ctx || ctx.groupId) return null;
        const character = ctx.characterId != null ? ctx.characters?.[ctx.characterId] : null;
        const key = normalizeCharacterKey(character?.avatar);
        return key ? { key, label: character.name || key } : null;
    }

    function getVisibleFiles() {
        if (!STATE.scan) return [];
        const rows = [];
        for (const user of STATE.scan.users || []) {
            for (const file of user.chats || []) rows.push({ ...file, user: user.user });
        }
        if (!STATE.scopeCharacter) return rows;
        return rows.filter((file) => getFileCharacterKey(file) === STATE.scopeCharacter);
    }

    function getFileCharacterKey(file) {
        let characterPath = file.char || '';
        if (!characterPath && file.path) {
            const user = (STATE.scan?.users || []).find((item) => item.user === file.user);
            const root = String(user?.chatsDir || '').replace(/\\/g, '/').replace(/\/$/, '');
            const fullPath = String(file.path).replace(/\\/g, '/');
            if (root && fullPath.toLowerCase().startsWith((root + '/').toLowerCase())) {
                const relative = fullPath.slice(root.length + 1).split('/').filter(Boolean);
                if (relative.length > 1) characterPath = relative.slice(0, -1).join('/');
            }
        }
        return normalizeCharacterKey(characterPath);
    }

    function isCurrentChatFile(file) {
        const ctx = getCtx();
        const chatId = ctx?.getCurrentChatId?.();
        if (!chatId || !file?.name) return false;
        const basename = String(chatId).split(/[\\/]/).pop().replace(/\.jsonl$/i, '');
        if (file.name.toLowerCase() !== (basename + '.jsonl').toLowerCase()) return false;
        const character = getCurrentCharacterInfo();
        // When card identity is unavailable (for example, group chats), protect every
        // row with the active basename. This favors preventing accidental deletion.
        return !character || getFileCharacterKey(file) === character.key;
    }

    function getCurrentChatFileMatch() {
        if (!STATE.scan) return null;
        return getVisibleFiles().find(isCurrentChatFile) || null;
    }
    async function api(path, body, method) {
        const opt = { method: method || (body ? 'POST' : 'GET'), headers: headers() };
        if (body) opt.body = JSON.stringify(body);
        const r = await fetch(API + path, opt);
        const txt = await r.text();
        let data;
        try { data = JSON.parse(txt); } catch { data = { ok: false, error: txt.slice(0, 500) }; }
        if (!r.ok && data.ok !== false) data.ok = false;
        return data;
    }

    function log(msg, kind) {
        const box = $('#cs-log');
        if (!box) return;
        const line = document.createElement('div');
        line.className = 'cs-log-line' + (kind ? ' cs-' + kind : '');
        const t = new Date().toLocaleTimeString();
        line.textContent = `[${t}] ${msg}`;
        box.appendChild(line);
        box.scrollTop = box.scrollHeight;
        while (box.childElementCount > 400) box.removeChild(box.firstChild);
    }

    function setBusy(v) {
        STATE.busy = v;
        const recoverySearch = document.querySelector('#cs-recovery-search');
        if (recoverySearch) recoverySearch.disabled = v;
        document.querySelectorAll('.cs-btn').forEach((b) => {
            if (b.dataset.always !== '1') b.disabled = v;
        });
    }

    /* ───────────────── 帮助弹窗 ───────────────── */

    function closeHelpModal() {
        document.getElementById('cs-help-backdrop')?.remove();
    }

    function showHelpModal(key) {
        closeHelpModal();
        const info = HELP_TEXTS[key];
        if (!info) return;
        const backdrop = document.createElement('div');
        backdrop.id = 'cs-help-backdrop';
        backdrop.className = 'cs-help-backdrop';

        const card = document.createElement('div');
        card.className = 'cs-help-card';

        const head = document.createElement('div');
        head.className = 'cs-help-head';
        const title = document.createElement('b');
        title.textContent = info.title;
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'cs-help-close';
        closeBtn.textContent = '×';
        closeBtn.addEventListener('click', closeHelpModal);
        head.appendChild(title);
        head.appendChild(closeBtn);

        const body = document.createElement('div');
        body.className = 'cs-help-body';
        body.textContent = info.body;

        card.appendChild(head);
        card.appendChild(body);
        backdrop.appendChild(card);

        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop) closeHelpModal();
        });
        document.body.appendChild(backdrop);
    }

    function qBtn(key) {
        return `<button type="button" class="cs-q" data-help="${key}" title="查看说明">?</button>`;
    }

    /* ───────────────── 渲染 ───────────────── */

    function renderSummary() {
        const el = $('#cs-summary');
        if (!el) return;
        if (!STATE.scan) { el.textContent = '尚未扫描。'; return; }
        const visibleFiles = getVisibleFiles();
        const visibleMB = visibleFiles.reduce((sum, file) => sum + Number(file.mb || 0), 0);
        const allChatMB = (STATE.scan.users || []).reduce((sum, user) => sum + Number(user.chatMB || 0), 0);
        const allChatN = (STATE.scan.users || []).reduce((sum, user) => sum + Number(user.chatCount || 0), 0);
        let backupMB = 0, backupN = 0, bakMB = 0, bakN = 0;
        for (const user of STATE.scan.users || []) {
            backupMB += Number(user.backupMB || 0);
            backupN += Number(user.backupCount || 0);
            bakMB += Number(user.bakMB || 0);
            bakN += Number(user.bakCount || 0);
        }
        const total = allChatMB + backupMB;
        const pct = Math.min(100, (total / LIMIT_MB) * 100);
        const over = total > LIMIT_MB;
        const cur = getCurrentChatFileMatch();
        const scopeTitle = STATE.scopeCharacter ? '当前角色卡：' + (STATE.scopeLabel || STATE.scopeCharacter) : '全部角色卡聊天';

        el.innerHTML = [
            '<div class="cs-scope"><span>当前显示：<b>' + escapeHtml(scopeTitle) + '</b>（' + visibleFiles.length + ' 个聊天，' + fmtMB(visibleMB) + '）</span>' + (STATE.scopeCharacter ? '<button id="cs-show-all-inline" class="cs-btn cs-mini">显示全部</button>' : '') + '</div>',
            '<div class="cs-metrics">',
            '<div><span class="cs-k">聊天正文（全部）</span><b>' + fmtMB(allChatMB) + '</b><small>' + allChatN + ' 个文件</small></div>',
            '<div><span class="cs-k">自动备份</span><b>' + fmtMB(backupMB) + '</b><small>' + backupN + ' 个文件（全部用户）</small></div>',
            '<div><span class="cs-k">合计 / 上限</span><b class="' + (over ? 'cs-bad' : 'cs-good') + '">' + fmtMB(total) + '</b><small>目标 ' + LIMIT_MB + ' MB</small></div>',
            bakN > 0 ? '<div><span class="cs-k">临时 .bak</span><b class="cs-warn">' + fmtMB(bakMB) + '</b><small>' + bakN + ' 份 <button id="cs-purge-baks" class="cs-btn cs-mini cs-danger">清理</button></small></div>' : '',
            '</div>',
            '<div class="cs-bar"><i style="width:' + pct + '%" class="' + (over ? 'cs-bar-over' : '') + '"></i></div>',
            '<div class="cs-hint">' + (over ? '超出上限 ' + fmtMB(total - LIMIT_MB) + '，建议先清理自动备份，再瘦身大文件。' : '未超出 500 MB 上限。') + (STATE.scopeCharacter ? ' 当前列表已按角色卡筛选。' : '') + '</div>',
            cur ? '<div class="cs-current"><span>当前聊天：<b>' + escapeHtml(cur.name) + '</b> (' + fmtMB(cur.mb) + ')</span><span class="cs-ops"><button id="cs-cur-analyze" class="cs-btn cs-mini">分析</button><button id="cs-cur-slim" class="cs-btn cs-mini cs-primary">清理当前</button></span></div>' : '',
        ].join('');

        $('#cs-purge-baks')?.addEventListener('click', doPurgeBaks);
        $('#cs-show-all-inline')?.addEventListener('click', showAllChats);
        $('#cs-cur-analyze')?.addEventListener('click', () => doAnalyze(cur.path));
        $('#cs-cur-slim')?.addEventListener('click', () => doSlim([cur.path]));
    }

    async function scanAllChats() {
        STATE.scopeCharacter = null;
        STATE.scopeLabel = '';
        STATE.selected.clear();
        if (await doScan()) log('已扫描并显示全部角色卡的聊天记录。', 'ok');
    }

    async function showAllChats() {
        STATE.scopeCharacter = null;
        STATE.scopeLabel = '';
        STATE.selected.clear();
        if (!STATE.scan) await doScan();
        else { renderSummary(); renderFiles(); }
        log('已显示全部角色卡的聊天记录。', 'ok');
    }

    async function focusCurrentChat() {
        const character = getCurrentCharacterInfo();
        if (!character) {
            log('当前窗口是群聊或未打开角色卡，暂时无法按角色卡筛选。', 'warn');
            return;
        }
        STATE.scopeCharacter = character.key;
        STATE.scopeLabel = character.label;
        STATE.selected.clear();
        await doScan();
        const current = getCurrentChatFileMatch();
        if (!current) {
            log('已显示角色卡「' + character.label + '」的全部聊天，但没有匹配到当前打开的聊天。', 'warn');
            return;
        }
        STATE.selected.add(current.path);
        renderSummary();
        renderFiles();
        const row = [...document.querySelectorAll('#cs-files tr')].find((tr) => tr.dataset.path === current.path);
        if (row) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        log('已显示角色卡「' + character.label + '」的 ' + getVisibleFiles().length + ' 个聊天，并选中当前聊天：' + current.name, 'ok');
    }
    function renderFiles() {
        const body = $('#cs-files');
        if (!body) return;
        body.innerHTML = '';
        if (!STATE.scan) return;
        const rows = getVisibleFiles();
        rows.sort((a, b) => b.mb - a.mb);
        if (!rows.length) { body.innerHTML = '<tr><td colspan="5" class="cs-dim">没有找到 chat 文件</td></tr>'; return; }

        const currentChat = getCurrentChatFileMatch();
        for (const f of rows) {
            const tr = document.createElement('tr');
            tr.dataset.path = f.path;
            if (currentChat?.path === f.path) tr.classList.add('cs-current-row');
            const td0 = document.createElement('td');
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.className = 'cs-file-chk';
            cb.dataset.path = f.path;
            cb.checked = STATE.selected.has(f.path);
            cb.addEventListener('change', () => {
                if (cb.checked) STATE.selected.add(f.path); else STATE.selected.delete(f.path);
                syncSelectAllState();
            });
            td0.appendChild(cb);
            tr.appendChild(td0);

            const td1 = document.createElement('td');
            td1.className = 'cs-name';
            const isSlim = f.name.startsWith('【已瘦身】') || f.name.endsWith('.slim.jsonl');
            if (isSlim) {
                const badge = document.createElement('span');
                badge.className = 'cs-badge-slim';
                badge.textContent = '已瘦身';
                td1.appendChild(badge);
            }
            const label = document.createTextNode(f.char ? `[${f.char}] ${f.name}` : f.name);
            td1.appendChild(label);
            td1.title = f.path;
            tr.appendChild(td1);

            const td2 = document.createElement('td');
            td2.textContent = fmtMB(f.mb);
            td2.className = f.mb > LIMIT_MB * 0.5 ? 'cs-bad' : '';
            tr.appendChild(td2);

            const td3 = document.createElement('td');
            td3.textContent = new Date(f.mtime).toLocaleDateString();
            tr.appendChild(td3);

            const td4 = document.createElement('td');
            td4.className = 'cs-ops';

            const bA = document.createElement('button');
            bA.className = 'cs-btn cs-mini';
            bA.textContent = '分析';
            bA.addEventListener('click', () => doAnalyze(f.path));

            const bS = document.createElement('button');
            bS.className = 'cs-btn cs-mini cs-primary';
            bS.textContent = '清理';
            bS.addEventListener('click', () => doSlim([f.path]));

            const bD = document.createElement('button');
            bD.className = 'cs-btn cs-mini cs-danger';
            bD.textContent = '删除';
            bD.title = '删除聊天记录（需要二次确认）';
            bD.addEventListener('click', () => doDeleteChat(f));

            td4.appendChild(bA); td4.appendChild(bS); td4.appendChild(bD);
            tr.appendChild(td4);
            body.appendChild(tr);
        }
        syncSelectAllState();
    }

    function syncSelectAllState() {
        const all = $('#cs-select-all');
        if (!all) return;
        const boxes = [...document.querySelectorAll('.cs-file-chk')];
        all.checked = boxes.length > 0 && boxes.every((b) => b.checked);
        all.indeterminate = !all.checked && boxes.some((b) => b.checked);
    }

    function collectRules() {
        const r = { ...STATE.rules };
        r.lwbSnapKeep = Math.max(0, Number($('#cs-keep-lwb').value) || 0);
        r.catgodOracleKeep = Math.max(0, Number($('#cs-keep-oracle').value) || 0);
        STATE.rules.lwbSnapKeep = r.lwbSnapKeep;
        STATE.rules.catgodOracleKeep = r.catgodOracleKeep;
        saveSettings();
        return r;
    }

    /* ───────────────── 动作 ───────────────── */

    async function doScan() {
        setBusy(true);
        log('扫描 data 目录…');
        try {
            const r = await api('/scan');
            if (!r.ok) { log('扫描失败：' + (r.error || '未知错误'), 'err'); return false; }
            STATE.scan = r;
            renderSummary();
            renderFiles();
            log(`扫描完成：${r.users.length} 个用户目录`);
            return true;
        } catch (e) {
            log('扫描异常：' + e.message, 'err');
            return false;
        } finally { setBusy(false); }
    }

    async function doAnalyze(file) {
        log('分析 ' + file.split(/[\\/]/).pop() + ' …');
        try {
            const r = await api('/analyze', { file, rules: collectRules() });
            if (!r.ok) { log('分析失败：' + r.error, 'err'); return; }
            const p = r.report;
            log(`${p.name}：${p.sizeMB} MB / ${p.rows} 行，正文 ${p.mesMB} MB，预计可回收 ${p.reclaimMB} MB → 约 ${p.afterMB} MB`);
            if (p.topMeta?.length) log('  metadata 大头：' + p.topMeta.slice(0, 5).map((x) => `${x.key}=${x.mb}MB`).join('  '));
            if (p.topFields?.length) log('  字段大头：' + p.topFields.slice(0, 6).map((x) => `${x.key}=${x.mb}MB`).join('  '));
            if (p.lwbEntries) log(`  LWB_SNAP 快照 ${p.lwbEntries} 份，catgod_oracle ${p.oracleRows} 条`);
        } catch (e) { log('分析异常：' + e.message, 'err'); }
    }

    async function doDeleteChat(file) {
        if (!file?.path || !file?.name) return;
        if (isCurrentChatFile(file)) {
            log('为避免酒馆内存中的当前聊天被写回，当前正在打开的聊天不能从这里删除；请先切换到其他聊天。', 'warn');
            return;
        }
        if (!confirm(`第一次确认：确定要删除聊天记录「${file.name}」吗？\n\n此操作会直接删除原 JSONL 文件，不会删除 backups，且删除后无法从本插件撤销。`)) return;
        const typed = prompt(`第二次确认：请输入完整文件名以确认删除：\n\n${file.name}`);
        if (typed === null) return;
        if (typed !== file.name) {
            log('删除已取消：输入的文件名不匹配。', 'warn');
            return;
        }
        setBusy(true);
        try {
            const r = await api('/delete-chat', { file: file.path, name: typed });
            if (!r.ok) { log('删除失败：' + (r.error || '未知错误'), 'err'); return; }
            STATE.selected.delete(file.path);
            log('已删除聊天记录：' + file.name, 'ok');
            await doScan();
        } catch (e) {
            log('删除异常：' + e.message, 'err');
        } finally {
            setBusy(false);
        }
    }

    async function doSlim(files) {
        const list = files && files.length ? files : [...STATE.selected];
        if (!list.length) { log('没有选中文件', 'warn'); return; }
        if (!confirm(`将对 ${list.length} 个文件执行清理。\n\n${STATE.overwrite ? '⚠ 覆盖原文件（会先留 .pre-slim.bak）' : '生成新文件 *.slim.jsonl，原文件保留'}\n\n继续？`)) return;

        setBusy(true);
        const rules = collectRules();
        const cur = getCurrentChatFileMatch();
        let touchedCurrent = false;

        for (let idx = 0; idx < list.length; idx++) {
            const file = list[idx];
            log(`[${idx + 1}/${list.length}] 清理 ${file.split(/[\\/]/).pop()} …`);
            try {
                const r = await api('/slim', { file, rules, overwrite: STATE.overwrite, backup: STATE.backup, verify: true });
                if (!r.ok) { log('  失败：' + r.error, 'err'); continue; }
                if (r.skipped) { log('  没有可清理的新字段，未生成重复副本。', 'dim'); continue; }
                const outputPath = r.file || r.outPath || '';
                const outName = outputPath ? outputPath.split(/[\\/]/).pop() : '';
                log(`  ${r.beforeMB} MB → ${r.afterMB} MB（省 ${r.savedMB} MB / ${r.ratio}%），正文校验=${r.verifyOk === true ? '通过' : r.verifyOk === null ? '跳过' : '❌不一致'}，${r.elapsedMs}ms${outName ? ' → 已生成：' + outName : ''}`, r.verifyOk === false ? 'err' : 'ok');
                const rm = r.removed || {};
                log(`  移除：LWB快照 ${rm.lwbSnap} · oracle ${rm.catgodOracle} · hash_sheets ${rm.hashSheets} · tableEdit ${rm.tableEditMatches} · ACU原文 ${rm.acuOriginalContent} · swipe_info ${rm.swipeInfo} · 空/重复 ${rm.emptyDup}`, 'dim');
                if (STATE.overwrite && cur && cur.path === file) touchedCurrent = true;
            } catch (e) { log('  异常：' + e.message, 'err'); }
        }

        setBusy(false);
        await doScan();

        if (touchedCurrent) {
            const ctx = getCtx();
            if (ctx?.reloadCurrentChat) {
                log('检测到覆盖了当前打开的聊天，正在自动重载当前聊天以防内存旧数据写回…', 'warn');
                try { await ctx.reloadCurrentChat(); log('当前聊天已重载。', 'ok'); }
                catch (e) { log('自动重载失败，请手动刷新页面：' + e.message, 'err'); }
            }
        }
    }

    async function scanRecoveryBackups() {
        if (STATE.busy) return;
        setBusy(true);
        try {
            const result = await api('/backups');
            if (!result.ok) throw new Error(result.error || '查询备份失败');
            STATE.recoveryUsers = result.users || [];
            renderRecoveryBackups();
            const count = STATE.recoveryUsers.reduce((n,u) => n + u.backups.length, 0);
            log(`找到 ${count} 份自动备份。可预览末尾消息，再选择角色卡恢复为新聊天。`, 'ok');
        } catch (e) { log('查找备份失败：' + e.message, 'err'); }
        finally { setBusy(false); }
    }

    function renderRecoveryBackups() {
        const host = $('#cs-recovery-list');
        const query = ($('#cs-recovery-search')?.value || '').trim().toLowerCase();
        host.replaceChildren();
        let count = 0;
        for (const user of STATE.recoveryUsers || []) {
            for (const file of user.backups || []) {
                const label = `${user.user} / ${file.name} / ${new Date(file.mtime).toLocaleString()}`;
                if (query && !label.toLowerCase().includes(query)) continue;
                count++;
                const card = document.createElement('div');
                card.className = 'cs-recovery-card';
                const title = document.createElement('div');
                title.textContent = `${label} — ${fmtMB(file.mb)}`;
                const controls = document.createElement('div');
                controls.className = 'cs-row';
                const preview = document.createElement('button');
                preview.className = 'cs-btn'; preview.textContent = '预览末尾消息';
                const target = document.createElement('select');
                target.title = '恢复到哪个角色卡（请先核对备份内容）';
                const placeholder = document.createElement('option');
                placeholder.value = ''; placeholder.textContent = '选择恢复目标角色卡';
                target.appendChild(placeholder);
                for (const character of user.characters || []) {
                    const option = document.createElement('option');
                    option.value = character; option.textContent = character;
                    target.appendChild(option);
                }
                const restore = document.createElement('button');
                restore.className = 'cs-btn cs-primary'; restore.textContent = '恢复为新聊天';
                const output = document.createElement('div');
                output.className = 'cs-recovery-preview';
                preview.addEventListener('click', async () => {
                    if (STATE.busy) return;
                    setBusy(true);
                    try {
                        const result = await api('/backup-preview', { file: file.path });
                        if (!result.ok) throw new Error(result.error || '预览失败');
                        output.textContent = result.messages.length
                            ? result.messages.map(m => `${m.name || (m.isUser ? '用户' : '角色')} ${m.date}\n${m.text}`).join('\n\n')
                            : '末尾 256 KB 中没有完整消息可预览；可直接尝试恢复，恢复前会校验完整文件。';
                        if (result.tailOnly) output.textContent += '\n\n（仅读取末尾 256 KB，最多显示 8 条，每条最多 1200 字符；不是完整备份内容。）';
                    } catch (e) { output.textContent = '预览失败：' + e.message; }
                    finally { setBusy(false); }
                });
                restore.addEventListener('click', async () => {
                    if (STATE.busy) return;
                    if (!target.value) { log('请先选择恢复目标角色卡。', 'warn'); return; }
                    if (!confirm(`确认将备份「${file.name}」恢复到角色卡「${target.value}」？\n\n将生成新的聊天文件，保留原备份和已有聊天。请先预览确认这份备份属于该角色。`)) return;
                    setBusy(true);
                    try {
                        const result = await api('/restore-backup', { file: file.path, character: target.value });
                        if (!result.ok) throw new Error(result.error || '恢复失败');
                        output.textContent = `恢复成功：${result.name}\n角色目录：${result.character}\n共 ${result.messages} 条消息。请打开该角色卡的「管理聊天文件」选择这份新聊天；若未显示，请重新打开列表。`;
                        log(`已恢复 ${result.messages} 条消息：${result.name}。原备份保留。`, 'ok');
                        await doScan();
                    } catch (e) { output.textContent = '恢复失败：' + e.message; log(output.textContent, 'err'); }
                    finally { setBusy(false); }
                });
                controls.append(preview, target, restore);
                card.append(title, controls, output);
                host.appendChild(card);
            }
        }
        if (!count) host.textContent = STATE.recoveryUsers ? '没有匹配的自动备份。可尝试清空搜索词；备份已被删除或从未生成时，本功能没有可恢复文件。' : '点击「查找自动备份」，按时间和预览内容找到丢失的聊天。';
    }

    async function doPurgeBaks() {
        const dry = await api('/purge-baks', { dryRun: true });
        if (!dry.ok) { log('查询 .bak 失败：' + dry.error, 'err'); return; }
        if (!dry.deleteCount) { log('没有待清理的 .pre-slim.bak'); return; }
        if (!confirm(`确认删除 ${dry.deleteCount} 份 .pre-slim.bak 临时备份（释放 ${dry.deleteMB} MB）？`)) return;
        setBusy(true);
        try {
            const r = await api('/purge-baks', { dryRun: false });
            if (!r.ok) { log('清理 .bak 失败：' + r.error, 'err'); return; }
            log(`已删除 ${r.deleteCount} 份 .pre-slim.bak，释放 ${r.deleteMB} MB`, 'ok');
            await doScan();
        } catch (e) { log('异常：' + e.message, 'err'); }
        setBusy(false);
    }

    async function doPurgeBackups(apply) {
        const keep = Math.max(1, Number($('#cs-keep-bak').value) || 1);
        STATE.keepBak = keep;
        saveSettings();
        if (apply && !confirm(`将删除除最新 ${keep} 份以外的所有 chat 备份。确认？`)) return;
        setBusy(true);
        try {
            const r = await api('/purge-backups', { keep, dryRun: !apply });
            if (!r.ok) { log('备份清理失败：' + r.error, 'err'); return; }
            for (const u of r.report) {
                log(`${apply ? '已删除' : '预演'}：${u.user} 共 ${u.files} 份 / ${u.groups} 组，${apply ? '删除' : '将删除'} ${u.deleteCount} 份 ${u.deleteMB} MB`);
            }
            if (apply) await doScan();
        } catch (e) { log('异常：' + e.message, 'err'); }
        setBusy(false);
    }

    /* ───────────────── 挂载 ───────────────── */

    function buildPanel() {
        const wrap = document.createElement('div');
        wrap.className = 'chat-slimmer-settings';
        wrap.innerHTML = `
        <div class="inline-drawer">
          <div class="inline-drawer-toggle inline-drawer-header">
            <b>🧹 聊天记录瘦身 Chat Slimmer</b>
            <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
          </div>
          <div class="inline-drawer-content">
            <div id="cs-summary" class="cs-summary"></div>

            <div class="cs-row">
              <span class="cs-item"><button id="cs-scan" class="cs-btn">扫描全部</button>${qBtn('scan')}</span>
              <span class="cs-item"><button id="cs-current-file" class="cs-btn cs-primary">当前角色卡全部聊天</button>${qBtn('currentChat')}</span>
              <span class="cs-item"><button id="cs-show-all" class="cs-btn">显示全部</button>${qBtn('allChats')}</span>
              <span class="cs-item"><button id="cs-select-big" class="cs-btn">选中 &gt;20MB</button>${qBtn('selectBig')}</span>
              <span class="cs-item"><button id="cs-slim-selected" class="cs-btn cs-primary">清理所选</button>${qBtn('slimSelected')}</span>
              <label class="cs-chk"><input type="checkbox" id="cs-overwrite"> 覆盖原文件 ${qBtn('overwrite')}</label>
              <label class="cs-chk"><input type="checkbox" id="cs-backup" checked> 覆盖前留 .bak ${qBtn('backup')}</label>
            </div>
            <details class="cs-rules" open>
              <summary>清理规则</summary>
              <div class="cs-rules-grid">
                <label class="cs-chk"><input type="checkbox" id="cs-r-lwb" checked> LWB_SNAP 历史快照，保留 <input type="number" id="cs-keep-lwb" value="2" min="0" max="50" class="cs-num"> ${qBtn('lwbSnap')}</label>
                <label class="cs-chk"><input type="checkbox" id="cs-r-oracle" checked> catgod_oracle 历史上下文，保留最新 <input type="number" id="cs-keep-oracle" value="3" min="0" max="100" class="cs-num"> 条 ${qBtn('catgodOracle')}</label>
                <label class="cs-chk"><input type="checkbox" id="cs-r-hash"> hash_sheets 表格哈希缓存 ${qBtn('hashSheets')}</label>
                <label class="cs-chk"><input type="checkbox" id="cs-r-tem"> tableEditMatches 编辑追踪 ${qBtn('tableEditMatches')}</label>
                <label class="cs-chk"><input type="checkbox" id="cs-r-acu"> _acu_original_content 原文备份 ${qBtn('acuOriginalContent')}</label>
                <label class="cs-chk"><input type="checkbox" id="cs-r-swipe"> swipe_info 只留当前 ${qBtn('trimSwipeInfo')}</label>
                <label class="cs-chk"><input type="checkbox" id="cs-r-dup"> 空消息 / 完全重复消息 <span class="cs-warn">(会减条目)</span> ${qBtn('dropEmptyDuplicate')}</label>
              </div>
            </details>

            <details class="cs-rules">
              <summary>自动备份管理 ${qBtn('autoBackup')}</summary>
              <div class="cs-row">
                <label class="cs-chk">每个 chat 保留 <input type="number" id="cs-keep-bak" value="1" min="1" max="50" class="cs-num"> 份</label>
                <button id="cs-bak-dry" class="cs-btn">预演</button>
                <button id="cs-bak-apply" class="cs-btn cs-danger">执行删除</button>
              </div>
            </details>

            <details class="cs-rules">
              <summary>找回丢失的聊天 / 自动备份恢复</summary>
              <div class="cs-hint">先预览确认内容，再选择目标角色卡。恢复会创建新聊天，原备份保留；备份清理删除的文件不会出现在这里。暂支持角色聊天，群聊备份暂未支持。角色卡需已有聊天目录。</div>
              <div class="cs-row">
                <button id="cs-recovery-scan" class="cs-btn cs-primary">查找自动备份</button>
                <input id="cs-recovery-search" type="search" placeholder="搜索备份文件名 / 日期 / 用户" aria-label="搜索自动备份">
              </div>
              <div id="cs-recovery-list" class="cs-recovery-list">点击「查找自动备份」，查看可恢复文件。</div>
            </details>
            <div class="cs-tablewrap">
              <table class="cs-table">
                <thead><tr><th><input type="checkbox" id="cs-select-all" title="全选/全不选"></th><th>文件</th><th>大小</th><th>修改</th><th>操作</th></tr></thead>
                <tbody id="cs-files"><tr><td colspan="5" class="cs-dim">点击「扫描」</td></tr></tbody>
              </table>
            </div>

            <div id="cs-log" class="cs-log"></div>
          </div>
        </div>`;
        return wrap;
    }

    function applyStateToUI() {
        $('#cs-overwrite').checked = STATE.overwrite;
        $('#cs-backup').checked = STATE.backup;
        $('#cs-keep-lwb').value = STATE.rules.lwbSnapKeep;
        $('#cs-keep-oracle').value = STATE.rules.catgodOracleKeep;
        $('#cs-keep-bak').value = STATE.keepBak;
        const map = {
            '#cs-r-lwb': 'lwbSnapHistory', '#cs-r-oracle': 'catgodOracleHistory',
            '#cs-r-hash': 'hashSheets', '#cs-r-tem': 'tableEditMatches',
            '#cs-r-acu': 'acuOriginalContent', '#cs-r-swipe': 'trimSwipeInfo',
            '#cs-r-dup': 'dropEmptyDuplicate',
        };
        for (const [sel, key] of Object.entries(map)) {
            const el = $(sel);
            if (el) el.checked = !!STATE.rules[key];
        }
    }

    function bind() {
        $('.chat-slimmer-settings')?.addEventListener('click', (e) => {
            const q = e.target.closest('.cs-q');
            if (!q) return;
            e.preventDefault();
            e.stopPropagation();
            showHelpModal(q.dataset.help);
        });

        $('#cs-scan').addEventListener('click', scanAllChats);
        $('#cs-current-file').addEventListener('click', focusCurrentChat);
        $('#cs-show-all').addEventListener('click', showAllChats);
        $('#cs-slim-selected').addEventListener('click', () => doSlim(null));
        $('#cs-select-big').addEventListener('click', () => {
            if (!STATE.scan) return;
            STATE.selected.clear();
            for (const f of getVisibleFiles()) if (f.mb >= 20) STATE.selected.add(f.path);
            renderFiles();
            log(`已选中 ${STATE.selected.size} 个大于 20 MB 的文件`);
        });
        $('#cs-select-all').addEventListener('change', (e) => {
            const checked = e.target.checked;
            document.querySelectorAll('.cs-file-chk').forEach((cb) => {
                cb.checked = checked;
                if (checked) STATE.selected.add(cb.dataset.path);
                else STATE.selected.delete(cb.dataset.path);
            });
        });

        $('#cs-overwrite').addEventListener('change', (e) => { STATE.overwrite = e.target.checked; saveSettings(); });
        $('#cs-backup').addEventListener('change', (e) => { STATE.backup = e.target.checked; saveSettings(); });
        $('#cs-keep-lwb').addEventListener('change', () => collectRules());
        $('#cs-keep-oracle').addEventListener('change', () => collectRules());
        $('#cs-recovery-scan').addEventListener('click', scanRecoveryBackups);
        $('#cs-recovery-search').addEventListener('input', renderRecoveryBackups);
        $('#cs-bak-dry').addEventListener('click', () => doPurgeBackups(false));
        $('#cs-bak-apply').addEventListener('click', () => doPurgeBackups(true));

        const map = {
            '#cs-r-lwb': 'lwbSnapHistory', '#cs-r-oracle': 'catgodOracleHistory',
            '#cs-r-hash': 'hashSheets', '#cs-r-tem': 'tableEditMatches',
            '#cs-r-acu': 'acuOriginalContent', '#cs-r-swipe': 'trimSwipeInfo',
            '#cs-r-dup': 'dropEmptyDuplicate',
        };
        for (const [sel, key] of Object.entries(map)) {
            const el = $(sel);
            if (el) el.addEventListener('change', (e) => { STATE.rules[key] = e.target.checked; saveSettings(); });
        }
    }

    function bindChatChanged() {
        const ctx = getCtx();
        const source = ctx?.eventSource;
        const eventType = ctx?.eventTypes?.CHAT_CHANGED;
        if (!source?.on || !eventType) return;
        try {
            source.on(eventType, () => setTimeout(() => {
                // If a role-card list is open, follow the card currently selected in Tavern.
                // Group chats have no single character card, so fall back to all chats.
                if (STATE.scopeCharacter) {
                    const character = getCurrentCharacterInfo();
                    STATE.scopeCharacter = character?.key || null;
                    STATE.scopeLabel = character?.label || '';
                }
                STATE.selected.clear();
                const current = getCurrentChatFileMatch();
                if (current) STATE.selected.add(current.path);
                renderSummary();
                renderFiles();
                const row = current && [...document.querySelectorAll('#cs-files tr')].find((tr) => tr.dataset.path === current.path);
                row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 0));
        } catch (e) {
            log('聊天切换时更新角色卡列表失败：' + e.message, 'dim');
        }
    }

    async function mount() {
        const host = $('#extensions_settings') || $('#extensions_settings2');
        if (!host) { setTimeout(mount, 500); return; }
        if ($('.chat-slimmer-settings')) return;
        loadSettings();
        host.appendChild(buildPanel());
        applyStateToUI();
        bind();
        bindChatChanged();
        const health = await api('/health').catch(() => null);
        if (!health || !health.ok) {
            log('服务端插件未就绪：请确认 plugins/chat-slimmer 已安装，且 config.yaml 中 enableServerPlugins: true，然后重启 SillyTavern。', 'err');
        } else {
            log('服务端插件就绪 v' + health.version + ' — data: ' + health.dataDir, 'ok');
        }
    }

    jQuery(() => {
        setTimeout(mount, 800);
    });
})();