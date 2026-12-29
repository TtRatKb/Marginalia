export const theoryStatuses=[['open','Open'],['confirmed','Confirmed'],['disproved','Disproved'],['inconclusive','Inconclusive']];
export const evidenceStances=[['supports','Supports'],['contradicts','Contradicts'],['neutral','Clue']];
export const theoryStatusLabel=value=>theoryStatuses.find(([id])=>id===value)?.[1]||'Open';
export const evidenceStanceLabel=value=>evidenceStances.find(([id])=>id===value)?.[1]||'Clue';
const date=value=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const id=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(value);
export function theoriesFor(state,sourceId,sessionId,status='all'){
  if(!sessionId)return [];
  return (state.theories||[]).filter(t=>t.sourceId===sourceId&&t.sessionId===sessionId&&(status==='all'||t.status===status)).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
}
export function evidenceFor(state,sourceId,sessionId){
  if(!sessionId)return [];
  return state.annotations.filter(a=>a.sourceId===sourceId&&a.sessionId===sessionId);
}
export function validTheory(t,state){
  if(!t||!id(t.id)||!id(t.sourceId)||!id(t.sessionId)||!state.sources.some(s=>s.id===t.sourceId)||!state.readingSessions?.some(s=>s.id===t.sessionId&&s.sourceId===t.sourceId))return false;
  if(typeof t.title!=='string'||!t.title.trim()||typeof t.claim!=='string'||!t.claim.trim()||!theoryStatuses.some(([k])=>k===t.status)||!date(t.createdAt)||!date(t.updatedAt))return false;
  if(typeof t.resolution!=='string'||(t.status==='open'?t.resolvedAt!==undefined:!date(t.resolvedAt)))return false;
  if(!Array.isArray(t.evidence)||new Set(t.evidence.map(e=>e?.annotationId)).size!==t.evidence.length)return false;
  const ids=new Set(evidenceFor(state,t.sourceId,t.sessionId).map(a=>a.id));
  return t.evidence.every(e=>e&&ids.has(e.annotationId)&&evidenceStances.some(([k])=>k===e.stance)&&typeof e.note==='string');
}
export function saveTheory(state,fields,timestamp){
  state.theories??=[];
  const old=state.theories.find(t=>t.id===fields.id);
  if(old&&(old.sourceId!==fields.sourceId||old.sessionId!==fields.sessionId))throw Error('Cannot move a theory to another read.');
  const t={...fields,createdAt:old?.createdAt||timestamp,updatedAt:timestamp};
  if(t.status==='open')delete t.resolvedAt;else t.resolvedAt=old?.status===t.status?old.resolvedAt:timestamp;
  if(!validTheory(t,state))throw Error('Enter a title and theory, and choose valid evidence from this read.');
  if(old)state.theories[state.theories.indexOf(old)]=t;else state.theories.push(t);
  return t;
}
export function removeTheory(state,id){
  state.theories=(state.theories||[]).filter(t=>t.id!==id);
}
export function removeAnnotation(state,id){
  if(state.thoughts?.some(t=>t.sources.some(r=>r.annotationId===id)))throw Error('This annotation is linked to a thought. Unlink it in Thoughts before deleting it.');
  if(state.theories?.some(t=>t.evidence.some(e=>e.annotationId===id)))throw Error('This annotation is linked to a theory. Unlink it in Theory Tracker before deleting it.');
  state.annotations=state.annotations.filter(a=>a.id!==id);
}
