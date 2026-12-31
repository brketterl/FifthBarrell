// Only participation and completion leave this projection. Never include ratings or notes.
function flightProgress(source,eventId,viewer){
  const event=source.events.find(e=>String(e.id)===String(eventId));
  if(!event)return null;
  const pours=source.pours.filter(p=>p.event_id===event.id).map((p,i)=>({
    id:p.id,hidden:p.revealed===0,name:p.revealed===0?p.blind_label||'Sample '+(i+1):resultName(p),done:new Set(),skipped:new Set()
  }));
  const index=new Map(pours.map(p=>[p.id,p]));
  const joined=new Set((source.attendance||[]).filter(row=>row.event_id===event.id).map(row=>row.member_id));
  for(const t of source.tastings){
    const pour=index.get(t.event_pour_id);
    if(!pour)continue;
    joined.add(t.member_id);
    pour.done.add(t.member_id);
  }
  for(const s of source.skips||[]){
    const pour=index.get(s.event_pour_id);
    if(!pour||pour.done.has(s.member_id))continue;
    joined.add(s.member_id);
    pour.skipped.add(s.member_id);
    pour.done.add(s.member_id);
  }
  const skipped=pours.reduce((sum,p)=>sum+p.skipped.size,0);
  const people=source.members.concat(source.guests||[]).filter(m=>joined.has(m.id)).map(m=>({
    id:m.id,name:m.name,done:pours.filter(p=>p.done.has(m.id)).length
  })).sort((a,b)=>Number(b.id===viewer)-Number(a.id===viewer)||a.name.localeCompare(b.name));
  const total=people.length*pours.length,done=people.reduce((sum,m)=>sum+m.done,0);
  return {event,people,pours,done,total,skipped,complete:!!event.ended||(total>0&&done===total),
    finished:people.filter(m=>pours.length&&m.done===pours.length).length,
    me:people.find(m=>m.id===viewer),next:event.ended?null:pours.find(p=>!p.done.has(viewer))};
}

function liveCard(progress,example){
  if(!progress)return '<div class="empty"><h2>No flights yet</h2><p>Choose Flight to create your first tasting.</p></div>';
  const {event,people,pours,done,total,skipped,finished,complete,me,next}=progress;
  const percent=total?Math.floor(done*100/total):0;
  const host=!example&&currentUser&&(currentUser.role==='admin'||event.host_member_id===currentUser.member_id);
  const title=event.ended?'Flight ended':complete?'Everyone finished':!pours.length?'Waiting for pours':!people.length?'Ready to begin':'Flight in progress';
  const hero=`<div class="recap live-recap"><div class="recap-top"><div>
    <span class="eyebrow">${example?'Sample flight'+(event.ended?' · Ended':''):title}</span><h3>${escape(event.name)}</h3>
    <p role="status">${skipped||event.ended?(done-skipped)+' scores saved · '+skipped+' skipped · '+(total-done)+' missing':done+' of '+total+' scores saved'} · ${finished} of ${people.length} finished</p></div>
    <div class="recap-dial"><svg viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="46" pathLength="100" stroke-dasharray=".55 1.45"/>
    <circle cx="50" cy="50" r="39" pathLength="10" stroke-dasharray="${percent/10} 10"/></svg>
    <strong>${percent}%</strong><small>done</small></div></div></div>`;
  let actions='';
  if(example)actions='<button type="button" class="primary" data-live-action="simulate">'+(complete?'Restart sample':'Simulate next score')+'</button>';
  else if(event.ended)actions='<button type="button" class="primary" data-live-action="results">View results →</button>';
  else if(!me)actions='<button type="button" class="primary" data-live-action="join">Join flight</button>';
  else if(next)actions='<button type="button" class="primary" data-live-action="taste">Taste pour '+(pours.indexOf(next)+1)+' →</button>';
  else if(pours.length)actions='<button type="button" class="primary" data-live-action="results">View results →</button>';
  if(!example&&me&&next)actions+='<button type="button" class="secondary" data-live-action="skip" data-pour="'+next.id+'">Skip this pour</button>';
  if(!event.ended&&!example&&me&&!me.done)actions+='<button type="button" class="secondary" data-live-action="leave">Leave</button>';
  const pending=progress.event.blind_mode&&pours.find(p=>p.hidden);
  if(example&&complete)actions='<button type="button" class="primary" data-live-action="preview">Preview reveal</button>'+actions.replace('primary','secondary');
  if(host&&complete&&pending){
    actions='<button type="button" class="primary" data-live-action="reveal">Reveal '+escape(pending.name)+'</button>'+actions.replace('primary','secondary');
  }
  if(!event.archived&&(host||example)&&(event.ended||(pours.length&&!complete))){
    const label=event.ended?'Reopen scoring':pending?'End flight &amp; reveal':'End flight';
    actions+='<button type="button" class="secondary" data-live-action="end">'+label+'</button>';
  }
  const attendees=people.map(m=>`<div class="live-person"><span class="avatar" aria-hidden="true">${escape(initials(m.name))}</span>
    <span>${escape(m.name)}${m===me?' (you)':''}</span>
    <b>${pours.length&&m.done===pours.length?'✓ Done':m.done+' / '+pours.length}</b>
    ${pours.length?'<progress aria-label="'+escape(m.name)+' progress" value="'+m.done+'" max="'+pours.length+'"></progress>':''}</div>`).join('');
  const lineup=pours.map((p,i)=>{
    const skippedHere=people.filter(m=>p.skipped.has(m.id));
    const missing=people.filter(m=>!p.done.has(m.id));
    return `<details data-expand="live-pour-${p.id}"><summary><span>${i+1}. ${escape(p.name)}</span>
      <b>${people.length-missing.length}/${people.length}</b></summary>
      <p>${!people.length?'Waiting for the first taster.':missing.length?(event.ended?'No score · ':'Still tasting · ')+missing.map(m=>escape(m.name)).join(', '):skippedHere.length?'No scores outstanding.':'Everyone has scored this pour.'}</p>
      ${skippedHere.length?'<p>Skipped · '+skippedHere.map(m=>escape(m.name)).join(', ')+'</p>':''}
      ${!event.ended&&me&&p.skipped.has(me.id)?'<button type="button" class="secondary" data-live-action="undo" data-pour="'+p.id+'">Undo skip</button>':''}</details>`;
  }).join('');
  return hero+'<div class="live-actions">'+actions+'</div>'+
    '<p class="help">'+(example?'Sample only. Changes stay in this preview.':event.ended?'Final results use submitted scores only.':skipped?'Skipped pours count toward progress only. Tap a pour below to undo a skip.':'Join or save a score to appear here. Ratings and notes stay off this screen.')+'</p>'+
    (people.length?'<section><h3>At the table</h3>'+attendees+'</section>':'')+
    (lineup?'<section><h3>By pour</h3><p class="help">Tap a pour for details.</p>'+lineup+'</section>':'');
}

