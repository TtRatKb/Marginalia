import {assertRecallDeletable} from './recall.js';
import {assertIdeaDeletable} from './idea-lifecycle.js';
import {attachmentOf,attachmentText} from './attachments.js';
import {clearOrganizationEntity} from './organization.js';
import {assertUnlinked} from './connections.js';
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v);
const date=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const content=v=>v&&typeof v.title==='string'&&v.title.trim()&&v.title.length<=200&&typeof v.body==='string'&&v.body.trim()&&v.body.length<=50000;
export function validThought(t,state){
  if(!content(t)||!id(t.id)||!date(t.createdAt)||!date(t.updatedAt)||!Array.isArray(t.sources)||!Array.isArray(t.revisions))return false;
  if(t.attachmentIds!==undefined&&(!Array.isArray(state.attachments)||!Array.isArray(t.attachmentIds)||new Set(t.attachmentIds).size!==t.attachmentIds.length||!t.attachmentIds.every(id=>!!attachmentOf(state,id))))return false;
  const keys=t.sources.map(r=>r?.sourceId+':'+(r?.annotationId||''));
  return new Set(keys).size===keys.length&&t.sources.every(r=>r&&state.sources.some(s=>s.id===r.sourceId)&&(r.annotationId===undefined||state.annotations.some(a=>a.id===r.annotationId&&a.sourceId===r.sourceId)))&&
    new Set(t.revisions.map(r=>r?.id)).size===t.revisions.length&&t.revisions.every(r=>content(r)&&id(r.id)&&date(r.savedAt));
}
export function saveThought(state,draft,expected,timestamp){
  const old=state.thoughts?.find(t=>t.id===draft.id);
  if((old?.updatedAt??null)!==expected)throw Error('This thought changed. Reopen it before saving.');
  const fields={id:draft.id,title:draft.title.trim(),body:draft.body.trim(),sources:structuredClone(draft.sources)};
  const attachments=draft.attachmentIds??old?.attachmentIds;if(attachments?.length||attachments!==undefined&&state.attachments)fields.attachmentIds=structuredClone(attachments);
  if(old&&JSON.stringify(old.attachmentIds||[])===JSON.stringify(fields.attachmentIds||[])&&old.title===fields.title&&old.body===fields.body&&JSON.stringify(old.sources)===JSON.stringify(fields.sources))return old;
  const revisions=old?[...old.revisions]:[];
  if(old&&(old.title!==fields.title||old.body!==fields.body))revisions.push({id:crypto.randomUUID(),title:old.title,body:old.body,savedAt:old.updatedAt});
  const t={...fields,createdAt:old?.createdAt||timestamp,updatedAt:timestamp,revisions};
  if(!validThought(t,state))throw Error('Enter a title, thought and valid source links.');
  state.thoughts??=[];if(old)state.thoughts[state.thoughts.indexOf(old)]=t;else state.thoughts.push(t);
  return t;
}
export function restoreThoughtRevision(state,thoughtId,revisionId,expected,timestamp){
  const t=state.thoughts?.find(t=>t.id===thoughtId),r=t?.revisions.find(r=>r.id===revisionId);
  if(!r)throw Error('Version no longer exists.');
  return saveThought(state,{id:t.id,title:r.title,body:r.body,sources:t.sources,attachmentIds:t.attachmentIds},expected,timestamp);
}
export function findThoughts(state,query=''){
  const terms=query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return [...(state.thoughts||[])].filter(t=>terms.every(q=>(t.title+' '+t.body+' '+(t.attachmentIds||[]).map(id=>attachmentText(state,id)).join(' ')).toLocaleLowerCase().includes(q))).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)||a.title.localeCompare(b.title));
}
export function deleteThought(state,thoughtId,expected){
  const t=state.thoughts?.find(t=>t.id===thoughtId);
  if(!t||t.updatedAt!==expected)throw Error('This thought changed. Reopen it before deleting.');
  if(state.documents?.some(d=>[d,...d.revisions].some(v=>v.blocks.some(b=>b.thoughtId===thoughtId))))throw Error('This thought is referenced by a document or its history. Remove the referencing document and its history before deleting the thought.');
  assertUnlinked(state,{kind:'thought',id:thoughtId});
  assertIdeaDeletable(state,{kind:'thought',id:thoughtId});assertRecallDeletable(state,{kind:'thought',id:thoughtId});
  clearOrganizationEntity(state,{kind:'thought',id:thoughtId});
  state.thoughts=state.thoughts.filter(t=>t.id!==thoughtId);
}
export const thoughtText=(state,b)=>{const t=state.thoughts?.find(t=>t.id===b.thoughtId);return t?t.title+' '+t.body:'';};
