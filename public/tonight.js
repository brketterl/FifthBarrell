import {tonightChoices} from './pour-picker.js';

const dialog=$('#tonight'),card=$('#night-card'),view=$('#night-view'),next=$('#night-next');
const ai=$('#night-ai'),info=$('#night-info'),demo=$('#night-demo'),flavor=$('#night-flavor');
let mode='familiar',sample=null,choices=[],index=0,version=0;
const canPreview=['localhost','127.0.0.1','[::1]','fifth-barrel-testing-o606.onrender.com'].includes(location.hostname);
const messages={familiar:'From your cabinet',explore:'Off the usual path',revisit:'Back in the rotation'};

function draw(aiReason=''){
  const pick=choices[index],b=pick?.b;
  const source=sample||state,member=sample?1:currentUser.member_id;
  const owned=source.bottles.filter(item=>item.member_id===member);
  const eligible=owned.some(item=>item.remaining>0&&item.rating!=='Do not Buy Again');
  $('#night-options').hidden=!eligible;
  $('#night-actions').hidden=!!sample&&choices.length<=1;
  view.hidden=!!sample;
  next.hidden=choices.length<=1;
  ai.hidden=!!sample||choices.length<2;
  ai.disabled=false;
  ai.textContent='✧ Ask AI to choose';
  info.textContent=sample?'Sample cabinet only. No changes are saved.':ai.hidden?'':aiReason?'AI pick from your cabinet.':'Optional AI uses ratings, proof, styles and flavor tags. Your written notes stay private.';
  demo.hidden=!canPreview;
  demo.textContent=sample?'Back to my cabinet':'Try a sample cabinet';
  if(!b){
    card.innerHTML='<div class="night-empty"><h3>'+(eligible?'No recorded match':owned.length?'No eligible bottles':'Start with your cabinet')+'</h3><p>'+
      (eligible?'Try a different flavor or clear the filter.':owned.length?'Empty bottles and bottles marked “Do not Buy Again” stay off the list.':'Add a bottle to get your first pick. No tasting history needed.')+'</p></div>';
    view.textContent=eligible?'Clear flavor':'Add a bottle';
    if(eligible)view.hidden=false;
    $('#night-actions').hidden=false;
    return;
  }
  view.textContent='View bottle';
  const facts=[b.release,b.proof!=null?b.proof+' proof':'',b.remaining+'% left'].filter(Boolean);
  card.innerHTML=`<article class="night-pick">
    <div class="night-art">${art(b)}</div>
    <div class="night-copy"><small>${sample?'Sample cabinet':aiReason?'AI selection':messages[mode]}</small>
    <h3>${escape(b.name)}</h3><p>${escape(facts.join(' · '))}</p></div>
    <p class="night-why">${escape(aiReason||pick.reason)}</p>
  </article>${b.photo?'<p class="cabinet-photo-credit">'+photoCredit(b.photo)+'</p>':''}`;
}
function choose(){
  version++;index=0;
  document.querySelectorAll('#night-modes button').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.mode===mode)));
  choices=tonightChoices(sample||state,sample?1:currentUser.member_id,flavor.value||mode,mode);
  draw();
}
$('#home-pour').onclick=()=>{
  sample=null;mode='familiar';flavor.value='';choose();dialog.showModal();dialog.scrollTop=0;
};
$('#night-modes').onclick=e=>{if(e.target.dataset.mode){mode=e.target.dataset.mode;choose();}};
flavor.onchange=choose;
next.onclick=()=>{version++;index=(index+1)%choices.length;draw();};
view.onclick=()=>{
  if(!choices.length&&flavor.value){flavor.value='';choose();return;}
  if(sample)return;
  dialog.close();
  if(!choices.length){bottleDialog();return;}
  const b=choices[index].b;
  if(state.bottles.some(item=>item.id===b.id&&item.member_id===currentUser.member_id&&item.remaining>0))detail(b.id);
  else toast('Your cabinet changed. Pick again.');
};
dialog.addEventListener('close',()=>{version++;});
ai.onclick=async()=>{
  if(sample||choices.length<2||ai.disabled)return;
  const token=++version;
  ai.disabled=true;ai.textContent='Choosing from your cabinet…';
  let result;
  try{result=await api('tonight','POST',{mood:flavor.value||mode,mode});}catch{}
  if(token!==version||!dialog.open)return;
  const position=choices.findIndex(p=>p.b.id===result?.id);
  if(result?.mode==='ai'&&position>=0){index=position;draw(result.reason);}
  else{draw();info.textContent='AI is unavailable. Your cabinet pick is still here.';}
};
if(canPreview)demo.onclick=()=>{
  sample=sample?null:{
    bottles:['Orchard Reserve','Copper Ridge Rye','Ember Creek'].map((name,i)=>({
      id:i+1,name,member_id:1,remaining:[55,80,35][i],proof:[90,104,96][i],rating:i===0?'Favorite':'',
      bourbon_notes:['Vanilla, peach','Pepper, cinnamon','Oak, chocolate'][i]
    })),
    pours:[],tastings:[{member_id:1,bottle_id:1,score:9,tasted_on:'2026-09-14'},{member_id:1,bottle_id:3,score:8,tasted_on:'2026-01-18'}]
  };
  mode='familiar';flavor.value='';choose();
};
