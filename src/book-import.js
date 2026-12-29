import JSZip from 'jszip';
import {MAX_BOOK,MAX_BACKUP} from './store.js';

const bookName=name=>/\.(epub|pdf)$/i.test(name);
const filename=path=>path.split('/').pop();
const ignored=path=>path.split('/').some(part=>part==='__MACOSX'||part==='.DS_Store'||part.startsWith('._'));
// Extract one entry at a time; stop decoding before an entry exceeds its budget.
function readEntry(entry,limit){
  return new Promise((resolve,reject)=>{
    const chunks=[];let size=0,stopped=false;
    const stream=entry.internalStream('uint8array');
    stream.on('data',chunk=>{
      if(stopped)return;
      size+=chunk.byteLength;
      if(size>limit){stopped=true;stream.pause();reject(Error('ZIP contents exceed the allowed import size.'));return;}
      chunks.push(chunk);
    }).on('error',reject).on('end',()=>{if(!stopped)resolve(new Blob(chunks));}).resume();
  });
}
export async function* expandBookFile(file){
  if(!/\.zip$/i.test(file.name)){yield {file};return;}
  if(!file.size)throw Error('This ZIP is empty (0 bytes). Save it locally and try again.');
  if(file.size>MAX_BACKUP)throw Error('Choose a book ZIP up to 500 MB.');
  let zip;
  try{zip=await JSZip.loadAsync(await file.arrayBuffer());}catch(e){if(e.name==='NotReadableError')throw e;throw Error('This ZIP could not be opened. Check that it is a valid, unencrypted archive.');}
  // A ZIP with an EPUB at its root is already an EPUB container; preserve its bytes.
  if(zip.file('mimetype')&&zip.file('META-INF/container.xml')){
    yield {file:new File([file],file.name.replace(/\.zip$/i,'.epub'),{type:'application/epub+zip'})};return;
  }
  const entries=Object.values(zip.files).filter(e=>!e.dir&&!ignored(e.name));
  // macOS may compress an EPUB package directory instead of an ordinary .epub file.
  const packages=entries.filter(e=>/\.epub\/META-INF\/container\.xml$/i.test(e.name)).map(e=>e.name.slice(0,-'META-INF/container.xml'.length)).filter(prefix=>!!zip.file(prefix+'mimetype'));
  const candidates=entries.filter(e=>bookName(e.name)&&!packages.some(prefix=>e.name.startsWith(prefix)));
  if(!candidates.length&&!packages.length)throw Error('No EPUB or PDF books found in this ZIP. Use a ZIP containing your books, not a Marginalia backup.');
  let remaining=MAX_BACKUP;
  for(const entry of candidates){
    const name=filename(entry.name);
    try{
      const data=await readEntry(entry,Math.min(MAX_BOOK,remaining));remaining-=data.size;
      yield {file:new File([data],name,{type:/\.epub$/i.test(name)?'application/epub+zip':'application/pdf'})};
    }catch(error){yield {name,error};}
  }
  for(const prefix of packages){
    const name=filename(prefix.slice(0,-1));
    try{
      const epub=new JSZip();let used=0;
      const contents=entries.filter(e=>e.name.startsWith(prefix));
      const mime=await readEntry(zip.file(prefix+'mimetype'),Math.min(1024,remaining));
      if(await mime.text()!=='application/epub+zip')throw Error('This EPUB package has an invalid mimetype.');
      epub.file('mimetype',await mime.arrayBuffer(),{compression:'STORE'});used+=mime.size;remaining-=mime.size;
      for(const entry of contents){
        const path=entry.name.slice(prefix.length);if(path==='mimetype')continue;
        const data=await readEntry(entry,Math.min(MAX_BOOK-used,remaining));used+=data.size;remaining-=data.size;
        epub.file(path,await data.arrayBuffer(),{compression:'STORE'});
      }
      const data=await epub.generateAsync({type:'blob',compression:'STORE'});
      if(data.size>MAX_BOOK)throw Error('This EPUB package exceeds the 250 MB limit.');
      yield {file:new File([data],name,{type:'application/epub+zip'})};
    }catch(error){yield {name,error};}
  }
}
