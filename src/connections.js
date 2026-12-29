import {assertRecallDeletable} from './recall.js';
import {assertIdeaDeletable} from './idea-lifecycle.js';
import {clearOrganizationEntity} from './organization.js';
export const relationTypes=[['related','Related to'],['supports','Supports'],['contradicts','Contradicts'],['inspired-by','Inspired by'],['belongs-to','Belongs to topic']];
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v);
const date=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const kinds={document:'documents',thought:'thoughts',topic:'topics'};
export const entityKey=e=>e.kind+':'+e.id;
export function parseEntity(key){const [kind,id]=String(key).split(':');return {kind,id};}
export const entityLabel=e=>({document:'Document',thought:'Thought',topic:'Topic'})[e.kind];
export const relationLabel=type=>relationTypes.find(([k])=>k===type)?.[1];
export const sameEntity=(a,b)=>a?.kind===b?.kind&&a?.id===b?.id;
export function entityRecord(state,e){return e&&Object.hasOwn(kinds,e.kind)?state[kinds[e.kind]]?.find(x=>x.id===e.id):undefined;}
export function entities(state){return Object.entries(kinds).flatMap(([kind,key])=>(state[key]||[]).map(x=>({kind,id:x.id,title:x.title}))).sort((a,b)=>a.title.localeCompare(b.title)||a.kind.localeCompare(b.kind));}
export const validTopic=t=>t&&id(t.id)&&typeof t.title==='string'&&!!t.title.trim()&&t.title.length<=120&&typeof t.description==='string'&&t.description.length<=10000&&date(t.createdAt)&&date(t.updatedAt);
export function validConnection(c,state){
  return c&&id(c.id)&&date(c.createdAt)&&date(c.updatedAt)&&!!entityRecord(state,c.from)&&!!entityRecord(state,c.to)&&!sameEntity(c.from,c.to)&&relationTypes.some(([k])=>k===c.type)&&
    (c.type!=='belongs-to'||(c.from.kind!=='topic'&&c.to.kind==='topic'))&&typeof c.note==='string'&&c.note.length<=10000;
}
const connectionKey=c=>{const pair=[entityKey(c.from),entityKey(c.to)];if(c.type==='related')pair.sort();return c.type+'|'+pair.join('|');};
const duplicate=(a,b)=>connectionKey(a)===connectionKey(b);
export function validNetwork(state){
  if(!Array.isArray(state.topics)||!Array.isArray(state.connections))return false;
  return state.topics.every(validTopic)&&new Set(state.topics.map(t=>t.id)).size===state.topics.length&&new Set(state.topics.map(t=>t.title.trim().toLocaleLowerCase())).size===state.topics.length&&
    state.connections.every(c=>validConnection(c,state))&&new Set(state.connections.map(c=>c.id)).size===state.connections.length&&
    new Set(state.connections.map(connectionKey)).size===state.connections.length;
}
function init(state){state.topics??=[];state.connections??=[];}
export function saveTopic(state,draft,expected,timestamp){
  const old=state.topics?.find(t=>t.id===draft.id);
  if((old?.updatedAt??null)!==expected)throw Error('This topic changed. Reopen it before saving.');
  const fields={id:draft.id,title:draft.title.trim(),description:draft.description.trim(),createdAt:old?.createdAt||timestamp,updatedAt:timestamp};
  if(!validTopic(fields))throw Error('Enter a valid topic name.');
  if(state.topics?.some(t=>t.id!==fields.id&&t.title.trim().toLocaleLowerCase()===fields.title.toLocaleLowerCase()))throw Error('A topic with this name already exists.');
  init(state);if(old)state.topics[state.topics.indexOf(old)]=fields;else state.topics.push(fields);return fields;
}
export function addConnection(state,fields,timestamp){
  const c={id:crypto.randomUUID(),from:structuredClone(fields.from),to:structuredClone(fields.to),type:fields.type,note:fields.note.trim(),createdAt:timestamp,updatedAt:timestamp};
  if(!validConnection(c,state))throw Error('Choose two different items and a valid connection type. Topic membership must point to a topic.');
  if(state.connections?.some(old=>duplicate(old,c)))throw Error('This connection already exists.');
  init(state);state.connections.push(c);return c;
}
export function removeConnection(state,id){state.connections=(state.connections||[]).filter(c=>c.id!==id);}
export function assertUnlinked(state,e){
  if(state.connections?.some(c=>sameEntity(c.from,e)||sameEntity(c.to,e)))throw Error('This item has connections. Remove its connections before deleting it.');
}
export function deleteTopic(state,id,expected){
  const t=state.topics?.find(t=>t.id===id);
  if(!t||t.updatedAt!==expected)throw Error('This topic changed. Reopen it before deleting.');
  assertUnlinked(state,{kind:'topic',id});assertIdeaDeletable(state,{kind:'topic',id});assertRecallDeletable(state,{kind:'topic',id});clearOrganizationEntity(state,{kind:'topic',id});state.topics=state.topics.filter(t=>t.id!==id);
}
export function connectionsFor(state,e){
  const all=state.connections||[];
  const outgoing=all.filter(c=>sameEntity(c.from,e)),incoming=all.filter(c=>sameEntity(c.to,e));
  const embedded=e.kind==='thought'?(state.documents||[]).filter(d=>d.blocks.some(b=>b.thoughtId===e.id)).map(d=>({kind:'document',id:d.id})):
    e.kind==='document'?[...new Set((entityRecord(state,e)?.blocks||[]).filter(b=>b.type==='thought').map(b=>b.thoughtId))].map(id=>({kind:'thought',id})):[];
  return {outgoing,incoming,embedded};
}
