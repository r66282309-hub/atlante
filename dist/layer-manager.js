(() => {
'use strict';
const KEY='atlante.layers.v1',LIMIT=4*1024*1024,MAX=20;
const colors=['#267b90','#c27043','#497e52','#805aa1','#c49b30'];
const el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
const btn=(txt,fn)=>{const n=el('button','atlas-layer-button',txt);n.type='button';n.addEventListener('click',fn);return n;};
const uid=()=>globalThis.crypto?.randomUUID?.()||'layer-'+Date.now()+'-'+Math.random().toString(36).slice(2);
const nodes=(root,name)=>Array.from(root.getElementsByTagNameNS('*',name));
const text=(root,name)=>Array.from(root.children).find(n=>n.localName===name)?.textContent?.trim()||'';
const feature=(geometry,properties={})=>({type:'Feature',geometry,properties});
const collection=features=>({type:'FeatureCollection',features});
function xml(source){
 const d=new DOMParser().parseFromString(source,'application/xml');
 if(nodes(d,'parsererror').length)throw Error('XML non valido.');return d;
}
function gpx(source){
 const d=xml(source),out=[];if(d.documentElement.localName!=='gpx')throw Error('GPX non valido.');
 const pos=n=>[parseFloat(n.getAttribute('lon')),parseFloat(n.getAttribute('lat'))];
 const props=n=>({name:text(n,'name'),description:text(n,'desc')});
 for(const n of nodes(d,'wpt'))out.push(feature({type:'Point',coordinates:pos(n)},{...props(n),ele:text(n,'ele'),time:text(n,'time')}));
 for(const n of nodes(d,'trk')){const segments=nodes(n,'trkseg').map(s=>nodes(s,'trkpt').map(pos)).filter(s=>s.length>=2);if(segments.length)out.push(feature({type:'MultiLineString',coordinates:segments},props(n)));}
 for(const n of nodes(d,'rte')){const c=nodes(n,'rtept').map(pos);if(c.length>=2)out.push(feature({type:'LineString',coordinates:c},props(n)));}
 return collection(out);
}
function kml(source){
 const d=xml(source),out=[];if(d.documentElement.localName!=='kml')throw Error('KML non valido.');
 const coords=n=>(nodes(n,'coordinates')[0]?.textContent||'').trim().split(/\s+/).filter(Boolean).map(s=>s.split(',').slice(0,2).map(Number));
 function geom(n){switch(n.localName){
 case 'Point':return {type:'Point',coordinates:coords(n)[0]};
 case 'LineString':return {type:'LineString',coordinates:coords(n)};
 case 'Polygon':return {type:'Polygon',coordinates:[...nodes(n,'outerBoundaryIs'),...nodes(n,'innerBoundaryIs')].map(coords)};
 case 'MultiGeometry':return {type:'GeometryCollection',geometries:Array.from(n.children).map(geom).filter(Boolean)};
 default:return null;}}
 for(const n of nodes(d,'Placemark')){const gs=Array.from(n.children).map(geom).filter(Boolean);if(gs.length)out.push(feature(gs.length===1?gs[0]:{type:'GeometryCollection',geometries:gs},{name:text(n,'name'),description:text(n,'description')}));}
 return collection(out);
}
function validate(raw){
 if(!raw||typeof raw!=='object')throw Error('GeoJSON non valido.');
 if(raw.crs&&!/4326|CRS84/i.test(JSON.stringify(raw.crs)))throw Error('Esporta in WGS 84 (EPSG:4326).');
 const d=raw.type==='FeatureCollection'?raw:collection([raw.type==='Feature'?raw:feature(raw)]);
 if(!Array.isArray(d.features)||!d.features.length||d.features.length>10000)throw Error('Sono ammessi da 1 a 10.000 elementi.');
 let total=0;
 function coords(c,depth){if(!Array.isArray(c)||!c.length)throw Error('Coordinate mancanti.');
 if(depth===0){if(c.length<2||!Number.isFinite(c[0])||!Number.isFinite(c[1])||Math.abs(c[0])>180||Math.abs(c[1])>90)throw Error('Coordinate non valide: usa WGS 84, longitudine/latitudine.');if(++total>250000)throw Error('Troppe coordinate: semplifica in QGIS.');return;}c.forEach(x=>coords(x,depth-1));}
 function geom(g,depth=0){if(!g||depth>8)throw Error('Geometria non valida.');
 if(g.type==='GeometryCollection'){if(!Array.isArray(g.geometries)||!g.geometries.length)throw Error('Geometria vuota.');g.geometries.forEach(x=>geom(x,depth+1));return;}
 const types={Point:0,MultiPoint:1,LineString:1,MultiLineString:2,Polygon:2,MultiPolygon:3};
 if(!Object.prototype.hasOwnProperty.call(types,g.type))throw Error('Geometria non supportata.');coords(g.coordinates,types[g.type]);}
 for(const f of d.features){if(f?.type!=='Feature')throw Error('Feature non valida.');geom(f.geometry);}
 return collection(d.features.map(f=>feature(f.geometry,f.properties&&typeof f.properties==='object'&&!Array.isArray(f.properties)?f.properties:{})));
}
function endpoint(raw,wms=false){
 const u=new URL(String(raw).trim());if(u.protocol!=='https:'||u.username||u.password)throw Error('Serve un URL HTTPS pubblico, senza credenziali.');
 if(wms){const reserved=['service','request','version','layers','styles','format','transparent','bbox','width','height','crs','srs','exceptions'];for(const k of [...u.searchParams.keys()])if(reserved.includes(k.toLowerCase()))u.searchParams.delete(k);}u.hash='';return u;
}

function legendURL(spec,layerName){
 const u=endpoint(spec.url,true);
 const args={service:'WMS',request:'GetLegendGraphic',version:spec.version==='1.3.0'?'1.3.0':'1.1.1',format:'image/png',layer:layerName,width:'22',height:'22'};
 for(const [k,v] of Object.entries(args))u.searchParams.set(k,v);
 return u.href;
}

async function fetchText(url){
 const r=await fetch(url,{signal:AbortSignal.timeout(20000),credentials:'omit'});
 if(!r.ok)throw Error('HTTP '+r.status);if(Number(r.headers.get('content-length'))>LIMIT)throw Error('Risposta troppo grande (4 MB).');
 const reader=r.body?.getReader();if(!reader){const t=await r.text();if(t.length>LIMIT)throw Error('Risposta troppo grande.');return t;}
 const decoder=new TextDecoder();let size=0,result='';try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>LIMIT)throw Error('Risposta troppo grande (4 MB).');result+=decoder.decode(value,{stream:true});}return result+decoder.decode();}finally{await reader.cancel().catch(()=>{});}
}

