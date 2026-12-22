'use strict';
/* 책 문구 찍기: 사진을 휴대폰 안에서만 읽는다. 사진과 글은 밖으로 나가지 않는다. */
let shotFile=null,shotImg=null,turn=0,box=null,ocrRun=0,ocrW=null,lastBook='';
const osay=t=>{$('omsg').textContent=t};
const pickShot=i=>{picking=true;$(i).click()};
ON('quote',()=>pickShot('cam'));ON('oagain',()=>pickShot('cam'));ON('oalbum',()=>pickShot('album'));
for(const i of['cam','album']){$(i).addEventListener('cancel',()=>{picking=false});$(i).onchange=async e=>{
  picking=false;const f=e.target.files[0];e.target.value='';if(!f)return;if(!open)return gsay('자리를 비운 사이 잠겼습니다. 연 뒤에 다시 찍어 주세요.');
  const u=URL.createObjectURL(f);
  try{const m=new Image();m.src=u;await m.decode();shotFile=f;shotImg=await createImageBitmap(m);turn=0;stage(1);if(!$('od').open)$('od').showModal();draw();osay('원하는 문구를 손가락으로 네모나게 감싸 주세요.')}
  catch{say('열 수 없는 사진입니다.')}finally{URL.revokeObjectURL(u)}
}}
function stage(n){$('ocrop').hidden=n!==1;$('oedit').hidden=n!==2}
function page0(max){ // 돌린 사진을 그린다
  const s=turn%2,W=s?shotImg.height:shotImg.width,H=s?shotImg.width:shotImg.height,k=Math.min(1,max/Math.max(W,H)),c=document.createElement('canvas');
  c.width=Math.round(W*k);c.height=Math.round(H*k);const g=c.getContext('2d',{willReadFrequently:true});g.translate(c.width/2,c.height/2);g.rotate(turn*Math.PI/2);g.scale(k,k);g.drawImage(shotImg,-shotImg.width/2,-shotImg.height/2);return c;
}
let base=null;
function draw(fresh=true){
  if(!shotImg)return;const c=$('ocv');if(fresh){base=page0(1100);c.width=base.width;c.height=base.height;box=null}
  const g=c.getContext('2d');g.drawImage(base,0,0);
  if(box){const[x,y,w,h]=rect(c.width,c.height);g.fillStyle='#0009';g.fillRect(0,0,c.width,y);g.fillRect(0,y+h,c.width,c.height);g.fillRect(0,y,x,h);g.fillRect(x+w,y,c.width,h);g.strokeStyle='#f2b632';g.lineWidth=5;g.strokeRect(x,y,w,h)}
}
const rect=(W,H)=>{const b=box||[0,0,1,1],x=Math.min(b[0],b[2]),y=Math.min(b[1],b[3]);return[x*W,y*H,Math.abs(b[2]-b[0])*W,Math.abs(b[3]-b[1])*H].map(Math.round)};
const at0=e=>{const r=$('ocv').getBoundingClientRect(),f=v=>Math.min(1,Math.max(0,v));return[f((e.clientX-r.left)/r.width),f((e.clientY-r.top)/r.height)]};
let drag=false;
$('ocv').onpointerdown=e=>{drag=true;$('ocv').setPointerCapture(e.pointerId);box=[...at0(e),...at0(e)];draw(false)};
$('ocv').onpointermove=e=>{if(drag){const p=at0(e);box[2]=p[0];box[3]=p[1];draw(false)}};
$('ocv').onpointerup=$('ocv').onpointercancel=()=>{drag=false;if(box&&(Math.abs(box[2]-box[0])<.05||Math.abs(box[3]-box[1])<.015))box=null;draw(false)};
ON('oturn',()=>{turn=(turn+1)%4;draw()});

