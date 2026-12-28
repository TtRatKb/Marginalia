const epubModule=()=>import('epubjs').then(m=>m.default);
let pdfPromise;
async function pdfModule(){
  if(!pdfPromise)pdfPromise=Promise.all([import('pdfjs-dist'),import('pdfjs-dist/build/pdf.worker.min.mjs?url')]).then(([pdf,worker])=>{pdf.GlobalWorkerOptions.workerSrc=worker.default;return pdf;});
  return pdfPromise;
}
async function epubBook(blob){
  const ePub=await epubModule();
  const book=ePub(await blob.arrayBuffer(),{openAs:'binary',replacements:'blobUrl'});
  // Never enable scripts or let document-defined links navigate outside the reader.
  book.spine.hooks.content.register(doc=>{
    doc.querySelectorAll('script,iframe,object,embed,form,meta[http-equiv]').forEach(n=>n.remove());
    doc.querySelectorAll('*').forEach(n=>{
      for(const attr of [...n.attributes]){
        if(/^on/i.test(attr.name)||(/^(href|src|xlink:href|poster|action|srcset)$/i.test(attr.name)&&/^(?:\s*[a-z][a-z0-9+.-]*:|\s*\/\/)/i.test(attr.value)&&!/^data:image\//i.test(attr.value)))n.removeAttribute(attr.name);
      }
    });
  });
  try{await Promise.race([book.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('EPUB could not be opened.')),15000))]);return book;}
  catch(e){book.destroy();throw e;}
}
async function pdfBook(blob){
  const pdf=await pdfModule();
  const loading=pdf.getDocument({data:new Uint8Array(await blob.arrayBuffer()),isEvalSupported:false,useSystemFonts:true,enableXfa:false,cMapUrl:new URL('reader-assets/cmaps/',document.baseURI).href,cMapPacked:true,standardFontDataUrl:new URL('reader-assets/standard_fonts/',document.baseURI).href});
  try{return await loading.promise;}catch(e){await loading.destroy();throw e;}
}
export async function inspectBook(blob,kind){
  if(kind==='epub'){
    const book=await epubBook(blob);
    try{
      const meta=await book.loaded.metadata;
      let cover;
      try{
        const path=await book.loaded.cover;
        if(path&&book.cover&&book.archived){
          const image=await book.archive.getBlob(book.cover);
          if(image&&image.size<=1024*1024&&/^image\/(png|jpeg|webp|gif)$/.test(image.type)){
            cover=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(image);});
          }
        }
      }catch{} // A missing or malformed cover must not prevent importing a valid book.
      return {title:meta.title?.trim(),author:meta.creator?.trim(),cover};
    }finally{book.destroy();}
  }
  const doc=await pdfBook(blob);try{return {};}finally{await doc.destroy();}
}
const themeColors={light:['#fffdf9','#2b2625'],warm:['#f5ebd9','#3c3028'],dark:['#232126','#e8e1df']};
export async function createEpubReader({blob,host,initial,onPosition,onSelection,onError,onAnnotation,theme,fontSize}){
  const book=await epubBook(blob);
  const rendition=book.renderTo(host,{width:'100%',height:'100%',flow:'paginated',spread:'none',allowScriptedContent:false,allowPopups:false});
  let alive=true, last, chapters=[], active=new Map();
  function setTheme(name){
    const [bg,fg]=themeColors[name];
    rendition.themes.override('background',bg,true);
    rendition.themes.override('color',fg,true);
    host.style.background=bg;
  }
  function setFont(size){rendition.themes.fontSize(size+'%');}
  rendition.themes.default({'body':{'font-family':'Georgia, serif','line-height':'1.65','padding':'0 16px'},'a':{'color':'inherit'}});
  setTheme(theme);setFont(fontSize);
  rendition.on('relocated',loc=>{
    if(!alive||!loc?.start?.cfi)return;
    last={version:1,format:'epub',cfi:loc.start.cfi};
    const percent=book.locations.length()>0?book.locations.percentageFromCfi(loc.start.cfi)*100:undefined;
    onPosition(last,Number.isFinite(percent)?Math.round(percent):undefined,Boolean(loc.atStart),Boolean(loc.atEnd));
  });
  rendition.on('selected',(range,contents)=>{
    const text=contents.window.getSelection()?.toString().trim();
    if(text)onSelection({version:1,format:'epub',cfi:range},text);
  });
  rendition.on('displayError',e=>onError(e));
  function flatten(items,depth=0){for(const item of items){chapters.push({label:'  '.repeat(depth)+item.label.trim(),target:item.href});if(item.subitems)flatten(item.subitems,depth+1);}}
  flatten(book.navigation?.toc||[]);
  try{await rendition.display(initial?.cfi);}catch(e){alive=false;book.destroy();throw Error('Could not render EPUB at its saved location: '+(e.message||e));}
  book.locations.generate(1400).then(()=>{if(alive&&last){let value=book.locations.percentageFromCfi(last.cfi)*100;if(Number.isFinite(value))onPosition(last,Math.round(value));}}).catch(()=>{});
  return {
    chapters, prev:()=>rendition.prev(),next:()=>rendition.next(),jump:anchor=>rendition.display(anchor.cfi||anchor.target),
    theme:setTheme,font:setFont,
    annotations(items,categories){
      const desired=new Map();
      for(const a of items){
        if(!a.textSnippet||!['highlight','comment','tab'].includes(a.kind))continue;
        const fill=a.kind==='tab'?categories.find(c=>c.id===a.categoryId)?.color||'#b96a82':a.kind==='comment'?'#ad8bc6':'#dfb758';
        if(!desired.has(a.anchor.cfi)||a.kind==='highlight')desired.set(a.anchor.cfi,fill);
      }
      for(const [anchor,fill] of active)if(desired.get(anchor)!==fill){rendition.annotations.remove(anchor,'highlight');active.delete(anchor);}
      for(const [anchor,fill] of desired)if(!active.has(anchor)){
        try{rendition.annotations.highlight(anchor,{},()=>onAnnotation(), 'marginalia-mark',{fill,'fill-opacity':'0.35','mix-blend-mode':'multiply'});active.set(anchor,fill);}catch(e){onError(Error('An annotation could not be displayed; its saved anchor is still available.'));}
      }
    },
    destroy(){alive=false;book.destroy();}
  };
}
export async function createPdfReader({blob,host,initial,onPosition,onError}){
  const doc=await pdfBook(blob);
  let page=Math.min(initial?.page||1,doc.numPages), zoom=0, alive=true, renderTask, epoch=0;
  const canvas=document.createElement('canvas');canvas.setAttribute('aria-label','PDF page');host.append(canvas);
  async function render(){
    const token=++epoch;
    if(renderTask){renderTask.cancel();try{await renderTask.promise;}catch{}}
    const p=await doc.getPage(page);if(!alive||token!==epoch)return;
    const base=p.getViewport({scale:1});
    const scale=zoom||Math.max(0.2,(host.clientWidth-24)/base.width);
    const viewport=p.getViewport({scale});
    const ratio=Math.min(devicePixelRatio||1,2,Math.sqrt(12_000_000/(viewport.width*viewport.height)));
    canvas.width=Math.ceil(viewport.width*ratio);canvas.height=Math.ceil(viewport.height*ratio);
    canvas.style.width=viewport.width+'px';canvas.style.height=viewport.height+'px';
    renderTask=p.render({canvasContext:canvas.getContext('2d'),viewport,transform:[ratio,0,0,ratio,0,0]});
    try{await renderTask.promise;}catch(e){if(e.name!=='RenderingCancelledException'&&alive)throw e;return;}
    if(alive&&token===epoch)onPosition({version:1,format:'pdf',page},Math.round(page/doc.numPages*100),page===1,page===doc.numPages,doc.numPages);
  }
  const resize=new ResizeObserver(()=>{if(!zoom&&alive)render().catch(onError);});
  try{await render();resize.observe(host);}catch(e){await doc.destroy();throw e;}
  function jump(n){page=Math.min(doc.numPages,Math.max(1,n));host.scrollTop=0;return render();}
  return {pages:doc.numPages,prev:()=>jump(page-1),next:()=>jump(page+1),jump:a=>jump(a.page),zoom:value=>{zoom=value;return render();},annotations(){},destroy(){alive=false;resize.disconnect();renderTask?.cancel();doc.destroy().catch(()=>{});}};
}
