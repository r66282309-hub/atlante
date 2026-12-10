(() => {
'use strict';
const R=6371008.8, rad=x=>x*Math.PI/180, deg=x=>x*180/Math.PI;
const wrap=x=>((x+180)%360+360)%360-180;
const distance=(a,b)=>{const p=rad(a[0]),q=rad(b[0]),dl=rad(wrap(b[1]-a[1]));const h=Math.sin((q-p)/2)**2+Math.cos(p)*Math.cos(q)*Math.sin(dl/2)**2;return 2*R*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))));};
function interpolate(a,b,t){
 const p=rad(a[0]),q=rad(b[0]),l=rad(a[1]),m=rad(b[1]),d=distance(a,b)/R;
 if(d<1e-10)return a.slice();
 if(Math.abs(Math.sin(d))<1e-10)return [a[0]+(b[0]-a[0])*t,wrap(a[1]+wrap(b[1]-a[1])*t)];
 const x=Math.sin((1-t)*d)/Math.sin(d),y=Math.sin(t*d)/Math.sin(d);
 const u=x*Math.cos(p)*Math.cos(l)+y*Math.cos(q)*Math.cos(m),v=x*Math.cos(p)*Math.sin(l)+y*Math.cos(q)*Math.sin(m),w=x*Math.sin(p)+y*Math.sin(q);
 return [deg(Math.atan2(w,Math.hypot(u,v))),wrap(deg(Math.atan2(v,u)))];
}
function sample(points,step=25){
 const pts=points.filter((p,i)=>!i||distance(p,points[i-1])>.01);
 const cumulative=[0];for(let i=1;i<pts.length;i++)cumulative.push(cumulative[i-1]+distance(pts[i-1],pts[i]));
 const total=cumulative.at(-1);if(pts.length<2||total<.1)throw Error('Tracciato troppo corto.');
 const intervals=Math.max(1,Math.min(99,Math.ceil(total/step)));let seg=1;
 const samples=Array.from({length:intervals+1},(_,i)=>{
  const d=total*i/intervals;while(seg<pts.length-1&&cumulative[seg]<d)seg++;
  const p=interpolate(pts[seg-1],pts[seg],(d-cumulative[seg-1])/(cumulative[seg]-cumulative[seg-1]));
  return {lat:p[0],lon:p[1],d};
 });
 return {samples,total,step:total/intervals};
}
const sources={
 eu:{name:'EU-DEM v1.1 · Copernicus / Open Topo Data',resolution:25},
 global:{name:'Copernicus GLO-90 · Open-Meteo',resolution:90}
};
let lastRequest=0;
async function request(samples,key,signal){
 if(key==='eu'){const delay=Math.max(0,1050-(Date.now()-lastRequest));if(delay)await new Promise(r=>setTimeout(r,delay));if(signal.aborted)throw new DOMException('Aborted','AbortError');lastRequest=Date.now();}
 const lat=samples.map(p=>p.lat.toFixed(5)),lon=samples.map(p=>p.lon.toFixed(5));
 const url=key==='eu'?new URL('https://api.opentopodata.org/v1/eudem25m'):new URL('https://api.open-meteo.com/v1/elevation');
 if(key==='eu'){url.searchParams.set('locations',lat.map((v,i)=>v+','+lon[i]).join('|'));url.searchParams.set('interpolation','bilinear');}
 else{url.searchParams.set('latitude',lat.join(','));url.searchParams.set('longitude',lon.join(','));}
 const timeout=new AbortController(),abort=()=>timeout.abort();signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
 const timer=setTimeout(abort,18000);
 try{
  const response=await fetch(url,{signal:timeout.signal});if(!response.ok)throw Error('HTTP '+response.status);
  const data=await response.json();const values=key==='eu'?(data.status==='OK'?data.results?.map(v=>v.elevation):null):data.elevation;
  if(!Array.isArray(values)||values.length!==samples.length)throw Error('Risposta DEM incompleta.');
  const z=values.map(v=>typeof v==='number'&&Number.isFinite(v)?v:null);
  if(z.filter(v=>v!==null).length<2)throw Error('Quote non disponibili lungo il tracciato.');
  return samples.map((p,i)=>({...p,z:z[i]}));
 }finally{clearTimeout(timer);signal.removeEventListener('abort',abort);}
}
const el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
const fmt=(n,d=0)=>n.toLocaleString('it-IT',{maximumFractionDigits:d});
function summary(samples){
 const valid=samples.filter(p=>p.z!==null);let up=0,down=0,covered=0;
 for(let i=1;i<samples.length;i++){const a=samples[i-1],b=samples[i];if(a.z===null||b.z===null)continue;const dz=b.z-a.z;up+=Math.max(0,dz);down+=Math.max(0,-dz);covered+=b.d-a.d;}
 return {min:Math.min(...valid.map(p=>p.z)),max:Math.max(...valid.map(p=>p.z)),up,down,slope:covered?100*(up+down)/covered:null,covered};
}
function create({map,pane}){
 let state=null,controller=null,marker=null;
 function clear(){controller?.abort();controller=null;state=null;if(marker){map.removeLayer(marker);marker=null;}}
 async function load(points,refresh){
  clear();const current=new AbortController();controller=current;
  state={status:'loading'};refresh();
  try{
   let path=sample(points,25),key='eu',rows;
   try{rows=await request(path.samples,key,current.signal);}
   catch(error){if(current.signal.aborted)return;key='global';path=sample(points,90);rows=await request(path.samples,key,current.signal);}
   if(current.signal.aborted||controller!==current)return;
   state={status:'ready',rows,key,total:path.total,step:path.step,index:0};refresh();
  }catch(error){if(current.signal.aborted||controller!==current)return;state={status:'error',message:'DEM non raggiungibile o quote mancanti. Riprova con un nuovo tracciato.'};refresh();}
 }
 function render(root){
  if(!state)return;
  const panel=el('section','atlas-elevation');root.append(panel);
  if(state.status!=='ready'){const p=el('p','atlas-elevation-note',state.status==='loading'?'Campionamento del DEM…':state.message);p.setAttribute('role','status');panel.append(p);return;}
  const s=state,rows=s.rows,stats=summary(rows),source=sources[s.key],valid=rows.filter(p=>p.z!==null);
  const title=el('strong','atlas-elevation-title','Profilo quota–distanza');panel.append(title);
  const w=300,h=152,left=39,right=292,top=10,bottom=124;
  const pad=Math.max(5,(stats.max-stats.min)*.08),lo=stats.min-pad,hi=stats.max+pad;
  const x=p=>left+(right-left)*p.d/s.total,y=z=>bottom-(bottom-top)*(z-lo)/(hi-lo);
  const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 '+w+' '+h);svg.setAttribute('role','img');svg.setAttribute('aria-label','Grafico altimetrico lungo il percorso');svg.classList.add('atlas-elevation-chart');
  const node=(name,attrs,txt)=>{const n=document.createElementNS(ns,name);Object.entries(attrs).forEach(([k,v])=>n.setAttribute(k,String(v)));if(txt!==undefined)n.textContent=txt;svg.append(n);return n;};
  for(let i=0;i<4;i++){const z=lo+(hi-lo)*i/3,py=y(z);node('line',{x1:left,x2:right,y1:py,y2:py,stroke:'#d5ded2','stroke-dasharray':'3 3'});node('text',{x:left-4,y:py+3,'text-anchor':'end',fill:'#52685e','font-size':9},fmt(z)+' m');}
  for(let i=0;i<=3;i++){const d=s.total*i/3;node('text',{x:left+(right-left)*i/3,y:bottom+15,'text-anchor':i===0?'start':i===3?'end':'middle','font-size':9,fill:'#52685e'},s.total>=1000?fmt(d/1000,2)+' km':fmt(d)+' m');}
  let segment=[];const flush=()=>{if(!segment.length)return;const d=segment.map((p,i)=>(i?'L':'M')+x(p)+' '+y(p.z)).join(' ');if(segment.length>1){node('path',{d:d+' L'+x(segment.at(-1))+' '+bottom+' L'+x(segment[0])+' '+bottom+' Z',fill:'#729982','fill-opacity':'.18'});node('path',{d,fill:'none',stroke:'#39694f','stroke-width':2,'stroke-linejoin':'round'});}else node('circle',{cx:x(segment[0]),cy:y(segment[0].z),r:2,fill:'#39694f'});segment=[];};
  rows.forEach(p=>{if(p.z===null)flush();else segment.push(p);});flush();
  const cursor=node('line',{x1:left,x2:left,y1:top,y2:bottom,stroke:'#996018','stroke-dasharray':'3 3'}),dot=node('circle',{cx:left,cy:top,r:4,fill:'#f3a629',stroke:'#563a1a','stroke-width':1});
  panel.append(svg);
  const slider=el('input','atlas-elevation-slider');slider.type='range';slider.min='0';slider.max=String(rows.length-1);slider.step='1';slider.setAttribute('aria-label','Posizione lungo il profilo');panel.append(slider);
  const readout=el('p','atlas-elevation-readout');readout.setAttribute('aria-live','polite');panel.append(readout);
  function select(index,mark=true){const i=Math.max(0,Math.min(rows.length-1,index));s.index=i;slider.value=String(i);const p=rows[i],px=x(p);cursor.setAttribute('x1',px);cursor.setAttribute('x2',px);dot.setAttribute('visibility',p.z===null?'hidden':'visible');dot.setAttribute('cx',px);if(p.z!==null)dot.setAttribute('cy',y(p.z));readout.textContent=fmt(p.d,1)+' m · '+(p.z===null?'Quota non disponibile':fmt(p.z,1)+' m s.l.m.');if(mark){if(!marker)marker=L.circleMarker([p.lat,p.lon],{pane,interactive:false,radius:7,color:'#fff',weight:2,fillColor:'#f3a629',fillOpacity:1}).addTo(map);else marker.setLatLng([p.lat,p.lon]);}}
  slider.addEventListener('input',()=>select(Number(slider.value)));
  function fromPointer(event){const rect=svg.getBoundingClientRect();const px=(event.clientX-rect.left)*w/rect.width;select(Math.round((px-left)/(right-left)*(rows.length-1)));}
  svg.addEventListener('pointermove',e=>{if(e.pointerType==='mouse')fromPointer(e);});svg.addEventListener('click',fromPointer);
  select(s.index,false);
  const grid=el('div','atlas-elevation-grid');panel.append(grid);
  const items=[['Quota min.',fmt(stats.min,1)+' m'],['Quota max.',fmt(stats.max,1)+' m'],['Ascesa stimata','+'+fmt(stats.up)+' m'],['Discesa stimata','−'+fmt(stats.down)+' m'],['Pendenza media ass.',stats.slope===null?'—':fmt(stats.slope,1)+'%'],['Campioni validi',valid.length+'/'+rows.length]];
  items.forEach(([a,b])=>{const cell=el('div');cell.append(el('span','',a),el('strong','',b));grid.append(cell);});
  panel.append(el('p','atlas-elevation-note',source.name+' · raster '+source.resolution+' m · passo '+fmt(s.step,1)+' m. '+(valid.length<rows.length?'Quote mancanti: dislivelli e pendenza calcolati sui soli segmenti validi. ':'')+(s.key==='global'?'Sorgente di riserva. ':'')+'Valori indicativi, non da rilievo.'));
  const button=el('button','atlas-layer-button','Profilo CSV ↓');button.type='button';button.addEventListener('click',()=>{
   const csv=['distanza_m,latitudine,longitudine,quota_m,dem',...rows.map(p=>[p.d.toFixed(2),p.lat.toFixed(7),p.lon.toFixed(7),p.z===null?'':p.z.toFixed(2),s.key==='eu'?'EU-DEM_v1.1':'GLO-90'].join(','))].join('\n');
   const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})),a=el('a');a.href=url;a.download='atlante-profilo.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });panel.append(button);
 }
 return {load,clear,render};
}
window.AtlasElevation={create,sample,summary};
})();