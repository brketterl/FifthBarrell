import {label,available,candidates,lineup,order,version,explain} from './lineup.js';

const dialog=$('#builder'),theme=$('#builder-theme'),size=$('#builder-size'),scope=$('#builder-scope');
const list=$('#builder-list'),use=$('#builder-use'),ai=$('#builder-ai'),clear=$('#builder-clear');
const status=$('#builder-status'),controls=$('#builder-settings'),close=dialog.querySelector('.close');
let event,picks=[],pool=[],shortlist=[],ticket=0,saving=false;
const desc=b=>[label(b),b.proof?b.proof+' proof':'',owner(b.member_id)].filter(Boolean).join(' · ');
function eligible(){
  const attending=new Set([event.host_member_id,...(event.plan?.replies||[]).filter(r=>r.answer==='going').map(r=>r.member_id)]);
  const stock=state.bottles.filter(b=>scope.value==='all'||(scope.value==='mine'?b.member_id===currentUser.member_id:attending.has(b.member_id)));
  return candidates(available(stock,event.plan?.bottles||[]),theme.value);
}
function lock(busy){
  controls.inert=busy;list.inert=busy;ai.disabled=busy;clear.disabled=busy;use.disabled=busy||!picks.length;
  dialog.setAttribute('aria-busy',String(busy));
}
function draw(message=''){
  const count=Number(size.value),goal=event.plan?.target;
  const extra=event.plan?.count||0;
  const note=theme.value==='proof'?'Only bottles with recorded proof.':theme.value==='age'?'Only bottles with recorded age.':'Different producers first, then contrasting proofs.';
  $('#builder-hint').textContent=note+' '+(event.blind_mode?'Blind pours are shuffled at launch.':'');
  const chosen=new Set(picks.map(b=>b.id));
  const rest=pool.filter(b=>!chosen.has(b.id));
  shortlist=[...picks,...rest].slice(0,32);
  $('#builder-recommend').hidden=picks.length<2||!rest.length;
  $('#builder-disclosure').textContent='Sends theme, size and up to '+shortlist.length+' bottle profiles to OpenAI. No member names, prices, ratings or notes.';
  const shortage=picks.length<count?'Only '+picks.length+' of '+count+' match. Change the theme or cabinet to see more.':'';
  status.textContent=[message,!picks.length?'No matching bottles. Try all society cabinets or a different theme.':shortage].filter(Boolean).join(' ');
  list.innerHTML=picks.map((b,i)=>`<li>
    <div class="builder-number" aria-hidden="true">${i+1}</div>
    <div><h3>${escape(label(b))}</h3>
    <small>${escape([owner(b.member_id),b.proof?b.proof+' proof':'',b.age_years?b.age_years+' yr':''].filter(Boolean).join(' · '))}</small>
    <p>${escape(explain(picks,i,theme.value))}</p>
    ${rest.length?`<select data-swap="${i}" aria-label="Swap ${escape(label(b))}"><option value="">Swap bottle…</option>
    ${rest.map(item=>'<option value="'+item.id+'">'+escape(desc(item))+'</option>').join('')}</select>`:''}</div>
    </li>`).join('');
  const total=extra+picks.length;
  $('#builder-review').textContent=picks.length?[
    event.plan?extra+' member commitments + '+picks.length+' host picks'+(goal?' · Goal '+goal:'')+'. Only hosts and admins see these picks until launch.':'Publishing adds these pours to the flight.',
    goal&&total>goal?'This exceeds the goal by '+(total-goal)+'.':'',
    picks.some(b=>b.member_id!==currentUser.member_id)?'Confirm availability with owners. No one is signed up automatically.':''
  ].filter(Boolean).join(' '):'';
  clear.hidden=!event.plan?.lineup;
  use.textContent=(event.plan?'Save ':'Publish ')+picks.length+(picks.length===1?' pick':' picks');
  lock(false);
}
function reset(){
  pool=eligible();picks=lineup(pool,theme.value,Number(size.value));draw();
}
$('#event-content').addEventListener('click',e=>{
  const start=e.target.closest('[data-builder]');
  if(!start)return;
  event=state.events.find(item=>item.id===Number(start.dataset.builder));
  if(!event)return;
  const plan=event.plan,draft=plan?.lineup;
  theme.value=draft?.theme||'contrast';
  size.value=String(draft?.picks.length||(plan?.target?Math.max(1,Math.min(6,plan.target-plan.count)):3));
  scope.querySelector('[value=attending]').disabled=!plan;
  scope.value=draft?'all':plan?'attending':'mine';
  reset();
  if(!draft&&pool.length<Number(size.value)){scope.value='all';reset();}
  if(draft){
    const saved=draft.picks.map(p=>pool.find(b=>b.id===p.id&&version(b)===p.version));
    if(saved.every(Boolean)){picks=saved;draw('Saved lineup');}
    else draw('A saved pick changed or is unavailable. Review these replacements before saving.');
  }
  dialog.showModal();dialog.scrollTop=0;
});
controls.onchange=reset;
list.onchange=e=>{
  const select=e.target.closest('[data-swap]');
  if(!select||!select.value)return;
  const item=pool.find(b=>b.id===Number(select.value));
  if(!item||picks.includes(item))return;
  picks[Number(select.dataset.swap)]=item;
  order(picks,theme.value);draw('Swapped in '+label(item)+'.');
  list.querySelector('[data-swap="'+picks.indexOf(item)+'"]')?.focus({preventScroll:true});
};
ai.onclick=async()=>{
  const token=++ticket;
  status.textContent='Comparing bottles…';lock(true);
  try{
    const data=await api('plans/'+event.id+'/suggest','POST',{theme:theme.value,size:picks.length,ids:shortlist.map(b=>b.id)});
    if(token!==ticket)return;
    if(data.mode!=='ai'){draw('AI unavailable. Your current picks are unchanged.');return;}
    picks=order(data.ids.map(id=>shortlist.find(b=>b.id===id)),theme.value);
    draw('AI selection · Review each bottle before saving.');
  }catch(error){if(ticket===token)draw(error.message);}
};
dialog.addEventListener('cancel',e=>{if(saving)e.preventDefault();});
dialog.addEventListener('close',()=>{ticket++;list.replaceChildren();});
async function save(remove){
  if(saving)return;
  if(remove&&!confirm('Remove your saved lineup? Member commitments will stay.'))return;
  if(!event.plan&&!confirm('Publish these pours to the flight now?'))return;
  const savedEvent=event;
  saving=true;close.disabled=true;lock(true);
  try{
    await api('plans/'+event.id+'/lineup','PUT',{theme:theme.value,immediate:!event.plan,token:event.plan?.lineup?.token,
      picks:remove?[]:picks.map(b=>({id:b.id,version:version(b)}))});
    dialog.close();
    try{
      await refresh();
      toast(remove?'Lineup removed.':savedEvent.plan?'Host lineup saved.':savedEvent.blind_mode?'Published. Open your private sample key.':'Flight published.');
    }catch{toast('Saved. Refresh the flight to see the changes.');}
  }catch(error){status.textContent=error.message;status.scrollIntoView({block:'nearest'});}
  finally{saving=false;close.disabled=false;lock(false);}
}
use.onclick=()=>save(false);
clear.onclick=()=>save(true);
