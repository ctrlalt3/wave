// SoundCloud en streaming desde el servidor Wave: buscar, escuchar y seguir sets. No guarda archivos.
// Usa los helpers globales de app.js ($, element, icon, action, notice, toast, playTrack, artworkCache).
(()=>{
const NOTICE='sc-notice',failed=new Set();
let request=0,current=null,failures=0;
const clean=error=>String(error?.message||error).replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/,'');
const length=s=>{const total=Math.round(s||0),h=Math.floor(total/3600),m=Math.floor(total%3600/60),sec=String(total%60).padStart(2,'0');return h?`${h}:${String(m).padStart(2,'0')}:${sec}`:`${m}:${sec}`;};
function asTrack(item){
  const track={id:`sc${item.id}`,name:item.title,artist:item.uploader,folder:'SoundCloud',duration:item.duration,url:`wave-audio://soundcloud/${item.id}`};
  artworkCache.set(`soundcloud:${track.id}`,Promise.resolve(item.artwork||''));
  return track;
}
function listen(items,item){
  const queue=items.filter(i=>i.type==='track'&&i.available).map(asTrack),track=queue.find(t=>t.id===`sc${item.id}`);
  if(!track)return;
  failures=0;
  // Reintentar una que falló: hay que volver a cargarla, no solo darle a reproducir.
  failed.delete(track.id);
  if(playing?.id===track.id&&audio.error)playing=null;
  playbackQueue=queue;playbackSource='soundcloud';playTrack(track,'soundcloud',true);
}
function row(item,items){
  const isTrack=item.type==='track';
  const button=action(undefined,()=>{if(item.type==='set')openSet(item.id);else if(item.type==='user')window.wave.soundcloudOpen(item.url).catch(error=>notice(error,'error',NOTICE));else listen(items,item);},'bp-item');
  const art=element('span',undefined,'bp-art');
  if(item.artwork){const img=element('img');img.alt='';img.loading='lazy';img.src=item.artwork;art.append(img);}else art.append(icon('music'));
  const kind={track:[item.uploader,length(item.duration)],set:['Set',item.uploader,item.duration?length(item.duration):''],user:['Artista','abre su perfil en el navegador']}[item.type];
  const text=element('span',undefined,'bp-text');text.append(element('strong',item.title),element('small',kind.filter(Boolean).join(' · ')));
  button.append(art,text);
  if(isTrack){button.dataset.id=`sc${item.id}`;button.dataset.meta=text.lastChild.textContent;}
  if(isTrack&&!item.available){button.disabled=true;button.classList.add('off');text.lastChild.textContent+=' · No disponible';}
  else button.append(icon(isTrack?'play':item.type==='set'?'arrow-right':'external'));
  return button;
}
function mark(){
  for(const button of document.querySelectorAll('#soundcloud .bp-item[data-id]:not(:disabled)')){
    const off=failed.has(button.dataset.id);button.classList.toggle('off',off);button.classList.toggle('playing',playing?.id===button.dataset.id);
    button.querySelector('small').textContent=button.dataset.meta+(off?' · No disponible':'');
  }
}
function showResults(){current=null;$('sc-set').hidden=true;$('sc-results').hidden=false;$('sc-status').textContent='';}
$('sc-form').addEventListener('submit',async event=>{
  event.preventDefault();const query=$('sc-query').value.trim();if(!query)return;
  const mine=++request;showResults();$('sc-results').replaceChildren();$('sc-status').textContent='Buscando en SoundCloud…';failed.clear();
  try{
    const {results}=await window.wave.soundcloudSearch(query);if(mine!==request)return;
    $('sc-results').replaceChildren(...results.map(item=>row(item,results)));mark();
    $('sc-status').textContent=results.length?'':`Nada en SoundCloud para «${query}».`;
  }catch(error){if(mine===request)$('sc-status').textContent=clean(error);}
});
async function openSet(id){
  const mine=++request;$('sc-status').textContent='Abriendo el set…';
  try{
    const data=await window.wave.soundcloudSet(id);if(mine!==request)return;
    current=data;const playable=data.tracks.filter(t=>t.available).length,missing=data.tracks.length-playable;
    $('sc-status').textContent='';$('sc-results').hidden=true;$('sc-set').hidden=false;
    $('sc-set-name').textContent=data.set.title;
    $('sc-set-meta').textContent=[data.set.uploader,data.tracks.length===1?'1 canción':`${data.tracks.length} canciones`,missing?`${missing} sin streaming`:''].filter(Boolean).join(' · ');
    $('sc-play-set').disabled=!playable;$('sc-follow').disabled=false;$('sc-follow').textContent='Seguir en el servidor';
    $('sc-set-list').replaceChildren(...data.tracks.map(item=>row({...item,title:item.title||'Canción no disponible'},data.tracks)));mark();
    $('sc-play-set').focus();
  }catch(error){if(mine===request)$('sc-status').textContent=clean(error);}
}
$('sc-back').addEventListener('click',()=>{request++;showResults();$('sc-query').focus();});
$('sc-play-set').addEventListener('click',()=>listen(current.tracks,current.tracks.find(t=>t.available)));
$('sc-follow').addEventListener('click',async()=>{
  const {set}=current;$('sc-follow').disabled=true;
  try{
    const result=await window.wave.soundcloudFollow(set.url,set.title);
    if(current?.set===set)$('sc-follow').textContent='Siguiendo';
    notice(result.already?'El servidor ya está bajando esta playlist.':`Tu servidor ya sigue «${set.title}» y está bajando sus canciones. La tienes en Descargas, Playlists ligadas.`,'success',NOTICE);
  }catch(error){$('sc-follow').disabled=false;notice(clean(error),'error',NOTICE);}
});
// SoundCloud tarda unos segundos en la primera petición de cada canción.
window.addEventListener('wave-track',()=>{if(playing?.source==='soundcloud')$('now-folder').textContent='Preparando el audio…';mark();});
audio.addEventListener('playing',()=>{if(playing?.source!=='soundcloud')return;failures=0;$('now-folder').textContent=`${playing.track.artist} · SoundCloud`;});
window.addEventListener('wave-unplayable',()=>{
  const {id,track}=playing;failed.add(id);mark();$('now-folder').textContent='No disponible';
  const next=playbackQueue.slice(playbackQueue.findIndex(t=>t.id===id)+1).find(t=>!failed.has(t.id));
  // Tres seguidas ya no parece cosa de la canción: no se recorre toda la cola.
  if(++failures>=3)notice('Han fallado tres canciones seguidas. Comprueba la conexión con el servidor.','error',NOTICE);
  else if(next){toast(`«${track.name}» no está disponible. Paso a la siguiente.`,'error','sc-skip');playTrack(next,'soundcloud',true);}
  else notice(`«${track.name}» no está disponible en SoundCloud.`,'error',NOTICE);
});
window.addEventListener('wave-source',event=>{if(event.detail==='soundcloud')setTimeout(()=>$('sc-query').focus(),0);});
})();
