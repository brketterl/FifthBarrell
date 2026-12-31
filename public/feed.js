import {activityRows} from './activity.js';

const panel=$('#activity-dialog'),list=$('#activity-list'),more=$('#activity-more');
const preview=$('#activity-preview'),info=$('#activity-info'),reload=$('#activity-refresh');
const verbs={found:'found a wishlist bottle',spotted:'spotted a bottle',cabinet:'added to their cabinet'};
const shapes={
  cabinet:'M10 3h4v8l3 4v6H7v-6l3-4z M10 6h4 M7 16h10',
  found:'M20 5C16 1 12 6 12 6S8 1 4 5C0 9 4 14 12 21C20 14 24 9 20 5Z M8 11l3 3 5-5',
  spotted:'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  flight:'M3 5h18l-3 15H6Z M5 12q3-2 7 0t7 0 M6 16h12'
};
const icon=kind=>`<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" fill="none"><path d="${shapes[kind]}"/></svg>`;
let rows=[],filter='all',limit=12,updating=false;
const context=r=>r.kind==='flight'?'Flight complete · '+r.count+(r.count===1?' pour':' pours'):r.actor+' '+verbs[r.kind];
function previewRows(){
  rows=activityRows(state,localDate());
  const first=rows[0];
  preview.textContent=first?context(first)+' · '+first.title:'Cabinet additions, finds and finished flights';
}
function day(date){
  const d=new Date(date+'T12:00:00');
  const yesterday=new Date();yesterday.setDate(yesterday.getDate()-1);
  if(date===localDate())return 'Today';
  if(d.toDateString()===yesterday.toDateString())return 'Yesterday';
  return d.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',year:'numeric'});
}
function draw(){
  const matches=rows.filter(r=>filter==='all'||filter===r.kind||(filter==='finds'&&['found','spotted'].includes(r.kind)));
  for(const b of panel.querySelectorAll('[data-activity-filter]'))b.setAttribute('aria-pressed',String(filter===b.dataset.activityFilter));
  let previous='';
  list.innerHTML=matches.slice(0,limit).map(r=>{
    const group=previous!==r.date?'<h3>'+day(r.date)+'</h3>':'';
    previous=r.date;
    const caption=escape(context(r)),title=escape(r.title);
    const heading=`<span class="activity-symbol">${icon(r.kind)}</span><span><small>${caption}</small><strong>${title}</strong></span>`;
    if(r.kind==='flight'||r.kind==='spotted'){
      const action=r.kind==='flight'?'View results':'View sighting';
      return group+`<button class="activity-row" data-activity="${r.kind}" data-id="${r.id}" aria-label="${action}: ${title}, ${caption}">${heading}<span aria-hidden="true">→</span></button>`;
    }
    const b=state.bottles.find(item=>item.id===r.id);
    const detail=[b.distillery,b.proof!=null?b.proof+' proof':'',b.year].filter(Boolean).join(' · ');
    const own=b.member_id===currentUser.member_id;
    const wanted=state.wishes.some(w=>w.member_id===currentUser.member_id&&wishKey(w)===wishKey(b));
    return group+`<details class="activity-bottle"><summary class="activity-row">${heading}<span aria-hidden="true">⌄</span></summary>
      <div>${detail?'<p>'+escape(detail)+'</p>':''}
      ${!own&&wanted?'<p>Already on your wishlist</p>':'<button class="secondary" data-activity="'+(own?'bottle':'wish')+'" data-id="'+r.id+'">'+(own?'View my bottle':'Add to my wishlist')+'</button>'}</div></details>`;
  }).join('')||'<p class="activity-empty">'+({all:'New bottles, sightings and completed tastings will appear here.',cabinet:'No cabinet additions yet.',finds:'Use Spotted it or Found it on the wishlist to share a find.',flight:'Completed tastings appear after all bottles are revealed.'})[filter]+'</p>';
  more.hidden=matches.length<=limit;
  more.textContent='Show '+Math.min(12,matches.length-limit)+' more';
}
window.activityFeed={preview:previewRows};
if(currentUser&&state.revision)previewRows();
$('#home-activity').onclick=()=>{
  filter='all';limit=12;info.textContent='';previewRows();draw();panel.showModal();panel.scrollTop=0;
};
panel.querySelector('.activity-filters').onclick=e=>{
  const b=e.target.closest('[data-activity-filter]');
  if(!b)return;
  filter=b.dataset.activityFilter;limit=12;draw();panel.scrollTop=0;
};
more.onclick=()=>{
  const index=limit;
  limit+=12;draw();
  list.querySelectorAll('.activity-row')[index]?.focus({preventScroll:true});
};
reload.onclick=async()=>{
  if(updating)return;
  updating=true;reload.disabled=true;info.textContent='Checking for updates…';
  try{
    await refresh();
    if(panel.open){draw();info.textContent='Activity updated.';panel.scrollTop=0;}
  }catch{info.textContent='Couldn’t update. Check your connection and try again.';}
  finally{updating=false;reload.disabled=false;}
};
list.onclick=e=>{
  const button=e.target.closest('[data-activity]');
  if(!button||updating)return;
  const id=Number(button.dataset.id),kind=button.dataset.activity;
  panel.close();
  if(kind==='flight'){openFlight(id);showPanel('results');return;}
  if(kind==='spotted'){window.hunting.openSighting(id);return;}
  const bottle=state.bottles.find(b=>b.id===id);
  if(!bottle)return;
  if(kind==='bottle')detail(id);else openWish(bottle);
};
panel.addEventListener('close',()=>{if(!panel.open)list.replaceChildren();});
