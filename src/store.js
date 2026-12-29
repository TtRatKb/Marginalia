import JSZip from 'jszip';
import {validReaction} from './reactions.js';
import {validTabDesign,validTabSet} from './tab-studio.js';

export const MAX_BOOK = 100 * 1024 * 1024;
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
  if (!blob.size || blob.size>MAX_BOOK) throw Error('Choose a non-empty book up to 100 MB.');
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
  state.sources=state.sources.filter(s=>s.id!==id);
  state.progress=state.progress.filter(s=>s.sourceId!==id);
  state.annotations=state.annotations.filter(s=>s.sourceId!==id);
  files.delete(id);
}
export function saveProgress(state,sourceId,location,percent) {
  if(!state.sources.some(s=>s.id===sourceId))return;
  const item={sourceId,location,percent,updatedAt:now()};
  state.progress=state.progress.filter(p=>p.sourceId!==sourceId);state.progress.push(item);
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
  if(kind==='pdf'&&a.anchor?.version===2)return schema>=2&&validPdfTextAnchor(a.anchor)&&['highlight','comment','tab'].includes(a.kind)&&isStr(a.textSnippet);
  return validLocation(a.anchor,kind)&&(kind==='epub'?['highlight','tab','comment','bookmark']:['pageNote','tab','bookmark']).includes(a.kind);
}
function unique(items,key){return items.every(x=>x&&isId(x[key]))&&new Set(items.map(x=>x[key])).size===items.length;}
export function validateManifest(m) {
  const fail=()=>{throw Error('Invalid or unsupported backup (expected schema version 1, 2, 3 or 4).');};
  if(!m||![1,2,3,4].includes(m.schemaVersion)||!isDate(m.exportedAt)||!['sources','progress','tabCategories','annotations'].every(k=>Array.isArray(m[k])))fail();
  if(!unique(m.sources,'id')||!unique(m.progress,'sourceId')||!unique(m.tabCategories,'id')||!unique(m.annotations,'id'))fail();
  const sources=new Map(m.sources.map(s=>[s.id,s])), cats=new Set(m.tabCategories.map(c=>c.id));
  const studio=m.schemaVersion===3||(m.schemaVersion===4&&(m.tabDesigns!==undefined||m.tabSets!==undefined));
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
  return Object.fromEntries(['sources','progress','tabCategories','annotations',...(studio?['tabDesigns','tabSets']:[])].map(k=>[k,m[k]]));
}
export async function exportBackup(store) {
  const {state,files}=await store.snapshot();
  const manifest={schemaVersion:state.annotations.some(a=>a.kind==='reaction')?4:state.tabDesigns||state.tabSets?3:2,exportedAt:now(),...state};
  validateManifest(manifest);
  const zip=new JSZip();zip.file('manifest.json',JSON.stringify(manifest,null,2));
  for(const s of state.sources){const blob=files.get(s.id);if(!blob)throw Error('Missing local book: '+s.title);zip.file('books/'+s.id,await blob.arrayBuffer());}
  return zip.generateAsync({type:'blob',compression:'STORE'});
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
  return {data,files};
}
export function mergeBackup(state,files,backup) {
  const {data,files:incoming}=backup;
  if(data.sources.some(s=>state.sources.some(old=>old.id===s.id||old.fileFingerprint===s.fileFingerprint)))throw Error('Backup contains a book already in this library. Nothing was restored.');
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
  state.progress.push(...data.progress);state.annotations.push(...data.annotations);
}
