import {attachmentOf} from './attachments.js';
import {runAutomaticRules} from './organization-rules.js';
import {groupOptions} from './organization-workspace.js';
import {matchesGroup,setEntityGroups} from './organization.js';
import {blockTypes,makeBlock,documentDraft,findDocuments,saveDocument,deleteDocument,restoreDocumentRevision} from './documents.js';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const stamp=v=>new Date(v).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
const label=t=>blockTypes.find(([k])=>k===t)?.[1];
export function mountDocuments(root,{getState,change,now,error,message,onExit,openThoughts,openConnections,initialDocId,getView,setView,openOrganization,openSearch,openAttachments,openGarden}){
  let draft=null,saved=null,baseline='',query='',writing=false,history=false;
  const list=root.querySelector('#documentList'),editor=root.querySelector('#documentEditor'),search=root.querySelector('#documentSearch');
  const dirty=()=>!!draft&&JSON.stringify(draft)!==baseline;
  const beforeUnload=e=>{if(dirty()||writing){e.preventDefault();e.returnValue='';}};
  window.addEventListener('beforeunload',beforeUnload);
  const allowLeave=()=>!writing&&(!dirty()||confirm('Discard unsaved document changes?'));
  function open(d,newDoc=false){
    draft=d||newDoc?documentDraft(d):null;saved=d||null;
    baseline=JSON.stringify(draft);history=false;draw();
    if(newDoc)editor.querySelector('[name=title]')?.focus();
  }
  function drawList(){
    const state=getState(),view=getView(),docs=findDocuments(state,query).filter(d=>matchesGroup(state,{kind:'document',id:d.id},view));
    root.querySelector('#documentGroup').innerHTML=groupOptions(state,view);
    list.innerHTML=docs.length?docs.map(d=>`<button class="doc-list-item ${draft?.id===d.id?'selected':''}" data-doc="open" data-id="${d.id}" aria-pressed="${draft?.id===d.id}"><strong>${esc(d.title)}</strong><small>${esc(d.blocks.find(b=>b.text?.trim())?.text.slice(0,100)||'Empty document')}</small><small>${esc(stamp(d.updatedAt))}</small></button>`).join(''):`<p class="doc-empty">${query?'No matching documents.':'No documents yet.'}</p>`;
  }
  function status(){
    const el=editor.querySelector('#documentStatus');if(el)el.textContent=dirty()?'Unsaved changes':saved?'Saved · '+stamp(saved.updatedAt):'New document';
    const b=editor.querySelector('[data-doc=save]');if(b)b.disabled=writing||(!dirty()&&!!saved);
  }
  const thoughtOf=b=>getState().thoughts?.find(t=>t.id===b.thoughtId);
  const thoughtOptions=id=>(getState().thoughts||[]).map(t=>`<option value="${t.id}" ${id===t.id?'selected':''}>${esc(t.title)}</option>`).join('');
  const thoughtContent=b=>{const t=thoughtOf(b);return `<div class="doc-thought"><label>Embedded thought<select data-doc-field="thoughtId" aria-label="Choose embedded thought">${thoughtOptions(b.thoughtId)}</select></label>${t?`<strong>${esc(t.title)}</strong><p>${esc(t.body)}</p><button class="link" data-doc="edit-thought" data-id="${t.id}">Edit thought ↗</button>`:'<p>Thought not found.</p>'}</div>`;};
  const attachmentContent=b=>{const a=attachmentOf(getState(),b.attachmentId);return `<div class="doc-thought"><label>Linked attachment<select data-doc-field="attachmentId" aria-label="Choose attachment">${(getState().attachments||[]).map(x=>`<option value="${x.id}" ${x.id===b.attachmentId?'selected':''}>${esc(x.title)}</option>`).join('')}</select></label>${a?`<strong>${esc(a.title)}</strong><small>${esc(a.filename)}</small><p>${esc(a.description)}</p><button class="link" data-doc="open-attachment" data-id="${a.id}">Open attachment ↗</button>`:'<p>Attachment not found.</p>'}</div>`;};
  function showAttachments(id){openAttachments(id,draw,()=>dirty()?draft.blocks.filter(b=>b.type==='attachment').map(b=>b.attachmentId):[]);}
  function showThoughts(id){openThoughts(id,draw,()=>{if(!allowLeave())return false;window.removeEventListener('beforeunload',beforeUnload);return true;});}
  function showNetwork(entity){openConnections(entity,draw,()=>{if(!allowLeave())return false;window.removeEventListener('beforeunload',beforeUnload);return true;});}
  function showOrganization(entity){openOrganization(entity,draw,()=>{if(!allowLeave())return false;window.removeEventListener('beforeunload',beforeUnload);return true;});}
  function draw(){
    drawList();
    if(!draft){editor.innerHTML='<div class="doc-welcome"><h2>Make room for an idea.</h2><p>Create a document for your thoughts, reflections or study notes.</p><button class="primary" data-doc="new">Create a document</button></div>';return;}
    editor.innerHTML=`<div class="doc-editor-toolbar"><span id="documentStatus" role="status"></span><div><button class="quiet" data-doc="document-organize" ${saved?'':'disabled'}>Organize</button><button class="quiet" data-doc="document-connections" ${saved?'':'disabled'}>Connections</button><button class="quiet" data-doc="history" ${saved?'':'disabled'} aria-expanded="${history}">History${saved?' ('+saved.revisions.length+')':''}</button><button class="quiet danger" data-doc="delete">Delete document</button><button class="primary" data-doc="save">Save document</button></div></div>
      <label class="sr-only" for="documentTitle">Document title</label><input id="documentTitle" name="title" maxlength="200" placeholder="Untitled document" value="${esc(draft.title)}">
      <div class="doc-blocks">${draft.blocks.map((b,i)=>`<article class="doc-block type-${b.type}" data-block="${b.id}"><div class="doc-block-tools"><label class="sr-only" for="kind-${b.id}">Block type ${i+1}</label><select id="kind-${b.id}" data-doc-field="type">${blockTypes.filter(([k])=>['thought','attachment'].includes(b.type)?k===b.type:!['thought','attachment'].includes(k)).map(([k,t])=>`<option value="${k}" ${k===b.type?'selected':''}>${t}</option>`).join('')}</select><div><button class="icon" data-doc="up" aria-label="Move block ${i+1} up" ${i===0?'disabled':''}>↑</button><button class="icon" data-doc="down" aria-label="Move block ${i+1} down" ${i===draft.blocks.length-1?'disabled':''}>↓</button><button class="icon danger" data-doc="remove-block" aria-label="Remove block ${i+1}">×</button></div></div><div class="doc-block-content">${b.type==='thought'?thoughtContent(b):b.type==='attachment'?attachmentContent(b):`${b.type==='check'?`<input type="checkbox" data-doc-field="checked" aria-label="Complete block ${i+1}" ${b.checked?'checked':''}>`:b.type==='bullet'?'<span aria-hidden="true">•</span>':''}<textarea data-doc-field="text" aria-label="${label(b.type)} block ${i+1}" maxlength="50000" rows="${b.type==='heading'||b.type==='check'?2:3}" placeholder="${b.type==='heading'?'Section heading':'Write something…'}">${esc(b.text)}</textarea>`}</div></article>`).join('')}</div>
      <div class="doc-add"><label for="addBlockType">Add block</label><select id="addBlockType">${blockTypes.map(([k,t])=>`<option value="${k}" ${(k==='thought'&&!getState().thoughts?.length||k==='attachment'&&!getState().attachments?.length)?'disabled':''}>${t}</option>`).join('')}</select><button class="quiet" data-doc="add">＋ Add block</button></div>
      ${history&&saved?`<section class="doc-history"><h2>Version history</h2><p>Each changed save keeps the previous version. Restoring also preserves the current version.</p>${saved.revisions.length?[...saved.revisions].reverse().map(r=>`<details><summary>${esc(stamp(r.savedAt))} · ${esc(r.title)}</summary><div class="doc-version-preview">${r.blocks.map(b=>`<p><small>${esc(label(b.type))}${b.type==='check'?(b.checked?' · Done':' · Open'):''}</small>\n${esc(b.type==='thought'?(thoughtOf(b)?.title||'')+' — '+(thoughtOf(b)?.body||''):b.type==='attachment'?attachmentOf(getState(),b.attachmentId)?.title:b.text)}</p>`).join('')}</div><button class="quiet" data-doc="restore-version" data-id="${r.id}">Restore this version</button></details>`).join(''):'<p>No previous versions yet.</p>'}</section>`:''}`;
    status();
  }
  async function persist(action){
    if(writing)return;writing=true;root.inert=true;status();
    try{await action();}catch(e){error(e);}finally{writing=false;root.inert=false;status();}
  }
  search.oninput=()=>{query=search.value;drawList();};
  root.querySelector("#documentGroup").onchange=e=>{setView(e.target.value);drawList();};
  root.addEventListener('input',e=>{
    if(!draft||writing)return;
    const t=e.target,block=draft.blocks.find(b=>b.id===t.closest('[data-block]')?.dataset.block);
    if(t.name==='title')draft.title=t.value;
    else if(block&&t.dataset.docField==='text')block.text=t.value;
    else if(block&&t.dataset.docField==='checked')block.checked=t.checked;
    status();
  });
  root.addEventListener('change',e=>{
    if(!draft||writing||!['type','thoughtId','attachmentId'].includes(e.target.dataset.docField))return;
    const b=draft.blocks.find(b=>b.id===e.target.closest('[data-block]')?.dataset.block);if(!b)return;
    if(e.target.dataset.docField==='attachmentId'){b.attachmentId=e.target.value;draw();return;}
    if(e.target.dataset.docField==='thoughtId'){b.thoughtId=e.target.value;draw();return;}
    b.type=e.target.value;if(b.type==='check')b.checked=false;else delete b.checked;draw();
  });
  root.addEventListener('click',async e=>{
    const btn=e.target.closest('[data-doc]');if(!btn||writing)return;
    const a=btn.dataset.doc,id=btn.dataset.id;
    if(a==='exit'){if(allowLeave()){window.removeEventListener('beforeunload',beforeUnload);onExit();}return;}
    if(a==='attachments'||a==='open-attachment'){showAttachments(id);return;}
    if(a==='thoughts'){showThoughts();return;}
    if(a==='garden'){openGarden(draw,()=>{if(!allowLeave())return false;window.removeEventListener('beforeunload',beforeUnload);return true;});return;}
    if(a==='global-search'){openSearch(draw,()=>{if(!allowLeave())return false;window.removeEventListener('beforeunload',beforeUnload);return true;},()=>dirty()?draft.blocks.filter(b=>b.type==='attachment').map(b=>b.attachmentId):[]);return;}
    if(a==='organize'){showOrganization();return;}
    if(a==='document-organize'&&saved){showOrganization({kind:'document',id:saved.id});return;}
    if(a==='connections'){showNetwork();return;}
    if(a==='document-connections'&&saved){showNetwork({kind:'document',id:saved.id});return;}
    if(a==='edit-thought'){showThoughts(id);return;}
    if(a==='new'){if(allowLeave())open(null,true);return;}
    if(a==='open'){if(draft?.id!==id&&allowLeave())open(getState().documents?.find(d=>d.id===id));return;}
    if(!draft)return;
    if(a==='save'){
      if(!draft.title.trim()){error(Error('Enter a document title.'));editor.querySelector('[name=title]').focus();return;}
      await persist(async()=>{let result;await change(s=>{result=saveDocument(s,draft,saved?.updatedAt??null,now());const group=getView();if(!saved&&group&&s.groups?.some(g=>g.id===group))setEntityGroups(s,{kind:'document',id:result.id},[group],[],now());runAutomaticRules(s,[{kind:'document',id:result.id}],now());});open(result);message('Document saved.');});return;
    }
    if(a==='delete'){if(!confirm(saved?'Permanently delete this document and its version history?':'Discard this new document?'))return;
      if(!saved){open(null);return;}
      await persist(async()=>{await change(s=>deleteDocument(s,saved.id,saved.updatedAt));open(null);message('Document deleted.');});return;}
    if(a==='history'){history=!history;draw();return;}
    if(a==='restore-version'){if(dirty()){error(Error('Save or discard your unsaved changes before restoring.'));return;}
      if(!confirm('Restore this version? Your current saved version will remain in history.'))return;
      await persist(async()=>{let result;await change(s=>{result=restoreDocumentRevision(s,saved.id,id,saved.updatedAt,now());runAutomaticRules(s,[{kind:"document",id:result.id}],now());});open(result);message('Version restored.');});return;}
    if(a==='add'){const type=editor.querySelector('#addBlockType').value,b=makeBlock(type,type==='attachment'?getState().attachments?.[0]?.id:getState().thoughts?.[0]?.id);if(type==='thought'&&!b.thoughtId||type==='attachment'&&!b.attachmentId)return;draft.blocks.push(b);draw();editor.querySelector(`[data-block="${b.id}"] ${type==='thought'?'[data-doc-field=thoughtId]':type==='attachment'?'[data-doc-field=attachmentId]':'textarea'}`)?.focus();return;}
    const i=draft.blocks.findIndex(b=>b.id===btn.closest('[data-block]')?.dataset.block);if(i<0)return;
    if(a==='remove-block')draft.blocks.splice(i,1);
    else if(a==='up'&&i>0)[draft.blocks[i-1],draft.blocks[i]]=[draft.blocks[i],draft.blocks[i-1]];
    else if(a==='down'&&i<draft.blocks.length-1)[draft.blocks[i+1],draft.blocks[i]]=[draft.blocks[i],draft.blocks[i+1]];
    else return;
    draw();
  });
  if(initialDocId)open(getState().documents?.find(d=>d.id===initialDocId));else draw();
}
