(() => {
  'use strict';
  // Narrative blocks plug into the existing JSONB story blocks. All media
  // is rendered via DOM APIs rather than inserting user-authored HTML.
  const $ = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = String(text);
    return node;
  };
  const textField = (label, value, onInput, options = {}) => {
    const row = $('label', 'narrative-field');
    const title = $('span', '', label);
    const el = document.createElement(options.select ? 'select' : options.multiline ? 'textarea' : 'input');
    if (options.select) {
      options.select.forEach(([id, name]) => {
        const opt = $('option', '', name); opt.value = id; el.append(opt);
      });
    } else if (options.multiline) el.rows = options.rows || 3;
    else el.type = options.type || 'text';
    el.value = value || '';
    el.placeholder = options.placeholder || '';
    el.addEventListener(options.commit ? 'change' : 'input', () => onInput(el.value));
    row.append(title, el);
    return row;
  };
  const button = (label, action, cls = '') => {
    const btn = $('button', cls, label);
    btn.type = 'button';
    btn.addEventListener('click', action);
    return btn;
  };
  const image = (src, caption, ctx) => {
    const url = ctx.imageUrl(src);
    if (!url) return $('div','narrative-empty','▧  La fotografia apparirà qui');
    const img = $('img'); img.src = url; img.alt = caption || 'Fotografia della geostoria';
    img.loading = 'lazy'; img.decoding = 'async';
    img.onerror = () => img.replaceWith($('div','narrative-empty','Immagine non disponibile'));
    return img;
  };
  const imageUpload = (block, key, ctx, multiple = false) => {
    const row = $('div','narrative-upload');
    const input = $('input'); input.type = 'file'; input.accept = 'image/*'; input.multiple = multiple; input.hidden = true;
    const trigger = button(multiple ? '＋ Carica fotografie' : '▧ Carica immagine', () => input.click());
    input.addEventListener('change', () => {
      if (input.files?.length) void ctx.uploadImages([...input.files],block.id,key);
      input.value = '';
    });
    row.append(trigger,input);
    return row;
  };
  const safeItems = block => (Array.isArray(block.photos) ? block.photos : []).filter(item => item && typeof item.src === 'string');
  const galleryModes = [['mosaic','Mosaico'],['carousel','Carosello'],['album','Album']];
  const galleryMode = block => galleryModes.some(([key])=>key===block.galleryMode) ? block.galleryMode : 'carousel';

  function openGalleryLightbox(items,start,ctx) {
    const dialog = $('dialog','narrative-lightbox narrative-gallery-lightbox');
    dialog.setAttribute('aria-label','Galleria fotografica a schermo intero');
    const stage = $('div','gallery-lightbox-stage');
    const label = $('p','gallery-lightbox-caption');
    const count = $('span','gallery-lightbox-count');
    let position=start;
    const close = button('×',()=>dialog.close(),'narrative-lightbox-close');
    close.setAttribute('aria-label','Chiudi galleria');
    const previous=button('‹',()=>move(-1),'narrative-gallery-nav narrative-prev');
    const next=button('›',()=>move(1),'narrative-gallery-nav narrative-next');
    previous.setAttribute('aria-label','Foto precedente');
    next.setAttribute('aria-label','Foto successiva');
    previous.hidden=next.hidden=items.length<2;
    function refresh(){
      const item=items[position],img=image(item.src,item.caption,ctx);
      if(img.tagName==='IMG')img.loading='eager';
      stage.replaceChildren(img);
      label.textContent=item.caption||'';
      label.hidden=!item.caption;
      count.textContent=(position+1)+' / '+items.length;
    }
    function move(delta){position=(position+delta+items.length)%items.length;refresh();}
    const frame=$('div','gallery-lightbox-frame');
    frame.append(stage,previous,next);
    dialog.append(close,frame,label,count);
    dialog.addEventListener('keydown',e=>{
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();move(e.key==='ArrowLeft'?-1:1);}
    });
    let x=null;
    stage.addEventListener('touchstart',e=>{x=e.touches[0]?.clientX??null;},{passive:true});
    stage.addEventListener('touchend',e=>{if(x!==null){const dx=(e.changedTouches[0]?.clientX??x)-x;if(Math.abs(dx)>50)move(dx<0?1:-1);}x=null;},{passive:true});
    dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    document.body.append(dialog);refresh();dialog.showModal();close.focus();
  }

  function showGallery(block,ctx) {
    const items = safeItems(block).filter(item => ctx.imageUrl(item.src));
    const mode=galleryMode(block);
    const root = $('div','narrative-gallery gallery-mode-'+mode);
    if(block.title)root.append($('h3','gallery-collection-title',block.title));
    if(block.description)root.append($('p','gallery-collection-description',block.description));
    if (!items.length) {root.append($('div','narrative-empty','Aggiungi fotografie per creare la galleria'));return root;}
    if(mode!=='carousel'){
      const collection=$('div','gallery-collection gallery-collection-'+mode);
      items.forEach((item,i)=>{
        const figure=$('figure','gallery-collection-item');
        const trigger=button('',()=>openGalleryLightbox(items,i,ctx),'gallery-collection-photo');
        trigger.setAttribute('aria-label','Ingrandisci fotografia '+(i+1)+(item.caption?' · '+item.caption:''));
        trigger.append(image(item.src,item.caption,ctx));figure.append(trigger);
        if(item.caption)figure.append($('figcaption','gallery-collection-caption',item.caption));
        collection.append(figure);
      });
      root.append(collection);return root;
    }
    const frame = $('div','narrative-gallery-frame');
    let position = 0;
    const photoButton = button('',()=>openGalleryLightbox(items,position,ctx),'narrative-gallery-photo');
    photoButton.setAttribute('aria-label','Apri la fotografia a schermo intero');
    const count = $('span','narrative-photo-counter');
    const caption = $('p','narrative-gallery-caption');
    const previous = button('‹',()=>move(-1),'narrative-gallery-nav narrative-prev');
    const next = button('›',()=>move(1),'narrative-gallery-nav narrative-next');
    previous.setAttribute('aria-label','Foto precedente'); next.setAttribute('aria-label','Foto successiva');
    const thumbs = $('div','narrative-gallery-thumbs');
    function move(delta) { position = (position + delta + items.length) % items.length; refresh(); }
    function refresh() {
      const img=image(items[position].src,items[position].caption,ctx);
      if(img.tagName==='IMG')img.loading='eager';
      photoButton.replaceChildren(img);
      caption.textContent = items[position].caption || '';
      caption.hidden = !items[position].caption;
      count.textContent = (position + 1) + ' / ' + items.length;
      for (const [i,child] of [...thumbs.children].entries()) {
        child.classList.toggle('is-active',i===position);
        child.setAttribute('aria-pressed',String(i===position));
      }
    }
    items.forEach((item,i) => {
      const thumb = button('',()=>{position=i;refresh();},'narrative-gallery-thumb');
      thumb.title = item.caption || 'Fotografia ' + (i+1);
      thumb.setAttribute('aria-label','Vai alla fotografia ' + (i+1));
      thumb.append(image(item.src,item.caption,ctx)); thumbs.append(thumb);
    });
    if (items.length < 2) { previous.hidden = true;next.hidden = true;thumbs.hidden = true; }
    frame.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();move(e.key==='ArrowLeft'?-1:1);}});
    let x=null;
    frame.addEventListener('touchstart',e=>{x=e.touches[0]?.clientX??null;},{passive:true});
    frame.addEventListener('touchend',e=>{if(x!==null){const dx=(e.changedTouches[0]?.clientX??x)-x;if(Math.abs(dx)>50)move(dx<0?1:-1);}x=null;},{passive:true});
    frame.append(photoButton,previous,next,count);
    root.append(frame,caption,thumbs);
    refresh();
    return root;
  }

  function showQuote(block,ctx) {
    const wrap = $('blockquote','narrative-quote');
    wrap.append($('span','narrative-quote-mark','“'));
    const main = $('div','narrative-quote-text');
    ctx.appendMarkdownInline(main,block.text || 'Una frase da ricordare, un momento da custodire.');
    wrap.append(main);
    if (block.credit) wrap.append($('cite','narrative-quote-credit','— '+block.credit));
    return wrap;
  }
  const themeNames = {geologia:'Geologia',storia:'Storia',natura:'Natura',curiosita:'Lo sapevi?',nota:'Una nota'};
  const themeGlyphs = {geologia:'◈',storia:'⌛',natura:'✳',curiosita:'✦',nota:'✎'};
  function showInsight(block,ctx) {
    const theme = Object.hasOwn(themeNames,block.theme) ? block.theme : 'curiosita';
    const wrap = $('aside','narrative-insight theme-'+theme);
    const tag = $('div','narrative-insight-tag',themeGlyphs[theme]+'  '+themeNames[theme]);
    const title = $('h3','',block.title || 'Un dettaglio da scoprire');
    wrap.append(tag,title,ctx.renderMarkdown(block.text || 'Aggiungi qui una curiosità o un approfondimento sul luogo.'));
    return wrap;
  }

  const validPoint = values => {
    if (!Array.isArray(values) || values.length < 2 || values[0] == null || values[1] == null || values[0] === '' || values[1] === '') return null;
    const lat=Number(values[0]),lon=Number(values[1]),elevation=values[2] == null ? null : Number(values[2]);
    if (!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180) return null;
    return Number.isFinite(elevation) ? [lat,lon,elevation] : [lat,lon];
  };
  function routeStats(segments) {
    let distance=0,ascent=0,points=0;
    for (const segment of segments) {
      for (let i=0;i<segment.length;i++) {
        points++;
        if (!i) continue;
        const a=segment[i-1],b=segment[i],rad=Math.PI/180;
        const deltaLat=(b[0]-a[0])*rad,deltaLon=(b[1]-a[1])*rad;
        const h=Math.sin(deltaLat/2)**2+Math.cos(a[0]*rad)*Math.cos(b[0]*rad)*Math.sin(deltaLon/2)**2;
        distance+=12742*Math.asin(Math.min(1,Math.sqrt(h)));
        if (Number.isFinite(a[2])&&Number.isFinite(b[2])) ascent+=Math.max(0,b[2]-a[2]);
      }
    }
    return {distance,ascent,points};
  }
  function showRoute(block) {
    const root=$('div','narrative-route');
    const segments=Array.isArray(block.segments) ? block.segments : [];
    if (!segments.some(s=>Array.isArray(s)&&s.length>1))
      return $('div','narrative-empty','⌖  Carica una traccia GPX o GeoJSON per visualizzare il percorso');
    const map=$('div','narrative-route-map');
    map.dataset.routeBlock=block.id;
    map.setAttribute('aria-label','Mappa del percorso '+(block.title || ''));
    root.append(map);
    const stats=routeStats(segments);
    const info=$('div','narrative-route-summary');
    if (block.title) info.append($('strong','',block.title));
    info.append($('span','',stats.distance.toFixed(1).replace('.',',')+' km'));
    info.append($('span','',stats.points+' punti'));
    if (stats.ascent>0) info.append($('span','',Math.round(stats.ascent)+' m D+'));
    root.append(info);
    if (block.caption) root.append($('p','narrative-route-caption',block.caption));
    return root;
  }

  function showCompare(block,ctx) {
    const before=ctx.imageUrl(block.before),after=ctx.imageUrl(block.after);
    if (!before || !after) return $('div','narrative-empty','▧  Scegli due immagini per il confronto');
    const root=$('figure','narrative-compare');
    const stage=$('div','narrative-compare-frame');
    const old=image(before,block.beforeLabel||'Prima',ctx);
    old.className='narrative-compare-before';
    old.alt=block.beforeLabel||'Prima';
    const newer=image(after,block.afterLabel||'Dopo',ctx);
    newer.className='narrative-compare-after';
    newer.alt=block.afterLabel||'Dopo';
    const divider=$('div','narrative-compare-divider');
    const knob=$('span','', '↔');divider.append(knob);
    const labelBefore=$('span','narrative-compare-label label-before',block.beforeLabel || 'Prima');
    const labelAfter=$('span','narrative-compare-label label-after',block.afterLabel || 'Dopo');
    stage.append(newer,old,divider,labelBefore,labelAfter);
    const range=$('input','narrative-compare-slider');
    range.type='range';range.min='0';range.max='100';range.value='50';
    range.setAttribute('aria-label','Scorri per confrontare le due fotografie');
    const setPosition=()=>stage.style.setProperty('--compare-position',range.value+'%');
    range.addEventListener('input',setPosition);
    stage.append(range);
    root.append(stage);
    if (block.caption) root.append($('figcaption','narrative-route-caption',block.caption));
    setPosition();
    return root;
  }

  // A narrative timeline can optionally sit alongside a live Leaflet map.
  // Coordinates and the optional GPX geometry stay inside the same JSONB block.
  function eventLocation(event) {
    if (!event || event.lat == null || event.lon == null || event.lat === '' || event.lon === '') return null;
    const lat = Number(event.lat), lon = Number(event.lon);
    return Number.isFinite(lat) && Number.isFinite(lon) &&
      Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lat, lon] : null;
  }

  function timelineTrack(block, blocks) {
    const source = block.routeSource === 'linked'
      ? blocks.find(item => item.id === block.routeBlockId && item.type === 'route')
      : block.routeSource === 'inline' ? block : null;
    return (Array.isArray(source?.segments) ? source.segments : [])
      .filter(segment => Array.isArray(segment))
      .map(segment => segment.map(validPoint).filter(Boolean).map(p => [p[0],p[1]]))
      .filter(segment => segment.length > 1);
  }

  function showTimeline(block,ctx) {
    const root = $('div', 'narrative-timeline-layout' + (block.showMap ? ' has-map' : ''));
    const list = $('div','narrative-timeline');
    const events = Array.isArray(block.events) ? block.events.slice(0,20) : [];
    if (!events.length) list.append($('div','narrative-empty','⌛  Aggiungi tappe alla tua linea del tempo'));
    events.forEach((event,i) => {
      const row = $('div','narrative-timeline-event');
      row.dataset.timelineStep = String(i);
      const head = $('div','narrative-timeline-head');
      if (event.date) head.append($('time','narrative-timeline-date',event.date));
      head.append($('h3','',event.title || 'Una tappa'));
      row.append(head);
      if (event.text) {
        const detail = $('div','narrative-timeline-detail');
        ctx.appendMarkdownInline(detail,event.text);
        row.append(detail);
      }
      if (block.showMap && eventLocation(event)) row.append($('span','narrative-timeline-has-point','⌖ Punto sulla mappa'));
      list.append(row);
    });
    root.append(list);
    if (block.showMap) {
      const pane = $('aside','narrative-timeline-map-pane');
      const header = $('div','narrative-timeline-map-header');
      const label = $('span','', '⌖  IL PERCORSO SULLA MAPPA');
      const current = $('strong','narrative-timeline-current','Le tappe della storia');
      current.dataset.timelineCurrent = block.id;
      header.append(label,current);
      const map = $('div','narrative-timeline-map');
      map.dataset.timelineMap = block.id;
      map.setAttribute('role','application');
      map.setAttribute('aria-label','Mappa delle tappe e del percorso della linea del tempo');
      const hint = $('small','narrative-timeline-map-hint',
        ctx.isPreview ? 'Scorri le tappe per seguire il percorso.'
        : 'Seleziona una tappa e fai clic sulla mappa per assegnarle un punto. Se c’è una traccia, il punto viene agganciato al percorso.');
      pane.append(header,map,hint);
      root.append(pane);
    }
    return root;
  }
    function showChapter(block,ctx) {
    const root=$('section','narrative-chapter');
    const url=ctx.imageUrl(block.src);
    if(url) {
      root.classList.add('has-image');
      root.append(image(url,block.title||'Apertura capitolo',ctx));
    }
    const overlay=$('div','narrative-chapter-overlay');
    if(block.kicker)overlay.append($('small','',block.kicker));
    overlay.append($('h2','',block.title||'Un nuovo capitolo'));
    if(block.subtitle)overlay.append($('p','',block.subtitle));
    root.append(overlay);
    return root;
  }
  const factPresets = {
    comune:[['Popolazione','abitanti'],['Superficie comunale','km²'],['Densità abitativa','ab./km²'],['Altitudine sede comunale','m s.l.m.']],
    grotta:[['Sviluppo','m'],['Dislivello','m'],['Litologia','']],
    montagna:[['Altitudine','m s.l.m.'],['Prominenza','m'],['Geologia','']],
    museo:[['Inaugurazione',''],['Tipologia',''],['Collezioni','']],
    lago:[['Superficie','km²'],['Profondità massima','m'],['Volume','m³']],
    archeologia:[['Periodo',''],['Cultura',''],['Datazione','']]
  };
  function factText(value){return String(value??'').trim();}
  function factSourceUrl(value){
    try{const u=new URL(factText(value));return ['https:','http:'].includes(u.protocol)?u.href:'';}catch{return '';}
  }
  function showGeoFacts(block,ctx) {
    const root=$('section','geo-facts-card');
    const title=factText(block.title),subtitle=factText(block.subtitle);
    const rows=(Array.isArray(block.facts)?block.facts:[]).filter(f=>f&&factText(f.label)&&factText(f.value));
    const head=$('header','geo-facts-header');
    head.append($('span','geo-facts-kicker','SCHEDA GEOGRAFICA'));
    if(title)head.append($('h3','geo-facts-title',title));
    if(subtitle)head.append($('p','geo-facts-subtitle',subtitle));
    root.append(head);
    if(rows.length){
      const data=$('dl','geo-facts-data'+(block.factLayout==='table'?' geo-facts-table':' geo-facts-grid'));
      rows.forEach(row=>{
        const item=$('div','geo-facts-item');
        const label=$('dt','geo-facts-label',factText(row.label));
        const value=$('dd','geo-facts-value');
        value.append($('span','geo-facts-number',factText(row.value)));
        if(factText(row.unit))value.append($('span','geo-facts-unit',factText(row.unit)));
        item.append(label,value);data.append(item);
      });
      root.append(data);
    }else if(!ctx.isPreview)root.append($('div','narrative-empty','Inserisci almeno un indicatore con etichetta e valore.'));
    const source=factText(block.source),url=factSourceUrl(block.sourceUrl),date=factText(block.referenceDate),notes=factText(block.notes);
    if(source||url||date||notes){
      const foot=$('footer','geo-facts-footer');
      if(source||url){
        const line=$('p','geo-facts-source');line.append($('strong','','Fonte: '));
        if(url){const a=$('a','',source||url);a.href=url;a.target='_blank';a.rel='noopener noreferrer';line.append(a);}
        else line.append(document.createTextNode(source));
        foot.append(line);
      }
      if(date){const line=$('p','');line.append($('strong','','Dati riferiti a: '),document.createTextNode(date));foot.append(line);}
      if(notes)foot.append($('p','geo-facts-notes',notes));
      root.append(foot);
    }
    return root;
  }
  const previews={geoFacts:showGeoFacts,gallery:showGallery,quote:showQuote,insight:showInsight,route:showRoute,compare:showCompare,timeline:showTimeline,chapter:showChapter};

  function render(block,preview,ctx) {
    const root=$('div','narrative-root narrative-'+block.type);
    const stage=$('div','narrative-stage');
    const refresh=()=>stage.replaceChildren(previews[block.type](block,ctx));
    const edit=$('div','narrative-edit');
    const field=(label,key,option={})=>edit.append(textField(label,block[key],value=>{
      block[key]=value;ctx.save();if(block.type!=='route')refresh();
    },option));
    const refreshAll=()=>ctx.renderAll();
    if(!preview) {
      switch(block.type) {
        case 'gallery': {
          block.photos=safeItems(block);
          field('TITOLO DELLA RACCOLTA','title',{placeholder:'Es. Le opere del museo'});
          field('DESCRIZIONE FACOLTATIVA','description',{multiline:true,rows:2,placeholder:'Una breve introduzione alla raccolta…'});
          edit.append(textField('VISUALIZZAZIONE',galleryMode(block),value=>{block.galleryMode=value;ctx.save();refresh();},{select:galleryModes,commit:true}));
          edit.append(imageUpload(block,'gallery',ctx,true));
          const urlRow=$('div','narrative-url-row');
          const input=$('input');input.type='url';input.placeholder='Oppure incolla un URL immagine…';
          urlRow.append(input,button('Aggiungi URL',()=>{
            const valid=ctx.imageUrl(input.value);
            if(!valid)return ctx.notice('Inserisci un URL immagine valido.');
            block.photos.push({src:valid,caption:''});ctx.save();refreshAll();
          }));
          edit.append(urlRow);
          const list=$('div','gallery-edit-list');
          edit.append($('p','gallery-edit-hint',block.photos.length+' fotografie · trascina per riordinare o usa le frecce.'),list);
          let dragged=null;
          function reorder(from,to){
            if(from===to||from<0||to<0||from>=block.photos.length||to>=block.photos.length)return;
            const [item]=block.photos.splice(from,1);block.photos.splice(to,0,item);ctx.save();refreshAll();
          }
          block.photos.forEach((item,i)=>{
            const card=$('div','narrative-photo-edit-row');
            const handle=$('span','gallery-drag-handle','⠿');handle.draggable=true;handle.title='Trascina per riordinare';
            handle.addEventListener('dragstart',e=>{dragged=i;e.dataTransfer.setData('text/plain',String(i));e.dataTransfer.effectAllowed='move';});
            handle.addEventListener('dragend',()=>{dragged=null;list.querySelectorAll('.is-drop-target').forEach(el=>el.classList.remove('is-drop-target'));});
            card.addEventListener('dragover',e=>{if(dragged!==null){e.preventDefault();e.dataTransfer.dropEffect='move';card.classList.add('is-drop-target');}});
            card.addEventListener('dragleave',e=>{if(!card.contains(e.relatedTarget))card.classList.remove('is-drop-target');});
            card.addEventListener('drop',e=>{if(dragged!==null){e.preventDefault();const from=dragged;dragged=null;reorder(from,i);}});
            const thumb=$('div','gallery-edit-thumb');thumb.append(image(item.src,item.caption,ctx));
            card.append(handle,$('span','',String(i+1).padStart(2,'0')),thumb);
            const caption=textField('DIDASCALIA',item.caption||'',value=>{item.caption=value;ctx.save();refresh();},{placeholder:'Descrizione della foto…'});
            const controls=$('div','narrative-photo-edit-controls');
            const up=button('↑',()=>reorder(i,i-1),'narrative-mini-button');
            const down=button('↓',()=>reorder(i,i+1),'narrative-mini-button');
            const remove=button('×',()=>{block.photos.splice(i,1);ctx.save();refreshAll();},'narrative-mini-button');
            up.disabled=i===0;down.disabled=i===block.photos.length-1;
            up.setAttribute('aria-label','Sposta foto '+(i+1)+' prima');
            down.setAttribute('aria-label','Sposta foto '+(i+1)+' dopo');
            remove.setAttribute('aria-label','Rimuovi foto '+(i+1)+' dalla raccolta');
            controls.append(up,down,remove);
            card.append(caption,controls);list.append(card);
          });
          break;
        }
        case 'geoFacts': {
          block.facts=Array.isArray(block.facts)?block.facts.filter(f=>f&&typeof f==='object'):[];
          field('NOME DEL LUOGO / TITOLO','title',{placeholder:'Es. Ulassai'});
          field('SOTTOTITOLO / CONTESTO','subtitle',{placeholder:'Es. Sardegna · Ogliastra'});
          edit.append(textField('VISUALIZZAZIONE',block.factLayout==='table'?'table':'cards',value=>{block.factLayout=value;ctx.save();refresh();},{select:[['cards','Scheda a riquadri'],['table','Tabella compatta']],commit:true}));
          const tools=$('div','geo-facts-editor-tools');
          let preset='comune';
          tools.append(textField('MODELLO FACOLTATIVO',preset,value=>{preset=value;},{select:[['comune','Comune'],['grotta','Grotta'],['montagna','Montagna'],['museo','Museo'],['lago','Lago'],['archeologia','Sito archeologico']],commit:true}));
          tools.append(button('＋ Aggiungi campi del modello',()=>{
            const existing=new Set(block.facts.map(f=>factText(f.label).toLocaleLowerCase('it')));
            const newRows=factPresets[preset].filter(([label])=>!existing.has(label.toLocaleLowerCase('it'))).map(([label,unit])=>({label,value:'',unit}));
            if(!newRows.length){ctx.notice('I campi del modello sono già presenti.');return;}
            block.facts=block.facts.filter(f=>factText(f.label)||factText(f.value)||factText(f.unit)).concat(newRows);
            ctx.save();refreshAll();
          }));
          edit.append(tools);
          const list=$('div','geo-facts-editor-list');
          block.facts.forEach((fact,i)=>{
            const row=$('div','geo-facts-editor-row');
            const fields=$('div','geo-facts-editor-fields');
            [['INDICATORE','label','Es. Superficie'],['VALORE','value','Es. 122,42'],['UNITÀ','unit','Es. km²']].forEach(([label,key,placeholder])=>{
              fields.append(textField(label,fact[key],value=>{fact[key]=value;ctx.save();refresh();},{placeholder}));
            });
            const controls=$('div','geo-facts-row-controls');
            const move=delta=>{
              const j=i+delta;if(j<0||j>=block.facts.length)return;
              [block.facts[i],block.facts[j]]=[block.facts[j],block.facts[i]];
              ctx.save();refreshAll();
            };
            const up=button('↑',()=>move(-1),'narrative-mini-button'),down=button('↓',()=>move(1),'narrative-mini-button');
            up.disabled=i===0;down.disabled=i===block.facts.length-1;
            const remove=button('×',()=>{block.facts.splice(i,1);ctx.save();refreshAll();},'narrative-mini-button');
            up.setAttribute('aria-label','Sposta indicatore '+(i+1)+' su');
            down.setAttribute('aria-label','Sposta indicatore '+(i+1)+' giù');
            remove.setAttribute('aria-label','Elimina indicatore '+(i+1));
            controls.append(up,down,remove);row.append(fields,controls);list.append(row);
          });
          edit.append(list,button('＋ Aggiungi indicatore',()=>{block.facts.push({label:'',value:'',unit:''});ctx.save();refreshAll();}));
          field('FONTE DEI DATI','source',{placeholder:'Es. ISTAT – Popolazione residente'});
          field('LINK ALLA FONTE (FACOLTATIVO)','sourceUrl',{type:'url',placeholder:'https://…'});
          field('DATA O ANNO DI RIFERIMENTO','referenceDate',{placeholder:'Es. 1 gennaio 2026'});
          field('NOTE / METODOLOGIA','notes',{multiline:true,rows:2,placeholder:'Es. Densità calcolata come popolazione/superficie.'});
          break;
        }
        case 'quote': field('CITAZIONE','text',{multiline:true,rows:3,placeholder:'Una frase che resta…'});field('FONTE O FIRMA','credit',{placeholder:'Autore, luogo o data'});break;
        case 'insight':
          field('TIPO DI APPROFONDIMENTO','theme',{select:Object.entries(themeNames)});
          field('TITOLO','title',{placeholder:'Un dettaglio da scoprire'});
          const rich=ctx.makeRichText(block);
          rich.addEventListener('input',refresh);
          edit.append(rich);
          break;
        case 'route': {
          field('TITOLO DEL PERCORSO','title',{placeholder:'Il sentiero verso…'});
          const row=$('div','narrative-upload');
          const input=$('input');input.type='file';input.accept='.gpx,.geojson,.json,application/geo+json,application/gpx+xml';input.hidden=true;
          input.addEventListener('change',async()=>{
            if(!input.files?.[0])return;
            try{
              const segments=await parseRouteFile(input.files[0]);
              if(!ctx.isActive(block.id))return;
              block.segments=segments;ctx.save();refreshAll();
              ctx.notice('Percorso importato: '+routeStats(segments).distance.toFixed(1)+' km.');
            }catch(err){ctx.notice('Traccia non valida: '+err.message);}
            input.value='';
          });
          row.append(button('⌖ Importa GPX / GeoJSON',()=>input.click()),input);
          edit.append(row);
          field('DIDASCALIA','caption',{multiline:true,rows:2});
          if(block.segments?.length)edit.append(button('Rimuovi tracciato',()=>{block.segments=[];ctx.save();refreshAll();},'narrative-danger'));
          break;
        }
        case 'compare':
          field('URL PRIMA','before',{type:'url',commit:true});
          edit.append(imageUpload(block,'before',ctx));
          field('URL DOPO','after',{type:'url',commit:true});
          edit.append(imageUpload(block,'after',ctx));
          field('ETICHETTA PRIMA','beforeLabel');
          field('ETICHETTA DOPO','afterLabel');
          field('DIDASCALIA','caption',{multiline:true,rows:2});
          break;
        case 'timeline': {
          const panel = $('div','narrative-timeline-settings');
          const showLabel = $('label','narrative-timeline-map-toggle');
          const showInput = $('input');
          showInput.type = 'checkbox';
          showInput.checked = Boolean(block.showMap);
          const title = $('span','', '⌖  Affianca la mini-mappa alla linea del tempo');
          showLabel.append(showInput,title);
          showInput.addEventListener('change',() => {
            block.showMap = showInput.checked;
            ctx.save();refreshAll();
          });
          panel.append(showLabel);
          if(block.showMap) {
            const routes = ctx.listRoutes().filter(route => route.id !== block.id);
            const options = [['none','Solo tappe sulla mappa (senza traccia)']];
            if(Array.isArray(block.segments) && block.segments.length)
              options.push(['inline','Traccia GPX / GeoJSON caricata nella timeline']);
            routes.forEach(route => options.push(['linked:'+route.id,'Collega percorso: '+route.title]));
            const current = block.routeSource==='linked' && routes.some(r=>r.id===block.routeBlockId)
              ? 'linked:'+block.routeBlockId
              : block.routeSource==='inline' && (block.segments||[]).length ? 'inline' : 'none';
            const routeControl = textField('TRACCIA DA VISUALIZZARE',current,value=>{
              if(value.startsWith('linked:')) {
                block.routeSource='linked';block.routeBlockId=value.slice(7);
              }else if(value==='inline'){block.routeSource='inline';block.routeBlockId='';}
              else {block.routeSource='none';block.routeBlockId='';}
              ctx.save();refreshAll();
            },{select:options});
            panel.append(routeControl);
            const upload = $('div','narrative-upload');
            const fileInput = $('input');
            fileInput.type='file';
            fileInput.accept='.gpx,.geojson,.json,application/geo+json,application/gpx+xml';
            fileInput.hidden=true;
            fileInput.addEventListener('change',async()=>{
              const file=fileInput.files?.[0];
              if(!file)return;
              try {
                const segments=await parseRouteFile(file);
                if(!ctx.isActive(block.id))return;
                block.segments=segments;
                block.routeSource='inline';
                block.routeBlockId='';
                ctx.save();refreshAll();
                ctx.notice('Traccia caricata: '+routeStats(segments).distance.toFixed(1).replace('.',',')+' km. Ora assegna le tappe con un clic sulla mappa.');
              }catch(error) {ctx.notice('Impossibile caricare la traccia: '+error.message);}
              finally {fileInput.value='';}
            });
            upload.append(button('⌁ Importa GPX / GeoJSON',()=>fileInput.click()),fileInput);
            if(Array.isArray(block.segments) && block.segments.length) {
              upload.append(button('Rimuovi traccia caricata',()=>{
                block.segments=[];if(block.routeSource==='inline')block.routeSource='none';
                ctx.save();refreshAll();
              },'narrative-danger'));
            }
            panel.append(upload);
            panel.append(textField('SFONDO CARTOGRAFICO',block.basemap||'osm',value=>{
              block.basemap=value==='satellite'?'satellite':'osm';ctx.save();refreshAll();
            },{select:[['osm','OpenStreetMap'],['satellite','Satellite']]}));
            panel.append($('p','narrative-timeline-setting-hint',
              'Seleziona una tappa con “Posiziona sulla mappa”, poi clicca sul punto. Quando una traccia è presente, la posizione viene agganciata alla linea.'));
          }
          edit.append(panel);
          edit.append(button('＋ Aggiungi una tappa',()=>{
            block.events=Array.isArray(block.events)?block.events:[];
            if(block.events.length>=20)return ctx.notice('Massimo 20 tappe per linea del tempo.');
            block.events.push({date:'',title:'',text:'',lat:null,lon:null});
            ctx.save();refreshAll();
          }));
          (block.events||[]).forEach((event,i)=>{
            const card=$('div','narrative-event-edit');
            const top=$('div','narrative-event-controls');
            top.append($('strong','', 'Tappa '+(i+1)));
            top.append(button('↑',()=>{
              if(i){[block.events[i],block.events[i-1]]=[block.events[i-1],block.events[i]];
                ctx.save();refreshAll();}
            },'narrative-mini-button'));
            top.append(button('↓',()=>{
              if(i<block.events.length-1){[block.events[i],block.events[i+1]]=[block.events[i+1],block.events[i]];
                ctx.save();refreshAll();}
            },'narrative-mini-button'));
            top.append(button('×',()=>{block.events.splice(i,1);ctx.save();refreshAll();},'narrative-mini-button'));
            card.append(top);
            for(const [label,key,opts] of [
              ['DATA / EPOCA','date',{}],['TITOLO','title',{}],['BREVE RACCONTO','text',{multiline:true,rows:2}]
            ]) {
              card.append(textField(label,event[key],v=>{
                event[key]=v;ctx.save();
                if(!block.showMap)refresh();
                else {
                  const row=stage.querySelector('[data-timeline-step="'+i+'"]');
                  if(!row)return;
                  if(key==='title'){
                    const heading=row.querySelector('h3');if(heading)heading.textContent=v||'Una tappa';
                  }else if(key==='date'){
                    let time=row.querySelector('time');
                    if(!time && v) {
                      time=$('time','narrative-timeline-date');
                      row.querySelector('.narrative-timeline-head')?.prepend(time);
                    }
                    if(time) {time.textContent=v;time.hidden=!v;}
                  }else {
                    let detail=row.querySelector('.narrative-timeline-detail');
                    if(!detail && v) {detail=$('div','narrative-timeline-detail');row.append(detail);}
                    if(detail){detail.replaceChildren();ctx.appendMarkdownInline(detail,v);detail.hidden=!v;}
                  }
                }
              },opts));
            }
            if(block.showMap) {
              const coords=$('div','narrative-timeline-pin-editor');
              const where=eventLocation(event);
              const status=$('span','narrative-timeline-coords',
                where ? '⌖ '+where[0].toFixed(6)+', '+where[1].toFixed(6) : 'Nessun punto assegnato');
              const place = button('⌖ Posiziona sulla mappa',()=>{
                const el = stage.querySelector('[data-timeline-map]');
                if(!el)return ctx.notice('Mini-mappa non disponibile.');
                el.dataset.assignStep=String(i);
                edit.querySelectorAll('[data-position-step]').forEach(b=>{
                  b.setAttribute('aria-pressed',String(b.dataset.positionStep===String(i)));
                });
                ctx.notice('Tappa '+(i+1)+' selezionata: fai clic sulla mini-mappa.');
                el.scrollIntoView({behavior:'smooth',block:'center'});
              },'narrative-timeline-assign');
              place.dataset.positionStep=String(i);
              place.setAttribute('aria-pressed','false');
              coords.append(status,place);
              if(where)coords.append(button('× Rimuovi punto',()=>{
                event.lat=null;event.lon=null;ctx.save();refreshAll();
              },'narrative-mini-button'));
              card.append(coords);
            }
            edit.append(card);
          });
          break;
        }
        case 'chapter':
          field('SOPRATITOLO','kicker',{placeholder:'CAPITOLO 01'});
          field('TITOLO','title',{placeholder:'Dentro la valle'});
          field('SOTTOTITOLO','subtitle',{multiline:true,rows:2});
          field('URL FOTO PANORAMICA','src',{type:'url',commit:true});
          edit.append(imageUpload(block,'chapter',ctx));
          break;
      }
      root.append(edit);
    }
    root.append(stage);
    refresh();
    return root;
  }

  function parseRouteFile(file) {
    if(file.size>3*1024*1024)throw Error('file troppo grande (massimo 3 MB)');
    return file.text().then(text=>{
      let segments=[];
      if(/\.gpx$/i.test(file.name)){
        const xml=new DOMParser().parseFromString(text,'application/xml');
        if(xml.querySelector('parsererror'))throw Error('GPX malformato');
        const tracks=[...xml.getElementsByTagNameNS('*','trkseg')];
        const collections=tracks.length?tracks:[...xml.getElementsByTagNameNS('*','rte')];
        for(const item of collections){
          const points=[...item.getElementsByTagNameNS('*',tracks.length?'trkpt':'rtept')].map(node=>{
            const ele=node.getElementsByTagNameNS('*','ele')[0]?.textContent;
            return validPoint([node.getAttribute('lat'),node.getAttribute('lon'),ele||null]);
          }).filter(Boolean);
          if(points.length>1)segments.push(points);
        }
      }else{
        let data;try{data=JSON.parse(text)}catch{throw Error('JSON non valido')}
        const scan=(geo,depth=0)=>{
          if(!geo||depth>6)return;
          if(geo.type==='FeatureCollection'){(geo.features||[]).slice(0,60).forEach(g=>scan(g,depth+1));return}
          if(geo.type==='Feature'){scan(geo.geometry,depth+1);return}
          if(geo.type==='GeometryCollection'){(geo.geometries||[]).slice(0,60).forEach(g=>scan(g,depth+1));return}
          const add=line=>{
            if(!Array.isArray(line))return;
            const coordinates=line.map(p=>validPoint([p?.[1],p?.[0],p?.[2]])).filter(Boolean);
            if(coordinates.length>1)segments.push(coordinates);
          };
          if(geo.type==='LineString')add(geo.coordinates);
          if(geo.type==='MultiLineString')for(const line of (geo.coordinates||[]))add(line);
        };
        scan(data);
      }
      if(!segments.length)throw Error('nessuna traccia lineare trovata');
      // Bound JSONB size and map performance; maintain both endpoints.
      let count=segments.reduce((sum,line)=>sum+line.length,0);
      if(count>4500){
        const stride=Math.ceil(count/4500);
        segments=segments.map(line=>line.filter((_,i)=>i%stride===0||i===line.length-1)).filter(line=>line.length>1);
      }
      return segments;
    });
  }

  function initializeRoutes(container,blocks,maps,config) {
    if(!window.L)return;
    const lookup=new Map(blocks.filter(b=>b.type==='route').map(b=>[String(b.id),b]));
    container.querySelectorAll('[data-route-block]').forEach(el=>{
      const block=lookup.get(el.dataset.routeBlock);
      if(!block)return;
      const segments=(block.segments||[]).filter(s=>Array.isArray(s)&&s.length>1);
      if(!segments.length)return;
      const map=L.map(el,{zoomControl:true,scrollWheelZoom:false,attributionControl:true});
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
        attribution:'&copy; OpenStreetMap contributors',maxZoom:19
      }).addTo(map);
      const valid=segments.map(line=>line.map(validPoint).filter(Boolean).map(p=>[p[0],p[1]])).filter(line=>line.length>1);
      if(!valid.length){map.remove();return}
      L.polyline(valid,{color:'#fffef6',weight:8,opacity:.93}).addTo(map);
      const route=L.polyline(valid,{color:'#c67855',weight:4,opacity:1}).addTo(map);
      const first=valid[0][0],last=valid[valid.length-1].at(-1);
      L.circleMarker(first,{radius:7,color:'#fff',weight:2,fillColor:'#43765c',fillOpacity:1}).bindTooltip('Partenza').addTo(map);
      L.circleMarker(last,{radius:7,color:'#fff',weight:2,fillColor:'#b76e52',fillOpacity:1}).bindTooltip('Arrivo').addTo(map);
      map.fitBounds(route.getBounds(),{padding:[27,27],maxZoom:15});
      maps.push(map);
      requestAnimationFrame(()=>map.invalidateSize());
    });
  }


  function initializeTimelineMaps(container,blocks,maps,config,opts={}) {
    if(!window.L)return;
    const timelines = new Map(blocks.filter(b=>b.type==='timeline').map(b=>[String(b.id),b]));
    container.querySelectorAll('[data-timeline-map]').forEach(element=>{
      const block=timelines.get(element.dataset.timelineMap);
      if(!block?.showMap)return;
      let map;
      try {
        const mapSegments=timelineTrack(block,blocks);
        const events=Array.isArray(block.events)?block.events.slice(0,20):[];
        const rows=[...element.closest('.narrative-timeline-layout').querySelectorAll('[data-timeline-step]')];
        const root=element.closest('.narrative-timeline-layout');
        const label=root.querySelector('[data-timeline-current]');
        map=L.map(element,{zoomControl:true,scrollWheelZoom:false,attributionControl:true,minZoom:3,maxZoom:19});
        const satellite=block.basemap==='satellite'&&Boolean(config?.satellite?.url);
        L.tileLayer(satellite?config.satellite.url:'https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
          attribution:satellite?(config.satellite.attribution||'&copy; Google'):'&copy; OpenStreetMap contributors',
          maxZoom:19
        }).addTo(map);
        if(mapSegments.length) {
          L.polyline(mapSegments,{color:'#fffdf6',weight:8,opacity:.96,interactive:false}).addTo(map);
          L.polyline(mapSegments,{color:'#b97957',weight:4,opacity:1,interactive:false}).addTo(map);
        }
        const markers=new Map();
        const positions=[];
        events.forEach((event,i)=>{
          const latlng=eventLocation(event);
          if(!latlng)return;
          positions.push(latlng);
          const marker=L.circleMarker(latlng,{
            radius:6,weight:2,color:'#fffefa',fillColor:'#537660',fillOpacity:1
          }).addTo(map);
          marker.bindTooltip('Tappa '+(i+1),{direction:'top'});
          marker.on('click',()=>{
            if(opts.preview)rows[i]?.scrollIntoView({behavior:'smooth',block:'center'});
          });
          markers.set(i,marker);
        });
        const fitPoints=mapSegments.flat();
        const allPoints=fitPoints.length?fitPoints:positions;
        if(allPoints.length>1) {
          map.fitBounds(L.latLngBounds(allPoints),{padding:[26,26],maxZoom:15});
        }else if(allPoints.length===1) {
          map.setView(allPoints[0],13);
        }else map.setView(opts.fallbackCenter||[40.08,9.04],11);

        let active=-1;
        function activate(index) {
          if(index===active||index<0||index>=events.length)return;
          active=index;
          rows.forEach((row,i)=>row.classList.toggle('is-active',i===index));
          markers.forEach((marker,i)=>marker.setStyle({
            radius:i===index?11:6,
            weight:i===index?3:2,
            color:i===index?'#fff': '#fffefa',
            fillColor:i===index?'#d4824f':'#537660',
            fillOpacity:1
          }));
          if(label)label.textContent='Tappa '+String(index+1).padStart(2,'0')+' · '+(events[index].title||'Una tappa');
          const point=eventLocation(events[index]);
          if(point && !map.getBounds().pad(-.14).contains(point)){
            map.panTo(point,{animate:true,duration:.4});
          }
        }
        const snapToRoute=latlng=>{
          if(!mapSegments.length)return latlng;
          const zoom=map.getZoom(),target=map.project(latlng,zoom);
          let nearest=null,best=Infinity;
          for(const line of mapSegments) {
            for(let j=1;j<line.length;j++) {
              const a=map.project(line[j-1],zoom),b=map.project(line[j],zoom);
              const dx=b.x-a.x,dy=b.y-a.y;
              const t=dx*dx+dy*dy>0
                ?Math.max(0,Math.min(1,((target.x-a.x)*dx+(target.y-a.y)*dy)/(dx*dx+dy*dy))) : 0;
              const x=a.x+t*dx,y=a.y+t*dy;
              const distance=(x-target.x)**2+(y-target.y)**2;
              if(distance<best){best=distance;nearest=map.unproject(L.point(x,y),zoom);}
            }
          }
          return nearest||latlng;
        };

        if(!opts.preview){
          map.on('click',event=>{
            const index=Number(element.dataset.assignStep);
            if(!Number.isInteger(index)||index<0||index>=events.length){
              opts.notice?.('Seleziona prima “Posiziona sulla mappa” nella tappa desiderata.');
              return;
            }
            if(!opts.isActive?.(block.id))return;
            const p=snapToRoute(event.latlng);
            const lat=Number(p.lat.toFixed(6)),lon=Number(p.lng.toFixed(6));
            events[index].lat=lat;
            events[index].lon=lon;
            opts.save?.();
            opts.renderAll?.();
            opts.notice?.('Posizione salvata per la tappa '+(index+1)+(mapSegments.length?' (agganciata alla traccia).':'.'));
          });
          const assigned=Number(element.dataset.assignStep);
          if(Number.isInteger(assigned)&&assigned>=0&&assigned<events.length)activate(assigned);
        }else{
          const stage=opts.scrollStage||document.getElementById('storyStage');
          const desktop=stage&&getComputedStyle(stage).overflowY!=='visible';
          const pane=root.querySelector('.narrative-timeline-map-pane');

          // Center the pinned map in the VISIBLE reading area, not at the top
          // of the entire story document. Recompute after resizing or if the
          // caption wraps onto another line.
          let stickyResizeFrame=0;
          const centerStickyMap=()=>{
            stickyResizeFrame=0;
            if(!root.isConnected || !pane)return;
            const viewportHeight=desktop?stage.clientHeight:window.innerHeight;
            if(!Number.isFinite(viewportHeight)||viewportHeight<220)return;
            const desiredMapHeight=Math.max(185,Math.min(320,viewportHeight-145));
            const mapHeight=desiredMapHeight+'px';
            if(element.style.height!==mapHeight){
              element.style.height=mapHeight;
              map.invalidateSize();
            }
            const paneHeight=pane.getBoundingClientRect().height;
            const top=Math.max(12,Math.round((viewportHeight-paneHeight)/2));
            pane.style.setProperty('--timeline-sticky-top',top+'px');
          };
          const scheduleStickyCenter=()=>{
            if(!stickyResizeFrame)stickyResizeFrame=requestAnimationFrame(centerStickyMap);
          };
          let resizeObserver=null;
          if(typeof window.ResizeObserver==='function'){
            resizeObserver=new window.ResizeObserver(scheduleStickyCenter);
            if(stage&&desktop)resizeObserver.observe(stage);
            resizeObserver.observe(pane);
          }
          window.addEventListener('resize',scheduleStickyCenter,{passive:true});
          scheduleStickyCenter();
          let frame=0;
          const refresh=()=>{
            frame=0;
            if(!root.isConnected||!rows.length)return;
            const bounds=desktop?stage.getBoundingClientRect():{top:0,bottom:window.innerHeight,height:window.innerHeight};
            const timeline=root.getBoundingClientRect();
            if(timeline.bottom<bounds.top||timeline.top>bounds.bottom)return;
            const cursor=bounds.top+(bounds.height||bounds.bottom-bounds.top)*.42;
            let nearest=0,best=Infinity;
            rows.forEach((row,i)=>{
              const rect=row.getBoundingClientRect();
              const center=rect.top+Math.min(rect.height*.28,85);
              const delta=Math.abs(center-cursor);
              if(delta<best){best=delta;nearest=i;}
            });
            activate(nearest);
          };
          const schedule=()=>{
            if(!frame)frame=requestAnimationFrame(refresh);
          };
          stage?.addEventListener('scroll',schedule,{passive:true});
          window.addEventListener('scroll',schedule,{passive:true});
          window.addEventListener('resize',schedule,{passive:true});
          opts.registerCleanup?.(()=>{
            if(frame)cancelAnimationFrame(frame);
            if(stickyResizeFrame)cancelAnimationFrame(stickyResizeFrame);
            resizeObserver?.disconnect();
            stage?.removeEventListener('scroll',schedule);
            window.removeEventListener('scroll',schedule);
            window.removeEventListener('resize',schedule);
            window.removeEventListener('resize',scheduleStickyCenter);
          });
          if(events.length)activate(0);
          requestAnimationFrame(refresh);
        }
        maps.push(map);
        requestAnimationFrame(()=>map.invalidateSize());
      }catch(error){
        console.error('Mini-mappa linea del tempo:',error);
        if(map)try{map.remove();}catch{/* removed */}
        element.replaceWith($('div','narrative-empty','La mini-mappa non è disponibile su questo dispositivo.'));
      }
    });
  }

  window.AtlasNarrative={render,initializeRoutes,initializeTimelineMaps,parseRouteFile};
})();
