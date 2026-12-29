import {recallCardsOf,isRecallDue,recallRatings,recallInterval,intervalLabel,saveRecallCard,reviewRecallCard,pauseRecallCard,deleteRecallCard} from './recall.js';
import {entities,entityRecord,entityLabel,entityKey} from './connections.js';
import {matchesGroup} from './organization.js';
import {groupOptions} from './organization-workspace.js';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const stamp=t=>new Date(t).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
const sourceTitle=(s,e)=>entityRecord(s,e)?.title||'Original idea';
export function showRecall({getState,dialog,change,now,error,message,openEntity,getView,onReturn},entity=null){
  let group=entity?'':getView(),query='',mode='list',editing=null,baseline=null,queue=[],index=0,rated=0,revealed=false,writing=false,active=null;
  const d=dialog('Active Recall',`<div id="recallMain"></div>`),root=d.querySelector('#recallMain');
  const cards=()=>recallCardsOf(getState(),{group,entity,query});
  const due=()=>recallCardsOf(getState(),{group,entity,query,now:now(),dueOnly:true});
  const dirty=()=>mode==='edit'&&baseline&&JSON.stringify(formValues())!==JSON.stringify(baseline);
  const allowLeave=()=>!writing&&(!dirty()||confirm('Discard unsaved learning card changes?'));
  const close=()=>{if(allowLeave()){if(onReturn)onReturn();else d.close();}};
  const closeButton=d.querySelector('[data-action=close-dialog]');closeButton.removeAttribute('data-action');closeButton.onclick=()=>{if(allowLeave())d.close();};d.oncancel=e=>{if(!allowLeave())e.preventDefault();};
  function formValues(){const f=root.querySelector('form');return {source:f.elements.source.value,question:f.elements.question.value,answer:f.elements.answer.value};}
  function list(){
    mode='list';active=null;baseline=null;const state=getState(),items=cards(),n=due().length;
    root.innerHTML=`<div class="recall-header"><button class="quiet" data-recall="garden">← Knowledge Garden</button>${entity?`<p><strong>${esc(sourceTitle(state,entity))}</strong></p>`:''}</div><div class="garden-controls">${entity?'':`<label>Space or group<select id="recallGroup">${groupOptions(state,group)}</select></label>`}<label>Search cards<input id="recallQuery" type="search" value="${esc(query)}" placeholder="Question, answer or idea…"></label></div><div class="recall-summary"><span><strong>${n}</strong> ready to review · ${items.length} ${items.length===1?'card':'cards'}</span><div><button class="primary" data-recall="practice" ${n?'':'disabled'}>Review ready cards</button> <button class="quiet" data-recall="new">New card</button></div></div><div id="recallCards"></div>`;
    function results(){
      const items=cards(),n=due().length;
      root.querySelector('.recall-summary span').textContent=n+' ready to review · '+items.length+' '+(items.length===1?'card':'cards');
      root.querySelector('[data-recall=practice]').disabled=!n;
      root.querySelector('#recallCards').innerHTML=items.map(c=>`<article class="recall-list-card"><strong>${esc(c.question)}</strong><small>${esc(sourceTitle(getState(),c.entity))} · ${c.paused?'Paused':isRecallDue(c,now())?'Ready to review':'Next review '+esc(stamp(c.dueAt))} · ${c.reviews.length} reviews</small><div class="annotation-actions"><button class="link" data-recall="edit" data-id="${c.id}">Edit</button><button class="link" data-recall="pause" data-id="${c.id}">${c.paused?'Resume':'Pause'}</button><button class="link" data-recall="source" data-id="${c.id}">Open source</button><button class="link danger" data-recall="delete" data-id="${c.id}">Delete</button></div></article>`).join('')||'<p class="doc-empty">No learning cards here yet. Create one when you find an idea worth remembering.</p>';
    }
    const groupInput=root.querySelector('#recallGroup');if(groupInput)groupInput.onchange=e=>{group=e.target.value;results();};
    root.querySelector('#recallQuery').oninput=e=>{query=e.target.value;results();};results();
  }
  function editor(card){
    mode='edit';editing=card||null;const state=getState(),available=entities(state).filter(e=>matchesGroup(state,e,group)),selected=card?.entity||entity;
    const source=selected?entityKey(selected):'';
    const options=available.map(e=>`<option value="${esc(entityKey(e))}" ${entityKey(e)===source?'selected':''}>${esc(entityLabel(e)+' · '+e.title)}</option>`).join('');
    root.innerHTML=`<button class="quiet" data-recall="list">← Learning cards</button><form id="recallForm"><label>Linked idea<select name="source" required ${selected?'disabled':''}>${selected?`<option value="${esc(source)}" selected>${esc(entityLabel(selected)+' · '+sourceTitle(state,selected))}</option>`:'<option value="">Choose an idea…</option>'+options}</select></label><label>Question<textarea name="question" required maxlength="10000" rows="3" placeholder="What would you like to recall?">${esc(card?.question)}</textarea></label><label>Answer<textarea name="answer" required maxlength="10000" rows="5" placeholder="What is the answer in your own words?">${esc(card?.answer)}</textarea></label><div class="dialog-actions"><button class="primary" type="submit">Save learning card</button></div></form>${card?.reviews.length?`<details class="recall-history"><summary>Review history (${card.reviews.length})</summary><ul>${[...card.reviews].reverse().map(r=>`<li>${esc(stamp(r.reviewedAt))} · ${esc(recallRatings.find(([key])=>key===r.rating)?.[1])} · next in ${esc(intervalLabel(r.intervalMinutes))}</li>`).join('')}</ul></details>`:''}`;
    baseline=formValues();
    root.querySelector('form').onsubmit=async e=>{e.preventDefault();const fields=formValues(),linked=selected||available.find(x=>entityKey(x)===fields.source);if(!linked){error(Error('Choose an existing idea.'));return;}await persist(async()=>{await change(s=>saveRecallCard(s,{id:card?.id||crypto.randomUUID(),entity:linked,question:fields.question,answer:fields.answer},card?.revision??null,now()));list();message('Learning card saved.');});};
  }
  function next(){
    mode='review';revealed=false;active=null;
    while(index<queue.length){const c=getState().recallCards?.find(c=>c.id===queue[index]);if(c&&isRecallDue(c,now())){active=c;break;}index++;}
    if(!active){mode='complete';root.innerHTML=`<section class="recall-review"><h3>Review session complete</h3><p>${rated} ${rated===1?'card':'cards'} reviewed. You can return whenever you want.</p><button class="primary" data-recall="list">Back to learning cards</button></section>`;return;}
    root.innerHTML=`<div class="recall-header"><button class="quiet" data-recall="list">← Learning cards</button><small>Card ${index+1} of ${queue.length}</small></div><section class="recall-review"><p class="garden-type">${esc(sourceTitle(getState(),active.entity))}</p><h3>${esc(active.question)}</h3><button class="primary" data-recall="reveal">Reveal answer</button><div id="recallAnswer" hidden><div class="recall-answer">${esc(active.answer)}</div><p>How well did you remember?</p><div class="recall-ratings">${recallRatings.map(([key,label])=>`<button class="quiet" data-recall="rate" data-rating="${key}"><strong>${label}</strong><small>${esc(intervalLabel(recallInterval(active.intervalMinutes,key)))}</small></button>`).join('')}</div></div><button class="link" data-recall="skip">Skip without changing schedule</button></section>`;
  }
  async function persist(fn){if(writing)return;writing=true;d.inert=true;try{await fn();}catch(e){error(e);}finally{writing=false;d.inert=false;}}
  d.onclick=async e=>{const b=e.target.closest('[data-recall]');if(!b||writing)return;const a=b.dataset.recall,c=getState().recallCards?.find(x=>x.id===b.dataset.id);
    if(a==='garden'){close();return;}
    if(a==='list'){if(allowLeave())list();return;}
    if(a==='new'){editor(null);return;}
    if(a==='edit'&&c){editor(c);return;}
    if(a==='source'&&c){openEntity(c.entity);return;}
    if(a==='pause'&&c){await persist(async()=>{await change(s=>pauseRecallCard(s,c.id,c.revision,!c.paused,now()));list();});return;}
    if(a==='delete'&&c&&confirm('Permanently delete this learning card and its review history? The original idea will remain.')){await persist(async()=>{await change(s=>deleteRecallCard(s,c.id,c.revision));list();message('Learning card deleted.');});return;}
    if(a==='practice'){queue=due().map(x=>x.id);index=0;rated=0;next();return;}
    if(a==='reveal'&&active){revealed=true;b.hidden=true;root.querySelector('#recallAnswer').hidden=false;return;}
    if(a==='skip'&&active){index++;next();return;}
    if(a==='rate'&&active&&revealed){const current=active;await persist(async()=>{await change(s=>reviewRecallCard(s,current.id,current.revision,b.dataset.rating,now()));rated++;index++;next();});}
  };
  list();
}
