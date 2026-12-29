import {clamp01,rangeSelection,measureText,nearestCaret,caretRange,MAX_INK_POINTS} from './pdf-geometry.js';
import {reactionBadge,samePassage} from './reactions.js';
import {quoteContext,matchesQuote,findQuoteRange} from './epub-anchors.js';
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
export async function createEpubReader({blob,host,initial,onPosition,onSelection,onError,onAnnotation,theme,fontSize,onSelectionCleared}){
  const book=await epubBook(blob);
  const rendition=book.renderTo(host,{width:'100%',height:'100%',flow:'paginated',spread:'none',allowScriptedContent:false,allowPopups:false});
  let alive=true, last, lastHref, chapters=[], active=new Map(), activeReactions=new Map(), annotationEpoch=0, locationsReady=false;
  const resolved=new Map();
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
    lastHref=loc.start.href;last={version:1,format:'epub',cfi:loc.start.cfi};
    const percent=locationsReady&&book.locations.length()>0?book.locations.percentageFromCfi(loc.start.cfi)*100:undefined;
    onPosition(last,Number.isFinite(percent)?Math.round(percent):undefined,Boolean(loc.atStart),Boolean(loc.atEnd),undefined,lastHref);
  });
  rendition.hooks.content.register(contents=>{
    // Capture before asynchronous pagination can clear the iframe's native range.
    const capture=()=>{
      if(!alive)return;
      const sel=contents.window.getSelection();
      if(!sel||sel.isCollapsed||!sel.rangeCount)return;
      const domRange=sel.getRangeAt(0),text=domRange.toString().trim();
      if(!text)return;
      const cfi=contents.cfiFromRange(domRange),href=book.spine.get(cfi)?.href;
      onSelection({version:1,format:'epub',cfi,...(href?{href}:{}),...quoteContext(domRange)},text);
    };
    contents.document.addEventListener('selectionchange',capture);
    contents.document.addEventListener('pointerup',capture);
  });
  function clearSelection(){for(const contents of rendition.getContents())contents.window.getSelection()?.removeAllRanges();}
  rendition.on('keydown',(event,contents)=>{
    if(event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||/^(INPUT|SELECT|TEXTAREA|BUTTON|A)$/.test(event.target?.tagName||'')||contents.window.getSelection()?.toString())return;
    if(event.key==='ArrowLeft'||event.key==='ArrowRight'){
      event.preventDefault();onSelectionCleared?.();
      (event.key==='ArrowLeft'?rendition.prev():rendition.next()).catch(onError);
    }
  });
  function decorateReactions(){
    for(const mark of host.querySelectorAll('[ref="epubjs-mk"][data-reaction]')){
      if(mark.classList.contains('reaction-marker'))continue;
      mark.classList.add('reaction-marker','epub-reaction-marker');
      mark.textContent=mark.dataset.reaction;mark.setAttribute('role','button');mark.tabIndex=0;
      mark.setAttribute('aria-label',mark.dataset.reactionLabel);mark.title=mark.dataset.reactionLabel;
      mark.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();onAnnotation('reaction');}});
    }
  }
  rendition.on('rendered',decorateReactions);
  rendition.on('displayError',e=>onError(e));
  function flatten(items,depth=0){for(const item of items){chapters.push({label:'  '.repeat(depth)+item.label.trim(),target:item.href});if(item.subitems)flatten(item.subitems,depth+1);}}
  flatten(book.navigation?.toc||[]);
  try{await rendition.display(initial?.cfi);}catch(e){alive=false;book.destroy();throw Error('Could not render EPUB at its saved location: '+(e.message||e));}
  const locations=book.locations.generate(1400).then(()=>{locationsReady=true;if(alive&&last){let value=book.locations.percentageFromCfi(last.cfi)*100;if(Number.isFinite(value))onPosition(last,Math.round(value),undefined,undefined,undefined,lastHref);}}).catch(()=>{});
  async function resolveAnchor(anchor,quote){
    if(!quote)return anchor.cfi;
    const key=JSON.stringify([anchor,quote]);
    if(!resolved.has(key))resolved.set(key,(async()=>{
      await locations;if(!alive)return null;
      let section;try{section=book.spine.get(anchor.href||anchor.cfi);}catch{return null;}
      if(!section)return null;
      try{
        if(book.spine.get(anchor.cfi)===section&&matchesQuote(await book.getRange(anchor.cfi),quote,anchor))return anchor.cfi;
      }catch{}
      try{const content=await section.load(book.load.bind(book)),range=findQuoteRange(content.ownerDocument,quote,anchor);return range?section.cfiFromRange(range):null;}catch{return null;}
    })());
    return resolved.get(key);
  }
  async function jump(anchor,quote){
    if(!quote)return rendition.display(anchor.cfi||anchor.target);
    const cfi=await resolveAnchor(anchor,quote);if(!alive)return;
    if(cfi)return rendition.display(cfi);
    const section=book.spine.get(anchor.href||anchor.cfi);
    if(section)await rendition.display(section.href);
    onError(Error('Exact passage not found. The annotation is preserved in your notes.'));
  }
  return {
    chapters, prev:()=>rendition.prev(),next:()=>rendition.next(),jump,clearSelection,
    jumpPercent:value=>locationsReady&&rendition.display(book.locations.cfiFromPercentage(Math.max(0,Math.min(100,value))/100)),
    theme:setTheme,font:setFont,
    async annotations(items,categories){
      const token=++annotationEpoch,desired=new Map(),reactionGroups=new Map();let missing=0;
      for(const a of items){
        if(!a.textSnippet||!['highlight','comment','tab','reaction'].includes(a.kind))continue;
        const fill=a.kind==='tab'?categories.find(c=>c.id===a.categoryId)?.color||'#b96a82':a.kind==='comment'?'#ad8bc6':'#dfb758';
        const cfi=await resolveAnchor(a.anchor,a.textSnippet);if(!alive||token!==annotationEpoch)return;
        if(!cfi){missing++;continue;}
        if(a.kind==='reaction'){if(!reactionGroups.has(cfi))reactionGroups.set(cfi,[]);reactionGroups.get(cfi).push(a);continue;}
        if(!desired.has(cfi)||a.kind==='highlight')desired.set(cfi,fill);
      }
      if(!alive||token!==annotationEpoch)return;
      if(missing)onError(Error(missing+' annotation(s) could not be located exactly. Your notes are preserved.'));
      const reactionMarks=new Map([...reactionGroups].map(([anchor,group])=>[anchor,reactionBadge(group)]));
      for(const [anchor,badge] of activeReactions)if(JSON.stringify(reactionMarks.get(anchor))!==JSON.stringify(badge)){rendition.annotations.remove(anchor,'mark');activeReactions.delete(anchor);}
      for(const [anchor,badge] of reactionMarks)if(!activeReactions.has(anchor)){
        try{rendition.annotations.mark(anchor,{reaction:badge.text,reactionLabel:badge.label},()=>onAnnotation('reaction'));activeReactions.set(anchor,badge);}
        catch{onError(Error('A reaction could not be displayed; it remains in your notes.'));}
      }
      decorateReactions();
      for(const [anchor,fill] of active)if(desired.get(anchor)!==fill){rendition.annotations.remove(anchor,'highlight');active.delete(anchor);}
      for(const [anchor,fill] of desired)if(!active.has(anchor)){
        try{rendition.annotations.highlight(anchor,{},()=>onAnnotation(), 'marginalia-mark',{fill,'fill-opacity':'0.35','mix-blend-mode':'multiply'});active.set(anchor,fill);}catch(e){onError(Error('An annotation could not be displayed; its saved anchor is still available.'));}
      }
    },
    destroy(){alive=false;book.destroy();}
  };
}
export async function createPdfReader({blob,host,initial,onPosition,onError,onSelection,onTextAvailability,onSelectionCleared,onAnnotation}){
  const pdf=await pdfModule(),doc=await pdfBook(blob);
  let page=Math.min(initial?.page||1,doc.numPages), zoom=0, alive=true, renderTask, textTask, epoch=0, readyPage=0, items=[],categories=[],lastWidth=host.getBoundingClientRect().width,mode="text",drag=null,pending=null;
  const sheet=document.createElement('div');sheet.className='pdf-sheet';
  const canvas=document.createElement('canvas');canvas.setAttribute('aria-label','PDF page');
  const marks=document.createElement('div');marks.className='pdf-marks';marks.setAttribute('aria-hidden','true');
  const layer=document.createElement('div');layer.className='pdf-text-layer';
  const reactionLayer=document.createElement('div');reactionLayer.className='pdf-reactions';
  const preview=document.createElement('div');preview.className='pdf-selection-preview';preview.setAttribute('aria-hidden','true');
  const svgNS='http://www.w3.org/2000/svg',ink=document.createElementNS(svgNS,'svg'),inkPreview=document.createElementNS(svgNS,'svg');
  ink.classList.add('pdf-ink');inkPreview.classList.add('pdf-ink','pdf-ink-preview');
  for(const svg of [ink,inkPreview])svg.setAttribute('aria-hidden','true');
  sheet.append(canvas,marks,ink,layer,preview,inkPreview,reactionLayer);host.append(sheet);
  function paintInk(svg,anchor,color,id){
    const w=sheet.clientWidth,h=sheet.clientHeight;if(!w||!h)return;
    svg.setAttribute('viewBox',`0 0 ${w} ${h}`);
    const path=document.createElementNS(svgNS,'path');
    path.setAttribute('d',anchor.points.map((p,i)=>(i?'L':'M')+(p.x*w)+' '+(p.y*h)).join(' '));
    path.setAttribute('fill','none');path.setAttribute('stroke',color);path.setAttribute('stroke-width',anchor.width*w);
    path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');if(id)path.dataset.annotationId=id;
    svg.append(path);
  }
  function paintPreview(anchor){
    preview.replaceChildren();inkPreview.replaceChildren();
    if(anchor?.page!==readyPage)return;
    if(anchor.version===3){paintInk(inkPreview,anchor,'#b17fce');return;}
    for(const r of anchor.rects||[]){const el=document.createElement('div');el.className='pdf-pending-mark';
      Object.assign(el.style,{left:r.left*100+'%',top:r.top*100+'%',width:(r.right-r.left)*100+'%',height:(r.bottom-r.top)*100+'%'});preview.append(el);}
  }
  function paint(){
    marks.replaceChildren();ink.replaceChildren();reactionLayer.replaceChildren();const groups=[];
    for(const a of items){
      if(![2,3].includes(a.anchor.version)||a.anchor.page!==readyPage)continue;
      if(a.kind==='reaction'){const group=groups.find(g=>samePassage(g[0].anchor,a.anchor));if(group)group.push(a);else groups.push([a]);continue;}
      const color=a.kind==='tab'?categories.find(c=>c.id===a.categoryId)?.color||'#b96a82':a.kind==='comment'?'#ad8bc6':'#dfb758';
      if(a.anchor.version===3){paintInk(ink,a.anchor,color,a.id);continue;}
      for(const r of a.anchor.rects){
        const mark=document.createElement('div');mark.className='pdf-mark';mark.dataset.annotationId=a.id;
        Object.assign(mark.style,{left:r.left*100+'%',top:r.top*100+'%',width:(r.right-r.left)*100+'%',height:(r.bottom-r.top)*100+'%',backgroundColor:color});
        marks.append(mark);
      }
    }
    for(const group of groups){
      const badge=reactionBadge(group),r=group[0].anchor.rects[0],button=document.createElement('button');
      button.type='button';button.className='reaction-marker pdf-reaction-marker';button.textContent=badge.text;button.title=badge.label;button.setAttribute('aria-label',badge.label);
      button.style.left='clamp(0px, '+r.right*100+'%, calc(100% - 88px))';
      button.style.top='max(27px, '+r.top*100+'%)';
      button.addEventListener('click',()=>onAnnotation?.('reaction'));reactionLayer.append(button);
    }
  }
  function clearNative(){
    const sel=window.getSelection();
    if(sel?.anchorNode&&layer.contains(sel.anchorNode))sel.removeAllRanges();
  }
  function clearSelection(){
    pending=null;drag=null;clearNative();paintPreview(null);
  }
  function commit(chosen){
    if(chosen?.tooLong){clearSelection();onSelectionCleared?.();onError(Error('Select a shorter passage (up to 512 text fragments).'));return;}
    if(!chosen){clearSelection();onSelectionCleared?.();return;}
    pending=chosen;paintPreview(chosen.anchor);onSelection(chosen.anchor,chosen.text);
  }
  function capture(){
    if(!alive||!readyPage||drag||mode==='ink')return;
    const sel=window.getSelection();
    if(!sel||sel.isCollapsed||sel.rangeCount!==1)return;
    const chosen=rangeSelection(sel.getRangeAt(0),layer,sheet,readyPage);
    if(chosen)commit(chosen);
  }
  document.addEventListener('selectionchange',capture);
  sheet.addEventListener('keyup',capture);
  const point=e=>{const b=sheet.getBoundingClientRect();return {x:clamp01((e.clientX-b.left)/b.width),y:clamp01((e.clientY-b.top)/b.height)};};
  const inkAnchor=points=>({version:3,format:'pdf',page:readyPage,width:.018,points});
  function extendInk(e){
    const p=point(e),last=drag.points.at(-1),b=sheet.getBoundingClientRect();
    if(Math.hypot((p.x-last.x)*b.width,(p.y-last.y)*b.height)<1)return;
    if(drag.points.length<MAX_INK_POINTS)drag.points.push(p);
    else drag.points[drag.points.length-1]=p;
  }
  sheet.addEventListener('pointerdown',e=>{
    if(!readyPage||e.button!==0||!e.isPrimary||e.target.closest('.pdf-reactions button'))return;
    if(mode==='text'&&e.pointerType!=='mouse'){pending=null;paintPreview(null);onSelectionCleared?.();return;}
    clearSelection();onSelectionCleared?.();
    if(mode==='ink')drag={id:e.pointerId,points:[point(e)]};
    else {
      const entries=measureText(layer,sheet),start=nearestCaret(entries,sheet,e.clientX,e.clientY,12);
      if(!start)return;
      drag={id:e.pointerId,entries,start};
    }
    e.preventDefault();sheet.setPointerCapture(e.pointerId);
  });
  function dragSelection(e){
    if(!drag||drag.id!==e.pointerId)return;
    if(drag.points){extendInk(e);return drag.points.length>=2?{anchor:inkAnchor([...drag.points]),text:''}:null;}
    const end=nearestCaret(drag.entries,sheet,e.clientX,e.clientY);
    return end&&rangeSelection(caretRange(drag.start,end),layer,sheet,readyPage);
  }
  sheet.addEventListener('pointermove',e=>{
    if(!drag||drag.id!==e.pointerId)return;
    e.preventDefault();const chosen=dragSelection(e);paintPreview(chosen?.anchor);
  });
  sheet.addEventListener('pointerup',e=>{
    if(!drag||drag.id!==e.pointerId){capture();return;}
    e.preventDefault();const chosen=dragSelection(e);drag=null;
    if(sheet.hasPointerCapture(e.pointerId))sheet.releasePointerCapture(e.pointerId);
    commit(chosen);
  });
  function cancelDrag(e){if(drag?.id===e.pointerId){clearSelection();onSelectionCleared?.();}}
  sheet.addEventListener('pointercancel',cancelDrag);sheet.addEventListener('lostpointercapture',cancelDrag);
  function setMode(value){
    mode=value==='ink'?'ink':'text';sheet.classList.toggle('ink-mode',mode==='ink');clearSelection();onSelectionCleared?.();
  }
  async function render(preserveSelection=false){
    const token=++epoch,requestedPage=page;
    readyPage=0;delete sheet.dataset.readyPage;drag=null;clearNative();if(!preserveSelection){pending=null;onSelectionCleared?.();}paintPreview(null);textTask?.cancel();layer.replaceChildren();marks.replaceChildren();ink.replaceChildren();reactionLayer.replaceChildren();
    if(renderTask){renderTask.cancel();try{await renderTask.promise;}catch{}}
    const p=await doc.getPage(requestedPage);if(!alive||token!==epoch)return;
    const base=p.getViewport({scale:1});
    const scale=zoom||Math.max(0.2,(host.clientWidth-24)/base.width);
    const viewport=p.getViewport({scale});
    const ratio=Math.min(devicePixelRatio||1,2,Math.sqrt(12_000_000/(viewport.width*viewport.height)));
    canvas.width=Math.ceil(viewport.width*ratio);canvas.height=Math.ceil(viewport.height*ratio);
    canvas.style.width=sheet.style.width=viewport.width+'px';canvas.style.height=sheet.style.height=viewport.height+'px';
    layer.style.setProperty('--scale-factor',viewport.scale);
    renderTask=p.render({canvasContext:canvas.getContext('2d'),viewport,transform:[ratio,0,0,ratio,0,0]});
    try{await renderTask.promise;}catch(e){if(e.name!=='RenderingCancelledException'&&alive&&token===epoch)throw e;return;}
    if(!alive||token!==epoch)return;
    let hasText=false;
    try{
      // Render into a separate container so a cancelled task cannot mutate the next page.
      const content=document.createElement('div');content.className='pdf-text-content';layer.append(content);
      const task=new pdf.TextLayer({textContentSource:p.streamTextContent(),container:content,viewport});
      textTask=task;await task.render();hasText=task.textContentItemsStr.some(t=>t.trim());
    }catch(e){if(alive&&token===epoch)layer.replaceChildren();}
    if(!alive||token!==epoch)return;
    readyPage=requestedPage;sheet.dataset.readyPage=String(readyPage);paint();paintPreview(pending?.anchor);onTextAvailability?.(hasText);
    onPosition({version:1,format:'pdf',page:requestedPage},Math.round(requestedPage/doc.numPages*100),requestedPage===1,requestedPage===doc.numPages,doc.numPages);
  }
  const resize=new ResizeObserver(()=>{const width=host.getBoundingClientRect().width;if(width===lastWidth)return;lastWidth=width;if(!zoom&&alive)render(true).catch(onError);});
  function destroy(){alive=false;resize.disconnect();document.removeEventListener('selectionchange',capture);clearSelection();textTask?.cancel();renderTask?.cancel();doc.destroy().catch(()=>{});}
  try{await render();resize.observe(host);}catch(e){destroy();throw e;}
  async function jump(anchor){
    page=Math.min(doc.numPages,Math.max(1,anchor.page));host.scrollTop=0;host.scrollLeft=0;
    await render();
    if(readyPage===anchor.page&&[2,3].includes(anchor.version)){
      const r=anchor.version===2?anchor.rects[0]:{left:anchor.points[0].x,top:anchor.points[0].y},box=sheet.getBoundingClientRect(),outer=host.getBoundingClientRect();
      host.scrollTop+=box.top-outer.top+r.top*box.height-host.clientHeight/3;
      host.scrollLeft+=box.left-outer.left+r.left*box.width-host.clientWidth/3;
    }
  }
  return {pages:doc.numPages,setMode,prev:()=>jump({page:page-1}),next:()=>jump({page:page+1}),jump,zoom:value=>{zoom=value;return render();},clearSelection,annotations(a,c){items=a;categories=c;paint();},destroy};
}
