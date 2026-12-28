// Store literal quote context independently of EPUB's structural CFI.
export const normalizeQuote=value=>String(value??'').replace(/\s+/gu,' ').trim();
const CONTEXT=48;
export function quoteContext(range){
  const doc=range.startContainer.ownerDocument, body=doc?.querySelector('body');
  if(!body?.contains(range.startContainer)||!body.contains(range.endContainer))return {};
  const before=doc.createRange(),after=doc.createRange();
  before.selectNodeContents(body);before.setEnd(range.startContainer,range.startOffset);
  after.selectNodeContents(body);after.setStart(range.endContainer,range.endOffset);
  return {prefix:normalizeQuote(before.toString()).slice(-CONTEXT),suffix:normalizeQuote(after.toString()).slice(0,CONTEXT)};
}
export function matchesQuote(range,quote,anchor){
  if(!range||normalizeQuote(range.toString())!==normalizeQuote(quote))return false;
  const context=quoteContext(range);
  return (!anchor.prefix||context.prefix?.endsWith(anchor.prefix))&&(!anchor.suffix||context.suffix?.startsWith(anchor.suffix));
}
// Search only the known section. Map normalized text offsets back into the original DOM.
export function findQuoteRange(doc,quote,anchor){
  quote=normalizeQuote(quote);
  const body=doc?.querySelector('body');if(!body||!quote)return null;
  const walker=doc.createTreeWalker(body,4),nodes=[],chunks=[];
  let length=0;
  for(let n=walker.nextNode();n;n=walker.nextNode()){
    if(!n.length)continue;
    nodes.push({node:n,start:length,end:length+n.length});chunks.push(n.data);length+=n.length;
    if(length>1000000)return null;
  }
  const raw=chunks.join(''),parts=[],offsets=[];
  for(const match of raw.matchAll(/\s+|[^\s]+/gu)){
    if(/^\s/u.test(match[0])){parts.push(' ');offsets.push([match.index,match.index+match[0].length]);}
    else {parts.push(match[0]);for(let i=0;i<match[0].length;i++)offsets.push([match.index+i,match.index+i+1]);}
  }
  const text=parts.join('');
  let chosen=null;
  for(let i=text.indexOf(quote);i!==-1;i=text.indexOf(quote,i+1)){
    if(anchor.prefix&&!text.slice(0,i).trimEnd().endsWith(anchor.prefix))continue;
    if(anchor.suffix&&!text.slice(i+quote.length).trimStart().startsWith(anchor.suffix))continue;
    if(chosen)return null; // Never guess between duplicates.
    chosen=[offsets[i][0],offsets[i+quote.length-1][1]];
  }
  if(!chosen)return null;
  const [start,end]=chosen,a=nodes.find(n=>n.start<=start&&start<n.end),b=nodes.find(n=>n.start<end&&end<=n.end);
  if(!a||!b)return null;
  const range=doc.createRange();range.setStart(a.node,start-a.start);range.setEnd(b.node,end-b.start);return range;
}
