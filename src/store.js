import {validRecallCards,recallConflict} from './recall.js';
import {validIdeaLifecycles,lifecycleConflict} from './idea-lifecycle.js';
import {validPdfInkAnchor} from './pdf-geometry.js';
import {validAttachments,detectAttachment,attachmentKey,attachmentMime,addAttachment,attachmentConflict} from './attachments.js';
import {validRules,cleanupRules,ruleConflict} from './organization-rules.js';
import {validOrganization,organizationConflict,clearOrganizationEntity} from './organization.js';
import {validNetwork} from './connections.js';
import {validThought} from './thoughts.js';
import {validDocument} from './documents.js';
import {validTheory} from './theories.js';
import JSZip from 'jszip';
import {validReaction} from './reactions.js';
import {validTabDesign,validTabSet} from './tab-studio.js';

export const MAX_BOOK = 250 * 1024 * 1024;
export const MAX_BACKUP = 500 * 1024 * 1024;
export const now = () => new Date().toISOString();
export const uid = () => crypto.randomUUID();
export const defaults = () => ({
  sources: [], progress: [], annotations: [],
  tabCategories: [
    {id:'fiction-favourite', name:'Favourite moment', color:'#b96a82', scope:'Fiction', createdAt:now()},
    {id:'fiction-theory', name:'Theory', color:'#77659d', scope:'Fiction', createdAt:now()},
    {id:'knowledge-insight', name:'Insight', color:'#638b78', scope:'Knowledge', createdAt:now()},
    {id:'knowledge-question', name:'Question', color:'#bd864d', scope:'Knowledge', createdAt:now()}
  ]
});
const req = r => new Promise((resolve,reject) => {r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
const done = t => new Promise((resolve,reject)=>{t.oncomplete=resolve;t.onabort=()=>reject(t.error || new Error('Storage transaction aborted'));t.onerror=()=>{};});
export async function openStore(name='marginalia-v1') {
  const request = indexedDB.open(name,1);
  request.onupgradeneeded=()=>{request.result.createObjectStore('meta');request.result.createObjectStore('files');};
  const db=await req(request);
  return {
    close:()=>db.close(),
    async read(){const t=db.transaction('meta');return (await req(t.objectStore('meta').get('state'))) || defaults();},
    async file(id){return req(db.transaction('files').objectStore('files').get(id));},
    async snapshot(){const t=db.transaction(['meta','files']); const meta=req(t.objectStore('meta').get('state')); const keys=req(t.objectStore('files').getAllKeys());const values=req(t.objectStore('files').getAll());const [state,k,v]=await Promise.all([meta,keys,values]);return {state:state||defaults(),files:new Map(k.map((id,i)=>[id,v[i]]))};},
    async change(fn) {
      const t=db.transaction(['meta','files'],'readwrite'), finished=done(t);
      try {
        const meta=t.objectStore('meta'), files=t.objectStore('files');
        const state=(await req(meta.get('state'))) || defaults();
        fn(state,files);
        cleanupRules(state);
        meta.put(state,'state');
        await finished;
        return state;
      } catch(e){try{t.abort();}catch{} await finished.catch(()=>{});throw e;}
    }
  };
}
export async function fingerprint(blob) {
  const hash=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}
export async function detectBook(blob, filename, checkExtension=true) {
  if (!blob.size) throw Error('This file is empty (0 bytes). If it is stored in iCloud Drive or another cloud folder, download it to your device and select the downloaded EPUB or PDF. If it still shows 0 bytes, compress the book into a ZIP and import that instead.');
  if (blob.size>MAX_BOOK) throw Error('This book is '+(blob.size/1024/1024).toFixed(1)+' MB. The current limit is '+(MAX_BOOK/1024/1024)+' MB per book.');
  const head=new Uint8Array(await blob.slice(0,1024).arrayBuffer());
  if (new TextDecoder().decode(head).includes('%PDF-')) {
    if(checkExtension && !/\.pdf$/i.test(filename))throw Error('The file contents do not match its extension.');
    return 'pdf';
  }
  if(head[0]===80&&head[1]===75) {
    if(checkExtension && !/\.epub$/i.test(filename))throw Error('Choose an EPUB or PDF file.');
    const zip=await JSZip.loadAsync(blob.arrayBuffer ? await blob.arrayBuffer() : blob);
    if(await zip.file('mimetype')?.async('string')!=='application/epub+zip'||!zip.file('META-INF/container.xml'))throw Error('This is not a valid EPUB.');
    if(zip.file('META-INF/encryption.xml')) {
      const xml=await zip.file('META-INF/encryption.xml').async('string');
      const methods=[...xml.matchAll(/Algorithm\s*=\s*["']([^"']+)/g)].map(x=>x[1]);
      if(!methods.length||methods.some(m=>!['http://www.idpf.org/2008/embedding','http://ns.adobe.com/pdf/enc#RC'].includes(m)))throw Error('Encrypted or DRM-protected EPUBs are not supported.');
    }
    return 'epub';
  }
  throw Error('Unsupported or damaged file. Choose a DRM-free EPUB or PDF.');
}
export function addSource(state,files,source,blob) {
  if(state.sources.some(s=>s.id===source.id||s.fileFingerprint===source.fileFingerprint))throw Error('This book is already in your library.');
  state.sources.push(source); files.put(blob,source.id);
}
export function removeSource(state,files,id) {
  if(state.thoughts?.some(t=>t.sources.some(r=>r.sourceId===id)))throw Error('This book is linked to a thought. Unlink it in Thoughts before removing it.');
  clearOrganizationEntity(state,{kind:"book",id});
  state.sources=state.sources.filter(s=>s.id!==id);
  state.progress=state.progress.filter(s=>s.sourceId!==id);
  state.annotations=state.annotations.filter(s=>s.sourceId!==id);
  if(state.readingSessions)state.readingSessions=state.readingSessions.filter(s=>s.sourceId!==id);
  if(state.theories)state.theories=state.theories.filter(t=>t.sourceId!==id);
  files.delete(id);
}
export function sessionsFor(state,sourceId){
  return (state.readingSessions||[]).filter(s=>s.sourceId===sourceId).sort((a,b)=>a.number-b.number);
}
export function activeSession(state,sourceId){
  const book=state.sources.find(s=>s.id===sourceId);
  return state.readingSessions?.find(s=>s.sourceId===sourceId&&s.id===book?.activeSessionId);
}
export function ensureReadingSession(state,sourceId){
  const book=state.sources.find(s=>s.id===sourceId);if(!book)throw Error('Book no longer exists.');
  const existing=activeSession(state,sourceId);if(existing)return existing;
  if(sessionsFor(state,sourceId).length)throw Error('Active reading session is missing.');
  const progress=state.progress.find(p=>p.sourceId===sourceId);
  const startedAt=book.createdAt||now(),session={id:uid(),sourceId,number:1,startedAt,updatedAt:now(),...(progress?{progress:structuredClone(progress)}:{})};
  state.readingSessions??=[];state.readingSessions.push(session);book.activeSessionId=session.id;
  for(const a of state.annotations)if(a.sourceId===sourceId)a.sessionId=session.id;
  return session;
}
export function selectReadingSession(state,sourceId,sessionId){
  const book=state.sources.find(s=>s.id===sourceId),session=state.readingSessions?.find(s=>s.id===sessionId&&s.sourceId===sourceId);
  if(!book||!session)throw Error('Reading session no longer exists.');
  book.activeSessionId=session.id;
  state.progress=state.progress.filter(p=>p.sourceId!==sourceId);
  if(session.progress)state.progress.push(structuredClone(session.progress));
  return session;
}
export function startReread(state,sourceId){
  ensureReadingSession(state,sourceId);
  const number=Math.max(...sessionsFor(state,sourceId).map(s=>s.number))+1;
  const session={id:uid(),sourceId,number,startedAt:now(),updatedAt:now()};
  state.readingSessions.push(session);return selectReadingSession(state,sourceId,session.id);
}
export function setSessionFinished(state,sourceId,sessionId,finished){
  const session=state.readingSessions?.find(s=>s.id===sessionId&&s.sourceId===sourceId);
  if(!session)throw Error('Reading session no longer exists.');
  if(finished)session.completedAt=now();else delete session.completedAt;
  session.updatedAt=now();
}
export function sessionAnnotations(state,sourceId,includeEarlier=false){
  const current=activeSession(state,sourceId);
  if(!current)return state.annotations.filter(a=>a.sourceId===sourceId);
  const ids=new Set([current.id,...(includeEarlier?sessionsFor(state,sourceId).filter(s=>s.number<current.number).map(s=>s.id):[])]);
  return state.annotations.filter(a=>a.sourceId===sourceId&&ids.has(a.sessionId));
}
export function saveProgress(state,sourceId,location,percent,sessionId){
  if(!state.sources.some(s=>s.id===sourceId))return;
  const session=activeSession(state,sourceId);
  // A late relocation from the previously open reader must never overwrite a reread.
  if(sessionId!==undefined&&session?.id!==sessionId)return;
  const item={sourceId,location,percent,updatedAt:now()};
  state.progress=state.progress.filter(p=>p.sourceId!==sourceId);state.progress.push(item);
  if(session){session.progress=structuredClone(item);session.updatedAt=item.updatedAt;}
}
const isStr=v=>typeof v==='string'&&v.length>0;
const isDate=v=>isStr(v)&&Number.isFinite(Date.parse(v));
const isId=v=>isStr(v)&&/^[a-zA-Z0-9_-]{1,128}$/.test(v);
const color=v=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v);
const cfi=v=>isStr(v)&&v.startsWith('epubcfi(')&&v.endsWith(')');
export function validLocation(v,kind) {
  return v&&v.version===1&&v.format===kind&&(kind==='epub'?cfi(v.cfi)&&['href','prefix','suffix'].every(k=>v[k]===undefined||(typeof v[k]==='string'&&v[k].length<=(k==='href'?2048:48))):Number.isSafeInteger(v.page)&&v.page>=1);
}
// Version 1 positions remain unchanged. Version 2 PDF annotation anchors add page-relative bounds.
function validPdfTextAnchor(a){
  return a?.format==='pdf'&&a.version===2&&Number.isSafeInteger(a.page)&&a.page>=1&&Array.isArray(a.rects)&&a.rects.length>0&&a.rects.length<=512&&a.rects.every(r=>r&&['left','top','right','bottom'].every(k=>Number.isFinite(r[k])&&r[k]>=0&&r[k]<=1)&&r.left<r.right&&r.top<r.bottom);
}
function validAnnotation(a,kind,schema){
  if(a.kind==='reaction')return schema>=4&&validReaction(a.emoji)&&isStr(a.textSnippet)&&a.categoryId===undefined&&(kind==='epub'?validLocation(a.anchor,kind):validPdfTextAnchor(a.anchor));
  if(a.emoji!==undefined)return false;
  if(kind==='pdf'&&a.anchor?.version===3)return schema>=14&&validPdfInkAnchor(a.anchor)&&['highlight','comment','tab'].includes(a.kind);
  if(kind==='pdf'&&a.anchor?.version===2)return schema>=2&&validPdfTextAnchor(a.anchor)&&['highlight','comment','tab'].includes(a.kind)&&isStr(a.textSnippet);
  return validLocation(a.anchor,kind)&&(kind==='epub'?['highlight','tab','comment','bookmark']:['pageNote','tab','bookmark']).includes(a.kind);
}
function unique(items,key){return items.every(x=>x&&isId(x[key]))&&new Set(items.map(x=>x[key])).size===items.length;}
export function validateManifest(m) {
  const fail=()=>{throw Error('Invalid or unsupported backup (expected schema version 1–16).');};
  if(!m||![1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16].includes(m.schemaVersion)||!isDate(m.exportedAt)||!['sources','progress','tabCategories','annotations'].every(k=>Array.isArray(m[k])))fail();
  if(!unique(m.sources,'id')||!unique(m.progress,'sourceId')||!unique(m.tabCategories,'id')||!unique(m.annotations,'id'))fail();
  const sources=new Map(m.sources.map(s=>[s.id,s])), cats=new Set(m.tabCategories.map(c=>c.id));
  const studio=m.schemaVersion===3||(m.schemaVersion>=4&&(m.tabDesigns!==undefined||m.tabSets!==undefined));
  if(studio&&(!Array.isArray(m.tabDesigns)||!Array.isArray(m.tabSets)||!unique(m.tabDesigns,'id')||!unique(m.tabSets,'id')||m.tabDesigns.some(d=>!validTabDesign(d)||!isDate(d.createdAt))||m.tabSets.some(s=>!validTabSet(s,cats)||!isDate(s.createdAt))))fail();
  if(!studio&&(m.tabDesigns!==undefined||m.tabSets!==undefined))fail();
  const designs=new Set((m.tabDesigns||[]).map(d=>d.id)),sets=new Set((m.tabSets||[]).map(s=>s.id));
  if(m.tabCategories.some(c=>c.designId!==undefined&&!designs.has(c.designId))||m.sources.some(s=>s.tabSetId!==undefined&&!sets.has(s.tabSetId)))fail();
  const timestamps=x=>isDate(x.createdAt)&&isDate(x.updatedAt);
  if(m.sources.some(s=>!['epub','pdf'].includes(s.kind)||!isStr(s.title)||!isStr(s.filename)||!/^[a-f0-9]{64}$/.test(s.fileFingerprint)||!timestamps(s)|| (s.author!==undefined&&typeof s.author!=='string') || (s.cover!==undefined&&!(typeof s.cover==='string'&&/^data:image\/(png|jpeg|webp|gif);base64,/.test(s.cover)))))fail();
  if(new Set(m.sources.map(s=>s.fileFingerprint)).size!==m.sources.length)fail();
  if(m.tabCategories.some(c=>!isStr(c.name)||!color(c.color)||!isDate(c.createdAt)||(c.scope!==undefined&&typeof c.scope!=='string')))fail();
  if(m.progress.some(p=>!sources.has(p.sourceId)||!validLocation(p.location,sources.get(p.sourceId).kind)||!isDate(p.updatedAt)||(p.percent!==undefined&&(!Number.isFinite(p.percent)||p.percent<0||p.percent>100))))fail();
  if(m.annotations.some(a=>!sources.has(a.sourceId)||!validAnnotation(a,sources.get(a.sourceId).kind,m.schemaVersion)||!timestamps(a)|| (a.kind==='tab'&&!cats.has(a.categoryId))|| (a.categoryId!==undefined&&!cats.has(a.categoryId))||['textSnippet','body'].some(k=>a[k]!==undefined&&typeof a[k]!=='string')))fail();
  if(m.annotations.some(a=>a.favourite!==undefined&&(m.schemaVersion<6||typeof a.favourite!=='boolean')))fail();
  const sessionData=m.schemaVersion===5||(m.schemaVersion>=6&&m.readingSessions!==undefined);
  if(sessionData){
    if(!Array.isArray(m.readingSessions)||!unique(m.readingSessions,'id'))fail();
    const byId=new Map(m.readingSessions.map(s=>[s.id,s])),numbers=new Set();
    for(const s of m.readingSessions){
      const book=sources.get(s.sourceId),key=s.sourceId+':'+s.number;
      if(!book||!Number.isSafeInteger(s.number)||s.number<1||numbers.has(key)||!isDate(s.startedAt)||!isDate(s.updatedAt)||(s.completedAt!==undefined&&!isDate(s.completedAt)))fail();
      numbers.add(key);
      if(s.progress!==undefined&&(!s.progress||s.progress.sourceId!==s.sourceId||!validLocation(s.progress.location,book.kind)||!isDate(s.progress.updatedAt)||(s.progress.percent!==undefined&&(!Number.isFinite(s.progress.percent)||s.progress.percent<0||s.progress.percent>100))))fail();
    }
    const sessionSources=new Set(m.readingSessions.map(s=>s.sourceId));
    for(const book of m.sources){
      const active=byId.get(book.activeSessionId),p=m.progress.find(p=>p.sourceId===book.id);
      if(sessionSources.has(book.id)){
        if(!active||active.sourceId!==book.id||Boolean(p)!==Boolean(active.progress))fail();
        if(p&&(p.updatedAt!==active.progress.updatedAt||p.percent!==active.progress.percent||(book.kind==='epub'?p.location.cfi!==active.progress.location.cfi:p.location.page!==active.progress.location.page)))fail();
      }else if(book.activeSessionId!==undefined)fail();
    }
    if(m.annotations.some(a=>sessionSources.has(a.sourceId)?byId.get(a.sessionId)?.sourceId!==a.sourceId:a.sessionId!==undefined))fail();
  }else if(m.readingSessions!==undefined||m.sources.some(s=>s.activeSessionId!==undefined)||m.annotations.some(a=>a.sessionId!==undefined))fail();
  const theoryData=m.schemaVersion===7||(m.schemaVersion>=8&&m.theories!==undefined);
  if(theoryData&&(!Array.isArray(m.theories)||!unique(m.theories,'id')||m.theories.some(t=>!validTheory(t,m))))fail();
  if(!theoryData&&m.theories!==undefined)fail();
  const attachmentData=m.schemaVersion===13||(m.schemaVersion>=14&&m.attachments!==undefined);
  if(attachmentData&&!validAttachments(m.attachments))fail();
  if(!attachmentData&&m.attachments!==undefined)fail();
  const thoughtData=m.schemaVersion===9||(m.schemaVersion>=10&&m.thoughts!==undefined);
  if(thoughtData&&(!Array.isArray(m.thoughts)||!unique(m.thoughts,'id')||m.thoughts.some(t=>!validThought(t,m))))fail();
  if(!thoughtData&&m.thoughts!==undefined)fail();
  const documentData=m.schemaVersion===8||(m.schemaVersion>=9&&m.documents!==undefined);
  if(documentData&&(!Array.isArray(m.documents)||!unique(m.documents,'id')||m.documents.some(d=>!validDocument(d,m))))fail();
  if(!documentData&&m.documents!==undefined)fail();
  const networkData=m.schemaVersion===10||(m.schemaVersion>=11&&(m.topics!==undefined||m.connections!==undefined));
  if(networkData&&!validNetwork(m))fail();
  if(!networkData&&(m.topics!==undefined||m.connections!==undefined))fail();
  const organizationData=m.schemaVersion===11||(m.schemaVersion>=12&&(m.groups!==undefined||m.memberships!==undefined));
  if(organizationData&&!validOrganization(m))fail();
  if(!organizationData&&(m.groups!==undefined||m.memberships!==undefined))fail();
  const ruleData=m.schemaVersion===12||(m.schemaVersion>=13&&(m.rules!==undefined||m.ruleActions!==undefined));
  if(ruleData&&!validRules(m))fail();
  if(!ruleData&&(m.rules!==undefined||m.ruleActions!==undefined))fail();
  const lifecycleData=m.schemaVersion===15||(m.schemaVersion>=16&&m.ideaLifecycles!==undefined);
  if(lifecycleData&&!validIdeaLifecycles(m))fail();
  if(!lifecycleData&&m.ideaLifecycles!==undefined)fail();
  const recallData=m.schemaVersion===16;
  if(recallData&&!validRecallCards(m))fail();
  if(!recallData&&m.recallCards!==undefined)fail();
  return Object.fromEntries(['sources','progress','tabCategories','annotations',...(studio?['tabDesigns','tabSets']:[]),...(sessionData?['readingSessions']:[]),...(theoryData?['theories']:[]),...(documentData?['documents']:[]),...(thoughtData?['thoughts']:[]),...(networkData?['topics','connections']:[]),...(organizationData?['groups','memberships']:[]),...(ruleData?['rules','ruleActions']:[]),...(attachmentData?['attachments']:[]),...(lifecycleData?['ideaLifecycles']:[]),...(recallData?['recallCards']:[])].map(k=>[k,m[k]]));
}
export async function exportBackup(store) {
  const {state,files}=await store.snapshot();
  const manifest={schemaVersion:state.recallCards?16:state.ideaLifecycles?15:state.annotations.some(a=>a.anchor?.version===3&&a.anchor.format==="pdf")?14:state.attachments?13:state.rules||state.ruleActions?12:state.groups||state.memberships?11:state.topics||state.connections?10:state.thoughts?9:state.documents?8:state.theories?7:state.annotations.some(a=>a.favourite!==undefined)?6:state.readingSessions?5:state.annotations.some(a=>a.kind==='reaction')?4:state.tabDesigns||state.tabSets?3:2,exportedAt:now(),...state};
  validateManifest(manifest);
  const zip=new JSZip();zip.file('manifest.json',JSON.stringify(manifest,null,2));
  for(const s of state.sources){const blob=files.get(s.id);if(!blob)throw Error('Missing local book: '+s.title);zip.file('books/'+s.id,await blob.arrayBuffer());}
  for(const a of state.attachments||[]){const blob=files.get(attachmentKey(a.id));if(!blob||blob.size!==a.size||await fingerprint(blob)!==a.fileFingerprint)throw Error('Missing or damaged local attachment: '+a.title);zip.file('attachments/'+a.id,await blob.arrayBuffer());}
  const result=await zip.generateAsync({type:'blob',compression:'STORE'});if(result.size>MAX_BACKUP)throw Error('Backup exceeds 500 MB. Export requires a smaller library.');return result;
}
export async function readBackup(blob) {
  if(!blob.size||blob.size>MAX_BACKUP)throw Error('Choose a backup ZIP up to 500 MB.');
  const zip=await JSZip.loadAsync(await blob.arrayBuffer());
  const entry=zip.file('manifest.json');if(!entry)throw Error('Backup manifest is missing.');
  const data=validateManifest(JSON.parse(await entry.async('string')));
  const files=new Map();let total=0;
  for(const s of data.sources){
    const entry=zip.file('books/'+s.id);if(!entry)throw Error('Missing book in backup: '+s.title);
    const book=new Blob([await entry.async('uint8array')]);
    total+=book.size;if(total>MAX_BACKUP)throw Error('Backup contents exceed 500 MB.');
    if(await detectBook(book,s.filename)!==s.kind||await fingerprint(book)!==s.fileFingerprint)throw Error('Book integrity check failed: '+s.title);
    files.set(s.id,book);
  }
  for(const a of data.attachments||[]){
    const entry=zip.file('attachments/'+a.id);if(!entry)throw Error('Missing attachment in backup: '+a.title);
    const file=new Blob([await entry.async('uint8array')],{type:attachmentMime(a.kind)});
    total+=file.size;if(total>MAX_BACKUP)throw Error('Backup contents exceed 500 MB.');
    if(file.size!==a.size||await detectAttachment(file,a.filename)!==a.kind||await fingerprint(file)!==a.fileFingerprint)throw Error('Attachment integrity check failed: '+a.title);
    files.set(attachmentKey(a.id),file);
  }
  return {data,files};
}
export function mergeBackup(state,files,backup) {
  const {data,files:incoming}=backup;
  if(data.sources.some(s=>state.sources.some(old=>old.id===s.id||old.fileFingerprint===s.fileFingerprint)))throw Error('Backup contains a book already in this library. Nothing was restored.');
  if(recallConflict(state,data))throw Error('Recall card conflict. Nothing was restored.');
  if(lifecycleConflict(state,data))throw Error('Idea lifecycle conflict. Nothing was restored.');
  if(attachmentConflict(state,data))throw Error('Attachment conflict. Nothing was restored.');
  if(ruleConflict(state,data))throw Error('Organization rule conflict. Nothing was restored.');
  if(organizationConflict(state,data))throw Error('Organization conflict. Nothing was restored.');
  if(data.topics?.some(t=>state.topics?.some(old=>old.id===t.id||old.title.trim().toLocaleLowerCase()===t.title.trim().toLocaleLowerCase())))throw Error('Topic conflict. Nothing was restored.');
  if(data.connections?.some(c=>state.connections?.some(old=>old.id===c.id)))throw Error('Connection ID conflict. Nothing was restored.');
  if(data.thoughts?.some(t=>state.thoughts?.some(old=>old.id===t.id)))throw Error('Thought ID conflict. Nothing was restored.');
  if(data.documents?.some(d=>state.documents?.some(old=>old.id===d.id)))throw Error('Document ID conflict. Nothing was restored.');
  if(data.theories?.some(t=>state.theories?.some(old=>old.id===t.id)))throw Error('Theory ID conflict. Nothing was restored.');
  if(data.readingSessions?.some(s=>state.readingSessions?.some(old=>old.id===s.id)))throw Error('Reading session ID conflict. Nothing was restored.');
  if(data.annotations.some(a=>state.annotations.some(old=>old.id===a.id)))throw Error('Annotation ID conflict. Nothing was restored.');
  const pristine=!state.sources.length&&!state.annotations.length&&!state.tabDesigns?.length&&!state.tabSets?.length&&state.tabCategories.every(c=>defaults().tabCategories.some(d=>d.id===c.id&&d.name===c.name&&d.color===c.color&&d.scope===c.scope&&!c.designId));
  for(const c of data.tabCategories){
    const existing=state.tabCategories.find(x=>x.id===c.id);
    if(existing&&!pristine&&['name','color','scope','designId'].some(k=>existing[k]!==c[k]))throw Error('Tab category conflict. Nothing was restored.');
  }
  for(const [key,fields] of [['tabDesigns',['name','color','shape','opacity']],['tabSets',['name','categoryIds']]]){
    for(const entry of data[key]||[]){
      const old=state[key]?.find(x=>x.id===entry.id);
      if(old&&fields.some(k=>JSON.stringify(old[k])!==JSON.stringify(entry[k])))throw Error('Tab Studio conflict. Nothing was restored.');
    }
  }
  if(data.tabDesigns||state.tabDesigns){
    for(const key of ['tabDesigns','tabSets']){
      state[key]??=[];
      for(const entry of data[key]||[])if(!state[key].some(x=>x.id===entry.id))state[key].push(entry);
    }
  }
  if(pristine)state.tabCategories=data.tabCategories;
  else for(const c of data.tabCategories)if(!state.tabCategories.some(x=>x.id===c.id))state.tabCategories.push(c);
  for(const s of data.sources)addSource(state,files,s,incoming.get(s.id));
  if(data.attachments){state.attachments??=[];for(const a of data.attachments)addAttachment(state,files,a,incoming.get(attachmentKey(a.id)));}
  state.progress.push(...data.progress);state.annotations.push(...data.annotations);
  if(data.readingSessions){state.readingSessions??=[];state.readingSessions.push(...data.readingSessions);}
  if(data.theories){state.theories??=[];state.theories.push(...data.theories);}
  if(data.thoughts){state.thoughts??=[];state.thoughts.push(...data.thoughts);}
  if(data.documents){state.documents??=[];state.documents.push(...data.documents);}
  if(data.topics){state.topics??=[];state.connections??=[];state.topics.push(...data.topics);state.connections.push(...data.connections);}
  if(data.groups){state.groups??=[];state.memberships??=[];state.groups.push(...data.groups);state.memberships.push(...data.memberships);}
  if(data.recallCards){state.recallCards??=[];state.recallCards.push(...data.recallCards);}
  if(data.ideaLifecycles){state.ideaLifecycles??=[];state.ideaLifecycles.push(...data.ideaLifecycles);}
  if(data.rules){state.rules??=[];state.ruleActions??=[];state.rules.push(...data.rules);state.ruleActions.push(...data.ruleActions);}
}
