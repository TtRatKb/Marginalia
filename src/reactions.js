export const reactions=[
  ['❤️','Love'],['🥹','Tender'],['😍','Swoon'],['😂','Laugh'],['😭','Heartbroken'],['😱','Shocked'],
  ['😡','Angry'],['🤯','Mind blown'],['🔥','Spicy'],['✨','Beautiful'],['🤔','Thinking'],['💡','Insight'],
  ['👀','Intrigued'],['😬','Awkward'],['💔','Painful'],['🙌','Cheering']
].map(([emoji,label])=>({emoji,label}));
export const reactionLabel=emoji=>reactions.find(r=>r.emoji===emoji)?.label||'Reaction';
export const validReaction=emoji=>reactions.some(r=>r.emoji===emoji);
export function samePassage(a,b){
  if(a.format!==b.format||a.version!==b.version)return false;
  if(a.format==='epub')return a.cfi===b.cfi;
  return a.page===b.page&&a.rects?.length===b.rects?.length&&a.rects?.every((r,i)=>['left','top','right','bottom'].every(k=>Math.abs(r[k]-b.rects[i][k])<.003));
}
export function reactionBadge(items){
  const emojis=[...new Set(items.map(a=>a.emoji))];
  return {text:emojis.slice(0,3).join(' ')+(emojis.length>3?' +'+(emojis.length-3):''),label:'Reactions: '+emojis.map(reactionLabel).join(', ')};
}
