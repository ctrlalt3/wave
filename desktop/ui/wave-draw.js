// Onda de 3 bandas (graves, medios, agudos) al estilo de las apps de DJ.
// La onda llega como {bins, data: base64 de 3*bins bytes (0-255), duration}.
(()=>{
const decoded=new WeakMap();
function bandsOf(wave){
  if(!wave?.data)return null;let bands=decoded.get(wave);if(bands)return bands;
  const raw=atob(wave.data),n=wave.bins||Math.floor(raw.length/3),bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  bands={n,low:bytes.subarray(0,n),mid:bytes.subarray(n,2*n),high:bytes.subarray(2*n,3*n)};decoded.set(wave,bands);return bands;
}
function palette(){
  const css=getComputedStyle(document.documentElement);
  return {low:css.getPropertyValue('--wave-low').trim()||'#2f6fd0',mid:css.getPropertyValue('--wave-mid').trim()||'#e39a2d',high:css.getPropertyValue('--wave-high').trim()||'#3b3f3c',rest:css.getPropertyValue('--wave-rest').trim()||'0.38'};
}
// Dibuja en `canvas` a su tamaño CSS. progress 0..1 atenúa la parte no reproducida.
function drawWave(canvas,wave,{progress=null,height=null,mirror=true}={}){
  const bands=bandsOf(wave);const width=canvas.clientWidth||canvas.width,h=height||canvas.clientHeight||canvas.height,dpr=window.devicePixelRatio||1;
  canvas.width=Math.max(1,Math.round(width*dpr));canvas.height=Math.max(1,Math.round(h*dpr));
  const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,width,h);if(!bands)return false;
  const colors=palette(),columns=Math.min(bands.n,Math.max(1,Math.floor(width))),mid=mirror?h/2:h,scale=mirror?h/2:h;
  const pick=(arr,i)=>{const a=Math.floor(i*bands.n/columns),b=Math.max(a+1,Math.floor((i+1)*bands.n/columns));let m=0;for(let j=a;j<b;j++)if(arr[j]>m)m=arr[j];return m/255;};
  const cut=progress==null?columns:Math.round(progress*columns),w=width/columns;
  for(const [arr,color,factor] of [[bands.low,colors.low,1],[bands.mid,colors.mid,.72],[bands.high,colors.high,.42]]){
    ctx.fillStyle=color;
    for(let i=0;i<columns;i++){
      const v=Math.max(.02,pick(arr,i)*factor)*scale;ctx.globalAlpha=i<cut?1:Number(colors.rest)||.38;
      if(mirror)ctx.fillRect(i*w,mid-v,Math.max(1,w-.3),v*2);else ctx.fillRect(i*w,h-v,Math.max(1,w-.3),v);
    }
  }
  ctx.globalAlpha=1;
  if(progress!=null&&progress>0&&progress<1){ctx.fillStyle=getComputedStyle(document.documentElement).getPropertyValue('--wave-head').trim()||'#1c1e1d';ctx.fillRect(Math.round(progress*width),0,1.5,h);}
  return true;
}
window.waveDraw={drawWave,bandsOf};
})();
