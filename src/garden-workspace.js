import {gardenItems,nextRediscovery} from './garden.js';
import {groupOptions} from './organization-workspace.js';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date=s=>new Date(s).toLocaleDateString(undefined,{dateStyle:'medium'});
export function showGarden({getState,dialog,openEntity,getView,setView,onChanged=()=>{}}){
  let view='garden';try{if(localStorage.getItem('marginalia.garden.view')==='list')view='list';}catch{}
  const seen=new Set();let items=[],featured=null;
  const d=dialog('Knowledge Garden',`<div class="garden-controls"><label>Space or group<select id="gardenGroup">${groupOptions(getState(),getView())}</select></label><label>Find an idea<input id="gardenQuery" type="search" placeholder="Search title, text or tags…"></label><label>Type<select id="gardenKind"><option value="all">All ideas</option><option value="thought">Thoughts</option><option value="document">Documents</option><option value="topic">Topics</option></select></label><label>Sort<select id="gardenSort"><option value="recent">Recently updated</option><option value="oldest">Oldest first</option><option value="title">Title A–Z</option></select></label></div><div class="garden-actions"><div role="group" aria-label="Garden view"><button class="quiet" data-garden="garden">Garden</button> <button class="quiet" data-garden="list">List</button></div><button class="quiet" data-garden="rediscover">Rediscover an idea</button></div><section id="gardenFeatured" hidden></section><p id="gardenCount"></p><div id="gardenItems"></div>`);
  const filters=()=>({group:d.querySelector('#gardenGroup').value,query:d.querySelector('#gardenQuery').value,kind:d.querySelector('#gardenKind').value,sort:d.querySelector('#gardenSort').value});
  const card=(item)=>`<button class="garden-card" data-garden="open" data-key="${esc(item.key)}"><span class="garden-type type-${item.kind}">${esc(item.label)}</span><strong>${esc(item.title)}</strong>${item.excerpt?`<span class="garden-excerpt">${esc(item.excerpt.slice(0,240))}${item.excerpt.length>240?'…':''}</span>`:''}<span class="garden-meta">${item.groups.length?esc(item.groups.join(' · '))+' · ':''}${esc(date(item.updatedAt))}</span></button>`;
  function renderFeatured(){const el=d.querySelector('#gardenFeatured');el.hidden=!featured;el.innerHTML=featured?`<h3>Revisit this idea</h3>${card(featured)}`:'';}
  function render(){
    items=gardenItems(getState(),filters());
    if(featured&&!items.some(x=>x.key===featured.key))featured=null;
    renderFeatured();const list=d.querySelector('#gardenItems');list.className='garden-items '+view;list.innerHTML=items.map(card).join('')||'<p class="doc-empty">No ideas in this view yet. Save a thought, document or topic to grow your garden.</p>';
    d.querySelector('#gardenCount').textContent=items.length+' '+(items.length===1?'idea':'ideas');
    d.querySelector('[data-garden=rediscover]').disabled=!items.length;
    for(const mode of ['garden','list'])d.querySelector('[data-garden='+mode+']').setAttribute('aria-pressed',String(mode===view));
  }
  d.querySelector('#gardenQuery').oninput=render;d.querySelector('#gardenKind').onchange=render;d.querySelector('#gardenSort').onchange=render;d.querySelector('#gardenGroup').onchange=e=>{setView(e.target.value);onChanged();render();};
  d.onclick=e=>{const b=e.target.closest('[data-garden]');if(!b)return;const action=b.dataset.garden;
    if(action==='garden'||action==='list'){view=action;try{localStorage.setItem('marginalia.garden.view',view);}catch{}render();}
    if(action==='rediscover'){featured=nextRediscovery(items,seen);renderFeatured();}
    if(action==='open'){const item=items.find(x=>x.key===b.dataset.key);if(item)openEntity({kind:item.kind,id:item.id});}
  };
  render();
}
