import React,{useEffect,useRef,useState}from'react';
import{SetupLinkPanel}from'./SetupLinkPanel';
declare global{interface Window{HTNproX?:any}}
const M:Record<string,string>={eq:'/modules/auto-feedback-eq.html',dynamics:'/modules/dynamics-pro.html',effects:'/modules/reverb-fx.html',eq32:'/modules/parametric-eq32.html',matrix:'/modules/matrix-routing.html',setup:'/modules/setup-v3.html',driverack:'/modules/driverack-dsp.html'};
const T:Record<string,string>={'AUTO NOTCH / EQ':'eq','DYNAMIC SUPPRESSOR':'dynamics','EFFECTS RACK':'effects','PARAMETRIC EQ':'eq32','MATRIX ROUTING':'matrix','SETUP':'setup','DRIVE RACK':'driverack'};
function fixFrame(w:Window){
try{const d=w.document;
if(!d.getElementById('htn-fix')){const s=d.createElement('style');s.id='htn-fix';s.textContent='html,body{height:auto!important;min-height:100%!important;overflow-y:auto!important;overflow-x:hidden!important;-webkit-overflow-scrolling:touch}body *{flex-shrink:0!important;touch-action:manipulation}canvas{min-height:150px!important}';d.head.appendChild(s)}
const md=(w.navigator as any).mediaDevices;
if(md&&!md.__htn){md.__htn=1;const orig=md.getUserMedia.bind(md);md.getUserMedia=(c:any)=>orig(c).catch(()=>new Promise((res,rej)=>{const go=()=>{d.removeEventListener('pointerdown',go);orig(c).then(res,rej)};d.addEventListener('pointerdown',go)}))}
const fix=()=>{try{
d.querySelectorAll('canvas').forEach((e:any)=>{if(e.clientHeight<150)e.style.height='170px';let p=e.parentElement;for(let i=0;i<3&&p;i++){if(p.clientHeight<150)p.style.minHeight='170px';p.style.overflow='visible';p=p.parentElement}});
[...d.querySelectorAll('*')].reverse().forEach((e:any)=>{if(e.scrollHeight>e.clientHeight+24&&e.clientHeight>0&&e.tagName!=='CANVAS'){e.style.height=e.scrollHeight+'px';e.style.maxHeight='none';e.style.overflow='visible'}});
}catch{}};
fix();setTimeout(fix,600);setTimeout(fix,1600);setTimeout(fix,3000);
}catch{}
}
export function SoftwareScreen(p:any){
const[tab,setTab]=useState('link');
const ref=useRef<HTMLIFrameElement|null>(null);
const key=T[p.activeTab]||null;
const[mounted,setMounted]=useState<Record<string,boolean>>({eq:true});
useEffect(()=>{if(key)setMounted(m=>m[key]?m:{...m,[key]:true})},[key]);
useEffect(()=>{
const api=()=>{try{return(ref.current?.contentWindow as any)?.HTNproX}catch{return undefined}};
window.HTNproX={selectChannel:(ch:number)=>{const c=Math.max(1,Math.min(12,Math.round(ch)));return api()?.selectChannel?api().selectChannel(c):c},getSelectedChannel:()=>api()?.getSelectedChannel?.()??(p.selectedCh??1),getRingingChannel:()=>api()?.getRingingChannel?.()??null,version:'pro-6'};
if(typeof p.selectedCh==='number'){try{const a=api();if(a?.getSelectedChannel&&a.getSelectedChannel()!==p.selectedCh)a.selectChannel(p.selectedCh)}catch{}}
},[p.selectedCh]);
const onLoad=(k:string)=>(e:any)=>{
const w=e.currentTarget.contentWindow as Window|null;if(!w)return;
fixFrame(w);
if(k!=='eq')return;
const h=(ev:Event)=>{const d=(ev as CustomEvent<any>).detail;if(d&&d.selected>=1&&d.selected<=12&&d.selected!==p.selectedCh&&p.onChangeSelectedCh)p.onChangeSelectedCh(d.selected);window.dispatchEvent(new CustomEvent('htnprox:channel',{detail:d}))};
w.removeEventListener('htnprox:channel',h);w.addEventListener('htnprox:channel',h);
};
return(<div className="relative overflow-hidden flex flex-col w-full h-full min-h-0 text-slate-100">
{p.activeTab==='SETUP'&&p.setupLink&&(<div className="shrink-0 flex gap-1.5 px-2 py-1.5 bg-[#08131d]">
<button onClick={()=>setTab('link')} className="px-3 py-1.5 rounded text-[11px] font-bold bg-cyan-500/25 border border-cyan-400/70 text-cyan-100">Liên kết 2 chiều</button>
<button onClick={()=>setTab('v3')} className="px-3 py-1.5 rounded text-[11px] font-bold bg-slate-900/70 border border-slate-700 text-slate-300">Setup v3.0</button></div>)}
{p.activeTab==='SETUP'&&p.setupLink&&tab==='link'&&(<div className="flex-1 min-h-0 flex flex-col"><SetupLinkPanel {...p.setupLink}/></div>)}
{p.faderPanel&&(<div className={`flex-1 min-h-0 flex flex-col overflow-hidden ${p.activeTab==='FADER'?'':'hidden'}`}>{p.faderPanel}</div>)}
{Object.keys(M).map(k=>mounted[k]?(<iframe key={k} ref={k==='eq'?ref:undefined} src={M[k]} title={k} allow="microphone *; autoplay; clipboard-read; clipboard-write; fullscreen" onLoad={onLoad(k)} className={`w-full h-full flex-1 min-h-0 border-0 block ${key===k&&!(k==='setup'&&p.setupLink&&tab==='link')?'':'hidden'}`}/>):null)}
</div>);
}
