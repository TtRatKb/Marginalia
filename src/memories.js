import {activeSession,sessionsFor} from './store.js';

export const memoryFilters=[
  ['all','All memories'],['favourites','Favourites'],['highlight','Highlights'],
  ['notes','Notes'],['reaction','Reactions'],['tab','Tabs'],['bookmark','Bookmarks']
];
export function isFavourite(annotation){
  return annotation.favourite??(annotation.kind==='tab'&&annotation.categoryId==='fiction-favourite');
}
export function toggleFavourite(state,id,now){
  const annotation=state.annotations.find(a=>a.id===id);
  if(!annotation)throw Error('Annotation no longer exists.');
  annotation.favourite=!isFavourite(annotation);annotation.updatedAt=now;
}
export function memoriesFor(state,sourceId,sessionId,filter='all'){
  const book=state.sources.find(s=>s.id===sourceId);
  if(!book)return null;
  const sessions=sessionsFor(state,sourceId);
  const session=sessionId?sessions.find(s=>s.id===sessionId):activeSession(state,sourceId);
  if((sessionId||sessions.length)&&!session)return null;
  const items=state.annotations.filter(a=>a.sourceId===sourceId&&(session?a.sessionId===session.id:a.sessionId===undefined));
  const counts=Object.fromEntries(memoryFilters.map(([key])=>[key,items.filter(a=>matches(a,key)).length]));
  const reactionCounts=new Map();
  for(const a of items)if(a.kind==='reaction')reactionCounts.set(a.emoji,(reactionCounts.get(a.emoji)||0)+1);
  const selected=items.filter(a=>matches(a,filter)).sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
  return {book,sessions,session,counts,reactionCounts:[...reactionCounts],items:selected,progress:session?session.progress:state.progress.find(p=>p.sourceId===sourceId)};
}
function matches(a,filter){
  if(filter==='all')return true;
  if(filter==='favourites')return isFavourite(a);
  if(filter==='notes')return a.kind==='comment'||a.kind==='pageNote'||(a.kind==='tab'&&Boolean(a.body));
  return a.kind===filter;
}
