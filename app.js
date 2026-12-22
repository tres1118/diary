'use strict';
const $=i=>document.getElementById(i),ON=(i,f)=>{$(i).onclick=f};
/* ---------- 암호화 ----------
   일기 열쇠(raw)는 무작위로 만든다. 구글과 백업에는 긴 복구 코드로 잠근 열쇠(vault)만 나간다.
   4자리 비밀번호로 잠근 열쇠(pin)와 지문으로 잠근 열쇠(finger)는 이 휴대폰 밖으로 나가지 않는다.
   기록은 모두 AES-GCM으로 잠근 뒤에만 저장하고 내보낸다. */
const te=new TextEncoder(),td=new TextDecoder(),S=crypto.subtle,rnd=n=>crypto.getRandomValues(new Uint8Array(n));
const b64=u=>{let s='';u=new Uint8Array(u);for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode(...u.subarray(i,i+32768));return btoa(s)};
const un64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const hex=u=>[...new Uint8Array(u)].map(x=>x.toString(16).padStart(2,'0')).join('');
async function seal(k,data,label){const iv=rnd(12);return{iv:b64(iv),ct:b64(await S.encrypt({name:'AES-GCM',iv,additionalData:te.encode(label)},k,data))}}
const unseal=async(k,o,label)=>new Uint8Array(await S.decrypt({name:'AES-GCM',iv:un64(o.iv),additionalData:te.encode(label)},k,un64(o.ct)));
async function pwKey(p,salt,iter){const k=await S.importKey('raw',te.encode(p.normalize('NFC')),'PBKDF2',false,['deriveKey']);return S.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:iter},k,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
async function sub(bytes,info,alg,use){const k=await S.importKey('raw',bytes,'HKDF',false,['deriveKey']);return S.deriveKey({name:'HKDF',hash:'SHA-256',salt:new Uint8Array(32),info:te.encode(info)},k,alg,false,use)}
const AES={name:'AES-GCM',length:256};
let raw=null,key=null,mac=null;
async function setKey(r){const k=await sub(r,'records',AES,['encrypt','decrypt']),m=await sub(r,'names',{name:'HMAC',hash:'SHA-256',length:256},['sign']);raw=r;key=k;mac=m}
const ABC='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode=()=>[...rnd(20)].map((x,i)=>(i&&i%5===0?'-':'')+ABC[x%32]).join('');
const cleanCode=s=>s.toUpperCase().replace(/[^A-Z0-9]/g,'').replace(/.{5}(?=.)/g,'$&-');
// setKey 다음에 부른다. 복구 코드는 일기 열쇠로 잠가 두어, 연 뒤에만 다시 볼 수 있다.
async function makeVault(code,vid,r,after=0){const salt=rnd(16),iter=600000;return{v:2,vid,t:Math.max(Date.now(),after+1),salt:b64(salt),iter,...await seal(await pwKey(code,salt,iter),r,'vault:'+vid),code:await seal(key,te.encode(code),'code:'+vid)}}
// 4자리는 짧으므로, 꺼낼 수 없게 만든 이 휴대폰 전용 열쇠로 한 겹 더 잠근다.
async function savePin(p,vid,r){
  let dev=await meta('dev');if(!dev){dev=await S.generateKey(AES,false,['encrypt','decrypt']);await setMeta('dev',dev)}
  const salt=rnd(16),iter=600000,a=await seal(await pwKey(p,salt,iter),r,'pin:'+vid);
  await setMeta('pin',{salt:b64(salt),iter,...await seal(dev,te.encode(JSON.stringify(a)),'dev:'+vid)});await setMeta('fail',null);
}
async function openPin(p,vid){
  const o=await meta('pin'),dev=await meta('dev');if(!o||!dev)return null;
  const a=JSON.parse(td.decode(await unseal(dev,o,'dev:'+vid)));
  try{return await unseal(await pwKey(p,un64(o.salt),o.iter),a,'pin:'+vid)}catch{return null}
}
// 틀린 횟수는 앱을 껐다 켜도 남는다
async function tryPin(p){
  const f=await meta('fail')||{n:0,until:0},left=Math.ceil((f.until-Date.now())/1000);
  if(left>0)return{msg:`${left>60?Math.ceil(left/60)+'분':left+'초'} 뒤에 다시 해 주세요.`};
  const r=await openPin(p,vault.vid);if(r){await setMeta('fail',null);return{r}}
  f.n++;const w=f.n%5?0:f.n>=15?3600:f.n>=10?300:30;f.until=Date.now()+w*1000;await setMeta('fail',f);
  return{msg:w?`${f.n}번 틀렸습니다. ${w<60?w+'초':w/60+'분'} 뒤에 다시 해 주세요.`:'비밀번호가 맞지 않습니다.'};
}
async function openVault(p,v){try{return await unseal(await pwKey(p,un64(v.salt),v.iter),v,'vault:'+v.vid)}catch{return null}}
const okVault=v=>v&&/^[0-9a-f]{32}$/.test(v.vid)&&Number.isFinite(v.t)&&Number.isInteger(v.iter)&&v.iter>=100000&&v.iter<=5000000&&[v.salt,v.iv,v.ct].every(x=>typeof x==='string');
const okRec=r=>r&&/^[0-9a-f]{32}$/.test(r.id)&&(r.kind==='e'||r.kind==='p')&&Number.isFinite(r.t)&&(r.del===true||(typeof r.iv==='string'&&typeof r.ct==='string'));

