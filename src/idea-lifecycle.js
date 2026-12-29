export const ideaStatuses=[['captured','Captured'],['want-to-try','Want to try'],['trying','Trying'],['worked','Worked'],['not-for-me','Not for me']];
export const ideaStatusLabel=status=>ideaStatuses.find(([key])=>key===status)?.[1];
const kinds={thought:'thoughts',document:'documents',topic:'topics'};
const validId=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(value);
const validDate=value=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const key=e=>e.kind+':'+e.id;
const validEntity=(state,e)=>e&&Object.hasOwn(kinds,e.kind)&&validId(e.id)&&!!state[kinds[e.kind]]?.some(x=>x.id===e.id);
const validReflection=r=>r&&validId(r.id)&&typeof r.text==='string'&&!!r.text.trim()&&r.text.length<=10000&&validDate(r.createdAt)&&validDate(r.updatedAt);
export const lifecycleOf=(state,entity)=>state.ideaLifecycles?.find(r=>key(r.entity)===key(entity));
export const ideaStatus=(state,entity)=>lifecycleOf(state,entity)?.status||'captured';
export function validIdeaLifecycles(state){
  const values=state.ideaLifecycles;if(!Array.isArray(values))return false;
  const keys=new Set(),ids=new Set();
  for(const r of values){
    if(!r||!validEntity(state,r.entity)||keys.has(key(r.entity))||!ideaStatusLabel(r.status)||!validDate(r.createdAt)||!validDate(r.updatedAt)||!Array.isArray(r.reflections))return false;
    keys.add(key(r.entity));
    for(const entry of r.reflections){if(!validReflection(entry)||ids.has(entry.id))return false;ids.add(entry.id);}
  }
  return true;
}
function current(state,entity,expected){
  if(!validEntity(state,entity))throw Error('This idea no longer exists.');
  const old=lifecycleOf(state,entity);if((old?.updatedAt??null)!==expected)throw Error('This idea changed. Reopen its reflection before saving.');
  return old;
}
function replace(state,old,next){
  if(!next||next.status==='captured'&&!next.reflections.length){
    if(old)state.ideaLifecycles=state.ideaLifecycles.filter(r=>r!==old);
    return null;
  }
  state.ideaLifecycles??=[];
  if(old)state.ideaLifecycles[state.ideaLifecycles.indexOf(old)]=next;else state.ideaLifecycles.push(next);
  return next;
}
export function saveIdeaLifecycle(state,entity,expected,{status,text='',reflectionId=null},timestamp){
  const old=current(state,entity,expected);
  if(!ideaStatusLabel(status)||typeof text!=='string'||text.length>10000||!validDate(timestamp))throw Error('Choose a valid status and reflection (up to 10,000 characters).');
  text=text.trim();const next={entity:{kind:entity.kind,id:entity.id},status,createdAt:old?.createdAt||timestamp,updatedAt:timestamp,reflections:structuredClone(old?.reflections||[])};
  if(reflectionId){
    const r=next.reflections.find(x=>x.id===reflectionId);if(!r||!text)throw Error('Enter text for the existing reflection.');
    if(r.text!==text){r.text=text;r.updatedAt=timestamp;}
  }else if(text)next.reflections.push({id:crypto.randomUUID(),text,createdAt:timestamp,updatedAt:timestamp});
  if(old&&old.status===next.status&&JSON.stringify(old.reflections)===JSON.stringify(next.reflections))return old;
  return replace(state,old,next);
}
export function deleteIdeaReflection(state,entity,expected,reflectionId,timestamp){
  const old=current(state,entity,expected);
  if(!old?.reflections.some(r=>r.id===reflectionId)||!validDate(timestamp))throw Error('This reflection no longer exists.');
  return replace(state,old,{...old,updatedAt:timestamp,reflections:old.reflections.filter(r=>r.id!==reflectionId)});
}
export function clearIdeaLifecycle(state,entity,expected){
  const old=current(state,entity,expected);return replace(state,old,null);
}
export function assertIdeaDeletable(state,entity){
  if(lifecycleOf(state,entity))throw Error('This idea has a saved status or reflections. Reset its lifecycle in the Knowledge Garden before deleting the original.');
}
export function lifecycleConflict(state,data){
  const keys=new Set((state.ideaLifecycles||[]).map(r=>key(r.entity))),ids=new Set((state.ideaLifecycles||[]).flatMap(r=>r.reflections.map(x=>x.id)));
  return !!data.ideaLifecycles?.some(r=>keys.has(key(r.entity))||r.reflections.some(x=>ids.has(x.id)));
}