const THEMES={categorical:['#357c92','#d87942','#56945b','#9366ad','#d0a035','#c65770','#4e75bf','#699d91','#a88558','#778649','#b65346','#6d6a99'],blue:['#edf6ff','#1763a5'],green:['#f0f7df','#21613b'],orange:['#fff1d2','#bc451e'],purple:['#f3e8fa','#623496'],terrain:['#e7eac3','#85502d']};
const scalar=v=>typeof v==='string'||typeof v==='boolean'||(typeof v==='number'&&Number.isFinite(v));
const catKey=v=>scalar(v)&&String(v).trim()!==''?JSON.stringify(v):null;
const num=v=>typeof v==='number'&&Number.isFinite(v)?v:typeof v==='string'&&v.trim()!==''&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(v.trim())&&Number.isFinite(Number(v))?Number(v):null;
const hex=v=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v);
const numberLabel=n=>Number(n.toPrecision(10)).toLocaleString('it-IT',{maximumSignificantDigits:10});
function ramp(a,b,t){return '#'+[1,3,5].map(i=>Math.round(parseInt(a.slice(i,i+2),16)*(1-t)+parseInt(b.slice(i,i+2),16)*t).toString(16).padStart(2,'0')).join('');}
function config(s){const c=s.symbology||{};return {mode:['single','categorized','graduated'].includes(c.mode)?c.mode:'single',field:typeof c.field==='string'?c.field:'',classes:Math.max(2,Math.min(9,Math.round(Number(c.classes)||5))),method:c.method==='quantile'?'quantile':'equal',palette:Object.hasOwn(THEMES,c.palette)?c.palette:'blue',labelField:typeof c.labelField==='string'?c.labelField:'',weight:Math.max(1,Math.min(8,Number(c.weight)||3)),radius:Math.max(2,Math.min(16,Number(c.radius)||6)),labelZoom:Math.max(5,Math.min(19,Number(c.labelZoom)||12)),overrides:Array.isArray(c.overrides)?c.overrides.filter(x=>Array.isArray(x)&&typeof x[0]==='string'&&hex(x[1])).slice(0,60):[]};}
const property=(p,k)=>p&&Object.hasOwn(p,k)?p[k]:undefined;
function classify(s,c=config(s)){
 const fs=s.data?.features||[],rows=[],overrides=new Map(c.overrides);let missing=0,other=0,lookup;
 const add=(id,label,color,count)=>{const entry={id,label,color:overrides.get(id)||color,count};rows.push(entry);return entry;};
 if(c.mode==='categorized'){
  const counts=new Map();
  for(const f of fs){const k=catKey(property(f.properties,c.field));if(k===null)missing++;else counts.set(k,(counts.get(k)||0)+1);}
  const sorted=[...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'it'));
  const selected=new Map(sorted.slice(0,50).map(([k,n],i)=>{const color=c.palette==='categorical'?(i<THEMES.categorical.length?THEMES.categorical[i]:'#'+((0x345678+i*0x9e3779)&0xffffff).toString(16).padStart(6,'0')):ramp(...THEMES[c.palette],sorted.length===1?.65:i/Math.max(1,Math.min(50,sorted.length)-1));return [k,add('cat:'+k,String(JSON.parse(k)),color,n)];}));
  other=sorted.slice(50).reduce((a,b)=>a+b[1],0);
  const rest=other?add('other','Altri valori','#a0a0a0',other):null;
  const empty=missing?add('missing','Senza valore','#a0a0a0',missing):null;
  lookup=p=>{const k=catKey(property(p,c.field));return (k===null?empty:selected.get(k)||rest)?.color||s.color;};
 }else if(c.mode==='graduated'){
  const values=[];for(const f of fs){const v=num(property(f.properties,c.field));if(v===null)missing++;else values.push(v);}
  values.sort((a,b)=>a-b);
  const breaks=[];
  if(values.length){const min=values[0],max=values.at(-1);for(let i=1;i<=c.classes;i++){const upper=i===c.classes?max:c.method==='quantile'?values[Math.ceil(i*values.length/c.classes)-1]:min*(1-i/c.classes)+max*(i/c.classes);if(!breaks.length||upper>breaks.at(-1))breaks.push(upper);}
   const counts=breaks.map(()=>0);for(const v of values){const i=breaks.findIndex(b=>v<=b);counts[i]++;}
   const palette=c.palette==='categorical'?THEMES.blue:THEMES[c.palette];
   const classes=breaks.map((b,i)=>add('range:'+i,(i?'>'+numberLabel(breaks[i-1]):numberLabel(min))+' – '+numberLabel(b),ramp(...palette,breaks.length===1?.7:i/(breaks.length-1)),counts[i]));
   const empty=missing?add('missing','Senza valore numerico','#a0a0a0',missing):null;
   lookup=p=>{const v=num(property(p,c.field));return (v===null?empty:classes[breaks.findIndex(b=>v<=b)])?.color||s.color;};
  }else{const empty=add('missing','Senza valore numerico','#a0a0a0',missing);lookup=()=>empty.color;}
 }else lookup=()=>s.color;
 return {rows,lookup,other,missing};
}