let liveExample=null,changingAttendance=false;
function makeLiveExample(){
  const members=['Alex','Morgan','Jamie','Sam'].map((name,i)=>({id:i+1,name}));
  const pours=['Glass A','Glass B','Glass C'].map((blind_label,i)=>({id:i+1,event_id:1,blind_label,revealed:0}));
  const tastings=members.flatMap(m=>pours.slice(0,Math.max(0,4-m.id)).map(p=>({member_id:m.id,event_pour_id:p.id})));
  return {members,pours,tastings,events:[{id:1,name:'Friday blind flight',blind_mode:1}],attendance:members.map(m=>({event_id:1,member_id:m.id}))};
}
function renderLive(){
  const panel=$('#live-board'),key=liveExample?'sample':selectedEventId;
  const open=panel.getAttribute('data-flight')===key?[...panel.querySelectorAll('details[open]')].map(d=>d.dataset.expand):[];
  const progress=liveExample?flightProgress(liveExample,1,null):flightProgress(state,selectedEventId,currentUser.member_id);
  const markup=liveCard(progress,!!liveExample);
  if(panel.getAttribute('data-flight')!==key||panel.lastMarkup!==markup){
    const action=document.activeElement?.dataset?.liveAction;
    const focused=document.activeElement?.closest?.('#live-board details')?.dataset.expand;
    panel.setAttribute('data-flight',key);panel.innerHTML=markup;panel.lastMarkup=markup;
    for(const el of panel.querySelectorAll('details'))el.open=open.includes(el.dataset.expand);
    if(action)panel.querySelector('[data-live-action="'+action+'"]')?.focus({preventScroll:true});
    if(focused)panel.querySelector('[data-expand="'+focused+'"] summary')?.focus({preventScroll:true});
  }
  $('#open-display').hidden=!progress;
  window.flightDisplay?.controls(progress,!!liveExample);
  $('#live-example').textContent=liveExample?'Exit sample':'Try a sample flight';
  $('#flight-tools').hidden=!!liveExample;
  $('#flight-sync').hidden=!!liveExample||!selectedEventId;
}

function previewFlightReveal(sample){
  const demo=makeLiveExample();
  demo.events[0].ended=sample.events[0].ended;
  demo.pours.forEach((p,i)=>Object.assign(p,{revealed:1,whiskey_name:['Copper Ridge','Ember Creek','Orchard Reserve'][i]}));
  demo.tastings=sample.tastings.map(t=>({...t,score:[7,9,8][t.event_pour_id-1]}));
  presentReveal(demo.pours,demo,1,true);
}

