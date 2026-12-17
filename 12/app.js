"use strict";
const $=s=>document.querySelector(s), feed=$('#feed'),editor=$('#editor'),summary=$('#summary');
const token=new URLSearchParams(location.hash.slice(1)).get('r')||'', online=/^[a-f0-9]{48}$/.test(token);
const local=CONFIG.key+':'+(online?token.slice(0,16):'local');
let items=[], slides=[], cur=-1,act=0,muted=true,editId='',address,key,again=false,working=false,timer,advance,fromSheet=false;
const curVideo=()=>pool[act], names={S:'Superlike',K:'Keep',D:'Delete'}, label=x=>'#'+x.short+' · '+x.title+' · '+x.tag;
let state={votes:{},dirty:false};
try{state=JSON.parse(localStorage.getItem(local))||state}catch{}
const rec=id=>state.votes[id]||{},note=id=>rec(id).note||'', vote=id=>rec(id).v||'';
function persist(){try{localStorage.setItem(local,JSON.stringify(state));return true}catch{return false}}
function msg(t){const e=$('#message');e.textContent=t;e.classList.add('show');clearTimeout(msg.t);msg.t=setTimeout(()=>e.classList.remove('show'),650)}
const bytes=s=>new TextEncoder().encode(s),hash=async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',bytes(s))),to64=b=>btoa(String.fromCharCode(...new Uint8Array(b))),from64=s=>Uint8Array.from(atob(s),v=>v.charCodeAt(0));
async function setup(){
 if(!online)return;
 const suffix=Array.from(await hash('store/'+token),b=>b.toString(16).padStart(2,'0')).join('').slice(0,36);
 key=await crypto.subtle.importKey('raw',await hash('notes/'+token),'AES-GCM',false,['encrypt','decrypt']);
 address='https://textdb.dev/api/data/va12-'+suffix;
 await sync();
}
async function encode(){
 const votes={};
 for(const {id} of items){
  const {v,t,nt,note}=rec(id);if(!t&&!nt)continue;
  const x=votes[id]={v:v||'',t:t||0};
  if(nt){
   const iv=crypto.getRandomValues(new Uint8Array(12));
   const box=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:bytes(id)},key,bytes(note||''));
   Object.assign(x,{nt,iv:to64(iv),box:to64(box)});
  }
 }
 return {votes};
}
async function merge(data){
 if(!data?.votes||typeof data.votes!=='object')throw Error('Bad response');
 for(const {id} of items){
  const x=data.votes[id];if(!x)continue;
  const l=state.votes[id]??={};
  if(x.t>(l.t||0)&&['K','D','S',''].includes(x.v)){l.t=x.t;l.v=x.v}
  if(x.nt>(l.nt||0)&&x.box){
   const text=await crypto.subtle.decrypt({name:'AES-GCM',iv:from64(x.iv),additionalData:bytes(id)},key,from64(x.box));
   if(x.nt>(l.nt||0)){l.note=new TextDecoder().decode(text).slice(0,1200);l.nt=x.nt}
  }
 }
}
let revision=0;
function change(id,patch){
 state.votes[id]={...rec(id),...patch};revision++;state.dirty=true;
 const ok=persist();$('#saved').textContent=ok?'Saved on this device':'Storage unavailable';
 update();clearTimeout(timer);
 if(online){$('#sync').textContent='Saving…';timer=setTimeout(sync,520)}
 else if(!ok)$('#sync').textContent='Copy your picks before leaving';
}
async function read(){
 const r=await fetch(address+'?t='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error('Read failed');return r.json();
}
async function sync(){
 if(!address)return;
 if(working){again=true;return}
 working=true;
 try{
  await merge(await read());persist();update();
  if(state.dirty){
   const rev=revision, payload=await encode();
   const r=await fetch(address,{method:'POST',body:JSON.stringify(payload),headers:{'Content-Type':'application/json'},keepalive:true,signal:AbortSignal.timeout(14000)});
   if(!r.ok)throw Error('Write failed');
   const check=await read();
   for(const [id,x] of Object.entries(payload.votes)){
    const y=check.votes[id];if(!y||y.t<x.t||(x.nt&&!(y.nt>=x.nt)))throw Error('Pending');
   }
   if(rev===revision)state.dirty=false;else again=true;
   await merge(check);persist();update();
  }
  $('#sync').textContent=state.dirty?'Saving…':'Synced';
  if(editor.open&&!state.dirty)$('#saved').textContent='Synced';
 }catch{
  $('#sync').textContent='On device · retrying sync';clearTimeout(timer);timer=setTimeout(sync,8000);
 }finally{working=false;if(again){again=false;clearTimeout(timer);timer=setTimeout(sync,250)}}
}
function update(){
 if(cur<0)return;
 const x=items[cur];
 document.title=x.title+' · '+(cur+1)+'/'+items.length+' · Pinstripe [12]';
 $('#position').textContent='#'+x.short+'   ·   '+(cur+1)+' of '+items.length;
 $('#lookname').textContent=x.title;$('#looks').value=x.group;
 $('#compare').href='compare.html#'+x.short;
 $('#count').textContent=items.filter(i=>vote(i.id)).length+'/'+items.length;
 document.querySelectorAll('[data-v]').forEach(b=>b.setAttribute('aria-pressed',vote(x.id)===b.dataset.v));
 document.querySelectorAll('nav button').forEach(b=>b.setAttribute('aria-current',Number(b.dataset.slot)===cur%4));
 $('#note').classList.toggle('has',!!note(x.id));$('#note span').textContent=note(x.id)?'Edit note':'Note';
 if(summary.open)render();
}
function go(i,instant=false){
 i=Math.max(0,Math.min(items.length-1,i));feed.scrollTo({top:i*feed.clientHeight,behavior:instant||matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'});
 if(instant)activate(i);
}
function activate(i){
 if(i===cur||!items[i])return;
 clearTimeout(advance);cur=i;const x=items[i],el=slides[i];
 clipCache.prioritise([x.id,items[i+1]?.id]);
 pool.forEach(v=>{v.pause();v.classList.remove('on')});
 if(pool[1-act].dataset.id===x.id)act=1-act;
 const v=curVideo();el.classList.remove('paused');el.append(v);
 bindClip(v,x.id,true);v.muted=muted;v.currentTime=0;
 if(v.readyState>=2)v.classList.add('on');
 resume();
 const next=items[i+1];if(next)bindClip(pool[1-act],next.id,false);
 update();
}
function resume(){
 if(cur<0||editor.open||summary.open||document.hidden||slides[cur].classList.contains('paused'))return;
 const v=curVideo();if(v.hasAttribute('src'))v.play().catch(e=>{if(e.name==='NotAllowedError'&&v===curVideo())slides[cur].classList.add('paused')});
}
function toggle(){
 if(curVideo().paused){slides[cur].classList.remove('paused');resume()}
 else{slides[cur].classList.add('paused');curVideo().pause()}
}
function sound(){
 $('#sound').setAttribute('aria-pressed',!muted);
 $('#sound').innerHTML='<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 4V5L7 9z"/><path d="'+(muted?'m16 10 5 5m0-5-5 5':'M16 9a5 5 0 0 1 0 6M19 6a9 9 0 0 1 0 12')+'"/></svg>';
}
function cast(v){
 if(cur<0||editor.open||summary.open)return;
 const id=items[cur].id,next=vote(id)===v?'':v;
 change(id,{v:next,t:Date.now()});msg(names[next]||'Vote cleared');clearTimeout(advance);
 if(next)advance=setTimeout(()=>{if(cur<items.length-1)go(cur+1);else picks()},440);
}
const el=(t,s)=>{const e=document.createElement(t);e.textContent=s||'';return e};
function render(){
 const list=$('#list'),offset=list.scrollTop;list.replaceChildren();
 for(const x of items){
  const row=el('div');row.className='item';
  const img=el('img');img.src='thumbs/'+x.id+'.jpg?v=3';img.alt='';
  const name=el('button',label(x));name.append(el('span',names[vote(x.id)]||'No vote'));
  if(note(x.id))name.append(el('small',note(x.id)));
  const edit=el('button',note(x.id)?'Edit':'Note');edit.setAttribute('aria-label','Note for '+x.id);
  name.onclick=img.onclick=()=>{summary.close();go(items.indexOf(x),true)};
  edit.onclick=()=>editNote(x,true);
  row.append(img,name,edit);list.append(row);
 }
 list.scrollTop=offset;
}
function picks(){clearTimeout(advance);curVideo().pause();render();summary.showModal();if(online)sync()}
function editNote(x,sheet=false){
 clearTimeout(advance);curVideo().pause();fromSheet=sheet;editId=x.id;
 $('#which').textContent=label(x);$('#text').value=note(x.id);$('#saved').textContent='Notes save automatically';
 editor.showModal();$('#text').focus();
}
$('#text').oninput=e=>change(editId,{note:e.target.value,nt:Date.now()});
$('#clear').onclick=()=>{if($('#text').value){$('#text').value='';change(editId,{note:'',nt:Date.now()})}$('#text').focus()};
editor.onclose=()=>{if(state.dirty)sync();if(fromSheet)render();else resume()};
summary.onclose=resume;
document.querySelectorAll('dialog').forEach(d=>{d.querySelector('.done').onclick=()=>d.close();d.onclick=e=>{if(e.target===d&&e.clientY<d.getBoundingClientRect().top)d.close()}});
$('#copy').onclick=async()=>{
 const t=['Venture Archives · Pinstripe [12]',...items.map(x=>label(x)+' — '+(names[vote(x.id)]||'No vote')+(note(x.id)?'\n'+note(x.id):''))].join('\n\n');
 try{await navigator.clipboard.writeText(t);$('#copy').textContent='Copied';setTimeout(()=>$('#copy').textContent='Copy picks and notes',1600)}
 catch{const b=$('#backup');b.hidden=false;b.value=t;b.select()}
};
$('#note').onclick=()=>editNote(items[cur]);$('#picks').onclick=picks;
$('#sound').onclick=()=>{muted=!muted;curVideo().muted=muted;sound();resume()};
document.querySelectorAll('[data-v]').forEach(b=>b.onclick=()=>cast(b.dataset.v));
feed.onscroll=()=>activate(Math.round(feed.scrollTop/feed.clientHeight));
window.onresize=()=>{if(cur>=0)go(cur,true)};
window.ononline=sync;
document.onvisibilitychange=()=>{if(document.hidden)curVideo().pause();else resume();if(state.dirty||!document.hidden)sync()};
document.onkeydown=e=>{
 if(e.target.tagName==='SELECT'||cur<0||editor.open||summary.open||e.metaKey||e.ctrlKey||e.altKey)return;
 const k=e.key.toUpperCase();
 if(names[k])cast(k);else if(k==='ARROWDOWN'||k==='ARROWUP'){e.preventDefault();go(cur+(k==='ARROWDOWN'?1:-1))}
 else if(k==='N'){e.preventDefault();editNote(items[cur])}else if(k===' '&&e.target.tagName!=='BUTTON'){e.preventDefault();toggle()}
};
async function init(){
 const data=await (await fetch('feed.json?v=4')).json();items=data.items;
 for(const [i,[name,size]] of [['14 · Smile','480'],['14 · Smile','720'],['16 · Cuff','480'],['16 · Cuff','720']].entries()){
  const b=el('button',name);b.append(el('small',size));b.dataset.slot=i;
  b.onclick=()=>go(cur-cur%4+i,true);$('nav').append(b);
 }
 for(const g of data.order){const o=el('option',g.padStart(2,'0')+' · '+data.groups[g]);o.value=g;$('#looks').append(o)}
 $('#looks').onchange=e=>go(4*(Number(e.target.value)-1)+cur%4,true);
 $('#compare').onclick=()=>{clearTimeout(advance);curVideo().pause();try{sessionStorage.setItem('return12',cur)}catch{}};
 window.addEventListener('pageshow',e=>{if(e.persisted){sessionStorage.removeItem('return12');resume()}});
 items.forEach((x,i)=>{
  const a=el('article'),img=el('img');img.src='thumbs/'+x.id+'.jpg?v=3';img.alt=label(x);a.append(img);
  a.onclick=()=>{if(i===cur)toggle()};feed.append(a);slides.push(a);
 });
 pool.forEach(v=>{v.onplaying=()=>{if(v!==curVideo()||editor.open||summary.open||slides[cur].classList.contains('paused'))v.pause();else v.classList.add('on')}});
 let start=Math.max(0,items.findIndex(x=>!vote(x.id)));
 try{const ret=sessionStorage.getItem('return12');sessionStorage.removeItem('return12');if(ret!==null&&items[+ret]&&performance.getEntriesByType('navigation')[0]?.type==='back_forward')start=+ret}catch{}
 sound();clipCache.start(items,start);go(start,true);setup().catch(()=>$('#sync').textContent='Saved on this device');
}
init().catch(()=>feed.textContent='Could not load the videos. Refresh to try again.');
