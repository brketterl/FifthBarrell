// Only participation and completion leave this projection. Never include ratings or notes.
function flightProgress(source,eventId,viewer){
  const event=source.events.find(e=>String(e.id)===String(eventId));
  if(!event)return null;
  const pours=source.pours.filter(p=>p.event_id===event.id).map((p,i)=>({
    id:p.id,hidden:p.revealed===0,name:p.revealed===0?p.blind_label||'Sample '+(i+1):resultName(p),done:new Set()
  }));
  const index=new Map(pours.map(p=>[p.id,p]));
  const joined=new Set((source.attendance||[]).filter(row=>row.event_id===event.id).map(row=>row.member_id));
  for(const t of source.tastings){
    const pour=index.get(t.event_pour_id);
    if(!pour)continue;
    joined.add(t.member_id);
    pour.done.add(t.member_id);
  }
  const people=source.members.filter(m=>joined.has(m.id)).map(m=>({
    id:m.id,name:m.name,done:pours.filter(p=>p.done.has(m.id)).length
  })).sort((a,b)=>Number(b.id===viewer)-Number(a.id===viewer)||a.name.localeCompare(b.name));
  const total=people.length*pours.length,done=people.reduce((sum,m)=>sum+m.done,0);
  return {event,people,pours,done,total,complete:total>0&&done===total,
    finished:people.filter(m=>pours.length&&m.done===pours.length).length,
    me:people.find(m=>m.id===viewer),next:pours.find(p=>!p.done.has(viewer))};
}

function liveCard(progress,example){
  if(!progress)return '<div class="empty"><h2>No flights yet</h2><p>Choose Flight to create your first tasting.</p></div>';
  const {event,people,pours,done,total,finished,complete,me,next}=progress;
  const percent=total?Math.floor(done*100/total):0;
  const title=complete?'Everyone finished':!pours.length?'Waiting for pours':!people.length?'Ready to begin':'Flight in progress';
  const hero=`<div class="recap live-recap"><div class="recap-top"><div>
    <span class="eyebrow">${example?'Sample flight':title}</span><h3>${escape(event.name)}</h3>
    <p role="status">${done} of ${total} scores saved · ${finished} of ${people.length} finished</p></div>
    <div class="recap-dial"><svg viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="46" pathLength="100" stroke-dasharray=".55 1.45"/>
    <circle cx="50" cy="50" r="39" pathLength="10" stroke-dasharray="${percent/10} 10"/></svg>
    <strong>${percent}%</strong><small>done</small></div></div></div>`;
  let actions='';
  if(example)actions='<button type="button" class="primary" data-live-action="simulate">'+(complete?'Restart sample':'Simulate next score')+'</button>';
  else if(!me)actions='<button type="button" class="primary" data-live-action="join">Join flight</button>';
  else if(next)actions='<button type="button" class="primary" data-live-action="taste">Taste pour '+(pours.indexOf(next)+1)+' →</button>';
  else if(pours.length)actions='<button type="button" class="primary" data-live-action="results">View results →</button>';
  if(!example&&me&&!me.done)actions+='<button type="button" class="secondary" data-live-action="leave">Leave</button>';
  const pending=progress.event.blind_mode&&pours.find(p=>p.hidden);
  if(example&&complete)actions='<button type="button" class="primary" data-live-action="preview">Preview reveal</button>'+actions.replace('primary','secondary');
  if(!example&&complete&&pending&&(currentUser.role==='admin'||event.host_member_id===currentUser.member_id)){
    actions='<button type="button" class="primary" data-live-action="reveal">Reveal '+escape(pending.name)+'</button>'+actions.replace('primary','secondary');
  }
  const attendees=people.map(m=>`<div class="live-person"><span class="avatar" aria-hidden="true">${escape(initials(m.name))}</span>
    <span>${escape(m.name)}${m===me?' (you)':''}</span>
    <b>${pours.length&&m.done===pours.length?'✓ Done':m.done+' / '+pours.length}</b>
    ${pours.length?'<progress aria-label="'+escape(m.name)+' progress" value="'+m.done+'" max="'+pours.length+'"></progress>':''}</div>`).join('');
  const lineup=pours.map((p,i)=>{
    const missing=people.filter(m=>!p.done.has(m.id));
    return `<details data-expand="live-pour-${p.id}"><summary><span>${i+1}. ${escape(p.name)}</span>
      <b>${people.length-missing.length}/${people.length}</b></summary>
      <p>${!people.length?'Waiting for the first taster.':missing.length?'Still tasting · '+missing.map(m=>escape(m.name)).join(', '):'Everyone has scored this pour.'}</p></details>`;
  }).join('');
  return hero+'<div class="live-actions">'+actions+'</div>'+
    '<p class="help">'+(example?'Sample only. Changes stay in this preview.':'Join or save a score to appear here. Ratings and notes stay off this screen.')+'</p>'+
    (people.length?'<section><h3>At the table</h3>'+attendees+'</section>':'')+
    (lineup?'<section><h3>By pour</h3><p class="help">Tap a pour to see who’s still tasting.</p>'+lineup+'</section>':'');
}

let liveExample=null,changingAttendance=false;
function makeLiveExample(){
  const members=['Alex','Morgan','Jamie','Sam'].map((name,i)=>({id:i+1,name}));
  const pours=['Glass A','Glass B','Glass C'].map((blind_label,i)=>({id:i+1,event_id:1,blind_label,revealed:0}));
  const tastings=members.flatMap(m=>pours.slice(0,Math.max(0,4-m.id)).map(p=>({member_id:m.id,event_pour_id:p.id})));
  return {members,pours,tastings,events:[{id:1,name:'Friday blind flight'}],attendance:members.map(m=>({event_id:1,member_id:m.id}))};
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
  $('#live-example').textContent=liveExample?'Exit sample':'Try a sample flight';
  $('#flight-tools').hidden=!!liveExample;
  $('#flight-sync').hidden=!!liveExample||!selectedEventId;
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
    if(liveExample){
      if(action==='preview'){
        const demo=makeLiveExample();
        demo.events[0].blind_mode=1;
        demo.pours.forEach((p,i)=>Object.assign(p,{revealed:1,whiskey_name:['Copper Ridge','Ember Creek','Orchard Reserve'][i]}));
        demo.tastings=demo.members.flatMap(m=>demo.pours.map(p=>({member_id:m.id,event_pour_id:p.id,score:[7,9,8][p.id-1]})));
        presentReveal(demo.pours,demo,1,true);return;
      }
      if(action!=='simulate')return;
      const progress=flightProgress(liveExample,1,null);
      const pour=progress.pours.find(p=>p.done.size<progress.people.length);
      if(!pour)liveExample=makeLiveExample();
      else liveExample.tastings.push({event_pour_id:pour.id,member_id:progress.people.find(m=>!pour.done.has(m.id)).id});
      renderLive();return;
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