/* ---------- 휴대폰 안 저장소 ---------- */
const idb=new Promise((y,n)=>{const q=indexedDB.open('my-diary',1);q.onupgradeneeded=()=>{q.result.createObjectStore('meta');q.result.createObjectStore('rec',{keyPath:'id'})};q.onsuccess=()=>y(q.result);q.onerror=()=>n(q.error)});
async function tx(st,mode,f){const d=await idb;return new Promise((y,n)=>{const t=d.transaction(st,mode),q=f(t.objectStore(st));t.oncomplete=()=>y(q?.result);t.onerror=t.onabort=()=>n(t.error)})}
const meta=k=>tx('meta','readonly',s=>s.get(k)),setMeta=(k,v)=>tx('meta','readwrite',s=>v===null?s.delete(k):s.put(v,k));
const rec=i=>tx('rec','readonly',s=>s.get(i)),ids=()=>tx('rec','readonly',s=>s.getAllKeys());
// 더 새로운 기록만 덮어쓴다
async function putNewer(r){let did=false;await tx('rec','readwrite',s=>{const g=s.get(r.id);g.onsuccess=()=>{if(!g.result||g.result.t<r.t){did=true;s.put(r)}}});return did}
async function eachRec(f){for(const i of await ids()){const r=await rec(i);if(r)await f(r)}}

/* ---------- 화면 상태 ---------- */
const iso=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const today=()=>iso(new Date()),long=s=>{const[y,m,d]=s.split('-').map(Number);return `${y}년 ${m}월 ${d}일 ${'일월화수목금토'[new Date(y,m-1,d).getDay()]}요일`};
const M=[['good','좋음','#ffc94d','M11 20q6 7 12 0'],['calm','평온','#9fd6c2','M12 21q5 4 10 0'],['soso','보통','#d9cbd0','M12 22h10'],['tired','지침','#b3b9e6','M12 23q2.5-3 5 0t5 0'],['sad','속상함','#f59a8b','M11 24q6-6 12 0']];
let entries={},dirty={},cur=today(),view=cur.slice(0,7),vault=null,open=false,timer,idle,away=0,picking=false,gone=null,trash=[],shown='',urls={};
const norm=v=>({text:String(v?.text??''),mood:String(v?.mood??''),photos:Array.isArray(v?.photos)?v.photos.filter(x=>/^[0-9a-f]{32}$/.test(x)):[]});
const get=d=>dirty[d]||entries[d]||norm(),full=e=>!!(e.text.trim()||e.mood||e.photos.length);
const dates=()=>[...new Set([...Object.keys(entries),...Object.keys(dirty)])].filter(d=>full(get(d))).sort().reverse();
const say=(t,bad)=>{$('status').textContent=t;$('retry').hidden=!bad},gsay=t=>{$('gmsg').textContent=t},ssay=t=>{$('smsg').textContent=t};
$('moods').innerHTML=M.map(([k,n,c,p])=>`<button data-m="${k}" aria-pressed="false"><svg viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="15" fill="${c}"/><g fill="none" stroke="#2a1a20" stroke-width="2" stroke-linecap="round"><path d="M12 13v2M22 13v2"/><path d="${p}"/></g></svg>${n}</button>`).join('');

