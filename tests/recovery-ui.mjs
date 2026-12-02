import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
class Element {
    constructor(tag='div') { this.tag=tag;this.children=[];this.events={};this.dataset={};this.value='';this.textContent=''; }
    append(...nodes) { this.children.push(...nodes); }
    appendChild(node) { this.append(node);return node; }
    replaceChildren(...nodes) { this.children=nodes; }
    addEventListener(event,fn) { this.events[event]=fn; }
}
const nodes=new Map();
const get=id=>{ if(!nodes.has(id)) nodes.set(id,new Element());return nodes.get(id); };
const calls=[];
const sandbox={console,Date,Set,setTimeout,clearTimeout,confirm:()=>false,jQuery:()=>{},
    document:{querySelector:get,querySelectorAll:()=>[],createElement:tag=>new Element(tag)},
    fetch:async(url)=>{calls.push(url); return {ok:true,text:async()=>JSON.stringify({ok:true,messages:[{name:'<b>name</b>',text:'<script>fixture</script>',date:''}],tailOnly:true})};}
};
let source=await fs.readFile(new URL('../extension/index.js',import.meta.url),'utf8');
source=source.replace('    jQuery(() => {','    globalThis.testApi = { STATE, buildPanel, bind, renderRecoveryBackups };\n    jQuery(() => {');
vm.runInNewContext(source,sandbox);
const {STATE,buildPanel,bind,renderRecoveryBackups}=sandbox.testApi;
const panel=buildPanel();
assert.ok(panel.innerHTML.includes('id="cs-recovery-scan"'));
bind();
assert.equal(typeof get('#cs-recovery-scan').events.click,'function');
assert.equal(typeof get('#cs-recovery-search').events.input,'function');
STATE.recoveryUsers=[{user:'fixture',characters:['角色甲'],backups:[{path:'/fixture/backup.jsonl',name:'backup.jsonl',mb:1,mtime:1}]}];
renderRecoveryBackups();
const card=get('#cs-recovery-list').children[0];
const [preview,target,restore]=card.children[1].children;
await preview.events.click();
assert.ok(card.children[2].textContent.includes('<script>fixture</script>')); // Rendered as literal text, never HTML.
assert.equal(STATE.busy,false);
target.value='角色甲';
await restore.events.click();
assert.equal(calls.length,1); // Cancelled confirmation sends no restore request.
get('#cs-recovery-search').value='no-match';
renderRecoveryBackups();
assert.equal(get('#cs-recovery-list').children.length,0);
assert.ok(get('#cs-recovery-list').textContent.includes('没有匹配'));
console.log('PASS recovery UI: panel entry, bindings, preview as literal text, cancellation, filtering');