(()=>{
  const dialog=$('#passport'),content=$('#pass-content');
  const normalize=s=>s.trim().toLowerCase().replace(/\s+/g,' ');
  const day=d=>new Date(d+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
  const facets={all:'Bottles',distillery:'Distilleries',region:'Regions',style:'Styles'};
  const choices={yes:'Yes',price:'At the right price',no:'No'};
  let decision='';
  const pending=new Set();
  const marks=[
    ['First impression','Record a tasting note',b=>b.visits.some(v=>v.noted),'M10 30l3-8 15-15 5 5-15 15zM13 22l5 5M22 31h10'],
    ['Blind reveal','Rate a blind pour that gets revealed',b=>b.visits.some(v=>v.blind),'M5 20Q20 2 35 20Q20 38 5 20ZM25 20a5 5 0 1 1-10 0 5 5 0 1 1 10 0'],
    ['Style study','Explore three recorded styles','style','M7 11h10l-2 13H9zM23 11h10l-2 13h-6zM8 17h8M24 17h8M6 29h28'],
    ['Across regions','Identify two regions','region','M5 10l10-4 10 4 10-4v24l-10 4-10-4-10 4zM15 6v24M25 10v24'],
    ['Distillery tour','Explore three distilleries','distillery','M5 31V18l10-6v6l9-6v6h9v13zM26 18V7h5v11M11 24v2M18 24v2M25 24v2']
  ];
  let items=[],facet='all',value='',query='',limit=12,request=0;
  function groups(field){
    const bins=new Map();
    for(const b of items){
      const label=b[field];
      if(!label)continue;
      const key=normalize(label);
      if(!bins.has(key))bins.set(key,{label,count:0});
      bins.get(key).count++;
    }
    return [...bins.values()].sort((a,b)=>a.label.localeCompare(b.label));
  }
  function achieved([,,rule]){
    return typeof rule==='function'?items.some(rule):groups(rule).length>=(rule==='region'?2:3);
  }
  function stamp([title,hint,rule,path],earned){
    return `<li class="${earned?'earned':''}"><svg aria-hidden="true" viewBox="0 0 40 40" width="40" height="40" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round"><path d="${path}"/></svg><span><strong>${title}</strong><small>${hint}</small></span><b>${earned?'Earned':'Open'}</b></li>`;
  }
  function draw(data,focusId){
    items=data.bottles.map(b=>({...b,recorded:b.distillery,derived:palateStyle(b,b),style:b.custom.style||palateStyle(b,b),
      region:b.custom.region,distillery:b.custom.distillery||b.distillery,title:[b.whiskey_name,b.release].filter(Boolean).join(' · ')}));
    if(!items.length){
      content.innerHTML='<div class="pass-empty"><h3>Your first stamp</h3><p>Score a pour in Tastings to start your passport. Blind pours appear after the reveal.</p><button class="primary" data-start>Explore tastings →</button></div>';
      return;
    }
    const earned=marks.map(achieved);
    const first=items.reduce((d,b)=>b.visits.at(-1).date<d?b.visits.at(-1).date:d,items[0].visits[0].date);
    content.innerHTML=`<section class="pass-cover"><div><small>ISSUED TO</small><h3>${escape(currentUser.name)}</h3><p>First tasting · ${day(first)}</p></div>
      <svg class="pass-seal" viewBox="0 0 100 100" aria-hidden="true"><g fill="none" stroke="currentColor"><circle cx="50" cy="50" r="46" stroke-width="3" stroke-dasharray="1.5 3"/><circle cx="50" cy="50" r="41"/><circle cx="50" cy="50" r="34" stroke-dasharray="60 7"/><path d="M25 70h50M37 30h26"/></g><text x="50" y="62" text-anchor="middle" font-size="35" fill="currentColor" font-family="Georgia">5B</text></svg></section>
      <div class="pass-facets" role="group" aria-label="Explore passport">${Object.entries(facets).map(([key,name])=>`<button data-facet="${key}" aria-pressed="${facet===key}"><b>${key==='all'?items.length:groups(key).length}</b>${name}</button>`).join('')}</div>
      <details class="pass-marks"><summary>Milestones <span>${earned.filter(Boolean).length} of ${marks.length} earned</span></summary><ul>${marks.map((mark,i)=>stamp(mark,earned[i])).join('')}</ul></details>
      <div id="pass-filter"></div>
      <input type="search" id="pass-search" aria-label="Search passport" placeholder="Search bottles, regions or styles">
      <select id="buy-filter" aria-label="Filter by buy-again decision">
        <option value="">Buy again? · All bottles</option>
        ${Object.entries(choices).map(([key,label])=>`<option value="${key}">${label}</option>`).join('')}
        <option value="unset">Undecided</option>
      </select>
      <div id="pass-count" role="status"></div><div id="pass-list"></div>
      <button id="pass-more" class="secondary">Show more</button>
      <details class="pass-method"><summary>How your passport works</summary><p>Entries match by name, release and proof. Repeat visits stay together. Blind samples wait for the reveal. Styles use recorded categories and label wording. Add or correct details privately on any bottle.</p></details>`;
    $('#pass-search').value=query;
    $('#buy-filter').value=decision;
    filter();render();
    if(focusId){
      const entry=content.querySelector('[data-entry="'+focusId+'"]');
      if(entry){entry.open=true;entry.querySelector('summary').focus({preventScroll:true});entry.scrollIntoView({block:'nearest'});}
    }
  }
  function filter(){
    const options=facet==='all'?[]:groups(facet);
    $('#pass-filter').innerHTML=facet==='all'?'':`<select id="pass-group" aria-label="Filter ${facets[facet]}"><option value="">All recorded ${facets[facet].toLowerCase()}</option>${options.map(({label,count})=>`<option value="${escape(normalize(label))}">${escape(label)} (${count})</option>`).join('')}<option value=":missing">Not recorded</option></select>`;
    if($('#pass-group'))$('#pass-group').value=value;
  }
  function decisionText(choice){
    return choice?'Buy again? '+choices[choice]:'';
  }
  function row(b){
    const newest=b.visits[0],n=b.visits.length;
    const fields=[['region','Region','e.g. Kentucky'],['distillery','Distillery',b.recorded],['style','Style',b.derived]];
    return `<details class="pass-entry" data-entry="${b.id}"><summary><span><strong>${escape(b.title)}</strong><small>${escape([b.proof?b.proof+' proof':'',b.style,b.region].filter(Boolean).join(' · '))}</small><small>${day(newest.date)} · ${n} tasting${n===1?'':'s'}</small><span class="buy-label">${decisionText(b.buyAgain)}</span></span><b>${newest.score}/10</b></summary>
      <p>${escape(b.distillery||'Distillery not recorded')}</p>
      <div class="buy-choice" role="group" aria-label="Would I buy it again?">
        <strong>Would I buy it again?</strong>
        <div>${Object.entries(choices).map(([key,label])=>`<button type="button" data-buy="${key}" aria-pressed="${key===b.buyAgain}">${label}</button>`).join('')}</div>
        <small role="status">Only you can see this. Tap again to clear.</small>
      </div>
      <details class="pass-edit"><summary>${b.region?'Edit passport details':'Add region or edit details'}</summary>
        <form data-edit-pass="${b.id}"><p>Only you can see these changes. Clear a field to use the original details.</p>
          ${fields.map(([key,title,hint])=>`<label>${title}<input name="${key}" maxlength="100" placeholder="${escape(hint||'Not recorded')}" value="${escape(b.custom[key])}"></label>`).join('')}
          <button class="primary" type="submit">Save details</button><span role="alert"></span></form></details>
      <div class="pass-history">${b.visits.map(v=>`<button data-visit="${v.id}"><span>${escape(v.flight||'Journal entry')}<small>${day(v.date)}</small></span><b>${v.score}/10 →</b></button>`).join('')}</div></details>`;
  }
  function render(){
    const q=normalize(query);
    const found=items.filter(b=>(!decision||(decision==='unset'?!b.buyAgain:b.buyAgain===decision))&&(facet==='all'||(value===':missing'?!b[facet]:b[facet]&&(!value||normalize(b[facet])===value)))&&
      normalize([b.title,b.distillery,b.style,b.region].join(' ')).includes(q));
    $('#buy-filter').hidden=!decision&&!items.some(b=>b.buyAgain);
    $('#pass-count').textContent=found.length?found.length+' bottle'+(found.length===1?'':'s')+' · Most recent score shown':
      facet==='region'&&!query&&!value&&!decision?'Open Bottles to add a region to a tasting.':'No matches. Try another filter.';
    $('#pass-list').innerHTML=found.slice(0,limit).map(row).join('');
    $('#pass-more').hidden=found.length<=limit;
  }
  async function open(){
    const token=++request;decision='';
    facet='all';value='';query='';limit=12;
    content.textContent='Opening passport…';
    if(!dialog.open)dialog.showModal();
    dialog.scrollTop=0;
    try{const data=await api('passport');if(token===request)draw(data);}
    catch{if(token===request)content.innerHTML='<p>Couldn’t load your passport.</p><button class="secondary" data-retry>Try again</button>';}
  }
  for(const b of document.querySelectorAll('[data-passport]'))b.onclick=open;
  dialog.onclose=()=>{request++;items=[];content.replaceChildren();};
  content.oninput=e=>{if(e.target.id==='pass-search'){query=e.target.value;limit=12;render();}};
  content.onchange=e=>{
    if(e.target.id==='buy-filter'){decision=e.target.value;limit=12;render();}
    if(e.target.id==='pass-group'){value=e.target.value;limit=12;render();}};
  async function choose(button){
    const id=Number(button.closest('[data-entry]').dataset.entry);
    const item=items.find(x=>x.id===id);
    if(!item||pending.has(id))return;
    const token=request,choice=button.dataset.buy===item.buyAgain?'':button.dataset.buy;
    pending.add(id);
    const group=button.closest('.buy-choice');
    group.setAttribute('aria-busy','true');
    try{
      await api('passport','PUT',{id,buyAgain:choice});
      if(token!==request)return;
      const current=items.find(x=>x.id===id);
      if(!current)return;
      current.buyAgain=choice;
      const entry=content.querySelector('[data-entry="'+id+'"]');
      if(!entry||decision){
        render();
        $('#pass-count').textContent=(choice?'Decision saved. ':'Decision cleared. ')+$('#pass-count').textContent;
        if(decision)$('#buy-filter').focus({preventScroll:true});
        return;
      }
      entry.querySelector('.buy-label').textContent=decisionText(choice);
      for(const b of entry.querySelectorAll('[data-buy]'))b.setAttribute('aria-pressed',String(b.dataset.buy===choice));
      entry.querySelector('.buy-choice small').textContent=choice?'Saved privately. Tap again to clear.':'Decision cleared. Only you can see this.';
      $('#buy-filter').hidden=!items.some(b=>b.buyAgain);
    }catch(err){group.querySelector('small').textContent=err.message;}
    finally{pending.delete(id);group.removeAttribute('aria-busy');}
  }
  content.onclick=e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.buy){choose(b);return;}
    if(b.dataset.facet){
      facet=b.dataset.facet;value='';query='';limit=12;$('#pass-search').value='';
      for(const x of content.querySelectorAll('[data-facet]'))x.setAttribute('aria-pressed',String(x===b));
      filter();render();
    }else if(b.id==='pass-more'){
      const index=limit;limit+=12;render();content.querySelectorAll('.pass-entry>summary')[index]?.focus();
    }else if(b.hasAttribute('data-retry'))open();
    else if(b.dataset.visit||b.hasAttribute('data-start')){
      dialog.close();if($('#palate-dialog').open)$('#palate-dialog').close();
      if(!b.dataset.visit){$('#events-nav').click();return;}
      $('#home-journal').click();
      restoreNote(Number(b.dataset.visit));
      const entry=$('#tasting-history [data-note="'+b.dataset.visit+'"]');
      if(entry){entry.tabIndex=-1;entry.focus({preventScroll:true});entry.scrollIntoView({block:'center'});}
      else refresh().then(()=>restoreNote(Number(b.dataset.visit))).catch(()=>toast('Refresh to see your journal.'));
    }
  };
  content.onsubmit=async e=>{
    e.preventDefault();
    const form=e.target,id=Number(form.dataset.editPass),button=form.querySelector('button'),token=request;
    button.disabled=true;
    try{
      const data=await api('passport','PUT',{id,...Object.fromEntries(new FormData(form))});
      if(request!==token)return;
      facet='all';value='';query='';limit=Math.max(limit,data.bottles.findIndex(b=>b.id===id)+1);
      draw(data,id);$('#pass-count').textContent='Passport details saved.';
    }catch(err){form.querySelector('[role=alert]').textContent=err.message;}
    finally{button.disabled=false;}
  };
})();
