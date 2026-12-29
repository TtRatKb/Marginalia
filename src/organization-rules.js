import {organizationEntities,organizationEntity,groupsFor,setEntityGroups,organizationKey} from './organization.js';
import {entityFields,normalizedMatch} from './search.js';
export const ruleFields=[['title','Title'],['text','Text / metadata'],['source','Source book / author'],['tag','Existing tag']];
export const ruleKinds=[['any','All items'],['book','Books'],['document','Documents'],['thought','Thoughts'],['topic','Topics']];
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v);
const date=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const init=s=>{s.rules??=[];s.ruleActions??=[];};
export function validRule(r,s){return r&&id(r.id)&&typeof r.name==='string'&&!!r.name.trim()&&r.name.length<=120&&ruleKinds.some(([k])=>k===r.entityKind)&&ruleFields.some(([k])=>k===r.field)&&['exact','contains'].includes(r.match)&&typeof r.term==='string'&&!!r.term.trim()&&r.term.length<=200&&['suggest','auto'].includes(r.mode)&&(r.mode!=='auto'||r.match==='exact')&&typeof r.enabled==='boolean'&&s.groups?.some(g=>g.id===r.groupId)&&date(r.createdAt)&&date(r.updatedAt);}
export function validRules(s){
  if(!Array.isArray(s.rules)||!Array.isArray(s.ruleActions)||!s.rules.every(r=>validRule(r,s))||new Set(s.rules.map(r=>r.id)).size!==s.rules.length)return false;
  return s.ruleActions.every(a=>a&&id(a.id)&&id(a.ruleId)&&id(a.groupId)&&id(a.membershipId)&&typeof a.ruleName==='string'&&!!organizationEntity(s,a.entity)&&s.groups?.some(g=>g.id===a.groupId)&&date(a.createdAt)&&(a.undoneAt===undefined||date(a.undoneAt))&&
    (!(s.memberships||[]).some(m=>m.id===a.membershipId)||s.memberships.some(m=>m.id===a.membershipId&&m.groupId===a.groupId&&organizationKey(m.entity)===organizationKey(a.entity))))&&new Set(s.ruleActions.map(a=>a.id)).size===s.ruleActions.length&&new Set(s.ruleActions.map(a=>a.membershipId)).size===s.ruleActions.length;
}
export function saveRule(s,draft,expected,timestamp){
  const old=s.rules?.find(r=>r.id===draft.id);
  if((old?.updatedAt??null)!==expected)throw Error('This rule changed. Reopen it before saving.');
  const r={...draft,name:draft.name.trim(),term:draft.term.trim(),createdAt:old?.createdAt||timestamp,updatedAt:timestamp};
  if(!validRule(r,s))throw Error('Choose a group, match term and valid rule. Automatic rules require exact matches.');
  init(s);if(old)s.rules[s.rules.indexOf(old)]=r;else s.rules.push(r);return r;
}
export function deleteRule(s,id){if(s.rules)s.rules=s.rules.filter(r=>r.id!==id);}
export function ruleMatches(s,r,e){return r.enabled&&(r.entityKind==='any'||r.entityKind===e.kind)&&normalizedMatch(entityFields(s,e)[r.field]||[],r.term,r.match);}
export function ruleSuggestions(s,items=organizationEntities(s)){
  const out=[];
  for(const e of items){
    const current=groupsFor(s,e),matches=(s.rules||[]).filter(r=>ruleMatches(s,r,e)&&!current.includes(r.groupId));
    const folderIds=new Set(matches.filter(r=>s.groups.find(g=>g.id===r.groupId)?.kind==='folder').map(r=>r.groupId));
    for(const r of matches){
      const folder=s.groups.find(g=>g.id===r.groupId)?.kind==='folder';
      const occupied=folder&&current.some(id=>s.groups.find(g=>g.id===id)?.kind==='folder');
      const blocked=occupied?'Already in a folder':'';const ambiguous=folder&&folderIds.size>1;
      const previously=(s.ruleActions||[]).some(a=>a.groupId===r.groupId&&organizationKey(a.entity)===organizationKey(e));
      out.push({ruleId:r.id,entity:{kind:e.kind,id:e.id},groupId:r.groupId,blocked,ambiguous,automatic:r.mode==='auto'&&!blocked&&!ambiguous&&!previously,previously});
    }
  }
  return out;
}
export function applyRuleSuggestion(s,ruleId,e,timestamp,{automatic=false}={}){
  const item=ruleSuggestions(s,[e]).find(p=>p.ruleId===ruleId);
  if(!item||item.blocked||(automatic&&!item.automatic))return false;
  const r=s.rules.find(r=>r.id===ruleId),current=groupsFor(s,e);
  setEntityGroups(s,e,[...current,r.groupId],current,timestamp);
  const m=s.memberships.find(m=>m.groupId===r.groupId&&organizationKey(m.entity)===organizationKey(e));
  init(s);s.ruleActions.push({id:crypto.randomUUID(),ruleId,ruleName:r.name,entity:{kind:e.kind,id:e.id},groupId:r.groupId,membershipId:m.id,createdAt:timestamp});return true;
}
export function runAutomaticRules(s,items=organizationEntities(s),timestamp=new Date().toISOString()){
  if(!s.rules?.some(r=>r.enabled&&r.mode==='auto'))return 0;
  let count=0;const proposals=ruleSuggestions(s,items).filter(p=>p.automatic);
  for(const p of proposals)if(applyRuleSuggestion(s,p.ruleId,p.entity,timestamp,{automatic:true}))count++;
  return count;
}
export function undoRuleAction(s,id,timestamp){
  const a=s.ruleActions?.find(x=>x.id===id);
  if(!a||a.undoneAt)throw Error('This assignment has already been undone.');
  const m=s.memberships?.find(m=>m.id===a.membershipId);
  if(!m)throw Error('The original assignment is no longer present.');
  s.memberships=s.memberships.filter(x=>x.id!==a.membershipId);
  a.undoneAt=timestamp;
}
export function cleanupRules(s){
  if(s.rules)s.rules=s.rules.filter(r=>s.groups?.some(g=>g.id===r.groupId));
  if(s.ruleActions)s.ruleActions=s.ruleActions.filter(a=>organizationEntity(s,a.entity)&&s.groups?.some(g=>g.id===a.groupId));
}
export function ruleConflict(s,data){return !!(data.rules?.some(r=>s.rules?.some(x=>x.id===r.id))||data.ruleActions?.some(a=>s.ruleActions?.some(x=>x.id===a.id||x.membershipId===a.membershipId)));}
