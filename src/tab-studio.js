export const shapes=['rounded','flag','ribbon','square'];
export const defaultTabStyle={color:'#b96a82',shape:'rounded',opacity:100};
export function tabStyle(category,designs=[]){
  const design=designs.find(d=>d.id===category?.designId);
  return design?{color:design.color,shape:design.shape,opacity:design.opacity}:{...defaultTabStyle,color:category?.color||defaultTabStyle.color};
}
export function effectiveCategories(state){
  return state.tabCategories.map(c=>({...c,...tabStyle(c,state.tabDesigns)}));
}
export function initStudio(state){state.tabDesigns??=[];state.tabSets??=[];}
export function categoriesForBook(state,source,existingId){
  const set=state.tabSets?.find(s=>s.id===source?.tabSetId);
  return set?state.tabCategories.filter(c=>set.categoryIds.includes(c.id)||c.id===existingId):state.tabCategories;
}
export function validTabDesign(d){
  return typeof d?.name==='string'&&d.name.trim().length>0&&d.name.length<=80&&/^#[a-f0-9]{6}$/i.test(d.color)&&shapes.includes(d.shape)&&Number.isInteger(d.opacity)&&d.opacity>=25&&d.opacity<=100;
}
export function validTabSet(s,categoryIds){
  return typeof s?.name==='string'&&s.name.trim().length>0&&s.name.length<=80&&Array.isArray(s.categoryIds)&&s.categoryIds.length>0&&new Set(s.categoryIds).size===s.categoryIds.length&&s.categoryIds.every(id=>categoryIds.has(id));
}
