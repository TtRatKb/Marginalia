import {organizationEntity,matchesGroup} from './organization.js';
const DAY=1440,MAX=365*DAY;
export const recallRatings=[['again','Again'],['hard','Hard'],['good','Good'],['easy','Easy']];
const validId=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v);
const validDate=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const dateAfter=(timestamp,minutes)=>new Date(Date.parse(timestamp)+minutes*60000).toISOString();
const validText=v=>typeof v==='string'&&!!v.trim()&&v.length<=10000;
const entityValid=(s,e)=>e&&['thought','document','topic'].includes(e.kind)&&validId(e.id)&&!!organizationEntity(s,e);
const validInterval=v=>Number.isSafeInteger(v)&&v>=0&&v<=MAX;
export const sameRecallEntity=(a,b)=>a?.kind===b?.kind&&a?.id===b?.id;
export function recallInterval(previous,rating){
  if(!validInterval(previous)||!recallRatings.some(([k])=>k===rating))throw Error('Invalid review rating or interval.');
  if(rating==='again')return 10;
  if(rating==='hard')return Math.min(MAX,Math.max(360,Math.round(previous*1.2)));
  if(rating==='good')return Math.min(MAX,Math.max(DAY,previous*2));
  return Math.min(MAX,Math.max(3*DAY,previous*3));
}
export function intervalLabel(minutes){
  if(minutes<60)return minutes+' min';
  if(minutes<DAY)return Math.round(minutes/60)+' h';
  return Math.round(minutes/DAY*10)/10+' d';
}
function validCard(s,c){
  if(!c||!validId(c.id)||!entityValid(s,c.entity)||!validText(c.question)||!validText(c.answer)||typeof c.paused!=='boolean'||!Number.isSafeInteger(c.revision)||c.revision<1||!validDate(c.createdAt)||!validDate(c.updatedAt)||!validDate(c.dueAt)||!validInterval(c.intervalMinutes)||!Array.isArray(c.reviews))return false;
  let previous=0;
  for(const r of c.reviews){
    if(!r||!validDate(r.reviewedAt)||!validDate(r.dueAt)||!recallRatings.some(([k])=>k===r.rating)||!validInterval(r.intervalMinutes)||r.intervalMinutes!==recallInterval(previous,r.rating)||r.dueAt!==dateAfter(r.reviewedAt,r.intervalMinutes))return false;
    previous=r.intervalMinutes;
  }
  return c.intervalMinutes===previous&&c.dueAt===(c.reviews.at(-1)?.dueAt||c.createdAt);
}
export function validRecallCards(s){
  const cards=s.recallCards;return Array.isArray(cards)&&cards.every(c=>validCard(s,c))&&new Set(cards.map(c=>c.id)).size===cards.length;
}
export function recallCardsOf(s,{group='',entity=null,query='',now=null,dueOnly=false}={}){
  const terms=query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return [...(s.recallCards||[])].filter(c=>(!entity||sameRecallEntity(c.entity,entity))&&matchesGroup(s,c.entity,group)&&(!dueOnly||isRecallDue(c,now))&&terms.every(t=>[c.question,c.answer,organizationEntity(s,c.entity)?.title].join(' ').toLocaleLowerCase().includes(t))).sort((a,b)=>Date.parse(a.dueAt)-Date.parse(b.dueAt)||a.id.localeCompare(b.id));
}
export const isRecallDue=(c,timestamp)=>!c.paused&&Date.parse(c.dueAt)<=Date.parse(timestamp);
function current(s,id,expected){
  const c=s.recallCards?.find(x=>x.id===id);if((c?.revision??null)!==expected)throw Error('This card changed. Reopen it before saving.');return c;
}
function replace(s,old,next){s.recallCards??=[];if(old)s.recallCards[s.recallCards.indexOf(old)]=next;else s.recallCards.push(next);return next;}
export function saveRecallCard(s,draft,expected,timestamp){
  const old=current(s,draft.id,expected),entity=old?.entity||draft.entity;
  if(!validId(draft.id)||!entityValid(s,entity)||!validText(draft.question)||!validText(draft.answer)||!validDate(timestamp))throw Error('Choose an existing idea and enter a question and answer (up to 10,000 characters each).');
  const question=draft.question.trim(),answer=draft.answer.trim();
  if(old&&old.question===question&&old.answer===answer)return old;
  const c=old?{...old,question,answer,revision:old.revision+1,updatedAt:timestamp}:{id:draft.id,entity:{kind:entity.kind,id:entity.id},question,answer,paused:false,revision:1,createdAt:timestamp,updatedAt:timestamp,dueAt:timestamp,intervalMinutes:0,reviews:[]};
  return replace(s,old,c);
}
export function reviewRecallCard(s,id,expected,rating,timestamp){
  const c=current(s,id,expected);
  if(!c||!validDate(timestamp)||!isRecallDue(c,timestamp))throw Error('This card is not due or is paused.');
  const intervalMinutes=recallInterval(c.intervalMinutes,rating),dueAt=dateAfter(timestamp,intervalMinutes),review={rating,reviewedAt:timestamp,intervalMinutes,dueAt};
  return replace(s,c,{...c,revision:c.revision+1,updatedAt:timestamp,intervalMinutes,dueAt,reviews:[...c.reviews,review]});
}
export function pauseRecallCard(s,id,expected,paused,timestamp){
  const c=current(s,id,expected);if(!c||typeof paused!=='boolean'||!validDate(timestamp))throw Error('Invalid card change.');
  if(c.paused===paused)return c;
  return replace(s,c,{...c,paused,revision:c.revision+1,updatedAt:timestamp});
}
export function deleteRecallCard(s,id,expected){const c=current(s,id,expected);if(!c)throw Error('Card no longer exists.');s.recallCards=s.recallCards.filter(x=>x.id!==id);}
export function assertRecallDeletable(s,entity){if(s.recallCards?.some(c=>sameRecallEntity(c.entity,entity)))throw Error('This idea has learning cards. Delete those cards in the Knowledge Garden Recall area before deleting the original.');}
export function recallConflict(s,data){const ids=new Set((s.recallCards||[]).map(c=>c.id));return !!data.recallCards?.some(c=>ids.has(c.id));}
