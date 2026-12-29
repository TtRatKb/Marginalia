// PDF geometry is measured against the actual rendered, intrinsically rotated page.
export const clamp01=n=>Math.max(0,Math.min(1,n));
export function textNodes(layer){
  const nodes=[],walker=document.createTreeWalker(layer,NodeFilter.SHOW_TEXT);
  for(let n=walker.nextNode();n;n=walker.nextNode())if(n.length&&n.parentElement.closest('span')&&!n.parentElement.closest('[role="img"]'))nodes.push(n);
  return nodes;
}
export function rangeSelection(range,layer,sheet,page){
  if(!range||range.collapsed||!layer.contains(range.startContainer)||!layer.contains(range.endContainer))return;
  const text=range.toString().trim(),bounds=sheet.getBoundingClientRect();
  if(!text||!bounds.width||!bounds.height)return;
  const rects=[];
  for(const n of textNodes(layer)){
    if(!range.intersectsNode(n))continue;
    const r=document.createRange(),start=range.startContainer===n?range.startOffset:0,end=range.endContainer===n?range.endOffset:n.length;
    if(end<=start)continue;
    r.setStart(n,start);r.setEnd(n,end);
    for(const box of r.getClientRects()){
      const left=clamp01((box.left-bounds.left)/bounds.width),right=clamp01((box.right-bounds.left)/bounds.width);
      const top=clamp01((box.top-bounds.top)/bounds.height),bottom=clamp01((box.bottom-bounds.top)/bounds.height);
      if(right>left&&bottom>top)rects.push({left,top,right,bottom});
      if(rects.length>512)return {tooLong:true};
    }
  }
  if(rects.length)return {anchor:{version:2,format:'pdf',page,rects},text};
}
export function measureText(layer,sheet){
  const bounds=sheet.getBoundingClientRect();
  return textNodes(layer).map((node,index)=>{const box=node.parentElement.getBoundingClientRect();return {node,index,left:box.left-bounds.left,top:box.top-bounds.top,right:box.right-bounds.left,bottom:box.bottom-bounds.top};}).filter(r=>r.right>r.left&&r.bottom>r.top);
}
export function nearestCaret(entries,sheet,clientX,clientY,limit=Infinity){
  const bounds=sheet.getBoundingClientRect(),x=clientX-bounds.left,y=clientY-bounds.top;
  let best,distance=Infinity;
  for(const entry of entries){
    const dx=Math.max(entry.left-x,0,x-entry.right),dy=Math.max(entry.top-y,0,y-entry.bottom),d=Math.hypot(dx,dy);
    if(d<distance){distance=d;best=entry;}
  }
  if(!best||distance>limit)return;
  const r=document.createRange();let offset=0,score=Infinity;
  // Measure actual caret positions (including transformed/rotated glyphs) rather than
  // relying on browser hit-testing of absolutely positioned PDF text spans.
  const stops=[0];for(const char of best.node.data)stops.push(stops[stops.length-1]+char.length);
  for(const i of stops){
    r.setStart(best.node,i);r.collapse(true);const b=r.getBoundingClientRect();
    const d=Math.hypot((b.left+b.right)/2-clientX,(b.top+b.bottom)/2-clientY);
    if(d<score){score=d;offset=i;}
  }
  return {node:best.node,index:best.index,offset};
}
export function caretRange(a,b){
  const r=document.createRange(),forward=a.index<b.index||a.index===b.index&&a.offset<=b.offset;
  const [start,end]=forward?[a,b]:[b,a];r.setStart(start.node,start.offset);r.setEnd(end.node,end.offset);return r;
}
export const MAX_INK_POINTS=2048;
export function validPdfInkAnchor(a){
  return a?.format==='pdf'&&a.version===3&&Number.isSafeInteger(a.page)&&a.page>=1&&Number.isFinite(a.width)&&a.width>=.002&&a.width<=.08&&Array.isArray(a.points)&&a.points.length>=2&&a.points.length<=MAX_INK_POINTS&&a.points.every(p=>p&&['x','y'].every(k=>Number.isFinite(p[k])&&p[k]>=0&&p[k]<=1))&&a.points.some(p=>p.x!==a.points[0].x||p.y!==a.points[0].y);
}
