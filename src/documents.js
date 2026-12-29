import {assertRecallDeletable} from './recall.js';
import {assertIdeaDeletable} from './idea-lifecycle.js';
import {attachmentOf,attachmentText} from './attachments.js';
import {clearOrganizationEntity} from './organization.js';
import {assertUnlinked} from './connections.js';
import {thoughtText} from './thoughts.js';
export const blockTypes=[['paragraph','Text'],['heading','Heading'],['bullet','Bullet'],['check','Checklist'],['quote','Quote'],['thought','Thought'],['attachment','Attachment']];
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v);
const date=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const unique=items=>new Set(items.map(x=>x?.id)).size===items.length;
const validTitle=v=>typeof v==='string'&&v.trim().length>0&&v.length<=200;
export function validBlock(b,state){
  if(b?.type==='attachment')return id(b.id)&&id(b.attachmentId)&&b.text===undefined&&b.checked===undefined&&b.thoughtId===undefined&&!!attachmentOf(state,b.attachmentId);
  if(b?.type==='thought')return b.attachmentId===undefined&& id(b.id)&&id(b.thoughtId)&&b.text===undefined&&b.checked===undefined&&!!state?.thoughts?.some(t=>t.id===b.thoughtId);
  return b&&b.attachmentId===undefined&&b.thoughtId===undefined&&id(b.id)&&blockTypes.some(([type])=>type===b.type)&&typeof b.text==='string'&&b.text.length<=50000&&(b.type==='check'?typeof b.checked==='boolean':b.checked===undefined);
}
function validContent(d,state){return d&&validTitle(d.title)&&Array.isArray(d.blocks)&&unique(d.blocks)&&d.blocks.every(b=>validBlock(b,state));}
export function validDocument(d,state){
  return validContent(d,state)&&id(d.id)&&date(d.createdAt)&&date(d.updatedAt)&&Array.isArray(d.revisions)&&unique(d.revisions)&&d.revisions.every(r=>validContent(r,state)&&id(r.id)&&date(r.savedAt));
}
export function makeBlock(type='paragraph',thoughtId=''){if(type==='attachment')return {id:crypto.randomUUID(),type,attachmentId:thoughtId};if(type==='thought')return {id:crypto.randomUUID(),type,thoughtId};return {id:crypto.randomUUID(),type,text:'',...(type==='check'?{checked:false}:{})};}
export function documentDraft(d){
  return d?{id:d.id,title:d.title,blocks:structuredClone(d.blocks)}:{id:crypto.randomUUID(),title:'',blocks:[makeBlock()]};
}
const sameContent=(a,b)=>a.title===b.title&&JSON.stringify(a.blocks)===JSON.stringify(b.blocks);
export function saveDocument(state,draft,expected,timestamp){
  const old=state.documents?.find(d=>d.id===draft.id);
  if((old?.updatedAt??null)!==expected)throw Error('This document changed in another view. Reopen it before saving.');
  const fields={id:draft.id,title:draft.title.trim(),blocks:structuredClone(draft.blocks)};
  if(old&&sameContent(old,fields))return old;
  const revisions=old?[...old.revisions,{id:crypto.randomUUID(),savedAt:old.updatedAt,title:old.title,blocks:structuredClone(old.blocks)}]:[];
  const d={...fields,createdAt:old?.createdAt||timestamp,updatedAt:timestamp,revisions};
  if(!validDocument(d,state))throw Error('Enter a document title and valid text blocks.');
  state.documents??=[];
  if(old)state.documents[state.documents.indexOf(old)]=d;else state.documents.push(d);
  return d;
}
export function restoreDocumentRevision(state,docId,revisionId,expected,timestamp){
  const d=state.documents?.find(x=>x.id===docId),r=d?.revisions.find(x=>x.id===revisionId);
  if(!r)throw Error('Version no longer exists.');
  return saveDocument(state,{id:docId,title:r.title,blocks:r.blocks},expected,timestamp);
}
export function findDocuments(state,query=''){
  const terms=query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return [...(state.documents||[])].filter(d=>{
    const text=[d.title,...d.blocks.map(b=>b.type==='thought'?thoughtText(state,b):b.type==='attachment'?attachmentText(state,b.attachmentId):b.text)].join('\n').toLocaleLowerCase();
    return terms.every(t=>text.includes(t));
  }).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)||a.title.localeCompare(b.title));
}
export function deleteDocument(state,id,expected){
  const d=state.documents?.find(d=>d.id===id);
  if(!d||d.updatedAt!==expected)throw Error('This document changed. Reopen it before deleting.');
  assertUnlinked(state,{kind:'document',id:id});
  assertIdeaDeletable(state,{kind:'document',id});assertRecallDeletable(state,{kind:'document',id});
  clearOrganizationEntity(state,{kind:'document',id:id});
  state.documents=state.documents.filter(d=>d.id!==id);
}
