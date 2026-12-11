// Lista virtual para tablas largas: solo existen en el DOM las filas visibles (más un margen).
// Altura de fila medida en la primera fila; dos filas espaciadoras mantienen la altura total.
(()=>{
const THRESHOLD=300;
class VirtualRows{
  constructor({body,renderRow,keyOf,columns,overscan=30,threshold=THRESHOLD}){
    this.threshold=threshold;this.body=body;this.renderRow=renderRow;this.keyOf=keyOf;this.columns=columns;this.overscan=overscan;
    this.items=[];this.index=new Map();this.rowHeight=0;this.start=0;this.end=0;this.frame=0;
    this.top=this.spacer('top');this.bottom=this.spacer('bottom');this.parity=this.spacer('parity');
    const schedule=()=>{if(this.frame||!this.virtual)return;this.frame=requestAnimationFrame(()=>{this.frame=0;this.paint();});};
    document.addEventListener('scroll',event=>{if(event.target===document||event.target.contains?.(this.body))schedule();},true);
    window.addEventListener('resize',schedule);this.schedule=schedule;
  }
  spacer(name){const tr=document.createElement('tr');tr.className=`virtual-spacer virtual-${name}`;tr.setAttribute('aria-hidden','true');const td=document.createElement('td');td.colSpan=this.columns;tr.append(td);return tr;}
  get virtual(){return this.items.length>this.threshold;}
  setItems(items){
    this.items=items;this.index=new Map(items.map((item,i)=>[this.keyOf(item),i]));
    if(!this.virtual){const fragment=document.createDocumentFragment();for(const item of items)fragment.append(this.renderRow(item));this.body.replaceChildren(fragment);this.start=0;this.end=items.length;return;}
    if(!this.measured){const probe=this.renderRow(items[0]);this.body.replaceChildren(probe);const h=probe.getBoundingClientRect().height;this.rowHeight=h||this.rowHeight||44;this.measured=h>0;}
    this.start=-1;this.paint(true);
  }
  viewport(){
    let node=this.body.parentElement;
    while(node&&node!==document.body){const style=getComputedStyle(node);if(/(auto|scroll)/.test(style.overflowY)&&node.scrollHeight>node.clientHeight+1){const rect=node.getBoundingClientRect();return{top:rect.top,bottom:rect.bottom};}node=node.parentElement;}
    return{top:0,bottom:window.innerHeight};
  }
  paint(force=false){
    if(!this.virtual)return;const total=this.items.length,height=this.rowHeight;
    const view=this.viewport(),origin=this.body.getBoundingClientRect().top;
    let start=Math.floor((view.top-origin)/height)-this.overscan,end=Math.ceil((view.bottom-origin)/height)+this.overscan;
    start=Math.max(0,Math.min(start,total));end=Math.max(start,Math.min(total,end));
    if(!force&&start===this.start&&end===this.end)return;
    this.start=start;this.end=end;const fragment=document.createDocumentFragment();
    this.top.firstChild.style.height=`${start*height}px`;this.bottom.firstChild.style.height=`${(total-end)*height}px`;
    fragment.append(this.top);if(start%2)fragment.append(this.parity);for(let i=start;i<end;i++)fragment.append(this.renderRow(this.items[i]));fragment.append(this.bottom);
    this.body.replaceChildren(fragment);
    // Si la tabla estaba oculta al medir, se mide de nuevo en cuanto es visible.
    if(!this.measured){const row=this.body.querySelector('tr[data-id]');const h=row?.getBoundingClientRect().height;if(h){this.rowHeight=h;this.measured=true;this.paint(true);}}
  }
  // Vuelve a pintar solo las filas indicadas si están en pantalla.
  refresh(keys){
    for(const key of keys){
      if(key==null)continue;const i=this.index.get(key);if(i===undefined||i<this.start||i>=this.end)continue;
      const old=this.body.querySelector(`tr[data-id="${CSS.escape(String(key))}"]`);if(old)old.replaceWith(this.renderRow(this.items[i]));
    }
  }
  scrollTo(key){const i=this.index.get(key);if(i===undefined)return;if(!this.virtual){this.body.querySelector(`tr[data-id="${CSS.escape(String(key))}"]`)?.scrollIntoView({block:'nearest'});return;}
    const view=this.viewport(),origin=this.body.getBoundingClientRect().top,y=origin+i*this.rowHeight;
    if(y<view.top||y+this.rowHeight>view.bottom){let node=this.body.parentElement;while(node&&node!==document.body&&!(/(auto|scroll)/.test(getComputedStyle(node).overflowY)&&node.scrollHeight>node.clientHeight+1))node=node.parentElement;(node&&node!==document.body?node:document.scrollingElement).scrollTop+=y-view.top-(view.bottom-view.top)/2;}
  }
}
window.VirtualRows=VirtualRows;
})();
