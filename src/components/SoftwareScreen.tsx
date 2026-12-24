import React,{useEffect,useRef,useState}from'react';
import{SetupLinkPanel}from'./SetupLinkPanel';
declare global{interface Window{HTNproX?:any;__htnMic?:any}}
const M:Record<string,string>={eq:'/modules/auto-feedback-eq.html',dynamics:'/modules/dynamics-pro.html',effects:'/modules/reverb-fx.html',eq32:'/modules/parametric-eq32.html',matrix:'/modules/matrix-routing.html',setup:'/modules/setup-v3.html',driverack:'/modules/driverack-dsp.html'};
const T:Record<string,string>={'AUTO NOTCH / EQ':'eq','DYNAMIC SUPPRESSOR':'dynamics','EFFECTS RACK':'effects','PARAMETRIC EQ':'eq32','MATRIX ROUTING':'matrix','SETUP':'setup','DRIVE RACK':'driverack'};
const INJ=(k:string)=>`<script>window.__k='${k}';window.__ctxs=[];(function(){var AC=window.AudioContext||window.webkitAudioContext;if(AC){var W=function(){var c=new AC();window.__ctxs.push(c);return c};W.prototype=AC.prototype;window.AudioContext=W;window.webkitAudioContext=W}var unlock=function(){window.__ctxs.forEach(function(c){if(c.state!=='running')c.resume()})};['pointerdown','touchend','click'].forEach(function(ev){document.addEventListener(ev,unlock,true)});setInterval(function(){try{if(window.parent.__htnMic)unlock()}catch(e){}},800);
var md=navigator.mediaDevices;if(md&&md.getUserMedia){var o=md.getUserMedia.bind(md);md.getUserMedia=function(c){try{var s=window.parent.__htnMic;if(s){var cl=s.clone();cl.getAudioTracks().forEach(function(t){t.enabled=true});unlock();return Promise.resolve(cl)}}catch(e){}return o({audio:true})}}
window.addEventListener('htnprox:channel',function(e){try{window.parent.postMessage({type:'htn-ch',k:window.__k,d:e.detail},'*')}catch(x){}});})();<\/script><base href="/modules/">`;
function fixFrame(w:Window){try{const d=w.document;
if(!d.getElementById('htn-fix')){const s=d.createElement('style');s.id='htn-fix';s.textContent='html,body{height:auto!important;min-height:100%!important;overflow-y:auto!important;overflow-x:hidden!important;-webkit-overflow-scrolling:touch}body *{flex-shrink:0!important}canvas{min-height:150px!important}';d.head.appendChild(s)}
const fix=()=>{try{d.querySelectorAll('canvas').forEach((e:any)=>{if(e.clientHeight<150)e.style.height='170px';let p=e.parentElement;for(let i=0;i<3&&p;i++){if(p.clientHeight<150)p.style.minHeight='170px';p.style.overflow='visible';p=p.parentElement}});
[...d.querySelectorAll('*')].reverse().forEach((e:any)=>{if(e.scrollHeight>e.clientHeight+24&&e.clientHeight>0&&e.tagName!=='CANVAS'){e.style.height=e.scrollHeight+'px';e.style.maxHeight='none';e.style.overflow='visible'}})}catch{}};
fix();setTimeout(fix,700);setTimeout(fix,1800);}catch{}}
export function SoftwareScreen(p:any){
const[tab,setTab]=useState('link');const[mic,setMic]=useState(false);const[err,setErr]=useState('');const[level,setLevel]=useState(0);
const[html,setHtml]=useState<Record<string,string>>({});const[reload,setReload]=useState(0);
const frames=useRef<Record<string,HTMLIFrameElement|null>>({});const analyser=useRef<any>(null);
const key=T[p.activeTab]||null;
const[mounted,setMounted]=useState<Record<string,boolean>>({eq:true});
useEffect(()=>{if(key)setMounted(m=>m[key]?m:{...m,[key]:true})},[key]);
useEffect(()=>{Object.keys(M).forEach(k=>{if(!mounted[k]||html[k])return;
fetch(M[k]).then(r=>r.text()).then(t=>setHtml(h=>({...h,[k]:t.replace(/<head[^>]*>/i,m=>m+INJ(k))}))).catch(()=>setHtml(h=>({...h,[k]:''})))});},[mounted]);
useEffect(()=>{if(!mic)return;const id=setInterval(()=>{const a=analyser.current;if(!a)return;const b=new Uint8Array(a.fftSize);a.getByteTimeDomainData(b);let s=0;b.forEach(v=>{s+=(v-128)*(v-128)});setLevel(Math.min(100,Math.round(Math.sqrt(s/b.length)*4)))},200);return()=>clearInterval(id)},[mic]);
const broadcast=(ch:number,except?:string)=>{Object.keys(frames.current).forEach(k=>{if(k===except)return;try{frames.current[k]?.contentWindow?.HTNproX?.selectChannel?.(ch)}catch{}})};
useEffect(()=>{const h=(e:MessageEvent)=>{if(e.data?.type!=='htn-ch')return;const ch=e.data.d?.selected;if(ch>=1&&ch<=12){broadcast(ch,e.data.k);if(ch!==p.selectedCh)p.onChangeSelectedCh?.(ch)}};
window.addEventListener('message',h);return()=>window.removeEventListener('message',h)},[p.selectedCh]);
useEffect(()=>{if(typeof p.selectedCh==='number')broadcast(p.selectedCh)},[p.selectedCh]);
const enableMic=async()=>{try{const s=await navigator.mediaDevices.getUserMedia({audio:true});window.__htnMic=s;
const AC=window.AudioContext||(window as any).webkitAudioContext;const ctx=new AC();await ctx.resume();
const src=ctx.createMediaStreamSource(s);const an=ctx.createAnalyser();an.fftSize=2048;src.connect(an);analyser.current=an;
setMic(true);setErr('');setReload(r=>r+1)}catch(e:any){setErr('Mic bị chặn: Cài đặt > Safari > Micrô > Cho phép, rồi bấm lại')}};
return(<div className="relative overflow-hidden flex flex-col w-full h-full min-h-0 text-slate-100">
{p.activeTab==='SETUP'&&p.setupLink&&(<div className="shrink-0 flex gap-1.5 px-2 py-1.5 bg-[#08131d]">
<button onClick={()=>setTab('link')} className="px-3 py-1.5 rounded text-[11px] font-bold bg-cyan-500/25 border border-cyan-400/70 text-cyan-100">Liên kết 2 chiều</button>
<button onClick={()=>setTab('v3')} className="px-3 py-1.5 rounded text-[11px] font-bold bg-slate-900/70 border border-slate-700 text-slate-300">Setup v3.0</button></div>)}
{p.activeTab==='SETUP'&&p.setupLink&&tab==='link'&&(<div className="flex-1 min-h-0 flex flex-col"><SetupLinkPanel {...p.setupLink}/></div>)}
{p.faderPanel&&(<div className={`flex-1 min-h-0 flex flex-col overflow-hidden ${p.activeTab==='FADER'?'':'hidden'}`}>{p.faderPanel}</div>)}
{Object.keys(M).map(k=>mounted[k]&&html[k]!==undefined?(<iframe key={k+(k==='eq'?reload:0)} ref={el=>{frames.current[k]=el}} srcDoc={html[k]||undefined} src={html[k]?undefined:M[k]} title={k} allow="microphone *; autoplay; fullscreen" onLoad={e=>{const w=e.currentTarget.contentWindow;if(w){fixFrame(w);if(typeof p.selectedCh==='number')try{w.HTNproX?.selectChannel?.(p.selectedCh)}catch{}}}} className={`w-full h-full flex-1 min-h-0 border-0 block ${key===k&&!(k==='setup'&&p.setupLink&&tab==='link')?'':'hidden'}`}/>):null)}
{key==='eq'&&!mic&&(<button onClick={enableMic} className="absolute left-1/2 -translate-x-1/2 bottom-24 z-50 px-6 py-3 rounded-full bg-red-600 text-white font-black text-sm shadow-lg">🎤 BẬT MIC{err&&<span className="block text-[11px] font-bold mt-1">{err}</span>}</button>)}
{mic&&(<div className={`absolute right-2 bottom-24 z-50 px-3 py-1.5 rounded-full text-[11px] font-black ${level>2?'bg-green-600':'bg-slate-700'} text-white`}>MIC {level}%</div>)}
</div>);
}
