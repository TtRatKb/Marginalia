import {runAutomaticRules} from './organization-rules.js';
import {groupKinds,groupLabel,spaceTemplates,organizationEntities,organizationEntity,organizationEntityLabel,organizationKey,groupsFor,groupPath,matchesGroup,saveGroup,deleteGroup,setEntityGroups} from './organization.js';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const parse=k=>{const [kind,id]=String(k).split(':');return {kind,id};};
export function groupOptions(state,selected=''){
  return '<option value="">All spaces &amp; groups</option>'+groupKinds.map(([kind,label])=>{
    const groups=(state.groups||[]).filter(g=>g.kind===kind).sort((a,b)=>groupPath(state,a).localeCompare(groupPath(state,b)));
    return groups.length?`<optgroup label="${label}s">${groups.map(g=>`<option value="${g.id}" ${g.id===selected?'selected':''}>${esc(groupPath(state,g))}</option>`).join('')}</optgroup>`:'';
  }).join('');
}
export function showOrganization({getState,change,now,error,message,dialog,openEntity,onChanged=()=>{},setView,openRules},initial){
  let selected=initial,groupId='',d,writing=false,mode=initial?'assign':'groups';
  const display=e=>organizationEntityLabel(e)+' · '+(organizationEntity(getState(),e)?.title||'Missing item');
  async function persist(fn){if(writing)return;writing=true;d.inert=true;try{await fn();}catch(e){error(e);}finally{writing=false;d.inert=false;}}
  function draw(){
    const s=getState(),all=organizationEntities(s),groups=s.groups||[],g=groups.find(g=>g.id===groupId),assigned=selected?groupsFor(s,selected):[],record=organizationEntity(s,selected);
    const groupChoices=groups.map(g=>`<option value="${g.id}" ${g.id===groupId?'selected':''}>${esc(groupLabel(g.kind)+' · '+groupPath(s,g))}</option>`).join('');
    const entityChoices=all.map(e=>`<option value="${organizationKey(e)}" ${selected&&organizationKey(e)===organizationKey(selected)?'selected':''}>${esc(display(e))}</option>`).join('');
    d=dialog('Organize',`<nav class="studio-nav"><button class="${mode==='groups'?'primary':'quiet'}" data-org="groups" aria-pressed="${mode==='groups'}">Spaces &amp; groups</button><button class="${mode==='assign'?'primary':'quiet'}" data-org="assign" aria-pressed="${mode==='assign'}">Assign items</button><button class="quiet" data-org="rules">Rules</button></nav>
    ${mode==='groups'?`<div class="org-picker"><label>Space or group<select id="orgGroup"><option value="">Choose a group…</option>${groupChoices}</select></label><button class="primary" data-org="new">＋ New group</button></div>${g?`<section class="org-detail"><div class="network-heading"><div><small>${esc(groupLabel(g.kind))}</small><h3>${esc(groupPath(s,g))}</h3></div><button class="quiet" data-org="edit">Edit group</button><button class="link danger" data-org="delete">Delete group</button></div><button class="quiet" data-org="filter">Use as active view</button><h3>Items</h3>${all.filter(e=>matchesGroup(s,e,g.id)).map(e=>`<article class="connection-card"><button class="link" data-org="open" data-key="${organizationKey(e)}">${esc(display(e))} ↗</button><button class="quiet" data-org="assign-item" data-key="${organizationKey(e)}">Assignments</button></article>`).join('')||'<p class="doc-empty">No items in this group yet.</p>'}</section>`:'<p class="doc-empty">Create spaces, folders, collections or tags, then assign items to them.</p>'}`:
    `<label>Item<select id="orgEntity"><option value="">Choose an item…</option>${entityChoices}</select></label>${record?`<form id="organizationForm"><h3>${esc(display(selected))}</h3><label>Folder<select name="folder"><option value="">No folder</option>${groups.filter(g=>g.kind==='folder').map(g=>`<option value="${g.id}" ${assigned.includes(g.id)?'selected':''}>${esc(groupPath(s,g))}</option>`).join('')}</select></label>${groupKinds.filter(([k])=>k!=='folder').map(([kind,label])=>`<fieldset class="org-checks"><legend>${label}s</legend>${groups.filter(g=>g.kind===kind).map(g=>`<label><input type="checkbox" name="group" value="${g.id}" ${assigned.includes(g.id)?'checked':''}> ${esc(g.title)}</label>`).join('')||'<p class="doc-empty">None created yet.</p>'}</fieldset>`).join('')}<div class="dialog-actions"><button type="button" class="quiet" data-org="new">Create group</button><button type="submit" class="primary">Save assignments</button></div></form>`:'<p class="doc-empty">Choose a book, document, thought or topic.</p>'}`}`);
    const gp=d.querySelector('#orgGroup');if(gp)gp.onchange=()=>{groupId=gp.value;draw();};
    const form=d.querySelector('#organizationForm'),formIds=()=>{const values=new FormData(form);return [...values.getAll('group'),...(values.get('folder')?[values.get('folder')]:[])];};
    const leave=()=>!writing&&(!form||[...formIds()].sort().join('|')===[...assigned].sort().join('|')||confirm('Discard unsaved group assignments?'));
    const ep=d.querySelector('#orgEntity');if(ep)ep.onchange=()=>{if(leave()){selected=ep.value?parse(ep.value):undefined;draw();}else ep.value=selected?organizationKey(selected):'';};
    if(form){const close=d.querySelector('[data-action=close-dialog]');close.removeAttribute('data-action');close.onclick=()=>{if(leave())d.close();};d.oncancel=e=>{if(!leave())e.preventDefault();};}
    if(form)form.onsubmit=async e=>{e.preventDefault();const ids=formIds();await persist(async()=>{await change(s=>{setEntityGroups(s,selected,ids,assigned,now());runAutomaticRules(s,[selected],now());});onChanged();draw();message('Assignments saved.');});};
    d.onclick=async e=>{const b=e.target.closest('[data-org]');if(!b||writing)return;const a=b.dataset.org;
      if(a==='groups'||a==='assign'){if(a!==mode&&leave()){mode=a;draw();}}
      if(a==='assign-item'){selected=parse(b.dataset.key);mode='assign';draw();}
      if(a==='rules'&&leave())openRules();
      if(a==='new'&&leave())editGroup();
      if(a==='edit')editGroup(g);
      if(a==='open'){d.close();await openEntity(parse(b.dataset.key));}
      if(a==='filter'){setView(g.id);d.close();}
      if(a==='delete'&&confirm('Delete this group, its assignments and rules targeting it? All books and notes will remain.'))await persist(async()=>{await change(s=>deleteGroup(s,g.id,g.updatedAt));groupId='';onChanged();draw();message('Group deleted.');});
    };
  }
  function editGroup(old){
    const s=getState();
    d=dialog(old?'Edit group':'New group',`<form id="groupForm"><label>Type<select name="kind" ${old?'disabled':''}>${groupKinds.map(([k,label])=>`<option value="${k}" ${old?.kind===k?'selected':''}>${label}</option>`).join('')}</select></label><label>Group name<input name="title" value="${esc(old?.title)}" maxlength="120" required></label><label id="spaceTemplateField">Space template<select name="template"><option value="">Custom</option>${spaceTemplates.map(t=>`<option>${t}</option>`).join('')}</select></label><label id="parentFolderField">Parent folder<select name="parent"><option value="">Top level</option>${(s.groups||[]).filter(g=>g.kind==='folder'&&g.id!==old?.id).map(g=>`<option value="${g.id}" ${g.id===old?.parentId?'selected':''}>${esc(groupPath(s,g))}</option>`).join('')}</select></label><div class="dialog-actions"><button class="quiet" type="button" id="groupBack">Cancel</button><button class="primary" type="submit">Save group</button></div></form>`);
    const f=d.querySelector('form'),sync=()=>{d.querySelector('#spaceTemplateField').hidden=f.elements.kind.value!=='space'||!!old;d.querySelector('#parentFolderField').hidden=f.elements.kind.value!=='folder';};sync();
    f.elements.kind.onchange=sync;f.elements.template.onchange=()=>{if(f.elements.template.value)f.elements.title.value=f.elements.template.value;};
    const baseline=JSON.stringify([f.elements.kind.value,f.elements.title.value,f.elements.parent.value]),leave=()=>!writing&&(baseline===JSON.stringify([f.elements.kind.value,f.elements.title.value,f.elements.parent.value])||confirm('Discard unsaved group changes?'));
    d.querySelector('#groupBack').onclick=()=>{if(leave())draw();};const close=d.querySelector('[data-action=close-dialog]');close.removeAttribute('data-action');close.onclick=()=>{if(leave())d.close();};d.oncancel=e=>{if(!leave())e.preventDefault();};
    f.onsubmit=async e=>{e.preventDefault();const kind=f.elements.kind.value;await persist(async()=>{let g;await change(s=>{g=saveGroup(s,{id:old?.id||crypto.randomUUID(),kind,title:f.elements.title.value,parentId:kind==='folder'?f.elements.parent.value:undefined},old?.updatedAt??null,now());});groupId=g.id;onChanged();draw();message('Group saved.');});};
  }
  draw();
}