async function photo(id){
  if(urls[id])return urls[id];
  const r=await rec(id);if(!r||r.del)throw 0;
  const u=URL.createObjectURL(new Blob([await unseal(key,r,'p:'+id)],{type:'image/jpeg'}));
  if(!open){URL.revokeObjectURL(u);throw 0}return urls[id]=u;
}
function page(){
  if(!open)return;const e=get(cur);$('day').textContent=long(cur);
  if($('text').value!==e.text)$('text').value=e.text;
  for(const b of $('moods').children)b.setAttribute('aria-pressed',b.dataset.m===e.mood);
  const k=cur+e.photos;
  if(k!==shown){shown=k;$('pics').replaceChildren(...e.photos.map((id,i)=>{const b=document.createElement('button');b.dataset.p=id;b.textContent='여는 중…';photo(id).then(u=>{const m=new Image();m.alt=`사진 ${i+1} 크게 보기`;m.src=u;b.replaceChildren(m)}).catch(()=>{b.textContent='사진이 아직 없음'});return b}))}
  $('del').hidden=!full(e);$('undo').hidden=!(gone&&gone.d===cur);
}
function side(){
  if(!open)return;const[y,m]=view.split('-').map(Number),t=today();$('ym').textContent=`${y}년 ${m}월`;$('next').disabled=view>=t.slice(0,7);
  const c=[...'일월화수목금토'].map(x=>{const s=document.createElement('span');s.textContent=x;return s});
  for(let i=new Date(y,m-1,1).getDay();i--;)c.push(document.createElement('span'));
  for(let i=1,n=new Date(y,m,0).getDate();i<=n;i++){
    const d=view+'-'+String(i).padStart(2,'0'),e=get(d),f=full(e),b=document.createElement('button'),k=document.createElement('i');
    b.dataset.d=d;b.className=(f?'has ':'')+(d===t?'now':'');b.disabled=d>t;b.setAttribute('aria-label',`${m}월 ${i}일${f?', 일기 있음':''}`);if(d===cur)b.setAttribute('aria-current','date');
    k.textContent=i;if(f)k.style.setProperty('--c',M.find(x=>x[0]===e.mood)?.[2]||'#ead9b0');b.append(k);c.push(b);
  }
  $('cal').replaceChildren(...c);
  const q=$('q').value.trim().toLowerCase(),all=dates(),hit=q?all.filter(d=>get(d).text.toLowerCase().includes(q)):all.slice(0,6);
  $('list').replaceChildren(...hit.slice(0,100).map(d=>{const b=document.createElement('button'),s=document.createElement('small'),p=document.createElement('span'),x=get(d).text.replace(/\s+/g,' ').trim(),k=q?Math.max(0,x.toLowerCase().indexOf(q)-8):0;
    b.dataset.d=d;s.textContent=long(d);p.textContent=x?(k?'…':'')+x.slice(k,k+80):M.find(z=>z[0]===get(d).mood)?.[1]||'사진';b.append(s,p);return b}));
  if(!hit.length){const p=document.createElement('p');p.textContent=q?'검색 결과가 없습니다.':'아직 쓴 일기가 없습니다. 오늘 있었던 일 한 줄부터 적어 보세요.';$('list').append(p)}
}

