(() => {
'use strict';
const R=6371008.8, rad=x=>x*Math.PI/180, deg=x=>x*180/Math.PI;
const wrap=x=>((x+180)%360+360)%360-180;
const dist=(a,b)=>{const p=rad(a[0]),q=rad(b[0]),d=rad(b[0]-a[0]),l=rad(wrap(b[1]-a[1]));const h=Math.sin(d/2)**2+Math.cos(p)*Math.cos(q)*Math.sin(l/2)**2;return 2*R*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));};
const bearing=(a,b)=>{const p=rad(a[0]),q=rad(b[0]),l=rad(wrap(b[1]-a[1]));return (deg(Math.atan2(Math.sin(l)*Math.cos(q),Math.cos(p)*Math.sin(q)-Math.sin(p)*Math.cos(q)*Math.cos(l)))+360)%360;};
const destination=(a,d,angle)=>{const p=rad(a[0]),l=rad(a[1]),t=rad(angle),s=d/R;const q=Math.asin(Math.max(-1,Math.min(1,Math.sin(p)*Math.cos(s)+Math.cos(p)*Math.sin(s)*Math.cos(t))));return [deg(q),wrap(deg(l+Math.atan2(Math.sin(t)*Math.sin(s)*Math.cos(p),Math.cos(s)-Math.sin(p)*Math.sin(q))))];};
function length(pts,closed=false){let sum=0;for(let i=1;i<pts.length;i++)sum+=dist(pts[i-1],pts[i]);if(closed&&pts.length>2)sum+=dist(pts.at(-1),pts[0]);return sum;}
function area(pts){if(pts.length<3)return 0;let sum=0;for(let i=0;i<pts.length;i++){const a=pts[i],b=pts[(i+1)%pts.length];sum+=rad(wrap(b[1]-a[1]))*(Math.sin(rad(a[0]))+Math.sin(rad(b[0])));}return Math.abs(sum)*R*R/2;}
function inside(p,pts){
 let result=false;const x=0,y=p[0],eps=1e-10;
 for(let i=0,j=pts.length-1;i<pts.length;j=i++){const a=pts[i],b=pts[j],ax=wrap(a[1]-p[1]),bx=wrap(b[1]-p[1]),ay=a[0],by=b[0];const cross=(x-ax)*(by-ay)-(y-ay)*(bx-ax);if(Math.abs(cross)<eps&&x>=Math.min(ax,bx)-eps&&x<=Math.max(ax,bx)+eps&&y>=Math.min(ay,by)-eps&&y<=Math.max(ay,by)+eps)return true;if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)result=!result;}
 return result;
}
const el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
const fmt=(n,d=2)=>n.toLocaleString('it-IT',{maximumFractionDigits:d});
const metres=n=>n>=1000?fmt(n/1000,3)+' km':fmt(n,1)+' m';
const square=n=>n>=1000000?fmt(n/1000000,4)+' km²':n>=10000?fmt(n/10000,3)+' ha':fmt(n,1)+' m²';
const coords=pts=>pts.map(p=>[p[1],p[0]]);
const polygon=pts=>({type:'Polygon',coordinates:[[...coords(pts),[pts[0][1],pts[0][0]]]]});
const feature=(geometry,properties={})=>({type:'Feature',geometry,properties});
function mount({map,records,onSelect,isPicking,cancelInfo,onSaveGeometry,onCreatePlace}){
 const panel=document.getElementById('atlasSpatialPanel'),toggle=document.getElementById('atlasSpatialButton');
 if(!panel||!toggle)return null;
 const q=s=>panel.querySelector(s),mode=q('[data-spatial-mode]'),radius=q('[data-spatial-radius]'),radiusWrap=q('[data-spatial-radius-wrap]'),status=q('[data-spatial-status]'),result=q('[data-spatial-result]'),list=q('[data-spatial-list]'),finish=q('[data-spatial-finish]'),undo=q('[data-spatial-undo]'),start=q('[data-spatial-start]'),exp=q('[data-spatial-export]'),expResults=q('[data-spatial-export-results]'),save=q('[data-spatial-save]');
 const pane='atlasSpatialPane';const p=map.createPane(pane);p.style.zIndex='615';p.style.pointerEvents='none';
 const graphics=L.layerGroup().addTo(map);
 let points=[],cursor=null,drawing=false,done=false,selected=[],output=null;
 const profile=window.AtlasElevation?.create({map,pane});
 const styles={pane,interactive:false,color:'#f3a629',weight:3,opacity:1,fillColor:'#f3a629',fillOpacity:.18,dashArray:'6 4'};
 const say=s=>{status.textContent=s;};
 function stop(){drawing=false;cursor=null;map.getContainer().classList.remove('atlas-spatial-drawing');}
 function show(open){panel.hidden=!open;toggle.setAttribute('aria-expanded',String(open));toggle.classList.toggle('is-active',open);if(!open){reset();say('Scegli Inizia sulla mappa.');toggle.focus();}else{draw();mode.focus();}}
 toggle.addEventListener('click',()=>show(panel.hidden));q('[data-spatial-close]').addEventListener('click',()=>show(false));
 function reset(){profile?.clear();stop();points=[];done=false;selected=[];output=null;draw();}
 function instructions(){const m=mode.value;if(m==='profile')return 'Disegna il percorso sulla mappa, poi Concludi per leggere le quote.';if(m==='point')return 'Clicca sulla mappa e crea il luogo.';if(m==='polygon')return 'Disegna il contorno del luogo, poi Concludi e Crea luogo.';if(m==='buffer')return 'Clicca il centro del buffer sulla mappa.';if(m==='azimuth')return 'Clicca due punti sulla mappa.';return 'Clicca i vertici sulla mappa, poi Concludi.';}
 function begin(){if(isPicking?.()){say('Completa prima il posizionamento del waypoint.');return;}cancelInfo?.();reset();drawing=true;map.getContainer().classList.add('atlas-spatial-drawing');say(instructions());draw();}
 function getRadius(){return Math.max(1,Math.min(100000,Number(radius.value)||1000));}
 function minPoints(){return ['buffer','point'].includes(mode.value)?1:['area','select','polygon'].includes(mode.value)?3:2;}
 function conclude(){if(points.length<minPoints()){say('Aggiungi altri punti.');return;}if(['area','select','polygon'].includes(mode.value)&&area(points)<.01){say('Poligono senza superficie: aggiungi vertici non allineati.');return;}stop();done=true;say('Operazione completata.');draw();if(mode.value==='profile'){if(!profile){say('Modulo altimetrico non disponibile. Ricarica Atlante.');return;}profile.load(points.map(p=>p.slice()),()=>{if(done&&mode.value==='profile'&&!panel.hidden)draw();});}}
 function draw(){
  graphics.clearLayers();result.replaceChildren();list.replaceChildren();selected=[];output=null;
  const m=mode.value,placeMode=['point','polygon'].includes(m),pts=points,preview=drawing&&cursor&&m!=='buffer'?[...pts,cursor]:pts;
  result.hidden=placeMode;exp.hidden=placeMode;save.textContent=placeMode?'＋ Crea luogo':'＋ Salva come layer';radiusWrap.hidden=m!=='buffer';start.textContent=drawing?'Ricomincia':'Inizia sulla mappa';undo.disabled=!pts.length;finish.disabled=!drawing||pts.length<minPoints();exp.disabled=true;save.disabled=true;expResults.hidden=!['buffer','select'].includes(m);expResults.disabled=true;
  const value=(label,v)=>{const row=el('div','atlas-spatial-value');row.append(el('span','',label),el('strong','',v));result.append(row);};
  if(!pts.length){value('Risultato','—');return;}
  for(const pt of pts)L.circleMarker(pt,{...styles,radius:4,weight:2,fillOpacity:1,dashArray:null}).addTo(graphics);
  if(m==='point'){
   value('Latitudine',pts[0][0].toFixed(6));value('Longitudine',pts[0][1].toFixed(6));
   output=feature({type:'Point',coordinates:coords(pts)[0]},{strumento:'punto'});
  }else if(m==='buffer'){
   const r=getRadius(),center=pts[0];const ring=Array.from({length:96},(_,i)=>destination(center,r,i*360/96));
   L.polygon(ring,styles).addTo(graphics);
   value('Raggio',metres(r));value('Superficie',square(2*Math.PI*R*R*(1-Math.cos(r/R))));
   output=feature(polygon(ring),{strumento:'buffer',raggio_m:r});
   selected=records().filter(rec=>dist(center,[rec.lat,rec.lon])<=r);
  }else if(m==='distance'||m==='azimuth'||m==='profile'){
   if(preview.length>1)L.polyline(preview,styles).addTo(graphics);
   if(m==='profile'){value('Distanza',metres(length(preview)));if(pts.length>1)output=feature({type:'LineString',coordinates:coords(pts)},{strumento:'profilo',distanza_m:length(pts)});if(done)profile?.render(result);}
   else if(m==='distance'){value('Distanza',metres(length(preview)));if(pts.length>1)output=feature({type:'LineString',coordinates:coords(pts)},{strumento:'distanza',distanza_m:length(pts)});}
   else if(preview.length>1){const d=dist(preview[0],preview[1]);value('Azimut iniziale',d<.01?'—':fmt(bearing(preview[0],preview[1]),2)+'°');value('Distanza',metres(d));if(pts.length===2&&d>=.01)output=feature({type:'LineString',coordinates:coords(pts)},{strumento:'azimut',azimut_gradi:bearing(pts[0],pts[1]),distanza_m:d});}
  }else{
   if(preview.length>=3)L.polygon(preview,styles).addTo(graphics);else if(preview.length>1)L.polyline(preview,styles).addTo(graphics);
   value('Superficie',square(area(preview)));value('Perimetro',metres(length(preview,true)));
   if(pts.length>=3){output=feature(polygon(pts),{strumento:m,superficie_m2:area(pts),perimetro_m:length(pts,true)});if(m==='select'&&done)selected=records().filter(rec=>inside([rec.lat,rec.lon],pts));}
  }
  if(m==='buffer'||(m==='select'&&done)){
   value('Waypoint individuati',String(selected.length));
   for(const rec of selected){L.circleMarker([rec.lat,rec.lon],{...styles,color:'#e97825',radius:10,fillOpacity:.22,dashArray:null}).addTo(graphics);
    if(list.childElementCount<100){const b=el('button','atlas-layer-button',rec.title);b.type='button';b.addEventListener('click',()=>onSelect(rec.id));list.append(b);}
   }
   if(selected.length>100)list.append(el('p','','Primi 100 risultati visualizzati; esportazione completa.'));
   expResults.disabled=!done||!selected.length;
  }
  exp.disabled=!done||!output;save.disabled=!done||!output||typeof (placeMode?onCreatePlace:onSaveGeometry)!=='function';
 }
 map.on('click',e=>{if(!drawing||isPicking?.())return;if(points.length>=1000){say('Limite di 1000 vertici raggiunto.');return;}const pt=[e.latlng.lat,wrap(e.latlng.lng)];if(points.length&&dist(points.at(-1),pt)<.01)return;points.push(pt);cursor=null;if(['buffer','point'].includes(mode.value)||(mode.value==='azimuth'&&points.length===2))conclude();else draw();});
 let raf=0;map.on('mousemove',e=>{if(!drawing||!points.length||['buffer','point'].includes(mode.value))return;cursor=[e.latlng.lat,wrap(e.latlng.lng)];if(!raf)raf=requestAnimationFrame(()=>{raf=0;if(drawing)draw();});});
 mode.addEventListener('change',()=>{reset();say('Scegli Inizia sulla mappa.');});
 radius.addEventListener('input',()=>{if(mode.value==='buffer')draw();});
 radius.addEventListener('change',()=>{radius.value=String(getRadius());draw();});
 start.addEventListener('click',begin);finish.addEventListener('click',conclude);
 undo.addEventListener('click',()=>{if(!points.length)return;profile?.clear();points.pop();done=false;cursor=null;if(!drawing&&!isPicking?.()){cancelInfo?.();drawing=true;map.getContainer().classList.add('atlas-spatial-drawing');}say(instructions());draw();});
 q('[data-spatial-clear]').addEventListener('click',()=>{reset();say('Operazione cancellata.');});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&(drawing||points.length)&&!panel.hidden){reset();say('Disegno cancellato.');}});
 function download(features,name){const blob=new Blob([JSON.stringify({type:'FeatureCollection',features},null,2)],{type:'application/geo+json'}),u=URL.createObjectURL(blob),a=el('a');a.href=u;a.download=name+'.geojson';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);}
 save.addEventListener('click',()=>{if(!done||!output)return;if(['point','polygon'].includes(mode.value)){try{if(onCreatePlace?.(output.geometry)){reset();show(false);}}catch(error){say(error.message);}return;}if(!onSaveGeometry)return;const defaults={point:'Punto',distance:'Linea',profile:'Tracciato altimetrico',area:'Poligono',azimuth:'Azimut',buffer:'Buffer',select:'Selezione'};const name=window.prompt('Nome del nuovo layer',defaults[mode.value]||'Geometria');if(!name?.trim())return;try{const saved=onSaveGeometry(name.trim(),output);reset();say(saved.persisted?'Layer «'+saved.name+'» salvato nel browser.':'Layer «'+saved.name+'» aggiunto solo per questa sessione (archivio locale pieno o non disponibile).');}catch(error){say('Salvataggio: '+error.message);}});
 exp.addEventListener('click',()=>{if(done&&output)download([output],'atlante-'+mode.value);});
 expResults.addEventListener('click',()=>{if(done&&selected.length)download(selected.map(r=>feature({type:'Point',coordinates:[r.lon,r.lat]},{id:r.id,nome:r.title,categoria:r.category,localita:r.area})),'atlante-selezione');});
 draw();
 return {cancel:()=>{if(drawing){reset();say('Disegno cancellato.');}},refresh:()=>{if(!panel.hidden&&done)draw();}};
}
window.AtlasSpatialTools={mount};
})();