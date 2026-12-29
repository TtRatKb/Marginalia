import {showBridge} from './bridge-workspace.js';
import {expandBookFile} from './book-import.js';
import {showRecall} from './recall-workspace.js';
import {showGarden} from './garden-workspace.js';
import {showAttachments} from './attachment-workspace.js';
import {attachmentKey} from './attachments.js';
import {showSearch} from './search-workspace.js';
import {showRules} from './rules-workspace.js';
import {runAutomaticRules} from './organization-rules.js';
import {showOrganization,groupOptions} from './organization-workspace.js';
import {matchesGroup,setEntityGroups} from './organization.js';
import {showConnections} from './connection-workspace.js';
import {showThoughts} from './thought-workspace.js';
import {mountDocuments} from './document-workspace.js';
import {theoryStatuses,evidenceStances,theoryStatusLabel,evidenceStanceLabel,theoriesFor,evidenceFor,saveTheory,removeTheory,removeAnnotation} from './theories.js';
import {memoryFilters,isFavourite,toggleFavourite,memoriesFor} from './memories.js';
import {reactions,reactionLabel,validReaction,samePassage} from './reactions.js';
import './style.css';
import {openStore,now,uid,detectBook,fingerprint,addSource,removeSource,saveProgress,sessionsFor,activeSession,ensureReadingSession,selectReadingSession,startReread,setSessionFinished,sessionAnnotations,exportBackup,readBackup,mergeBackup} from './store.js';
import {tabStyle,effectiveCategories,initStudio,categoriesForBook,shapes,validTabDesign,validTabSet} from './tab-studio.js';
import {inspectBook,createEpubReader,createPdfReader} from './readers.js';

