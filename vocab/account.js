(()=>{
  'use strict';
  const API_BASE=String(window.VOCABSTAR_CONFIG?.apiBaseUrl||'').replace(/\/$/,'');
  const SESSION_KEY='vocabstar_account_session_v1';
  const USER_KEY='vocabstar_account_user_v1';
  const DIRTY_KEY='vocabstar_account_dirty_v1';
  const DATA_KEY='vocabstar_v3';
  const userStorage=window.VocabStarStorage?.small||localStorage;
  const auxiliaryAllowed=key=>key?.startsWith('vocabstar_')&&!['vocabstar_v1',DATA_KEY,SESSION_KEY,USER_KEY,DIRTY_KEY].includes(key)&&!/(backup|reserve)/i.test(key);
  let token=localStorage.getItem(SESSION_KEY)||'';
  let username=localStorage.getItem(USER_KEY)||'';
  let authMode='login';
  let syncTimer=null;
  let applyingCloud=false;
  let pendingCloudData=null;
  let revision=0;
  function withTimeout(promise,message,ms=20000){
    let timer;
    return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(message)),ms)})]).finally(()=>clearTimeout(timer))
  }

  const el=id=>document.getElementById(id);
  const countWords=x=>(x?.files||[]).reduce((n,f)=>n+(f.lists||[]).reduce((m,l)=>m+(l.words||[]).length,0),0);
  const setStatus=(text,kind='')=>{
    el('accountStatusText').textContent=text;
    el('accountDot').className='accountDot '+kind;
  };
  const setSession=(nextToken,nextUser)=>{
    token=nextToken||'';username=nextUser||'';
    if(token){localStorage.setItem(SESSION_KEY,token);localStorage.setItem(USER_KEY,username)}
    else{localStorage.removeItem(SESSION_KEY);localStorage.removeItem(USER_KEY)}
    el('accountBtn').textContent=token?username:'ログイン';
    setStatus(token?'手動同期（自動オフ）':'この端末のみ',token?'online':'');
  };
  async function api(path,options={}){
    if(!API_BASE)throw new Error('アカウント機能の接続先がまだ設定されていません。');
    const headers={'Content-Type':'application/json',...(options.headers||{})};
    if(token)headers.Authorization=`Bearer ${token}`;
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),20000);
    let response,body={};
    try{
      response=await fetch(`${API_BASE}${path}`,{...options,headers,signal:controller.signal});
      try{body=await response.json()}catch(e){if(controller.signal.aborted)throw e}
    }catch(error){
      if(controller.signal.aborted)throw new Error('通信がタイムアウトしました。端末のデータは残っています。送信・読込の方向を確認して、手動で再試行してください。');
      throw error
    }finally{clearTimeout(timer)}
    if(!response.ok){
      if(response.status===401)setSession('','');
      throw new Error(body.error||'通信に失敗しました。');
    }
    return body
  }
  async function trioApi(){
    const frame=el('trioFrame');
    if(!frame)return null;
    if(frame.contentWindow?.VocabStarTrioCloud)return frame.contentWindow.VocabStarTrioCloud;
    await new Promise(resolve=>{frame.addEventListener('load',resolve,{once:true});setTimeout(resolve,2500)});
    const trio=frame.contentWindow?.VocabStarTrioCloud;
    if(!trio)throw new Error('Trioの読み込みが完了していません。ページを開き直して同期してください。');
    return trio
  }
  async function makeBundle(){
    const auxiliary={};
    for(let i=0;i<localStorage.length;i++){
      const key=localStorage.key(i);
      if(auxiliaryAllowed(key))auxiliary[key]=userStorage.getItem(key);
    }
    for(const [key,value] of window.VocabStarStorage?.small.entries()||[])if(auxiliaryAllowed(key))auxiliary[key]=value;
    const trio=await trioApi();
    return {version:2,state,auxiliary,trio:trio?await withTimeout(trio.exportData(),'Trioの保存データを読み込めませんでした。端末のデータは残っています。ページを開き直して同期してください。'):null}
  }
  async function applyBundle(bundle){
    if(!bundle?.state?.files?.length)throw new Error('クラウドデータの形式が正しくありません。');
    applyingCloud=true;
    try{
      if(window.VocabStarStorage)await window.VocabStarStorage.backup(JSON.stringify(state));
      else try{localStorage.setItem(`vocabstar_pre_cloud_backup_${Date.now()}`,JSON.stringify(state))}catch(e){}
      const next=ensureUserDataShape(bundle.state);
      if(window.VocabStarStorage)await window.VocabStarStorage.write(JSON.stringify(next));
      else localStorage.setItem(DATA_KEY,JSON.stringify(next));
      state=next;
      Object.entries(bundle.auxiliary||{}).forEach(([key,value])=>{
        if(auxiliaryAllowed(key)&&typeof value==='string')userStorage.setItem(key,value)
      });
      activeFileId=state.files[0].id;activeListId=state.files[0].lists[0].id;viewMode='list';
      autoSpeak.checked=Boolean(state.settings.autoSpeak);
      render();
      const trio=await trioApi();
      if(bundle.trio&&trio)await withTimeout(trio.importData(bundle.trio),'Trioデータの読み込みがタイムアウトしました。ページを開き直してください。')
    }finally{applyingCloud=false}
  }
  async function upload(){
    if(!token||applyingCloud)return;
    const uploadingRevision=revision;
    clearTimeout(syncTimer);setStatus('同期中…','syncing');
    try{
      const result=await api('/api/data',{method:'PUT',body:JSON.stringify({data:await makeBundle()})});
      if(uploadingRevision===revision){await userStorage.removeItem(DIRTY_KEY);setStatus('手動保存完了・自動同期オフ','online')}
      else setStatus('変更あり','syncing');
      el('lastSyncText').textContent=`最終同期: ${new Date(result.updatedAt).toLocaleString()}`
      return true
    }catch(error){setStatus('同期できません','');console.error(error);throw error}
  }
  function scheduleUpload(){
    if(!token||applyingCloud)return;
    revision++;
    userStorage.setItem(DIRTY_KEY,'1');setStatus('端末保存済み・クラウド未送信','');
  }
  window.addEventListener('vocabstar-trio-changed',scheduleUpload);
  const originalSave=window.save;
  window.save=async function(){
    if(await originalSave()===false)return false;
    // Local persistence already succeeded; a sync-marker failure is separate.
    try{scheduleUpload()}catch(error){setStatus('端末保存済み・同期準備に失敗','');console.error(error)}
    return true;
  };

  function openAuth(mode='login'){
    authMode=mode;el('authError').textContent='';el('authPassword').value='';
    el('authTitle').textContent=mode==='login'?'ログイン':'新規登録';
    el('authSubmitBtn').textContent=mode==='login'?'ログイン':'登録する';
    el('authModeBtn').textContent=mode==='login'?'新規登録はこちら':'ログインはこちら';
    el('authPassword').autocomplete=mode==='login'?'current-password':'new-password';
    el('authDialog').showModal()
  }
  async function afterAuthentication(result){
    setSession(result.token,result.username);el('authDialog').close();
    el('accountUsername').textContent=result.username;el('accountDialog').showModal();
  }
  async function chooseCloud(){
    const cloud=await api('/api/data');
    pendingCloudData=cloud.data;
    const localWords=countWords(state),cloudWords=countWords(cloud.data?.state);
    el('migrationInfo').innerHTML=`この端末: <b>${localWords}語</b><br>クラウド: <b>${cloudWords}語</b><br><span class="muted">どちらを選んでも、この端末の元データは削除しません。</span>`;
    el('useCloudBtn').disabled=!cloud.data;
    el('migrationDialog').showModal()
  }
  el('accountBtn').onclick=()=>token?(el('accountUsername').textContent=username,el('accountDialog').showModal()):openAuth();
  el('authModeBtn').onclick=()=>openAuth(authMode==='login'?'register':'login');
  el('authSubmitBtn').onclick=async()=>{
    const user=el('authUsername').value.trim(),password=el('authPassword').value;
    el('authError').textContent='';el('authSubmitBtn').disabled=true;
    try{await afterAuthentication(await api(`/api/${authMode}`,{method:'POST',body:JSON.stringify({username:user,password})}))}
    catch(error){el('authError').textContent=error.message}
    finally{el('authSubmitBtn').disabled=false}
  };
  el('migrateLocalBtn').onclick=async()=>{if(!confirm('この端末のデータでクラウド全体を置き換えます。よろしいですか？'))return;try{if(pendingCloudData)try{localStorage.setItem(`vocabstar_cloud_backup_${Date.now()}`,JSON.stringify(pendingCloudData))}catch(e){}await upload();pendingCloudData=null;el('migrationDialog').close()}catch(error){alert(error.message)}};
  el('useCloudBtn').onclick=async()=>{if(!confirm('クラウドのデータをこの端末へ読み込みます。この端末の未送信の変更は置き換わります。よろしいですか？'))return;try{const cloud=await api('/api/data');await applyBundle(cloud.data);await userStorage.removeItem(DIRTY_KEY);pendingCloudData=null;el('migrationDialog').close();setStatus('手動読込完了・自動同期オフ','online')}catch(error){alert(error.message)}};
  el('keepLocalBtn').onclick=()=>{pendingCloudData=null;el('migrationDialog').close()};
  el('syncNowBtn').onclick=async()=>{
    if(!confirm('この端末のデータでクラウド全体を置き換えます。復元したクラウドを消さないよう、送信方向を確認してください。保存しますか？'))return;
    try{await upload()}catch(error){alert(error.message)}
  };
  el('loadCloudBtn').onclick=()=>chooseCloud().catch(error=>alert(error.message));
  el('logoutBtn').onclick=async()=>{
    try{await api('/api/logout',{method:'POST'})}catch(e){}
    setSession('','');el('accountDialog').close()
  };

  setSession(token,username);
  if(token&&API_BASE)api('/api/me').then(me=>{
    setSession(token,me.username);
  }).catch(()=>setSession('',''));
})();