// 그림자를 지우고 글자를 또렷하게
function flatten(c){
  const w=c.width,h=c.height,g=c.getContext('2d',{willReadFrequently:true}),im=g.getImageData(0,0,w,h),d=im.data,G=new Float32Array(w*h);
  for(let i=0;i<G.length;i++)G[i]=.3*d[4*i]+.59*d[4*i+1]+.11*d[4*i+2];
  const B=24,bw=Math.ceil(w/B),bh=Math.ceil(h/B);let P=new Float32Array(bw*bh);
  for(let y=0;y<bh;y++)for(let x=0;x<bw;x++){const v=[];for(let j=y*B;j<Math.min(h,(y+1)*B);j+=2)for(let i=x*B;i<Math.min(w,(x+1)*B);i+=2)v.push(G[j*w+i]);v.sort((a,b)=>a-b);P[y*bw+x]=v[Math.floor(v.length*.85)]}
  const near=(A,r,f)=>{const O=new Float32Array(A.length);for(let y=0;y<bh;y++)for(let x=0;x<bw;x++){const v=[];for(let j=Math.max(0,y-r);j<=Math.min(bh-1,y+r);j++)for(let i=Math.max(0,x-r);i<=Math.min(bw-1,x+r);i++)v.push(A[j*bw+i]);O[y*bw+x]=f(v)}return O};
  P=near(P,1,v=>Math.max(...v));P=near(P,2,v=>v.reduce((a,b)=>a+b)/v.length);
  const hist=new Uint32Array(256);
  for(let y=0;y<h;y++){const fy=Math.min(bh-1,Math.max(0,y/B-.5)),y0=fy|0,y1=Math.min(bh-1,y0+1),ty=fy-y0;for(let x=0;x<w;x++){const fx=Math.min(bw-1,Math.max(0,x/B-.5)),x0=fx|0,x1=Math.min(bw-1,x0+1),tx=fx-x0,b=(P[y0*bw+x0]*(1-tx)+P[y0*bw+x1]*tx)*(1-ty)+(P[y1*bw+x0]*(1-tx)+P[y1*bw+x1]*tx)*ty,v=Math.min(255,G[y*w+x]/Math.max(20,b)*255);G[y*w+x]=v;hist[v|0]++}}
  let lo=0,s=0;while(lo<200&&(s+=hist[lo])<G.length*.015)lo++;
  const hi=Math.max(lo+30,lo+(255-lo)*.8);
  for(let i=0;i<G.length;i++){const v=Math.max(0,Math.min(255,(G[i]-lo)/(hi-lo)*255));d[4*i]=d[4*i+1]=d[4*i+2]=v;d[4*i+3]=255;G[i]=v}
  g.putImageData(im,0,0);
  // 줄이 가장 가지런해지는 기울기 찾기
  const st=Math.max(1,Math.round(w/500)),pts=[];for(let y=0;y<h;y+=st)for(let x=0;x<w;x+=st)if(G[y*w+x]<110)pts.push(x,y);
  let best=0,top=-1;for(let a=-8;a<=8;a+=.25){const t=Math.tan(a*Math.PI/180),R=new Float32Array(Math.ceil((h+w)/st)+2),o=w/2;for(let i=0;i<pts.length;i+=2)R[Math.max(0,Math.round((pts[i+1]-pts[i]*t+o)/st))]++;let q=0;for(let i=1;i<R.length;i++)q+=(R[i]-R[i-1])**2;q*=1-Math.abs(a)*.002;if(q>top){top=q;best=a}}
  const o=document.createElement('canvas'),m=30;o.width=w+2*m;o.height=h+2*m;const z=o.getContext('2d');z.fillStyle='#fff';z.fillRect(0,0,o.width,o.height);z.translate(o.width/2,o.height/2);z.rotate(-best*Math.PI/180);z.drawImage(c,-w/2,-h/2);return o;
}
function cut(){
  const p=page0(4000),[x,y,w,h]=rect(p.width,p.height),k=Math.min(2.5,Math.max(.2,1700/w)),kk=Math.min(k,2600/h),c=document.createElement('canvas');
  c.width=Math.round(w*kk);c.height=Math.round(h*kk);const g=c.getContext('2d',{willReadFrequently:true});g.imageSmoothingQuality='high';g.drawImage(p,x,y,w,h,0,0,c.width,c.height);return flatten(c);
}
function lib(){return window.Tesseract?Promise.resolve():new Promise((y,n)=>{const s=document.createElement('script');s.src='ocr/tesseract.min.js';s.onload=y;s.onerror=()=>{s.remove();n(0)};document.head.append(s)})}
async function reader(){
  if(ocrW)return ocrW;await lib();const u=new URL('ocr/',HOME).href.replace(/\/$/,'');
  const w=await Tesseract.createWorker('kor',1,{workerPath:u+'/worker.min.js',corePath:u+'/tesseract-core-simd-lstm.wasm.js',langPath:u,workerBlobURL:false,cacheMethod:'none',errorHandler:()=>{},logger:m=>{if(m.status==='recognizing text'&&ocrRun)osay(`글자를 읽는 중… ${Math.round(m.progress*100)}%`)}});
  await w.setParameters({tessedit_pageseg_mode:'6',preserve_interword_spaces:'1'});return ocrW=w;
}
function tidy(data){
  const ls=(data.blocks||[]).flatMap(b=>b.paragraphs.flatMap(p=>p.lines)).filter(l=>l.confidence>=40&&/[가-힣A-Za-z0-9]/.test(l.text));
  return ls.map(l=>l.text.trim().replace(/^[ㆍ·|ㅣ_~.,\s]+(?=[가-힣A-Za-z0-9“"‘'])/,'').replace(/[\s_|~。]+$/,'').replace(/ {2,}/g,' ')).filter(Boolean).join(' ').replace(/^["“”]/,'“').replace(/\s+([.,!?])/g,'$1');
}
ON('oread',async()=>{
  const run=++ocrRun;for(const i of['oread','oturn','oagain','oalbum'])$(i).disabled=true;osay(ocrW?'글자를 읽는 중…':'준비하는 중… 처음 한 번은 약 6MB를 내려받습니다.');bump();
  try{
    await new Promise(r=>setTimeout(r,50));const c=cut(),w=await reader();if(run!==ocrRun)return;
    const{data}=await w.recognize(c,{},{text:true,blocks:true});if(run!==ocrRun||!open)return;bump();const t=tidy(data);
    if(!t)osay('글자를 찾지 못했습니다. 밝은 곳에서 문구를 크게, 반듯하게 다시 찍어 주세요.');
    else{$('otext').value=t;$('obook').value=lastBook;stage(2);osay('틀린 글자를 고친 뒤 넣어 주세요.')}
  }catch{if(run===ocrRun)osay('글자를 읽지 못했습니다. 처음에는 인터넷이 필요합니다. 연결을 확인하고 다시 눌러 주세요.')}
  finally{for(const i of['oread','oturn','oagain','oalbum'])$(i).disabled=false}
});
ON('oback',()=>{stage(1);draw(false);osay('원하는 문구를 손가락으로 네모나게 감싸 주세요.')});
ON('oput',async()=>{
  const t=$('otext').value.trim();if(!t)return osay('넣을 글이 없습니다.');
  const b=$('obook').value.trim(),f=$('okeep').checked?shotFile:null,old=get(cur).text.trimEnd();lastBook=b;
  const q=/^[“"].*[”"]$/s.test(t)?t:`“${t}”`;edit({text:(old?old+'\n\n':'')+q+(b?`\n— ${b}`:'')+'\n'});$('od').close();
  if(f)await addFiles([f]);$('text').scrollTop=$('text').scrollHeight;
});
$('od').addEventListener('close',()=>{ocrRun++;shotFile=null;shotImg?.close();shotImg=base=box=null;$('ocv').width=$('ocv').height=0;$('otext').value=$('obook').value='';$('okeep').checked=false;if(!open)lastBook='';ocrW?.terminate();ocrW=null});
