/* two pooled video elements: one plays, one preloads the next clip */
const pool=[0,1].map(()=>{const v=document.createElement("video");v.playsInline=true;v.setAttribute("playsinline","");v.setAttribute("webkit-playsinline","");v.muted=true;v.loop=true;v.preload="auto";v.disableRemotePlayback=true;return v});

/* Cache complete MP4s on opening. Only the two players need a live blob URL. */
const mediaPath=id=>"media/"+encodeURIComponent(id)+".mp4?v=2";
const clipCache=(()=>{
  const ready=new Set(), queue=new Set(), busy=new Set(), failures=new Map(), listeners=new Map();
  const memory=new Map(), limit=160*1024*1024;
  let bytes=0, total=0, disk=null, opening=Promise.resolve(), started=false;
  const key=id=>new URL(mediaPath(id),document.baseURI).href;
  const progress=()=>{const el=$("#clipProgress");el.hidden=!total;if(total)el.textContent=ready.size+" of "+total+" videos ready";};
  function signal(id){for(const done of listeners.get(id)||[])done();listeners.delete(id)}
  function keepInMemory(id,b){
    if(b.size>limit)return false;
    while(bytes+b.size>limit&&memory.size){const k=memory.keys().next().value;bytes-=memory.get(k).size;memory.delete(k);ready.delete(k)}
    memory.set(id,b);bytes+=b.size;return true;
  }
  async function download(id){
    const url=key(id),r=await fetch(url,{priority:"low"});
    if(r.status!==200)throw Error("Incomplete video response");
    const b=await r.blob(), size=Number(r.headers.get("Content-Length"));
    if(!b.size||(size>0&&b.size!==size))throw Error("Incomplete video");
    const blob=b.type==="video/mp4"?b:b.slice(0,b.size,"video/mp4");
    if(disk){try{await disk.put(url,new Response(blob,{headers:{"Content-Type":"video/mp4"}}));ready.add(id);return}catch{}}
    if(keepInMemory(id,blob))ready.add(id);
  }
  function pump(){
    while(started&&busy.size<3&&queue.size){
      const id=queue.values().next().value;queue.delete(id);if(ready.has(id)||busy.has(id))continue;
      busy.add(id);
      download(id).then(()=>failures.delete(id)).catch(()=>{
        const n=(failures.get(id)||0)+1;failures.set(id,n);
        if(n<3)setTimeout(()=>{if(!ready.has(id)&&!busy.has(id)){queue.add(id);pump()}},n*2000);
      }).finally(()=>{busy.delete(id);signal(id);progress();pump()});
    }
  }
  function start(all,first){
    const ordered=all.slice(first).concat(all.slice(0,first)).filter(x=>x.kind!=="image");
    const byURL=new Map(ordered.map(x=>[key(x.id),x.id]));total=ordered.length;ordered.forEach(x=>queue.add(x.id));progress();
    const prefix="tiktokreview:mp4:"+new URL(".",document.baseURI).pathname+":";
    const name=prefix+"wide11-02";
    opening=(async()=>{
      try{
        disk=await caches.open(name);
        for(const req of await disk.keys()){const id=byURL.get(req.url);if(id){ready.add(id);queue.delete(id)}}
        caches.keys().then(names=>Promise.all(names.filter(n=>n.startsWith(prefix)&&n!==name).map(n=>caches.delete(n)))).catch(()=>{});
      }catch{disk=null}
      started=true;progress();pump();
    })();
  }
  function prioritise(ids){
    const head=ids.filter(id=>id&&queue.has(id));if(!head.length)return;
    const rest=[...queue];queue.clear();for(const id of [...head,...rest])queue.add(id);
  }
  async function local(id){
    if(memory.has(id))return memory.get(id);
    if(disk&&ready.has(id))try{const hit=await disk.match(key(id));if(hit)return await hit.blob()}catch{}
    if(ready.delete(id)){queue.add(id);progress();pump()}
    return null;
  }
  function afterDownload(id){
    if(ready.has(id)||(!busy.has(id)&&!queue.has(id)))return Promise.resolve();
    return new Promise(done=>{if(!listeners.has(id))listeners.set(id,[]);listeners.get(id).push(done)});
  }
  window.addEventListener("online",()=>{for(const id of failures.keys())if(!busy.has(id)&&!ready.has(id))queue.add(id);failures.clear();pump()});
  return {start,prioritise,local,afterDownload,has:id=>ready.has(id),opened:()=>opening};
})();

function bindClip(v,id,current){
  if(v.dataset.id!==id){
    const ticket=(v._clipTicket||0)+1;v._clipTicket=ticket;v.dataset.id=id;
    v.pause();v.classList.remove("on");
    if(v.hasAttribute("src")){v.removeAttribute("src");v.load()}
    if(v._objectURL){URL.revokeObjectURL(v._objectURL);v._objectURL=null}
    const attach=blob=>{
      if(v._clipTicket!==ticket||v.hasAttribute("src"))return;
      v.src=blob?(v._objectURL=URL.createObjectURL(blob)):mediaPath(id);
      v.load();v.playbackRate=v.defaultPlaybackRate;
      if(cur>=0&&curVideo()===v&&items[cur].id===id&&!slides[cur].querySelector(".paused.show")){
        v.muted=muted;v.play().catch(()=>{});
      }
    };
    v._stream=()=>attach(null);
    (async()=>{
      await clipCache.opened();
      const hit=await clipCache.local(id);
      if(v._clipTicket!==ticket)return;
      if(hit){attach(hit);return}
      if(cur>=0&&curVideo()===v&&items[cur].id===id){attach(null);return}
      await clipCache.afterDownload(id);
      if(v._clipTicket===ticket)attach(await clipCache.local(id));
    })().catch(()=>attach(null));
  }
  if(current&&!v.hasAttribute("src")){
    const ticket=v._clipTicket;
    // A jump to a clip still downloading can start native streaming immediately.
    clipCache.opened().then(()=>{if(v._clipTicket===ticket&&!clipCache.has(id))v._stream()});
  }
}

