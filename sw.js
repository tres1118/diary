// 앱 화면 파일만 보관해 인터넷 없이도 열리게 한다. 일기 내용은 여기 저장하지 않는다.
const C='diary-app-5',F=['./','app.js','ocr.js','config.js','style.css','manifest.webmanifest','icon-192.png','icon-512.png'];
addEventListener('install',e=>{skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(F.map(u=>new Request(u,{cache:'reload'})))))});
addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('diary-app-')&&x!==C).map(x=>caches.delete(x)))).then(()=>clients.claim())));
addEventListener('fetch',e=>{
  const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin)return;
  // 글자 읽기 파일은 크고 바뀌지 않으므로 처음 쓸 때 한 번만 받는다
  if(u.pathname.includes('/ocr/'))return e.respondWith(caches.open('diary-ocr-1').then(async c=>{const h=await c.match(e.request.url);if(h)return h;const r=await fetch(e.request.url);if(r.ok)await c.put(e.request.url,r.clone());return r}));
  e.respondWith(fetch(e.request.url,{cache:'no-cache'}).then(r=>{if(r.ok&&!u.search){const x=r.clone();e.waitUntil(caches.open(C).then(c=>c.put(e.request,x)))}return r}).catch(async()=>await caches.match(e.request,{ignoreSearch:true})||(e.request.mode==='navigate'?caches.match('./'):Response.error())));
});
