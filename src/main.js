import './style.css';
import {openStore,now,uid,detectBook,fingerprint,addSource,removeSource,saveProgress,exportBackup,readBackup,mergeBackup} from './store.js';
import {inspectBook,createEpubReader,createPdfReader} from './readers.js';

const app=document.querySelector('#app');
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=x=>x?new Date(x).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):'Not opened';
const $=sel=>document.querySelector(sel);
let noticeTimer;
let store,state,reader,source,position,selection,epoch=0,search='',filter='all',writeQueue=Promise.resolve(),busy=false,settings={theme:'warm',font:110};
try{const s=JSON.parse(localStorage.getItem('marginalia.reader')||'{}');if(['warm','light','dark'].includes(s.theme))settings.theme=s.theme;if(Number.isFinite(s.font)&&s.font>=80&&s.font<=200)settings.font=s.font;}catch{}
function prefs(){try{localStorage.setItem('marginalia.reader',JSON.stringify(settings));}catch{}}
function message(text,error=false){
  const area=$('#dialog')?.open?$('#dialogNotice'):$('#notice');if(!area)return;area.textContent=text;area.classList.toggle('error',error);area.hidden=!text;clearTimeout(noticeTimer);if(!error&&text&&!text.endsWith('…'))noticeTimer=setTimeout(()=>{if(area.isConnected)area.hidden=true;},4200);
}
function error(e){message(e?.name==='QuotaExceededError'?'Device storage is full. Free space or export a backup before removing books.':e?.message||String(e),true);}
function change(fn){
  const work=writeQueue.then(async()=>{state=await store.change(fn);return state;});
  writeQueue=work.catch(error);return work;
}
async function task(fn,label){
  if(busy)return;busy=true;message(label);document.documentElement.classList.add('busy');
  try{await fn();}catch(e){error(e);}finally{busy=false;document.documentElement.classList.remove('busy');}
}
function shell(content){
  app.innerHTML=content+'<div id="notice" role="status" aria-live="polite" hidden></div><dialog id="dialog"></dialog><input type="file" id="bookInput" accept=".epub,.pdf,application/pdf,application/epub+zip" hidden><input type="file" id="restoreInput" accept=".zip,application/zip" hidden>';
  $('#bookInput').addEventListener('change',e=>{const f=e.target.files[0];e.target.value='';if(f)importBook(f);});
  $('#restoreInput').addEventListener('change',e=>{const f=e.target.files[0];e.target.value='';if(f)restore(f);});
}
function brand(){return '<span class="brand-mark" aria-hidden="true">m.</span><span class="wordmark">Marginalia</span>';}
function library(){
  source=null;selection=null;position=null;
  shell(`<header class="topbar"><a class="brand" href="#library">${brand()}</a><div class="top-actions"><button data-action="categories" class="quiet">Tab categories</button><button data-action="backup" class="quiet">Backup</button><button data-action="import" class="primary">＋ Import book</button></div></header>
  <main class="library"><section class="library-intro"><div><p class="eyebrow">YOUR PERSONAL LIBRARY</p><h1>A place for your thoughts.</h1><p>Read, mark the moments that matter, and return to them anytime.</p></div><div class="library-count"><strong>${state.sources.length}</strong><span> ${state.sources.length===1?'book':'books'} in your library</span></div></section>
  <section id="continue"></section>
  <section class="collection"><div class="collection-head"><h2>All books</h2><div class="filters"><label class="sr-only" for="search">Search titles</label><input id="search" type="search" placeholder="Search titles…" value="${esc(search)}"><select id="format" aria-label="Filter format"><option value="all">All formats</option><option value="epub">EPUB</option><option value="pdf">PDF</option></select></div></div><div id="books" class="books"></div></section>
  <footer class="privacy"><span>◈</span> Your books and notes stay on this device. Browser data can be cleared or evicted and does not sync. <button data-action="backup" class="link">Keep a backup.</button></footer></main>`);
  $('#format').value=filter;$('#format').onchange=e=>{filter=e.target.value;renderBooks();};$('#search').oninput=e=>{search=e.target.value;renderBooks();};renderBooks();
}
function progressOf(id){return state.progress.find(p=>p.sourceId===id);}
function cover(s){if(s.cover)return `<div class="book-cover real-cover"><img src="${esc(s.cover)}" alt=""><span class="cover-type">${s.kind.toUpperCase()}</span></div>`;return `<div class="book-cover ${s.kind}"><span class="cover-type">${s.kind.toUpperCase()}</span><strong>${esc(s.title)}</strong><small>${esc(s.author||'Marginalia')}</small><i aria-hidden="true">✦</i></div>`;}
function renderBooks(){
  $('.library-count').innerHTML='<strong>'+state.sources.length+'</strong><span> '+(state.sources.length===1?'book':'books')+' in your library</span>';
  const recent=[...state.sources].sort((a,b)=>(b.lastOpened||'').localeCompare(a.lastOpened||'')).find(s=>s.lastOpened);
  $('#continue').innerHTML=recent?`<div class="continue-card"><div class="mini-cover">${cover(recent)}</div><div class="continue-text"><p class="eyebrow">CONTINUE READING</p><h2>${esc(recent.title)}</h2><p>${progressOf(recent.id)?.percent!=null?progressOf(recent.id).percent+'% read':'Pick up where you left off'}</p></div><button class="primary" data-action="open" data-id="${recent.id}">Resume reading →</button></div>`:'';
  const list=state.sources.filter(s=>s.title.toLowerCase().includes(search.toLowerCase())&&(filter==='all'||s.kind===filter));
  $('#books').innerHTML=list.length?list.map(s=>{const p=progressOf(s.id);return `<article class="book-card"><button class="cover-button" data-action="open" data-id="${s.id}" aria-label="Read ${esc(s.title)}">${cover(s)}</button><div class="book-info"><button class="book-title" data-action="open" data-id="${s.id}">${esc(s.title)}</button><p>${esc(s.author||s.kind.toUpperCase())}</p><div class="book-progress"><span style="width:${p?.percent||0}%"></span></div><div class="book-meta"><span>${p?.percent!=null?p.percent+'% read':p?'In progress':'Unread'}</span><button class="link danger" data-action="remove" data-id="${s.id}" aria-label="Remove ${esc(s.title)}">Remove</button></div><small>Last opened: ${date(s.lastOpened)}</small></div></article>`;}).join(''):`<div class="empty"><div class="empty-book" aria-hidden="true">▤</div><h3>${state.sources.length?'No matching books':'Your first chapter starts here.'}</h3><p>${state.sources.length?'Try another search or format.':'Import a DRM-free EPUB or PDF from your device.'}</p>${state.sources.length?'':'<button class="primary" data-action="import">Import a book</button>'}</div>`;
}
async function importBook(file){
  await task(async()=>{
    const kind=await detectBook(file,file.name), fp=await fingerprint(file);
    if(state.sources.some(s=>s.fileFingerprint===fp))throw Error('This book is already in your library.');
    const metadata=await inspectBook(file,kind);
    const s={id:uid(),kind,title:metadata.title||file.name.replace(/\.[^.]+$/,''),filename:file.name,fileFingerprint:fp,createdAt:now(),updatedAt:now()};
    if(metadata.author)s.author=metadata.author;if(metadata.cover)s.cover=metadata.cover;
    await change((st,files)=>addSource(st,files,s,file));renderBooks();message('Book added to your library.');
  },'Checking and importing your book…');
}
function dialog(title,content){
  const d=$('#dialog');if(d.open)d.close();
  d.innerHTML=`<div class="dialog-head"><h2>${esc(title)}</h2><button class="icon" data-action="close-dialog" aria-label="Close dialog">×</button></div><div id="dialogNotice" role="status" hidden></div>${content}`;d.showModal();return d;
}
function categories(){
  const rows=state.tabCategories.map(c=>`<form class="category-row" data-category="${c.id}"><input aria-label="Category name" name="name" required maxlength="80" value="${esc(c.name)}"><input type="color" aria-label="Category color" name="color" value="${c.color}"><input aria-label="Category group" name="scope" placeholder="Group" maxlength="80" value="${esc(c.scope)}"><button type="submit" class="quiet">Save</button></form>`).join('');
  const d=dialog('Tab categories',`<p>Reusable categories keep their meaning when you change colors. Changes apply to existing tabs.</p><div class="category-list">${rows||'<p>No categories yet.</p>'}</div><h3>New category</h3><form id="new-category" class="category-row"><input required name="name" aria-label="New category name" placeholder="Name" maxlength="80"><input type="color" name="color" aria-label="New category color" value="#b96a82"><input name="scope" aria-label="New category group" placeholder="Group" maxlength="80"><button type="submit" class="primary">Add</button></form>`);
  d.querySelectorAll('form').forEach(f=>f.onsubmit=async e=>{
    e.preventDefault();const values=new FormData(f);const name=values.get('name').trim();if(!name)return;
    try{await change(st=>{const c=st.tabCategories.find(c=>c.id===f.dataset.category);const fields={name,color:values.get('color'),scope:values.get('scope').trim()};if(c)Object.assign(c,fields);else st.tabCategories.push({id:uid(),createdAt:now(),...fields});});if(source)renderAnnotations();categories();message('Category saved.');}catch(e){error(e);}
  });
}
function backupDialog(){
  dialog('Your data, yours to keep',`<p>Download a ZIP containing your books, reading positions, notes, tabs and categories. Store it somewhere safe.</p><p>Restoring adds books without overwriting existing data. Duplicate books or conflicting categories cause the entire restore to stop. Use an empty library to restore a complete backup.</p><div class="dialog-actions"><button data-action="restore" class="quiet">Restore ZIP</button><button data-action="export" class="primary">Export full backup</button></div>`);
}
async function restore(file){
  await task(async()=>{const backup=await readBackup(file);await change((st,files)=>mergeBackup(st,files,backup));library();message('Backup restored: '+backup.data.sources.length+' books, '+backup.data.annotations.length+' annotations.');},'Validating backup and restoring…');
}
async function download(){
  $('#dialog').close();
  await task(async()=>{await writeQueue;const blob=await exportBackup(store);const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='marginalia-backup-'+now().slice(0,10)+'.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);message('Backup prepared. Keep the ZIP in a safe place.');},'Preparing your backup…');
}
async function openBook(id){
  if(busy)return;
  const s=state.sources.find(s=>s.id===id);if(!s)return;
  const token=++epoch;reader?.destroy();reader=null;source=s;position=progressOf(id)?.location;selection=null;let currentChapter;
  shell(`<header class="topbar reader-top"><button data-action="library" class="quiet">← <span>Library</span></button><div class="reader-title"><strong>${esc(s.title)}</strong><small>${esc(s.author||s.kind.toUpperCase())}</small></div><button data-action="toggle-notes" class="quiet">Annotations <span id="noteCount">0</span></button></header>
  <main class="reading-layout"><section class="reading-main"><div class="reader-tools">${s.kind==='epub'?'<label>Font <select id="font"><option value="80">80%</option><option value="100">100%</option><option value="110">110%</option><option value="125">125%</option><option value="150">150%</option><option value="175">175%</option><option value="200">200%</option></select></label><label>Theme <select id="theme"><option value="warm">Warm</option><option value="light">Light</option><option value="dark">Dark</option></select></label><select id="chapters" aria-label="Chapters" hidden></select>':'<label>Zoom <select id="zoom"><option value="0">Fit width</option><option value=".75">75%</option><option value="1">100%</option><option value="1.25">125%</option><option value="1.5">150%</option><option value="2">200%</option></select></label><button data-action="page-note" class="quiet">＋ Page note / tab</button>'}<button data-action="bookmark" class="quiet" title="Bookmark current location">☆ Bookmark</button></div>
  <div class="reader-stage ${s.kind}" id="stage"><div class="loading" id="readerLoading">Opening your book…</div><div id="readerHost" data-theme="${settings.theme}"></div></div>
  <div class="reader-footer"><div id="selection" class="selection-bar" hidden><span id="selectionText"></span><button data-action="annotate" class="primary">Annotate selection</button><button class="icon" data-action="clear-selection" aria-label="Clear selection">×</button></div>
  <div class="reader-nav"><button data-action="prev" class="quiet" disabled>← Previous</button><div class="position"><span id="position">Opening…</span>${s.kind==='pdf'?'<form id="page-form" hidden><input id="page-number" type="number" min="1" aria-label="Go to page" required><button class="quiet">Go</button></form>':'<input id="epub-progress" type="range" min="0" max="100" value="0" aria-label="Jump to reading percentage" disabled>'}</div><button data-action="next" class="quiet" disabled>Next →</button></div></div></section>
  <aside class="notes-panel" id="notesPanel"><div class="notes-head"><div><p class="eyebrow">MARGINS</p><h2>Annotations</h2></div><button data-action="toggle-notes" class="icon close-notes" aria-label="Close annotations">×</button></div><p class="notes-hint">${s.kind==='epub'?'Select a passage to highlight, tab or comment.':'Select text to highlight, tab or comment. Page notes also work without selectable text.'}</p><button class="link" data-action="categories">Manage tab categories</button><div id="notesList"></div></aside></main>`);
  if(s.kind==='epub'){
    $('#font').value=String(settings.font);$('#theme').value=settings.theme;
    $('#font').onchange=e=>{settings.font=Number(e.target.value);prefs();reader?.font(settings.font);};
    $('#theme').onchange=e=>{settings.theme=e.target.value;prefs();$('#readerHost').dataset.theme=settings.theme;reader?.theme(settings.theme);};
    $('#chapters').onchange=e=>{if(e.target.value)runReader(()=>reader.jump({target:e.target.value}));};
    $('#epub-progress').onchange=e=>runReader(()=>reader.jumpPercent(Number(e.target.value)));
  }else{
    $('#zoom').onchange=e=>runReader(()=>reader.zoom(Number(e.target.value)));
    $('#page-form').onsubmit=e=>{e.preventDefault();runReader(()=>reader.jump({page:Number($('#page-number').value)}));};
  }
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
    change(st=>saveProgress(st,id,loc,percent)).catch(()=>{});
  };
  try{
    const blob=await store.file(id);if(!blob)throw Error('Book file is missing. Restore it from a backup.');
    const options={blob,host:$('#readerHost'),initial:position,onPosition,onError:e=>{if(token===epoch)error(e);},onAnnotation:()=>{if(token===epoch)$('#notesPanel').classList.add('open');},theme:settings.theme,fontSize:settings.font,onSelectionCleared:()=>{if(token===epoch)clearSelection(false);},onTextAvailability:available=>{if(token===epoch)$('.notes-hint').textContent=available?'Select text to highlight, tab or comment. Page notes are also available.':'No selectable text on this page. Use a page note or tab.';},onSelection:(anchor,text)=>{
      if(token!==epoch)return;selection={anchor,text};$('#selectionText').textContent=text;$('#selection').hidden=false;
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
const labels={highlight:'Highlight',comment:'Comment',tab:'Tab',bookmark:'Bookmark',pageNote:'Page note'};
function renderAnnotations(){
  if(!source||!$('#notesList'))return;
  const items=state.annotations.filter(a=>a.sourceId===source.id);
  $('#noteCount').textContent=items.length;
  const category=id=>state.tabCategories.find(c=>c.id===id);
  $('#notesList').innerHTML=items.length?items.map(a=>`<article class="annotation" style="--annotation-color:${category(a.categoryId)?.color||'#b9a29a'}"><div class="annotation-kind"><span>${esc(category(a.categoryId)?.name||labels[a.kind])}</span><small>${a.anchor.format==='pdf'?'Page '+a.anchor.page:date(a.createdAt)}</small></div><button class="annotation-jump" data-action="jump" data-id="${a.id}">${a.textSnippet?'<q>'+esc(a.textSnippet)+'</q>':esc(a.kind==='bookmark'?'Saved location':a.body||'Jump to location')}</button>${a.body&&a.textSnippet?'<p>'+esc(a.body)+'</p>':''}<div class="annotation-actions"><button class="link" data-action="jump" data-id="${a.id}">Go to location</button>${['comment','pageNote','tab'].includes(a.kind)?`<button class="link" data-action="edit-note" data-id="${a.id}">Edit</button>`:''}<button class="link danger" data-action="delete-note" data-id="${a.id}">Delete</button></div></article>`).join(''):'<div class="notes-empty">No annotations yet. Keep something worth remembering.</div>';
  reader?.annotations(items,state.tabCategories);
}
function annotate(existing,forcePage=false){
  if(!source||!position)return;
  const selected=forcePage?null:selection;
  const anchor=existing?.anchor||selected?.anchor||position, text=existing?existing.textSnippet:selected?.text;
  const kinds=existing?[existing.kind]:source.kind==='epub'||anchor.version===2?['highlight','tab','comment']:['pageNote','tab'];
  const options=state.tabCategories.map(c=>`<option value="${c.id}" ${existing?.categoryId===c.id?'selected':''}>${esc(c.scope?c.scope+' · ':'')}${esc(c.name)}</option>`).join('');
  const d=dialog(existing?'Edit annotation':'Add annotation',`${text?'<blockquote>'+esc(text)+'</blockquote>':'<p>Page '+anchor.page+'</p>'}<form id="annotationForm"><label>Type<select name="kind">${kinds.map(k=>`<option value="${k}">${labels[k]}</option>`).join('')}</select></label><label id="categoryField">Tab category<select name="category">${options}</select></label><label id="bodyField">Your note<textarea name="body" rows="4" placeholder="What are you thinking?">${esc(existing?.body)}</textarea></label><div class="dialog-actions"><button class="primary" type="submit">Save annotation</button></div></form>`);
  const f=d.querySelector('form'), sync=()=>{const k=f.elements.kind.value;$('#categoryField').hidden=k!=='tab';$('#bodyField').hidden=k==='highlight';f.elements.body.required=['comment','pageNote'].includes(k);f.elements.category.required=k==='tab';};
  f.elements.kind.onchange=sync;sync();
  f.onsubmit=async e=>{e.preventDefault();const values=new FormData(f),kind=values.get('kind'),body=values.get('body').trim(),categoryId=values.get('category'),id=source.id;if(kind==='tab'&&!categoryId){error(Error('Create a tab category first.'));return;}
    try{await change(st=>{
      if(!st.sources.some(s=>s.id===id))throw Error('Book no longer exists.');
      const a={id:existing?.id||uid(),sourceId:id,kind,anchor,createdAt:existing?.createdAt||now(),updatedAt:now()};
      if(text)a.textSnippet=text;if(body&&kind!=='highlight')a.body=body;if(kind==='tab')a.categoryId=categoryId;
      if(existing){const index=st.annotations.findIndex(a=>a.id===existing.id);if(index<0)throw Error('Annotation no longer exists.');st.annotations[index]=a;}else st.annotations.push(a);
    });d.close();clearSelection();renderAnnotations();message('Annotation saved.');}catch(e){error(e);}
  };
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
      case 'remove':{const s=state.sources.find(x=>x.id===id);if(s&&confirm('Remove "'+s.title+'"? Its local book file, reading progress and ALL annotations will be permanently deleted. Export a backup first if you want to keep them.')){await change((st,files)=>removeSource(st,files,id));renderBooks();message('Book removed.');}break;}
      case 'backup':backupDialog();break;
      case 'restore':$('#dialog').close();$('#restoreInput').click();break;
      case 'export':await download();break;
      case 'categories':categories();break;
      case 'close-dialog':$('#dialog').close();break;
      case 'toggle-notes':$('#notesPanel').classList.toggle('open');break;
      case 'prev':await runReader(()=>reader.prev());break;
      case 'next':await runReader(()=>reader.next());break;
      case 'clear-selection':clearSelection();break;
      case 'annotate':if(selection)annotate();break;
      case 'page-note':if(reader)annotate(undefined,true);break;
      case 'bookmark':if(reader&&position){const anchor=position,sourceId=source.id;await change(st=>st.annotations.push({id:uid(),sourceId,kind:'bookmark',anchor,createdAt:now(),updatedAt:now()}));renderAnnotations();message('Bookmark saved.');}break;
      case 'jump':{const a=state.annotations.find(a=>a.id===id);if(a){$('#notesPanel').classList.remove('open');await runReader(()=>reader.jump(a.anchor,a.textSnippet));}break;}
      case 'edit-note':{const a=state.annotations.find(a=>a.id===id);if(a)annotate(a);break;}
      case 'delete-note':if(confirm('Delete this annotation?')){await change(st=>{st.annotations=st.annotations.filter(a=>a.id!==id);});renderAnnotations();message('Annotation deleted.');}break;
    }
  }catch(e){error(e);}
});
window.addEventListener('keydown',e=>{if(!reader||$('#dialog')?.open||/INPUT|SELECT|TEXTAREA|BUTTON/.test(e.target.tagName))return;if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();runReader(()=>e.key==='ArrowLeft'?reader.prev():reader.next());}});
(async()=>{try{store=await openStore();state=await store.read();library();}catch(e){shell('<main class="empty"><h1>Marginalia</h1><p>Local storage could not be opened. Check your browser storage permissions and reload.</p></main>');error(e);}})();
