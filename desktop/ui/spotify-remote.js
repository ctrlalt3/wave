// Spotify en el reproductor de Wave (Spotify Connect): Wave muestra y controla lo que suena en un dispositivo de Spotify.
(()=>{
const R={status:null,active:false,state:null,stateAt:0,timer:0,busy:false};
const NOTICE='sp-notice';
const err=error=>String(error?.message||error).replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/,'');
const fmt=ms=>{const s=Math.max(0,Math.floor((ms||0)/1000));return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;};

// ---------- cuenta y dispositivos ----------
async function refreshStatus(){
  try{
    const s=R.status=await window.wave.spStatus();
    $('sp-setup').hidden=s.clientId;$('sp-redirect').textContent=s.redirect;
    $('sp-connect-row').hidden=!s.clientId;$('sp-connect').hidden=s.connected;$('sp-disconnect').hidden=!s.connected;
    $('sp-user').textContent=s.connected?`Conectado como ${s.user||'tu cuenta'}${s.product&&s.product!=='premium'?' · sin Premium: solo búsqueda y playlists':''}`:'Conecta tu cuenta para escuchar desde Wave.';
    $('sp-device-row').hidden=!s.connected;if(s.connected)await refreshDevices();
  }catch(error){notice(err(error),'error',NOTICE);}
}
async function refreshDevices(){
  try{
    const devices=await window.wave.spDevices();const saved=localStorage.getItem('wave_sp_device')||'';
    $('sp-device').replaceChildren(...(devices.length?devices.map(d=>{const o=element('option',`${d.name}${d.active?' · activo':''}`);o.value=d.id;return o;}):[Object.assign(element('option','Ningún dispositivo: abre Spotify'),{value:''})]));
    const pick=devices.find(d=>d.id===saved)||devices.find(d=>d.active)||devices.find(d=>d.type==='Computer')||devices[0];if(pick)$('sp-device').value=pick.id;
    return devices;
  }catch(error){notice(err(error),'error',NOTICE);return [];}
}
$('sp-client-form').addEventListener('submit',async event=>{event.preventDefault();try{await window.wave.spClientId($('sp-client-id').value);notice('Client ID guardado. Ahora conecta tu cuenta.','success',NOTICE);await refreshStatus();}catch(error){notice(err(error),'error',NOTICE);}});
$('sp-connect').addEventListener('click',async()=>{$('sp-connect').disabled=true;notice('Autoriza a Wave en la página de Spotify que se ha abierto en tu navegador…','loading',NOTICE);try{await window.wave.spConnect();notice('Spotify conectado.','success',NOTICE);await refreshStatus();}catch(error){notice(err(error),'error',NOTICE);}finally{$('sp-connect').disabled=false;}});
$('sp-disconnect').addEventListener('click',async()=>{await window.wave.spDisconnect();stopRemote();showPlaylists();$('sp-playlists').hidden=true;await refreshStatus();notice('Cuenta de Spotify desconectada.','loading',NOTICE);});
$('sp-devices-refresh').addEventListener('click',refreshDevices);
$('sp-device').addEventListener('change',async()=>{localStorage.setItem('wave_sp_device',$('sp-device').value);if(R.active){try{await window.wave.spControl('transfer',$('sp-device').value);}catch(error){notice(err(error),'error',NOTICE);}}});
$('sp-open-app').addEventListener('click',async()=>{await window.wave.spOpenApp();setTimeout(refreshDevices,3000);});
$('sp-playlists-btn').addEventListener('click',async()=>{
  try{const list=await window.wave.spPlaylists();const box=$('sp-playlists');box.hidden=false;
    showPlaylists();
    const saved=element('div',undefined,'sp-entry');saved.append(element('strong','Canciones guardadas'),action('Ver canciones',()=>showTracks('saved','Canciones guardadas'),'h-quiet'));
    box.replaceChildren(...list.map(p=>{const row=action(undefined,()=>play({contextUri:p.uri}),'bp-item');const art=element('span',undefined,'bp-art');if(p.cover){const img=element('img');img.alt='';img.src=p.cover;art.append(img);}else art.append(icon('music'));
      const text=element('span',undefined,'bp-text');text.append(element('strong',p.name),element('small',[p.owner,p.count!=null?`${p.count} canciones`:''].filter(Boolean).join(' · ')));row.append(art,text,icon('play'));const entry=element('div',undefined,'sp-entry');const songs=action('Ver canciones',()=>showTracks(p.id,p.name),'h-quiet');songs.setAttribute('aria-label',`Ver canciones de ${p.name}`);entry.append(row,songs);return entry;}));
    if(!list.length)box.replaceChildren(element('p','No tienes playlists en Spotify.','dl-empty'));
    box.prepend(saved);
  }catch(error){notice(err(error),'error',NOTICE);}
});

// ---------- qué canciones tienes ----------
let viewing=null,libraryRequest=0;
function showPlaylists(){libraryRequest++;$('sp-library').hidden=true;$('sp-playlists').hidden=false;}
function searchBeatport(query){
  window.wave.switchSource('downloads');$('dl-mode-search').click();$('bp-type').value='tracks';$('bp-query').value=query;$('bp-form').requestSubmit();
}
function trackRow(t){
  const li=element('li',undefined,'sp-song');const text=element('span',undefined,'bp-text');text.append(element('strong',t.name),element('small',t.artist));
  const marks=element('span',undefined,'sp-marks');
  const mark=(label,kind)=>marks.append(element('span',label,`sp-mark ${kind}`));
  if(t.library==='server')mark('En el servidor','have');
  if(t.onMac)mark('En este Mac','have');
  const have=t.library==='server'||t.onMac;
  if(!have)mark(t.library==='possible'?'Quizá en el servidor':'Te falta',t.library==='possible'?'maybe':'missing');
  if(t.library==='possible'&&t.path)marks.lastChild.title=`Se parece a ${t.path}`;
  li.append(text,marks);
  if(!have&&t.beatport_query){const find=action('Buscar en Beatport',()=>searchBeatport(t.beatport_query),'sp-find');find.setAttribute('aria-label',`Buscar en Beatport: ${t.name}`);li.append(find);}
  return li;
}
async function showTracks(id,name){
  const mine=++libraryRequest;viewing=[id,name];
  $('sp-playlists').hidden=true;$('sp-library').hidden=false;$('sp-library-name').textContent=name;$('sp-library-list').replaceChildren();
  $('sp-library-connect').hidden=$('sp-library-retry').hidden=true;$('sp-library-summary').textContent='Comparando con tu música…';
  try{
    const result=await window.wave.spLibrary(id);if(mine!==libraryRequest)return;
    if(result.needsConnection){$('sp-library-summary').textContent='Para saber qué canciones tienes, tu servidor también necesita acceso a Spotify. Autorízalo y pulsa Reintentar.';$('sp-library-connect').hidden=$('sp-library-retry').hidden=false;return;}
    const tracks=result.tracks,have=tracks.filter(t=>t.library==='server'||t.onMac).length,maybe=tracks.filter(t=>!t.onMac&&t.library==='possible').length,missing=tracks.length-have-maybe;
    $('sp-library-summary').textContent=tracks.length?[`Tienes ${have} de ${tracks.length}`,maybe?`${maybe} por confirmar`:'',missing?`te ${missing===1?'falta':'faltan'} ${missing}`:''].filter(Boolean).join(' · '):'Esta lista está vacía.';
    $('sp-library-list').replaceChildren(...tracks.map(trackRow));
  }catch(error){if(mine!==libraryRequest)return;$('sp-library-summary').textContent=err(error);$('sp-library-retry').hidden=false;}
}
$('sp-library-back').addEventListener('click',showPlaylists);
$('sp-library-retry').addEventListener('click',()=>showTracks(...viewing));
$('sp-library-connect').addEventListener('click',()=>window.wave.spLibraryConnect().catch(error=>{$('sp-library-summary').textContent=err(error);}));

// ---------- reproducir ----------
async function play(options,retry=true){
  if(!R.status?.connected){window.wave.switchSource('spotify');notice('Conecta tu cuenta de Spotify para escuchar desde Wave.','error',NOTICE);return;}
  const deviceId=$('sp-device').value||undefined;
  try{
    if(!audio.paused)audio.pause();
    await window.wave.spPlay({...options,deviceId});startRemote();notice('','',NOTICE);
  }catch(error){
    const text=err(error);
    if(retry&&/dispositivo/i.test(text)){notice('Abriendo Spotify…','loading',NOTICE);await window.wave.spOpenApp();await new Promise(r=>setTimeout(r,4000));const devices=await refreshDevices();if(devices.length)return play(options,false);}
    notice(text,'error',NOTICE);
  }
}
window.spotifyRemote={playTracks:(items,track)=>play({uris:items.map(t=>`spotify:track:${t.id}`),offset:`spotify:track:${track.id}`}),play};

// ---------- modo remoto en el reproductor ----------
function startRemote(){if(window.__agentMode)return;R.active=true;document.body.classList.add('remote-playing');clearInterval(R.timer);poll();R.timer=setInterval(()=>{if(!document.hidden)poll();},1000);}
function stopRemote(){if(!R.active)return;R.active=false;R.state=null;clearInterval(R.timer);document.body.classList.remove('remote-playing');syncPlayer();if(playing){$('now-title').textContent=playing.track.name;updateArtwork();}else resetNow();if(typeof updateProgress==='function')updateProgress();}
async function poll(){
  if(R.busy)return;R.busy=true;
  try{const state=await window.wave.spState();R.state=state;R.stateAt=performance.now();render();}
  catch(error){if(/Conecta/.test(err(error)))stopRemote();}finally{R.busy=false;}
}
function progressNow(){const s=R.state;if(!s)return 0;return Math.min(s.track?.duration||0,s.progress+(s.playing?performance.now()-R.stateAt:0));}
function render(){
  if(!R.active)return;const s=R.state,t=s?.track;
  for(const id of ['previous','play','next'])$(id).disabled=!t;
  $('play').replaceChildren(icon(s?.playing?'pause':'play'));$('play').setAttribute('aria-label',s?.playing?'Pausar Spotify':'Reproducir Spotify');
  $('now-title').textContent=t?t.name:'Spotify';$('now-folder').textContent=t?`${t.artist} · Spotify${s.device?` en ${s.device.name}`:''}`:'Esperando a Spotify…';
  $('open-song').disabled=true;
  const holder=$('open-song');const old=holder.querySelector('svg,.track-cover');
  if(t?.cover&&old?.dataset?.cover!==t.cover){const box=element('span',undefined,'track-cover');box.dataset.cover=t.cover;const img=element('img');img.alt='';img.src=t.cover;box.append(img);old?.replaceWith(box);}
  const now=progressNow(),total=t?.duration||0;
  if(!R.seeking){$('seek').disabled=!t;$('seek').value=total?String(Math.round(now/total*1000)):'0';}
  $('elapsed').textContent=fmt(now);$('duration').textContent=fmt(total);
  if(s?.device&&document.activeElement!==$('volume'))$('volume').value=String((s.device.volume??100)/100);
  $('player-like').disabled=true;
  if('mediaSession' in navigator&&t)navigator.mediaSession.metadata=new MediaMetadata({title:t.name,artist:t.artist,album:t.album,artwork:t.cover?[{src:t.cover,sizes:'300x300'}]:[]});
}
if(!window.__agentMode)setInterval(()=>{if(R.active&&R.state?.playing&&!R.seeking){const total=R.state.track?.duration||0,now=progressNow();$('elapsed').textContent=fmt(now);if(total)$('seek').value=String(Math.round(now/total*1000));}},250);
window.addEventListener('wave-player',()=>{if(R.active)render();});
// Reproducir algo local apaga el modo remoto y pausa Spotify para que no suenen dos cosas.
audio.addEventListener('play',()=>{if(R.active){window.wave.spControl('pause').catch(()=>{});stopRemote();}});

// Los controles del reproductor se dirigen a Spotify mientras el modo remoto está activo.
async function control(action,value){try{await window.wave.spControl(action,value);setTimeout(poll,350);}catch(error){notice(err(error),'error',NOTICE);}}
document.addEventListener('click',event=>{
  if(!R.active)return;const id=event.target.closest('button')?.id;
  const map={play:()=>{const p=R.state?.playing;if(R.state){R.state.playing=!p;R.state.progress=progressNow();R.stateAt=performance.now();render();}control(p?'pause':'resume');},next:()=>control('next'),previous:()=>control('previous')};
  if(map[id]){event.preventDefault();event.stopImmediatePropagation();map[id]();}
},true);
for(const type of ['input','change'])document.addEventListener(type,event=>{
  if(!R.active)return;
  if(event.target.id==='seek'){event.stopImmediatePropagation();R.seeking=type==='input';const total=R.state?.track?.duration||0;$('elapsed').textContent=fmt(Number(event.target.value)/1000*total);if(type==='change'&&total){const ms=Number(event.target.value)/1000*total;R.state.progress=ms;R.stateAt=performance.now();control('seek',ms);}}
  if(event.target.id==='volume'&&type==='change'){event.stopImmediatePropagation();control('volume',Number(event.target.value)*100);}
},true);
document.addEventListener('keydown',event=>{if(R.active&&event.code==='Space'&&!isEditingText()&&!document.activeElement?.matches('button,input')){event.preventDefault();event.stopImmediatePropagation();document.getElementById('play').click();}},true);

window.addEventListener('wave-source',event=>{if(event.detail==='spotify')refreshStatus();});
refreshStatus();
})();
