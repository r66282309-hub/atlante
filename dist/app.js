(() => {
  'use strict';

  const config = window.ATLAS_CONFIG;
  const $ = id => document.getElementById(id);
  const labels = { natura: 'Natura', mare: 'Mare', borghi: 'Borghi', trekking: 'Trekking', monumenti: 'Monumenti', musei: 'Musei', arte: 'Arte' };
  const symbols = { natura: '✳', mare: '≈', borghi: '⌂', trekking: '▲', monumenti: '▥', musei: '◈', arte: '✦' };
  const state = { all: [], visible: [], selectedId: null, category: 'tutti', collection: '', query: '', demo: true, markers: new Map(), storiesByWaypoint: new Map(), photoIndex: 0, currentLayer: 'osm', editingId: null, retainedPhotos: [], saving: false, picking: false };
  let map;
  let markersGroup;
  let osmLayer;
  let satelliteLayer;
  let toastTimer;
  let supabase;
  let userPosition;
  let attributesTable,layerManager,spatialTools,wmsInfo;


  const collectionKey=v=>String(v).normalize('NFC').trim().replace(/\s+/g,' ').toLocaleLowerCase('it-IT');
  function normalizeCollections(values){
    const unique=new Map();
    for(const raw of Array.isArray(values)?values:[]){if(typeof raw!=='string')continue;const name=raw.normalize('NFC').trim().replace(/\s+/g,' ');if(!name||name.length>60||name.includes(','))continue;const k=collectionKey(name);if(!unique.has(k))unique.set(k,name);if(unique.size>=20)break;}
    return [...unique.values()];
  }
  function collectionCatalog(places){
    const result=new Map();
    for(const place of places)for(const name of place.collections||[]){const k=collectionKey(name),entry=result.get(k);if(entry)entry.count++;else result.set(k,{key:k,name,count:1});}
    return [...result.values()].sort((a,b)=>a.name.localeCompare(b.name,'it'));
  }
  function distanceKm(a,b){
    const r=Math.PI/180,dlat=(b.lat-a.lat)*r,dlon=(b.lon-a.lon)*r;
    const h=Math.sin(dlat/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dlon/2)**2;
    return 12742*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));
  }
  function relatedPlaces(place,places){
    const keys=new Set((place.collections||[]).map(collectionKey));
    const matches=places.filter(p=>p.id!==place.id).map(p=>({place:p,shared:(p.collections||[]).filter(n=>keys.has(collectionKey(n))),distance:distanceKm(place,p)}));
    const thematic=matches.filter(m=>m.shared.length).sort((a,b)=>b.shared.length-a.shared.length||a.distance-b.distance).slice(0,6);
    const used=new Set(thematic.map(m=>m.place.id));
    const nearby=matches.filter(m=>!used.has(m.place.id)&&!m.shared.length&&m.distance<=25).sort((a,b)=>a.distance-b.distance).slice(0,4);
    return {thematic,nearby};
  }

  function safeImage(input) {
    if (typeof input !== 'string' || !input.trim()) return null;
    try {
      const url = new URL(input, location.href);
      return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
    } catch { return null; }
  }

  const placeColors={natura:'#3c795d',mare:'#497f92',borghi:'#b77758',trekking:'#826a64',monumenti:'#a5764e',musei:'#655e8b',arte:'#b66e83'};
  function polygonGeometry(g) {
    if(g?.type!=='Polygon'||!Array.isArray(g.coordinates)||!g.coordinates.length)return null;
    let total=0;
    for(const ring of g.coordinates){
      if(!Array.isArray(ring)||ring.length<4||ring.some(c=>!Array.isArray(c)||c.length<2||!Number.isFinite(c[0])||!Number.isFinite(c[1])||Math.abs(c[0])>180||Math.abs(c[1])>90))return null;
      total+=ring.length;if(total>10000||ring[0][0]!==ring.at(-1)[0]||ring[0][1]!==ring.at(-1)[1]||new Set(ring.slice(0,-1).map(c=>c.slice(0,2).join(','))).size<3)return null;
    }
    return {type:'Polygon',coordinates:g.coordinates.map(r=>r.map(c=>c.slice(0,2)))};
  }
  function placeBounds(place){return place.geometry?L.geoJSON(place.geometry).getBounds():L.latLngBounds([[place.lat,place.lon]]);}
  function toWaypoint(row, demo = false) {
    const lat = Number(row.lat ?? row.latitude);
    const lon = Number(row.lon ?? row.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    const photos = Array.isArray(row.photos) ? row.photos : [];
    return {
      id: String(row.id), title: String(row.title || 'Senza titolo'),
      area: String(row.area || ''), category: labels[row.category] ? row.category : 'natura',
      lat, lon, collections: normalizeCollections(row.collections), geometry: polygonGeometry(row.geometry), visited_at: row.visited_at || null,
      description: String(row.description || 'Nessuna descrizione disponibile.'),
      owner_id: row.owner_id || null, wmsInfo: Array.isArray(row.wms_info) ? row.wms_info : [],
      photoPaths: photos.slice(),
      published: Boolean(row.published),
      photos: photos.map(photo => {
        if (typeof photo !== 'string') return null;
        if (/^https?:\/\//i.test(photo)) return safeImage(photo);
        if (supabase) return safeImage(supabase.storage.from(config.supabase.photoBucket).getPublicUrl(photo).data.publicUrl);
        return null;
      }).filter(Boolean),
      demo: demo || Boolean(row.demo)
    };
  }

  function formatDate(input) {
    if (!input) return '';
    const date = new Date(`${String(input).slice(0, 10)}T12:00:00`);
    return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
  }

  function showToast(message) {
    const toast = $('toast');
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.add('show');
    toastTimer = setTimeout(() => toast.classList.remove('show'), 3600);
  }

  function initMap() {
    if (!window.L) {
      $('map').textContent = 'Impossibile caricare Leaflet. Controlla la connessione Internet.';
      return false;
    }
    map = L.map('map', { zoomControl: false, scrollWheelZoom: true, minZoom: config.map.minZoom, maxZoom: config.map.maxZoom })
      .setView(config.map.center, config.map.zoom);
    L.control.zoom({ position: 'topleft' }).addTo(map);
    osmLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
      maxZoom: 19
    }).addTo(map);
    satelliteLayer = L.tileLayer(config.satellite.url, {
      attribution: config.satellite.attribution,
      maxNativeZoom: config.satellite.maxNativeZoom || 20,
      maxZoom: config.map.maxZoom,
      crossOrigin: false
    });
    markersGroup = L.featureGroup().addTo(map);
    let satelliteErrors = 0;
    satelliteLayer.on('tileerror', () => {
      if (state.currentLayer !== 'satellite') return;
      if (++satelliteErrors === 4) {
        setBaseLayer('osm');
        showToast('Satellite non disponibile. Ripristinata OpenStreetMap.');
      }
    });
    satelliteLayer.on('loading', () => { satelliteErrors = 0; });
    return true;
  }

  function markerIcon(place, isSelected = false) {
    const category = place.category;
    return L.divIcon({
      className: 'atlas-marker-wrap',
      html: `<span class="atlas-marker ${category}${isSelected ? ' selected' : ''}${place.published || place.demo ? '' : ' is-draft'}"><i aria-hidden="true">${symbols[category]}</i></span>`,
      iconSize: [42, 42], iconAnchor: [19, 39]
    });
  }

  function setBaseLayer(mode) {
    if (!map || state.currentLayer === mode) return;
    if (mode === 'satellite') {
      map.removeLayer(osmLayer);
      satelliteLayer.addTo(map);
    } else {
      map.removeLayer(satelliteLayer);
      osmLayer.addTo(map);
    }
    state.currentLayer = mode;
    $('osmButton').classList.toggle('is-active', mode === 'osm');
    $('satelliteButton').classList.toggle('is-active', mode === 'satellite');
    $('osmButton').setAttribute('aria-pressed', String(mode === 'osm'));
    $('satelliteButton').setAttribute('aria-pressed', String(mode === 'satellite'));
  }

  function makePlaceCard(place) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = `place-card${state.selectedId === place.id ? ' selected' : ''}${!place.demo && !place.published ? ' is-draft' : ''}`;
    item.setAttribute('aria-label', `Mostra ${place.title} sulla mappa`);

    const thumb = document.createElement('span');
    thumb.className = 'place-thumb';
    if (place.photos[0]) {
      const image = document.createElement('img');
      image.src = place.photos[0];
      image.alt = place.demo ? 'Immagine illustrativa' : `Foto di ${place.title}`;
      image.loading = 'lazy';
      image.onerror = () => image.remove();
      thumb.append(image);
    }
    const data = document.createElement('span');
    data.className = 'place-data';
    const category = document.createElement('span');
    category.className = 'place-category';
    category.textContent = `${labels[place.category]}${!place.demo && !place.published ? ' · BOZZA' : ''}`;
    const name = document.createElement('span');
    name.className = 'place-name';
    name.textContent = place.title;
    const area = document.createElement('span');
    area.className = 'place-area';
    area.textContent = place.area || `${place.lat.toFixed(4)}, ${place.lon.toFixed(4)}`;
    data.append(category, name, area);
    const arrow = document.createElement('span');
    arrow.className = 'place-arrow';
    arrow.textContent = '↗';
    item.append(thumb, data, arrow);
    item.addEventListener('click', () => openPlace(place.id));
    return item;
  }

  function renderList() {
    const list = $('placeList');
    list.replaceChildren();
    $('visibleCount').textContent = String(state.visible.length);
    if (!state.visible.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      const heading = document.createElement('strong');
      heading.textContent = state.all.length ? 'Nessun risultato' : 'La mappa ti aspetta';
      const body = document.createElement('span');
      body.textContent = state.all.length ? 'Prova un’altra ricerca o categoria.' : 'I tuoi waypoint compariranno qui.';
      empty.append(heading, body);
      list.append(empty);
      return;
    }
    state.visible.forEach(place => list.append(makePlaceCard(place)));
  }

  function renderMarkers() {
    if (!map) return;
    markersGroup.clearLayers();
    state.markers.clear();
    state.visible.forEach(place => {
      const selected=place.id===state.selectedId;
      const marker=place.geometry?L.geoJSON(place.geometry,{style:{color:placeColors[place.category],weight:selected?4:2.5,fillOpacity:selected ? .38 : .23,dashArray:!place.published&&!place.demo?'6 4':null}}):L.marker([place.lat, place.lon], { icon: markerIcon(place, selected), title: place.title });
      marker.on('click', () => openPlace(place.id));
      marker.addTo(markersGroup);
      state.markers.set(place.id, marker);
    });
  }

  function renderCollectionFilter(){
    const select=$('collectionFilter'),catalog=collectionCatalog(state.all);
    select.replaceChildren(new Option('Tutte le collezioni',''));
    for(const entry of catalog)select.append(new Option(entry.name+' ('+entry.count+')',entry.key));
    if(!catalog.some(e=>e.key===state.collection))state.collection='';
    select.value=state.collection;
    $('collectionFilterWrap').hidden=!catalog.length;
  }
  function setCollection(key){
    state.collection=key;state.category='tutti';state.query='';
    $('searchInput').value='';
    document.querySelectorAll('.filter').forEach(button=>{const active=button.dataset.category==='tutti';button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));});
    renderCollectionFilter();filterPlaces();fitAll();
  }
  function filterPlaces() {
    const query = state.query.trim().toLocaleLowerCase('it-IT');
    state.visible = state.all.filter(place =>
      (state.category === 'tutti' || place.category === state.category) &&
      (!state.collection || place.collections.some(n=>collectionKey(n)===state.collection)) &&
      (!query || [place.title, place.area, place.description,...place.collections].some(value => value.toLocaleLowerCase('it-IT').includes(query)))
    );
    if (state.selectedId && !state.visible.some(place => place.id === state.selectedId)) closePlace();
    renderList();
    renderMarkers();
    attributesTable?.refresh();
    spatialTools?.refresh();
  }

  function fitAll() {
    if (!map) return;
    if (!state.visible.length) { map.setView(config.map.center, config.map.zoom); return; }
    if (state.visible.length === 1&&!state.visible[0].geometry) { map.flyTo([state.visible[0].lat, state.visible[0].lon], 12, { duration: .6 }); return; }
    const bounds=L.latLngBounds([]);state.visible.forEach(place=>bounds.extend(placeBounds(place)));
    map.flyToBounds(bounds, { padding: [75, 75], maxZoom: 12, duration: .7 });
  }

  function setDetailImage(place, index) {
    state.photoIndex = index;
    const cover = $('detailPhoto');
    cover.style.backgroundImage = place.photos[index] ? `linear-gradient(0deg,rgba(15,45,40,.18),rgba(15,45,40,.02)),url("${place.photos[index].replaceAll('"', '%22')}")` : '';
    cover.querySelector('.detail-photo-tag').textContent = place.demo ? 'FOTO ILLUSTRATIVA' : place.photos.length ? `FOTO ${index + 1} / ${place.photos.length}` : 'NESSUNA FOTOGRAFIA';
    [...$('photoStrip').children].forEach((button, i) => button.classList.toggle('active', i === index));
  }

  function renderCollectionsAndRelated(place){
    const root=$('detailCollections'),chips=$('detailCollectionList'),related=$('detailRelatedPlaces'),list=$('detailRelatedList');
    chips.replaceChildren();list.replaceChildren();root.hidden=!place.collections.length;
    for(const name of place.collections){const b=document.createElement('button');b.type='button';b.className='atlas-collection-chip';b.textContent=name;b.addEventListener('click',()=>setCollection(collectionKey(name)));chips.append(b);}
    const {thematic,nearby}=relatedPlaces(place,state.all);
    related.hidden=!thematic.length&&!nearby.length;
    function group(title,items,isTheme){
      if(!items.length)return;
      const heading=document.createElement('h4');heading.textContent=title;list.append(heading);
      for(const entry of items){
        const p=entry.place,b=document.createElement('button');b.type='button';b.className='atlas-related-place';
        if(p.photos[0]){const img=document.createElement('img');img.src=p.photos[0];img.alt='';img.loading='lazy';img.onerror=()=>img.remove();b.append(img);}
        const content=document.createElement('span'),name=document.createElement('strong'),meta=document.createElement('small');name.textContent=p.title;meta.textContent=(isTheme?entry.shared.join(' · '):entry.distance.toLocaleString('it-IT',{maximumFractionDigits:1})+' km in linea d’aria')+(!p.demo&&!p.published?' · BOZZA':'');content.append(name,meta);b.append(content);
        b.addEventListener('click',()=>{if(!state.visible.includes(p)){state.collection='';state.category='tutti';state.query='';$('searchInput').value='';document.querySelectorAll('.filter').forEach(btn=>{const active=btn.dataset.category==='tutti';btn.classList.toggle('active',active);btn.setAttribute('aria-pressed',String(active));});renderCollectionFilter();filterPlaces();}layerManager?.ensureWaypoints();openPlace(p.id);});list.append(b);
      }
    }
    group('Della stessa collezione',thematic,true);group('Nelle vicinanze',nearby,false);
  }
  function renderRelatedStories(place) {
    const section = $('placeStories');
    const list = $('placeStoriesList');
    const stories = state.storiesByWaypoint.get(place.id) || [];
    list.replaceChildren();
    section.hidden = !stories.length;
    for (const story of stories) {
      const link = document.createElement('a');
      link.className = 'place-story-link';
      link.href = `./storie/?story=${encodeURIComponent(story.id)}`;
      const text = document.createElement('span');
      text.textContent = story.title || 'Geostoria senza titolo';
      const arrow = document.createElement('span');
      arrow.className = 'place-story-arrow';
      arrow.textContent = '↗';
      link.append(text, arrow);
      if (!story.published && window.atlasAuth?.editor) {
        const draft = document.createElement('small');
        draft.textContent = 'BOZZA PRIVATA';
        text.append(draft);
      }
      list.append(link);
    }
  }


  function maySaveWms(place) {
    return Boolean(window.atlasAuth?.editor && window.atlasAuth?.user && supabase && place && !place.demo && (!place.owner_id || place.owner_id === window.atlasAuth.user.id));
  }
  async function changeSavedWms(id, mutate) {
    const place=state.all.find(p=>p.id===id);
    if(!maySaveWms(place))throw Error('Non hai i permessi per modificare questo waypoint.');
    const table=supabase.from(config.supabase.table);
    const {data:old,error:readError}=await table.select('wms_info,updated_at').eq('id',id).single();
    if(readError)throw readError;
    const updated=mutate(Array.isArray(old.wms_info)?old.wms_info:[]);
    if(updated.length>50)throw Error('Massimo 50 schede per waypoint.');
    const {data,error}=await supabase.from(config.supabase.table).update({wms_info:updated,updated_at:new Date().toISOString()}).eq('id',id).eq('updated_at',old.updated_at).select('wms_info').maybeSingle();
    if(error)throw error;
    if(!data)throw Error('Modifica non eseguita: verifica i permessi o riprova dopo un aggiornamento concorrente.');
    place.wmsInfo=data.wms_info;
    if(state.selectedId===id)renderSavedWms(place);
  }
  function renderSavedWms(place) {
    const root=$('detailWmsInfo');if(!root)return;
    root.replaceChildren();
    const entries=place.wmsInfo||[];
    root.hidden=!entries.length;
    if(!entries.length)return;
    const heading=document.createElement('h3');heading.textContent='ⓘ INFORMAZIONI CARTOGRAFICHE';root.append(heading);
    for(const entry of entries){
      if(!entry||typeof entry!=='object')continue;
      const details=document.createElement('details');details.className='atlas-saved-wms';
      const summary=document.createElement('summary');summary.textContent=String(entry.layerName||'Informazione WMS');details.append(summary);
      const meta=document.createElement('p');meta.className='atlas-layer-note';meta.textContent=[entry.layerId,entry.source,entry.queriedAt?new Date(entry.queriedAt).toLocaleString('it-IT'):'',Number.isFinite(entry.lat)&&Number.isFinite(entry.lon)?entry.lat.toFixed(6)+'°, '+entry.lon.toFixed(6)+'°':''].filter(Boolean).join(' · ');details.append(meta);
      const dl=document.createElement('dl');dl.className='atlas-info-attrs';
      for(const [key,val] of Object.entries(entry.attributes||{})){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=key;dd.textContent=val==null?'—':typeof val==='object'?JSON.stringify(val):String(val);dl.append(dt,dd);}
      if(dl.childElementCount)details.append(dl);
      if(entry.text){const pre=document.createElement('pre');pre.className='atlas-info-text';pre.textContent=entry.text;details.append(pre);}
      if(entry.featureId){const idLabel=document.createElement('p');idLabel.className='atlas-layer-note';idLabel.textContent='ID elemento: '+entry.featureId;details.append(idLabel);}
      if(maySaveWms(place)){const remove=document.createElement('button');remove.type='button';remove.className='atlas-layer-button';remove.textContent='Rimuovi scheda';remove.addEventListener('click',async()=>{if(!confirm('Rimuovere questa informazione cartografica dal waypoint?'))return;remove.disabled=true;try{await changeSavedWms(place.id,items=>items.filter(item=>item.id!==entry.id));showToast('Scheda rimossa.');}catch(e){showToast(e.message||'Errore');remove.disabled=false;}});details.append(remove);}
      root.append(details);
    }
  }
  async function saveWmsToWaypoint(id,entry){
    const place=state.all.find(p=>p.id===id);
    await changeSavedWms(id,items=>[...items,{...entry,id:crypto.randomUUID?.()||String(Date.now())}]);
    showToast('Informazioni salvate in '+place.title+'.');
  }

  function openPlace(id) {
    const place = state.all.find(item => item.id === id);
    if (!place || !state.visible.includes(place)) return;
    state.selectedId = id;
    attributesTable?.mapSelect('waypoints',id);
    renderList();
    renderMarkers();
    $('detailCategory').textContent = `${labels[place.category].toLocaleUpperCase('it-IT')}${!place.demo && !place.published ? ' · BOZZA' : ''}`;
    $('detailDate').textContent = formatDate(place.visited_at);
    $('detailTitle').textContent = place.title;
    $('detailArea').textContent = place.area;
    $('detailDescription').textContent = place.description;
    renderSavedWms(place);
    renderRelatedStories(place);
    renderCollectionsAndRelated(place);
    $('detailCoords').textContent = `${place.lat.toFixed(5)}° N, ${place.lon.toFixed(5)}° E`;
    $('editPlaceButton').hidden = !maySaveWms(place);
    $('deletePlaceButton').hidden = !maySaveWms(place);
    const strip = $('photoStrip');
    strip.replaceChildren();
    place.photos.forEach((url, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-label', `Mostra foto ${i + 1} di ${place.title}`);
      const img = document.createElement('img');
      img.src = url;
      img.alt = `Anteprima foto ${i + 1}`;
      button.append(img);
      button.addEventListener('click', () => setDetailImage(place, i));
      strip.append(button);
    });
    strip.style.display = place.photos.length > 1 ? 'flex' : 'none';
    setDetailImage(place, 0);
    const panel = $('detailPanel');
    panel.classList.add('open');
    panel.setAttribute('aria-hidden', 'false');
    if(place.geometry)map.flyToBounds(placeBounds(place),{padding:[65,65],maxZoom:17,duration:.7});else map.flyTo([place.lat, place.lon], Math.max(map.getZoom(), 11), { duration: .7 });
    if (window.innerWidth > 760) setTimeout(() => map.panBy([Math.min(165, map.getSize().x * .12), 0], { animate: true, duration: .3 }), 760);
  }

  function closePlace() {
    state.selectedId = null;
    $('detailPanel').classList.remove('open');
    $('detailPanel').setAttribute('aria-hidden', 'true');
    renderList();
    renderMarkers();
  }

  function locateMe() {
    if (!navigator.geolocation) { showToast('Geolocalizzazione non disponibile in questo browser.'); return; }
    showToast('Ricerca della tua posizione…');
    navigator.geolocation.getCurrentPosition(position => {
      const point = [position.coords.latitude, position.coords.longitude];
      if (userPosition) map.removeLayer(userPosition);
      userPosition = L.circleMarker(point, { radius: 7, color: '#fff', weight: 3, fillColor: '#3a85bd', fillOpacity: 1 }).addTo(map);
      userPosition.bindTooltip('La tua posizione');
      map.flyTo(point, 12, { duration: .8 });
    }, () => showToast('Posizione non disponibile o autorizzazione negata.'), { enableHighAccuracy: false, timeout: 12000 });
  }

  function formMessage(message, error = false) {
    const node = $('waypointFormStatus');
    node.textContent = message;
    node.classList.toggle('is-error', error);
  }

  function imageLink(path) {
    if (/^https?:\/\//i.test(path)) return safeImage(path);
    return safeImage(supabase.storage.from(config.supabase.photoBucket).getPublicUrl(path).data.publicUrl);
  }

  function renderExistingPhotos() {
    const list = $('waypointExistingPhotos');
    list.replaceChildren();
    state.retainedPhotos.forEach((path, i) => {
      const url = imageLink(path);
      if (!url) return;
      const wrapper = document.createElement('span');
      wrapper.className = 'waypoint-existing-photo';
      const img = document.createElement('img');
      img.src = url;
      img.alt = `Fotografia ${i + 1}`;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.title = 'Rimuovi la fotografia dal waypoint';
      remove.setAttribute('aria-label', `Rimuovi foto ${i + 1}`);
      remove.textContent = '×';
      remove.addEventListener('click', () => { state.retainedPhotos.splice(i, 1); renderExistingPhotos(); });
      wrapper.append(img, remove);
      list.append(wrapper);
    });
  }

  function openWaypointEditor(id = null, drawnGeometry=null, drawnName='') {
    if (!window.atlasAuth?.editor) { window.atlasAuth?.open(); return; }
    const place = state.all.find(item => item.id === id && !item.demo);
    state.editingId = place?.id || null;
    state.editingGeometry=place?.geometry||polygonGeometry(drawnGeometry);
    state.retainedPhotos = place ? place.photoPaths.slice() : [];
    $('waypointForm').reset();
    $('waypointDialogTitle').innerHTML = place ? 'Modifica <em>luogo.</em>' : 'Nuovo <em>luogo.</em>';
    $('waypointTitle').value = place?.title || drawnName || '';
    $('waypointArea').value = place?.area || '';
    $('waypointCategory').value = place?.category || 'natura';
    $('waypointLat').value = place?.lat ?? map.getCenter().lat.toFixed(6);
    $('waypointLon').value = place?.lon ?? map.getCenter().lng.toFixed(6);
    if(!place&&drawnGeometry){const point=state.editingGeometry?L.geoJSON(state.editingGeometry).getBounds().getCenter():L.latLng(drawnGeometry.coordinates[1],drawnGeometry.coordinates[0]);$('waypointLat').value=point.lat.toFixed(6);$('waypointLon').value=point.lng.toFixed(6);}
    $('waypointLat').readOnly=!!state.editingGeometry;$('waypointLon').readOnly=!!state.editingGeometry;$('waypointPickMap').hidden=!!state.editingGeometry;
    $('waypointGeometryHint').hidden=!state.editingGeometry;
    $('waypointVisited').value = place?.visited_at || '';
    $('waypointDescription').value = place?.description === 'Nessuna descrizione disponibile.' ? '' : place?.description || '';
    $('waypointCollections').value=(place?.collections||[]).join(', ');
    const suggestions=$('waypointCollectionSuggestions');suggestions.replaceChildren();for(const entry of collectionCatalog(state.all)){const b=document.createElement('button');b.type='button';b.className='atlas-collection-chip';b.textContent='＋ '+entry.name;b.addEventListener('click',()=>{const input=$('waypointCollections'),names=normalizeCollections(input.value.split(','));if(!names.some(n=>collectionKey(n)===entry.key)&&names.length<20)input.value=[...names,entry.name].join(', ');});suggestions.append(b);}
    $('waypointPublished').checked = place?.published || false;
    $('waypointDelete').hidden = !maySaveWms(place);
    formMessage('');
    renderExistingPhotos();
    $('waypointDialog').showModal();
    $('waypointTitle').focus();
  }

  function createPlaceFromGeometry(geometry,name=''){
    if(!window.atlasAuth?.editor){window.atlasAuth?.open();return false;}
    if(!supabase)throw Error('Database non disponibile.');
    if(geometry?.type==='Polygon'){if(!polygonGeometry(geometry))throw Error('Poligono non valido.');}
    else if(geometry?.type!=='Point'||!Array.isArray(geometry.coordinates)||!Number.isFinite(geometry.coordinates[0])||!Number.isFinite(geometry.coordinates[1])||Math.abs(geometry.coordinates[0])>180||Math.abs(geometry.coordinates[1])>90)throw Error('Punto non valido.');
    openWaypointEditor(null,geometry,name);return true;
  }
  function pickPointOnMap() {
    if (state.picking || state.saving) return;
    spatialTools?.cancel();wmsInfo?.close();
    state.picking = true;
    $('waypointDialog').close();
    const banner = document.createElement('div');
    banner.className = 'waypoint-pick-banner';
    banner.textContent = 'Fai clic sulla mappa per posizionare il waypoint';
    document.querySelector('.map-area').append(banner);
    map.getContainer().style.cursor = 'crosshair';
    map.once('click', event => {
      $('waypointLat').value = event.latlng.lat.toFixed(6);
      $('waypointLon').value = event.latlng.lng.toFixed(6);
      banner.remove();
      map.getContainer().style.cursor = '';
      state.picking = false;
      $('waypointDialog').showModal();
      formMessage('Coordinate selezionate dalla mappa.');
    });
  }

  async function reduceWaypointPhoto(file) {
    const bitmap = await createImageBitmap(file);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width / 3));
      canvas.height = Math.max(1, Math.round(bitmap.height / 3));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Ridimensionamento non disponibile.');
      const type = file.type === 'image/png' ? 'image/png' : file.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
      if (type === 'image/jpeg') {
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return await new Promise((resolve, reject) => canvas.toBlob(
        blob => blob ? resolve(blob) : reject(new Error('Impossibile ridimensionare la fotografia.')),
        type, .85
      ));
    } finally { bitmap.close?.(); }
  }

  async function saveWaypoint(event) {
    event.preventDefault();
    if (!window.atlasAuth?.editor || !supabase || state.saving) return;
    const lat = Number($('waypointLat').value);
    const lon = Number($('waypointLon').value);
    if (!$('waypointTitle').value.trim() || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      formMessage('Compila il nome e le coordinate valide.', true); return;
    }
    const rawCollections=$('waypointCollections').value.split(',').map(s=>s.trim()).filter(Boolean);
    if(rawCollections.length>20||rawCollections.some(n=>n.length>60)){formMessage('Massimo 20 collezioni, ciascuna di 60 caratteri.',true);return;}
    const collections=normalizeCollections(rawCollections);
    const files = Array.from($('waypointPhotos').files || []);
    const reducePhotos = $('waypointPhotoReduce').checked;
    const maxInputBytes = reducePhotos ? 25000000 : 10000000;
    if (files.some(file => !['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type) || file.size > maxInputBytes)) {
      formMessage(`Usa JPG, PNG, WebP o AVIF, massimo ${maxInputBytes / 1000000} MB a fotografia.`, true); return;
    }
    state.saving = true;
    $('waypointSave').disabled = true;
    $('waypointDelete').disabled = true;
    try {
      const id = state.editingId || crypto.randomUUID();
      const photos = state.retainedPhotos.slice();
      for (let i = 0; i < files.length; i++) {
        if (reducePhotos) formMessage(`Ridimensionamento fotografia ${i + 1} di ${files.length}…`);
        const file = reducePhotos ? await reduceWaypointPhoto(files[i]) : files[i];
        if (file.size > 10000000) throw new Error('La fotografia supera ancora il limite di 10 MB.');
        formMessage(`Caricamento fotografia ${i + 1} di ${files.length}…`);
        const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif' }[file.type];
        const path = `${window.atlasAuth.user.id}/waypoints/${id}/${crypto.randomUUID()}.${extension}`;
        const { error } = await supabase.storage.from(config.supabase.photoBucket).upload(path, file, { contentType: file.type, upsert: false });
        if (error) throw error;
        photos.push(path);
      }
      formMessage('Salvataggio nel database…');
      const payload = {
        id, owner_id: window.atlasAuth.user.id,
        title: $('waypointTitle').value.trim(), area: $('waypointArea').value.trim(),
        category: $('waypointCategory').value, lat, lon, geometry: state.editingGeometry||null,
        visited_at: $('waypointVisited').value || null,
        description: $('waypointDescription').value.trim(), photos, collections,
        published: $('waypointPublished').checked
      };
      const { error } = await supabase.from(config.supabase.table).upsert(payload, { onConflict: 'id' });
      if (error) throw error;
      $('waypointDialog').close();
      showToast(payload.published ? 'Waypoint pubblicato con successo.' : 'Waypoint salvato come bozza privata.');
      await loadPlaces(false);
      if (state.visible.some(place => place.id === id)) openPlace(id);
    } catch (error) {
      console.error('Salvataggio waypoint:', error);
      formMessage(`Non è stato possibile salvare: ${error.message || 'errore sconosciuto'}.`, true);
    } finally {
      state.saving = false;
      $('waypointSave').disabled = false;
      $('waypointDelete').disabled = false;
    }
  }

  async function deleteWaypoint(id = state.editingId) {
    const place=state.all.find(p=>p.id===id);
    if (!maySaveWms(place) || state.saving) return;
    if (!confirm('Eliminare definitivamente «'+place.title+'»? Il luogo e i suoi collegamenti alle geostorie saranno rimossi. Le fotografie già caricate nello Storage non saranno cancellate.')) return;
    state.saving = true;
    const controls=['waypointDelete','waypointSave','deletePlaceButton','editPlaceButton'].map($);
    controls.forEach(button=>button.disabled=true);
    try {
      const { data,error } = await supabase.from(config.supabase.table).delete().eq('id',id).select('id').maybeSingle();
      if (error) throw error;
      if (!data) throw Error('Nessun luogo eliminato: verifica i permessi o aggiorna la pagina.');
      if ($('waypointDialog').open) $('waypointDialog').close();
      state.all=state.all.filter(p=>p.id!==id);
      if(state.selectedId===id)closePlace();
      filterPlaces();
      showToast('Luogo eliminato.');
      await loadPlaces(false);
    } catch (error) {
      const message='Eliminazione non riuscita: '+(error.message||'errore sconosciuto');
      if($('waypointDialog').open)formMessage(message,true);else showToast(message);
    } finally { state.saving=false;controls.forEach(button=>button.disabled=false); }
  }

  async function loadRelatedStories() {
    state.storiesByWaypoint = new Map();
    if (!supabase) return;
    try {
      let storiesQuery = supabase.from('geostories').select('id,title,published');
      if (!window.atlasAuth?.editor) storiesQuery = storiesQuery.eq('published', true);
      const [storiesResult, linksResult] = await Promise.all([
        storiesQuery,
        supabase.from('geostory_waypoints').select('geostory_id,waypoint_id,position').order('position', { ascending: true })
      ]);
      if (storiesResult.error) throw storiesResult.error;
      if (linksResult.error) throw linksResult.error;
      const stories = new Map((storiesResult.data || []).map(story => [story.id, story]));
      for (const link of linksResult.data || []) {
        const story = stories.get(link.geostory_id);
        if (!story) continue;
        if (!state.storiesByWaypoint.has(link.waypoint_id)) state.storiesByWaypoint.set(link.waypoint_id, []);
        const related = state.storiesByWaypoint.get(link.waypoint_id);
        if (!related.some(item => item.id === story.id)) related.push(story);
      }
      if (state.selectedId) {
        const place = state.all.find(item => item.id === state.selectedId);
        if (place) renderRelatedStories(place);
      }
    } catch (error) { console.warn('Geostorie associate non disponibili:', error); }
  }

  async function loadPlaces(firstLoad = true) {
    const settings = config.supabase;
    if (settings.url && settings.anonKey) {
      try {
        await window.atlasAuth?.ready;
        supabase = window.atlasAuth?.client;
        if (!supabase) throw new Error('Client Supabase non disponibile');
        let query = supabase.from(settings.table).select('id,title,area,category,lat,lon,visited_at,description,photos,published,owner_id,wms_info,geometry,collections').order('visited_at', { ascending: false });
        if (!window.atlasAuth?.editor) query = query.eq('published', true);
        const { data, error } = await query;
        if (error) throw error;
        state.demo = !data?.length && !window.atlasAuth?.editor;
        state.all = (data || []).map(row => toWaypoint(row)).filter(Boolean);
        await loadRelatedStories();
        if (!state.demo) {
          $('dataStatus').textContent = window.atlasAuth?.editor ? 'Area editor · bozze e pubblicati' : 'Luoghi e storie da scoprire';
          document.querySelector('.data-state').classList.add('connected');
        } else {
          $('dataStatus').textContent = 'Atlante in preparazione · luoghi dimostrativi';
        }
      } catch (error) {
        console.error('Caricamento Supabase:', error);
        $('dataStatus').textContent = 'Luoghi temporaneamente non disponibili';
        showToast('Errore Supabase: visualizzo i waypoint di esempio.');
      }
    }
    if (state.demo) {
      try {
        const response = await fetch('./data/waypoints.json');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        state.all = data.map(row => toWaypoint(row, true)).filter(Boolean);
      } catch (error) {
        console.error('Caricamento esempi:', error);
        showToast('Non riesco a leggere i waypoint dimostrativi.');
      }
    }
    state.all.sort((a, b) => (b.visited_at || '').localeCompare(a.visited_at || ''));
    $('totalCount').textContent = String(state.all.length).padStart(2, '0');
    $('photoCount').textContent = String(state.all.reduce((total, place) => total + place.photos.length, 0)).padStart(2, '0');
    renderCollectionFilter();
    filterPlaces();
    if(state.selectedId){const selected=state.all.find(p=>p.id===state.selectedId);if(selected)renderCollectionsAndRelated(selected);}
    if (firstLoad) {
      const linkedWaypoint = new URLSearchParams(window.location.search).get('waypoint');
      setTimeout(() => {
        if (linkedWaypoint && state.visible.some(place => place.id === linkedWaypoint)) openPlace(linkedWaypoint);
        else fitAll();
      }, 300);
    }
  }

  function bindActions() {
    $('osmButton').addEventListener('click', () => setBaseLayer('osm'));
    $('satelliteButton').addEventListener('click', () => setBaseLayer('satellite'));
    $('fitMapButton').addEventListener('click', fitAll);
    $('fitListButton').addEventListener('click', fitAll);
    $('locateButton').addEventListener('click', locateMe);
    $('searchInput').addEventListener('input', event => { state.query = event.target.value; filterPlaces(); });
    $('collectionFilter').addEventListener('change',event=>{state.collection=event.target.value;filterPlaces();fitAll();});
    $('filters').addEventListener('click', event => {
      const button = event.target.closest('[data-category]');
      if (!button) return;
      state.category = button.dataset.category;
      document.querySelectorAll('.filter').forEach(item => {
        const active = item === button;
        item.classList.toggle('active', active);
        item.setAttribute('aria-pressed', String(active));
      });
      filterPlaces();
      fitAll();
    });
    $('closeDetailButton').addEventListener('click', closePlace);
    $('copyCoordsButton').addEventListener('click', async () => {
      const place = state.all.find(item => item.id === state.selectedId);
      if (!place) return;
      try { await navigator.clipboard.writeText(`${place.lat}, ${place.lon}`); showToast('Coordinate copiate negli appunti.'); }
      catch { showToast(`${place.lat}, ${place.lon}`); }
    });
    $('aboutButton').addEventListener('click', () => $('infoDialog').showModal());
    $('addButton').addEventListener('click', () => openWaypointEditor());
    $('editPlaceButton').addEventListener('click', () => openWaypointEditor(state.selectedId));
    $('deletePlaceButton').addEventListener('click', () => void deleteWaypoint(state.selectedId));
    $('closeWaypointDialog').addEventListener('click', () => $('waypointDialog').close());
    $('waypointPickMap').addEventListener('click', pickPointOnMap);
    $('waypointForm').addEventListener('submit', event => void saveWaypoint(event));
    $('waypointDelete').addEventListener('click', () => void deleteWaypoint());
    window.addEventListener('atlas-auth-changed', () => { if (supabase) void loadPlaces(false); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && state.selectedId) closePlace(); });
  }

  bindActions();
  if (initMap()) {
    try {
      layerManager=window.AtlasLayerManager?.mount({map,waypoints:markersGroup,onCreatePlace:createPlaceFromGeometry});
      attributesTable=window.AtlasAttributeTable?.mount({map,vectorSources:()=>layerManager?.vectorSources()||[],waypointSource:()=>({
        id:'waypoints',name:'Waypoint di Atlante',fields:['Nome','Categoria','Località','Latitudine','Longitudine','Data visita','Descrizione','Foto','Stato'],
        records:state.visible.map(p=>({id:p.id,geometry:p.geometry||{type:'Point',coordinates:[p.lon,p.lat]},properties:{Nome:p.title,Categoria:labels[p.category],Località:p.area,Latitudine:p.lat,Longitudine:p.lon,'Data visita':p.visited_at||'',Descrizione:p.description,Foto:p.photos.length,Stato:p.demo?'Esempio':p.published?'Pubblicato':'Bozza'}})),
        select:r=>{layerManager?.ensureWaypoints();openPlace(r.id);}
      })});
      layerManager?.setTable(attributesTable);
    } catch (error) { console.error('Strumenti GIS:',error); }
    try { spatialTools=window.AtlasSpatialTools?.mount({map,records:()=>state.visible,onSelect:id=>{layerManager?.ensureWaypoints();openPlace(id);},isPicking:()=>state.picking,cancelInfo:()=>wmsInfo?.close(),onSaveGeometry:(name,f)=>{if(!layerManager?.addGeometry)throw Error('Gestore dei layer non disponibile.');return layerManager.addGeometry(name,f);},onCreatePlace:createPlaceFromGeometry}); } catch (error) { console.error('Analisi spaziale:',error); }
    try { wmsInfo=window.AtlasWmsInfo?.mount({map,sources:()=>layerManager?.wmsSources()||[],cancelSpatial:()=>spatialTools?.cancel(),isPicking:()=>state.picking,waypointTargets:()=>state.all.filter(maySaveWms),saveToWaypoint:saveWmsToWaypoint});layerManager?.setInfo(wmsInfo); } catch (error) { console.error('GetFeatureInfo:',error); }
    loadPlaces();
  }
})();