function setupLive(){
  const preview=$('#live-example');
  if(['localhost','127.0.0.1','[::1]','fifth-barrel-testing-o606.onrender.com'].includes(location.hostname)){
    preview.hidden=false;
    preview.onclick=()=>{liveExample=liveExample?null:makeLiveExample();renderLive();};
  }
  $('#live-board').onclick=async e=>{
    const button=e.target.closest('[data-live-action]');
    if(!button||changingAttendance)return;
    const action=button.dataset.liveAction;
    if(liveExample&&action!=='end'){
      if(action==='preview'){
        previewFlightReveal(liveExample);return;
      }
      if(action!=='simulate')return;
      const progress=flightProgress(liveExample,1,null);
      const pour=progress.pours.find(p=>p.done.size<progress.people.length);
      if(progress.complete||!pour)liveExample=makeLiveExample();
      else liveExample.tastings.push({event_pour_id:pour.id,member_id:progress.people.find(m=>!pour.done.has(m.id)).id});
      renderLive();return;
    }
    if(action==='skip'||action==='undo')return changeSkip(Number(button.dataset.pour),action==='undo',button);
    if(action==='end'){
      const sample=liveExample;
      const progress=sample?flightProgress(sample,1,null):flightProgress(state,selectedEventId,currentUser.member_id);
      const {event,pours,people,done,finished,total,skipped}=progress;
      const reveal=event.blind_mode&&pours.find(p=>p.hidden);
      const dialog=$('#end-flight');
      $('#end-title').textContent=event.ended?'Reopen scoring?':'Ready to end the flight?';
      $('#end-summary').textContent=event.ended?'Members can change their scores again. Revealed bottles stay visible.':
        finished+' of '+people.length+' finished · '+(total-done)+' outstanding · '+skipped+' skipped. Only submitted scores count. Scoring will close until you reopen it.'+(sample?' Sample only. No changes are saved.':reveal?' You’ll enter each bottle before revealing it.':'');
      $('#end-cancel').textContent=event.ended?'Keep closed':'Continue tasting';
      const confirm=$('#end-confirm');
      confirm.textContent=event.ended?'Reopen scoring':reveal?'End flight & reveal':'End flight';
      confirm.onclick=async()=>{
        if(changingAttendance)return;
        changingAttendance=true;confirm.disabled=true;
        try{
          if(sample){
            event.ended=!event.ended;
            dialog.close();renderLive();
            if(event.ended)previewFlightReveal(sample);
            return;
          }
          await api('events/'+event.id+'/end',event.ended?'DELETE':'PUT',{});
          dialog.close();
          await refresh();
          if(event.ended||String(event.id)!==selectedEventId)return;
          const first=state.pours.find(p=>p.event_id===event.id&&!p.revealed);
          if(first)showPourForm(event,first);else showPanel('results');
        }catch(error){dialog.close();toast(error.message);}
        finally{changingAttendance=false;confirm.disabled=false;}
      };
      dialog.showModal();return;
    }
    if(action==='reveal'){
      const event=state.events.find(e=>String(e.id)===selectedEventId);
      const pour=state.pours.find(p=>p.event_id===event?.id&&!p.revealed);
      if(event&&pour&&(currentUser.role==='admin'||event.host_member_id===currentUser.member_id))showPourForm(event,pour);
      return;
    }
    if(action==='results'){showPanel('results');return;}
    if(action==='taste'){
      const next=flightProgress(state,selectedEventId,currentUser.member_id)?.next;
      if(next)taste(state.pours.find(p=>p.id===next.id));
      return;
    }
    if(action!=='join'&&action!=='leave')return;
    changingAttendance=true;button.disabled=true;
    let saved=false;
    try{
      await api('attendance/'+selectedEventId,action==='join'?'PUT':'DELETE',{});
      saved=true;
      await refresh();
    }catch(error){toast(saved?'Check-in updated. Refresh the flight to see it.':error.message);}
    finally{button.disabled=false;changingAttendance=false;}
  };
}

function hasSkipped(pourId){
  return (state.skips||[]).some(s=>s.event_pour_id===pourId&&s.member_id===currentUser?.member_id);
}
async function changeSkip(id,undo,button){
  if(changingAttendance)return;
  changingAttendance=true;button.disabled=true;
  try{
    await api('skips/'+id,undo?'DELETE':'PUT',{});
    await refresh();
    toast(undo?'Pour restored.':'Pour skipped. You can undo this in Flight.');
  }catch(error){toast(error.message);}
  finally{changingAttendance=false;button.disabled=false;}
}