/* ---------- 쓰기와 저장 ---------- */
let chain=Promise.resolve();
const flush=()=>chain=chain.then(doFlush);
async function store(id,kind,data){const old=await rec(id),t=Math.max(Date.now(),(old?.t||0)+1);await tx('rec','readwrite',s=>s.put(data?{id,kind,t,...data}:{id,kind,t,del:true}))}
async function doFlush(){
  clearTimeout(timer);if(!key)return;const list=Object.keys(dirty);
  try{
    for(const d of list){const v=dirty[d],id=hex(await S.sign('HMAC',mac,te.encode('e:'+d))).slice(0,32);
      await store(id,'e',full(v)?await seal(key,te.encode(JSON.stringify({date:d,...v})),'e:'+id):null);
      if(full(v))entries[d]=v;else delete entries[d];if(dirty[d]===v)delete dirty[d]}
    if(trash.length&&!Object.keys(dirty).length){const used=new Set(Object.values(entries).flatMap(e=>e.photos)),x=[...new Set(trash)].filter(i=>!used.has(i));trash=[];for(const i of x){await store(i,'p',null);if(urls[i]){URL.revokeObjectURL(urls[i]);delete urls[i]}}if(x.length)soon()}
    if(list.length){const n=new Date();say(`${n.getHours()}:${String(n.getMinutes()).padStart(2,'0')}에 휴대폰에 저장했습니다.`);soon()}
  }catch{say('저장하지 못했습니다. 휴대폰 저장 공간을 확인하고 다시 저장해 주세요.',true)}
  if(Object.keys(dirty).length&&$('retry').hidden)timer=setTimeout(flush,700);
}
function drop(){if(gone){trash.push(...gone.v.photos);gone=null}}
function edit(v,d=cur){dirty[d]={...get(d),...v};drop();say('저장 중…');page();side();clearTimeout(timer);timer=setTimeout(flush,700)}
function go(d){drop();flush();cur=d;view=d.slice(0,7);page();side()}
$('text').oninput=e=>edit({text:e.target.value});
$('moods').onclick=e=>{const b=e.target.closest('button');if(b)edit({mood:get(cur).mood===b.dataset.m?'':b.dataset.m})};
for(const i of['cal','list'])$(i).onclick=e=>{const b=e.target.closest('[data-d]');if(b&&!b.disabled){go(b.dataset.d);$('day').scrollIntoView({block:'nearest'})}};
ON('today',()=>{go(today());$('text').focus()});ON('retry',()=>{$('retry').hidden=true;flush()});
const step=n=>{const[y,m]=view.split('-').map(Number);view=iso(new Date(y,m-1+n,1)).slice(0,7);side()};
ON('prev',()=>step(-1));ON('next',()=>step(1));$('q').oninput=side;
ON('del',()=>{const old={d:cur,v:get(cur)};edit(norm());gone=old;page()});
ON('undo',()=>{const v=gone.v;gone=null;edit(v)});
async function shrink(f){
  const u=URL.createObjectURL(f);
  try{const m=new Image();m.src=u;await m.decode();const k=Math.min(1,1600/Math.max(m.naturalWidth,m.naturalHeight)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(m.naturalWidth*k));c.height=Math.max(1,Math.round(m.naturalHeight*k));
    const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(m,0,0,c.width,c.height);const b=await new Promise(r=>c.toBlob(r,'image/jpeg',.85));if(!b)throw 0;return new Uint8Array(await b.arrayBuffer())}
  finally{URL.revokeObjectURL(u)}
}
ON('add',()=>{picking=true;$('file').click()});
$('file').addEventListener('cancel',()=>{picking=false});
$('file').onchange=e=>{picking=false;const fs=[...e.target.files];e.target.value='';addFiles(fs)};
async function addFiles(fs){
  const d=cur;let bad='';$('add').disabled=true;
  for(const f of fs){
    if(!open||!key)break;say('사진을 넣는 중…');let u;
    try{u=await shrink(f)}catch{bad='열 수 없는 사진 형식입니다. JPG나 PNG로 바꿔서 넣어 주세요.';continue}
    try{const id=hex(rnd(16));await store(id,'p',await seal(key,u,'p:'+id));edit({photos:[...get(d).photos,id]},d)}catch{bad='사진을 저장하지 못했습니다. 저장 공간을 확인해 주세요.';break}
  }
  $('add').disabled=false;await flush();if(bad)say(bad);
}
$('pics').onclick=e=>{const b=e.target.closest('button');if(b){$('big').dataset.p=b.dataset.p;if(urls[b.dataset.p])$('bigimg').src=urls[b.dataset.p];else $('bigimg').removeAttribute('src');$('big').showModal()}};
ON('rm',()=>{const old={d:cur,v:get(cur)};$('big').close();edit({photos:old.v.photos.filter(x=>x!==$('big').dataset.p)});gone=old;page()});
for(const b of document.querySelectorAll('[data-x]'))b.onclick=()=>b.closest('dialog').close();

