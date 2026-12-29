import {attachmentText} from './attachments.js';
import {organizationEntity,groupsFor,groupPath} from './organization.js';
export const searchKinds=[['book','Books'],['annotation','Annotations'],['document','Documents'],['thought','Thoughts'],['topic','Topics'],['theory','Theories'],['attachment','Attachments']];
const norm=v=>String(v??'').normalize('NFKC').toLocaleLowerCase().trim();
const bookOf=(state,id)=>state.sources.find(s=>s.id===id);
const thoughtOf=(state,id)=>state.thoughts?.find(t=>t.id===id);
const sourcesOf=(state,t)=>(t?.sources||[]).flatMap(r=>{const b=bookOf(state,r.sourceId);return b?[b.title,b.author]:[];}).filter(Boolean);
const groupNames=(state,e)=>groupsFor(state,e).map(id=>state.groups?.find(g=>g.id===id)).filter(Boolean);
export function entityFields(state,e){
  const r=organizationEntity(state,e);if(!r)return {title:[],text:[],source:[],tag:[],groups:[]};
  const gs=groupNames(state,e),title=[r.title],text=[],source=[];
  if(e.kind==='book'){text.push(r.author,r.filename,r.kind);source.push(r.title,r.author);}
  if(e.kind==='thought'){text.push(r.body,...(r.attachmentIds||[]).map(id=>attachmentText(state,id)));source.push(...sourcesOf(state,r));}
  if(e.kind==='document')for(const b of r.blocks){if(b.type==='thought'){const t=thoughtOf(state,b.thoughtId);if(t){text.push(t.title,t.body);source.push(...sourcesOf(state,t));}}else if(b.type==='attachment')text.push(attachmentText(state,b.attachmentId));else text.push(b.text);}
  if(e.kind==='topic')text.push(r.description);
  return {title,text:text.filter(Boolean),source:source.filter(Boolean),tag:gs.filter(g=>g.kind==='tag').map(g=>g.title),groups:gs.map(g=>groupPath(state,g))};
}
export function normalizedMatch(values,term,match){const needle=norm(term);return !!needle&&values.some(v=>match==='exact'?norm(v)===needle:norm(v).includes(needle));}
const currentRead=(state,sourceId,sessionId)=>{const s=bookOf(state,sourceId);return !s?.activeSessionId||s.activeSessionId===sessionId;};
export function searchLocal(state,query,{kind='all',includeEarlier=false}={}){
  const terms=norm(query).split(/\s+/).filter(Boolean);if(!terms.length)return [];
  const out=[];
  function add(result,fields){
    const text=fields.filter(Boolean).join('\n'),hay=norm(text);if(!terms.every(q=>hay.includes(q)))return;
    if(kind!=='all'&&result.kind!==kind)return;
    const excerpt=fields.find(v=>v&&terms.some(q=>norm(v).includes(q)))||result.detail||'';
    const offset=Math.max(0,norm(excerpt).indexOf(terms[0])-45);
    out.push({...result,snippet:(offset?'…':'')+String(excerpt).slice(offset,offset+180)+(String(excerpt).length>offset+180?'…':''),score:terms.every(q=>norm(result.title).includes(q))?2:1});
  }
  for(const [k,list] of [['book',state.sources],['document',state.documents||[]],['thought',state.thoughts||[]],['topic',state.topics||[]]])for(const r of list){
    const e={kind:k,id:r.id},f=entityFields(state,e);
    add({kind:k,id:r.id,title:r.title,detail:k==='book'?r.author||r.kind.toUpperCase():''},[...f.title,...f.text,...f.source,...f.tag,...f.groups]);
  }
  for(const a of state.attachments||[])add({kind:'attachment',id:a.id,title:a.title,detail:a.kind.toUpperCase()},[a.title,a.filename,a.description,a.kind]);
  for(const a of state.annotations){
    if(!includeEarlier&&!currentRead(state,a.sourceId,a.sessionId))continue;
    const book=bookOf(state,a.sourceId);if(!book)continue;
    const cat=state.tabCategories.find(c=>c.id===a.categoryId)?.name,read=state.readingSessions?.find(s=>s.id===a.sessionId);
    add({kind:'annotation',id:a.id,sourceId:a.sourceId,sessionId:a.sessionId,title:book.title,detail:(cat||a.kind)+(read?' · Read '+read.number:'')+(a.anchor.format==='pdf'?' · Page '+a.anchor.page:'')},[a.textSnippet,a.body,book.title,book.author,cat,a.kind,a.emoji,...entityFields(state,{kind:'book',id:book.id}).groups]);
  }
  for(const t of state.theories||[]){
    if(!includeEarlier&&!currentRead(state,t.sourceId,t.sessionId))continue;
    const book=bookOf(state,t.sourceId),read=state.readingSessions?.find(s=>s.id===t.sessionId);
    add({kind:'theory',id:t.id,sourceId:t.sourceId,sessionId:t.sessionId,title:t.title,detail:(book?.title||'')+(read?' · Read '+read.number:'')},[t.title,t.claim,t.resolution,t.status,book?.title,...(t.evidence||[]).map(e=>e.note)]);
  }
  return out.sort((a,b)=>b.score-a.score||a.title.localeCompare(b.title)||a.kind.localeCompare(b.kind));
}
