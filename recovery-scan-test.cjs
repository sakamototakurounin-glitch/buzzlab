const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {IDBFactory}=require(process.env.VOCABSTAR_IDB_MODULE||'fake-indexeddb');
class Element{constructor(){this.children=[];this.textContent=''}appendChild(x){this.children.push(x);return x}append(...x){this.children.push(...x)}replaceChildren(){this.children=[]}}
function context(factory,entries){
  const controls={scanBtn:new Element(),status:new Element(),results:new Element()},store=new Map(entries),reads=[];
  const ctx={document:{getElementById:k=>controls[k],createElement:()=>new Element()},indexedDB:factory,localStorage:{get length(){return store.size},key:i=>[...store.keys()][i],getItem:k=>{reads.push(k);return store.get(k)}},console};
  vm.createContext(ctx);vm.runInContext(fs.readFileSync('vocab/recovery.js','utf8'),ctx);
  return {controls,store,reads};
}
async function seed(factory){
  const db=await new Promise((resolve,reject)=>{const r=factory.open('vocabstar-large-storage-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('records');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
  const data=JSON.stringify({files:[{name:'TOEIC',lists:[{name:'Part 5',words:[{en:'recover'}]}]}]});
  await new Promise((resolve,reject)=>{const t=db.transaction('records','readwrite');t.objectStore('records').put(data,'pre-cloud-backup');t.oncomplete=resolve;t.onabort=reject});db.close();return data;
}
(async()=>{
  const factory=new IDBFactory(),data=await seed(factory),open=factory.open.bind(factory);let readsOnly=true;
  const tracked={open(...args){const r=open(...args);r.addEventListener('success',()=>{const db=r.result,tx=db.transaction.bind(db);db.transaction=(name,mode)=>{if(mode!=='readonly'){readsOnly=false;throw Error('Scanner attempted write')}return tx(name,mode)}});return r}};
  const input=[['vocabstar_v3',data],['vocabstar_account_session_v1','secret'],['vocabstar_pre_cloud_backup_1',JSON.stringify({state:JSON.parse(data),auxiliary:{vocabstar_old_backup:data}})]];
  const ctx=context(tracked,input),before=JSON.stringify([...ctx.store]);
  await ctx.controls.scanBtn.onclick();assert(readsOnly);assert.equal(JSON.stringify([...ctx.store]),before);assert(!ctx.reads.includes('vocabstar_account_session_v1'));
  assert(ctx.controls.status.textContent.includes('4件'));assert.equal(ctx.controls.results.children.length,4);
  const emptyFactory=new IDBFactory(),empty=context(emptyFactory,[]);await empty.controls.scanBtn.onclick();assert(empty.controls.status.textContent.includes('0件'));assert.deepEqual(await emptyFactory.databases(),[]);
  assert(!/fetch\s*\(|\.setItem\s*\(|'readwrite'|\.put\s*\(/.test(fs.readFileSync('vocab/recovery.js','utf8')));
  console.log('PASS: local and pre-cloud snapshots found, nested backups read, session never read, no writes, missing DB creation aborted');
})().catch(e=>{console.error(e);process.exitCode=1});