/* ---------- 열고 잠그기 ---------- */
async function load(){
  const out={};let bad=0;
  await eachRec(async r=>{if(r.kind!=='e'||r.del)return;try{const v=JSON.parse(td.decode(await unseal(key,r,'e:'+r.id)));if(/^\d{4}-\d\d-\d\d$/.test(v.date))out[v.date]=norm(v)}catch{bad++}});
  entries=out;return bad;
}
function bump(){clearTimeout(idle);idle=setTimeout(shut,300000)}
async function enter(r){
  await setKey(r);const bad=await load();open=true;cur=today();view=cur.slice(0,7);
  $('gate').hidden=true;$('book').hidden=$('bar').hidden=false;page();side();gstat();bump();
  say(bad?`일기 ${bad}편을 열지 못했습니다. 백업 파일이 있으면 합쳐 보세요.`:full(get(cur))?'저장된 일기입니다.':'쓰면 자동으로 저장됩니다.');
  sync();
}
async function shut(){
  if(!open)return;clearTimeout(idle);open=false;for(const d of document.querySelectorAll('dialog'))d.close();
  $('book').hidden=$('bar').hidden=true;$('gate').hidden=false;gsay('잠그는 중…');drop();await flush();
  if(Object.keys(dirty).length){open=true;$('book').hidden=$('bar').hidden=false;$('gate').hidden=true;page();side();return}
  raw=key=mac=null;entries={};shown='';for(const i in urls)URL.revokeObjectURL(urls[i]);urls={};
  $('bigimg').removeAttribute('src');$('text').value=$('q').value='';for(const i of['list','pics','cal'])$(i).replaceChildren();gate();
}
async function gate(){
  vault=await meta('vault')||null;$('openf').hidden=!vault;$('newf').hidden=!!vault;$('fromG').hidden=!GOOGLE_CLIENT_ID;
  $('restf').hidden=true;
  if(!vault)gsay('나만 여는 일기장을 만듭니다.');
  else if(!await meta('pin'))restore(false);
  else{$('finger').hidden=!await meta('finger');gsay('일기장이 잠겨 있습니다.')}
}
function restore(can){
  $('openf').hidden=true;$('restf').hidden=false;$('rback').hidden=!can;$('r0').placeholder=vault.v===2?'복구 코드':'전에 쓰던 비밀번호';
  gsay(vault.v===2?'종이에 적어 둔 복구 코드와 새 비밀번호를 넣어 주세요.':'전에 쓰던 비밀번호와 새 4자리 비밀번호를 넣어 주세요.');
}
ON('lockb',shut);
for(const t of['keydown','pointerdown'])addEventListener(t,()=>{if(open)bump()},true);
const awayMax=()=>picking?300000:60000;
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){if(open)flush();const t=away=Date.now();setTimeout(()=>{if(document.hidden&&away===t)shut()},awayMax())}
  else if(away&&Date.now()-away>awayMax())shut();
});
$('openf').onsubmit=async e=>{
  e.preventDefault();const p=$('pw').value;$('pw').value='';if(!p||!vault)return;
  gsay('확인 중…');try{const x=await tryPin(p);if(x.r)await enter(x.r);else gsay(x.msg)}catch{gsay('열지 못했습니다. "비밀번호를 잊었어요"를 눌러 복구 코드로 열어 주세요.')}
};
$('pw').oninput=()=>{if($('pw').value.length===4)$('openf').requestSubmit()};
ON('forgot',()=>restore(true));ON('rback',gate);
const badPin=(a,b)=>!/^[0-9]{4}$/.test(a)?'비밀번호는 숫자 4자리여야 합니다.':a!==b?'비밀번호 두 개가 서로 다릅니다.':'';
async function showCode(first){
  try{$('code').textContent=td.decode(await unseal(key,vault.code,'code:'+vault.vid))}catch{return say('복구 코드를 읽지 못했습니다.')}
  $('cgo').hidden=!(first&&GOOGLE_CLIENT_ID&&!await meta('google'));$('cd').showModal();
}
$('cd').addEventListener('close',()=>{$('code').textContent=''});
$('restf').onsubmit=async e=>{
  e.preventDefault();const a=$('r1').value,m=badPin(a,$('r2').value);if(m)return gsay(m);
  gsay('확인 중…');const old=vault.v!==2,r=await openVault(old?$('r0').value:cleanCode($('r0').value),vault);
  if(!r)return gsay(old?'전에 쓰던 비밀번호가 맞지 않습니다.':'복구 코드가 맞지 않습니다.');
  $('r0').value=$('r1').value=$('r2').value='';
  try{await savePin(a,vault.vid,r);if(old){await setKey(r);vault=await makeVault(newCode(),vault.vid,r,vault.t);await setMeta('vault',vault)}await enter(r);if(old)showCode(true)}catch{gsay('새 비밀번호를 저장하지 못했습니다.')}
};
$('newf').onsubmit=async e=>{
  e.preventDefault();const a=$('n1').value,m=badPin(a,$('n2').value);if(m)return gsay(m);
  $('n1').value=$('n2').value='';gsay('만드는 중…');
  try{const r=rnd(32),vid=hex(rnd(16));await setKey(r);await savePin(a,vid,r);vault=await makeVault(newCode(),vid,r);await setMeta('vault',vault);navigator.storage?.persist?.().catch(()=>{});await enter(r);showCode(true)}catch{gsay('만들지 못했습니다. 시크릿 창이 아닌 크롬에서 다시 열어 주세요.')}
};

