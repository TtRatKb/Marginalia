export const groupKinds=[['space','Space'],['folder','Folder'],['collection','Collection'],['tag','Tag']];
export const spaceTemplates=['Fiction','Personal Growth','Teaching','Languages','Creative Writing'];
const kinds={book:'sources',document:'documents',thought:'thoughts',topic:'topics'};
const id=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v);
const date=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
export const groupLabel=k=>groupKinds.find(([kind])=>kind===k)?.[1];
export const organizationEntityLabel=e=>({book:'Book',document:'Document',thought:'Thought',topic:'Topic'})[e.kind];
export const organizationKey=e=>e.kind+':'+e.id;
export const sameOrganizationEntity=(a,b)=>a?.kind===b?.kind&&a?.id===b?.id;
export function organizationEntity(state,e){return e&&Object.hasOwn(kinds,e.kind)?state[kinds[e.kind]]?.find(x=>x.id===e.id):undefined;}
export function organizationEntities(state){return Object.entries(kinds).flatMap(([kind,key])=>(state[key]||[]).map(x=>({kind,id:x.id,title:x.title}))).sort((a,b)=>a.title.localeCompare(b.title)||a.kind.localeCompare(b.kind));}
const groupNameKey=g=>g.kind+'|'+(g.parentId||'')+'|'+g.title.trim().toLocaleLowerCase();
const validGroup=g=>g&&id(g.id)&&groupKinds.some(([k])=>k===g.kind)&&typeof g.title==='string'&&!!g.title.trim()&&g.title.length<=120&&date(g.createdAt)&&date(g.updatedAt)&&(g.parentId===undefined||(g.kind==='folder'&&id(g.parentId)));
function validHierarchy(g,byId){
  const seen=new Set([g.id]);let parent=g.parentId;
  while(parent!==undefined){const p=byId.get(parent);if(!p||p.kind!=='folder'||seen.has(parent))return false;seen.add(parent);parent=p.parentId;}
  return true;
}
export function validOrganization(state){
  const groups=state.groups,memberships=state.memberships;if(!Array.isArray(groups)||!Array.isArray(memberships)||!groups.every(validGroup))return false;
  const byId=new Map(groups.map(g=>[g.id,g]));
  if(byId.size!==groups.length||new Set(groups.map(groupNameKey)).size!==groups.length||groups.some(g=>!validHierarchy(g,byId)))return false;
  if(!memberships.every(m=>m&&id(m.id)&&byId.has(m.groupId)&&!!organizationEntity(state,m.entity)&&date(m.createdAt)))return false;
  const singleFolder=memberships.filter(m=>byId.get(m.groupId).kind==='folder');
  return new Set(memberships.map(m=>m.id)).size===memberships.length&&new Set(memberships.map(m=>m.groupId+'|'+organizationKey(m.entity))).size===memberships.length&&new Set(singleFolder.map(m=>organizationKey(m.entity))).size===singleFolder.length;
}
function init(state){state.groups??=[];state.memberships??=[];}
export function saveGroup(state,draft,expected,timestamp){
  const old=state.groups?.find(g=>g.id===draft.id);
  if((old?.updatedAt??null)!==expected)throw Error('This group changed. Reopen it before saving.');
  if(old&&old.kind!==draft.kind)throw Error('A group type cannot be changed.');
  const g={id:draft.id,kind:draft.kind,title:draft.title.trim(),createdAt:old?.createdAt||timestamp,updatedAt:timestamp,...(draft.parentId?{parentId:draft.parentId}:{})};
  const others=(state.groups||[]).filter(x=>x.id!==g.id);
  if(!validGroup(g)||!validHierarchy(g,new Map([...others,g].map(x=>[x.id,x]))))throw Error('Choose a valid name and parent folder without cycles.');
  if(others.some(x=>groupNameKey(x)===groupNameKey(g)))throw Error('This group name is already in use here.');
  init(state);if(old)state.groups[state.groups.indexOf(old)]=g;else state.groups.push(g);return g;
}
export function deleteGroup(state,groupId,expected){
  const g=state.groups?.find(g=>g.id===groupId);
  if(!g||g.updatedAt!==expected)throw Error('This group changed. Reopen it before deleting.');
  if(state.groups.some(x=>x.parentId===groupId))throw Error('Move or remove the child folders first.');
  state.groups=state.groups.filter(x=>x.id!==groupId);state.memberships=state.memberships.filter(m=>m.groupId!==groupId);
}
export function groupsFor(state,e){return (state.memberships||[]).filter(m=>sameOrganizationEntity(m.entity,e)).map(m=>m.groupId);}
export function setEntityGroups(state,e,groupIds,expected,timestamp){
  if(!organizationEntity(state,e))throw Error('This item no longer exists.');
  const groups=state.groups||[],current=groupsFor(state,e);
  if([...current].sort().join('|')!==[...expected].sort().join('|'))throw Error('Assignments changed. Reopen the item before saving.');
  if(new Set(groupIds).size!==groupIds.length||groupIds.some(id=>!groups.some(g=>g.id===id))||groupIds.filter(id=>groups.find(g=>g.id===id).kind==='folder').length>1)throw Error('Choose existing groups and at most one folder.');
  if(!current.length&&!groupIds.length)return;
  init(state);
  state.memberships=state.memberships.filter(m=>!sameOrganizationEntity(m.entity,e)||groupIds.includes(m.groupId));
  for(const groupId of groupIds)if(!current.includes(groupId))state.memberships.push({id:crypto.randomUUID(),groupId,entity:structuredClone(e),createdAt:timestamp});
}
export function clearOrganizationEntity(state,e){if(state.memberships)state.memberships=state.memberships.filter(m=>!sameOrganizationEntity(m.entity,e));}
export function groupPath(state,g){
  const byId=new Map((state.groups||[]).map(g=>[g.id,g])),parts=[g.title],seen=new Set([g.id]);let parent=g.parentId;
  while(parent&&!seen.has(parent)){const p=byId.get(parent);if(!p)break;seen.add(parent);parts.unshift(p.title);parent=p.parentId;}
  return parts.join(' / ');
}
export function matchesGroup(state,e,groupId){
  if(!groupId)return true;
  const g=state.groups?.find(g=>g.id===groupId);if(!g)return false;
  const allowed=new Set([g.id]);if(g.kind==='folder'){let changed=true;while(changed){changed=false;for(const x of state.groups)if(allowed.has(x.parentId)&&!allowed.has(x.id)){allowed.add(x.id);changed=true;}}}
  return (state.memberships||[]).some(m=>sameOrganizationEntity(m.entity,e)&&allowed.has(m.groupId));
}
export function organizationConflict(state,data){
  if(data.groups?.some(g=>state.groups?.some(old=>old.id===g.id||groupNameKey(old)===groupNameKey(g))))return true;
  return !!data.memberships?.some(m=>state.memberships?.some(old=>old.id===m.id));
}
