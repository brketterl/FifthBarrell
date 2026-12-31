const $ = s => document.querySelector(s);
const escape = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = n => new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2}).format(n);
let currentUser=null;
let state={members:[],bottles:[],events:[],pours:[],tastings:[],tastingStages:{}}, editing=null, lookupVersion=0, toastTimer;
async function api(path, method='GET', data) {
  const response=await fetch('/api/'+path,{method,headers:data?{'Content-Type':'application/json'}:{},body:data?JSON.stringify(data):undefined});
  const result=await response.json(); if (!response.ok) throw Object.assign(new Error(result.error||'Something went wrong.'),{code:result.code}); return result;
}
function toast(message) { $('#toast').textContent=message; $('#toast').hidden=false; clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('#toast').hidden=true,5000); }
const initials = name => name.split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase();
const owner = id => (id<0?state.guests||[]:state.members).find(m=>m.id===id)?.name || 'Unknown member';
function photoCredit(photo){
  if(!photo)return '';
  if(photo.kind==='upload')return '<span>Member-provided photo</span>';
  return `${escape(photo.artist)} · <a href="${escape(photo.source_url)}" target="_blank" rel="noopener noreferrer">Source</a>${photo.license_url?' · <a href="'+escape(photo.license_url)+'" target="_blank" rel="noopener noreferrer">'+escape(photo.license)+'</a>':' · '+escape(photo.license)} · ${escape(photo.changes)}`;
}
function art(b) {
  if(b.photo)return `<img class="cabinet-photo" data-bottle-photo="${b.id}" src="${escape(b.photo.url)}" alt="${escape(b.name)} bottle" loading="lazy">`;
  const colors=['#9e6128','#79512d','#a46b25','#86603b']; const color=colors[b.id%colors.length];
  return `<svg viewBox="0 0 110 170" aria-hidden="true"><ellipse cx="55" cy="161" rx="33" ry="5" fill="#55442c" opacity=".12"/><rect x="43" y="8" width="24" height="17" rx="3" fill="#28382e"/><path d="M44 25h22v32c0 9 19 11 19 25v68c0 7-5 10-12 10H37c-7 0-12-3-12-10V82c0-14 19-16 19-25Z" fill="${color}" stroke="#6c4c2b" stroke-width="1.5"/><path d="M32 87v60c0 4 2 6 6 6" fill="none" stroke="#fff" opacity=".21" stroke-width="4"/><rect x="31" y="84" width="48" height="51" rx="2" fill="#ede6ce"/><path d="M36 90h38v39H36z" fill="none" stroke="#b59862"/><text x="55" y="109" font-family="Georgia" font-size="16" text-anchor="middle" fill="#344233">V</text><text x="55" y="120" font-family="Arial" font-size="4.5" letter-spacing=".6" text-anchor="middle" fill="#736443">FIFTH BARREL</text><rect x="44" y="30" width="21" height="5" fill="#c4a769"/></svg>`;
}
function meter(n) { return `<svg width="100%" height="4" role="img" aria-label="${n}% remaining" preserveAspectRatio="none" viewBox="0 0 100 4"><rect width="100" height="4" rx="2" fill="#edeee6"/><rect width="${n}" height="4" rx="2" fill="#9baf8f"/></svg>`; }
function starsVisual(value=0) { return Array.from({length:5},(_,i)=>`<span class="rating-star ${value>=i+1?'full':value>=i+0.5?'half':'unfilled'}">★<span>★</span></span>`).join(''); }
function starRating(b) { return b.stars==null?'<p class="bottle-rating">Unrated</p>':`<p class="bottle-rating"><span class="star-display" aria-hidden="true">${starsVisual(b.stars)}</span> ${b.stars}/5</p>`; }
function updateStarPicker(value=$('#bottle-form').elements.stars.value) {
  $('.star-visual').innerHTML=starsVisual(Number(value));
  $('#star-value').textContent=value===''?'Unrated':`${value}/5`;
}
$('.star-options').addEventListener('change',()=>updateStarPicker());
$('.star-picker').addEventListener('pointerover',e=>{const input=e.target.closest('label')?.querySelector('input');if(input)updateStarPicker(input.value);});
$('.star-picker').addEventListener('pointerleave',()=>updateStarPicker());
function render() {
  const memberValue=$('#member-filter').value;
  $('#member-filter').innerHTML='<option value="">All members</option>'+state.members.map(m=>`<option value="${m.id}">${escape(m.name)}’s cabinet</option>`).join('');
  $('#member-filter').value=state.members.some(m=>String(m.id)===memberValue)?memberValue:'';
  const member=$('#member-filter').value, rating=$('#rating-filter').value,q=$('#search').value.toLowerCase();
  const collection=state.bottles.filter(b=>!member||String(b.member_id)===member);
  const stars=$('#stars-filter').value;
  const bottles=collection.filter(b=>(!stars||(stars==='unrated'?b.stars==null:stars==='4+'?b.stars>=4:b.stars===Number(stars)))&&(!rating||b.rating===rating)&&(`${b.name} ${b.distillery}`.toLowerCase().includes(q)));
  const sort=$('#sort').value;
  bottles.sort((a,b)=>sort==='stars'?(b.stars??0)-(a.stars??0)||b.id-a.id:sort==='name'?a.name.localeCompare(b.name):sort==='price'?(b.price??-1)-(a.price??-1):sort==='remaining'?a.remaining-b.remaining:b.id-a.id);
  const paid=paidSummary(collection);
  $('#stat-bottles').textContent=collection.length;
  $('#stat-value').textContent=paid.count?money(paid.total):'—';
  $('#stat-favorites').textContent=collection.filter(b=>b.rating==='Favorite').length;
  const scope=member?owner(Number(member))+'’s cabinet':'Society · '+state.members.length+(state.members.length===1?' member':' members');
  $('#insight-scope').textContent=scope+(collection.length&&paid.count<collection.length?' · '+paid.count+' of '+collection.length+' priced':'');
  $('#collection-heading').textContent=member?`${owner(Number(member))}’s cabinet`:'The society’s collection';
  $('#collection-count').textContent=`${bottles.length} bottle${bottles.length===1?'':'s'}`;
  $('#bottles').innerHTML=bottles.map(b=>`<article class="bottle-card" tabindex="0" role="button" aria-label="View ${escape([b.name,b.release,owner(b.member_id),b.remaining+'% left'].filter(Boolean).join(', '))}" data-bottle="${b.id}"><div class="bottle-art"><span class="badge">${b.rating==='Favorite'?'☆ ':''}${escape(b.rating||'')}</span>${art(b)}</div>${b.photo?'<div class="cabinet-photo-credit">'+photoCredit(b.photo)+'</div>':''}<div class="card-body"><div class="distillery">${escape(b.distillery||'')}</div><h3>${escape(b.name)}</h3>${starRating(b)}${b.label?'<p class="bottle-meta edition">Label: '+escape(b.label)+(b.expression?' · '+escape(b.expression):'')+'</p>':''}<div class="bottle-meta">${escape([b.proof==null?'':b.proof+' proof',b.year,b.release].filter(Boolean).join(' · '))}</div><div class="card-rule"></div><div class="card-owner"><span><span class="avatar">${escape(initials(owner(b.member_id)))}</span>${escape(owner(b.member_id))}</span><span>${b.price==null?'—':money(b.price)}</span></div><div class="remaining-line"><span>Remaining</span><span>${b.remaining}%</span></div>${meter(b.remaining)}</div></article>`).join('');
  $('#favorites-only').setAttribute('aria-pressed',String(rating==='Favorite'));
  $('#reset-shelf').hidden=!(rating||stars||q);
  $('#empty').hidden=bottles.length>0;
  $('#empty h2').textContent=state.bottles.length?'No bottles on this shelf.':'A good collection starts with one bottle.';
  $('#empty p').textContent=state.bottles.length?'Try a different member, star rating, preference tag, or search.':'Add your members, then give your first bottle a place on the shelf.';
  $('#empty-add').hidden=state.bottles.length>0;
  $('#members').innerHTML=state.members.length?state.members.map(m=>{
    const bottles=state.bottles.filter(b=>b.member_id===m.id);
    return `<article class="member-card"><span class="avatar">${escape(initials(m.name))}</span><h3>${escape(m.name)}</h3><p class="member-role">${m.role==='admin'?'Administrator':m.role==='member'?'Member':'Account not yet created'}</p><p>${bottles.length} bottles · ${money(bottles.reduce((s,b)=>s+(b.price??0),0))}<br>${bottles.filter(b=>b.rating==='Favorite').length} favorites</p><div class="member-actions"><button class="secondary" data-cabinet="${m.id}">View cabinet</button><button class="danger" data-remove-member="${m.id}">Remove member</button></div></article>`;
  }).join(''):'<div class="empty"><h2>There’s a seat at the table.</h2><p>Add your first society member to start collecting.</p></div>';
}
async function refresh() { if(currentUser)currentUser=(await api('auth/session')).user;state=await api('state'); render(); renderEvents(); renderHome(); renderWishes(); applyPermissions(); }
function navigate(page){
  for(const id of ['home','cabinet','events','wishlist','members']){
    $('#'+id+'-view').hidden=id!==page;
    const button=$('#'+id+'-nav');
    button.classList.toggle('active',id===page);
    if(id===page)button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  }
  window.scrollTo(0,0);
}
function cabinetLayout(preference){
  const layout=preference==='list'?'list':'shelf';
  $('#bottles').setAttribute('data-layout',layout);
  for(const mode of ['shelf','list'])$('#layout-'+mode).setAttribute('aria-pressed',String(mode===layout));
}
for(const mode of ['shelf','list'])$('#layout-'+mode).onclick=()=>{
  cabinetLayout(mode);
  try{localStorage.setItem('fb:layout',mode);}catch{}
};
try{cabinetLayout(localStorage.getItem('fb:layout'));}catch{cabinetLayout('shelf');}
function showShelf(member){
  for(const key of ['search','rating-filter','stars-filter'])$('#'+key).value='';
  $('#member-filter').value=member;
  render();
}
$('#reset-shelf').onclick=()=>showShelf($('#member-filter').value);
$('#favorites-only').onclick=()=>{
  const rating=$('#rating-filter');
  rating.value=rating.value==='Favorite'?'':'Favorite';
  render();
};
function view(members){navigate(members?'members':'cabinet');}
$('#wishlist-nav').onclick=()=>navigate('wishlist');
$('#cabinet-nav').onclick=()=>view(false); $('#members-nav').onclick=()=>view(true);
for (const id of ['search','member-filter','rating-filter','stars-filter','sort']) $('#'+id).addEventListener(id==='search'?'input':'change',render);
document.querySelectorAll('.close').forEach(b=>b.onclick=()=>b.closest('dialog').close());
function memberDialog() { $('#member-form').reset(); $('#member-error').textContent=''; $('#member-dialog').showModal(); }
$('#add-member').onclick=memberDialog;
const identityKeys=['distillery','proof','label','expression','year','age_years','size_ml','catalog_id','research_id'];
let destination='cabinet',wishId=null,fromWish=null,savingBottle=false;
function matchContext(record){
  const same=b=>b.catalog_id?String(b.catalog_id)===String(record.id):
    normalized(b.name||b.whiskey_name)===normalized(record.name)&&normalized(b.release)===normalized(record.release)
    &&(!record.release_year||String(b.year)===String(record.release_year))
    &&(!record.proof||!b.proof||Number(record.proof)===Number(b.proof));
  const owners=new Set(state.bottles.filter(same).map(b=>b.member_id));
  const notes=state.tastings.filter(t=>!t.blind_label&&same(t));
  const mine=owners.delete(currentUser.member_id);
  return [mine?'In your cabinet':'',owners.size?owners.size+' other '+(owners.size===1?'owner':'owners'):'',
    notes.length?'Society '+meanScore(notes)+'/10 ('+notes.length+')':''].filter(Boolean).join(' · ');
}
function normalized(value){return String(value??'').trim().toLowerCase();}
// Proof remains the only strength sent to the server. Never infer a unit from the number.
function convertStrength(value,factor){
  if(value===''||!Number.isFinite(Number(value)))return '';
  return String(Number((Number(value)*factor).toFixed(8)));
}
function syncStrength(kind){
  $('#'+kind+'-abv').value=convertStrength($('#'+kind+'-form').elements.proof.value,0.5);
}
for(const kind of ['bottle','pour']){
  const form=$('#'+kind+'-form'),abv=$('#'+kind+'-abv');
  form.addEventListener('input',e=>{
    if(e.target===abv)form.elements.proof.value=convertStrength(abv.value,2);
    if(e.target===form.elements.proof)syncStrength(kind);
  });
}
function updateBottleInfo(){
  const f=$('#bottle-form').elements,wish=destination==='wishlist';
  const name=normalized(f.name.value),release=normalized(f.release.value);
  const matches=b=>normalized(b.name)===name&&normalized(b.release)===release;
  const mine=Number(f.member_id.value)===currentUser.member_id;
  const owned=state.bottles.filter(b=>b.member_id===Number(f.member_id.value)&&b.id!==editing&&matches(b));
  const existing=state.wishes.find(w=>w.member_id===currentUser.member_id&&w.id!==wishId&&matches(w));
  const info=$('#duplicate-info');
  const warnings=[];
  if(existing&&(wish||mine))warnings.push('Already on your wishlist.');
  if(owned.length&&(mine||!wish))warnings.push(mine?'Already in your cabinet.':'Already in this cabinet.');
  info.hidden=!name||!warnings.length;
  info.querySelector('span').textContent=warnings.join(' ');
  const preview=info.querySelector('details');
  preview.hidden=!owned.length||(!mine&&wish);
  const ids=owned.map(b=>b.id).join(',');
  if(preview.dataset.ids!==ids){
    preview.dataset.ids=ids;preview.open=false;
    preview.querySelector('div').innerHTML=owned.map(b=>'<p>'+escape([b.name,b.release,b.year,b.proof!=null?b.proof+' proof':'',b.remaining+'% left',b.stars?b.stars+' ★':''].filter(Boolean).join(' · '))+'</p>').join('');
  }
  if(!savingBottle&&!editing&&!wish)$('#save-bottle').textContent=owned.length?'Add another bottle':'Save bottle';
  $('#move-choice').hidden=wish||!fromWish||!matches(fromWish)||!mine;
  if($('#move-choice').hidden)$('#move-wish').checked=false;
}
function setDestination(mode){
  destination=mode;
  const wish=mode==='wishlist';
  $('#bottle-form').dataset.destination=mode;
  $('#dest-cabinet').setAttribute('aria-pressed',String(!wish));
  $('#dest-wishlist').setAttribute('aria-pressed',String(wish));
  $('#destination').hidden=!!editing||!!wishId||!!fromWish;
  $('#wish-fields').hidden=$('#wish-fields').disabled=!wish;
  for(const id of ['cabinet-basics','cabinet-extras']){
    const field=$('#'+id);
    field.hidden=field.disabled=wish;
  }
  $('#owner-field').hidden=currentUser.role!=='admin';
  $('#bottle-title').textContent=editing?'Edit bottle':wishId?'Edit wish':fromWish&&!wish?'Add to cabinet':'Add a bottle';
  $('#save-bottle').textContent=wish?'Save wish':'Save bottle';
  $('#bottle-error').textContent='';
  updateBottleInfo();
}
function startEntry(mode,item=null,edit=false,move=false){
  const f=$('#bottle-form'),dialog=$('#bottle-dialog');
  if(!state.members.length){toast('Add a member first.');return;}
  editing=edit&&mode==='cabinet'?item.id:null;
  wishId=edit&&mode==='wishlist'?item.id:null;
  fromWish=move?item:null;
  f.dispatchEvent(new Event('scanner-reset'));
  f.reset();
  f.dispatchEvent(new CustomEvent('photo-reset',{detail:editing?item.photo:null}));
  bottleLookup.reset();
  f.querySelectorAll('details').forEach(d=>d.open=false);
  f.elements.member_id.innerHTML=state.members.map(m=>'<option value="'+m.id+'">'+escape(m.name)+'</option>').join('');
  f.elements.member_id.value=editing?item.member_id:currentUser.member_id;
  if(item){
    const source=item.details||item;
    f.elements.name.value=item.whiskey_name||item.name||'';
    f.elements.release.value=item.release||'';
    for(const key of identityKeys)f.elements[key].value=source[key]??'';
    if(editing)for(const k of ['rating','stars','remaining','price','bourbon_notes','member_notes','photo_id'])f.elements[k].value=item[k]??'';
    if(wishId)for(const k of ['target','note'])f.elements[k].value=item[k]??'';
  }
  updateStarPicker();
  $('#remaining-output').value=f.elements.remaining.value+'%';
  $('#bottle-image summary').textContent=editing&&item.photo?'Cabinet photo · Added':'Cabinet photo';
  syncStrength('bottle');
  setDestination(mode);
  applyPermissions();
  dialog.showModal();
  fitBottleDialog();
  $('#bottle-form .bottle-scroll').scrollTop=0;
}
function bottleDialog(b=null){startEntry('cabinet',b,!!b);}
function openWish(item=null,edit=false){startEntry('wishlist',item,edit);}
$('#new-wish').onclick=()=>openWish();
$('#dest-cabinet').onclick=()=>setDestination('cabinet');
$('#dest-wishlist').onclick=()=>setDestination('wishlist');
$('#bottle-form').addEventListener('input',updateBottleInfo);
$('#bottle-form').addEventListener('invalid',e=>{
  const section=e.target.closest('details');
  if(section)section.open=true;
},true);
function fitBottleDialog(){
  const viewport=window.visualViewport,dialog=$('#bottle-dialog');
  if(!viewport||!dialog.open)return;
  const phone=window.matchMedia('(max-width:700px)').matches&&viewport.scale===1;
  dialog.style.height=phone?viewport.height+'px':'';
  dialog.style.top=phone?viewport.offsetTop+'px':'';
}
window.visualViewport?.addEventListener('resize',fitBottleDialog);
window.visualViewport?.addEventListener('scroll',fitBottleDialog);
$('#bottle-dialog').addEventListener('cancel',e=>{if(savingBottle)e.preventDefault();});
$('#add-bottle').onclick=()=>bottleDialog(); $('#empty-add').onclick=()=>bottleDialog();
$('#bottle-form').elements.remaining.oninput=e=>$('#remaining-output').value=e.target.value+'%';
async function submit(form,button,error,action) {
  button.disabled=true; error.textContent='';
  try { await action(); await refresh(); form.closest('dialog').close(); return true; } catch(e) { error.textContent=e.message; } finally { button.disabled=false; }
}
$('#member-form').onsubmit=async e=>{
  e.preventDefault(); const form=e.target;
  await submit(form,form.querySelector('[type=submit]'),$('#member-error'),async()=>{ await api('members','POST',{name:form.elements.name.value}); toast('Member added to the society.'); });
};
$('#bottle-form').onsubmit=async e=>{
  e.preventDefault();
  const form=e.target,dialog=$('#bottle-dialog'),button=$('#save-bottle');
  if(savingBottle||button.disabled||!$('#scan-panel').hidden)return;
  const data=Object.fromEntries(new FormData(form)),wish=destination==='wishlist';
  const payload=wish?{name:data.name,release:data.release,target:data.target,note:data.note,
    details:Object.fromEntries(identityKeys.map(k=>[k,data[k]]))}:data;
  if(!wish&&fromWish&&$('#move-wish').checked&&!$('#move-choice').hidden)payload.remove_wish_id=fromWish.id;
  const id=wish?wishId:editing;
  savingBottle=true;
  form.inert=true;
  $('#bottle-error').textContent='';
  button.textContent='Saving…';
  let saved=false;
  try{
    await api((wish?'wishes':'bottles')+(id?'/'+id:''),id?'PUT':'POST',payload);
    saved=true;
    if(wish)$('#wish-search').value='';
    await refresh();
    dialog.close();
    if($('#detail-dialog').open)$('#detail-dialog').close();
    if(!id){
      if(wish){navigate('wishlist');}
      else if($('#home-view').hidden){
        view(false);
        showShelf(data.member_id);
      }
    }
    toast(wish?(id?'Wish updated.':'Added to your wishlist.'):id?'Bottle updated.':'Added to the cabinet.');
  }catch(error){
    if(saved){dialog.close();toast('Saved. Refresh to see your changes.');}
    else $('#bottle-error').textContent=error.message;
  }finally{
    savingBottle=false;form.inert=false;
    button.textContent=wish?'Save wish':'Save bottle';
    updateBottleInfo();
  }
};
function detail(id) {
  const b=state.bottles.find(b=>b.id===id); if(!b)return;
  $('#detail').innerHTML=`<div class="dialog-header"><div><div class="eyebrow">${escape(b.distillery||'THE COLLECTION')}</div><h2>${escape(b.name)}</h2></div><button class="icon-button" id="close-detail" aria-label="Close">×</button></div><div class="bottle-art detail-art"><span class="badge">${escape(b.rating||'No preference tag')}</span>${art(b)}</div>${b.photo?'<p class="cabinet-photo-credit">'+photoCredit(b.photo)+'</p>':''}${starRating(b)}<section id="bottle-history" aria-label="Tasting timeline"></section><button class="secondary" id="wish-bottle">♡ Add to wishlist</button><div class="details-grid"><div><small>Member</small><strong>${escape(owner(b.member_id))}</strong></div><div><small>Label name</small><strong>${escape(b.label||'Not recorded')}</strong></div><div><small>Expression</small><strong>${escape(b.expression||'Not recorded')}</strong></div><div><small>Batch / release</small><strong>${escape(b.release||'—')}</strong></div><div><small>Proof</small><strong>${b.proof??'—'}</strong></div><div><small>Age statement</small><strong>${b.age_years==null?'—':b.age_years+' years'}</strong></div><div><small>Bottle size</small><strong>${b.size_ml==null?'—':b.size_ml+' mL'}</strong></div><div><small>Release year</small><strong>${b.year??'—'}</strong></div><div><small>Purchase price</small><strong>${b.price==null?'—':money(b.price)}</strong></div><div><small>Amount left</small><strong>${b.remaining}%</strong></div></div>${meter(b.remaining)}<div class="notes"><h3>Bottle notes</h3><p>${escape(b.bourbon_notes||'No bottle notes yet.')}</p></div><div class="notes"><h3>Member notes</h3><p>${escape(b.member_notes||'No member notes yet.')}</p></div><div class="detail-actions"><button class="danger" id="delete-bottle">Remove bottle</button><button class="primary" id="edit-bottle">Edit bottle</button></div>`;
  renderBottleHistory(b);
  $('#wish-bottle').onclick=()=>openWish(b);
  if(b.research_id)$('#detail .detail-actions').insertAdjacentHTML('beforebegin','<button type="button" class="secondary" data-profile="'+escape(b.research_id)+'">View bottle research</button>');
  $('#close-detail').onclick=()=>$('#detail-dialog').close();
  $('#edit-bottle').onclick=()=>{ $('#detail-dialog').close(); bottleDialog(b); };
  $('#delete-bottle').onclick=async()=>{
    if(!confirm(`Remove “${b.name}” from ${owner(b.member_id)}’s cabinet? This cannot be undone.`))return;
    try { await api('bottles/'+id,'DELETE'); await refresh(); $('#detail-dialog').close(); toast('Bottle removed.'); } catch(e){toast(e.message);}
  };
  $('#detail-dialog').showModal();
}
$('#bottles').onclick=e=>{ if(e.target.closest('a'))return;const card=e.target.closest('[data-bottle]'); if(card)detail(Number(card.dataset.bottle)); };
$('#bottles').onkeydown=e=>{ if(e.target.closest('a'))return;if(['Enter',' '].includes(e.key)){ const card=e.target.closest('[data-bottle]'); if(card){e.preventDefault();detail(Number(card.dataset.bottle));} } };
$('#members').onclick=async e=>{
  const cabinet=e.target.closest('[data-cabinet]'); if(cabinet){showShelf(cabinet.dataset.cabinet);view(false);return;}
  const remove=e.target.closest('[data-remove-member]'); if(!remove)return;
  const id=Number(remove.dataset.removeMember),count=state.bottles.filter(b=>b.member_id===id).length;
  const tastingCount=state.tastings.filter(t=>t.member_id===id).length;
  if(!confirm(`Remove ${owner(id)} and permanently delete their ${count} bottle${count===1?'':'s'} and ${tastingCount} tasting record${tastingCount===1?'':'s'}? This cannot be undone.`))return;
  try { await api('members/'+id,'DELETE'); await refresh(); toast('Member removed.'); } catch(e){toast(e.message);}
};
let selectedEventId='', tastingContext=null, pouringEventId=null, revealingPourId=null;
const stageHelp={nose:'Pause before sipping. What aromas do you notice?',palate:'Take a small sip. Explore sweetness, fruit, wood, and spice.',finish:'After the sip, notice what lingers and for how long.',mouthfeel:'Notice texture and weight. Body: 0 = thin, 5 = full. Other descriptors: 0 = absent, 5 = very strong.'};
const stageName=s=>s[0].toUpperCase()+s.slice(1);
const localDate=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
$('#events-nav').onclick=()=>{navigate('events');$('#journal-search').value='';$('#taster-filter').value='';showPanel('flight');};
function renderEvents() {
  const current=state.events.filter(e=>!e.archived),archive=state.events.filter(e=>e.archived);
  if(!state.events.some(e=>String(e.id)===selectedEventId))selectedEventId=String(current[0]?.id??archive[0]?.id??'');
  const options=events=>events.map(e=>`<option value="${e.id}">${e.archived?'Archived · ':''}${escape(e.name)} · ${escape(e.event_date)}</option>`).join('');
  $('#event-select').innerHTML=options(current)+(archive.length?`<optgroup label="Archived flights">${options(archive)}</optgroup>`:'')||'<option value="">No events yet</option>';
  $('#event-select').value=selectedEventId;
  const selected=state.events.find(e=>String(e.id)===selectedEventId);
  if(!selected) $('#event-content').innerHTML='<div class="empty"><div class="empty-icon">◇</div><h2>Set the table for your first flight.</h2><p>Create an event, add the pours, then invite members to record their impressions here.</p></div>';
  else if(selected.plan&&!selected.plan.launched){
    const wasOpen=$('#event-content [data-roster]')?.open;
    $('#event-content').innerHTML=planView(selected);
    if(wasOpen&&$('#event-content [data-roster]'))$('#event-content [data-roster]').open=true;
  }else {
    const pours=state.pours.filter(p=>p.event_id===selected.id), tastings=state.tastings.filter(t=>pours.some(p=>p.id===t.event_pour_id));
    const remaining=selected.ended?[]:pours.filter(p=>!hasSkipped(p.id)&&!tastings.some(t=>t.member_id===currentUser?.member_id&&t.event_pour_id===p.id));
    const resume=selected.archived?'<p class="help">Archived · Scores and notes are saved. Open Results to see the flight.</p>':selected.ended?'<p class="help">Flight ended · Scoring is closed.</p>':remaining.length?'<button class="primary" id="resume-flight" data-taste-pour="'+remaining[0].id+'">'+(remaining.length===pours.length?'Start tasting':'Continue tasting')+' →</button>':'';
    $('#event-content').innerHTML=`${resume}${selected.plan?sampleKey(selected):''}<div class="event-banner"><div><div class="eyebrow">${selected.blind_mode?'BLIND TASTING EVENT':'SOCIETY TASTING EVENT'} · ${escape(selected.event_date)}</div><h2>${escape(selected.name)}</h2><p>${escape(selected.location||'Location not specified')} · ${pours.length} pours · ${new Set(tastings.map(t=>t.member_id)).size} tasters</p></div><div class="member-actions"><button class="primary" id="add-pour">＋ Add a pour</button><button class="secondary" id="archive-event">${selected.archived?'Restore flight':'Archive flight'}</button></div></div><div class="flight-grid">${pours.map((p,i)=>{
      const notes=tastings.filter(t=>t.event_pour_id===p.id),mine=notes.find(t=>t.member_id===currentUser?.member_id);
      return `<article class="flight-card"><span class="eyebrow">POUR ${i+1}</span><h3>${escape(p.whiskey_name)}</h3>${p.blind_label?'<p class="help">'+escape(p.blind_label)+(p.revealed?' · Revealed':' · Identity not entered')+'</p>':''}${p.label?'<p class="help">Label: '+escape(p.label)+(p.expression?' · '+escape(p.expression):'')+'</p>':''}<p class="help">${escape([p.distillery,p.proof==null?'':p.proof+' proof',p.release].filter(Boolean).join(' · '))}</p><div class="flight-score">${mine?'<svg class="score-ring" viewBox="0 0 42 42" aria-hidden="true"><circle cx="21" cy="21" r="17"/><circle cx="21" cy="21" r="17" pathLength="10" stroke-dasharray="'+mine.score+' 10"/></svg>':''}<strong>${mine?mine.score+'/10':'—'}</strong><span>${mine?'Your score':hasSkipped(p.id)?'Skipped':selected.ended?'No score':'Ready to taste'}</span></div><div class="member-actions">${selected.ended?'':`<button class="primary" data-taste-pour="${p.id}">${mine?'Edit my tasting':'Taste this pour'}</button>${mine?'':'<button type="button" class="secondary" data-skip-pour="'+p.id+'">'+(hasSkipped(p.id)?'Undo skip':'Skip this pour')+'</button>'}`}${wishButton(p)}${selected.blind_mode&&!p.revealed?'<button class="secondary" data-reveal-pour="'+p.id+'">Enter bourbon & reveal</button>':''}<details class="manage-pour"><summary>Manage pour</summary><button class="danger" data-remove-pour="${p.id}">Remove pour</button></details></div></article>`;
    }).join('')||'<div class="empty"><h2>Choose your lineup.</h2><p>Add a pour from the cabinet or enter a whiskey manually.</p></div>'}</div>`;
    if(!pours.length&&!selected.plan&&!selected.ended&&currentUser&&(currentUser.role==='admin'||selected.host_member_id===currentUser.member_id)){
      $('#event-content .flight-grid').insertAdjacentHTML('beforebegin','<button class="builder-open" data-builder="'+selected.id+'"><span>Build a flight<small>Choose a theme · Optional AI picks</small></span><span aria-hidden="true">→</span></button>');
    }
    $('#add-pour').onclick=()=>showPourForm(selected);
    $('#archive-event').onclick=async()=>{
      const restore=!!selected.archived;
      if(!restore&&!confirm(`Archive “${selected.name}” for everyone? Scoring closes and guest links expire. All results and notes stay together under Archived flights. You can restore it later.`))return;
      try{
        await api('events/'+selected.id+'/archive',restore?'DELETE':'PUT');
        await refresh();
        toast(restore?'Flight restored. Reopen scoring under Live.':'Archived. Find it in the flight selector.');
      }catch(e){toast(e.message);}
    };
    if(selected.archived&&currentUser&&(currentUser.role==='admin'||currentUser.member_id===selected.host_member_id)){
      $('#event-content').insertAdjacentHTML('beforeend','<details class="flight-delete"><summary>Permanent deletion</summary><p>Deleting this flight erases guest notes, scores and the lineup. Member notes stay in the journal without their flight grouping.</p><button class="danger" id="remove-event">Delete permanently</button></details>');
      $('#remove-event').onclick=async()=>{
        if(!confirm(`Permanently delete “${selected.name}”? All guest notes and scores will be lost. Member notes lose their grouping. This cannot be undone.`))return;
        try{await api('events/'+selected.id,'DELETE');await refresh();toast('Flight deleted. Member notes kept.');}catch(e){toast(e.message);}
      };
    }
  }
  const filter=$('#taster-filter').value;
  $('#taster-filter').innerHTML='<option value="">All tastings</option>'+state.members.concat(state.guests||[]).map(m=>`<option value="${m.id}">${escape(m.name)}</option>`).join('');
  $('#taster-filter').value=state.members.concat(state.guests||[]).some(m=>String(m.id)===filter)?filter:'';
  showPanel(tastingPanel);
}
function comparison(pours,tastings) {
  return `<div class="collection-title"><h2>Compare the flight</h2></div><p class="help">Enjoyment is 1–10; descriptor intensity is 0–5. Averages use assessed values only; “—” means not assessed. These observations come from the people who tasted this flight.</p><div class="comparison-scroll"><table class="comparison"><thead><tr><th scope="col">Taster / descriptor</th>${pours.map(p=>`<th scope="col">${escape(p.whiskey_name)}</th>`).join('')}</tr></thead><tbody>${state.members.concat(state.guests||[]).map(m=>{
    if(!tastings.some(t=>t.member_id===m.id))return '';
    return `<tr><th scope="row">${escape(m.name)} · enjoyment</th>${pours.map(p=>{const t=tastings.find(t=>t.member_id===m.id&&t.event_pour_id===p.id);return `<td>${t?t.score+'/10':'—'}</td>`;}).join('')}</tr>`;
  }).join('')}${Object.entries(state.tastingStages).map(([stage,names])=>names.filter(name=>tastings.some(t=>typeof t.flavors[stage]?.[name]==='number')).map(name=>`<tr><th scope="row">${stageName(stage)} · ${escape(name)}</th>${pours.map(p=>{
    const values=tastings.filter(t=>t.event_pour_id===p.id&&typeof t.flavors[stage]?.[name]==='number').map(t=>t.flavors[stage][name]);
    return `<td>${values.length?(values.reduce((s,n)=>s+n,0)/values.length).toFixed(1)+'/5 <small>(n='+values.length+')</small>':'—'}</td>`;
  }).join('')}</tr>`).join('')).join('')}</tbody></table></div>`;
}
$('#tasting-form').addEventListener('invalid',e=>{
  const details=e.target.closest('details');
  if(details)details.open=true;
},true);
$('#event-select').onchange=e=>{selectedEventId=e.target.value;renderEvents();};
$('#taster-filter').onchange=renderJournal;
window.setupNightPlanner?.();
function showPourForm(event,reveal=null){
  pouringEventId=event.id;revealingPourId=reveal?.id??null;
  const f=$('#pour-form');f.reset();
  const blind=Boolean(event.blind_mode&&!reveal);
  f.elements.bottle_id.innerHTML='<option value="">Enter a whiskey manually</option>'+state.bottles.map(b=>`<option value="${b.id}">${escape(b.name)} · ${escape(owner(b.member_id))}</option>`).join('');
  pourLookup.reset();
  $('#pour-identity-lookup').hidden=blind;$('#pour-identity-fields').hidden=blind;
  f.querySelectorAll('#pour-identity-lookup input, #pour-identity-lookup select, #pour-identity-fields input').forEach(input=>{input.disabled=blind;});
  $('#pour-title').textContent=reveal?'Reveal '+reveal.blind_label:blind?'Add an anonymous sample':'Add a pour to the flight';
  $('#pour-name-label').textContent=blind?'Sample name *':'Whiskey name *';
  f.querySelector('[type=submit]').textContent=reveal?'Reveal bourbon':blind?'Add sample':'Add pour';
  if(reveal&&event.plan?.host){
    const pick=event.plan.bottles.find(b=>b.sample===reveal.blind_label&&(!b.pour_id||b.pour_id===reveal.id));
    if(pick)f.elements.whiskey_name.value=pick.bottle;
  }
  if(blind)f.elements.whiskey_name.value='Sample '+(state.pours.filter(p=>p.event_id===event.id).length+1);
  syncStrength('pour');
  $('#pour-error').textContent='';$('#pour-dialog').showModal();
}
$('#pour-form').elements.bottle_id.onchange=e=>{
  const b=state.bottles.find(b=>String(b.id)===e.target.value),f=$('#pour-form');pourLookup.reset();f.elements.catalog_id.value=b?.catalog_id??'';
  for(const [key,value] of Object.entries({label:b?.label??'',expression:b?.expression??'',whiskey_name:b?.name??'',distillery:b?.distillery??'',release:b?.year??'',proof:b?.proof??''}))f.elements[key].value=value;
  syncStrength('pour');
};
$('#pour-form').onsubmit=async e=>{
  e.preventDefault();const f=e.target;
  if(revealingPourId&&!confirm('Reveal this bourbon to everyone and attach its identity to the saved tasting records?'))return;
  const before=state,flight=pouringEventId,revealId=revealingPourId;
  const saved=await submit(f,f.querySelector('[type=submit]'),$('#pour-error'),async()=>{await api(revealingPourId?'pours/'+revealingPourId+'/reveal':'events/'+pouringEventId+'/pours',revealingPourId?'PUT':'POST',Object.fromEntries(new FormData(f)));if(!revealId)toast('Pour added to the flight.');});
  if(saved&&revealId)presentReveal(newlyRevealed(before,state,flight).filter(p=>p.id===revealId));
};
const tasteForm=$('#tasting-form'),tasteDialog=$('#tasting-dialog');
const scoreInput=$('#taste-score'),quickNote=$('#quick-note');
// On phones where the keyboard overlays the layout, fit the sheet to the visible area.
function sizeTastingSheet(){
  const viewport=window.visualViewport;
  if(!viewport||!tasteDialog.open)return;
  const compact=window.matchMedia('(max-width: 700px)').matches&&viewport.scale===1;
  tasteDialog.style.height=compact?viewport.height+'px':'';
  tasteDialog.style.top=compact?viewport.offsetTop+'px':'';
}
window.visualViewport?.addEventListener('resize',sizeTastingSheet);
window.visualViewport?.addEventListener('scroll',sizeTastingSheet);
const words=['Vanilla','Caramel','Oak','Spice','Fruit','Sweet','Smooth','Warm'];
$('#quick-words').innerHTML=words.map(word=>'<button type="button" aria-pressed="false">'+word+'</button>').join('');
$('#scores').innerHTML=Array.from({length:10},(_,i)=>'<button type="button" aria-pressed="false">'+(i+1)+'</button>').join('');