/* ---------- 지문 ---------- */
const prfIn=s=>({prf:{eval:{first:s}}});
async function askFinger(f){
  const c=await navigator.credentials.get({publicKey:{challenge:rnd(32),allowCredentials:[{type:'public-key',id:un64(f.cred)}],userVerification:'required',timeout:60000,extensions:prfIn(un64(f.salt))}});
  const x=c.getClientExtensionResults().prf?.results?.first;return x?new Uint8Array(x):null;
}
ON('finger',async()=>{
  const f=await meta('finger');if(!f)return;gsay('지문을 대 주세요.');
  try{const x=await askFinger(f);if(!x)throw 0;await enter(await unseal(await sub(x,'finger',AES,['decrypt']),f,'finger:'+vault.vid))}catch{gsay('지문으로 열지 못했습니다. 다시 하거나 비밀번호를 넣어 주세요.')}
});
ON('fset',async()=>{
  if(await meta('finger')){await setMeta('finger',null);ssay('지문으로 열기를 껐습니다.');return settings()}
  if(!window.PublicKeyCredential)return ssay('이 브라우저는 지문 열기를 지원하지 않습니다. 크롬에서 열어 주세요.');
  try{
    const salt=rnd(32),c=await navigator.credentials.create({publicKey:{challenge:rnd(32),rp:{name:'나의 일기장'},user:{id:rnd(16),name:'나의 일기장',displayName:'나의 일기장'},pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],authenticatorSelection:{authenticatorAttachment:'platform',residentKey:'required',userVerification:'required'},timeout:120000,extensions:prfIn(salt)}});
    const p=c.getClientExtensionResults().prf,f={cred:b64(c.rawId),salt:b64(salt)};
    let x=p?.results?.first?new Uint8Array(p.results.first):null;
    if(!x&&p?.enabled!==false){ssay('한 번 더 지문을 대 주세요.');x=await askFinger(f)}
    if(!x)return ssay('이 휴대폰에서는 지문으로 일기를 안전하게 열 수 없습니다. 비밀번호를 써 주세요.');
    if(!raw)return;
    await setMeta('finger',{...f,...await seal(await sub(x,'finger',AES,['encrypt']),raw,'finger:'+vault.vid)});ssay('이제 지문으로 열 수 있습니다.');settings();
  }catch{ssay('지문 등록이 취소되었거나 되지 않았습니다.')}
});

