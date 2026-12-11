// Lógica del asistente A/B, sin DOM. iOS replica estos números.
(()=>{
const {BANDS,createProfile,preampDb}=typeof module!=='undefined'?require('./eq-profile.js'):window.waveEqProfile;
// Salto en dB de cada ronda: ±4 para elegir dirección y ±2 alrededor de lo elegido para afinar.
const STEPS=[4,2];
const FRAGMENT_SECONDS=20;
// Parte aproximada del espectro que mueve cada banda; el resto (0,44) no cambia.
const WEIGHTS={bass:0.18,lowMid:0.15,presence:0.15,treble:0.08};
// Volumen percibido estimado en dB, preamp incluido.
function loudnessDb(gains){
  const power=BANDS.reduce((sum,band)=>sum+WEIGHTS[band.id]*10**((gains[band.id]||0)/10),0.44);
  return preampDb(gains)+10*Math.log10(power);
}
// Baja la opción más fuerte hasta la otra. Nunca sube nada, así no recorta.
function matched(a,b){
  const levels=[loudnessDb(a),loudnessDb(b)],quiet=Math.min(...levels);
  return [{gains:a,trimDb:quiet-levels[0]},{gains:b,trimDb:quiet-levels[1]}];
}
function createWizard(random=Math.random){
  let gains=createProfile().gains,index=0,round=0,current=null;
  let queue=BANDS.map(band=>band.id),next=[];
  function prepare(){
    if(index>=queue.length){queue=next;next=[];index=0;round++;}
    const band=queue[index];
    if(!band||round>=STEPS.length){current=null;return;}
    const shift=delta=>createProfile({...gains,[band]:gains[band]+delta}).gains;
    const options=[shift(STEPS[round]),shift(-STEPS[round])];
    if(random()<0.5)options.reverse();
    const [a,b]=matched(...options);
    current={band,round,number:index+1,total:queue.length,a,b};
  }
  prepare();
  return {
    current:()=>current,
    gains:()=>({...gains}),
    // choice: 'a', 'b' o 'same'. Sin diferencia, la banda se queda como está y no se vuelve a preguntar.
    answer(choice){
      if(!current)return null;
      if(choice==='a'||choice==='b'){gains={...current[choice].gains};next.push(current.band);}
      index++;prepare();return current;
    },
  };
}
// Favoritas primero, luego las más escuchadas; los empates (y una biblioteca sin datos) salen al azar.
function pickFragments(tracks,likes={},count=BANDS.length,random=Math.random){
  const key=track=>track.cloudPath||track.relPath||track.id,seen=new Set();
  const unique=tracks.filter(track=>track.url&&!seen.has(key(track))&&seen.add(key(track)));
  return unique.map(track=>({track,liked:likes[key(track)]?1:0,plays:track.playCount||0,order:random()}))
    .sort((a,b)=>b.liked-a.liked||b.plays-a.plays||a.order-b.order).slice(0,count).map(item=>item.track);
}
// El fragmento empieza al 40 % de la canción, donde suele estar ya todo el arreglo.
function fragmentStart(duration){
  return Number.isFinite(duration)&&duration>FRAGMENT_SECONDS?Math.min(duration*0.4,duration-FRAGMENT_SECONDS):0;
}
const api={STEPS,FRAGMENT_SECONDS,loudnessDb,createWizard,pickFragments,fragmentStart};
if(typeof module!=='undefined')module.exports=api;else window.waveEqWizard=api;
})();