function mount({map,waypoints,onCreatePlace}){
 const panel=document.getElementById('atlasLayersPanel'),toggle=document.getElementById('atlasLayersButton');
 if(!panel||!toggle)return;
 const q=s=>panel.querySelector(s),list=q('[data-layer-list]'),status=q('[data-layer-status]'),form=q('form'),file=q('[data-layer-file]'),name=q('[data-layer-name]'),url=q('[data-layer-url]'),names=q('[data-layer-names]'),version=q('[data-layer-version]'),format=q('[data-layer-format]'),kind=q('[data-layer-kind]'),opts=q('[data-layer-wms-options]'),cap=q('[data-layer-capabilities]'),capList=q('[data-layer-cap-list]');
 let rows=[],wpVisible=true,busy=false,timer;let table=null,info=null;const openLegends=new Set(),openStyles=new Set();
 const say=s=>{status.textContent=s;};
 function persist(){clearTimeout(timer);try{localStorage.setItem(KEY,JSON.stringify({wpVisible,layers:rows.map(r=>r.spec)}));return true;}catch{say('Archivio locale pieno o non disponibile. Modifiche valide solo per questa sessione.');return false;}}
 function delayed(){clearTimeout(timer);timer=setTimeout(persist,250);}
 function show(open){panel.hidden=!open;toggle.setAttribute('aria-expanded',String(open));toggle.classList.toggle('is-active',open);if(open)q('[data-layer-close]').focus();else toggle.focus();}
 toggle.addEventListener('click',()=>show(panel.hidden));q('[data-layer-close]').addEventListener('click',()=>show(false));
 panel.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();show(false);}});
 function style(s,p,c,model,point=false){const color=model.lookup(p);return {color,weight:c.weight,opacity:s.opacity,fillColor:color,fillOpacity:s.opacity*(point?.7:.28)};}
 function syncLabels(r){
  if(r.spec.type==='wms')return;
  const c=r.symConfig,enabled=!!c.labelField&&r.spec.visible&&map.getZoom()>=c.labelZoom;
  let count=0;
  for(const f of r.features){const v=property(f.properties,c.labelField),has=enabled&&scalar(v)&&String(v).trim()!==''&&count<500;
   if(has){count++;if(!f.layer.getTooltip?.()){const label=el('span','',String(v).slice(0,150));f.layer.bindTooltip(label,{permanent:true,direction:f.geometry.type.includes('Point')?'top':'center',className:'atlas-feature-label',opacity:.95,interactive:false});}}
   else if(f.layer.getTooltip?.())f.layer.unbindTooltip();
  }
 }
 map.on('zoomend',()=>rows.forEach(syncLabels));
 function popup(s,props){const root=el('div','atlas-layer-popup');root.append(el('h3','atlas-popup-heading',s.name));if(s.source==='Disegno'&&s.data?.features?.length===1){const f=s.data.features[0];if(['Point','Polygon'].includes(f.geometry?.type)){const actions=el('div','atlas-layer-actions');actions.append(btn('Crea luogo',()=>{try{if(onCreatePlace?.(f.geometry,s.name))map.closePopup();}catch(e){window.alert(e.message);}}),btn('Elimina disegno',()=>{const r=rows.find(x=>x.spec.id===s.id);if(r&&window.confirm('Eliminare definitivamente il disegno «'+s.name+'» da questo browser?')){map.closePopup();remove(r);}}));root.append(actions);return root;}}const entries=Object.entries(props||{}),dl=el('dl','atlas-popup-fields');if(!entries.length){root.append(el('p','atlas-layer-note','Nessun attributo disponibile.'));return root;}for(const [k,v] of entries.slice(0,100)){const value=v==null?'—':typeof v==='object'?JSON.stringify(v):String(v);const row=el('div','atlas-popup-field'+(value.length>60||value.includes('\n')?' is-long':''));row.append(el('dt','',k),el('dd','',value.length>10000?value.slice(0,10000)+'…':value));dl.append(row);}root.append(dl);if(entries.length>100)root.append(el('p','atlas-layer-note','Primi 100 attributi. Consulta la tabella per tutti i campi.'));return root;}
 function make(s){
  const features=[];
  const pane='atlas-layer-'+s.id,p=map.createPane(pane);p.style.zIndex='250';
  let layer;const symConfig=config(s),symModel=classify(s,symConfig);
  if(s.type==='wms'){
   layer=L.tileLayer.wms(endpoint(s.url,true).href,{layers:s.layers,version:s.version==='1.3.0'?'1.3.0':'1.1.1',format:s.format==='image/jpeg'?'image/jpeg':'image/png',transparent:s.format!=='image/jpeg',opacity:s.opacity,pane,maxZoom:map.getMaxZoom(),attribution:endpoint(s.url).hostname==='webgis.regione.sardegna.it'?'Regione Autonoma della Sardegna – <a href="https://www.sardegnageoportale.it/" target="_blank" rel="noopener">Sardegna Geoportale</a>':''});
   let errors=0;layer.on('loading',()=>{errors=0;});layer.on('tileerror',()=>{if(++errors===3)say('WMS '+s.name+': tile non disponibili. Verifica URL, nome layer ed EPSG:3857.');});
  }else{
   layer=L.geoJSON(validate(s.data),{pane,style:f=>style(s,f.properties,symConfig,symModel),pointToLayer:(f,ll)=>L.circleMarker(ll,{pane,radius:symConfig.radius,...style(s,f.properties,symConfig,symModel,true)}),onEachFeature:(f,l)=>{const id=features.length;features.push({id,properties:f.properties||{},geometry:f.geometry,layer:l});l.bindPopup(()=>popup(s,f.properties),{className:'atlas-vector-popup',minWidth:Math.max(100,Math.min(340,map.getSize().x-72)),maxWidth:Math.max(100,Math.min(380,map.getSize().x-72)),maxHeight:Math.max(100,Math.min(340,map.getSize().y-125)),autoPanPadding:[16,16]});l.on('popupopen',e=>{const width=Math.max(100,Math.min(340,map.getSize().x-72));e.popup.options.minWidth=width;e.popup.options.maxWidth=width;e.popup.options.maxHeight=Math.max(100,Math.min(340,map.getSize().y-125));e.popup.update();});l.on('click',()=>table?.mapSelect(s.id,id));}});
  }
  if(s.visible)layer.addTo(map);const row={spec:s,layer,pane,features,symConfig,symModel};syncLabels(row);return row;
 }
 function order(){rows.forEach((r,i)=>{map.getPane(r.pane).style.zIndex=String(390-i);});}
 function repaint(r){if(r.spec.type==='wms'){r.layer.setOpacity(r.spec.opacity);return;}for(const f of r.features){function apply(l){if(l.eachLayer){l.eachLayer(apply);return;}if(l.setStyle){const point=l instanceof L.CircleMarker;l.setStyle(style(r.spec,f.properties,r.symConfig,r.symModel,point));if(point)l.setRadius(r.symConfig.radius);}}apply(f.layer);}}
 function updateSym(r,c){r.spec.symbology=c;r.symConfig=config(r.spec);r.symModel=classify(r.spec,r.symConfig);for(const f of r.features)if(f.layer.getTooltip?.())f.layer.unbindTooltip();repaint(r);syncLabels(r);}
 function makeSymbology(r){
  const s=r.spec,c=r.symConfig,details=el('details','atlas-symbology'),summary=el('summary','','Simbologia avanzata'),body=el('div','atlas-sym-body');
  details.append(summary,body);details.open=openStyles.has(s.id);details.addEventListener('toggle',()=>{if(details.open)openStyles.add(s.id);else openStyles.delete(s.id);});
  const fields=[...new Set(s.data.features.flatMap(f=>Object.keys(f.properties||{})))].sort((a,b)=>a.localeCompare(b,'it'));
  function select(label,opts,value){const row=el('label','atlas-sym-field',label),n=el('select');for(const [v,t] of opts)n.append(new Option(t,v));n.value=String(value);if(n.selectedIndex<0)n.selectedIndex=0;row.append(n);body.append(row);return {row,n};}
  function input(label,min,max,value){const row=el('label','atlas-sym-field',label),n=el('input');n.type='number';n.min=String(min);n.max=String(max);n.value=String(value);row.append(n);body.append(row);return n;}
  const choices=[['','— Seleziona campo —'],...fields.map(f=>[f,f])];
  const mode=select('Tipo di simbologia',[['single','Simbolo singolo'],['categorized','Valori univoci'],['graduated','Graduata']],c.mode);
  const field=select('Campo',choices,c.field),method=select('Classificazione',[['equal','Intervalli uguali'],['quantile','Quantili']],c.method);
  const classes=input('Numero di classi',2,9,c.classes);
  const palette=select('Palette',[['categorical','Multicolore'],['blue','Blu'],['green','Verde'],['orange','Arancio'],['purple','Viola'],['terrain','Terra']],c.palette);
  const weight=input('Spessore contorno / linea (px)',1,8,c.weight),radius=input('Raggio punti (px)',2,16,c.radius);
  const labels=select('Etichette',[['','Nessuna'],...fields.map(f=>[f,f])],c.labelField);
  const zoom=input('Zoom minimo etichette',5,19,c.labelZoom);
  const note=el('p','atlas-layer-note','Etichette: fino a 500 elementi visibili dal livello di zoom scelto.');body.append(note);
  function refresh(){field.row.hidden=mode.n.value==='single';palette.row.hidden=mode.n.value==='single';method.row.hidden=mode.n.value!=='graduated';classes.parentElement.hidden=mode.n.value!=='graduated';zoom.parentElement.hidden=!labels.n.value;}
  mode.n.addEventListener('change',()=>{if(mode.n.value==='categorized')palette.n.value='categorical';else if(mode.n.value==='graduated'&&palette.n.value==='categorical')palette.n.value='blue';refresh();});labels.n.addEventListener('change',refresh);refresh();
  const apply=btn('Applica simbologia',()=>{try{if(mode.n.value!=='single'&&!field.n.value)throw Error('Seleziona un campo.');if(mode.n.value==='graduated'&&!s.data.features.some(f=>num(property(f.properties,field.n.value))!==null))throw Error('Il campo non contiene valori numerici.');const next={mode:mode.n.value,field:field.n.value,method:method.n.value,classes:Number(classes.value),palette:palette.n.value,weight:Number(weight.value),radius:Number(radius.value),labelField:labels.n.value,labelZoom:Number(zoom.value),overrides:[]};if(['mode','field','method','classes','palette'].every(k=>next[k]===c[k]))next.overrides=c.overrides;updateSym(r,next);openStyles.add(s.id);openLegends.add(s.id);render();if(persist())say('Simbologia salvata. '+(r.symModel.other?'Oltre 50 categorie: '+r.symModel.other+' elementi raggruppati in Altri valori.':''));}catch(e){say(e.message);}});body.append(apply);
  return details;
 }
 function remove(r){openLegends.delete(r.spec.id);openStyles.delete(r.spec.id);map.removeLayer(r.layer);rows=rows.filter(x=>x!==r);order();render();persist();}

 function makeLegend(r){
  const s=r.spec,details=el('details','atlas-layer-legend'),summary=el('summary','','Legenda'),content=el('div','atlas-layer-legend-content');
  details.append(summary,content);details.open=openLegends.has(s.id);
  let loaded=false;
  function load(){
   if(loaded)return;loaded=true;
   if(s.type!=='wms'){
    if(r.symConfig.mode!=='single'){
     content.append(el('strong','',r.symConfig.field));
     for(const entry of r.symModel.rows){const row=el('div','atlas-layer-legend-symbol atlas-class-row'),color=el('input'),label=el('span','',entry.label),count=el('small','',String(entry.count));color.type='color';color.value=entry.color;color.setAttribute('aria-label','Colore '+entry.label);color.addEventListener('change',()=>{const c=config(s),o=new Map(c.overrides);o.set(entry.id,color.value);c.overrides=[...o];updateSym(r,c);persist();});row.append(color,label,count);content.append(row);}return;
    }
    const kinds=new Set();
    function collect(g){if(!g)return;if(g.type==='GeometryCollection'){(g.geometries||[]).forEach(collect);return;}if(g.type.includes('Point'))kinds.add('point');else if(g.type.includes('Line'))kinds.add('line');else if(g.type.includes('Polygon'))kinds.add('polygon');}
    for(const f of s.data.features)collect(f.geometry);
    for(const kind of kinds){const row=el('div','atlas-layer-legend-symbol'),swatch=el('span','atlas-layer-swatch is-'+kind);swatch.style.setProperty('--swatch',s.color);row.append(swatch,el('span','',kind==='point'?'Punti':kind==='line'?'Linee':'Poligoni'));content.append(row);}
    return;
   }
   for(const name of String(s.layers||'').split(',').map(x=>x.trim()).filter(Boolean)){
    const section=el('div','atlas-layer-legend-item');
    if(String(s.layers).includes(','))section.append(el('strong','',name));
    const u=legendURL(s,name),link=el('a','atlas-layer-legend-link','Apri legenda originale ↗');link.href=u;link.target='_blank';link.rel='noopener noreferrer';
    const loading=el('p','atlas-layer-note','Caricamento legenda…'),img=el('img','atlas-layer-legend-img');img.alt='Legenda WMS: '+name;img.hidden=true;
    img.addEventListener('load',()=>{loading.remove();img.hidden=false;},{once:true});
    img.addEventListener('error',()=>{img.remove();loading.textContent='Legenda non disponibile: il servizio non ha restituito un’immagine valida.';},{once:true});
    section.append(loading,img,link);content.append(section);img.src=u;
   }
  }
  details.addEventListener('toggle',()=>{if(details.open){openLegends.add(s.id);load();}else openLegends.delete(s.id);});
  if(details.open)load();
  return details;
 }

 function render(){
  list.replaceChildren();const wp=el('label','atlas-layer-waypoints'),wc=el('input');wc.type='checkbox';wc.checked=wpVisible;wc.addEventListener('change',()=>{wpVisible=wc.checked;if(wpVisible)waypoints.addTo(map);else map.removeLayer(waypoints);persist();});wp.append(wc,el('span','','Waypoint di Atlante'));list.append(wp,btn('Tabella waypoint',()=>{show(false);table?.open('waypoints');}));
  if(!rows.length)list.append(el('p','atlas-layer-note','Nessun layer aggiuntivo.'));
  rows.forEach((r,i)=>{
   const s=r.spec,card=el('div','atlas-layer-row'),top=el('div','atlas-layer-top'),label=el('label','atlas-layer-label'),visible=el('input');visible.type='checkbox';visible.checked=s.visible;
   visible.addEventListener('change',()=>{s.visible=visible.checked;if(s.visible)r.layer.addTo(map);else map.removeLayer(r.layer);syncLabels(r);persist();info?.refresh();});
   label.append(visible,el('span','',s.name));top.append(label,el('small','',s.type==='wms'?'WMS':(s.source||'GeoJSON')+' · '+s.data.features.length));card.append(top);
   const tools=el('div','atlas-layer-tools'),range=el('input');range.type='range';range.min='0';range.max='100';range.value=String(Math.round(s.opacity*100));range.setAttribute('aria-label','Opacità '+s.name);
   const percent=el('span','',range.value+'%');range.addEventListener('input',()=>{s.opacity=Number(range.value)/100;percent.textContent=range.value+'%';repaint(r);delayed();});range.addEventListener('change',persist);
   if(s.type!=='wms'){const color=el('input');color.type='color';color.value=s.color;color.setAttribute('aria-label','Colore '+s.name);color.addEventListener('input',()=>{s.color=color.value;repaint(r);if(r.symConfig.mode==='single')card.querySelectorAll('.atlas-layer-swatch').forEach(n=>n.style.setProperty('--swatch',s.color));delayed();});tools.append(color);}
   tools.append(range,percent);card.append(tools);
   const actions=el('div','atlas-layer-actions');
   const move=d=>{const j=i+d;if(j<0||j>=rows.length)return;[rows[i],rows[j]]=[rows[j],rows[i]];order();render();persist();};
   const up=btn('↑',()=>move(-1)),down=btn('↓',()=>move(1));up.title='Sposta sopra';down.title='Sposta sotto';up.disabled=i===0;down.disabled=i===rows.length-1;actions.append(up,down);
   if(s.type!=='wms')actions.append(btn('Inquadra',()=>{const b=r.layer.getBounds();if(b.isValid()){if(!s.visible){s.visible=true;r.layer.addTo(map);syncLabels(r);render();persist();}map.fitBounds(b,{padding:[35,35],maxZoom:17});}}));
   actions.append(btn('Rinomina',()=>{const n=window.prompt('Nome layer',s.name);if(n?.trim()){s.name=n.trim().slice(0,120);render();persist();}}),btn(s.source==='Disegno'?'Elimina disegno':'Rimuovi',()=>{if(window.confirm('Rimuovere '+s.name+'?'))remove(r);}));
   if(s.type!=='wms'){actions.append(btn('Attributi',()=>{show(false);table?.open(s.id);}));const f=s.data.features[0];if(s.data.features.length===1&&['Point','Polygon'].includes(f?.geometry?.type)&&onCreatePlace)actions.append(btn('Crea luogo',()=>{try{if(onCreatePlace(f.geometry,s.name))show(false);}catch(error){say(error.message);}}));}
   else actions.append(btn('ⓘ Info',()=>{if(!s.visible){s.visible=true;r.layer.addTo(map);syncLabels(r);render();persist();}show(false);info?.open(s.id);}));
   card.append(actions);if(s.type!=='wms')card.append(makeSymbology(r));card.append(makeLegend(r));list.append(card);
  });
  table?.refresh();info?.refresh();
 }
 function add(s){if(rows.length>=MAX)throw Error('Massimo '+MAX+' layer aggiuntivi.');const r=make(s);rows.unshift(r);order();render();if(s.type!=='wms'){const b=r.layer.getBounds();if(b.isValid())map.fitBounds(b,{padding:[35,35],maxZoom:17});}const persisted=persist();if(persisted)say('Layer aggiunto e salvato su questo browser.');return persisted;}
 const base=n=>({id:uid(),name:n.trim().slice(0,120)||'Nuovo layer',visible:true,opacity:.85,color:colors[rows.length%colors.length]});
 file.addEventListener('change',async()=>{const f=file.files?.[0];file.value='';if(!f||busy)return;busy=true;try{if(f.size>LIMIT)throw Error('File troppo grande (4 MB).');const ext=f.name.split('.').pop().toLowerCase(),src=await f.text();let data;if(ext==='gpx')data=gpx(src);else if(ext==='kml')data=kml(src);else if(['geojson','json'].includes(ext))data=JSON.parse(src);else throw Error('Usa GeoJSON, KML o GPX.');add({...base(f.name.replace(/\.[^.]+$/,'')),type:'vector',source:ext.toUpperCase(),data:validate(data)});}catch(e){say('Importazione: '+e.message);}finally{busy=false;}});
 kind.addEventListener('change',()=>{const w=kind.value==='wms';opts.hidden=!w;names.required=w;url.placeholder=w?'https://…/wms':'https://…?service=WFS&request=GetFeature&…';capList.replaceChildren();});
 cap.addEventListener('click',async()=>{if(busy)return;busy=true;cap.disabled=true;capList.replaceChildren();const initialFilter=themeFilter;themeFilter='';say('Lettura GetCapabilities…');try{const u=endpoint(url.value,true);u.searchParams.set('service','WMS');u.searchParams.set('request','GetCapabilities');u.searchParams.set('version',version.value);const entries=nodes(xml(await fetchText(u.href)),'Layer').map(n=>({name:text(n,'Name'),title:text(n,'Title')})).filter(n=>n.name);if(!entries.length)throw Error('Nessun layer trovato.');const search=el('input');search.type='search';search.placeholder='Filtra layer per nome o titolo';search.setAttribute('aria-label','Filtra layer disponibili');const select=el('select');select.setAttribute('aria-label','Layer disponibili');const count=el('small','atlas-layer-note');function filter(){const terms=search.value.toLowerCase().split('|').map(s=>s.trim()).filter(Boolean);const found=entries.filter(n=>!terms.length||terms.some(t=>(n.name+' '+n.title).toLowerCase().includes(t)));select.replaceChildren(new Option('Seleziona un layer…',''));for(const n of found.slice(0,2000))select.append(new Option(n.title||n.name,n.name));count.textContent=found.length+' / '+entries.length+' layer';}search.value=initialFilter;search.addEventListener('input',filter);filter();select.addEventListener('change',()=>{if(select.value){names.value=select.value;name.value=select.selectedOptions[0].textContent;}});capList.append(search,select,count);say(entries.length+' layer trovati.');}catch(e){say('GetCapabilities non disponibile: '+e.message+'. Inserisci il nome tecnico manualmente (possibile blocco CORS).');}finally{busy=false;cap.disabled=false;}});
 form.addEventListener('submit',async e=>{e.preventDefault();if(busy)return;busy=true;const submit=form.querySelector('button[type=submit]');submit.disabled=true;try{if(kind.value==='wms'){const u=endpoint(url.value,true),n=names.value.trim();if(!n)throw Error('Indica il nome tecnico.');add({...base(name.value||n),type:'wms',url:u.href,layers:n,version:version.value,format:format.value});}else{say('Caricamento WFS…');const data=validate(JSON.parse(await fetchText(endpoint(url.value).href)));add({...base(name.value||'WFS'),type:'vector',source:'WFS',data});}form.reset();kind.dispatchEvent(new Event('change'));}catch(e){say('Servizio: '+e.message+' (controlla anche CORS e formato GeoJSON per WFS).');}finally{busy=false;submit.disabled=false;}});

 const RAS_RASTER='https://webgis.regione.sardegna.it/geoserverraster/ows',RAS_VECTOR='https://webgis.regione.sardegna.it/geoserver/ows';
 const catalog=q('[data-layer-catalog]');
 const themes=[
  {label:'Ortofoto e voli storici',url:RAS_RASTER,query:'ortofoto|ortho|eira|agea'},
  {label:'CTR e cartografia di base',url:RAS_RASTER,query:'ctr|carta tecnica|dbgt'},
  {label:'DTM e ombreggiatura',url:RAS_RASTER,query:'dtm|dem|hillshade|ombreggiat'},
  {label:'Geologia',url:RAS_VECTOR,layers:'dbu:geologiaareali',opacity:.65},
  {label:'Faglie e lineamenti geologici',url:RAS_VECTOR,layers:'dbu:geologialineari'},
  {label:'Reticolo idrografico naturale',url:RAS_VECTOR,layers:'dbu:dbgt_10k_22_v05_04_reticolo_idrografico_naturale'},
  {label:'Parchi e riserve (PPR 2006)',url:RAS_VECTOR,layers:'dbu:sistemaregionaleparchi',opacity:.6},
  {label:'Beni archeologici (repertorio 2017)',url:RAS_VECTOR,layers:'dbu:rep2017_beni_archeologici'},
  {label:'Curve di livello DBGT',url:RAS_VECTOR,layers:'dbu:dbgt_10k_22_v05_05_curva_livello'},
  {label:'Limiti comunali CTR',url:RAS_VECTOR,layers:'dbu:limiti_amministr_com_ctr'},
  {label:'Altri layer tematici',url:RAS_VECTOR,query:''},
  {label:'Tutti i raster regionali',url:RAS_RASTER,query:''}
 ];
 let themeFilter='';
 function openCatalogService(t){
  if(busy){say('Attendi il completamento della richiesta corrente.');return;}
  kind.value='wms';kind.dispatchEvent(new Event('change'));
  form.closest('details').open=true;url.value=t.url;version.value='1.1.1';format.value='image/png';
  name.value='';names.value='';themeFilter=t.query||'';cap.click();
 }
 if(catalog){
  for(const t of themes){
   const item=el('div','atlas-catalog-entry');item.append(el('span','',t.label));
   if(t.layers){
    const addButton=btn('＋',()=>{try{
     if(rows.some(r=>r.spec.type==='wms'&&r.spec.url===t.url&&r.spec.layers===t.layers)){say('Layer già presente.');return;}
     add({...base(t.label),type:'wms',url:t.url,layers:t.layers,version:'1.1.1',format:'image/png',opacity:t.opacity??.85});
    }catch(e){say('Catalogo: '+e.message);}});addButton.setAttribute('aria-label','Aggiungi '+t.label);item.append(addButton);
   }else item.append(btn('Sfoglia',()=>openCatalogService(t)));
   catalog.append(item);
  }
 }

 try{const c=JSON.parse(localStorage.getItem(KEY)||'null');if(c){wpVisible=c.wpVisible!==false;if(!wpVisible)map.removeLayer(waypoints);for(const s of (Array.isArray(c.layers)?c.layers:[]).slice(0,MAX)){try{if(!s||!['wms','vector'].includes(s.type))continue;rows.push(make({...s,id:uid(),name:String(s.name||'Layer').slice(0,120),visible:s.visible!==false,opacity:Number.isFinite(s.opacity)?Math.max(0,Math.min(1,s.opacity)):.85,color:/^#[0-9a-f]{6}$/i.test(s.color)?s.color:colors[0]}));}catch(e){say('Un layer salvato non è stato ripristinato.');console.warn(e);}}}}catch{say('Archivio locale non leggibile.');}
 order();render();
 return {addGeometry:(name,geometryFeature)=>{const s={...base(name),type:'vector',source:'Disegno',data:validate(collection([geometryFeature]))};const persisted=add(s);return {name:s.name,persisted};},setTable:t=>{table=t;},setInfo:t=>{info=t;},wmsSources:()=>rows.filter(r=>r.spec.type==='wms'&&r.spec.visible&&map.hasLayer(r.layer)).map(r=>r.spec),ensureWaypoints:()=>{if(!wpVisible){wpVisible=true;waypoints.addTo(map);render();persist();}},vectorSources:()=>rows.filter(r=>r.spec.type!=='wms').map(r=>({id:r.spec.id,name:r.spec.name,records:r.features,select:record=>{
  if(!r.spec.visible){r.spec.visible=true;r.layer.addTo(map);syncLabels(r);render();persist();}
  const l=record.layer,b=l.getBounds?.();if(b?.isValid())map.fitBounds(b,{padding:[35,35],maxZoom:17});else if(l.getLatLng)map.setView(l.getLatLng(),Math.max(map.getZoom(),13));
 }}))};
}
window.AtlasLayerManager={mount};
})();