function markScore(){
  const score=Number(scoreInput.value);
  for(const b of $('#scores').children)b.setAttribute('aria-pressed',String(Math.floor(score)===Number(b.textContent)));
  const half=score%1===0.5;
  const button=$('#half-score');
  button.disabled=score<1||score>=10||score%0.5!==0;
  button.textContent=half?'−½':'+½';
  button.setAttribute('aria-label',half?'Remove half a point':'Add half a point');
  button.setAttribute('aria-pressed',String(half));
}
function wordIndex(note,word){
  return note.split(', ').findIndex(part=>part===word);
}
function toggleWord(note,word){
  const parts=note.split(', '),index=wordIndex(note,word);
  if(index<0)return note?note+', '+word:word;
  parts.splice(index,1);
  return parts.join(', ');
}
function markWords(){
  for(const b of $('#quick-words').children)b.setAttribute('aria-pressed',String(wordIndex(quickNote.value,b.textContent)>=0));
}
$('#quick-words').onclick=e=>{
  if(!e.target.matches('button'))return;
  const value=toggleWord(quickNote.value,e.target.textContent);
  if(value.length>quickNote.maxLength){$('#tasting-error').textContent='Shorten the note before adding a word.';return;}
  quickNote.value=value;
  quickNote.dispatchEvent(new Event('input',{bubbles:true}));
};
function chooseScore(value){
  scoreInput.value=value;
  scoreInput.dispatchEvent(new Event('input',{bubbles:true}));
}
$('#scores').onclick=e=>{if(e.target.matches('button'))chooseScore(e.target.textContent);};
$('#half-score').onclick=()=>{
  const value=Number(scoreInput.value);
  chooseScore(value%1?value-0.5:value+0.5);
};

