import {attachmentOf} from './attachments.js';
import {runAutomaticRules} from './organization-rules.js';
import {groupOptions} from './organization-workspace.js';
import {matchesGroup,setEntityGroups} from './organization.js';
import {findThoughts,saveThought,deleteThought,restoreThoughtRevision} from './thoughts.js';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const stamp=v=>new Date(v).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
const key=r=>r.sourceId+':'+(r.annotationId||'');
export function showThoughts({getState,change,now,error,message,dialog,jump,openConnections,openOrganization,getView,setView,openAttachments,onChanged=()=>{}},options={}){
  let query='',draft=null,saved=null,d,baseline='',writing=false;
  const changed=()=>JSON.stringify(draft)!==baseline;
  const refs=()=>getState().sources.flatMap(s=>[{sourceId:s.id},...getState().annotations.filter(a=>a.sourceId===s.id).map(a=>({sourceId:s.id,annotationId:a.id}))]);
  const refLabel=r=>{const s=getState().sources.find(s=>s.id===r.sourceId),a=getState().annotations.find(a=>a.id===r.annotationId),read=getState().readingSessions?.find(x=>x.id===a?.sessionId);return a?s.title+(read?' · Read '+read.number:'')+' · '+(a.anchor.format==='pdf'?'Page '+a.anchor.page:a.kind)+' · '+(a.textSnippet||a.body||'Saved location').slice(0,100):s.title+' · Book';};
  function open(t,ref){
    saved=t||null;draft=t?{id:t.id,title:t.title,body:t.body,sources:structuredClone(t.sources),attachmentIds:[...(t.attachmentIds||[])]}:{id:crypto.randomUUID(),title:'',body:'',sources:ref?[ref]:[],attachmentIds:[]};baseline=JSON.stringify(draft);editor();
  }
  function leave(){return !writing&&(!draft||!changed()||confirm('Discard unsaved thought changes?'));}
  function list(){
    draft=null;saved=null;d=dialog('Thoughts',`<div class="thought-toolbar"><select id="thoughtGroup" aria-label="Space or group">${groupOptions(getState(),getView())}</select><input type="search" aria-label="Search thoughts" placeholder="Search thoughts…" value="${esc(query)}"><button class="primary" data-thought="new">＋ New thought</button></div><div class="thought-list"></div>`);
    const render=()=>{d.querySelector('.thought-list').innerHTML=findThoughts(getState(),query).filter(t=>matchesGroup(getState(),{kind:"thought",id:t.id},getView())).map(t=>`<button class="doc-list-item" data-thought="open" data-id="${t.id}"><strong>${esc(t.title)}</strong><small>${esc(t.body.slice(0,150))}</small><small>${t.sources.length} source links · ${stamp(t.updatedAt)}</small></button>`).join('')||'<p>No matching thoughts yet.</p>';};
    d.querySelector('input').oninput=e=>{query=e.target.value;render();};d.querySelector('#thoughtGroup').onchange=e=>{setView(e.target.value);onChanged();render();};render();
    d.onclick=e=>{const b=e.target.closest('[data-thought]');if(!b)return;if(b.dataset.thought==='new')open(null);else if(b.dataset.thought==='open')open(getState().thoughts.find(t=>t.id===b.dataset.id));};
    d.oncancel=null;
  }
  function editor(){
    const available=refs(),selected=new Set(draft.sources.map(key));
    d=dialog(saved?'Edit thought':'New thought',`<form id="thoughtForm"><label>Title<input name="title" maxlength="200" required value="${esc(draft.title)}"></label><label>Your thought<textarea name="body" rows="5" required maxlength="50000">${esc(draft.body)}</textarea></label><fieldset class="thought-links"><legend>Linked sources</legend><p>Choose books or saved passages. Linked text stays separate from your own thought.</p>${draft.sources.map(r=>`<div class="thought-source"><span>${esc(refLabel(r))}</span><button type="button" class="link danger" data-thought="unlink" data-id="${key(r)}">Unlink</button></div>`).join('')}<label>Add source<select name="source"><option value="">Choose a source…</option>${available.filter(r=>!selected.has(key(r))).map(r=>`<option value="${key(r)}">${esc(refLabel(r))}</option>`).join('')}</select></label><button type="button" class="quiet" data-thought="link">Link source</button></fieldset><fieldset class="thought-links"><legend>Attachments</legend>${draft.attachmentIds.map(id=>{const a=attachmentOf(getState(),id);return `<div class="thought-source"><button type="button" class="link" data-thought="preview-attachment" data-id="${id}">${esc(a?.title||'Missing attachment')} ↗</button><button type="button" class="link danger" data-thought="unlink-attachment" data-id="${id}">Unlink</button></div>`;}).join('')}<label>Add attachment<select name="attachment"><option value="">Choose an attachment…</option>${(getState().attachments||[]).filter(a=>!draft.attachmentIds.includes(a.id)).map(a=>`<option value="${a.id}">${esc(a.title)}</option>`).join('')}</select></label><button type="button" class="quiet" data-thought="link-attachment">Link attachment</button> <button type="button" class="quiet" data-thought="manage-attachments">Manage attachments</button></fieldset><div class="dialog-actions"><button type="button" class="quiet" data-thought="back">All thoughts</button>${saved?'<button type="button" class="quiet" data-thought="organize">Organize</button><button type="button" class="quiet" data-thought="connections">Connections</button><button type="button" class="link danger" data-thought="delete">Delete thought</button>':''}<button type="submit" class="primary">Save thought</button></div></form>${saved?`<section class="thought-saved-links">${saved.sources.map(r=>`<button class="link" data-thought="jump" data-id="${key(r)}">Open ${esc(refLabel(r))} ↗</button>`).join('')}</section><section class="doc-history"><h3>Version history</h3><p>Previous wording is preserved. Source and attachment links remain current when restoring a version.</p>${[...saved.revisions].reverse().map(r=>`<details><summary>${esc(stamp(r.savedAt))} · ${esc(r.title)}</summary><p class="thought-version">${esc(r.body)}</p><button class="quiet" data-thought="restore" data-id="${r.id}">Restore thought version</button></details>`).join('')||'<p>No previous versions yet.</p>'}</section>`:''}`);
    const f=d.querySelector('form');
    f.oninput=()=>{draft.title=f.elements.title.value;draft.body=f.elements.body.value;};
    const close=d.querySelector('[data-action=close-dialog]');close.removeAttribute('data-action');close.onclick=()=>{if(leave())d.close();};
    d.oncancel=e=>{if(!leave())e.preventDefault();};
    const persist=async(fn)=>{if(writing)return;writing=true;d.inert=true;try{await fn();}catch(e){error(e);}finally{writing=false;d.inert=false;}};
    f.onsubmit=async e=>{e.preventDefault();await persist(async()=>{let t;await change(s=>{t=saveThought(s,draft,saved?.updatedAt??null,now());const group=getView();if(!saved&&group&&s.groups?.some(g=>g.id===group))setEntityGroups(s,{kind:'thought',id:t.id},[group],[],now());runAutomaticRules(s,[{kind:'thought',id:t.id}],now());});onChanged();open(t);message('Thought saved.');});};
    d.onclick=async e=>{const b=e.target.closest('[data-thought]');if(!b||writing)return;const a=b.dataset.thought,id=b.dataset.id;
      if(a==='manage-attachments'||a==='preview-attachment'){openAttachments(id,editor,()=>changed()?draft.attachmentIds:[]);return;}
      if(a==='link-attachment'){const value=f.elements.attachment.value;if(attachmentOf(getState(),value)&&!draft.attachmentIds.includes(value)){draft.attachmentIds.push(value);editor();}return;}
      if(a==='unlink-attachment'){draft.attachmentIds=draft.attachmentIds.filter(x=>x!==id);editor();return;}
      if(a==='link'){const r=available.find(r=>key(r)===f.elements.source.value);if(r&&!selected.has(key(r))){draft.sources.push(r);editor();}return;}
      if(a==='unlink'){draft.sources=draft.sources.filter(r=>key(r)!==id);editor();return;}
      if(a==='organize'){if(leave())openOrganization({kind:'thought',id:saved.id});return;}
      if(a==='connections'){if(leave())openConnections(saved.id);return;}
      if(a==='back'){if(leave())list();return;}
      if(a==='delete'&&confirm('Permanently delete this thought and its version history?'))await persist(async()=>{await change(s=>deleteThought(s,saved.id,saved.updatedAt));onChanged();list();message('Thought deleted.');});
      if(a==='restore'){if(changed()){error(Error('Save or discard unsaved changes first.'));return;}if(confirm('Restore previous wording? Current wording will remain in history.'))await persist(async()=>{let t;await change(s=>{t=restoreThoughtRevision(s,saved.id,id,saved.updatedAt,now());runAutomaticRules(s,[{kind:"thought",id:t.id}],now());});onChanged();open(t);message('Thought version restored.');});}
      if(a==='jump'&&leave()){const r=saved.sources.find(r=>key(r)===id);if(r){d.close();await jump(r);}}
    };
  }
  if(options.thoughtId){const t=getState().thoughts?.find(t=>t.id===options.thoughtId);if(t)open(t);else list();}
  else if(options.ref)open(null,options.ref);
  else list();
}
