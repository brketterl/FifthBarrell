(()=>{
  const dialog=$('#complete-dialog'),body=$('#complete-body'),status=$('#complete-status');
  const fields={distillery:'Distillery',proof:'Proof',age_years:'Age',size_ml:'Size',release:'Batch / release',year:'Year',label:'Label',expression:'Expression',bourbon_notes:'Tasting profile'};
  const missing=b=>Object.keys(fields).filter(k=>b[k]==null||String(b[k]).trim()==='');
  const display=(k,v)=>escape(v)+(k==='size_ml'?' mL':k==='age_years'?' years':'');
  const subtitle=b=>[b.release,b.year,b.distillery,b.proof!=null?b.proof+' proof':''].filter(Boolean).join(' · ');
  const link=(url,title)=>url?safeSourceLink(url,title):escape(title);
  let token=0,bottle,data,search='',saved=new Set();
  function shelf(){
    const term=search.trim().toLowerCase();
    const mine=state.bottles.filter(b=>b.member_id===currentUser.member_id&&missing(b).length);
    const matches=mine.filter(b=>(b.name+' '+subtitle(b)).toLowerCase().includes(term));
    matches.sort((a,b)=>Number(saved.has(a.id))-Number(saved.has(b.id))||a.name.localeCompare(b.name));
    $('#complete-list').innerHTML=matches.map(b=>{
      const gaps=missing(b);
      const label=gaps.slice(0,3).map(k=>fields[k]).join(' · ')+(gaps.length>3?' +'+(gaps.length-3):'');
      return `<button type="button" data-complete="${b.id}"><span><strong>${escape(b.name)}</strong>
        <small>${escape(subtitle(b))}</small><small>${saved.has(b.id)?'✓ Updated · ':''}${label}</small></span><span aria-hidden="true">›</span></button>`;
    }).join('')||'<p>'+(term?'No matching bottles.':state.bottles.some(b=>b.member_id===currentUser.member_id)?'All recorded fields are filled.':'Add a bottle to your cabinet to get started.')+'</p>';
  }
  function list(message=''){
    token++;bottle=data=null;status.textContent=message;
    body.innerHTML=`<p>Pick one of your bottles to check blank fields. Some details, like age or batch, may not apply.</p>
      <input type="search" id="complete-find" placeholder="Find a bottle in my cabinet" aria-label="Search my cabinet">
      <div id="complete-list"></div>`;
    $('#complete-find').value=search;
    $('#complete-find').oninput=e=>{search=e.target.value;shelf();};
    shelf();dialog.scrollTop=0;
  }
  function header(){
    return `<button type="button" class="secondary" id="complete-back">← My bottles</button>
      <h3>${escape(bottle.name)}</h3><p>${escape(subtitle(bottle))}</p>`;
  }
  function review(index){
    const match=data.matches[index];
    const box=$('#complete-review');
    if(!match){
      box.innerHTML='<p>No sourced details to add yet. Try another lookup or edit the bottle yourself.</p>';return;
    }
    const conflicts=match.differences;
    const blocked=conflicts.some(d=>['proof','year','release'].includes(d.key));
    const warnings=conflicts.map(d=>`<li>${fields[d.key]} · Yours ${display(d.key,bottle[d.key])} · Match ${display(d.key,d.value)}</li>`).join('');
    box.innerHTML=`<div class="fill-source"><strong>${escape(match.name)}</strong>
      <small>${link(match.url,match.source)} ${match.checked?' · '+escape(match.checked):''}</small></div>
      ${match.exact?'':'<p>Different name. Check this is your exact bottle.</p>'}
      ${warnings?'<ul>'+warnings+'</ul>':''}
      ${blocked?'<p>Proof or release differs. Choose a different match.</p>':`
        <p>Select only details that match your label. Filled fields stay untouched.</p>
        <form id="complete-form" data-index="${index}">
          ${match.suggestions.map(f=>`<div class="fill-fact"><label><input type="checkbox" name="field" value="${f.key}">
            <span><small>${fields[f.key]}</small>${display(f.key,f.value)}</span></label>
            ${f.url?link(f.url,'Source'):''}</div>`).join('')}
          <button type="submit" class="primary" disabled>Save selected details</button>
        </form>`}`;
  }
  function show(ai=false){
    const found=data.results||[];
    const preferred=data.matches.findIndex(m=>found.includes(m.id));
    const index=Math.max(preferred,0);
    body.innerHTML=header()+`
      ${data.matches.length>1?`<label>Compare matches<select id="complete-matches">${data.matches.map((m,i)=>
        `<option value="${i}" ${i===index?'selected':''}>${i+1}. ${escape(m.name)} · ${m.kind==='catalog'?'Catalog':'Research'}${m.differences.length?' · Check differences':''}</option>`).join('')}</select></label>`:''}
      <div id="complete-review"></div>
      <div class="fill-ai">${data.enabled?`<button class="secondary" type="button" id="complete-ai">Search with AI</button>
        <small>Uses saved research first. If needed, OpenAI searches the web with these bottle details and catalog hints.</small><p>${escape(data.query)}</p>`:'<small>AI search unavailable. Catalog and saved matches are still available.</small>'}
      <button class="secondary" id="complete-edit" type="button">Edit bottle manually</button></div>`;
    review(index);
    status.textContent=ai?(preferred<0?'No additional sourced details found.':data.cached?'Saved research loaded.':'Research ready for review.'):'';
    dialog.scrollTop=0;
  }
  async function load(ai=false){
    const current=++token;
    body.innerHTML=header();
    status.textContent=ai?'Checking product sources…':'Checking catalog and saved research…';
    try{
      const result=await api('complete/'+bottle.id,ai?'POST':'GET',ai?{version:data.version}:undefined);
      if(current!==token)return;
      data=result;bottle={...bottle,...data.bottle};show(ai);
    }catch(e){
      if(current!==token)return;
      if(ai)show();
      status.textContent=e.message;
    }
  }
  $('#complete-open').onclick=()=>{search='';saved.clear();dialog.showModal();list();};
  dialog.addEventListener('close',()=>{token++;body.replaceChildren();bottle=data=null;});
  body.onclick=e=>{
    const b=e.target.closest('button');
    if(!b)return;
    if(b.dataset.complete){
      bottle=state.bottles.find(x=>x.id===Number(b.dataset.complete));load();
    }else if(b.id==='complete-back')list();
    else if(b.id==='complete-ai')load(true);
    else if(b.id==='complete-edit'){const item=bottle;dialog.close();bottleDialog(item);}
  };
  body.onchange=e=>{
    if(e.target.id==='complete-matches')review(Number(e.target.value));
    if(e.target.name==='field'){
      const form=e.target.form,count=form.querySelectorAll(':checked').length;
      const save=form.querySelector('button');
      save.disabled=!count;
      save.textContent=count?'Save '+count+' detail'+(count===1?'':'s'):'Save selected details';
    }
  };
  body.onsubmit=async e=>{
    e.preventDefault();
    const form=e.target,match=data.matches[Number(form.dataset.index)],current=++token,item=bottle;
    const fields=new FormData(form).getAll('field');
    if(!fields.length||body.inert)return;
    body.inert=true;status.textContent='Saving…';
    try{
      const result=await api('complete/'+item.id,'PATCH',{version:data.version,kind:match.kind,source:match.id,fields});
      saved.add(item.id);
      try{await refresh();}catch{toast('Details saved. Refresh your cabinet.');dialog.close();return;}
      if(current===token)list('Saved '+result.saved+' detail'+(result.saved===1?'':'s')+' for '+item.name+'.');
    }catch(err){if(current===token){status.textContent=err.message;dialog.scrollTop=0;}}
    finally{body.inert=false;}
  };
})();