function nextPour(pour,member){
  if(!pour||!['flight','live'].includes(tastingPanel)||Number(member)!==currentUser.member_id)return null;
  if(state.events?.some(e=>e.id===pour.event_id&&e.ended))return null;
  const flight=state.pours.filter(p=>p.event_id===pour.event_id);
  const index=flight.findIndex(p=>p.id===pour.id);
  if(index<0)return null;
  const tasted=new Set(state.tastings.filter(t=>t.member_id===currentUser.member_id).map(t=>t.event_pour_id));
  return [...flight.slice(index+1),...flight.slice(0,index)].find(p=>!tasted.has(p.id)&&!hasSkipped(p.id));
}
function updateContext(){
  const f=tasteForm.elements;
  $('#context summary').textContent=owner(Number(f.member_id.value))+' · '+f.tasted_on.value+' · Details';
  $('#next-taste').hidden=!nextPour(tastingContext.pour,f.member_id.value);
}
function readTaste(){
  const data={...Object.fromEntries(new FormData(tasteForm)),flavors:{}};
  tasteForm.querySelectorAll('[data-descriptor]').forEach(select=>{
    if(select.value!==''){
      data.flavors[select.dataset.stage]??={};
      data.flavors[select.dataset.stage][select.dataset.descriptor]=Number(select.value);
    }
  });
  return data;
}
const draftLifetime=12*60*60*1000;
function draftStores(){
  const stores=[];
  try{stores.push(localStorage);}catch{}
  try{stores.push(sessionStorage);}catch{}
  return stores;
}
function removeDraft(){
  for(const store of draftStores())try{store.removeItem(tastingContext.key);}catch{}
}
function storeDraft(key,record){
  const raw=JSON.stringify(record);
  for(const store of draftStores()){
    try{
      store.setItem(key,raw);
      try{if(store===sessionStorage)return 'tab';}catch{}
      return 'device';
    }catch{}
  }
  return null;
}
function restoreDraft(){
  const {key,base}=tastingContext;
  try{
    let draft;
    for(const store of draftStores())try{
      const candidate=JSON.parse(store.getItem(key));
      if(candidate&&(!draft||candidate.time>draft.time))draft=candidate;
    }catch{}
    if(!draft)return;
    if(draft.identity!==tastingContext.identity||draft.base!==base||Date.now()-draft.time>draftLifetime){removeDraft();return;}
    const data=draft.data;
    if(!state.members.some(m=>m.id===Number(data.member_id))||
      (currentUser.role!=='admin'&&Number(data.member_id)!==currentUser.member_id))return;
    for(const name of Object.keys(JSON.parse(base))){
      if(name!=='flavors')tasteForm.elements[name].value=data[name]??'';
    }
    tasteForm.querySelectorAll('[data-descriptor]').forEach(s=>{
      s.value=data.flavors[s.dataset.stage]?.[s.dataset.descriptor]??'';
    });
    $('#draft-info').hidden=false;
  }catch{}
}
tasteForm.addEventListener('input',()=>{
  markScore();markWords();updateContext();
  $('#tasting-error').textContent='';
  const {base,key}=tastingContext,data=readTaste();
  tastingContext.dirty=JSON.stringify(data)!==base;
  if(!tastingContext.dirty){
    removeDraft();$('#taste-status').textContent='';$('#draft-info').hidden=true;return;
  }
  const scope=storeDraft(key,{base,data,identity:tastingContext.identity,time:Date.now()});
  tastingContext.backedUp=!!scope;
  $('#taste-status').textContent=scope==='device'?'Draft on this device · 12 hours':
    scope==='tab'?'Draft kept in this tab':'Save before leaving this screen.';
});
function closeTaste(){
  if(tastingContext.saving)return;
  if(tastingContext.dirty&&!tastingContext.backedUp&&!confirm('Discard unsaved changes?'))return;
  tasteDialog.close();
  if(tastingContext.dirty&&tastingContext.backedUp)toast('Draft kept. Reopen this pour to continue.');
}
tasteDialog.addEventListener('cancel',e=>{e.preventDefault();closeTaste();});
$('#close-taste').onclick=closeTaste;
$('#discard-draft').onclick=()=>{
  if(!confirm('Discard this draft and return to the original tasting?'))return;
  removeDraft();
  const {pour,existing,cabinet}=tastingContext;
  tasteDialog.close();
  taste(pour,existing,cabinet);
};
function clearTasteDrafts(expiredOnly=false){
  for(const store of draftStores())try{
    for(const key of Object.keys(store)){
      if(!key.startsWith('fb:taste:'))continue;
      let time;
      try{time=JSON.parse(store.getItem(key))?.time;}catch{}
      if(!expiredOnly||!Number.isFinite(time)||Date.now()-time>draftLifetime)store.removeItem(key);
    }
  }catch{}
}