/* ---------- 설정, 비밀번호, 백업 ---------- */
let prompt=null;
addEventListener('beforeinstallprompt',e=>{e.preventDefault();prompt=e;$('inst').hidden=false});
ON('inst',async()=>{if(!prompt)return;prompt.prompt();await prompt.userChoice;prompt=null;$('inst').hidden=true});
const HOME=location.origin+location.pathname.replace(/index\.html$/,'');$('uo').textContent=location.origin;$('ur').textContent=HOME;
async function settings(){$('fset').textContent=await meta('finger')?'지문으로 열기 끄기':'지문으로 열기 켜기';$('gset').textContent=await meta('google')?'구글 드라이브 연결 끊기 (이 휴대폰만)':'구글 드라이브 연결'}
ON('setb',async()=>{ssay('');await settings();$('setd').showModal()});
const wipe=()=>{for(const i of['p0','p1','p2'])$(i).value='';$('pmsg').textContent=''};$('pwd').addEventListener('close',wipe);
ON('pset',()=>{$('setd').close();$('pwd').showModal()});
$('pwf').onsubmit=async e=>{
  e.preventDefault();const p=$('pmsg'),a=$('p1').value,m=badPin(a,$('p2').value);if(m){p.textContent=m;return}
  p.textContent='확인 중…';
  try{const x=await tryPin($('p0').value);if(!x.r){p.textContent=x.msg;return}await savePin(a,vault.vid,x.r);$('pwd').close();say('비밀번호를 바꿨습니다.')}catch{p.textContent='바꾸지 못했습니다.'}
};
ON('cset',()=>{$('setd').close();showCode(false)});ON('cgo',()=>{$('cd').close();$('gset').click()});
ON('exp',async()=>{
  ssay('백업 파일을 만드는 중…');
  try{await flush();const parts=[`{"app":"my-diary","v":1,"vault":${JSON.stringify(vault)},"recs":[`];let n=0;await eachRec(r=>{parts.push(new Blob([(n++?',\n':'')+JSON.stringify(r)]))});parts.push(']}');
    const a=document.createElement('a'),u=URL.createObjectURL(new Blob(parts,{type:'application/json'}));a.href=u;a.download=`diary-backup-${today()}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(u),60000);ssay('백업 파일을 내려받았습니다. 다른 휴대폰에서 열려면 복구 코드가 필요합니다.')}
  catch{ssay('백업 파일을 만들지 못했습니다.')}
});
const pickB=()=>{picking=true;$('bfile').click()};ON('imp',pickB);ON('fromF',pickB);$('bfile').addEventListener('cancel',()=>{picking=false});
$('bfile').onchange=async e=>{
  picking=false;const f=e.target.files[0];e.target.value='';if(!f)return;const tell=t=>open?ssay(t):gsay(t);
  try{
    tell('백업 파일을 읽는 중…');const j=JSON.parse(await f.text());if(j.app!=='my-diary'||!okVault(j.vault)||!Array.isArray(j.recs)||!j.recs.every(okRec))throw 0;
    const v=await meta('vault');if(v&&v.vid!==j.vault.vid)return tell('다른 일기장의 백업 파일이라 합칠 수 없습니다.');
    await flush();let n=0;for(const r of j.recs)if(await putNewer(r))n++;
    if(!v){await setMeta('vault',j.vault);await gate();gsay('가져왔습니다. '+$('gmsg').textContent)}
    else if(open){await load();shown='';page();side();ssay(n?`기록 ${n}개를 합쳤습니다.`:'이미 모두 들어 있습니다.');soon()}
  }catch{tell('이 일기장의 백업 파일이 아니거나 파일이 손상되었습니다.')}
};

/* ---------- 구글 드라이브 (잠긴 기록만 오간다) ---------- */
const API='https://www.googleapis.com/',SCOPE='https://www.googleapis.com/auth/drive.appdata';
let tok=null,syncing=false,again=false,stimer,note='';
try{const s=JSON.parse(sessionStorage.gtok||'null');if(s&&s.exp>Date.now())tok=s.t}catch{}
async function login(){
  await flush();if(Object.keys(dirty).length)return;
  const st=hex(rnd(16));localStorage.gstate=st;
  location.href='https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({client_id:GOOGLE_CLIENT_ID,redirect_uri:HOME,response_type:'token',scope:SCOPE,state:st});
}
function back(){
  if(!/(access_token|error)=/.test(location.hash))return'';
  const h=new URLSearchParams(location.hash.slice(1)),st=localStorage.gstate;history.replaceState(null,'',HOME);localStorage.removeItem('gstate');
  if(!st||h.get('state')!==st)return'';if(!h.get('access_token'))return'구글 로그인이 취소되었습니다.';
  if(!(h.get('scope')||SCOPE).split(' ').includes(SCOPE))return'드라이브 저장 권한을 허용해야 구글에 저장할 수 있습니다.';
  tok=h.get('access_token');sessionStorage.gtok=JSON.stringify({t:tok,exp:Date.now()+(Number(h.get('expires_in'))-60)*1000});return'ok';
}
async function api(p,o={}){
  const r=await fetch(API+p,{...o,headers:{...o.headers,Authorization:'Bearer '+tok}});
  if(r.status===401){tok=null;sessionStorage.removeItem('gtok');throw{login:1}}if(!r.ok)throw{status:r.status};return r.json();
}
async function remote(){
  const m={};let pt='';
  do{const j=await api('drive/v3/files?'+new URLSearchParams({spaces:'appDataFolder',pageSize:1000,fields:'nextPageToken,files(id,name,appProperties)',...(pt&&{pageToken:pt})}));
    for(const f of j.files||[]){const t=Number(f.appProperties?.t)||0;if(!m[f.name]||m[f.name].t<t)m[f.name]={fid:f.id,t}}pt=j.nextPageToken}while(pt);
  return m;
}
const fetchFile=f=>api(`drive/v3/files/${encodeURIComponent(f.fid)}?alt=media`);
function send(name,o,old){
  const b='x'+hex(rnd(12)),info={appProperties:{t:String(o.t)},...(!old&&{name,parents:['appDataFolder']})};
  return api(`upload/drive/v3/files${old?'/'+encodeURIComponent(old.fid):''}?uploadType=multipart&fields=id`,{method:old?'PATCH':'POST',headers:{'Content-Type':'multipart/related; boundary='+b},body:`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(info)}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(o)}\r\n--${b}--`});
}
async function gstat(){
  const g=await meta('google');$('syncb').hidden=!GOOGLE_CLIENT_ID||!g||!!tok;$('syncb').textContent='구글에 다시 로그인하고 저장';
  $('gstat').textContent=note||(!g?'지금은 이 휴대폰에만 저장됩니다.':tok?'':'구글 로그인이 끝나 새 일기는 휴대폰에만 있습니다.');
}
const soon=()=>{clearTimeout(stimer);stimer=setTimeout(sync,4000)};
async function sync(){
  if(!tok||!GOOGLE_CLIENT_ID||!await meta('google'))return gstat();
  if(syncing){again=true;return}syncing=true;let got=0;
  try{
    note='구글과 맞추는 중…';gstat();const R=await remote();let v=await meta('vault');
    if(R.vault){const x=await fetchFile(R.vault);if(!okVault(x))throw{msg:'드라이브의 일기장 정보가 손상되었습니다.'};
      if(!v){await setMeta('vault',x);v=x}else if(x.vid!==v.vid)throw{msg:'드라이브에 다른 일기장이 이미 있어서 저장하지 않았습니다.'};
      if(x.t>v.t){await setMeta('vault',x);if(vault)vault=x}else if(x.t<v.t)await send('vault',v,R.vault)}
    else if(v)await send('vault',v);
    else throw{msg:'드라이브에 저장된 일기장이 없습니다.',none:1};
    delete R.vault;let n=0;const mine=new Set(await ids()),all=[...new Set([...mine,...Object.keys(R)])].filter(i=>/^[0-9a-f]{32}$/.test(i));
    const work=async()=>{for(let i;i=all.pop();){
      const l=mine.has(i)?await rec(i):null,r=R[i];
      if(l&&(!r||r.t<l.t))await send(i,l,r);
      else if(r&&(!l||r.t>l.t)){const x=await fetchFile(r);if(okRec(x)&&x.id===i&&await putNewer(x))got++}
      if(++n%10===0){note=`구글과 맞추는 중… ${n}개`;gstat()}}};
    await Promise.all([work(),work(),work(),work()]);
    const d=new Date();note=`구글 드라이브에 저장됨 (${d.getHours()}:${String(d.getMinutes()).padStart(2,'0')})`;
    if(got&&open){await flush();await load();shown='';page();side()}
  }catch(e){
    if(e?.none&&!await meta('vault'))await setMeta('google',null);
    note=e?.login?'':e?.msg||(e?.status===403?'구글이 저장을 거절했습니다. Drive API 사용 설정과 드라이브 용량을 확인해 주세요.':'구글에 저장하지 못했습니다. 휴대폰에는 저장되어 있고, 다음에 다시 시도합니다.');
    if(!open)gsay(note||'구글에 다시 로그인해 주세요.');
  }
  syncing=false;gstat();if(again){again=false;soon()}
}
ON('syncb',login);ON('fromG',async()=>{await setMeta('google',true);login()});
ON('gset',async()=>{
  if(await meta('google')){await setMeta('google',null);tok=null;note='';sessionStorage.removeItem('gtok');ssay('연결을 끊었습니다. 드라이브에 이미 올린 암호문은 그대로 있습니다.');settings();return gstat()}
  if(!GOOGLE_CLIENT_ID)return ssay('먼저 구글 등록을 하고 config.js에 클라이언트 ID를 넣어야 합니다. 안내서를 봐 주세요.');
  await setMeta('google',true);login();
});
addEventListener('online',soon);

(async()=>{
  const b=back();
  try{await gate()}catch{return gsay('저장 공간을 열 수 없습니다. 시크릿 창이 아닌 크롬에서 열어 주세요.')}
  if(b&&b!=='ok'){if(!vault)await setMeta('google',null);gsay(b)}
  if(b==='ok'&&!vault){gsay('구글 드라이브에서 일기를 가져오는 중…');await sync();if(await meta('vault')){await gate();gsay('가져왔습니다. '+$('gmsg').textContent)}}
  else if(b==='ok'){gsay('구글 로그인이 되었습니다. 일기장을 열어 주세요.');sync()}
  if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
})();
