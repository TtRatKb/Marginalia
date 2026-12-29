import {gardenItems,nextRediscovery} from './garden.js';
import {groupOptions} from './organization-workspace.js';
import {ideaStatuses,ideaStatusLabel,lifecycleOf,saveIdeaLifecycle,deleteIdeaReflection,clearIdeaLifecycle} from './idea-lifecycle.js';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=s=>new Date(s).toLocaleDateString(undefined,{dateStyle:'medium'});
const statusOptions=selected=>ideaStatuses.map(([key,label])=>`<option value="${key}" ${key===selected?'selected':''}>${label}</option>`).join('');
export function showGarden({getState,dialog,change,now,error,message,openEntity,openRecall,getView,setView,onChanged=()=>{}}){
  let view='garden';try{if(localStorage.getItem('marginalia.garden.view')==='list')view='list';}catch{}
  const seen=new Set();let items=[],featured=null,selected=null,expected=null,editingId=null,baselineStatus='captured',baselineText='',writing=false;
  const d=dialog('Knowledge Garden',`<div id="gardenBrowse"><div class="garden-controls"><label>Space or group<select id="gardenGroup">${groupOptions(getState(),getView())}</select></label><label>Find an idea<input id="gardenQuery" type="search" placeholder="Search title, text or tags…"></label><label>Type<select id="gardenKind"><option value="all">All ideas</option><option value="thought">Thoughts</option><option value="document">Documents</option><option value="topic">Topics</option></select></label><label>Sort<select id="gardenSort"><option value="recent">Recently updated</option><option value="oldest">Oldest first</option><option value="title">Title A–Z</option></select></label><label>Idea status<select id="gardenStatus"><option value="all">All statuses</option>${statusOptions('all')}</select></label></div><div class="garden-actions"><div role="group" aria-label="Garden view"><button class="quiet" data-garden="garden">Garden</button> <button class="quiet" data-garden="list">List</button></div><div><button class="quiet" data-garden="rediscover">Rediscover an idea</button> <button class="primary" data-garden="recall">Active Recall</button></div></div><section id="gardenFeatured" hidden></section><p id="gardenCount"></p><div id="gardenItems"></div></div><section id="ideaLifecycle" hidden></section>`);
  const filters=()=>({group:d.querySelector('#gardenGroup').value,query:d.querySelector('#gardenQuery').value,kind:d.querySelector('#gardenKind').value,sort:d.querySelector('#gardenSort').value,status:d.querySelector('#gardenStatus').value});
  const card=(item)=>`<article class="garden-entry"><button class="garden-card" data-garden="open" data-key="${esc(item.key)}"><span class="garden-type type-${item.kind}">${esc(item.label)}</span><strong>${esc(item.title)}</strong>${item.excerpt?`<span class="garden-excerpt">${esc(item.excerpt.slice(0,240))}${item.excerpt.length>240?'…':''}</span>`:''}<span class="garden-meta">${item.groups.length?esc(item.groups.join(' · '))+' · ':''}${esc(date(item.updatedAt))}</span></button><div class="garden-entry-actions"><span class="idea-status status-${item.status}">${ideaStatusLabel(item.status)}</span><button class="quiet" data-garden="reflect" data-key="${esc(item.key)}" aria-label="Reflect on ${esc(item.title)}">Reflect${item.reflectionCount?' ('+item.reflectionCount+')':''}</button><button class="quiet" data-garden="learn" data-key="${esc(item.key)}" aria-label="Learn from ${esc(item.title)}">Learn</button></div></article>`;
  function renderFeatured(){const el=d.querySelector('#gardenFeatured');el.hidden=!featured;el.innerHTML=featured?`<h3>Revisit this idea</h3>${card(featured)}`:'';}
  function render(){
    items=gardenItems(getState(),filters());
    if(featured)featured=items.find(x=>x.key===featured.key)||null;
    renderFeatured();const list=d.querySelector('#gardenItems');list.className='garden-items '+view;list.innerHTML=items.map(card).join('')||'<p class="doc-empty">No ideas in this view yet. Save a thought, document or topic to grow your garden.</p>';
    d.querySelector('#gardenCount').textContent=items.length+' '+(items.length===1?'idea':'ideas');
    d.querySelector('[data-garden=rediscover]').disabled=!items.length;
    for(const mode of ['garden','list'])d.querySelector('[data-garden='+mode+']').setAttribute('aria-pressed',String(mode===view));
  }
  const dirty=()=>!!selected&&(d.querySelector('#ideaStatus').value!==baselineStatus||d.querySelector('#reflectionText').value!==baselineText);
  const allowLeave=()=>!writing&&(!dirty()||confirm('Discard unsaved lifecycle changes?'));
  function browse(){selected=null;editingId=null;d.querySelector('#ideaLifecycle').hidden=true;d.querySelector('#gardenBrowse').hidden=false;render();}
  function detail(item,id=null){
    selected=item;editingId=id;
    const entity={kind:item.kind,id:item.id},record=lifecycleOf(getState(),entity),entry=record?.reflections.find(r=>r.id===id);
    expected=record?.updatedAt??null;baselineStatus=record?.status||'captured';baselineText=entry?.text||'';
    const panel=d.querySelector('#ideaLifecycle');d.querySelector('#gardenBrowse').hidden=true;panel.hidden=false;
    panel.innerHTML=`<button class="quiet" data-garden="back">← Knowledge Garden</button><header class="idea-heading"><span class="garden-type type-${item.kind}">${esc(item.label)}</span><h3>${esc(item.title)}</h3>${item.excerpt?`<p>${esc(item.excerpt.slice(0,480))}${item.excerpt.length>480?'…':''}</p>`:''}</header><form id="ideaForm"><label>Idea status<select id="ideaStatus">${statusOptions(baselineStatus)}</select></label><label>${entry?'Edit reflection':'New reflection'} <small>(optional)</small><textarea id="reflectionText" maxlength="10000" rows="5" placeholder="What did I try? What did I learn? Would I do anything differently?">${esc(baselineText)}</textarea></label><div class="dialog-actions">${entry?'<button type="button" class="quiet" data-garden="cancel-edit">Cancel edit</button>':''}<button type="submit" class="primary">Save reflection &amp; status</button></div></form><section class="idea-reflections"><h3>Reflection history</h3>${record?.reflections.length?[...record.reflections].reverse().map(r=>`<article class="idea-reflection"><small>${esc(date(r.createdAt))}${r.updatedAt!==r.createdAt?' · Edited '+esc(date(r.updatedAt)):''}</small><p>${esc(r.text)}</p><div class="annotation-actions"><button class="link" data-garden="edit-reflection" data-id="${r.id}">Edit</button><button class="link danger" data-garden="delete-reflection" data-id="${r.id}">Delete</button></div></article>`).join(''):'<p class="doc-empty">No reflections yet. Add one whenever you want.</p>'}</section>${record?'<button class="link danger" data-garden="reset-lifecycle">Reset status and reflections…</button>':''}`;
    panel.querySelector('form').onsubmit=async e=>{e.preventDefault();await persist(async()=>{await change(s=>saveIdeaLifecycle(s,entity,expected,{status:panel.querySelector('#ideaStatus').value,text:panel.querySelector('#reflectionText').value,reflectionId:editingId},now()));onChanged();detail(item);message('Reflection and status saved.');});};
  }
  async function persist(fn){if(writing)return;writing=true;d.inert=true;try{await fn();}catch(e){error(e);}finally{writing=false;d.inert=false;}}
  d.querySelector('#gardenQuery').oninput=render;for(const id of ['gardenKind','gardenSort','gardenStatus'])d.querySelector('#'+id).onchange=render;
  d.querySelector('#gardenGroup').onchange=e=>{setView(e.target.value);onChanged();render();};
  const close=d.querySelector('[data-action=close-dialog]');close.removeAttribute('data-action');close.onclick=()=>{if(allowLeave())d.close();};d.oncancel=e=>{if(!allowLeave())e.preventDefault();};
  d.onclick=async e=>{const b=e.target.closest('[data-garden]');if(!b||writing)return;const action=b.dataset.garden;
    if(action==='garden'||action==='list'){view=action;try{localStorage.setItem('marginalia.garden.view',view);}catch{}render();}
    if(action==='recall'){openRecall();return;}
    if(action==='learn'){const item=items.find(x=>x.key===b.dataset.key);if(item)openRecall({kind:item.kind,id:item.id});return;}
    if(action==='rediscover'){featured=nextRediscovery(items,seen);renderFeatured();}
    if(action==='open'||action==='reflect'){const item=items.find(x=>x.key===b.dataset.key);if(item){if(action==='open')openEntity({kind:item.kind,id:item.id});else detail(item);}}
    if(action==='back'&&allowLeave())browse();
    if(action==='cancel-edit'&&allowLeave())detail(selected);
    if(action==='edit-reflection'&&allowLeave())detail(selected,b.dataset.id);
    if(action==='delete-reflection'&&allowLeave()&&confirm('Permanently delete this reflection?'))await persist(async()=>{const item=selected;await change(s=>deleteIdeaReflection(s,item,expected,b.dataset.id,now()));onChanged();detail(item);message('Reflection deleted.');});
    if(action==='reset-lifecycle'&&allowLeave()&&confirm('Reset this idea to Captured and permanently delete all of its reflections? The original idea will remain.'))await persist(async()=>{const item=selected;await change(s=>clearIdeaLifecycle(s,item,expected));onChanged();detail(item);message('Lifecycle reset.');});
  };
  render();
}
