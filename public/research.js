// This dialog stays separate from both entry forms so Enter never saves a bottle.
function showSavedResearch(matches,pour){
  const area=$(pour?'#saved-pour-research':'#saved-research');
  area.hidden=!matches?.length;
  area.replaceChildren();
  for(const m of matches||[]){
    const b=document.createElement('button');
    b.type='button';b.className='saved-match';
    b.textContent='Saved research · '+m.name+' →';
    b.onclick=()=>researchDialog.open(pour?'pour':'bottle',m.id);
    area.append(b);
  }
}

const researchDialog=(()=>{
  const dialog=$('#research-dialog'),form=$('#research-form'),query=$('#research-query');
  const status=$('#research-status'),results=$('#research-results'),run=$('#run-research');
  const labels={name:'Bottle',distillery:'Distillery',label:'Label',expression:'Expression',release:'Batch / release',
    year:'Release year',proof:'Proof',age_years:'Age in years',size_ml:'Size in mL',bourbon_notes:'Tasting profile',
    producer:'Producer',mash_bill:'Mash bill',msrp:'MSRP',retail:'Observed retail',history:'Background'};
  const pourKeys=['distillery','proof','label','expression','release'];
  let mode,version=0;
  const record=()=>$(mode==='pour'?'#pour-form':'#bottle-form');
  const nameKey=()=>mode==='pour'?'whiskey_name':'name';
  function busy(active){
    run.disabled=active;query.readOnly=active;
    status.classList.toggle('searching',active);
    run.textContent=active?'Searching…':'Search with AI';
  }
  function open(kind,id){
    if(kind==='pour'&&$('#pour-identity-lookup').hidden)return;
    mode=kind;
    version++;
    busy(false);results.replaceChildren();status.textContent='';
    form.hidden=!!id;
    $('#research-title').textContent=id?'Bottle research':'Find a bottle';
    if(!id){
      const f=record().elements;
      const clue=kind==='pour'?$('#pour-lookup').value||f.whiskey_name.value:f.name.value;
      query.value=[clue,f.release.value,f.year?.value].filter(Boolean).join(' ').trim().slice(0,250);
    }
    dialog.showModal();dialog.scrollTop=0;
    if(id)load(id);
    else if(!query.value)query.focus();
  }
  async function load(id){
    const token=++version;
    status.textContent='Opening saved research…';
    try{
      const result=await api('research/'+encodeURIComponent(id));
      if(token===version&&dialog.open)review(result);
    }catch(e){if(token===version)status.textContent=e.message;}
  }
  function choices(matches){
    results.replaceChildren();
    if(!matches.length){
      status.textContent='No clear match. Try the brand, a color or a batch code.';
      return;
    }
    if(matches.length===1){review(matches[0]);return;}
    status.textContent='Which one looks right?';
    for(const match of matches){
      const f=match.fields,button=document.createElement('button');
      button.type='button';button.className='research-choice';
      const facts=[f.release?.value,f.year?.value,f.proof?f.proof.value+' proof':''].filter(Boolean);
      button.innerHTML=`<strong>${escape(f.name.value)}</strong><small>${escape(facts.join(' · '))}</small>${escape(match.reason)}`;
      button.onclick=()=>review(match,matches);
      results.append(button);
    }
  }
  form.onsubmit=async e=>{
    e.preventDefault();
    if(run.disabled)return;
    const token=++version;
    results.replaceChildren();busy(true);query.blur();
    status.textContent='Checking the catalog, saved matches and product sources…';
    try{
      const data=await api('research','POST',{query:query.value.trim()});
      if(token!==version||!dialog.open)return;
      choices(data.matches);
    }catch(error){if(token===version)status.textContent=error.message;}
    finally{if(token===version)busy(false);}
  };
  query.oninput=()=>{results.replaceChildren();status.textContent='';};
  function review(match,others){
    const {fields:f}=match,readonly=mode==='view',pour=mode==='pour';
    const target=readonly?null:record().elements;
    const writable=pour?pourKeys:[...identityKeys,...(destination==='cabinet'?['bourbon_notes']:[])];
    form.hidden=true;
    status.textContent='Researched '+match.checked+' · Check the exact release.';
    const extra=f.proof?' · '+Number((f.proof.value/2).toFixed(2))+'% ABV':'';
    const link=field=>field.url?safeSourceLink(field.url,'Source ↗'):'AI suggestion';
    const actions=readonly?'':`<div class="research-actions">
      <button type="button" class="primary" id="apply-research">Use selected details</button>
      ${!pour&&destination==='cabinet'?'<button type="button" class="secondary" id="photo-research">Use &amp; find photo</button>':''}</div>`;
    const rows=[],notes=[];
    for(const [key,title] of Object.entries(labels)){
      const field=f[key];
      if(!field||key==='name')continue;
      const editable=!readonly&&writable.includes(key);
      const checked=editable&&field.url&&f.name.url&&!target[key].value.trim();
      const detail=`<span><b>${title}</b>${escape(field.value)}${key==='proof'?extra:''}
        <small>${link(field)}${editable&&target[key].value.trim()?' · Already filled':''}</small></span>`;
      if(editable)rows.push(`<label><input type="checkbox" data-fact="${key}" ${checked?'checked':''}>${detail}</label>`);
      else notes.push(`<div class="fact">${detail}</div>`);
    }
    results.innerHTML=`<h3>${escape(f.name.value)}</h3><small>${link(f.name)}</small>
      <p>${escape(match.reason)}</p>
      ${readonly?'':'<p class="help">Use this name and checked fields. Other values stay as entered.</p>'}
      ${rows.join('')}
      ${notes.length?'<details '+(readonly?'open':'')+'><summary>Product profile &amp; references</summary>'+notes.join('')+'</details>':''}
      ${readonly?'':'<button class="secondary" id="other-research" type="button">'+(others?'Other matches':'Change search')+'</button>'}
      ${actions}`;
    dialog.scrollTop=0;
    if(readonly)return;
    if(!pour){
      const note=document.createElement('p');
      note.className='help';
      note.textContent='The full research card stays attached for reference, separate from your entries.';
      results.querySelector('.research-actions').before(note);
    }
    $('#other-research').onclick=()=>{form.hidden=false;results.replaceChildren();status.textContent='';if(others)choices(others);dialog.scrollTop=0;};
    function apply(photo){
      if(pour&&$('#pour-identity-lookup').hidden)return;
      const data={};
      for(const box of results.querySelectorAll('[data-fact]:checked'))data[box.dataset.fact]=f[box.dataset.fact].value;
      const same=normalized(target[nameKey()].value)===normalized(f.name.value);
      if(pour){pourLookup.reset();target.bottle_id.value='';}
      else bottleLookup.reset();
      if(!same||Object.hasOwn(data,'release'))target.catalog_id.value='';
      target[nameKey()].value=f.name.value;
      for(const [k,v] of Object.entries(data))target[k].value=v;
      syncStrength(pour?'pour':'bottle');
      if(!pour){
        target.research_id.value=match.id;
        $('#match-info').textContent='Research attached. Check the name, proof and batch before saving.';
        updateBottleInfo();
      }
      dialog.close();
      if(photo){
        $('#bottle-image').open=true;
        $('#find-photo').click();
        $('#bottle-image').scrollIntoView({block:'start'});
      }else if(!pour)$('#bottle-form .bottle-scroll').scrollTop=0;
      else target.whiskey_name.scrollIntoView({block:'center'});
    }
    $('#apply-research').onclick=()=>apply(false);
    if($('#photo-research'))$('#photo-research').onclick=()=>apply(true);
  }
  $('#exit-research').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{version++;busy(false);});
  $('#ask-bottle').onclick=()=>open('bottle');
  $('#ask-pour').onclick=()=>open('pour');
  document.addEventListener('click',e=>{
    const id=e.target.closest('[data-profile]')?.dataset.profile;
    if(id)open('view',id);
  });
  return {open};
})();
