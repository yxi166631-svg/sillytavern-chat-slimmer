import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cs-recovery-'));
const digest = data => createHash('sha256').update(data).digest('hex');
try {
    const plugin = path.join(root, 'plugins', 'chat-slimmer');
    await fs.mkdir(plugin, {recursive:true});
    await fs.copyFile(new URL('../server/index.js', import.meta.url), path.join(plugin,'index.js'));
    await fs.writeFile(path.join(plugin,'package.json'), '{"type":"module"}');
    const dirs = user => ({ backups:path.join(root,'data',user,'backups'), chats:path.join(root,'data',user,'chats') });
    const a = dirs('alice'), b = dirs('bob');
    for (const d of [a.backups,b.backups,path.join(a.chats,'角色甲'),path.join(b.chats,'角色乙')]) await fs.mkdir(d,{recursive:true});
    const bytes = Buffer.from(JSON.stringify({chat_metadata:{integrity:'fixture',LWB_SNAP:{1:{vars:{x:2}}}},character_name:'角色甲'})+'\n'+JSON.stringify({mes:'你好',name:'用户',is_user:true,hash_sheets:{preserve:true}})+'\n'+JSON.stringify({mes:'完整回复',name:'角色甲',extra:{reasoning:'keep'}})+'\n');
    const file = path.join(a.backups,'chat___hash_20261202-100000.jsonl');
    await fs.writeFile(file,bytes);
    await fs.writeFile(path.join(b.backups,'other.jsonl'),bytes);
    const existing = path.join(a.chats,'角色甲','existing.jsonl');
    await fs.writeFile(existing,'untouched');
    const mod = await import(pathToFileURL(path.join(plugin,'index.js')).href);
    const routes = new Map();
    await mod.init({get:(p,h)=>routes.set('GET '+p,h),post:(p,h)=>routes.set('POST '+p,h)});
    async function call(route, body={}, user=a) {
        const out={status:200};
        const res={status(n){out.status=n;return this},json(data){out.data=data;return this}};
        await routes.get(route)({body,user:{directories:user}},res);
        return out;
    }
    let r=await call('GET /backups');
    assert.equal(r.data.users.length,1); assert.equal(r.data.users[0].user,'alice');
    assert.deepEqual(r.data.users[0].characters,['角色甲']); assert.equal(r.data.users[0].backups.length,1);
    r=await call('POST /backup-preview',{file}); assert.equal(r.data.messages.length,2); assert.equal(r.data.messages[1].text,'完整回复');
    const [one,two]=await Promise.all([call('POST /restore-backup',{file,character:'角色甲'}),call('POST /restore-backup',{file,character:'角色甲'})]);
    assert.ok([one,two].some(x=>x.data.ok));
    for(const result of [one,two].filter(x=>x.data.ok)) {
        assert.equal(result.data.messages,2);
        assert.equal(digest(await fs.readFile(path.join(a.chats,'角色甲',result.data.name))),digest(bytes));
    }
    r=await call('POST /restore-backup',{file,character:'角色甲'}); assert.equal(r.status,200); // Lock released, new name, no overwrite.
    assert.equal(digest(await fs.readFile(file)),digest(bytes)); assert.equal(await fs.readFile(existing,'utf8'),'untouched');
    const bad=path.join(a.backups,'corrupt.jsonl'); await fs.writeFile(bad,'{"chat_metadata":{}}\n{"mes":');
    const before=await fs.readdir(path.join(a.chats,'角色甲'));
    r=await call('POST /restore-backup',{file:bad,character:'角色甲'}); assert.equal(r.status,400);
    assert.deepEqual(await fs.readdir(path.join(a.chats,'角色甲')),before);
    r=await call('POST /restore-backup',{file,character:'../角色乙'}); assert.equal(r.status,400);
    r=await call('POST /restore-backup',{file:existing,character:'角色甲'}); assert.equal(r.status,400);
    r=await call('POST /backup-preview',{file:path.join(b.backups,'other.jsonl')}); assert.equal(r.status,400);
    const group=path.join(a.backups,'group.jsonl'); await fs.writeFile(group,'{"mes":"group"}\n');
    r=await call('POST /restore-backup',{file:group,character:'角色甲'}); assert.equal(r.status,400);
    const large=path.join(a.backups,'large.jsonl'); await fs.writeFile(large,'{"chat_metadata":{}}\n'+JSON.stringify({mes:'x'.repeat(300000)})+'\n'+JSON.stringify({mes:'可预览的末尾'})+'\n');
    r=await call('POST /backup-preview',{file:large}); assert.equal(r.data.tailOnly,true); assert.equal(r.data.messages.at(-1).text,'可预览的末尾');
    r=await call('POST /restore-backup',{file:large,character:'角色甲'}); assert.equal(r.data.messages,2);
    console.log('PASS recovery: user isolation, preview, full-byte restore, concurrent attempts, repeated restore, preservation, corrupt/group rejection, path guards, large-line preview');
} finally { await fs.rm(root,{recursive:true,force:true}); }