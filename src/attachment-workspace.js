import {attachmentOf,attachmentText,attachmentKindLabel,attachmentMime,detectAttachment,addAttachment,updateAttachment,removeAttachment,attachmentReferences} from './attachments.js';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const size=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(1)+' MB';
export function showAttachments({getState,change,now,error,message,dialog,readFile,fingerprint,onChanged=()=>{},onReturn,protectedIds=()=>[]},initialId){
  let d,selected=initialId,query='',writing=false,previewUrl,version=0,dirty=()=>false;
  function release(){version++;if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=null;}
  function leave(){return !writing&&(!dirty()||confirm('Discard unsaved attachment details?'));}
  function exit(){if(!leave())return;release();if(onReturn)onReturn();else d.close();}
  function prepare(title,html){
    release();d=dialog(title,html);const close=d.querySelector('[data-action=close-dialog]');close.removeAttribute('data-action');close.onclick=exit;
    d.oncancel=e=>{e.preventDefault();exit();};
  }
  async function persist(fn){if(writing)return;writing=true;d.inert=true;try{await fn();}catch(e){error(e);}finally{writing=false;d.inert=false;}}
  function list(){
    selected=null;dirty=()=>false;
    prepare('Attachments',`<div class="thought-toolbar"><input type="search" aria-label="Search attachments" placeholder="Search attachments…" value="${esc(query)}"><label class="quiet attachment-import">Import attachment<input id="attachmentInput" type="file" accept=".png,.jpg,.jpeg,.webp,.pdf"></label></div><p>Import handwritten notes, scans or other references (PNG, JPEG, WebP or PDF, up to 25 MB each). Originals stay on this device.</p><div class="thought-list" id="attachmentList"></div>${onReturn?'<button class="quiet" id="attachmentBack">Back to thought</button>':''}`);
    const render=()=>{const terms=query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);d.querySelector('#attachmentList').innerHTML=[...(getState().attachments||[])].filter(a=>terms.every(t=>attachmentText(getState(),a.id).toLocaleLowerCase().includes(t))).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).map(a=>`<button class="doc-list-item" data-attachment="open" data-id="${a.id}"><strong>${esc(a.title)}</strong><small>${esc(a.filename)} · ${attachmentKindLabel(a.kind)} · ${size(a.size)}</small></button>`).join('')||'<p>No matching attachments.</p>';};
    d.querySelector('[type=search]').oninput=e=>{query=e.target.value;render();};render();
    d.querySelector('#attachmentInput').onchange=e=>{const file=e.target.files[0];e.target.value='';if(!file)return;persist(async()=>{
      const kind=await detectAttachment(file,file.name),blob=new Blob([file],{type:attachmentMime(kind)});
      if(kind!=='pdf'&&typeof createImageBitmap==='function'){const image=await createImageBitmap(blob);image.close();}
      const timestamp=now(),a={id:crypto.randomUUID(),kind,title:file.name.replace(/\.[^.]+$/,'').trim().slice(0,200)||file.name.slice(0,200),description:'',filename:file.name,size:blob.size,fileFingerprint:await fingerprint(blob),createdAt:timestamp,updatedAt:timestamp};
      await change((s,f)=>addAttachment(s,f,a,blob));onChanged();open(a.id);message('Attachment imported.');
    });};
    d.onclick=e=>{const b=e.target.closest('[data-attachment=open]');if(b&&!writing)open(b.dataset.id);};
    const back=d.querySelector('#attachmentBack');if(back)back.onclick=exit;
  }
  function open(id){
    const a=attachmentOf(getState(),id);if(!a){list();return;}selected=id;
    const refs=attachmentReferences(getState(),id);
    prepare('Attachment',`<div class="attachment-preview">${a.kind==='pdf'?'<p>PDF reference · Download the original to view in your preferred PDF app.</p>':'<img id="attachmentPreview" alt="'+esc(a.title)+'" hidden><p id="attachmentLoading">Loading image…</p>'}</div><p class="attachment-meta">${esc(a.filename)} · ${attachmentKindLabel(a.kind)} · ${size(a.size)}</p><form id="attachmentForm"><label>Title<input name="title" required maxlength="200" value="${esc(a.title)}"></label><label>Description<textarea name="description" rows="3" maxlength="10000">${esc(a.description)}</textarea></label><p>Referenced by ${refs.docs.length} documents (including history) and ${refs.thoughts.length} thoughts.</p><div class="dialog-actions"><button type="button" class="quiet" data-attachment="list">All attachments</button><button type="button" class="quiet" data-attachment="download">Download original</button><button type="button" class="link danger" data-attachment="delete">Delete attachment</button><button class="primary" type="submit">Save attachment</button></div></form>${onReturn?'<button class="quiet" data-attachment="return">Back to thought</button>':''}`);
    const f=d.querySelector('form');dirty=()=>f.elements.title.value!==a.title||f.elements.description.value!==a.description;
    f.onsubmit=e=>{e.preventDefault();persist(async()=>{await change(s=>updateAttachment(s,id,a.updatedAt,{title:f.elements.title.value,description:f.elements.description.value},now()));onChanged();open(id);message('Attachment saved.');});};
    d.onclick=e=>{const action=e.target.closest('[data-attachment]')?.dataset.attachment;if(writing)return;
      if(action==='list'&&leave())list();
      if(action==='return')exit();
      if(action==='download')persist(async()=>{const blob=await readFile(id);if(!blob)throw Error('Attachment file is missing. Restore from a backup.');const url=URL.createObjectURL(new Blob([blob],{type:attachmentMime(a.kind)}));const link=document.createElement('a');link.href=url;link.download=a.filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);});
      if(action==='delete'&&leave()&&confirm('Permanently delete this attachment?'))persist(async()=>{if(protectedIds().includes(id)&&!refs.docs.length&&!refs.thoughts.length)throw Error('Remove the attachment reference from your current draft first.');await change((s,f)=>removeAttachment(s,f,id,a.updatedAt));onChanged();list();message('Attachment deleted.');});
    };
    if(a.kind!=='pdf'){
      const token=version,img=d.querySelector('#attachmentPreview'),loading=d.querySelector('#attachmentLoading');
      readFile(id).then(blob=>{if(token!==version||!d.open||selected!==id||!img.isConnected)return;if(!blob)throw Error('Attachment file is missing.');previewUrl=URL.createObjectURL(new Blob([blob],{type:attachmentMime(a.kind)}));img.onload=()=>{img.hidden=false;loading.hidden=true;};img.onerror=()=>{loading.textContent='Image could not be displayed; try downloading the original.';};img.src=previewUrl;}).catch(e=>{if(token===version&&loading.isConnected)loading.textContent=e.message;});
    }
  }
  if(initialId)open(initialId);else list();
}
