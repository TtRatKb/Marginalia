export const blockTypes=[['paragraph','Text'],['heading','Heading'],['bullet','Bullet'],['check','Checklist'],['quote','Quote']];
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v);
const date=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const unique=items=>new Set(items.map(x=>x?.id)).size===items.length;
const validTitle=v=>typeof v==='string'&&v.trim().length>0&&v.length<=200;
export function validBlock(b){
  return b&&id(b.id)&&blockTypes.some(([type])=>type===b.type)&&typeof b.text==='string'&&b.text.length<=50000&&(b.type==='check'?typeof b.checked==='boolean':b.checked===undefined);
}
function validContent(d){return d&&validTitle(d.title)&&Array.isArray(d.blocks)&&unique(d.blocks)&&d.blocks.every(validBlock);}
export function validDocument(d){
  return validContent(d)&&id(d.id)&&date(d.createdAt)&&date(d.updatedAt)&&Array.isArray(d.revisions)&&unique(d.revisions)&&d.revisions.every(r=>validContent(r)&&id(r.id)&&date(r.savedAt));
}
export function makeBlock(type='paragraph'){return {id:crypto.randomUUID(),type,text:'',...(type==='check'?{checked:false}:{})};}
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
  if(!validDocument(d))throw Error('Enter a document title and valid text blocks.');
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
    const text=[d.title,...d.blocks.map(b=>b.text)].join('\n').toLocaleLowerCase();
    return terms.every(t=>text.includes(t));
  }).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)||a.title.localeCompare(b.title));
}
export function deleteDocument(state,id,expected){
  const d=state.documents?.find(d=>d.id===id);
  if(!d||d.updatedAt!==expected)throw Error('This document changed. Reopen it before deleting.');
  state.documents=state.documents.filter(d=>d.id!==id);
}
