import {bridgeExportItems,makeBridgePrompt,parseBridge,bridgePreview,bridgeModes,applyBridge,MAX_BRIDGE} from './bridge.js';

const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const label=k=>({book:'Book',annotation:'Annotation',thought:'Thought',document:'Document',topic:'Topic',recall:'Learning card',group:'Group',connection:'Connection',assignment:'Group assignment'})[k]||k;
const heading=r=>r.title||r.question||label(r.kind);
export function showBridge({getState,change,now,error,message,dialog,onChanged}){
  let selected=new Set(),request='',input='',query='',records=[],choices=[],d,busy=false;
  const items=bridgeExportItems(getState());
  const tabs=active=>`<div class="bridge-tabs"><button type="button" class="${active==='export'?'primary':'quiet'}" data-bridge="export" aria-pressed="${active==='export'}">Export prompt</button><button type="button" class="${active==='import'?'primary':'quiet'}" data-bridge="import" aria-pressed="${active==='import'}">Import JSON</button></div>`;
  function download(text){
    const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='marginalia-chatgpt-prompt.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function exportView(){
    d=dialog('ChatGPT Bridge',tabs('export')+`<p>Optional and entirely manual. Marginalia never sends anything to ChatGPT. Only copy or download content you are comfortable sharing, including spoilers from earlier reads.</p>
    <label>Your request or dictation<textarea id="bridgeRequest" rows="4" placeholder="Turn my thoughts into a reflection, create learning cards…">${esc(request)}</textarea></label>
    <h3>Choose context (optional)</h3><p>Nothing is selected by default. Book selections contain metadata, not full book text. Embedded thoughts and attachments are not expanded automatically.</p>
    <label>Filter context<input type="search" id="bridgeSearch" value="${esc(query)}" placeholder="Search title, type or note…"></label>
    <p id="bridgeSelectionCount" aria-live="polite"></p><div id="bridgeChoices" class="bridge-choices"></div>
    <div class="dialog-actions"><button type="button" class="primary" data-bridge="generate">Generate prompt</button></div>
    <section id="bridgeOutput" hidden><label>Review exactly what will be shared<textarea id="bridgePrompt" rows="12" readonly></textarea></label><div class="dialog-actions"><button type="button" class="quiet" data-bridge="download">Download prompt</button><button type="button" class="primary" data-bridge="copy">Copy prompt</button></div></section>`);
    const output=d.querySelector('#bridgeOutput');
    function refresh(){
      d.querySelector('#bridgeSelectionCount').textContent=selected.size+' selected';
      const terms=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
      d.querySelector('#bridgeChoices').innerHTML=items.filter(x=>terms.every(t=>(label(x.kind)+' '+x.label+' '+x.detail).toLowerCase().includes(t))).map((x,i)=>`<label class="bridge-option"><input type="checkbox" data-context="${esc(x.key)}" ${selected.has(x.key)?'checked':''}><span><strong>${esc(x.label)}</strong><small>${esc(label(x.kind)+' · '+x.detail.slice(0,200))}</small></span></label>`).join('')||'<p>No matching saved content.</p>';
    }
    function invalidate(){output.hidden=true;d.querySelector('#bridgePrompt').value='';}
    d.querySelector('#bridgeRequest').oninput=e=>{request=e.target.value;invalidate();};
    d.querySelector('#bridgeSearch').oninput=e=>{query=e.target.value;refresh();};
    d.querySelector('#bridgeChoices').onchange=e=>{const k=e.target.dataset.context;if(!k)return;e.target.checked?selected.add(k):selected.delete(k);d.querySelector('#bridgeSelectionCount').textContent=selected.size+' selected';invalidate();};
    refresh();
    d.onclick=async e=>{
      const a=e.target.closest('[data-bridge]')?.dataset.bridge;if(!a)return;
      if(a==='import'){importView();return;}
      try{
        if(a==='generate'){d.querySelector('#bridgePrompt').value=makeBridgePrompt(getState(),[...selected],request);output.hidden=false;}
        if(a==='download')download(d.querySelector('#bridgePrompt').value);
        if(a==='copy'){const box=d.querySelector('#bridgePrompt');try{await navigator.clipboard.writeText(box.value);message('Prompt copied.');}catch{box.focus();box.select();message('Prompt selected. Copy it manually.');}}
      }catch(e){error(e);}
    };
  }
  function importView(){
    records=[];choices=[];
    d=dialog('ChatGPT Bridge',tabs('import')+`<p>Paste a Marginalia Bridge v1 JSON response or choose a JSON file. Review every proposed action before saving. This is separate from full backup restore.</p><label>JSON response<textarea id="bridgeJson" rows="10" spellcheck="false" placeholder='{"format":"marginalia-bridge","schemaVersion":1,"records":[…]}'>${esc(input)}</textarea></label><label>Or choose a JSON file<input type="file" id="bridgeFile" accept=".json,application/json"></label><div class="dialog-actions"><button class="primary" type="button" data-bridge="preview">Preview JSON</button></div>`);
    d.querySelector('#bridgeJson').oninput=e=>{input=e.target.value;};
    d.querySelector('#bridgeFile').onchange=async e=>{
      const f=e.target.files[0];if(!f)return;const current=d,box=d.querySelector('#bridgeJson');
      try{if(f.size>MAX_BRIDGE)throw Error('Choose JSON up to 2 MB.');const text=await f.text();if(current===d&&box.isConnected){input=text;box.value=text;}}catch(e){error(e);}
    };
    d.onclick=e=>{
      const action=e.target.closest('[data-bridge]')?.dataset.bridge;
      if(action==='export'){exportView();return;}
      if(action==='preview')try{records=parseBridge(input);choices=records.map(()=>({mode:'skip',guard:null}));previewView();}catch(e){error(e);}
    };
  }
  function previewView(){
    d=dialog('Review import',`<p>Every proposal starts at Skip. Add creates a new entry. Merge appends content; Replace changes current wording. Existing thought sources, attachment links, document references and versions are retained. Card schedules remain unchanged. No changes until you save.</p>
    <div class="bridge-review">${records.map((r,i)=>`<article class="bridge-record" data-record="${i}"><h3>${esc(heading(r))}</h3><small>${esc(label(r.kind))}${r.target?' · Update proposed':''}</small><label>Action<select aria-label="Action for record ${i+1}" data-mode="${i}"><option value="skip">Skip</option>${bridgeModes(r).map(m=>`<option value="${m}">${({add:'Add as new',merge:'Merge with existing',replace:'Replace existing'})[m]}</option>`).join('')}</select></label><div class="bridge-comparison"></div></article>`).join('')}</div>
    <p id="bridgeSummary" role="status"></p><div class="dialog-actions"><button type="button" class="quiet" data-bridge="back">Back to JSON</button><button type="button" class="primary" data-bridge="apply" disabled>Import selected</button></div>`);
    function render(){
      const state=getState();let valid=true;
      for(let i=0;i<records.length;i++){
        const r=records[i],choice=choices[i],row=d.querySelector('[data-record="'+i+'"]'),area=row.querySelector('.bridge-comparison');row.querySelector('select').value=choice.mode;
        try{
          const p=bridgePreview(state,r,choice.mode==='skip'?'add':choice.mode);
          if(choice.mode!=='skip')choice.guard=p.guard;
          area.innerHTML=(p.before?`<details open><summary>Current</summary><pre>${esc(p.before)}</pre></details>`:'')+`<details ${choice.mode==='skip'?'':'open'}><summary>${choice.mode==='skip'?'Proposed content':'After import'}</summary><pre>${esc(p.after)}</pre></details>`;
        }catch(e){area.innerHTML='<p class="bridge-error">'+esc(e.message)+'</p>';if(choice.mode!=='skip')valid=false;}
      }
      const count=choices.filter(c=>c.mode!=='skip').length;
      let errorText='';
      if(count&&valid)try{applyBridge(structuredClone(state),records,choices,now());}catch(e){valid=false;errorText=e.message;}
      d.querySelector('#bridgeSummary').textContent=count+' of '+records.length+' selected'+(errorText?' · '+errorText:'');
      d.querySelector('[data-bridge=apply]').disabled=!count||!valid||busy;
    }
    d.querySelector('.bridge-review').onchange=e=>{if(e.target.dataset.mode===undefined)return;choices[Number(e.target.dataset.mode)]={mode:e.target.value,guard:null};render();};
    d.onclick=async e=>{
      const a=e.target.closest('[data-bridge]')?.dataset.bridge;if(busy)return;
      if(a==='back'){importView();return;}
      if(a!=='apply')return;
      if(choices.some(c=>c.mode==='replace')&&!confirm('Replace the current content of selected records? Previous thought and document versions and all card review histories are retained.'))return;
      busy=true;d.inert=true;try{
        let count;await change(s=>{count=applyBridge(s,records,choices,now());});
        onChanged?.();d.close();message(count+' Bridge record'+(count===1?'':'s')+' imported.');
      }catch(e){error(e);}finally{busy=false;d.inert=false;}
    };
    d.oncancel=e=>{if(busy)e.preventDefault();};
    render();
  }
  exportView();
}