const app=document.querySelector('#app');
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=x=>x?new Date(x).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):'Not opened';
const $=sel=>document.querySelector(sel);
let noticeTimer;
let store,state,reader,source,position,selection,epoch=0,search='',filter='all',writeQueue=Promise.resolve(),busy=false,showEarlier=false,memoryView=null,theoryView=null,settings={theme:'warm',font:110};
try{const s=JSON.parse(localStorage.getItem('marginalia.reader')||'{}');if(['warm','light','dark'].includes(s.theme))settings.theme=s.theme;if(Number.isFinite(s.font)&&s.font>=80&&s.font<=200)settings.font=s.font;}catch{}
function prefs(){try{localStorage.setItem('marginalia.reader',JSON.stringify(settings));}catch{}}
function message(text,error=false){
  const area=$('#dialog')?.open?$('#dialogNotice'):$('#notice');if(!area)return;area.textContent=text;area.classList.toggle('error',error);area.hidden=!text;clearTimeout(noticeTimer);if(!error&&text&&!text.endsWith('…'))noticeTimer=setTimeout(()=>{if(area.isConnected)area.hidden=true;},4200);
}
function errorText(e){return e?.name==='QuotaExceededError'?'Device storage is full. Free space or export a backup before removing books.':e?.name==='NotReadableError'?'The browser could not read this file. Download it locally or compress it into a ZIP and try again.':e?.message||String(e);}
function error(e){message(errorText(e),true);}
function change(fn){
  const work=writeQueue.then(async()=>{state=await store.change(fn);return state;});
  writeQueue=work.catch(error);return work;
}
async function task(fn,label){
  if(busy)return;busy=true;message(label);document.documentElement.classList.add('busy');
  try{await fn();}catch(e){error(e);}finally{busy=false;document.documentElement.classList.remove('busy');}
}
function shell(content){
  app.innerHTML=content+'<div id="notice" role="status" aria-live="polite" hidden></div><dialog id="dialog"></dialog><input type="file" id="bookInput" accept=".epub,.pdf,.zip,application/pdf,application/epub+zip,application/zip" multiple hidden><input type="file" id="restoreInput" accept=".zip,application/zip" hidden>';
  $('#dialog').addEventListener('close',e=>{if(!e.target.open){memoryView=null;theoryView=null;e.target.classList.remove('memory-dialog','theory-dialog');}});
  $('#bookInput').addEventListener('change',async e=>{const input=e.target,files=Array.from(input.files);if(!files.length)return;try{await importBooks(files);}finally{input.value='';}});
  $('#restoreInput').addEventListener('change',e=>{const f=e.target.files[0];e.target.value='';if(f)restore(f);});
}
function brand(){return '<span class="brand-mark" aria-hidden="true">m.</span><span class="wordmark">Marginalia</span>';}
let activeGroup='';
function getGroup(){if(activeGroup&&!state.groups?.some(g=>g.id===activeGroup))activeGroup='';return activeGroup;}
function setGroup(id){activeGroup=state.groups?.some(g=>g.id===id)?id:'';}
function library(){
  source=null;selection=null;position=null;
  shell(`<header class="topbar"><a class="brand" href="#library">${brand()}</a><div class="top-actions"><button data-action="documents" class="quiet">Second Brain</button><button data-action="garden" class="quiet">Garden</button><button data-action="thoughts" class="quiet">Thoughts</button><button data-action="attachments" class="quiet">Attachments</button><button data-action="organize" class="quiet">Organize</button><button data-action="global-search" class="quiet">Search all</button><button data-action="categories" class="quiet">Tab Studio</button><button data-action="bridge" class="quiet">ChatGPT Bridge</button><button data-action="backup" class="quiet">Backup</button><button data-action="import" class="primary">＋ Import book</button></div></header>
  <main class="library"><section class="library-intro"><div><p class="eyebrow">YOUR PERSONAL LIBRARY</p><h1>A place for your thoughts.</h1><p>Read, mark the moments that matter, and return to them anytime.</p></div><div class="library-count"><strong>${state.sources.length}</strong><span> ${state.sources.length===1?'book':'books'} in your library</span></div></section>
  <section id="continue"></section>
  <button type="button" class="book-drop-zone" id="bookDrop" data-action="import"><span class="book-drop-icon" aria-hidden="true">↓</span><span><strong>Drop EPUB, PDF or ZIP files here</strong><small>or choose files · Multiple books supported</small></span></button><div id="bookImportResults" hidden></div>
  <section class="collection"><div class="collection-head"><h2>All books</h2><div class="filters"><label class="sr-only" for="libraryGroup">Space or group</label><select id="libraryGroup" aria-label="Space or group"></select><label class="sr-only" for="search">Search titles</label><input id="search" type="search" placeholder="Search titles…" value="${esc(search)}"><select id="format" aria-label="Filter format"><option value="all">All formats</option><option value="epub">EPUB</option><option value="pdf">PDF</option></select></div></div><div id="books" class="books"></div></section>
  <footer class="privacy"><span>◈</span> Your books and notes stay on this device. Browser data can be cleared or evicted and does not sync. <button data-action="backup" class="link">Keep a backup.</button></footer></main>`);
  $('#libraryGroup').onchange=e=>{setGroup(e.target.value);renderBooks();};$('#format').value=filter;$('#format').onchange=e=>{filter=e.target.value;renderBooks();};$('#search').oninput=e=>{search=e.target.value;renderBooks();};renderBooks();
}
const readLabel=session=>'Read '+(session?.number||1);
function progressOf(id){return state.progress.find(p=>p.sourceId===id);}
function cover(s){if(s.cover)return `<div class="book-cover real-cover"><img src="${esc(s.cover)}" alt=""><span class="cover-type">${s.kind.toUpperCase()}</span></div>`;return `<div class="book-cover ${s.kind}"><span class="cover-type">${s.kind.toUpperCase()}</span><strong>${esc(s.title)}</strong><small>${esc(s.author||'Marginalia')}</small><i aria-hidden="true">✦</i></div>`;}
function renderBooks(){
  const active=getGroup(),visible=state.sources.filter(s=>matchesGroup(state,{kind:'book',id:s.id},active));
  $('#libraryGroup').innerHTML=groupOptions(state,active);
  $('.library-count').innerHTML='<strong>'+visible.length+'</strong><span> '+(visible.length===1?'book':'books')+(active?' in this view':' in your library')+'</span>';
  const recent=[...visible].sort((a,b)=>(b.lastOpened||'').localeCompare(a.lastOpened||'')).find(s=>s.lastOpened);
  $('#continue').innerHTML=recent?`<div class="continue-card"><div class="mini-cover">${cover(recent)}</div><div class="continue-text"><p class="eyebrow">CONTINUE READING</p><h2>${esc(recent.title)}</h2><p>${progressOf(recent.id)?.percent!=null?readLabel(activeSession(state,recent.id))+' · '+progressOf(recent.id).percent+'% read':'Pick up where you left off'}</p></div><button class="primary" data-action="open" data-id="${recent.id}">Resume reading →</button></div>`:'';
  const list=visible.filter(s=>s.title.toLowerCase().includes(search.toLowerCase())&&(filter==='all'||s.kind===filter));
  $('#books').innerHTML=list.length?list.map(s=>{const p=progressOf(s.id);return `<article class="book-card"><button class="cover-button" data-action="open" data-id="${s.id}" aria-label="Read ${esc(s.title)}">${cover(s)}</button><div class="book-info"><button class="book-title" data-action="open" data-id="${s.id}">${esc(s.title)}</button><p>${esc(s.author||s.kind.toUpperCase())}</p><div class="book-progress"><span style="width:${p?.percent||0}%"></span></div><div class="book-meta"><span>${p?.percent!=null?p.percent+'% read':p?'In progress':'Unread'}</span><button class="link danger" data-action="remove" data-id="${s.id}" aria-label="Remove ${esc(s.title)}">Remove</button></div><small>Last opened: ${date(s.lastOpened)}</small>${sessionsFor(state,s.id).length>1?'<small>'+esc(readLabel(activeSession(state,s.id)))+' · '+sessionsFor(state,s.id).length+' reading sessions</small>':''}<button class="link memory-library-link" data-action="memories" data-id="${s.id}" aria-label="Reading memories for ${esc(s.title)}">Reading Memories ↗</button><button class="link memory-library-link" data-action="theories" data-id="${s.id}" aria-label="Theory Tracker for ${esc(s.title)}">Theory Tracker ↗</button><button class="link memory-library-link" data-action="organize-book" data-id="${s.id}" aria-label="Organize ${esc(s.title)}">Organize ↗</button></div></article>`;}).join(''):`<div class="empty"><div class="empty-book" aria-hidden="true">▤</div><h3>${state.sources.length?'No matching books':'Your first chapter starts here.'}</h3><p>${state.sources.length?'Try another search, format or group.':'Import a DRM-free EPUB or PDF from your device.'}</p>${state.sources.length?'':'<button class="primary" data-action="import">Import a book</button>'}</div>`;
}
// Keep each import atomic; a failed book must not block other files in a batch.
async function importBooks(files){
  if(!$('#bookDrop')||$('#dialog')?.open)return;
  if(busy){message('An import is already running. Please wait before adding more files.',true);return;}
  const group=getGroup(),results=$('#bookImportResults');
  results.hidden=true;results.replaceChildren();
  await task(async()=>{
    let added=0,failures=[];
    async function add(file){
      const kind=await detectBook(file,file.name),fp=await fingerprint(file);
      if(state.sources.some(s=>s.fileFingerprint===fp))throw Error('This book is already in your library.');
      const metadata=await inspectBook(file,kind);
      const s={id:uid(),kind,title:metadata.title||file.name.replace(/\.[^.]+$/,''),filename:file.name,fileFingerprint:fp,createdAt:now(),updatedAt:now()};
      if(metadata.author)s.author=metadata.author;if(metadata.cover)s.cover=metadata.cover;
      await change((st,stored)=>{addSource(st,stored,s,file);if(group&&st.groups?.some(g=>g.id===group))setEntityGroups(st,{kind:"book",id:s.id},[group],[],now());runAutomaticRules(st,[{kind:"book",id:s.id}],now());});
      added++;if($('#libraryGroup'))renderBooks();
    }
    for(const input of files){
      message('Checking '+input.name+'…');
      try{
        for await(const candidate of expandBookFile(input)){
          if(candidate.error){failures.push({name:candidate.name,error:errorText(candidate.error)});continue;}
          try{await add(candidate.file);}catch(e){failures.push({name:candidate.file.name,error:errorText(e)});}
        }
      }catch(e){failures.push({name:input.name,error:errorText(e)});}
    }
    if(failures.length){
      if(results.isConnected){
        results.hidden=false;
        results.innerHTML='<strong>'+added+' added · '+failures.length+' not imported</strong><ul>'+failures.map(f=>'<li><strong>'+esc(f.name)+'</strong>: '+esc(f.error)+'</li>').join('')+'</ul>';
      }
      message(failures.length===1&&!added?failures[0].error:added+' books added; '+failures.length+' not imported. See import results.',true);
    }else message(added===1?'Book added to your library.':added+' books added to your library.');
  },'Checking and importing your books…');
}
const fileDrag=e=>Array.from(e.dataTransfer?.types||[]).includes('Files');
document.addEventListener('dragover',e=>{
  if(!fileDrag(e))return;e.preventDefault();
  const zone=$('#bookDrop'),allowed=zone&&!$('#dialog')?.open&&!busy;
  if(e.dataTransfer)e.dataTransfer.dropEffect=allowed?'copy':'none';
  zone?.classList.toggle('is-dragging',!!allowed);
});
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('#bookDrop')?.classList.remove('is-dragging');});
document.addEventListener('drop',e=>{
  if(!fileDrag(e))return;e.preventDefault();$('#bookDrop')?.classList.remove('is-dragging');
  if(!$('#bookDrop')||$('#dialog')?.open)return;
  const files=Array.from(e.dataTransfer.files||[]);
  if(!files.length){message('No readable files were dropped. Compress your EPUBs into a ZIP and try again.',true);return;}
  void importBooks(files);
});
function dialog(title,content){
  const d=$('#dialog');if(d.open)d.close();d.onclick=null;d.oncancel=null;d.classList.remove('memory-dialog','theory-dialog');memoryView=null;theoryView=null;
  d.innerHTML=`<div class="dialog-head"><h2>${esc(title)}</h2><button class="icon" data-action="close-dialog" aria-label="Close dialog">×</button></div><div id="dialogNotice" role="status" hidden></div>${content}`;d.showModal();return d;
}
function tabSwatch(style){
  return `<span aria-hidden="true" class="tab-swatch shape-${style.shape}" style="--tab-color:${style.color};--tab-opacity:${style.opacity/100}"></span>`;
}
function studio(section='categories'){
  const designs=state.tabDesigns||[],sets=state.tabSets||[];
  const designOptions=id=>'<option value="">Individual color</option>'+designs.map(d=>`<option value="${d.id}" ${d.id===id?'selected':''}>${esc(d.name)}</option>`).join('');
  const categoryForm=c=>`<form class="studio-form" data-id="${c?.id||''}">
    <div class="studio-form-head">${tabSwatch(tabStyle(c,designs))}<strong>${c?esc(c.name):'New category'}</strong></div>
    <div class="studio-fields"><label>Name<input name="name" required maxlength="80" value="${esc(c?.name)}"></label><label>Group<input name="scope" maxlength="80" value="${esc(c?.scope)}"></label>
    <label>Design<select name="designId">${designOptions(c?.designId)}</select></label><label>Individual color<input type="color" name="color" value="${c?.color||'#b96a82'}"></label></div>
    <button class="${c?'quiet':'primary'}" type="submit">${c?'Save category':'Add category'}</button></form>`;
  const designForm=d=>`<form class="studio-form" data-id="${d?.id||''}">
    <div class="studio-form-head">${tabSwatch(d||tabStyle())}<strong>${d?esc(d.name):'New design'}</strong></div>
    <div class="studio-fields"><label>Name<input name="name" required maxlength="80" value="${esc(d?.name)}"></label><label>Shape<select name="shape">${shapes.map(shape=>`<option value="${shape}" ${shape===(d?.shape||'rounded')?'selected':''}>${shape[0].toUpperCase()+shape.slice(1)}</option>`).join('')}</select></label>
    <label>Color<input type="color" name="color" value="${d?.color||'#b96a82'}"></label><label>Opacity <span class="opacity-value">${d?.opacity??100}%</span><input name="opacity" type="range" min="25" max="100" step="5" value="${d?.opacity??100}"></label></div>
    <div class="studio-actions"><button class="${d?'quiet':'primary'}" type="submit">${d?'Save design':'Add design'}</button>${d?`<button class="link danger" type="button" data-action="delete-design" data-id="${d.id}">Delete</button>`:''}</div></form>`;
  const setForm=set=>`<form class="studio-form" data-id="${set?.id||''}"><div class="studio-form-head"><strong>${set?esc(set.name):'New set'}</strong></div><label>Name<input name="name" maxlength="80" required value="${esc(set?.name)}"></label><fieldset class="studio-checks"><legend>Categories in this set</legend>${state.tabCategories.map(c=>`<label class="studio-check"><input type="checkbox" name="categoryIds" value="${c.id}" ${set?.categoryIds.includes(c.id)?'checked':''}>${tabSwatch(tabStyle(c,designs))}<span>${esc(c.name)}</span></label>`).join('')}</fieldset><div class="studio-actions"><button type="submit" class="${set?'quiet':'primary'}">${set?'Save set':'Add set'}</button>${set?`<button class="link danger" type="button" data-action="delete-set" data-id="${set.id}">Delete</button>`:''}</div></form>`;
  const panels={categories:{text:'Categories describe what a passage means. Choose an individual color or link a reusable design.',forms:state.tabCategories.map(categoryForm).join('')+categoryForm()},designs:{text:'Create reusable flags, ribbons and other tabs. Changes apply to every linked category.',forms:designs.map(designForm).join('')+designForm()},sets:{text:'Bundle categories into reusable sets. Choose a set in any book to shorten its tab-category picker.',forms:sets.map(setForm).join('')+setForm()}};
  const d=dialog('Tab Studio',`<nav class="studio-nav" aria-label="Tab Studio sections">${['categories','designs','sets'].map(k=>`<button type="button" data-action="studio-section" data-id="${k}" class="${section===k?'primary':'quiet'}" aria-pressed="${section===k}">${k[0].toUpperCase()+k.slice(1)}</button>`).join('')}</nav><p class="studio-hint">${panels[section].text}</p><div class="studio-grid">${panels[section].forms}</div>`);
  d.querySelectorAll('.studio-form').forEach(f=>{
    f.oninput=()=>{
      if(section==='sets')return;
      const values=new FormData(f),selected=designs.find(d=>d.id===values.get('designId'));
      const style=section==='designs'?{color:values.get('color'),shape:values.get('shape'),opacity:Number(values.get('opacity'))}:selected||{color:values.get('color'),shape:'rounded',opacity:100};
      f.querySelector('.tab-swatch').outerHTML=tabSwatch(style);
      const opacity=f.querySelector('.opacity-value');if(opacity)opacity.textContent=style.opacity+'%';
    };
    f.onsubmit=async e=>{
      e.preventDefault();const values=new FormData(f),name=values.get('name').trim();if(!name){error(Error('Please enter a name.'));return;}
      try{
        await change(st=>{
          const id=f.dataset.id;
          if(section==='categories'){
            const fields={name,color:values.get('color'),scope:values.get('scope').trim()};
            const designId=values.get('designId');
            if(designId){if(!st.tabDesigns?.some(d=>d.id===designId))throw Error('Design no longer exists.');fields.designId=designId;}
            const c=st.tabCategories.find(c=>c.id===id);
            if(id&&!c)throw Error('Category no longer exists.');
            if(c){Object.assign(c,fields);if(!designId)delete c.designId;}else st.tabCategories.push({id:uid(),createdAt:now(),...fields});
          }else{
            initStudio(st);
            const fields=section==='designs'?{name,color:values.get('color'),shape:values.get('shape'),opacity:Number(values.get('opacity'))}:{name,categoryIds:values.getAll('categoryIds')};
            if(section==='designs'?!validTabDesign(fields):!validTabSet(fields,new Set(st.tabCategories.map(c=>c.id))))throw Error(section==='designs'?'Invalid design.':'Choose at least one category.');
            const list=section==='designs'?st.tabDesigns:st.tabSets,old=list.find(x=>x.id===id);
            if(id&&!old)throw Error('Item no longer exists.');
            if(old)Object.assign(old,fields);else list.push({id:uid(),createdAt:now(),...fields});
          }
        });if(source)renderAnnotations();studio(section);message('Saved.');
      }catch(e){error(e);}
    };
  });
}
async function deleteStudioItem(kind,id){
  if(!confirm('Delete this '+kind+'?'))return;
  await change(st=>{
    if(kind==='design'){
      if(st.tabCategories.some(c=>c.designId===id))throw Error('Unlink this design from its categories before deleting it.');
      st.tabDesigns=st.tabDesigns.filter(d=>d.id!==id);
    }else{
      if(st.sources.some(s=>s.tabSetId===id))throw Error('Unassign this set from your books before deleting it.');
      st.tabSets=st.tabSets.filter(s=>s.id!==id);
    }
  });if(source)renderAnnotations();studio(kind==='design'?'designs':'sets');
}
function backupDialog(){
  dialog('Your data, yours to keep',`<p>Download a ZIP containing your books, reading sessions, positions, annotations, tabs, categories and Second Brain documents, thoughts, topics, connections and organizational groups, rules, original attachments, idea statuses, reflections and learning cards including version history. Store it somewhere safe.</p><p>Restoring adds books without overwriting existing data. Duplicate books or attachments or conflicting categories cause the entire restore to stop. Use an empty library to restore a complete backup.</p><div class="dialog-actions"><button data-action="restore" class="quiet">Restore ZIP</button><button data-action="export" class="primary">Export full backup</button></div>`);
}
async function restore(file){
  await task(async()=>{const backup=await readBackup(file);await change((st,files)=>mergeBackup(st,files,backup));library();message('Backup restored: '+backup.data.sources.length+' books, '+backup.data.annotations.length+' annotations'+(backup.data.documents?.length?', '+backup.data.documents.length+' documents':'')+'.');},'Validating backup and restoring…');
}
async function download(){
  $('#dialog').close();
  await task(async()=>{await writeQueue;const blob=await exportBackup(store);const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='marginalia-backup-'+now().slice(0,10)+'.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);message('Backup prepared. Keep the ZIP in a safe place.');},'Preparing your backup…');
}
function favouriteButton(a){
  const favourite=isFavourite(a);return `<button class="favourite-button ${favourite?'is-favourite':''}" data-action="favourite" data-id="${a.id}" aria-label="${favourite?'Remove from favourites':'Add to favourites'}" aria-pressed="${favourite}" title="${favourite?'Remove from favourites':'Add to favourites'}">${favourite?'★':'☆'}</button>`;
}
function memoryCard(a,category,mode){
  const favourite=isFavourite(a),type=a.kind==='reaction'?esc(reactionLabel(a.emoji)):esc(category?.name||labels[a.kind]);
  const location=a.anchor.format==='pdf'?'Page '+a.anchor.page:date(a.createdAt);
  return `<article class="memory-card ${mode==='gallery'?'memory-gallery-card':''} ${favourite?'memory-favourite':''}" style="--memory-accent:${category?.color||'#b88b91'}"><div class="memory-card-head"><span class="memory-kind">${a.kind==='reaction'?'<span class="memory-emoji">'+esc(a.emoji)+'</span> ':''}${type}</span>${favouriteButton(a)}</div>${a.textSnippet?`<blockquote><q>${esc(a.textSnippet)}</q></blockquote>`:''}${a.body?`<p class="memory-note">${esc(a.body)}</p>`:''}${!a.textSnippet&&!a.body?'<p class="memory-location-caption">Saved location</p>':''}<div class="memory-card-footer"><small>${esc(location)}</small><button class="link" data-action="memory-jump" data-id="${a.id}">Open passage ↗</button></div></article>`;
}
function openMemories(bookId,sessionId,mode='gallery',filter='all'){
  const model=memoriesFor(state,bookId,sessionId,filter);if(!model)return;
  const {book,sessions,session,counts,reactionCounts,items,progress}=model;
  const categories=effectiveCategories(state),category=id=>categories.find(c=>c.id===id);
  const d=dialog('Reading Memories',`<section class="memory-hero"><div class="memory-cover">${cover(book)}</div><div class="memory-hero-text"><h3>${esc(book.title)}</h3><p>${esc(book.author||book.kind.toUpperCase())}</p><div class="memory-session-info">${readLabel(session)} · ${session?.completedAt?'Finished '+date(session.completedAt):progress?.percent!=null?progress.percent+'% read':'Not started'}</div><div class="memory-stats"><span><strong>${counts.all}</strong> memories</span><span><strong>${counts.favourites}</strong> favourites</span><span><strong>${counts.reaction}</strong> reactions</span></div>${reactionCounts.length?`<div class="memory-reactions" aria-label="Reaction summary">${reactionCounts.map(([emoji,count])=>`<span title="${esc(reactionLabel(emoji))}">${esc(emoji)} <small>${count}</small></span>`).join('')}</div>`:''}</div></section>
  <div class="memory-toolbar">${sessions.length>1?`<label class="memory-select">Reading session<select id="memorySession">${sessions.map(s=>`<option value="${s.id}" ${session?.id===s.id?'selected':''}>${readLabel(s)}${s.completedAt?' · Finished':''}</option>`).join('')}</select><small>Other reads may contain spoilers.</small></label>`:''}<div class="memory-view-switch" role="group" aria-label="Memory view"><button class="${mode==='gallery'?'primary':'quiet'}" data-action="memory-view" data-id="gallery" aria-pressed="${mode==='gallery'}">Gallery</button><button class="${mode==='list'?'primary':'quiet'}" data-action="memory-view" data-id="list" aria-pressed="${mode==='list'}">List</button></div></div>
  <nav class="memory-filters" aria-label="Filter memories">${memoryFilters.map(([key,label])=>`<button class="${filter===key?'primary':'quiet'}" data-action="memory-filter" data-id="${key}" aria-pressed="${filter===key}">${label} <small>${counts[key]}</small></button>`).join('')}</nav>
  <div class="memory-cards ${mode==='gallery'?'memory-gallery':'memory-list'}">${items.length?items.map(a=>memoryCard(a,category(a.categoryId),mode)).join(''):`<div class="memory-empty"><h4>${filter==='all'?'No memories yet':'Nothing in this collection yet'}</h4><p>${filter==='all'?'Mark a passage while reading to start collecting memories.':'Try another filter or star a memory to save it to Favourites.'}</p>${filter==='all'?'<button class="primary" data-action="memory-read">Open book</button>':''}</div>`}</div>`);
  d.classList.add('memory-dialog');memoryView={bookId,sessionId:session?.id,mode,filter};
  $('#memorySession')?.addEventListener('change',e=>openMemories(bookId,e.target.value,mode,filter));
}
function updateMemories(changes={}){
  if(!memoryView)return;
  const v={...memoryView,...changes};openMemories(v.bookId,v.sessionId,v.mode,v.filter);
}
async function jumpFromMemory(annotation){
  const v=memoryView;if(!v)return;
  const bookId=v.bookId,sessionId=v.sessionId;
  $('#dialog').close();
  if(!reader||source?.id!==bookId||activeSession(state,bookId)?.id!==sessionId)await openBook(bookId,sessionId);
  if(annotation&&reader&&source?.id===bookId&&(!sessionId||activeSession(state,bookId)?.id===sessionId))await runReader(()=>reader.jump(annotation.anchor,annotation.textSnippet));
}
function theoryAnnotationLabel(a){
  const c=state.tabCategories.find(c=>c.id===a.categoryId);
  return (a.kind==='reaction'?reactionLabel(a.emoji):c?.name||labels[a.kind])+(a.anchor.format==='pdf'?' · Page '+a.anchor.page:' · '+date(a.createdAt));
}
function theoryEvidenceCard(e){
  const a=state.annotations.find(a=>a.id===e.annotationId);if(!a)return '';
  return `<div class="theory-evidence"><div class="theory-evidence-head"><span class="theory-stance stance-${e.stance}">${evidenceStanceLabel(e.stance)}</span><small>${esc(theoryAnnotationLabel(a))}</small></div>${a.textSnippet?`<blockquote><q>${esc(a.textSnippet)}</q></blockquote>`:''}${a.body?`<p>${esc(a.body)}</p>`:''}${e.note?`<p class="theory-evidence-note">${esc(e.note)}</p>`:''}<button class="link" data-action="theory-jump" data-id="${a.id}">Open passage ↗</button></div>`;
}
function openTheories(bookId,sessionId,status='all',pendingId){
  const book=state.sources.find(s=>s.id===bookId);if(!book)return;
  const sessions=sessionsFor(state,bookId),session=sessionId?sessions.find(s=>s.id===sessionId):activeSession(state,bookId);
  const items=theoriesFor(state,bookId,session?.id,status),all=theoriesFor(state,bookId,session?.id);
  const pending=pendingId&&evidenceFor(state,bookId,session?.id).find(a=>a.id===pendingId);
  const d=dialog('Theory Tracker',`<div class="theory-book-head"><div class="theory-cover">${cover(book)}</div><div><h3>${esc(book.title)}</h3><p>${readLabel(session)} · ${all.length} ${all.length===1?'theory':'theories'}</p></div></div>
  ${sessions.length>1?`<label class="theory-session-select">Reading session<select id="theorySession">${sessions.map(s=>`<option value="${s.id}" ${session?.id===s.id?'selected':''}>${readLabel(s)}${s.completedAt?' · Finished':''}</option>`).join('')}</select><small>Other reads may contain spoilers.</small></label>`:''}
  ${session?`<div class="theory-toolbar"><label>Status<select id="theoryFilter"><option value="all">All statuses</option>${theoryStatuses.map(([k,label])=>`<option value="${k}" ${status===k?'selected':''}>${label}</option>`).join('')}</select></label><button class="primary" data-action="new-theory">＋ New theory</button></div>`:''}
  ${pending?`<div class="theory-pending"><strong>Link this evidence</strong><p>${esc(pending.textSnippet||pending.body||theoryAnnotationLabel(pending))}</p><small>Choose a theory below, or create a new one.</small></div>`:''}
  <div class="theory-list">${items.length?items.map(t=>`<article class="theory-card"><div class="theory-card-head"><h4>${esc(t.title)}</h4><span class="theory-status status-${t.status}">${theoryStatusLabel(t.status)}</span></div><p class="theory-claim">${esc(t.claim)}</p>${t.resolution?`<section class="theory-resolution"><strong>Resolution / later thoughts</strong><p>${esc(t.resolution)}</p>${t.resolvedAt?`<small>${date(t.resolvedAt)}</small>`:''}</section>`:''}
  <details class="theory-evidence-list" ${t.evidence.length<=2?'open':''}><summary>Evidence (${t.evidence.length})</summary>${t.evidence.length?t.evidence.map(theoryEvidenceCard).join(''):'<p>No evidence linked yet.</p>'}</details><div class="theory-card-actions">${pending?`<button class="primary" data-action="theory-attach" data-id="${t.id}" ${t.evidence.some(e=>e.annotationId===pending.id)?'disabled':''}>${t.evidence.some(e=>e.annotationId===pending.id)?'Already linked':'Link evidence'}</button>`:''}<button class="quiet" data-action="edit-theory" data-id="${t.id}">Edit theory</button><button class="link danger" data-action="delete-theory" data-id="${t.id}">Delete theory</button></div></article>`).join(''):`<div class="theory-empty"><h4>${status==='all'?'No theories yet':'No theories with this status'}</h4><p>${session?'Capture your own prediction and connect annotations that support or challenge it.':'Open the book to start a reading session first.'}</p>${session?'':'<button class="primary" data-action="theory-read">Open book</button>'}</div>`}</div>`);
  d.classList.add('theory-dialog');theoryView={bookId,sessionId:session?.id,status,pendingId:pending?.id};
  $('#theorySession')?.addEventListener('change',e=>openTheories(bookId,e.target.value));
  $('#theoryFilter')?.addEventListener('change',e=>openTheories(bookId,session?.id,e.target.value,pending?.id));
}
function editTheory(id,attach=false){
  const v=theoryView;if(!v?.sessionId)return;
  const existing=id?theoriesFor(state,v.bookId,v.sessionId).find(t=>t.id===id):null;
  if(id&&!existing)return;
  const available=evidenceFor(state,v.bookId,v.sessionId),selected=new Map((existing?.evidence||[]).map(e=>[e.annotationId,e]));
  if((!existing||attach)&&v.pendingId&&available.some(a=>a.id===v.pendingId)&&!selected.has(v.pendingId))selected.set(v.pendingId,{annotationId:v.pendingId,stance:'neutral',note:''});
  const d=dialog(existing?'Edit theory':'New theory',`<form id="theoryForm"><label>Title<input name="title" required maxlength="160" value="${esc(existing?.title)}" placeholder="What are you wondering about?"></label><label>My theory<textarea name="claim" rows="4" required placeholder="I think…">${esc(existing?.claim)}</textarea></label><label>Status<select name="status">${theoryStatuses.map(([k,label])=>`<option value="${k}" ${(existing?.status||'open')===k?'selected':''}>${label}</option>`).join('')}</select></label><label>Resolution / later thoughts<textarea name="resolution" rows="3" placeholder="What actually happened?">${esc(existing?.resolution)}</textarea></label>
  <fieldset class="theory-picker"><legend>Link evidence from this read</legend>${available.length?available.map(a=>{const e=selected.get(a.id);return `<div class="theory-choice" data-annotation="${a.id}"><label class="theory-check"><input type="checkbox" name="evidence" value="${a.id}" ${e?'checked':''}><span><strong>${esc(theoryAnnotationLabel(a))}</strong><small>${esc(a.textSnippet||a.body||'Saved location')}</small></span></label><div class="theory-evidence-fields" ${e?'':'hidden'}><label>Relationship<select name="stance">${evidenceStances.map(([k,label])=>`<option value="${k}" ${(e?.stance||'neutral')===k?'selected':''}>${label}</option>`).join('')}</select></label><label>Evidence note<input name="evidenceNote" value="${esc(e?.note)}" placeholder="Why does this matter?"></label></div></div>`;}).join(''):'<p>Save a highlight, tab, note, reaction or bookmark in this read first.</p>'}</fieldset>
  <div class="dialog-actions"><button type="button" class="quiet" data-action="theory-back">Back to theories</button><button type="submit" class="primary">Save theory</button></div></form>`);
  d.classList.add('theory-dialog');theoryView=v;
  const form=$('#theoryForm');
  form.querySelectorAll('.theory-choice').forEach(row=>row.querySelector('input[type=checkbox]').onchange=e=>row.querySelector('.theory-evidence-fields').hidden=!e.target.checked);
  form.onsubmit=async e=>{
    e.preventDefault();const title=form.elements.title.value.trim(),claim=form.elements.claim.value.trim();
    const evidence=[...form.querySelectorAll('.theory-choice')].filter(row=>row.querySelector('input[type=checkbox]').checked).map(row=>({annotationId:row.dataset.annotation,stance:row.querySelector('[name=stance]').value,note:row.querySelector('[name=evidenceNote]').value.trim()}));
    const b=form.querySelector('button[type=submit]');b.disabled=true;
    try{await change(st=>{
      if(existing&&!st.theories?.some(t=>t.id===existing.id))throw Error('Theory no longer exists.');
      saveTheory(st,{id:existing?.id||uid(),sourceId:v.bookId,sessionId:v.sessionId,title,claim,status:form.elements.status.value,resolution:form.elements.resolution.value.trim(),evidence},now());
    });if(theoryView===v&&d.open){openTheories(v.bookId,v.sessionId);message('Theory saved.');}}
    catch(e){error(e);b.disabled=false;}
  };
}
async function jumpFromTheory(annotation){
  const v=theoryView;if(!v)return;
  if(annotation&&(annotation.sourceId!==v.bookId||annotation.sessionId!==v.sessionId))return;
  $('#dialog').close();
  if(!reader||source?.id!==v.bookId||activeSession(state,v.bookId)?.id!==v.sessionId)await openBook(v.bookId,v.sessionId);
  if(annotation&&reader&&source?.id===v.bookId&&activeSession(state,v.bookId)?.id===v.sessionId)await runReader(()=>reader.jump(annotation.anchor,annotation.textSnippet));
}
function sessionDialog(){
  if(!source)return;
  const book=source.id,current=activeSession(state,book),sessions=sessionsFor(state,book);
  dialog('Reading sessions',`<p class="studio-hint">Each read has its own progress, highlights, tabs, comments and reactions. Starting a new read does not change your earlier ones.</p><div class="session-list">${sessions.map(s=>{
    const active=s.id===current?.id,count=state.annotations.filter(a=>a.sessionId===s.id).length;
    return `<article class="session-card ${active?'current-session':''}"><div class="session-card-head"><strong>${readLabel(s)}</strong><span class="session-status">${s.completedAt?'Finished':'In progress'}${active?' · Current':''}</span></div><div class="session-details"><span>${s.progress?.percent!=null?s.progress.percent+'% read':'Not started'}</span><span>${count} annotations</span><span>Started ${date(s.startedAt)}</span>${s.completedAt?'<span>Finished '+date(s.completedAt)+'</span>':''}</div><div class="book-progress"><span style="width:${s.progress?.percent||0}%"></span></div><div class="session-actions">${active?'':`<button class="primary" data-action="switch-session" data-id="${s.id}">Resume ${readLabel(s).toLowerCase()}</button>`}<button class="quiet" data-action="${s.completedAt?'reopen-session':'finish-session'}" data-id="${s.id}">${s.completedAt?'Mark as in progress':'Mark finished'}</button></div></article>`;
  }).join('')}</div><div class="dialog-actions"><button class="primary" data-action="new-session">Start new read</button></div>`);
}
async function openBook(id,sessionAction){
  if(busy||!state.sources.some(s=>s.id===id))return;
  const token=++epoch;reader?.destroy();reader=null;showEarlier=false;busy=true;
  try{
    await change(st=>{ensureReadingSession(st,id);if(sessionAction==='new')startReread(st,id);else if(sessionAction)selectReadingSession(st,id,sessionAction);});
  }catch(e){if(token===epoch){library();error(e);}return;}finally{busy=false;}
  if(token!==epoch)return;
  const s=state.sources.find(s=>s.id===id),session=activeSession(state,id);
  source=s;position=progressOf(id)?.location;selection=null;let currentChapter;
  shell(`<header class="topbar reader-top"><button data-action="library" class="quiet">← <span>Library</span></button><div class="reader-title"><strong>${esc(s.title)}</strong><small>${esc(s.author||s.kind.toUpperCase())}</small></div><button data-action="toggle-notes" class="quiet">Annotations <span id="noteCount">0</span></button></header>
  <main class="reading-layout"><section class="reading-main"><div class="reader-tools">${s.kind==='epub'?'<label>Font <select id="font"><option value="80">80%</option><option value="100">100%</option><option value="110">110%</option><option value="125">125%</option><option value="150">150%</option><option value="175">175%</option><option value="200">200%</option></select></label><label>Theme <select id="theme"><option value="warm">Warm</option><option value="light">Light</option><option value="dark">Dark</option></select></label><select id="chapters" aria-label="Chapters" hidden></select>':'<label>Zoom <select id="zoom"><option value="0">Fit width</option><option value=".75">75%</option><option value="1">100%</option><option value="1.25">125%</option><option value="1.5">150%</option><option value="2">200%</option></select></label><button data-action="page-note" class="quiet">＋ Page note / tab</button><button type="button" class="quiet pdf-mode" id="pdfMode" aria-pressed="false" title="Draw directly on the page">✎ Freehand</button>'}<button data-action="global-search" class="quiet">Search all</button><button data-action="bookmark" class="quiet" title="Bookmark current location">☆ Bookmark</button><button data-action="memories" data-id="${s.id}" class="quiet" aria-label="Reading memories">Memories</button><button data-action="theories" data-id="${s.id}" class="quiet" aria-label="Theory Tracker">Theories</button><button data-action="sessions" class="quiet" id="sessionButton" aria-label="Reading sessions">${readLabel(session)}${session.completedAt?' · Finished':''} ▾</button></div>
  <div class="reader-stage ${s.kind}" id="stage"><div class="loading" id="readerLoading">Opening your book…</div><div id="readerHost" data-theme="${settings.theme}"></div><nav id="tabRail" class="tab-rail" aria-label="Book tabs"></nav></div>
  <div class="reader-footer"><div id="selection" class="selection-bar" hidden><span id="selectionText"></span><button data-action="annotate" class="primary">Annotate selection</button><button class="quiet reaction-quick" data-action="react" aria-label="React to selection">☺ React</button><button class="icon" data-action="clear-selection" aria-label="Clear selection">×</button></div>
  <div class="reader-nav"><button data-action="prev" class="quiet" disabled>← Previous</button><div class="position"><span id="position">Opening…</span>${s.kind==='pdf'?'<form id="page-form" hidden><input id="page-number" type="number" min="1" aria-label="Go to page" required><button class="quiet">Go</button></form>':'<input id="epub-progress" type="range" min="0" max="100" value="0" aria-label="Jump to reading percentage" disabled>'}</div><button data-action="next" class="quiet" disabled>Next →</button></div></div></section>
  <aside class="notes-panel" id="notesPanel"><div class="notes-head"><div><p class="eyebrow">MARGINS</p><h2>Annotations</h2></div><button data-action="toggle-notes" class="icon close-notes" aria-label="Close annotations">×</button></div><p class="notes-hint">${s.kind==='epub'?'Select a passage to highlight, tab or comment.':'Select text to highlight, tab or comment. Use Freehand to mark directly on the page.'}</p><button class="link" data-action="categories">Tab Studio</button><label class="book-tab-set">Tab set<select id="bookTabSet" aria-label="Book tab set"></select></label><label class="earlier-reads" ${session.number===1?'hidden':''}><input id="earlierReads" type="checkbox"> Show earlier reads <small>May reveal spoilers</small></label><label class="book-tab-set">Show<select id="annotationFilter" aria-label="Filter annotations"><option value="all">All annotations</option><option value="reaction">Reactions</option></select></label><div id="notesList"></div></aside></main>`);
  if(s.kind==='epub'){
    $('#font').value=String(settings.font);$('#theme').value=settings.theme;
    $('#font').onchange=e=>{settings.font=Number(e.target.value);prefs();reader?.font(settings.font);};
    $('#theme').onchange=e=>{settings.theme=e.target.value;prefs();$('#readerHost').dataset.theme=settings.theme;reader?.theme(settings.theme);};
    $('#chapters').onchange=e=>{if(e.target.value)runReader(()=>reader.jump({target:e.target.value}));};
    $('#epub-progress').onchange=e=>runReader(()=>reader.jumpPercent(Number(e.target.value)));
  }else{
    $('#pdfMode').onclick=()=>{if(!reader)return;const b=$('#pdfMode'),enabled=b.getAttribute('aria-pressed')!=='true';reader.setMode(enabled?'ink':'text');b.setAttribute('aria-pressed',String(enabled));b.textContent=enabled?'✎ Freehand on':'✎ Freehand';};
    $('#zoom').onchange=e=>runReader(()=>reader.zoom(Number(e.target.value)));
    $('#page-form').onsubmit=e=>{e.preventDefault();runReader(()=>reader.jump({page:Number($('#page-number').value)}));};
  }
  $('#bookTabSet').onchange=async e=>{const setId=e.target.value;try{await change(st=>{const book=st.sources.find(b=>b.id===id);if(!book)throw Error('Book no longer exists.');if(setId){if(!st.tabSets?.some(s=>s.id===setId))throw Error('Tab set no longer exists.');book.tabSetId=setId;}else delete book.tabSetId;});renderAnnotations();}catch(e){error(e);renderAnnotations();}};
  $('#annotationFilter').onchange=()=>renderAnnotations(false);
  $('#earlierReads').onchange=e=>{showEarlier=e.target.checked;renderAnnotations();};
  renderAnnotations();
  const syncChapter=()=>{const select=$('#chapters');if(!select||!currentChapter)return;const candidates=[...select.options].filter(o=>o.value.split('#')[0]===currentChapter.split('#')[0]);select.value=candidates.length===1?candidates[0].value:'';};
  const onPosition=(loc,percent,start,end,pages,href)=>{
    if(token!==epoch)return;
    position=loc;
    if(href){currentChapter=href;syncChapter();}
    if(loc.format==='epub'&&percent!=null){const slider=$('#epub-progress');slider.disabled=false;slider.value=percent;slider.setAttribute('aria-valuetext',percent+'% read');}
    if(percent!=null||loc.format==='pdf')$('#position').textContent=loc.format==='pdf'?'Page '+loc.page+' of '+pages:percent+'% read';
    else $('#position').textContent='Reading';
    if(start!==undefined)$('[data-action="prev"]').disabled=start;
    if(end!==undefined)$('[data-action="next"]').disabled=end;
    if(pages){$('#page-form').hidden=false;$('#page-number').max=pages;$('#page-number').value=loc.page;}
    change(st=>saveProgress(st,id,loc,percent,session.id)).catch(()=>{});
  };
  try{
    const blob=await store.file(id);if(!blob)throw Error('Book file is missing. Restore it from a backup.');
    const options={blob,host:$('#readerHost'),initial:position,onPosition,onError:e=>{if(token===epoch)error(e);},onAnnotation:kind=>{if(token===epoch){$('#notesPanel').classList.add('open');if(kind==='reaction'){$('#annotationFilter').value='reaction';renderAnnotations(false);}else{$('#annotationFilter').value='all';renderAnnotations(false);}}},theme:settings.theme,fontSize:settings.font,onSelectionCleared:()=>{if(token===epoch)clearSelection(false);},onTextAvailability:available=>{if(token===epoch)$('.notes-hint').textContent=available?'Select text to highlight, tab or comment. Or turn on Freehand to draw directly on the page.':'No selectable text on this page. Use Freehand or a page note.';},onSelection:(anchor,text)=>{
      if(token!==epoch)return;selection={anchor,text};$('#selectionText').textContent=anchor.version===3?'Freehand marking':text;$('[data-action=react]').hidden=anchor.version===3;$('#selection').hidden=false;
    }};
    const instance=await (s.kind==='epub'?createEpubReader(options):createPdfReader(options));
    if(token!==epoch){instance.destroy();return;}
    reader=instance;$('#readerLoading').remove();
    if(instance.chapters?.length){const select=$('#chapters');select.hidden=false;select.innerHTML='<option value="">Chapters…</option>'+instance.chapters.map(c=>`<option value="${esc(c.target)}">${esc(c.label)}</option>`).join('');syncChapter();}
    await change(st=>{const book=st.sources.find(b=>b.id===id);if(book)book.lastOpened=book.updatedAt=now();});if(token===epoch)renderAnnotations();
  }catch(e){if(token===epoch){$('#readerLoading')?.remove();error(e);$('#readerHost').textContent='This book could not be opened.';}}
}
async function runReader(fn){if(!reader)return;try{clearSelection();await fn();}catch(e){error(e);}}
function clearSelection(clearNative=true){selection=null;if($('#selection')){$('#selection').hidden=true;$('#selectionText').textContent='';}if(clearNative)reader?.clearSelection?.();}
const labels={highlight:'Highlight',comment:'Comment',tab:'Tab',bookmark:'Bookmark',pageNote:'Page note',reaction:'Reaction'};
function renderAnnotations(refreshReader=true){
  if(!source||!$('#notesList'))return;
  const items=sessionAnnotations(state,source.id,showEarlier),current=activeSession(state,source.id),readById=id=>sessionsFor(state,source.id).find(s=>s.id===id);
  $('#noteCount').textContent=items.length;
  const effective=effectiveCategories(state),category=id=>effective.find(c=>c.id===id),book=state.sources.find(s=>s.id===source.id);
  const selector=$('#bookTabSet');
  if(selector){selector.innerHTML='<option value="">All categories</option>'+(state.tabSets||[]).map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('');selector.value=book?.tabSetId||'';}
  $('#tabRail').innerHTML=items.filter(a=>a.kind==='tab').map(a=>{const c=category(a.categoryId),label=(c?.name||'Tab')+(a.sessionId!==current?.id?' ('+readLabel(readById(a.sessionId))+')':'');return `<button class="edge-tab" data-action="jump" data-id="${a.id}" aria-label="Jump to tab: ${esc(label)}" title="${esc(label+': '+(a.textSnippet||a.body||'Saved location'))}">${tabSwatch(tabStyle(c,state.tabDesigns))}</button>`;}).join('');
  const visible=$('#annotationFilter').value==='reaction'?items.filter(a=>a.kind==='reaction'):items;
  $('#notesList').innerHTML=visible.length?visible.map(a=>`<article class="annotation" style="--annotation-color:${category(a.categoryId)?.color||'#b9a29a'}"><div class="annotation-kind"><span>${a.kind==='reaction'?'<span class="reaction-note-emoji">'+esc(a.emoji)+'</span> '+esc(reactionLabel(a.emoji)):esc(category(a.categoryId)?.name||labels[a.kind])}</span><small>${a.sessionId!==current?.id?esc(readLabel(readById(a.sessionId)))+' · ':''}${a.anchor.format==='pdf'?'Page '+a.anchor.page:date(a.createdAt)}</small></div><button class="annotation-jump" data-action="jump" data-id="${a.id}">${a.textSnippet?'<q>'+esc(a.textSnippet)+'</q>':esc(a.kind==='bookmark'?'Saved location':a.body||(a.anchor.version===3?'Freehand marking':'Jump to location'))}</button>${a.body&&a.textSnippet?'<p>'+esc(a.body)+'</p>':''}<div class="annotation-actions">${a.sessionId===current?.id?favouriteButton(a)+'<button class="link" data-action="theory-from-note" data-id="'+a.id+'">Link to theory</button>':''}<button class="link" data-action="thought-from-note" data-id="${a.id}">Create thought</button><button class="link" data-action="jump" data-id="${a.id}">Go to location</button>${a.sessionId===current?.id&&(['comment','pageNote','tab','reaction'].includes(a.kind)||a.anchor.version===3)?`<button class="link" data-action="edit-note" data-id="${a.id}">Edit</button>`:''}${a.sessionId===current?.id?`<button class="link danger" data-action="delete-note" data-id="${a.id}">Delete</button>`:''}</div></article>`).join(''):'<div class="notes-empty">'+($('#annotationFilter').value==='reaction'?'No reactions yet. Select a passage to react.':'No annotations yet. Keep something worth remembering.')+'</div>';
  if(refreshReader!==false)reader?.annotations(items,effective);
}
function react(existing){
  if(!source||(!existing&&!selection)||(!existing&&selection?.anchor.version===3))return;
  const chosen=existing?{anchor:existing.anchor,text:existing.textSnippet}:selection,sourceId=source.id,sessionId=existing?.sessionId||activeSession(state,sourceId)?.id;
  const d=dialog(existing?'Change reaction':'React to passage',`<blockquote>${esc(chosen.text)}</blockquote><div class="reaction-picker">${reactions.map(r=>`<button type="button" class="reaction-option ${r.emoji===existing?.emoji?'chosen':''}" data-emoji="${r.emoji}" aria-pressed="${r.emoji===existing?.emoji}" aria-label="${esc(r.label)}"><span>${r.emoji}</span><small>${esc(r.label)}</small></button>`).join('')}</div>`);
  d.querySelectorAll('[data-emoji]').forEach(button=>button.onclick=async()=>{
    const emoji=button.dataset.emoji;if(!validReaction(emoji))return;
    d.querySelectorAll('[data-emoji]').forEach(b=>b.disabled=true);
    try{
      let duplicate=false;
      await change(st=>{
        if(!st.sources.some(s=>s.id===sourceId))throw Error('Book no longer exists.');
        const found=st.annotations.find(a=>a.sourceId===sourceId&&a.sessionId===sessionId&&a.kind==='reaction'&&a.id!==existing?.id&&a.emoji===emoji&&a.textSnippet===chosen.text&&samePassage(a.anchor,chosen.anchor));
        if(found){duplicate=true;return;}
        if(existing){const a=st.annotations.find(a=>a.id===existing.id);if(!a)throw Error('Reaction no longer exists.');a.emoji=emoji;a.updatedAt=now();}
        else st.annotations.push({id:uid(),sourceId,sessionId,kind:'reaction',anchor:chosen.anchor,textSnippet:chosen.text,emoji,createdAt:now(),updatedAt:now()});
      });
      d.close();clearSelection();renderAnnotations();message(duplicate?'You already reacted this way.':'Reaction saved.');
    }catch(e){error(e);d.querySelectorAll('[data-emoji]').forEach(b=>b.disabled=false);}
  });
}
function annotate(existing,forcePage=false){
  if(!source||!position)return;
  const selected=forcePage?null:selection;
  const anchor=existing?.anchor||selected?.anchor||position, text=existing?existing.textSnippet:selected?.text,sessionId=existing?.sessionId||activeSession(state,source.id)?.id;
  const kinds=existing?[existing.kind]:source.kind==='epub'||[2,3].includes(anchor.version)?['highlight','tab','comment']:['pageNote','tab'];
  const options=categoriesForBook(state,state.sources.find(s=>s.id===source.id),existing?.categoryId).map(c=>`<option value="${c.id}" ${existing?.categoryId===c.id?'selected':''}>${esc(c.scope?c.scope+' · ':'')}${esc(c.name)}</option>`).join('');
  const d=dialog(existing?'Edit annotation':'Add annotation',`${text?'<blockquote>'+esc(text)+'</blockquote>':'<p>'+(anchor.version===3?'Freehand marking · Page ':'Page ')+anchor.page+'</p>'}<form id="annotationForm"><label>Type<select name="kind">${kinds.map(k=>`<option value="${k}">${labels[k]}</option>`).join('')}</select></label><label id="categoryField">Tab category<select name="category">${options}</select></label><label id="bodyField">Your note<textarea name="body" rows="4" placeholder="What are you thinking?">${esc(existing?.body)}</textarea></label><div class="dialog-actions"><button class="primary" type="submit">Save annotation</button></div></form>`);
  const f=d.querySelector('form'), sync=()=>{const k=f.elements.kind.value;$('#categoryField').hidden=k!=='tab';$('#bodyField').hidden=k==='highlight'&&anchor.version!==3;f.elements.body.required=['comment','pageNote'].includes(k);f.elements.category.required=k==='tab';};
  f.elements.kind.onchange=sync;sync();
  f.onsubmit=async e=>{e.preventDefault();const values=new FormData(f),kind=values.get('kind'),body=values.get('body').trim(),categoryId=values.get('category'),id=source.id;if(kind==='tab'&&!categoryId){error(Error('Create a tab category first.'));return;}
    try{await change(st=>{
      if(!st.sources.some(s=>s.id===id))throw Error('Book no longer exists.');
      const a={id:existing?.id||uid(),sourceId:id,sessionId,kind,anchor,createdAt:existing?.createdAt||now(),updatedAt:now()};
      if(existing?.favourite!==undefined)a.favourite=existing.favourite;
      if(text)a.textSnippet=text;if(body&&(kind!=='highlight'||anchor.version===3))a.body=body;if(kind==='tab')a.categoryId=categoryId;
      if(existing){const index=st.annotations.findIndex(a=>a.id===existing.id);if(index<0)throw Error('Annotation no longer exists.');st.annotations[index]=a;}else st.annotations.push(a);
    });d.close();clearSelection();renderAnnotations();message('Annotation saved.');}catch(e){error(e);}
  };
}
function rulesDialog(onChanged){
  showRules({getState:()=>state,change,now,error,message,dialog,onChanged:()=>{if(onChanged)onChanged();else if($('#libraryGroup'))renderBooks();}});
}
function gardenDialog(onChanged,onNavigate){
  const refresh=()=>{if(onChanged)onChanged();else if($('#libraryGroup'))renderBooks();};
  const openEntity=async e=>{
    if(e.kind==='thought')thoughtDialog({thoughtId:e.id},refresh,onNavigate);
    if(e.kind==='topic')networkDialog(e,refresh,onNavigate);
    if(e.kind==='document'&&(!onNavigate||onNavigate()))await openDocuments(e.id);
  };
  const openRecall=entity=>showRecall({getState:()=>state,dialog,change,now,error,message,openEntity,getView:getGroup,onReturn:()=>gardenDialog(onChanged,onNavigate)},entity);
  showGarden({getState:()=>state,dialog,change,now,error,message,getView:getGroup,setView:setGroup,onChanged:refresh,openEntity,openRecall});
}
function attachmentDialog(id,onChanged,onReturn,protectedIds){
  showAttachments({getState:()=>state,change,now,error,message,dialog,readFile:id=>store.file(attachmentKey(id)),fingerprint,onChanged,onReturn,protectedIds},id);
}
function searchDialog(onChanged,onNavigate,protectedIds){
  showSearch({getState:()=>state,dialog,openRules:()=>rulesDialog(onChanged),openResult:async item=>{
    if(item.kind==='attachment'){attachmentDialog(item.id,onChanged,undefined,protectedIds);return;}
    if(item.kind==='thought'){thoughtDialog({thoughtId:item.id},onChanged,onNavigate);return;}
    if(item.kind==='topic'){networkDialog({kind:'topic',id:item.id},onChanged,onNavigate);return;}
    if(onNavigate&&!onNavigate())return;
    if(item.kind==='document'){await openDocuments(item.id);return;}
    if(item.kind==='book'){await openBook(item.id);return;}
    if(item.kind==='annotation'){
      const a=state.annotations.find(a=>a.id===item.id);if(!a)return;
      if(!reader||source?.id!==a.sourceId||(a.sessionId&&activeSession(state,a.sourceId)?.id!==a.sessionId))await openBook(a.sourceId,a.sessionId);
      if(reader&&source?.id===a.sourceId)await runReader(()=>reader.jump(a.anchor,a.textSnippet));return;
    }
    if(item.kind==='theory'){if($('#documentWorkspace'))await home();openTheories(item.sourceId,item.sessionId);if(theoryView)editTheory(item.id);}
  }});
}
function organizationDialog(entity,onChanged,onNavigate){
  const refresh=()=>{getGroup();if(onChanged)onChanged();else if($('#libraryGroup'))renderBooks();};
  showOrganization({getState:()=>state,change,now,error,message,dialog,onChanged:refresh,openRules:()=>rulesDialog(refresh),setView:id=>{setGroup(id);refresh();},openEntity:async e=>{
    if(e.kind==='thought')thoughtDialog({thoughtId:e.id},refresh,onNavigate);
    if(e.kind==='topic')networkDialog(e,refresh,onNavigate);
    if(e.kind==='document'&&(!onNavigate||onNavigate()))await openDocuments(e.id);
    if(e.kind==='book'&&(!onNavigate||onNavigate()))await openBook(e.id);
  }},entity);
}
function networkDialog(entity,onChanged,onNavigate){
  showConnections({getState:()=>state,change,now,error,message,dialog,onChanged,openOrganization:e=>organizationDialog(e,onChanged,onNavigate),openEntity:async e=>{
    if(e.kind==='thought')thoughtDialog({thoughtId:e.id},onChanged,onNavigate);
    if(e.kind==='document'&&(!onNavigate||onNavigate()))await openDocuments(e.id);
  }},entity);
}
function thoughtDialog(options={},onChanged,onNavigate){
  onChanged??=()=>{if($('#libraryGroup'))renderBooks();};
  showThoughts({getState:()=>state,change,now,error,message,dialog,onChanged,openAttachments:(id,back,protect)=>attachmentDialog(id,onChanged,back,protect),getView:getGroup,setView:setGroup,openOrganization:e=>organizationDialog(e,onChanged,onNavigate),openConnections:id=>networkDialog({kind:"thought",id},onChanged,onNavigate),jump:async ref=>{
    if(onNavigate&&!onNavigate())return;
    const a=state.annotations.find(a=>a.id===ref.annotationId);
    if(!reader||source?.id!==ref.sourceId||(a?.sessionId&&activeSession(state,ref.sourceId)?.id!==a.sessionId))await openBook(ref.sourceId,a?.sessionId);
    if(a&&reader&&source?.id===ref.sourceId)await runReader(()=>reader.jump(a.anchor,a.textSnippet));
  }},options);
}
async function openDocuments(initialDocId){
  if(busy)return;
  ++epoch;reader?.destroy();reader=null;source=null;selection=null;position=null;
  await writeQueue;
  shell(`<div id="documentWorkspace"><header class="topbar"><button class="brand doc-brand" data-doc="exit">${brand()}</button><div class="top-actions"><button class="quiet" data-doc="thoughts">Thoughts</button><button class="quiet" data-doc="garden">Garden</button><button class="quiet" data-doc="attachments">Attachments</button><button class="quiet" data-doc="connections">Topics &amp; Connections</button><button class="quiet" data-doc="organize">Organize</button><button class="quiet" data-doc="global-search">Search all</button><button class="quiet" data-doc="exit">← Library</button></div></header><main class="doc-workspace"><aside class="doc-sidebar"><div class="doc-sidebar-head"><h1>Second Brain</h1><button class="primary" data-doc="new">＋ New document</button></div><label class="sr-only" for="documentSearch">Search documents</label><input type="search" id="documentSearch" placeholder="Search documents…"><label class="sr-only" for="documentGroup">Space or group</label><select id="documentGroup" aria-label="Space or group"></select><div id="documentList"></div></aside><section id="documentEditor" class="doc-editor" aria-label="Document editor"></section></main></div>`);
  const workspace=$('#documentWorkspace');
  mountDocuments(workspace,{getState:()=>state,change,now,error,message,onExit:library,initialDocId,openGarden:(refresh,guard)=>gardenDialog(refresh,guard),openAttachments:(id,refresh,protect)=>attachmentDialog(id,refresh,undefined,protect),openSearch:(refresh,guard,protect)=>searchDialog(refresh,guard,protect),getView:getGroup,setView:setGroup,openOrganization:(entity,refresh,guard)=>organizationDialog(entity,refresh,guard),openThoughts:(id,refresh,guard)=>thoughtDialog({thoughtId:id},refresh,guard),openConnections:(entity,refresh,guard)=>networkDialog(entity,refresh,guard)});
}
async function home(){if(busy)return;++epoch;reader?.destroy();reader=null;await writeQueue;library();}
app.addEventListener('click',async e=>{
  const b=e.target.closest('[data-action]');if(!b)return;
  const action=b.dataset.action,id=b.dataset.id;
  try{
    switch(action){
      case 'import':if(!busy)$('#bookInput').click();break;
      case 'open':await openBook(id);break;
      case 'library':await home();break;
      case 'documents':await openDocuments();break;
      case 'garden':gardenDialog();break;
      case 'global-search':searchDialog();break;
      case 'organize':organizationDialog();break;
      case 'organize-book':organizationDialog({kind:'book',id});break;
      case 'thoughts':thoughtDialog();break;
      case 'attachments':attachmentDialog();break;
      case 'thought-from-note':{const a=state.annotations.find(a=>a.id===id);if(a)thoughtDialog({ref:{sourceId:a.sourceId,annotationId:a.id}});break;}
      case 'remove':{const s=state.sources.find(x=>x.id===id);if(s&&confirm('Remove "'+s.title+'"? Its local book file, reading progress and ALL annotations will be permanently deleted. Export a backup first if you want to keep them.')){await change((st,files)=>removeSource(st,files,id));renderBooks();message('Book removed.');}break;}
      case 'backup':backupDialog();break;
      case 'bridge':await writeQueue;showBridge({getState:()=>state,change,now,error,message,dialog,onChanged:()=>{if($('#libraryGroup'))renderBooks();}});break;
      case 'restore':$('#dialog').close();$('#restoreInput').click();break;
      case 'export':await download();break;
      case 'categories':studio();break;
      case 'memories':await writeQueue;openMemories(id);break;
      case 'theories':await writeQueue;openTheories(id);break;
      case 'theory-from-note':{const a=state.annotations.find(a=>a.id===id);if(a&&a.sessionId===activeSession(state,a.sourceId)?.id)openTheories(a.sourceId,a.sessionId,'all',a.id);break;}
      case 'new-theory':editTheory();break;
      case 'edit-theory':editTheory(id);break;
      case 'theory-attach':editTheory(id,true);break;
      case 'theory-back':if(theoryView)openTheories(theoryView.bookId,theoryView.sessionId,theoryView.status,theoryView.pendingId);break;
      case 'theory-read':await jumpFromTheory();break;
      case 'theory-jump':{const a=state.annotations.find(a=>a.id===id);if(a)await jumpFromTheory(a);break;}
      case 'delete-theory':{const v=theoryView;if(v&&theoriesFor(state,v.bookId,v.sessionId).some(t=>t.id===id)&&confirm('Delete this theory? Its linked annotations will remain.')){await change(st=>removeTheory(st,id));if(theoryView===v)openTheories(v.bookId,v.sessionId,v.status);}break;}
      case 'memory-view':updateMemories({mode:id});break;
      case 'memory-filter':updateMemories({filter:id});break;
      case 'memory-read':await jumpFromMemory();break;
      case 'memory-jump':{const a=state.annotations.find(a=>a.id===id);if(a&&a.sourceId===memoryView?.bookId)await jumpFromMemory(a);break;}
      case 'favourite':{const v=$('#dialog').open&&$('#dialog').classList.contains('memory-dialog')?memoryView:null,scroll=v?$('#dialog').scrollTop:0;b.disabled=true;try{await change(st=>toggleFavourite(st,id,now()));}finally{b.disabled=false;}if(source)renderAnnotations(false);if(v&&memoryView===v&&$('#dialog').open){openMemories(v.bookId,v.sessionId,v.mode,v.filter);$('#dialog').scrollTop=scroll;$('#dialog').querySelector('[data-action=favourite][data-id="'+id+'"]')?.focus({preventScroll:true});}break;}
      case 'sessions':await writeQueue;sessionDialog();break;
      case 'switch-session':if(source)await openBook(source.id,id);break;
      case 'new-session':if(source)await openBook(source.id,'new');break;
      case 'finish-session':case 'reopen-session':if(source){const bookId=source.id;await change(st=>setSessionFinished(st,bookId,id,action==='finish-session'));const current=activeSession(state,bookId);$('#sessionButton').textContent=readLabel(current)+(current.completedAt?' · Finished':'')+' ▾';sessionDialog();}break;
      case 'studio-section':studio(id);break;
      case 'delete-design':await deleteStudioItem('design',id);break;
      case 'delete-set':await deleteStudioItem('set',id);break;
      case 'close-dialog':$('#dialog').close();break;
      case 'toggle-notes':$('#notesPanel').classList.toggle('open');break;
      case 'prev':await runReader(()=>reader.prev());break;
      case 'next':await runReader(()=>reader.next());break;
      case 'clear-selection':clearSelection();break;
      case 'annotate':if(selection)annotate();break;
      case 'react':if(selection)react();break;
      case 'page-note':if(reader)annotate(undefined,true);break;
      case 'bookmark':if(reader&&position){const anchor=position,sourceId=source.id,sessionId=activeSession(state,sourceId)?.id;await change(st=>st.annotations.push({id:uid(),sourceId,sessionId,kind:'bookmark',anchor,createdAt:now(),updatedAt:now()}));renderAnnotations();message('Bookmark saved.');}break;
      case 'jump':{const a=state.annotations.find(a=>a.id===id);if(a){$('#notesPanel').classList.remove('open');await runReader(()=>reader.jump(a.anchor,a.textSnippet));}break;}
      case 'edit-note':{const a=state.annotations.find(a=>a.id===id);if(a)a.kind==='reaction'?react(a):annotate(a);break;}
      case 'delete-note':if(confirm('Delete this annotation?')){await change(st=>removeAnnotation(st,id));renderAnnotations();message('Annotation deleted.');}break;
    }
  }catch(e){error(e);}
});
window.addEventListener('keydown',e=>{if(!reader||$('#dialog')?.open||/INPUT|SELECT|TEXTAREA|BUTTON/.test(e.target.tagName))return;if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();runReader(()=>e.key==='ArrowLeft'?reader.prev():reader.next());}});
(async()=>{try{store=await openStore();state=await store.read();library();}catch(e){shell('<main class="empty"><h1>Marginalia</h1><p>Local storage could not be opened. Check your browser storage permissions and reload.</p></main>');error(e);}})();
