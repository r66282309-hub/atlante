(() => {
'use strict';
const el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
const str=v=>v==null?'':typeof v==='object'?JSON.stringify(v):String(v);
const PAGE=50;
function mount({map,waypointSource,vectorSources}){
 const panel=document.getElementById('atlasAttributesPanel'),toggle=document.getElementById('atlasAttributesButton');
 if(!panel||!toggle)return null;
 const q=s=>panel.querySelector(s),source=q('[data-attr-source]'),search=q('[data-attr-search]'),field=q('[data-attr-field]'),head=q('thead'),body=q('tbody'),count=q('[data-attr-count]'),prev=q('[data-attr-prev]'),next=q('[data-attr-next]'),csv=q('[data-attr-csv]'),geo=q('[data-attr-geojson]');
 let active='waypoints',selected=null,sortKey=null,sortDir=1,page=0,highlight=null,filtered=[],fields=[],current=null;
 const sources=()=>[waypointSource(),...vectorSources()];
 const clearHighlight=()=>{if(highlight){map.removeLayer(highlight);highlight=null;}};
 function highlightGeometry(g){
  clearHighlight();if(!g)return;
  const pane='atlasAttributeHighlight';if(!map.getPane(pane)){const p=map.createPane(pane);p.style.zIndex='610';p.style.pointerEvents='none';}
  const style={pane,color:'#f4a62a',weight:5,opacity:1,fillColor:'#f4a62a',fillOpacity:.18,interactive:false};
  highlight=L.geoJSON({type:'Feature',geometry:g,properties:{}},{pane,interactive:false,style,pointToLayer:(_,ll)=>L.circleMarker(ll,{...style,radius:12})}).addTo(map);
 }
 function show(open){panel.hidden=!open;toggle.setAttribute('aria-expanded',String(open));toggle.classList.toggle('is-active',open);if(open){refresh();source.focus();}else{clearHighlight();toggle.focus();}}
 toggle.addEventListener('click',()=>show(panel.hidden));q('[data-attr-close]').addEventListener('click',()=>show(false));
 panel.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();show(false);}});
 function switchTo(id){active=id;selected=null;sortKey=null;sortDir=1;page=0;search.value='';field.value='';clearHighlight();}
 function refresh(){
  if(panel.hidden)return;
  const ss=sources();if(!ss.some(s=>s.id===active))switchTo('waypoints');
  source.replaceChildren(...ss.map(s=>new Option(s.name,s.id)));source.value=active;current=ss.find(s=>s.id===active);if(!current)return;
  const old=field.value;fields=current.fields||[...new Set(current.records.flatMap(r=>Object.keys(r.properties||{})))];
  field.replaceChildren(new Option('Tutti i campi',''),...fields.map(k=>new Option(k,k)));if(fields.includes(old))field.value=old;
  if(sortKey&&!fields.includes(sortKey))sortKey=null;
  if(selected!==null&&!current.records.some(r=>r.id===selected)){selected=null;clearHighlight();}
  render();
 }
 function render(){
  if(!current)return;
  const term=search.value.trim().toLocaleLowerCase('it-IT'),key=field.value;
  filtered=current.records.filter(r=>!term||(key?[r.properties[key]]:fields.map(k=>r.properties[k])).some(v=>str(v).toLocaleLowerCase('it-IT').includes(term)));
  if(sortKey)filtered.sort((a,b)=>{const x=a.properties[sortKey],y=b.properties[sortKey];return sortDir*(typeof x==='number'&&typeof y==='number'?x-y:str(x).localeCompare(str(y),'it',{numeric:true,sensitivity:'base'}));});
  const pages=Math.max(1,Math.ceil(filtered.length/PAGE));page=Math.max(0,Math.min(page,pages-1));
  head.replaceChildren();body.replaceChildren();const hr=el('tr');hr.append(el('th','','#'));
  for(const k of fields){const th=el('th'),button=el('button','atlas-attr-sort',k+(sortKey===k?(sortDir===1?' ↑':' ↓'):''));button.type='button';button.addEventListener('click',()=>{sortDir=sortKey===k?-sortDir:1;sortKey=k;page=0;render();});th.setAttribute('aria-sort',sortKey===k?(sortDir===1?'ascending':'descending'):'none');th.append(button);hr.append(th);}
  head.append(hr);
  for(const [i,r] of filtered.slice(page*PAGE,(page+1)*PAGE).entries()){
   const tr=el('tr',r.id===selected?'is-selected':'');tr.dataset.record=String(r.id);tr.setAttribute('aria-selected',String(r.id===selected));
   const num=el('td'),button=el('button','atlas-attr-select',String(page*PAGE+i+1));button.type='button';button.setAttribute('aria-label','Seleziona elemento '+(page*PAGE+i+1));num.append(button);tr.append(num);
   for(const k of fields){const value=str(r.properties[k]),td=el('td','',value||'—');td.title=value;tr.append(td);}
   tr.addEventListener('click',()=>selectRecord(r));body.append(tr);
  }
  if(!filtered.length){const tr=el('tr'),td=el('td','','Nessun elemento corrispondente.');td.colSpan=fields.length+1;tr.append(td);body.append(tr);}
  count.textContent=filtered.length+' / '+current.records.length+' elementi · pagina '+(page+1)+' / '+pages+(selected!==null?' · 1 selezionato':'');
  prev.disabled=page===0;next.disabled=page>=pages-1;csv.disabled=geo.disabled=!filtered.length;
 }
 function selectRecord(r){
  selected=r.id;highlightGeometry(r.geometry);current.select(r);render();
 }
 function mapSelect(id,record){
  if(panel.hidden||active!==id)return;
  selected=record;const r=current?.records.find(x=>x.id===record);if(r)highlightGeometry(r.geometry);
  const i=filtered.findIndex(x=>x.id===record);if(i>=0)page=Math.floor(i/PAGE);render();
  [...body.rows].find(tr=>tr.dataset.record===String(record))?.scrollIntoView({block:'nearest'});
 }
 function download(content,mime,ext){
  const u=URL.createObjectURL(new Blob([content],{type:mime})),a=el('a');a.href=u;a.download=(current.name.replace(/[^\p{L}\p{N}_-]+/gu,'_')||'layer')+'.'+ext;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);
 }
 function cell(v){let s=str(v);if(typeof v!=='number'&&/^[\s]*[=+\-@]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
 csv.addEventListener('click',()=>{const lines=[fields.map(cell).join(';'),...filtered.map(r=>fields.map(k=>cell(r.properties[k])).join(';'))];download('\uFEFF'+lines.join('\r\n'),'text/csv;charset=utf-8','csv');});
 geo.addEventListener('click',()=>download(JSON.stringify({type:'FeatureCollection',features:filtered.map(r=>({type:'Feature',geometry:r.geometry,properties:r.properties}))},null,2),'application/geo+json','geojson'));
 source.addEventListener('change',()=>{switchTo(source.value);refresh();});
 search.addEventListener('input',()=>{page=0;render();});field.addEventListener('change',()=>{page=0;render();});
 prev.addEventListener('click',()=>{page--;render();});next.addEventListener('click',()=>{page++;render();});
 q('[data-attr-clear]').addEventListener('click',()=>{selected=null;clearHighlight();render();});
 return {open:id=>{if(id&&id!==active)switchTo(id);show(true);},refresh,mapSelect};
}
window.AtlasAttributeTable={mount};
})();