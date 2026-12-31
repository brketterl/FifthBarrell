function planWhen(e){
  const date=new Date(e.event_date+'T12:00:00').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',year:'numeric'});
  const {start_time,zone}=e.plan;
  if(!start_time)return date+' · Time TBD';
  const [h,m]=start_time.split(':');
  return date+' · '+(h%12||12)+':'+m+(h>=12?' PM':' AM')+' · '+zone.replaceAll('_',' ');
}
function nextGathering(today){
  return state.events.filter(e=>e.plan&&!e.plan.launched&&e.event_date>=today)
    .sort((a,b)=>(a.event_date+(a.plan.start_time||'24')).localeCompare(b.event_date+(b.plan.start_time||'24')))[0];
}
const answers={going:'Going',maybe:'Maybe',no:'Can’t go'};
function replyButtons(e){
  const p=e.plan;
  return `<div class="responses" role="group" aria-label="Your RSVP for ${escape(e.name)}">
    ${Object.entries(answers).map(([key,label])=>`<button data-plan="${e.id}" data-reply="${key}" aria-pressed="${p.mine===key}">${p.mine===key?'✓ ':''}${label}</button>`).join('')}</div>`;
}
function homePlan(e){
  const box=$('#home-plan');
  box.hidden=!e;
  box.innerHTML=e?`<div class="plan-meta"><strong>${escape(e.location||'Location TBD')}</strong><span>${e.plan.going} going</span></div>
    <p>Hosted by ${escape(owner(e.host_member_id))} · ${e.blind_mode?'Blind':'Open-label'} tasting</p>${replyButtons(e)}`:'';
}
function planView(e){
  const p=e.plan;
  const groups=p.host?Object.entries({...answers,pending:'No reply'}).map(([key,label])=>{
    const people=state.members.filter(m=>m.role&&(p.replies.find(r=>r.member_id===m.id)?.answer||'pending')===key);
    return `<p><strong>${label} (${people.length})</strong> · ${people.map(m=>escape(m.name)).join(', ')||'—'}</p>`;
  }).join(''):'';
  const own=p.bottles.find(b=>b.member_id===currentUser.member_id);
  return `<article class="night-plan" data-id="${e.id}">
    <div class="night-head"><div class="eyebrow">${e.blind_mode?'Blind':'Open-label'} tasting · Hosted by ${escape(owner(e.host_member_id))}</div>
    <h2>${escape(e.name)}</h2><strong>${escape(planWhen(e))}</strong><p>${escape(e.location||'Location TBD')}</p></div>
    <div class="night-section"><h3>Can you make it?</h3>${replyButtons(e)}
    ${p.host?`<details data-roster><summary>${p.going} going · View replies</summary>${groups}</details>`:`<p>${p.going} going · Only hosts and admins see named replies.</p>`}
    </div><div class="night-section"><h3>Bottles · ${p.count}${p.target?' of '+p.target:''}</h3>
    ${p.target?`<progress value="${p.count}" max="${p.target}" aria-label="Bottles committed"></progress>`:''}
    ${e.blind_mode?'<p>Blind flight · Only you, the host and admins see your pick.</p>':''}
    ${p.bottles.map(b=>`<p><strong>${escape(b.bottle)}</strong> · ${escape(owner(b.member_id))}</p>`).join('')}
    ${p.mine==='going'?`<button class="secondary" data-action="bring">${own?'Change bottle':'＋ Bring a bottle'}</button>
      ${own?'<button class="secondary" data-action="withdraw">Withdraw</button>':''}`:'<p>Choose Going to offer a bottle.</p>'}</div>
    ${p.host?`<div class="night-section">
      <button class="builder-open" data-builder="${e.id}"><span>${p.lineup?'Review lineup':'Build a flight'}<small>${p.lineup?p.lineup.picks.length+' host picks · Private until launch':'Choose a theme · Optional AI picks'}</small></span><span aria-hidden="true">→</span></button>
      ${p.lineup?'<p>'+p.count+' commitments + '+p.lineup.picks.length+' host picks</p>':''}</div>`:''}
    <div class="night-section night-tools">
    <button class="secondary" data-action="share">Share invite</button>
    ${p.host?'<button class="secondary" data-action="edit">Edit plans</button><button class="primary" data-action="launch">Start flight →</button><details><summary>Manage gathering</summary><button class="danger" data-action="cancel">Cancel gathering</button></details>':''}
    </div></article>`;
}
function sampleKey(e){
  if(!e.blind_mode||!e.plan?.host||!e.plan.launched||!e.plan.bottles.length)return '';
  return '<details class="host-key"><summary>Private sample key · Host only</summary>'+
    e.plan.bottles.map(b=>'<p>'+escape(b.sample)+' · '+escape(b.bottle)+' · '+escape(owner(b.member_id))+'</p>').join('')+'</details>';
}
function setupNightPlanner(){
  const form=$('#event-form'),fields=form.elements,bring=$('#bring-form');
  let editId=null,bottleEvent=null,saving=false;
  function mode(){
    $('#schedule-fields').hidden=!fields.planned.checked;
    form.querySelector('[type=submit]').textContent=editId?'Save changes':fields.planned.checked?'Schedule tasting':'Create event';
  }
  function open(e){
    editId=e?.id||null;
    form.reset();
    fields.name.value=e?.name||'';
    fields.event_date.value=e?.event_date||localDate();
    fields.location.value=e?.location||'';
    fields.tasting_mode.value=e?.blind_mode?'blind':'open';
    fields.tasting_mode.disabled=!!e;
    fields.planned.checked=!!e;
    fields.planned.closest('label').hidden=!!e;
    fields.start_time.value=e?.plan.start_time||'';
    fields.target.value=e?.plan.target||'';
    const zone=e?.plan.zone||Intl.DateTimeFormat().resolvedOptions().timeZone||'America/Chicago';
    const zones=new Set([zone,'America/Chicago','America/New_York','America/Denver','America/Los_Angeles','UTC',...(Intl.supportedValuesOf?.('timeZone')||[])]);
    fields.zone.replaceChildren(...Array.from(zones,z=>new Option(z.replaceAll('_',' '),z)));
    fields.zone.value=zone;
    $('#event-dialog h2').textContent=e?'Edit gathering':'Host a tasting';
    $('#event-error').textContent='';
    mode();$('#event-dialog').showModal();
  }
  $('#add-event').onclick=()=>open();
  fields.event_date.onchange=()=>{if(fields.event_date.value>localDate()){fields.planned.checked=true;mode();}};
  fields.planned.onchange=mode;
  form.onsubmit=async ev=>{
    ev.preventDefault();
    const data=Object.fromEntries(new FormData(form));
    data.planned=fields.planned.checked;
    await submit(form,form.querySelector('[type=submit]'),$('#event-error'),async()=>{
      const result=editId?await api('plans/'+editId+'/edit','PUT',data):await api('events','POST',data);
      selectedEventId=String(editId||result.id);
      toast(editId?'Plans updated.':data.planned?'Gathering scheduled.':'Event created. Add the first pour to your flight.');
    });
  };
  const update=(id,action,data)=>api('plans/'+id+'/'+action,'PUT',data);
  bring.onsubmit=async ev=>{
    ev.preventDefault();
    const bottle=bring.elements.bottle.value.trim();
    if(!bottle){$('#bring-error').textContent='Enter a bottle name.';return;}
    await submit(bring,bring.querySelector('[type=submit]'),$('#bring-error'),()=>update(bottleEvent,'bottle',{bottle}));
  };
  async function handle(ev){
    const button=ev.target.closest('[data-reply],[data-action]');
    if(!button||saving)return;
    const id=Number(button.dataset.plan||button.closest('.night-plan').dataset.id);
    const e=state.events.find(x=>x.id===id),p=e?.plan;
    if(!p||p.launched)return;
    const {action,reply}=button.dataset;
    const own=p.bottles.find(b=>b.member_id===currentUser.member_id);
    if(action==='edit')return open(e);
    if(action==='bring'){
      bottleEvent=id;
      $('#bring-error').textContent='';
      bring.elements.bottle.value=own?.bottle||'';
      $('#bring-options').replaceChildren(...state.bottles.filter(b=>b.member_id===currentUser.member_id).map(b=>new Option('',[b.name,b.release,b.year].filter(Boolean).join(' · '))));
      $('#bring-dialog').showModal();return;
    }
    if(action==='share'){
      const url=location.origin+'/#plan='+id;
      const text=e.name+' · '+planWhen(e)+' · Sign in to RSVP';
      try{
        if(navigator.share)return await navigator.share({title:e.name,text,url});
        await navigator.clipboard.writeText(text+' '+url);toast('Member invite copied.');
      }catch(err){if(err.name!=='AbortError')prompt('Copy this member invite',text+' '+url);}
      return;
    }
    if(reply===p.mine||reply&&reply!=='going'&&own&&!confirm('Change your RSVP and withdraw your bottle?'))return;
    if(action==='cancel'&&!confirm('Delete this gathering, all replies and bottle commitments?'))return;
    const total=p.count+(p.lineup?.picks.length||0);
    if(action==='launch'&&!confirm('Start the flight with '+total+' bottle(s) including host picks? Planning will close. You can add more pours during the flight.'))return;
    const fromHome=!!button.closest('#home-plan');
    saving=true;button.disabled=true;
    try{
      if(action==='cancel')await api('events/'+id,'DELETE');
      else if(action==='launch')await update(id,'launch',{count:p.count,token:p.lineup?.token});
      else if(action==='withdraw')await update(id,'bottle',{bottle:''});
      else await update(id,'reply',{answer:reply});
      await refresh();
      if(action==='launch'&&String(id)===selectedEventId){showPanel(total?'live':'flight');toast(e.blind_mode&&total?'Flight started. Find your private sample key under Flight.':'Flight started.');}
      if(reply){
        toast('RSVP saved · '+answers[reply]);
        document.querySelector((fromHome?'#home-plan':'#event-content')+' [data-plan="'+id+'"][data-reply="'+reply+'"]')?.focus({preventScroll:true});
      }
    }catch(err){toast(err.message);}finally{saving=false;button.disabled=false;}
  }
  $('#home-plan').addEventListener('click',handle);
  $('#event-content').addEventListener('click',handle);
}