function taste(pour,existing=null,cabinet=null) {
  if(!state.members.length){toast('Add society members before recording their tastings.');view(true);memberDialog();return;}
  tastingContext={pour,existing,cabinet};const f=$('#tasting-form');f.reset();
  f.elements.member_id.innerHTML=state.members.map(m=>`<option value="${m.id}">${escape(m.name)}</option>`).join('');
  f.elements.tasted_on.value=existing?.tasted_on||state.events.find(e=>e.id===pour?.event_id)?.event_date||localDate();
  if(currentUser)f.elements.member_id.value=currentUser.member_id;
  if(existing)for(const key of ['member_id','score','setting','notes'])f.elements[key].value=existing[key]??'';
  const identity=pour||existing||cabinet;
  $('#tasting-whiskey').textContent=[identity.whiskey_name,identity.release].filter(Boolean).join(' · ');
  $('#guided-stages').innerHTML=Object.entries(state.tastingStages).map(([stage,names],i)=>`<fieldset class="tasting-stage"><legend>${i+1}. ${stageName(stage)}</legend><p class="help">${stageHelp[stage]}</p><details><summary>Explore flavor intensities (optional)</summary><div class="descriptor-grid">${names.map(name=>`<label>${escape(name)}<select data-stage="${stage}" data-descriptor="${escape(name)}"><option value="">Not assessed</option>${[0,1,2,3,4,5].map(n=>`<option value="${n}"${existing?.flavors[stage]?.[name]===n?' selected':''}>${n}${n===0?' · Absent':n===5?' · Very strong':''}</option>`).join('')}</select></label>`).join('')}</div></details><label>Your ${stage} notes<textarea name="${stage}_notes" rows="2" maxlength="10000">${escape(existing?.[stage+'_notes']??'')}</textarea></label></fieldset>`).join('');
  const flight=pour?state.pours.filter(p=>p.event_id===pour.event_id):[];
  const position=flight.findIndex(p=>p.id===pour?.id);
  $('#tasting-title').textContent=(existing?'Edit tasting':cabinet?'Cabinet tasting':'Taste this pour')+(position<0?'':' · '+(position+1)+' of '+flight.length);
  tastingContext.key=['fb:taste',currentUser.id,currentUser.member_id,pour?.event_id,pour?.id,cabinet?'bottle-'+cabinet.bottle_id:existing?.id].join(':');
  tastingContext.identity=JSON.stringify(identity.blind_label?['blind',identity.blind_label]:['open',identity.whiskey_name,identity.release]);
  tastingContext.base=JSON.stringify(readTaste());
  $('#draft-info').hidden=true;
  $('#taste-status').textContent='';
  restoreDraft();
  tastingContext.backedUp=tastingContext.dirty=!$('#draft-info').hidden;
  markScore();markWords();updateContext();
  const data=readTaste();
  const detailed=Object.keys(state.tastingStages).filter(k=>data[k+'_notes']||Object.keys(data.flavors[k]||{}).length);
  $('#guided').open=false;
  $('#guided summary').textContent='Flavor notes & intensities'+(detailed.length?' · '+detailed.length+' filled':'');
  $('#context').open=false;
  $('#tasting-error').textContent='';
  tasteDialog.showModal();
  sizeTastingSheet();
  $('#taste-scroll').scrollTop=0;
  const bar=$('#pour-progress');
  bar.hidden=position<0;
  bar.max=flight.length||1;
  bar.value=position+1;
}
tasteForm.onsubmit=async e=>{
  e.preventDefault();
  if(tastingContext.saving)return;
  const {pour,existing,cabinet}=tastingContext,identity=pour||existing||cabinet;
  const data=readTaste(),advance=e.submitter===$('#next-taste');
  const payload={...data,whiskey_name:identity.whiskey_name,distillery:identity.distillery,
    release:identity.release,proof:identity.proof,bottle_id:identity.bottle_id,event_pour_id:pour?.id??null};
  tastingContext.saving=true;
  $('#tasting-error').textContent='';
  $('#taste-status').textContent='Saving…';
  $('#taste-scroll').inert=true;
  for(const button of tasteForm.querySelectorAll('[type=submit]'))button.disabled=true;
  let saved=false;
  try{
    await api(existing?'tastings/'+existing.id:'tastings',existing?'PUT':'POST',payload);
    saved=true;
    removeDraft();
    await refresh();
  }catch(error){
    if(!saved){
      $('#tasting-error').textContent=error.message+' Your entries are still here.';
      $('#taste-status').textContent='';
      return;
    }
    tasteDialog.close();
    toast('Tasting saved. Refresh the flight to see it.');
    return;
  }finally{
    tastingContext.saving=false;
    $('#taste-scroll').inert=false;
    for(const button of tasteForm.querySelectorAll('[type=submit]'))button.disabled=false;
  }
  tasteDialog.close();
  if(cabinet){
    const bottle=state.bottles.find(b=>b.id===cabinet.bottle_id);
    if(bottle&&$('#detail-dialog').open){
      renderBottleHistory(bottle);
      $('#log-bottle').focus({preventScroll:true});
      $('#bottle-history').scrollIntoView({block:'nearest'});
    }
    toast('Tasting saved to your journal.');
    return;
  }
  const next=advance&&nextPour(pour,data.member_id);
  if(next){
    taste(next);
    $('#taste-status').textContent='Previous pour saved';
    return;
  }
  toast('Tasting saved.');
  if(existing&&['journal','results'].includes(tastingPanel))restoreNote(existing.id);
  if(pour&&tastingPanel==='flight')document.querySelector('.flight-card [data-taste-pour="'+pour.id+'"]')?.focus({preventScroll:true});
};
$('#event-content').onclick=async e=>{
  const skip=e.target.closest('[data-skip-pour]');
  if(skip){const id=Number(skip.dataset.skipPour);return changeSkip(id,hasSkipped(id),skip);}
  const button=e.target.closest('[data-taste-pour]');if(button){taste(state.pours.find(p=>p.id===Number(button.dataset.tastePour)));return;}
  const reveal=e.target.closest('[data-reveal-pour]');if(reveal){const pour=state.pours.find(p=>p.id===Number(reveal.dataset.revealPour));showPourForm(state.events.find(event=>event.id===pour.event_id),pour);return;}
  const remove=e.target.closest('[data-remove-pour]');if(!remove||!confirm('Remove this pour from the flight? Member notes stay in the journal. Guest scores and notes for this pour will be deleted.'))return;
  try{await api('pours/'+remove.dataset.removePour,'DELETE');await refresh();toast('Pour removed. Member notes kept.');}catch(e){toast(e.message);}
};
async function handleNote(e){
  const edit=e.target.closest('[data-edit-tasting]');if(edit){const t=state.tastings.find(t=>t.id===Number(edit.dataset.editTasting));taste(state.pours.find(p=>p.id===t.event_pour_id)??null,t);return;}
  const remove=e.target.closest('[data-remove-tasting]');if(!remove||!confirm('Permanently remove this tasting?'))return;
  try{await api('tastings/'+remove.dataset.removeTasting,'DELETE');await refresh();toast('Tasting removed.');}catch(e){toast(e.message);}
};
$('#tasting-history').onclick=handleNote;
$('#results-panel').onclick=handleNote;
$('#results-panel').addEventListener('click',async e=>{
  if(e.target.closest('#compare-flight')){
    const group=$('#results-panel [data-expand="compare"]');
    group.open=true;
    group.querySelector('summary').focus({preventScroll:true});
    group.scrollIntoView({block:'start'});
    return;
  }
  const button=e.target.closest('[data-share-flight]');
  if(!button)return;
  button.disabled=true;
  try{await shareFlight(podiumCard(blindStandings(state,selectedEventId,currentUser.member_id)));}
  catch{toast('Could not create the card. Please try again.');}
  finally{button.disabled=false;}
});
$('#export-data').onclick=async()=>{
  try{const current=await api('state'),url=URL.createObjectURL(new Blob([JSON.stringify({application:'Fifth Barrel Society',version:1,exported_at:new Date().toISOString(),...current},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='fifth-barrel-society-'+localDate()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){toast(e.message);}
};
function safeSourceLink(url,label) {
  try { const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password)throw new Error();return `<a href="${escape(u.href)}" target="_blank" rel="noopener noreferrer">${escape(label)}</a>`; } catch { return escape(label); }
}
function catalogLookup(inputSelector,resultsSelector,referenceSelector,fill) {
  const input=$(inputSelector),source=$(inputSelector+'-source'),results=$(resultsSelector),reference=$(referenceSelector);let version=0;
  function reset(){$('#saved-pour-research').hidden=true;version++;input.value='';source.value='';results.replaceChildren();reference.hidden=true;reference.replaceChildren();}
  async function search(offset=0){
    $('#saved-pour-research').hidden=true;const current=++version,q=input.value.trim();results.replaceChildren();if(q.length<2)return;
    try {
      const data=await api('catalog?q='+encodeURIComponent(q)+'&source='+encodeURIComponent(source.value)+'&offset='+offset);if(current!==version)return;
      if(!offset)showSavedResearch(data.savedResearch,true);
      results.innerHTML=`<p class="help">${safeSourceLink(data.url,data.source)} · ${data.matched} matches${data.matched>data.results.length?' · Results '+(data.offset+1)+'–'+(data.offset+data.results.length):''}</p>`+(data.results.length?data.results.map((b,i)=>`<button type="button" class="lookup-result" data-result="${i}">${escape(b.name)}<small>Label: ${escape(b.label||'Not recorded')}${b.expression?' · Expression: '+escape(b.expression):''}</small><small>${escape(b.source||data.source)}${b.release?' · '+escape(b.release):''}${b.release_year_text?' · '+escape(b.release_year_text):''}${b.selection?' · Pick: '+escape(b.selection):''}${b.barrel?' · Barrel '+escape(b.barrel):''}${b.warehouse?' · Warehouse '+escape(b.warehouse):''}${b.floor?' · Floor '+escape(b.floor):''}${b.rick?' · Rick '+escape(b.rick):''}</small><small>${escape(b.distillery||'Distillery not verified')}${b.supplier?' · Supplier: '+escape(b.supplier):''} · ${b.proof==null?'Proof unknown':escape(b.proof)+' proof'}</small></button>`).join(''):'<p class="help">No catalog match. Enter your bottle details manually.</p>');
      results.insertAdjacentHTML('beforeend',`<div class="member-actions">${data.offset>0?'<button type="button" class="secondary" data-page="'+Math.max(0,data.offset-25)+'">Previous results</button>':''}${data.next_offset!=null?'<button type="button" class="secondary" data-page="'+data.next_offset+'">Next results</button>':''}</div>`);
      results.querySelectorAll('[data-page]').forEach(button=>button.onclick=()=>search(Number(button.dataset.page)));
      results.querySelectorAll('[data-result]').forEach(button=>button.onclick=()=>{
        const b=data.results[Number(button.dataset.result)];fill(b);$('#saved-pour-research').hidden=true;input.value=b.name;results.replaceChildren();reference.hidden=false;
        reference.innerHTML=`<strong>${escape(b.name)}</strong><p class="help">Brand: ${escape(b.brand||'Not recorded')}<br>Label: ${escape(b.label||'Not recorded')}<br>Expression: ${escape(b.expression||'Not recorded')}</p><p class="help">${safeSourceLink(b.url,b.source)}${b.license?' · '+safeSourceLink(b.license,'CC BY 4.0'):''}${b.last_verified?' · Source verification date: '+escape(b.last_verified):''}${b.release?' · '+escape(b.release):''}${b.release_year_text?' · '+escape(b.release_year_text):''}${b.selection?' · Pick: '+escape(b.selection):''}${b.barrel?' · Barrel '+escape(b.barrel):''}${b.warehouse?' · Warehouse '+escape(b.warehouse):''}${b.floor?' · Floor '+escape(b.floor):''}${b.rick?' · Rick '+escape(b.rick):''}<br>${b.age_years==null?'Age not stated':escape(b.age_years)+' years old'}${b.size_ml==null?'':' · '+escape(b.size_ml)+' mL'}${b.supplier?' · Supplier: '+escape(b.supplier):''}</p>${b.prices.length?'<details><summary>Dated retail reference prices</summary>'+b.prices.map(p=>`<p class="help">${escape(p.state||'Retail')} · ${money(p.amount_usd)} · ${escape(p.retrieved||'Date unknown')}<br>${safeSourceLink(p.url,p.source||'Price source')}${p.note?'<br>'+escape(p.note):''}</p>`).join('')+'</details>':''}${b.flags.length?'<details><summary>Source caveats</summary><ul>'+b.flags.map(flag=>'<li>'+escape(flag)+'</li>').join('')+'</ul></details>':''}<p class="help">${escape(data.note)}</p>`;
      });
    }catch(e){if(current===version)results.textContent='Lookup is unavailable. Enter the whiskey details manually.';}
  };
  input.oninput=()=>search();source.onchange=()=>search();
  return {reset};
}
// The name doubles as a search box. A typed name is always a valid manual entry.
const bottleLookup=(()=>{
  let revision=0,timer,selected={};
  const input=$('#lookup'),results=$('#lookup-results'),source=$('#lookup-source'),ref=$('#catalog-reference');
  const fields=$('#bottle-form').elements;
  function dismiss(){
    revision++;clearTimeout(timer);results.replaceChildren();$('#saved-research').hidden=true;
  }
  function reset(){
    dismiss();selected={};source.value='';ref.hidden=true;ref.replaceChildren();
    $('#match-info').textContent='';
  }
  function pick(b){
    dismiss();
    input.value=b.name;
    fields.research_id.value='';
    const record={...b,catalog_id:b.id,year:b.release_year};
    if(editing||wishId||fromWish)for(const key of [...identityKeys,'release'])fields[key].value='';
    for(const key of [...identityKeys,'release']){
      const value=record[key];
      if(value==null||value==='')continue;
      fields[key].value=value;
      selected[key]=String(value);
    }
    ref.hidden=false;
    ref.innerHTML=`<strong>${safeSourceLink(b.url,b.source||'Catalog')}</strong>
      ${b.license?' · '+safeSourceLink(b.license,'CC BY 4.0'):''}
      ${b.label?'<p>Label: '+escape(b.label)+'</p>':''}
      <p>${escape([b.expression,b.selection,b.barrel,b.warehouse,b.floor,b.rick,b.last_verified].filter(Boolean).join(' · '))}</p>
      ${(b.prices||[]).map(p=>'<p>'+safeSourceLink(p.url,p.source||'Retail reference')+' · '+money(p.amount_usd)+' · '+escape([p.state,p.retrieved,p.note].filter(Boolean).join(' · '))+'</p>').join('')}
      ${(b.flags||[]).map(flag=>'<p>'+escape(flag)+'</p>').join('')}`;
    $('#match-info').textContent=[b.distillery,b.proof!=null?b.proof+' proof':'',b.release,'Check against the label'].filter(Boolean).join(' · ');
    syncStrength('bottle');input.blur();updateBottleInfo();
    $('#bottle-form .bottle-scroll').scrollTop=0;
  }
  async function search(token,offset=0){
    const q=input.value.trim();
    if(token!==revision||q.length<2)return;
    try{
      const data=await api('catalog?q='+encodeURIComponent(q)+'&source='+source.value+'&offset='+offset);
      if(token!==revision)return;
      if(!offset)showSavedResearch(data.savedResearch,false);
      let shown=0;
      function more(){
        const start=shown;
        shown=Math.min(shown+4,data.results.length);
        results.querySelector('.more-results')?.remove();
        for(const b of data.results.slice(start,shown)){
          const button=document.createElement('button');
          button.type='button';button.className='lookup-result';
          const facts=[b.release,b.proof!=null?b.proof+' proof':'',b.release_year_text,b.selection,b.barrel,b.distillery||b.supplier];
          button.innerHTML='<strong>'+escape(b.name)+'</strong><small>'+escape(facts.filter(Boolean).join(' · ')||b.source)+'</small>';
          const context=matchContext(b);
          if(context)button.innerHTML+='<small class="match-context">'+escape(context)+'</small>';
          button.onclick=()=>pick(b);results.append(button);
        }
        if(shown<data.results.length||data.next_offset!=null){
          const button=document.createElement('button');
          button.type='button';button.className='secondary more-results';button.textContent='More matches';
          button.onclick=()=>{if(shown<data.results.length)more();else{button.remove();search(token,data.next_offset);}};
          results.append(button);
        }
      }
      if(!offset){
        results.innerHTML=`<div class="match-head"><small>${data.matched?data.matched+(data.matched===1?' match':' matches'):'No match. Save as typed.'}</small><button type="button" class="secondary">Keep typed name</button></div>`;
        results.querySelector('button').onclick=()=>{dismiss();input.blur();};
      }
      more();
      if(!offset&&!data.results.length&&q.length>=3){
        const suggest=document.createElement('button');
        suggest.type='button';suggest.className='secondary ai-suggestion';
        suggest.textContent='✦ Find this bottle with AI';
        suggest.onclick=()=>$('#ask-bottle').click();
        results.append(suggest);
      }
    }catch{
      if(token===revision)results.textContent='Search unavailable. You can still save the name you typed.';
    }
  }
  function queue(){
    dismiss();
    if(input.value.trim().length<2)return;
    const token=revision;
    timer=setTimeout(()=>search(token),220);
  }
  input.oninput=()=>{
    for(const [key,value] of Object.entries(selected))if(fields[key].value===value)fields[key].value='';
    fields.research_id.value='';fields.catalog_id.value='';selected={};ref.hidden=true;
    $('#match-info').textContent='';
    syncStrength('bottle');queue();
  };
  input.onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing){e.preventDefault();dismiss();search(revision);input.blur();}
    if(e.key==='Escape'&&results.childElementCount){e.preventDefault();dismiss();}
  };
  source.onchange=()=>{queue();input.scrollIntoView({block:'center'});};
  $('#open-scan').addEventListener('click',dismiss);
  $('#bottle-dialog').addEventListener('close',dismiss);
  return {reset};
})();
const pourLookup=catalogLookup('#pour-lookup','#pour-lookup-results','#pour-catalog-reference',b=>{
  const f=$('#pour-form');f.elements.bottle_id.value='';for(const [key,value] of Object.entries({whiskey_name:b.name,distillery:b.distillery,proof:b.proof,catalog_id:b.id,label:b.label??'',expression:b.expression??''}))f.elements[key].value=value??'';
  syncStrength('pour');
  if(b.release)f.elements.release.value=b.release;
  toast('Catalog whiskey selected. Confirm the batch and proof for this pour.');
});
$('#retry-start').onclick=()=>location.reload();
$('#startup-error').addEventListener('cancel',e=>e.preventDefault());
initialize().catch(()=>$('#startup-error').showModal());

function home(){navigate('home');}
$('#home-nav').onclick=home;

$('#my-cabinet').onclick=()=>{showShelf(currentUser?.member_id??'');view(false);};
$('#home-bottle').onclick=()=>bottleDialog();
$('#home-host').onclick=()=>{$('#events-nav').click();$('#add-event').click();};
$('#home-journal').onclick=()=>{navigate('events');$('#journal-search').value='';$('#taster-filter').value=currentUser.member_id;showPanel('journal');};
function flightStatus(event){
  const pours=state.pours.filter(p=>p.event_id===event.id);
  const rated=new Set(state.tastings.filter(t=>t.member_id===currentUser?.member_id).map(t=>t.event_pour_id));
  const done=pours.filter(p=>rated.has(p.id)).length;
  return {event,pours,done,next:event.ended?null:pours.find(p=>!rated.has(p.id)&&!hasSkipped(p.id))};
}
function featuredFlight(today){
  const flights=state.events.filter(e=>!e.archived&&(!e.plan||e.plan.launched)).map(flightStatus);
  const active=flights.filter(f=>f.event.event_date===today&&f.next);
  return active.find(f=>f.done)||active[0]||flights.find(f=>f.event.event_date===today)||
    flights.filter(f=>f.event.event_date>today).sort((a,b)=>a.event.event_date.localeCompare(b.event.event_date))[0];
}
function openFlight(id,start=false){
  selectedEventId=String(id);
  $('#events-nav').click();
  renderEvents();
  if(state.events.some(e=>e.id===Number(id)&&e.ended))showPanel('results');
  else if(start)$('#resume-flight')?.click();
}
function renderHome(){
  const today=localDate(),upcoming=window.nextGathering?.(today);
  let featured=featuredFlight(today);
  const planned=upcoming&&(!featured||featured.event.ended||featured.event.event_date!==today||!featured.pours.length);
  if(planned)featured=flightStatus(upcoming);
  window.homePlan?.(planned?upcoming:null);
  const live=!planned&&featured?.event.event_date===today&&!featured.event.ended;
  const first=currentUser?.name.trim().split(/\s+/)[0]||'';
  $('#hero-kicker').textContent=live?'TODAY’S FLIGHT':featured?.event.ended?'FLIGHT ENDED':featured?'UPCOMING FLIGHT':'THE TASTING ROOM';
  $('#hero-title').textContent=featured?.event.name||('Welcome'+(first?', '+first:'')+'.');
  const date=e=>new Date(e.event_date+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
  $('#welcome-copy').textContent=planned?planWhen(upcoming):live?featured.done+' of '+featured.pours.length+' tasted':
    featured?.event.ended?'Flight ended · View results':featured?date(featured.event):'Your bottles, notes and flights.';
  const action=$('#home-tasting');
  action.textContent=(planned?'View plans':live&&featured.next?(featured.done?'Continue tasting':'Start tasting'):featured?'View flight':'Explore tastings')+' →';
  action.onclick=()=>featured?openFlight(featured.event.id,live&&!!featured.next):$('#events-nav').click();
  const personal=state.tastings.filter(t=>t.member_id===currentUser?.member_id);
  $('#palate-preview').textContent=personal.length?personal.length+(personal.length===1?' tasting':' tastings')+' · '+meanScore(personal)+'/10 average':'See what your scores and notes reveal';
  const cabinet=state.bottles.filter(b=>b.member_id===currentUser?.member_id);
  $('#my-shelf').innerHTML=cabinet.slice(0,3).map(b=>`<button data-shelf="${b.id}">
    <span class="miniature">${art(b)}</span><strong>${escape(b.name)}</strong>
    <small>${escape([b.proof!=null?b.proof+' proof':'',b.stars!=null?'★ '+b.stars:''].filter(Boolean).join(' · '))}</small>
    </button>`).join('')||'<button class="blank-shelf">＋ Add your first bottle</button>';
  const events=state.events.filter(e=>!e.archived).sort((a,b)=>{
    const future=a.event_date>=today;
    if(future!==(b.event_date>=today))return future?-1:1;
    return (future?1:-1)*a.event_date.localeCompare(b.event_date);
  }).slice(0,4);
  $('#home-events').innerHTML=events.map(e=>{
    const {done,pours}=flightStatus(e);
    return `<button class="flight-link" data-open-event="${e.id}">
      <span><small>${date(e)} · ${e.blind_mode?'Blind':'Open'}</small><strong>${escape(e.name)}</strong></span>
      <span>${e.ended?'Ended':e.plan&&!e.plan.launched?e.plan.going+' going':done+'/'+pours.length} ›</span></button>`;
  }).join('')||'<button class="blank-shelf">＋ Plan a flight</button>';
}
$('#my-shelf').onclick=e=>{
  const card=e.target.closest('[data-shelf]');
  if(card)detail(Number(card.dataset.shelf));
  else if(e.target.closest('.blank-shelf'))bottleDialog();
};
$('#home-events').onclick=e=>{
  const button=e.target.closest('[data-open-event]');
  if(button)openFlight(button.dataset.openEvent);
  else if(e.target.closest('.blank-shelf'))$('#home-host').click();
};
function applyPermissions(){
  if(!currentUser)return;
  const admin=currentUser.role==='admin';
  $('#my-profile').textContent=initials(currentUser.name);
  $('#account-label').textContent=currentUser.name+' · '+(admin?'Society administrator':'Society member');$('#sign-out').hidden=false;$('#my-profile').hidden=false;$('#add-member').hidden=!admin;
  for(const select of [$('#bottle-form').elements.member_id,$('#tasting-form').elements.member_id]){if(!admin){select.innerHTML=`<option value="${currentUser.member_id}">${escape(currentUser.name)}</option>`;}}
  document.querySelectorAll('[data-remove-member]').forEach(b=>b.hidden=!admin||state.members.find(m=>m.id===Number(b.dataset.removeMember))?.role==='admin');
  if(admin)document.querySelectorAll('[data-cabinet]').forEach(b=>{
    const member=state.members.find(m=>m.id===Number(b.dataset.cabinet));
    if(!member?.role){if(!b.parentElement.querySelector('[data-invite]'))b.insertAdjacentHTML('afterend',`<button class="secondary" data-invite="${b.dataset.cabinet}">Create sign-in invite</button>`);}
    else if(!b.parentElement.querySelector('[data-role-member]')){
      const lastAdmin=member.role==='admin'&&state.members.filter(m=>m.role==='admin').length===1;
      b.insertAdjacentHTML('afterend',`<button class="secondary" data-role-member="${member.id}" data-role="${member.role==='admin'?'member':'admin'}" ${lastAdmin?'disabled title="The society must keep at least one administrator."':''}>${member.role==='admin'?'Make member':'Make administrator'}</button>`);
    }
  });
  const selected=state.events.find(e=>String(e.id)===selectedEventId),host=admin||selected?.host_member_id===currentUser.member_id;
  for(const selector of ['#add-pour','#archive-event','.manage-pour','[data-remove-pour]','[data-reveal-pour]'])document.querySelectorAll(selector).forEach(b=>b.hidden=!host||!!(selected?.ended&&!['[data-reveal-pour]','#archive-event'].includes(selector)));
  for(const selector of ['[data-edit-tasting]','[data-remove-tasting]'])document.querySelectorAll(selector).forEach(b=>{const id=Number(b.dataset.editTasting||b.dataset.removeTasting);b.hidden=!admin&&state.tastings.find(t=>t.id===id)?.member_id!==currentUser.member_id;});
  if(selected&&(!selected.plan||selected.plan.launched)){
    const {pours,done}=flightStatus(selected),skipped=pours.filter(p=>hasSkipped(p.id)).length;
    $('#event-content .event-progress')?.remove();
    $('#event-content').insertAdjacentHTML('afterbegin',`<p class="event-progress">Your flight · ${done} of ${pours.length} tasted${skipped?' · '+skipped+' skipped':''}<progress aria-label="Your flight" value="${done+skipped}" max="${pours.length||1}"></progress></p>`);
  }
}
$('#members').addEventListener('click',async e=>{
  const b=e.target.closest('[data-invite]');
  if(!b||b.disabled)return;
  b.disabled=true;
  try{
    const invite=await api('auth/invite','POST',{member_id:Number(b.dataset.invite)});
    $('#invite-link').value=new URL(invite.url,location.origin).href;
    $('#copy-status').textContent='';
    $('#invite-dialog').showModal();
  }catch(e){toast(e.message);}finally{b.disabled=false;}
});
async function copyInvitationText(field,status,success){
  try{await navigator.clipboard.writeText(field.value);status.textContent=success;}
  catch{
    field.hidden=false;
    field.focus();field.select();
    status.textContent='Select the text and choose Copy, then paste it into your message.';
  }
}
$('#copy-invite').onclick=()=>copyInvitationText($('#invite-link'),$('#copy-status'),'Link copied. Send it privately to the member.');
let authMode='login',inviteToken='';
function unavailableInvite(){
  inviteToken='';
  history.replaceState(null,'',location.pathname);
  $('#auth-form').reset();
  $('#auth-error').textContent='';
  $('#auth-dialog').close();
  if(!navigator.share){
    $('#request-invite').textContent='Copy request for host';
    $('#request-status').textContent='Paste the request into a message to your host.';
  }
  $('#invite-help').showModal();
}
$('#request-invite').onclick=async()=>{
  const field=$('#request-text'),status=$('#request-status');
  if(navigator.share){
    try{await navigator.share({text:field.value});return;}
    catch(e){if(e.name==='AbortError')return;}
  }
  await copyInvitationText(field,status,'Request copied. Paste it into a message to your host.');
};
function signInInstead(){
  $('#invite-help').close();
  initialize().catch(()=>$('#startup-error').showModal());
}
$('#invite-login').onclick=signInInstead;
$('#invite-help').addEventListener('cancel',e=>{e.preventDefault();signInInstead();});
window.addEventListener?.('hashchange',()=>{
  if(!currentUser&&new URLSearchParams(location.hash.slice(1)).has('invite'))location.reload();
});
function followFlightLink(){
  const id=/^#(?:flight|plan)=(\d+)$/.exec(location.hash)?.[1];
  if(!id||!currentUser||document.querySelector('dialog[open]'))return;
  history.replaceState(null,'',location.pathname);
  if(!state.events.some(event=>String(event.id)===id)){toast('This flight is no longer available.');return;}
  selectedEventId=id;
  navigate('events');showPanel('live');renderEvents();checkFlight();
}
window.addEventListener?.('hashchange',followFlightLink);
let tastingPanel='flight';
function showPanel(panel){
  const plan=state.events.find(e=>String(e.id)===selectedEventId)?.plan;
  const waiting=!!(plan&&!plan.launched);
  if(waiting&&panel!=='journal')panel='flight';
  document.querySelectorAll('[data-panel=live],[data-panel=results]').forEach(b=>b.disabled=waiting);
  $('#events-view [data-panel=flight]').textContent=waiting?'Plans':'Flight';
  tastingPanel=panel;
  if(panel!=='live'){
    liveExample=null;
    const board=$('#live-board');
    if(board.lastMarkup){board.innerHTML='';board.lastMarkup='';}
  }
  $('#live-panel').hidden=panel!=='live';
  document.querySelectorAll('[data-panel]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.panel===panel)));
  $('#event-content').hidden=panel!=='flight';
  $('#results-panel').hidden=panel!=='results';
  $('#journal-panel').hidden=panel!=='journal';
  $('#flight-tools').hidden=panel==='journal';
  $('#flight-sync').hidden=panel==='journal'||!selectedEventId;
  $('#flight-sync').textContent=tastingPanel==='live'?'Live · Checking every 5 seconds':'Checks for updates every 15 seconds';
  $('#events-view .intro').textContent={
    flight:waiting?'RSVP and coordinate bottles before the host starts the flight.':'Score each pour at your own pace. Add details whenever you like.',
    live:'Follow everyone’s progress without seeing scores.',
    results:'See how the group rated each pour.',
    journal:'Find past notes by event, bottle or member.'
  }[panel];
  $('#add-event').hidden=panel!=='flight';
  if(panel==='live')renderLive();
  if(panel==='journal')renderJournal();
  if(panel==='results')renderResults();
}
setupLive();
document.querySelectorAll('[data-panel]').forEach(b=>b.onclick=()=>{
  showPanel(b.dataset.panel);
  if(b.dataset.panel==='live')checkFlight();
});
$('#refresh-flight').onclick=async()=>{try{await refresh();toast('Flight updated.');}catch(e){toast(e.message);}};
// Recheck the screen and the original state after the request. A save, a new
// dialog or a change of flight takes precedence over an in-flight response.
let checkingFlight=false;
function watchingFlight(){
  return currentUser&&(selectedEventId||tastingPanel==='live')&&!document.hidden&&!$('#events-view').hidden&&
    tastingPanel!=='journal'&&!liveExample&&!changingAttendance&&!document.querySelector('dialog[open]');
}
async function checkFlight(){
  if(checkingFlight||!watchingFlight())return;
  const before=state,eventId=selectedEventId;
  checkingFlight=true;
  try{
    const next=await api('state?since='+encodeURIComponent(before.revision)+'&account='+currentUser.id);
    if(!watchingFlight()||before!==state||eventId!==selectedEventId)return;
    $('#flight-sync').textContent=tastingPanel==='live'?'Live · Checking every 5 seconds':'Checks for updates every 15 seconds';
    if(next.unchanged)return;
    const panel=$('#results-panel');
    const open=[...panel.querySelectorAll('details[open][data-expand]')].map(d=>d.dataset.expand);
    const tableX=panel.querySelector('.comparison-scroll')?.scrollLeft;
    const active=document.activeElement||document.body;
    const focused=active.closest?.('#results-panel [data-expand]')?.dataset.expand;
    const action=['data-taste-pour','data-edit-tasting','data-remove-tasting','data-wish-pour'].find(k=>active.hasAttribute(k));
    const selector=action?'['+action+'="'+active.getAttribute(action)+'"]':focused?'[data-expand="'+focused+'"] > summary':null;
    const top=selector?active.getBoundingClientRect().top:null;
    state=next;
    currentUser.role=state.members.find(m=>m.id===currentUser.member_id)?.role||'member';
    render();renderHome();renderWishes();renderEvents();
    if(eventId!==selectedEventId)return;
    if(tastingPanel==='live')presentReveal(newlyRevealed(before,state,eventId));
    for(const el of panel.querySelectorAll('details[data-expand]'))el.open=open.includes(el.dataset.expand);
    const table=panel.querySelector('.comparison-scroll');
    if(table&&tableX)table.scrollLeft=tableX;
    if(selector){
      const target=$('#events-view').querySelector(selector);
      if(target){target.focus({preventScroll:true});window.scrollBy(0,target.getBoundingClientRect().top-top);}
    }
  }catch{
    if(watchingFlight()&&before===state)$('#flight-sync').textContent='Couldn’t update. Retrying automatically.';
  }finally{checkingFlight=false;}
}
window.setInterval?.(()=>{if(tastingPanel!=='live')checkFlight();},15000);
window.setInterval?.(()=>{if(tastingPanel==='live')checkFlight();},5000);
document.addEventListener('visibilitychange',checkFlight);
$('#journal-search').oninput=renderJournal;

function writtenNote(value,id){
  if(!value)return '';
  const chars=Array.from(value);
  const text='<p class="journal-notes">'+escape(value)+'</p>';
  return chars.length<=160?text:'<details data-expand="text-'+id+'"><summary>'+escape(chars.slice(0,140).join(''))+'… Read full note</summary>'+text+'</details>';
}
function noteBody(t){
  const stages=Object.keys(state.tastingStages).map(stage=>{
    const values=Object.entries(t.flavors[stage]||{}).map(([k,v])=>escape(k)+' '+v+'/5');
    const note=t[stage+'_notes'];
    return note||values.length?`<p><b>${stageName(stage)}</b> ${escape(note)}<br><small>${values.join(' · ')}</small></p>`:'';
  }).join('');
  const eventId=state.pours?.find(p=>p.id===t.event_pour_id)?.event_id;
  const canEdit=!t.guest&&!state.events?.some(e=>e.id===eventId&&e.ended)&&(currentUser.role==='admin'||currentUser.member_id===t.member_id);
  return `<article class="tasting-card" data-note="${t.id}">
    <div class="line"><strong>${escape(owner(t.member_id))}</strong><b>${t.score}/10</b></div>
    <small>${escape(t.tasted_on)}${t.setting?' · '+escape(t.setting):''}</small>
    ${writtenNote(t.notes,t.id)}
    ${stages?'<details data-expand="note-'+t.id+'"><summary>Flavor details</summary>'+stages+'</details>':''}
    ${canEdit?`<div class="member-actions"><button class="secondary" data-edit-tasting="${t.id}">Edit tasting</button><button class="danger" data-remove-tasting="${t.id}">Remove tasting</button></div>`:''}
  </article>`;
}
// Keep summaries searchable without constructing thousands of hidden note cards.
let journalRows=[],journalIndex=new Map();
function showJournalNotes(row){
  if(!row||row.querySelector('[data-note]'))return;
  const notes=journalRows[row.dataset.journalRow];
  if(notes)row.insertAdjacentHTML('beforeend',notes.map(noteBody).join(''));
}
$('#tasting-history').addEventListener('toggle',e=>{
  const row=e.target;
  if(row.open&&row.hasAttribute('data-journal-row'))showJournalNotes(row);
},true);
function restoreNote(id){
  if(tastingPanel==='journal'&&journalIndex.has(id)){
    showJournalNotes($('#tasting-history [data-journal-row="'+journalIndex.get(id)+'"]'));
  }
  const card=document.querySelector('#events-view > div:not([hidden]) [data-note="'+id+'"]');
  if(!card)return;
  for(let parent=card.closest('details');parent;parent=parent.parentElement.closest('details'))parent.open=true;
  card.scrollIntoView({block:'nearest'});
}
const journalText=new WeakMap();
function renderJournal(){
  journalRows=[];
  journalIndex=new Map();
  const normalize=text=>text.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/['’]/g,'');
  const query=normalize($('#journal-search').value.trim()),member=$('#taster-filter').value;
  const terms=query.split(/\s+/);
  const events=new Map(state.events.map(e=>[e.id,e])),pours=new Map(state.pours.map(p=>[p.id,p]));
  const groups=new Map();
  let count=0;
  for(const t of state.tastings){
    if(member&&String(t.member_id)!==member)continue;
    const p=pours.get(t.event_pour_id),e=events.get(p?.event_id);
    const title=e?.name||'Archived & independent';
    if(query){
      let text=journalText.get(t);
      if(text===undefined){
        const fields=[title,e?.event_date,p?.blind_label,owner(t.member_id),t.whiskey_name,t.distillery,t.release,t.tasted_on,t.setting,t.notes,
          ...Object.keys(state.tastingStages).map(k=>t[k+'_notes']),...Object.values(t.flavors).flatMap(v=>Object.keys(v))];
        text=normalize(fields.join(' '));
        // Each state refresh replaces the note objects, invalidating the search cache.
        if(state.tastings.length>100)journalText.set(t,text);
      }
      if(!terms.every(term=>text.includes(term)))continue;
    }
    count++;
    const key=e?.id||0;
    if(!groups.has(key))groups.set(key,{title,date:e?.event_date,entries:new Map()});
    const entries=groups.get(key).entries;
    const id=p?.id||JSON.stringify([t.tasted_on,t.whiskey_name,t.release,t.distillery,t.proof]);
    if(!entries.has(id))entries.set(id,{p,notes:[]});
    entries.get(id).notes.push(t);
  }
  $('#note-count').textContent=count+' tasting'+(count===1?'':'s')+' · '+groups.size+' group'+(groups.size===1?'':'s');
  $('#tasting-history').innerHTML=[...groups].map(([key,g])=>`<details class="group" ${groups.size===1||query?'open':''}>
    <summary>${escape(g.title)} <small>${g.date?escape(g.date)+' · ':''} ${g.entries.size} pour${g.entries.size===1?'':'s'}</small></summary>
    ${[...g.entries.values()].map(({p,notes})=>{
      const t=notes[0];
      const lazy=count>100;
      const index=lazy?journalRows.push(notes)-1:null;
      if(lazy)for(const note of notes)journalIndex.set(note.id,index);
      return `<details class="pour-row" ${lazy?'data-journal-row="'+index+'"':''} ${query&&count<6?'open':''}><summary>${escape(t.whiskey_name)}
      <small>${escape([p?.blind_label,t.release,!key?t.tasted_on:null].filter(Boolean).map(v=>v+' · ').join(''))}${notes.length} tasted · ${meanScore(notes)}/10 avg</small></summary>
      ${wishButton(p)}${lazy?'':notes.map(noteBody).join('')}</details>`;
    }).join('')}</details>`).join('')||'<p class="empty">'+(state.tastings.length?'No matching notes. Try another search or member.':'Rate a pour in Flight to start your journal.')+'</p>';
}
const meanScore=notes=>notes.length?(notes.reduce((sum,t)=>sum+t.score,0)/notes.length).toFixed(1):'—';
function commonFlavors(notes){
  const counts=new Map();
  for(const t of notes){
    const seen=new Set();
    for(const values of Object.values(t.flavors)){
      for(const [name,value] of Object.entries(values)){
        if(value>=3&&!seen.has(name)){
          seen.add(name);
          counts.set(name,(counts.get(name)||0)+1);
        }
      }
    }
  }
  const common=[...counts].filter(([,n])=>n>=2).sort((a,b)=>b[1]-a[1]).slice(0,3);
  return common.length?'<small>Rated 3+ out of 5 · '+common.map(([name,n])=>escape(name)+' ('+n+' members)').join(' · ')+'</small>':'';
}
function resultName(pour){
  if(pour.blind_label&&!pour.revealed)return pour.blind_label;
  return [pour.whiskey_name,pour.release,pour.blind_label].filter(Boolean).join(' · ');
}
function flightRecap(pours,byPour,memberId){
  const people=new Set(),mentions=new Map();
  const rows=[];
  for(const [index,pour] of pours.entries()){
    const notes=byPour.get(pour.id);
    if(!notes.length)continue;
    const scores=notes.map(t=>t.score);
    const name=resultName(pour);
    rows.push({name,index:index+1,count:notes.length,average:scores.reduce((a,b)=>a+b,0)/scores.length,
      mine:notes.find(t=>t.member_id===memberId)?.score,low:Math.min(...scores),high:Math.max(...scores)});
    for(const note of notes){
      people.add(note.member_id);
      const tags=(note.notes||'').split(',').map(term=>term.trim()).filter(term=>words.includes(term));
      for(const stage of Object.values(note.flavors||{})){
        for(const [name,value] of Object.entries(stage))if(value>=3)tags.push(name);
      }
      for(const tag of tags){
        if(!mentions.has(tag))mentions.set(tag,new Set());
        mentions.get(tag).add(note.member_id);
      }
    }
  }
  if(!rows.length)return '';
  const group=rows.filter(row=>row.count>=2),mine=rows.filter(row=>row.mine!=null);
  const ranked=group.length>=2;
  const field=ranked?'average':'mine';
  const candidates=ranked?group:mine;
  const best=Math.max(...candidates.map(row=>row[field]));
  const leaders=candidates.filter(row=>row[field]===best);
  const tied=leaders.length>1;
  const names=list=>list.length>2?list.length+' pours tied':list.map(row=>escape(row.name)+(rows.some(other=>other!==row&&other.name===row.name)?' · Pour '+row.index:'')).join(' &amp; ');
  const shared=[...mentions].filter(([,members])=>members.size>1).sort((a,b)=>b[1].size-a[1].size).slice(0,3);
  const highlights=[];
  if(ranked&&mine.length){
    const personal=Math.max(...mine.map(row=>row.mine));
    const picks=mine.filter(row=>row.mine===personal);
    highlights.push('<div><dt>Your '+(mine.length===1?'score':picks.length>1?'joint favorites':'favorite')+'</dt><dd>'+names(picks)+' · '+personal+'/10</dd></div>');
  }
  if(ranked){
    const spreads=group.map(row=>row.high-row.low);
    const min=Math.min(...spreads),max=Math.max(...spreads);
    if(min!==max){
      for(const [label,spread] of [['Closest scores',min],['Widest split',max]]){
        const matches=group.filter(row=>row.high-row.low===spread);
        highlights.push('<div><dt>'+label+'</dt><dd>'+(matches.length>2?matches.length+' pours · '+spread+' point range':matches.map(row=>names([row])+' · '+(spread?row.low+'–'+row.high:'all '+row.low)+'/10').join('<br>'))+'</dd></div>');
      }
    }
  }
  if(shared.length)highlights.push('<div><dt>Shared notes</dt><dd>'+shared.map(([tag,set])=>escape(tag)+' ('+set.size+')').join(' · ')+'</dd></div>');
  const title=ranked?'Society favorite':mine.length>1?'Your favorite':mine.length?'Your score':'Flight in progress';
  const caption=ranked?group.length+' pours with 2+ scores · '+(tied?'Tied for first':leaders[0].count+' scores for this pour'):
    'Society favorites need two pours with at least two scores each.';
  const dial=leaders.length?`<div class="recap-dial">
    <svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46" pathLength="100" stroke-dasharray=".55 1.45"/>
    <circle cx="50" cy="50" r="39" pathLength="10" stroke-dasharray="${best} 10"/></svg>
    <strong>${best.toFixed(1)}</strong><small>of 10</small></div>`:'';
  return `<section class="recap" aria-label="Flight highlights">
    <div class="recap-top"><div><span class="eyebrow">${title}${tied?' · Tie':''}</span>
    <h3>${leaders.length?names(leaders):people.size+' '+(people.size===1?'member':'members')+' tasting'}</h3>
    <p>${caption}</p></div>${dial}</div>
    ${highlights.length?'<dl>'+highlights.join('')+'</dl>':''}
    ${shared.length?'<small>Shared notes count each member once per term, using quick notes and intensities of 3/5 or higher.</small>':''}
    </section>`;
}
function renderResults(){
  const pours=state.pours.filter(p=>String(p.event_id)===selectedEventId);
  const byPour=new Map(pours.map(p=>[p.id,[]]));
  const notes=state.tastings.filter(t=>byPour.has(t.event_pour_id));
  notes.forEach(t=>byPour.get(t.event_pour_id).push(t));
  $('#results-panel').innerHTML=notes.length?`<div class="collection-title"><h2>Flight results</h2><button type="button" class="secondary" id="compare-flight" aria-controls="flight-comparison">Compare scores ↓</button></div>
    ${flightRecap(pours,byPour,currentUser.member_id)}
    ${standingsMarkup(blindStandings(state,selectedEventId,currentUser.member_id))}
    ${window.flightStory?.button(selectedEventId,pours)||''}
    <p class="help">Expand a pour for individual scores and notes.</p>
    ${pours.map(p=>{
      const list=byPour.get(p.id),mine=list.find(t=>t.member_id===currentUser.member_id);
      return `<details class="group" data-expand="pour-${p.id}"><summary>${escape(resultName(p))} <small>${meanScore(list)} avg · ${list.length} tasted${mine?' · You '+mine.score+'/10':''}</small>${commonFlavors(list)}</summary>
        ${wishButton(p)}${list.map(noteBody).join('')||'<p>No scores yet.</p>'}</details>`;
    }).join('')}
    <details class="group" id="flight-comparison" data-expand="compare"><summary>Compare scores &amp; flavor intensities</summary>${comparison(pours,notes)}</details>`:state.events?.some(e=>String(e.id)===selectedEventId&&e.ended)?'<p class="empty">Flight ended without any scores.</p>':'<p class="empty">Results appear here after the first score.</p>';
}
function wishButton(p){
  if(!p||p.blind_label&&!p.revealed)return '';
  return `<button class="secondary" data-wish-pour="${p.id}">♡ Add to wishlist</button>`;
}
function wishKey(w){
  return JSON.stringify([normalized(w.name),normalized(w.release)]);
}
function renderWishes(){
  const query=$('#wish-search').value.trim().toLowerCase(),mine=$('#wish-filter').value;
  window.hunting?.summary();
  const groups=new Map();
  for(const w of state.wishes||[]){
    if(mine&&w.member_id!==currentUser.member_id)continue;
    if(![w.name,w.release,w.details?.distillery,w.details?.expression,owner(w.member_id),w.note].join(' ').toLowerCase().includes(query))continue;
    const key=wishKey(w);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(w);
  }
  $('#wishes').innerHTML=[...groups.values()].map(list=>{
    const first=list[0];
    const own=state.wishes.find(w=>w.member_id===currentUser.member_id&&wishKey(w)===wishKey(first));
    return `<article class="group" tabindex="-1" data-wish-group="${first.id}"><div class="line"><h3>${escape(first.name)} ${escape(first.release)}</h3>
      ${own?'':`<button class="secondary" data-copy="${first.id}">♡ Want it too</button>`}</div>
      ${window.hunting?.actions(first,own)||''}
      ${list.map(w=>`<div class="tasting-card"><strong>${escape(owner(w.member_id))}</strong>${w.target==null?'':' · Target '+money(w.target)}
        ${w.details?'<small class="wish-spec">'+escape([w.details.distillery,w.details.proof==null?'':w.details.proof+' proof',w.details.year].filter(Boolean).join(' · '))+'</small>':''}
        ${w.details?.research_id?'<button type="button" class="secondary" data-profile="'+escape(w.details.research_id)+'">View bottle research</button>':''}
        ${w.note?'<p>'+escape(w.note)+'</p>':''}
        ${w.member_id===currentUser.member_id?`<div class="member-actions"><button class="secondary" data-acquire="${w.id}">Add with details</button><button class="secondary" data-edit="${w.id}">Edit pick</button><button class="danger" data-drop="${w.id}">Remove pick</button></div>`:''}</div>`).join('')}</article>`;
  }).join('')||'<p class="empty">'+(query?'No picks match your search.':'Add a wish here or save a bottle from the cabinet or a tasting.')+'</p>';
}
$('#wish-search').oninput=renderWishes;
$('#wish-filter').onchange=renderWishes;
$('#wishes').onclick=async e=>{
  const {copy,edit,drop,acquire}=e.target.dataset;
  const w=state.wishes.find(w=>w.id===Number(copy||edit||drop||acquire));
  if(!w)return;
  if(acquire)return startEntry('cabinet',w,false,true);
  if(!drop)return openWish(w,!!edit);
  if(!confirm('Remove '+w.name+' from your wishlist?'))return;
  try{await api('wishes/'+w.id,'DELETE');await refresh();toast('Pick removed.');}catch(error){toast(error.message);}
};
$('#events-view').addEventListener('click',e=>{
  if(e.target.dataset.wishPour)openWish(state.pours.find(p=>p.id===Number(e.target.dataset.wishPour)));
});

async function initialize(){
 clearTasteDrafts(true);
 const session=await api('auth/session');currentUser=session.user;inviteToken=new URLSearchParams(location.hash.slice(1)).get('invite')||'';
 if(!currentUser&&!session.setup&&new URLSearchParams(location.hash.slice(1)).has('invite')){
   const check=await api('auth/invite-status','POST',{token:inviteToken});
   if(!check.valid){unavailableInvite();return;}
 }
 if(!currentUser){authMode=session.setup?'setup':inviteToken?'join':'login';$('#auth-title').textContent=authMode==='setup'?'Welcome to the society.':authMode==='join'?'Your seat is waiting.':'Welcome back.';$('#auth-copy').textContent=authMode==='setup'?'Create the first administrator account. Set this up before sharing the app.':authMode==='join'?'Create your personal sign-in with a password of your choice.':'Sign in to your cabinet, tasting notes, and society gatherings.';$('#auth-form').elements.password.autocomplete=authMode==='login'?'current-password':'new-password';$('#auth-name').hidden=authMode!=='setup';$('#auth-profile').hidden=authMode!=='setup';if(authMode==='setup'){const existing=await api('state');$('#auth-form').elements.member_id.innerHTML='<option value="">Create a new profile</option>'+existing.members.map(m=>`<option value="${m.id}">${escape(m.name)}</option>`).join('');}$('#auth-form').querySelector('[type=submit]').textContent=authMode==='login'?'Sign in':'Create my account';$('#auth-dialog').showModal();return;}
 await refresh();
 followFlightLink();
}
$('#auth-dialog').addEventListener('cancel',e=>e.preventDefault());
$('#auth-form').onsubmit=async e=>{e.preventDefault();const button=e.target.querySelector('[type=submit]');button.disabled=true;try{await api('auth/'+authMode,'POST',{...Object.fromEntries(new FormData(e.target)),token:inviteToken});if(inviteToken)history.replaceState(null,'',location.pathname);$('#auth-dialog').close();home();await initialize();}catch(e){if(e.code==='invite_unavailable')unavailableInvite();else $('#auth-error').textContent=e.message;}finally{button.disabled=false;}};
$('#sign-out').onclick=async()=>{try{await api('auth/logout','POST',{});clearTasteDrafts();location.reload();}catch(e){toast(e.message);}};
// Apply ownership controls after renders and when opening a form.
const originalRenderEvents=renderEvents;renderEvents=function(){originalRenderEvents();applyPermissions();};
const originalTaste=taste;taste=function(pour,existing=null,cabinet=null){const own=pour&&currentUser&&state.tastings.find(t=>t.event_pour_id===pour?.id&&t.member_id===currentUser.member_id);originalTaste(pour,existing||own,cabinet);applyPermissions();};
const originalDetail=detail;detail=function(id){originalDetail(id);if(currentUser&&currentUser.role!=='admin'&&state.bottles.find(b=>b.id===id)?.member_id!==currentUser.member_id){$('#delete-bottle').hidden=true;$('#edit-bottle').hidden=true;}};

$('#my-profile').onclick=()=>{
  if(!currentUser)return;
  const form=$('#profile-form');form.reset();form.elements.name.value=currentUser.name;form.elements.email.value=currentUser.email;
  $('#profile-error').textContent='';$('#profile-dialog').showModal();
};
$('#profile-form').onsubmit=async e=>{
  e.preventDefault();const form=e.target,button=form.querySelector('[type=submit]'),error=$('#profile-error');error.textContent='';
  const data=Object.fromEntries(new FormData(form));
  if(data.new_password!==data.confirm_password){error.textContent='New passwords do not match.';return;}
  if((data.new_password||data.email.trim().toLowerCase()!==currentUser.email)&&!data.current_password){error.textContent='Enter your current password to change your sign-in details.';return;}
  delete data.confirm_password;button.disabled=true;
  try{const result=await api('auth/profile','POST',data);currentUser=result.user;form.reset();await refresh();$('#profile-dialog').close();toast('Your profile has been updated.');}
  catch(e){error.textContent=e.message;}finally{button.disabled=false;}
};
$('#profile-dialog').addEventListener('close',()=>$('#profile-form').reset());

$('#members').addEventListener('click',async e=>{
  const button=e.target.closest('[data-role-member]');if(!button)return;
  const member=state.members.find(m=>m.id===Number(button.dataset.roleMember)),role=button.dataset.role;
  if(!confirm(role==='admin'?`Make ${member.name} an administrator? They will be able to manage society members, all cabinets, tasting events, and member roles.`:`Make ${member.name} a regular member? They will keep their own cabinet, notes, and ability to host tastings.`))return;
  button.disabled=true;
  try{await api('auth/role','POST',{member_id:member.id,role});await refresh();toast(role==='admin'?'Administrator access granted.':'Member role updated.');}
  catch(e){toast(e.message);button.disabled=false;}
});

$('#bottle-form').addEventListener('scan-details',e=>{
  const data=e.detail,form=$('#bottle-form');
  bottleLookup.reset();
  form.elements.research_id.value='';
  $('#match-info').textContent='Label details applied. Check the proof and release.';
  queueMicrotask(()=>{syncStrength('bottle');updateBottleInfo();});
  if(data.merge){for(const key of ['name','distillery','proof','age_years','size_ml','release','label','expression','year','bourbon_notes'])if(Object.hasOwn(data,key))form.elements[key].value=data[key]??'';if(['name','distillery','proof','age_years','size_ml','release','label','expression','year'].some(key=>Object.hasOwn(data,key)))form.elements.catalog_id.value='';toast('AI label details added. Review your bottle before saving.');return;}
  for(const key of ['catalog_id','name','distillery','proof','age_years','size_ml','release','label','expression'])form.elements[key].value=data[key]??'';
  form.elements.year.value=data.release_year??'';
  toast('Suggested details added. Check the label, proof, and batch before saving.');
});

document.addEventListener('error',e=>{
 const img=e.target;if(!img.matches?.('[data-bottle-photo]'))return;
 const fallback=document.createElement('div');fallback.innerHTML=art({id:Number(img.dataset.bottlePhoto)});img.replaceWith(fallback.firstElementChild);
},true);

// Cabinet insights use the full selected cabinet, independent of search and sort.
function paidSummary(bottles){
  let count=0,cents=0;
  for(const b of bottles)if(Number.isFinite(b.price)){
    count++;
    cents+=Math.round(b.price*100);
  }
  return {count,total:cents/100};
}

function cabinetReport(bottles,member){
  const rows=bottles.filter(b=>!member||String(b.member_id)===String(member));
  const groups=new Map(),proofs=[],favorites=[],low=[],empty=[];
  for(const bottle of rows){
    if(bottle.rating==='Favorite')favorites.push(bottle);
    if(bottle.remaining===0)empty.push(bottle);
    else if(bottle.remaining>0&&bottle.remaining<=25)low.push(bottle);
    if(Number.isFinite(bottle.proof)&&bottle.proof>0)proofs.push(bottle.proof);
    const label=(bottle.distillery||'').trim().replace(/\s+/g,' ');
    if(!label)continue;
    const key=normalized(label);
    if(!groups.has(key))groups.set(key,{label,bottles:[]});
    groups.get(key).bottles.push(bottle);
  }
  const distilleries=[...groups.values()].sort((a,b)=>b.bottles.length-a.bottles.length||a.label.localeCompare(b.label));
  const proof=proofs.length?Number((proofs.reduce((sum,n)=>sum+n,0)/proofs.length).toFixed(1)):null;
  low.sort((a,b)=>a.remaining-b.remaining);
  favorites.sort((a,b)=>(b.stars??0)-(a.stars??0));
  return {count:rows.length,paid:paidSummary(rows),proof,proofCount:proofs.length,low,empty,favorites,distilleries};
}

function cabinetCard(report,preview,allMembers){
  const {count,paid,proof,proofCount,low,empty,favorites,distilleries}=report;
  if(!count)return '<div class="recap"><h3>This cabinet is empty.</h3><p>Add a bottle to start tracking your collection.</p></div>';
  function list(rows){
    return rows.map(b=>{
      const meta=[b.release,b.year,allMembers&&!preview?owner(b.member_id):'',b.stars?b.stars+' ★':''].filter(Boolean);
      const text='<span>'+escape(b.name)+(meta.length?'<small>'+escape(meta.join(' · '))+'</small>':'')+'</span><b>'+b.remaining+'% left</b>';
      return preview?'<div class="stock-row">'+text+'</div>':'<button type="button" class="stock-row" data-stock="'+b.id+'">'+text+'</button>';
    }).join('');
  }
  function drawer(title,rows){
    return '<details class="stock-group"><summary>'+escape(title)+' <b>'+rows.length+'</b></summary>'+list(rows)+'</details>';
  }
  const breakdown=distilleries.map(group=>drawer(group.label,group.bottles));
  const priced=paid.count+' of '+count+' priced';
  return `<div class="recap stock-card">
    <div class="recap-top"><div><span class="eyebrow">${preview?'Sample cabinet':'Recorded purchases'}</span>
    <h3>${paid.count?money(paid.total):'No prices yet'}</h3><p>${priced}${paid.count?' · '+money(paid.total/paid.count)+' average':''}</p></div>
    <svg class="stock-art" viewBox="0 0 100 96" fill="none" stroke="#ffcf89" stroke-width="1.6" aria-hidden="true">
      <path d="M2 86h96M9 91h82" stroke-linecap="round"/>
      <path d="M12 25h9v17q0 4 7 8v32H6V50q6-4 6-8ZM44 6h12v21q0 4 10 11v44H34V38q10-7 10-11ZM78 20h9v17q0 4 7 9v36H72V46q6-5 6-9Z"/>
      <g class="stock-fill" fill="#ed9b48" stroke="none"><path d="M9 65h16v14H9zM37 43h26v36H37zM75 53h16v26H75z"/></g>
      <path d="M11 30h11M43 12h14M77 25h11" stroke-width="3"/><circle cx="50" cy="55" r="8" fill="#54263a"/></svg></div>
    <dl><div><dt>Bottles</dt><dd>${count} total · ${count-empty.length} with whiskey left</dd></div>
    <div><dt>Avg. proof</dt><dd>${proof==null?'No proof recorded':proof+' proof · '+proofCount+' of '+count}</dd></div></dl>
    <small>Totals include empty bottles and exclude missing prices.</small>
  </div>
  <section><h3>On the shelf</h3>
  ${low.length?drawer('Running low · 1–25%',low):'<p>No bottles at 1–25%.</p>'}
  ${empty.length?drawer('Empty',empty):''}
  ${favorites.length?drawer('Favorites',favorites):'<p>Mark a bottle as Favorite to see it here.</p>'}
  </section>
  <section><h3>Most collected distilleries</h3>
    ${breakdown.length?breakdown.slice(0,3).join(''):'<p>Add a distillery to a bottle to see it here.</p>'}
    ${breakdown.length>3?'<details><summary>More distilleries ('+(breakdown.length-3)+')</summary>'+breakdown.slice(3).join('')+'</details>':''}
  </section>`;
}

(()=>{
  const dialog=$('#storage-dialog'),select=$('#storage-member'),sample=$('#storage-sample'),body=$('#storage-body');
  const examples=[
    {name:'Orchard Hill Bourbon',distillery:'Orchard Hill',price:52,proof:98,rating:'Favorite',stars:4.5,remaining:20},
    {name:'Copper Lane Rye',distillery:'Copper Lane',price:44,proof:102,remaining:0},
    {name:'Orchard Hill Reserve',distillery:'Orchard Hill',price:null,proof:110,remaining:80}
  ];
  function show(preview=false){
    const report=preview?cabinetReport(examples,''):cabinetReport(state.bottles,select.value);
    sample.hidden=!preview&&report.count>0;
    sample.textContent=preview?'Sample data · Exit preview':'Preview with sample data';
    select.hidden=preview;
    body.innerHTML=cabinetCard(report,preview,!select.value);
    dialog.scrollTop=0;
  }
  $('#cabinet-insights').onclick=()=>{
    const me=currentUser.member_id;
    select.innerHTML='<option value="">Entire society</option><option value="'+me+'">My cabinet</option>'+
      state.members.filter(m=>m.id!==me).map(m=>'<option value="'+m.id+'">'+escape(m.name)+'’s cabinet</option>').join('');
    select.value=$('#member-filter').value;
    show();
    dialog.showModal();
    dialog.scrollTop=0;
  };
  sample.onclick=()=>show(!select.hidden);
  select.onchange=()=>show();
  body.onclick=e=>{
    const row=e.target.closest('[data-stock]');
    if(!row)return;
    dialog.close();
    detail(Number(row.dataset.stock));
  };
  dialog.addEventListener('close',()=>{if(!dialog.open)body.replaceChildren();});
})();
