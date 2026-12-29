export const MAX_ATTACHMENT=25*1024*1024;
const types={png:'image/png',jpeg:'image/jpeg',webp:'image/webp',pdf:'application/pdf'};
const extensions={png:/\.png$/i,jpeg:/\.jpe?g$/i,webp:/\.webp$/i,pdf:/\.pdf$/i};
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v);
const date=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
export const attachmentKey=id=>'attachment:'+id;
export const attachmentMime=kind=>types[kind];
export const attachmentOf=(state,id)=>state?.attachments?.find(a=>a.id===id);
export const attachmentText=(state,id)=>{const a=attachmentOf(state,id);return a?[a.title,a.filename,a.description].join(' '):'';};
export const attachmentKindLabel=kind=>kind==='pdf'?'PDF':kind.toUpperCase();
export function validAttachment(a){
  return a&&id(a.id)&&Object.hasOwn(types,a.kind)&&typeof a.title==='string'&&!!a.title.trim()&&a.title.length<=200&&typeof a.description==='string'&&a.description.length<=10000&&typeof a.filename==='string'&&a.filename.length<=255&&!/[\\/\x00-\x1f]/.test(a.filename)&&extensions[a.kind].test(a.filename)&&Number.isSafeInteger(a.size)&&a.size>0&&a.size<=MAX_ATTACHMENT&&typeof a.fileFingerprint==='string'&&/^[a-f0-9]{64}$/.test(a.fileFingerprint)&&date(a.createdAt)&&date(a.updatedAt);
}
export function validAttachments(items){
  return Array.isArray(items)&&items.every(validAttachment)&&new Set(items.map(a=>a.id)).size===items.length&&new Set(items.map(a=>a.fileFingerprint)).size===items.length;
}
export async function detectAttachment(blob,filename){
  if(!blob.size||blob.size>MAX_ATTACHMENT)throw Error('Choose a non-empty PNG, JPEG, WebP or PDF up to 25 MB.');
  if(typeof filename!=='string'||filename.length>255||/[\\/\x00-\x1f]/.test(filename))throw Error('Invalid attachment filename.');
  const h=new Uint8Array(await blob.slice(0,1024).arrayBuffer()),starts=bytes=>bytes.every((b,i)=>h[i]===b);
  const ascii=(start,end)=>new TextDecoder().decode(h.slice(start,end));
  let kind;
  if(starts([137,80,78,71,13,10,26,10]))kind='png';
  else if(starts([255,216,255]))kind='jpeg';
  else if(ascii(0,4)==='RIFF'&&ascii(8,12)==='WEBP')kind='webp';
  else if(ascii(0,1024).includes('%PDF-'))kind='pdf';
  if(!kind||!extensions[kind].test(filename))throw Error('Unsupported or mismatched attachment. Choose a PNG, JPEG, WebP or PDF.');
  return kind;
}
export function addAttachment(state,files,a,blob){
  if(!validAttachment(a)||!blob||blob.size!==a.size)throw Error('Invalid attachment.');
  if(state.attachments?.some(old=>old.id===a.id||old.fileFingerprint===a.fileFingerprint))throw Error('This attachment is already saved. Reuse it instead.');
  state.attachments??=[];state.attachments.push(a);files.put(blob,attachmentKey(a.id));
}
export function updateAttachment(state,id,expected,fields,timestamp){
  const old=attachmentOf(state,id);if(!old||old.updatedAt!==expected)throw Error('This attachment changed. Reopen it before saving.');
  const next={...old,title:fields.title.trim(),description:fields.description.trim(),updatedAt:timestamp};
  if(!validAttachment(next))throw Error('Enter a valid title and description.');
  state.attachments[state.attachments.indexOf(old)]=next;return next;
}
export function attachmentReferences(state,id){
  const docs=(state.documents||[]).filter(d=>[d,...d.revisions].some(v=>v.blocks.some(b=>b.attachmentId===id)));
  const thoughts=(state.thoughts||[]).filter(t=>t.attachmentIds?.includes(id));
  return {docs,thoughts};
}
export function removeAttachment(state,files,id,expected){
  const a=attachmentOf(state,id);if(!a||a.updatedAt!==expected)throw Error('This attachment changed. Reopen it before deleting.');
  const refs=attachmentReferences(state,id);if(refs.docs.length||refs.thoughts.length)throw Error('This attachment is referenced by a thought, document or document history. Remove those references first.');
  state.attachments=state.attachments.filter(a=>a.id!==id);files.delete(attachmentKey(id));
}
export function attachmentConflict(state,data){return !!data.attachments?.some(a=>state.attachments?.some(old=>old.id===a.id||old.fileFingerprint===a.fileFingerprint));}
