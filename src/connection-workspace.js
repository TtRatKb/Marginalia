import {runAutomaticRules} from './organization-rules.js';
import {entities,entityRecord,entityKey,parseEntity,entityLabel,relationTypes,relationLabel,connectionsFor,saveTopic,deleteTopic,addConnection,removeConnection,sameEntity} from './connections.js';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function showConnections({getState,change,now,error,message,dialog,openEntity,openOrganization,onChanged=()=>{}},initial){
  let selected=initial,d,writing=false,query='';
  const entityText=e=>entityLabel(e)+' · '+(entityRecord(getState(),e)?.title||'Missing item');
  const nav=e=>`<button type="button" class="link" data-network="view" data-key="${entityKey(e)}">${esc(entityText(e))} ↗</button>`;
  const options=(list,current)=>list.map(e=>`<option value="${entityKey(e)}" ${sameEntity(e,current)?'selected':''}>${esc(entityText(e))}</option>`).join('');
  function draw(){
    const state=getState(),all=entities(state),record=entityRecord(state,selected);
    if(!record)selected=undefined;
    const visible=all.filter(e=>entityText(e).toLocaleLowerCase().includes(query.toLocaleLowerCase()));
    const links=selected?connectionsFor(state,selected):null;
    const cards=(list,incoming)=>list.map(c=>`<article class="connection-card"><div><small>${esc(relationLabel(c.type))}${incoming?' · Incoming':' · Outgoing'}</small>${nav(incoming?c.from:c.to)}${c.note?`<p>${esc(c.note)}</p>`:''}</div><button type="button" class="link danger" data-network="remove" data-id="${c.id}">Remove link</button></article>`).join('')||'<p class="doc-empty">None yet.</p>';
    d=dialog('Topics & Connections',`<div class="network-picker"><label>Find an item<input type="search" id="networkSearch" placeholder="Search topics, documents, thoughts…" value="${esc(query)}"></label><label>Selected item<select id="networkItem"><option value="">Choose an item…</option>${options(visible,selected)}${selected&&!visible.some(e=>sameEntity(e,selected))?options([selected],selected):''}</select></label><button class="primary" data-network="new-topic">＋ New topic</button></div>
      ${selected?`<section class="network-detail"><div class="network-heading"><div><small>${esc(entityLabel(selected))}</small><h3>${esc(record.title)}</h3></div><button class="quiet" data-network="organize">Organize</button>${selected.kind==='topic'?'<button class="quiet" data-network="edit-topic">Edit topic</button><button class="link danger" data-network="delete-topic">Delete topic</button>':'<button class="quiet" data-network="open">Open item ↗</button>'}</div>${selected.kind==='topic'&&record.description?`<p>${esc(record.description)}</p>`:''}
      <form id="connectionForm"><label>Connect to<select name="target" required><option value="">Choose another item…</option>${options(all.filter(e=>!sameEntity(e,selected)))}</select></label><label>Relationship<select name="type">${relationTypes.filter(([k])=>selected.kind!=='topic'||k!=='belongs-to').map(([k,t])=>`<option value="${k}">${t}</option>`).join('')}</select></label><label>Optional connection note<textarea name="note" rows="2" maxlength="10000"></textarea></label><button class="primary" type="submit">Add connection</button></form>
      <section class="network-links"><h3>Connections</h3>${cards(links.outgoing,false)}<h3>Backlinks</h3>${cards(links.incoming,true)}${selected.kind!=='topic'?`<h3>${selected.kind==='thought'?'Embedded in documents':'Embedded thoughts'}</h3>${links.embedded.map(e=>`<div class="connection-card">${nav(e)}</div>`).join('')||'<p class="doc-empty">None yet.</p>'}`:''}</section></section>`:'<p class="doc-empty">Choose an item or create a topic to start linking your ideas.</p>'}`);
    const search=d.querySelector('#networkSearch'),picker=d.querySelector('#networkItem');
    search.oninput=()=>{query=search.value;const filtered=entities(getState()).filter(e=>entityText(e).toLocaleLowerCase().includes(query.toLocaleLowerCase()));picker.innerHTML='<option value="">Choose an item…</option>'+options(filtered,selected)+(selected&&!filtered.some(e=>sameEntity(e,selected))?options([selected],selected):'');};
    picker.onchange=()=>{selected=picker.value?parseEntity(picker.value):undefined;query='';draw();};
    const f=d.querySelector('#connectionForm');if(f)f.onsubmit=async e=>{e.preventDefault();const values=new FormData(f);await persist(async()=>{await change(s=>addConnection(s,{from:selected,to:parseEntity(values.get('target')),type:values.get('type'),note:values.get('note')},now()));onChanged();draw();message('Connection added.');});};
    d.onclick=async e=>{const b=e.target.closest('[data-network]');if(!b||writing)return;const a=b.dataset.network;
      if(a==='view'){selected=parseEntity(b.dataset.key);query='';draw();}
      if(a==='organize'){openOrganization(selected);return;}
      if(a==='open'){d.close();await openEntity(selected);}
      if(a==='new-topic')topicEditor();
      if(a==='edit-topic')topicEditor(record);
      if(a==='delete-topic'&&confirm('Delete this topic? Its documents and thoughts will remain.'))await persist(async()=>{await change(s=>deleteTopic(s,record.id,record.updatedAt));selected=undefined;onChanged();draw();message('Topic deleted.');});
      if(a==='remove'&&confirm('Remove this connection? Both linked items will remain.'))await persist(async()=>{await change(s=>removeConnection(s,b.dataset.id));onChanged();draw();message('Connection removed.');});
    };
  }
  async function persist(fn){if(writing)return;writing=true;d.inert=true;try{await fn();}catch(e){error(e);}finally{writing=false;d.inert=false;}}
  function topicEditor(old){
    d=dialog(old?'Edit topic':'New topic',`<form id="topicForm"><label>Topic name<input name="title" value="${esc(old?.title)}" maxlength="120" required></label><label>Description<textarea name="description" rows="4" maxlength="10000">${esc(old?.description)}</textarea></label><div class="dialog-actions"><button class="quiet" type="button" id="topicBack">Cancel</button><button class="primary" type="submit">Save topic</button></div></form>`);
    const f=d.querySelector('form'),baseline=new FormData(f),changed=()=>['title','description'].some(k=>f.elements[k].value!==baseline.get(k));
    const leave=()=>!writing&&(!changed()||confirm('Discard unsaved topic changes?'));
    d.querySelector('#topicBack').onclick=()=>{if(leave())draw();};
    const close=d.querySelector('[data-action=close-dialog]');close.removeAttribute('data-action');close.onclick=()=>{if(leave())d.close();};d.oncancel=e=>{if(!leave())e.preventDefault();};
    f.onsubmit=async e=>{e.preventDefault();const values=new FormData(f);await persist(async()=>{let t;await change(s=>{t=saveTopic(s,{id:old?.id||crypto.randomUUID(),title:values.get('title'),description:values.get('description')},old?.updatedAt??null,now());runAutomaticRules(s,[{kind:"topic",id:t.id}],now());});selected={kind:'topic',id:t.id};query='';onChanged();draw();message('Topic saved.');});};
  }
  draw();
}
