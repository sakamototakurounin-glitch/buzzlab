/* Read-only rescue: no main app, session handling, API calls or data writes. */
(()=>{
  function describe(raw){
    let data;try{data=typeof raw==='string'?JSON.parse(raw):raw}catch{return null}
    const state=data?.state||data;
    const files=Array.isArray(state?.files)?state.files:Array.isArray(state?.decks)?[{name:'旧版データ',lists:state.decks}]:null;
    if(!files)return null;
    return {files:files.map(f=>({name:String(f.name||'名前なし'),lists:(f.lists||[]).map(l=>({name:String(l.name||'名前なし'),words:Array.isArray(l.words)?l.words.length:0}))})),raw:typeof raw==='string'?raw:JSON.stringify(raw)};
  }
  function openExisting(){return new Promise((resolve,reject)=>{
    const req=indexedDB.open('vocabstar-large-storage-v1');
    // Opening a missing database would create it; abort instead.
    let absent=false;
    req.onupgradeneeded=()=>{absent=true;req.transaction.abort()};
    req.onerror=()=>absent?resolve(null):reject(req.error);
    req.onsuccess=()=>resolve(req.result);
    req.onblocked=()=>reject(new Error('保存領域が使用中です。再読込せず、この画面の確認をやり直してください。'));
  })}
  async function readDatabase(){
    const db=await openExisting();if(!db)return [];
    try{
      if(!db.objectStoreNames.contains('records'))return [];
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction('records','readonly'),store=tx.objectStore('records');
        const keys=store.getAllKeys(),data=store.getAll();
        tx.oncomplete=()=>resolve(keys.result.map((key,i)=>({source:`IndexedDB / ${key}`,value:data.result[i]})));
        tx.onabort=tx.onerror=()=>reject(tx.error||new Error('保存データを読み取れませんでした。'));
      });
    }finally{db.close()}
  }
  async function scan(){
    const rows=[],errors=[];
    try{
      for(let i=0;i<localStorage.length;i++){
        const key=localStorage.key(i);
        if(key==='vocabstar_v3'||key==='vocabstar_v1'||/^vocabstar_.*backup/i.test(key))rows.push({source:`localStorage / ${key}`,value:localStorage.getItem(key)});
      }
    }catch(error){errors.push('旧保存領域：'+error.message)}
    try{rows.push(...await readDatabase())}catch(error){errors.push('大容量保存領域：'+error.message)}
    const candidates=[];
    for(const row of rows){
      const summary=describe(row.value);if(summary)candidates.push({source:row.source,...summary});
      // Older cloud bundles sometimes contained whole pre-sync snapshots.
      let parsed;try{parsed=typeof row.value==='string'?JSON.parse(row.value):row.value}catch{continue}
      for(const [key,value] of Object.entries(parsed?.auxiliary||{}))if(/backup/i.test(key)){
        const old=describe(value);if(old)candidates.push({source:`${row.source} / ${key}`,...old});
      }
    }
    return {candidates,errors};
  }
  function show(candidate,index){
    const section=document.createElement('section'),title=document.createElement('h2');
    title.textContent=candidate.source;section.appendChild(title);
    let count=0,toeic=0;
    const list=document.createElement('ul');
    candidate.files.forEach(file=>file.lists.forEach(deck=>{
      count+=deck.words;if(/toeic|トーイック|トイック/i.test(file.name+' '+deck.name))toeic+=deck.words;
      const item=document.createElement('li');item.textContent=`${file.name} / ${deck.name}：${deck.words}語`;list.appendChild(item);
    }));
    const totals=document.createElement('p');totals.textContent=`合計 ${count}語 ／ 名前にTOEICを含む単語帳 ${toeic}語`;
    const button=document.createElement('button');button.textContent='この候補をJSONで保存';
    button.onclick=()=>{
      const url=URL.createObjectURL(new Blob([candidate.raw],{type:'application/json;charset=utf-8'}));
      const a=document.createElement('a');a.href=url;a.download=`vocabstar-recovery-${index+1}.json`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    };
    section.append(totals,list,button);return section;
  }
  document.getElementById('scanBtn').onclick=async()=>{
    const button=document.getElementById('scanBtn'),status=document.getElementById('status'),results=document.getElementById('results');
    button.disabled=true;status.textContent='端末内の候補を確認しています…';results.replaceChildren();
    try{
      const {candidates,errors}=await scan();candidates.forEach((c,i)=>results.appendChild(show(c,i)));
      status.textContent=`${candidates.length}件の候補が見つかりました。保存内容は変更していません。`+(errors.length?' 読み取りエラー：'+errors.join(' / '):'');
      if(!candidates.length)status.textContent+=' 別のブラウザやホーム画面版のデータが存在しないとは断定できません。';
    }catch(error){status.textContent='確認できませんでした：'+error.message}finally{button.disabled=false}
  };
})();
