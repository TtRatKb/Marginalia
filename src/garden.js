import {entities,entityRecord,entityLabel,entityKey} from './connections.js';
import {groupsFor,groupPath,matchesGroup} from './organization.js';
import {entityFields} from './search.js';

// Derived view: no copies, status changes, or extra records are created.
export function gardenItems(state,{group='',kind='all',query='',sort='recent'}={}){
  const terms=query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return entities(state).filter(e=>(kind==='all'||e.kind===kind)&&matchesGroup(state,e,group)).map(e=>{
    const record=entityRecord(state,e),fields=entityFields(state,e),groups=groupsFor(state,e).map(id=>state.groups?.find(g=>g.id===id)).filter(Boolean);
    const excerpt=fields.text.find(t=>t?.trim())||'';
    return {...e,key:entityKey(e),label:entityLabel(e),excerpt,updatedAt:record.updatedAt,groups:groups.map(g=>groupPath(state,g)),search:[...fields.title,...fields.text,...fields.groups,...fields.source].join(' ').toLocaleLowerCase()};
  }).filter(x=>terms.every(t=>x.search.includes(t))).sort((a,b)=>sort==='title'?a.title.localeCompare(b.title)||a.key.localeCompare(b.key):sort==='oldest'?a.updatedAt.localeCompare(b.updatedAt)||a.key.localeCompare(b.key):b.updatedAt.localeCompare(a.updatedAt)||a.key.localeCompare(b.key));
}
export function nextRediscovery(items,seen,random=Math.random){
  if(!items.length)return null;
  let pool=items.filter(x=>!seen.has(x.key));
  if(!pool.length){seen.clear();pool=items;}
  const item=pool[Math.min(pool.length-1,Math.floor(random()*pool.length))];seen.add(item.key);return item;
}
