(() => {
'use strict';
const el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
function requestURL(spec,context,infoFormat){
 const u=new URL(spec.url);
 if(u.protocol!=='https:'||u.username||u.password)throw Error('URL WMS non valido.');
 const reserved=new Set(['service','request','version','layers','query_layers','styles','format','transparent','bbox','width','height','crs','srs','exceptions','info_format','feature_count','x','y','i','j','layer']);
 for(const k of [...u.searchParams.keys()])if(reserved.has(k.toLowerCase()))u.searchParams.delete(k);
 const v=spec.version==='1.3.0'?'1.3.0':'1.1.1',modern=v==='1.3.0';
 const args={SERVICE:'WMS',VERSION:v,REQUEST:'GetFeatureInfo',LAYERS:spec.layers,QUERY_LAYERS:spec.layers,STYLES:'',FORMAT:spec.format||'image/png',TRANSPARENT:spec.format==='image/jpeg'?'FALSE':'TRUE',BBOX:context.bbox.join(','),WIDTH:context.width,HEIGHT:context.height,INFO_FORMAT:infoFormat,FEATURE_COUNT:10};
 args[modern?'CRS':'SRS']=context.crs;args[modern?'I':'X']=context.x;args[modern?'J':'Y']=context.y;
 for(const [k,val] of Object.entries(args))u.searchParams.set(k,String(val));u.hash='';return u.href;
}
function mapContext(map,e){
 const size=map.getSize(),crs=map.options.crs,sw=crs.project(map.containerPointToLatLng([0,size.y])),ne=crs.project(map.containerPointToLatLng([size.x,0]));
 const width=Math.max(1,Math.round(size.x)),height=Math.max(1,Math.round(size.y));
 return {bbox:[sw.x,sw.y,ne.x,ne.y],width,height,crs:crs.code,x:Math.max(0,Math.min(width-1,Math.floor(e.containerPoint.x))),y:Math.max(0,Math.min(height-1,Math.floor(e.containerPoint.y)))};
}
function parseResponse(raw,format){
 const t=raw.trim();
 if(/<(?:[\w.-]+:)?(?:ServiceException|ExceptionReport|Exception)(?:\s|>)/i.test(t)){
  const doc=new DOMParser().parseFromString(t,'application/xml');
  const msg=[...doc.getElementsByTagNameNS('*','ServiceException'),...doc.getElementsByTagNameNS('*','ExceptionText')].map(n=>n.textContent.trim()).join(' ');
  throw Error(msg.slice(0,400)||'Il server ha rifiutato la richiesta WMS.');
 }
 if(format==='application/json'){
  const obj=JSON.parse(t);
  if(Array.isArray(obj.features))return {type:'features',features:obj.features};
  if(obj.type==='Feature')return {type:'features',features:[obj]};
  if(obj.error||obj.exceptions)throw Error(JSON.stringify(obj.error||obj.exceptions).slice(0,400));
  if(obj&&typeof obj==='object')return {type:'data',data:obj};
  throw Error('Risposta JSON non riconosciuta.');
 }
 if(/^\s*<(?:!doctype\s+html|html|[?]xml)/i.test(t))throw Error('Il server non ha restituito testo semplice.');
 return {type:'text',text:t};
}
async function fetchBounded(url,signal){
 const r=await fetch(url,{signal,credentials:'omit'});
 if(!r.ok)throw Error('HTTP '+r.status);
 const limit=1024*1024;if(Number(r.headers.get('content-length'))>limit)throw Error('Risposta troppo grande.');
 const reader=r.body?.getReader();if(!reader){const t=await r.text();if(t.length>limit)throw Error('Risposta troppo grande.');return t;}
 const decoder=new TextDecoder();let size=0,t='';
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit)throw Error('Risposta troppo grande.');t+=decoder.decode(value,{stream:true});}return t+decoder.decode();}
 finally{await reader.cancel().catch(()=>{});}
}
function mount({map,sources,cancelSpatial,isPicking,waypointTargets,saveToWaypoint}){
 const panel=document.getElementById('atlasInfoPanel'),toggle=document.getElementById('atlasInfoButton');if(!panel||!toggle)return null;
 const q=s=>panel.querySelector(s),select=q('[data-info-layer]'),status=q('[data-info-status]'),result=q('[data-info-result]'),coords=q('[data-info-coords]');
 let active=false,controller=null,pin=null;
 const say=t=>{status.textContent=t;};
 function clear(){controller?.abort();controller=null;if(pin){map.removeLayer(pin);pin=null;}result.replaceChildren();coords.textContent='';}
 function refresh(preferred){
  const old=preferred||select.value,ss=sources();select.replaceChildren();
  if(!ss.length){select.append(new Option('Nessun WMS attivo',''));select.disabled=true;if(active)say('Attiva prima un layer WMS nel gestore dei layer.');return;}
  select.disabled=false;for(const s of ss)select.append(new Option(s.name,s.id));
  if(ss.some(s=>s.id===old))select.value=old;
 }
 function close(){active=false;clear();panel.hidden=true;toggle.setAttribute('aria-expanded','false');toggle.classList.remove('is-active');map.getContainer().classList.remove('atlas-info-active');}
 function open(id){
  if(isPicking?.()){say('Completa prima il posizionamento del waypoint.');return;}
  cancelSpatial?.();clear();active=true;panel.hidden=false;toggle.setAttribute('aria-expanded','true');toggle.classList.add('is-active');map.getContainer().classList.add('atlas-info-active');refresh(id);
  if(!select.disabled)say('Clicca sulla mappa per interrogare il layer selezionato.');select.focus();
 }
 toggle.addEventListener('click',()=>{if(active){close();toggle.focus();}else open();});
 q('[data-info-close]').addEventListener('click',()=>{close();toggle.focus();});
 select.addEventListener('change',()=>{clear();say('Clicca sulla mappa per interrogare il layer selezionato.');});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&active){close();toggle.focus();}});
 function attrs(obj){
  const dl=el('dl','atlas-info-attrs');
  for(const [k,v] of Object.entries(obj||{}).slice(0,150)){const text=v==null?'—':typeof v==='object'?JSON.stringify(v):String(v);dl.append(el('dt','',k),el('dd','',text.slice(0,4000)));}
  if(!dl.childElementCount)return el('p','atlas-layer-note','Nessun attributo restituito.');
  return dl;
 }
 function render(data){
  if(data.type==='features'){
   if(!data.features.length){say('Nessun elemento trovato in questo punto.');return;}
   say(data.features.length+' elementi restituiti.');
   for(const [i,f] of data.features.slice(0,10).entries()){const section=el('section','atlas-info-feature');section.append(el('strong','',String(f.id||'Elemento '+(i+1))),attrs(f.properties||f.attributes||{}));result.append(section);}
  }else if(data.type==='data'){say('Informazioni del server.');result.append(attrs(data.data));}
  else {if(!data.text||/^\s*(no features were found|no features found|no feature found)\.?\s*$/i.test(data.text)){say('Nessun elemento trovato in questo punto.');return;}say('Risposta testuale del server.');result.append(el('pre','atlas-info-text',data.text.slice(0,40000)));}
 }

 function saveControl(data,spec,latlng){
  const targets=waypointTargets?.()||[];
  if(!targets.length||!saveToWaypoint)return;
  const entries=data.type==='features'?data.features.slice(0,10).map(f=>({featureId:String(f.id||''),attributes:f.properties||f.attributes||{}})):data.type==='data'?[{attributes:data.data}]:data.text&&!/^\s*(no features were found|no features found|no feature found)\.?\s*$/i.test(data.text)?[{text:data.text.slice(0,40000)}]:[];
  if(!entries.length)return;
  const details=el('details','atlas-info-save'),summary=el('summary','','＋ Salva informazioni nel waypoint');details.append(summary);
  const target=el('select');target.setAttribute('aria-label','Waypoint di destinazione');target.append(new Option('Scegli un waypoint…',''));
  const sorted=[...targets].sort((a,b)=>map.distance(latlng,[a.lat,a.lon])-map.distance(latlng,[b.lat,b.lon]));
  for(const p of sorted){const d=map.distance(latlng,[p.lat,p.lon]);target.append(new Option(p.title+(p.area?' · '+p.area:'')+' ('+(d<1000?Math.round(d)+' m':(d/1000).toFixed(1)+' km')+')',p.id));}
  details.append(el('p','atlas-layer-note','La scheda sarà visibile a chi può consultare il waypoint. Seleziona il luogo a cui appartengono le informazioni.'),target);
  const featureSelect=el('select');featureSelect.setAttribute('aria-label','Elemento da salvare');
  entries.forEach((f,i)=>featureSelect.append(new Option(f.featureId||'Elemento '+(i+1),String(i))));
  if(entries.length>1)details.append(featureSelect);
  const button=el('button','atlas-layer-button','Salva scheda'),feedback=el('p','atlas-info-status');button.type='button';button.disabled=true;target.addEventListener('change',()=>{button.disabled=!target.value;feedback.textContent='';});
  button.addEventListener('click',async()=>{
   if(!target.value)return;button.disabled=true;
   const source=new URL(spec.url);source.search='';source.hash='';
   const selected=entries[Number(featureSelect.value)||0];
   const entry={layerName:spec.name,layerId:spec.layers,source:source.href,queriedAt:new Date().toISOString(),lat:latlng.lat,lon:latlng.lng,...selected};
   try{await saveToWaypoint(target.value,entry);feedback.textContent='Scheda salvata nel waypoint.';button.textContent='Salvata ✓';}catch(e){feedback.textContent='Errore: '+(e.message||'salvataggio non riuscito');button.disabled=false;}
  });
  details.append(button,feedback);result.append(details);
 }

 function originalLink(spec,ctx){const a=el('a','atlas-info-link','Apri risposta originale del WMS ↗');a.href=requestURL(spec,ctx,'text/html');a.target='_blank';a.rel='noopener noreferrer';result.append(a);}
 map.on('click',async e=>{
  if(!active||isPicking?.())return;
  refresh();const spec=sources().find(s=>s.id===select.value);if(!spec){say('Attiva prima un layer WMS.');return;}
  clear();const ctx=mapContext(map,e);coords.textContent=e.latlng.lat.toFixed(6)+'°, '+e.latlng.lng.toFixed(6)+'°';
  pin=L.circleMarker(e.latlng,{radius:8,color:'#d98226',weight:3,fillColor:'#fff',fillOpacity:.65,interactive:false}).addTo(map);
  const own=new AbortController();controller=own;say('Interrogazione di '+spec.name+'…');
  let error;
  for(const format of ['application/json','text/plain']){
   const timeout=setTimeout(()=>own.abort(),15000);
   try{const data=parseResponse(await fetchBounded(requestURL(spec,ctx,format),own.signal),format);
    if(controller!==own||own.signal.aborted)return;render(data);saveControl(data,spec,e.latlng);originalLink(spec,ctx);return;
   }catch(e){error=e;if(own.signal.aborted)break;}
   finally{clearTimeout(timeout);}
  }
  if(controller!==own)return;
  say(own.signal.aborted?'Tempo di risposta scaduto.':'Informazioni non disponibili: '+String(error?.message||'errore del servizio').slice(0,400)+'. Il WMS potrebbe non essere interrogabile o bloccare le richieste CORS.');
  originalLink(spec,ctx);
 });
 return {open,close,refresh};
}
window.AtlasWmsInfo={mount};
})();