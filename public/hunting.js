(()=>{
  const dialog=$('#hunt-dialog'),form=$('#hunt-form'),history=$('#hunt-history');
  const feed=$('#hunt-feed'),badge=$('#hunt-count'),save=$('#hunt-save'),photo=$('#hunt-photo');
  let selected=null,moving=false,busy=false,preview='',checking=false,checkedRevision='';
  const matches=(a,b)=>wishKey(a)===wishKey(b);
  const spots=()=>state.sightings||[];
  const purchases=w=>state.bottles.filter(b=>matches(w,b)&&b.price!=null);
  const title=w=>[w.name,w.release].filter(Boolean).join(' · ');
  const date=s=>new Date(s.replace(' ','T')+'Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
  function summary(){
    const unread=spots().filter(s=>s.unread),latest=unread[0]||spots()[0];
    badge.hidden=!unread.length;
    badge.textContent=unread.length>99?'99+':String(unread.length);
    badge.setAttribute('aria-label',unread.length+' new sightings');
    feed.hidden=!latest;
    if(!latest)return;
    feed.classList.toggle('has-alert',!!unread.length);
    feed.innerHTML='<span><strong>'+(unread.length?unread.length+' new sighting'+(unread.length===1?'':'s')+' for you':'Society sightings')+
      '</strong><small>'+escape(title(latest))+' · '+money(latest.cents/100)+' at '+escape(latest.store)+'</small></span><span aria-hidden="true">→</span>';
  }
  function target(s,own){
    if(own?.target==null)return '';
    const delta=s.cents-Math.round(own.target*100);
    return '<span class="hunt-target '+(delta<=0?'on-budget':'')+'">'+(delta===0?'At your target':money(Math.abs(delta)/100)+(delta<0?' below':' above')+' your target')+'</span>';
  }
  function actions(w,own){
    const latest=spots().find(s=>matches(w,s)),hasPrices=latest||purchases(w).length;
    return `<div class="hunt-tools">
      ${latest?'<button class="hunt-latest" data-history="'+w.id+'"><strong>'+money(latest.cents/100)+' · '+escape(latest.store)+'</strong><small>'+escape(latest.location)+' · '+date(latest.spotted_at)+'</small>'+target(latest,own)+'</button>':''}
      <div><button class="secondary" data-spot="${w.id}">Spotted it</button>
      ${own?'<button class="primary" data-found="'+own.id+'">Found it</button>':''}</div>
      ${hasPrices?'<button class="hunt-link" data-history="'+w.id+'">Price history →</button>':''}
    </div>`;
  }
  window.hunting={summary,actions,openSighting(id){
    const spot=spots().find(s=>s.id===id);
    if(!spot){toast('This sighting is no longer available.');return;}
    openHistory(spot);
    const row=history.querySelector('[data-sighting-id="'+id+'"]');
    row?.focus({preventScroll:true});row?.scrollIntoView({block:'center'});
  }};
  function openHistory(w=null){
    selected=w;form.hidden=true;history.hidden=false;
    $('#hunt-title').textContent=w?'Price history':'Society sightings';
    const list=w?spots().filter(s=>matches(s,w)):[...spots()].sort((a,b)=>Number(b.unread)-Number(a.unread));
    const paid=w?purchases(w):[];
    history.innerHTML=(w?'<h3>'+escape(title(w))+'</h3>':'')+
      (list.length?'<p class="help">Shelf prices when spotted. Stock may change.</p>':'')+
      list.map(s=>{
        const own=state.wishes.find(p=>p.member_id===currentUser.member_id&&matches(p,s));
        return `<article class="hunt-post" tabindex="-1" data-sighting-id="${s.id}">
          ${s.unread?'<span class="eyebrow">New for you</span>':''}
          ${w?'':'<h3>'+escape(title(s))+'</h3>'}
          <strong>${money(s.cents/100)} · ${escape(s.store)}</strong>
          <p>${escape(s.location)}</p>${target(s,own)}
          <small>${escape(owner(s.member_id))} · ${date(s.spotted_at)}</small>
          ${s.photo_id?'<details><summary>Store photo</summary><img loading="lazy" src="/api/photos/'+escape(s.photo_id)+'" alt="Store photo for '+escape(title(s))+'"></details>':''}
          ${!w&&purchases(s).length?'<details><summary>Cabinet prices paid</summary>'+purchases(s).map(b=>'<p>'+money(b.price)+' · '+escape(owner(b.member_id))+' · Added '+date(b.created_at)+'</p>').join('')+'</details>':''}
          <div class="hunt-row">
          ${s.unread?'<button class="secondary" data-read="'+s.id+'">Mark seen</button>':''}
          ${own?'<button class="secondary" data-found="'+own.id+'">Found it</button>':''}
          ${s.member_id===currentUser.member_id?'<button class="danger" data-unspot="'+s.id+'">Remove sighting</button>':''}
          </div></article>`;
      }).join('')+
      (paid.length?'<h3>Cabinet prices paid</h3>'+paid.map(b=>'<p>'+money(b.price)+' · '+escape(owner(b.member_id))+' · Added '+date(b.created_at)+'</p>').join(''):'')+
      (!list.length&&!paid.length?'<p>No prices recorded yet.</p>':'');
    if(!dialog.open)dialog.showModal();
  }
  function clearPhoto(){
    if(preview)URL.revokeObjectURL(preview);
    preview='';photo.value='';$('#hunt-preview').removeAttribute('src');
    $('#hunt-preview').hidden=$('#hunt-clear').hidden=true;
  }
  function entry(w,found){
    selected=w;moving=found;history.hidden=true;form.hidden=false;
    form.reset();clearPhoto();
    $('#hunt-title').textContent=found?'Found it':'Spotted it';
    $('#hunt-name').textContent=title(w);
    $('#hunt-error').textContent='';
    const duplicate=state.bottles.some(b=>b.member_id===currentUser.member_id&&matches(w,b));
    $('#hunt-hint').textContent=found?
      (duplicate?'You already own this. This adds another full bottle. ':'Add one full bottle to your cabinet. ')+'Only your wish will be removed.':
      'Share this sighting and optional photo with the society. Members looking for this release will get an in-app alert.';
    $('#spot-fields').hidden=$('#spot-fields').disabled=found;
    $('#hunt-photo-field').hidden=found;
    $('#hunt-price-label').textContent=found?'What you paid ($) · optional':'Shelf price ($)';
    form.elements.price.required=!found;
    save.textContent=found?'Move to my cabinet':'Share sighting';
    if(!dialog.open)dialog.showModal();
    dialog.scrollTop=0;
  }
  photo.onchange=()=>{
    const file=photo.files[0];
    if(!file)return clearPhoto();
    if(preview)URL.revokeObjectURL(preview);
    preview=URL.createObjectURL(file);$('#hunt-preview').src=preview;
    $('#hunt-preview').hidden=$('#hunt-clear').hidden=false;
  };
  $('#hunt-clear').onclick=clearPhoto;
  dialog.addEventListener('close',clearPhoto);
  dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
  feed.onclick=()=>openHistory();
  function select(e){
    const el=e.target.closest('[data-history],[data-found],[data-spot]');
    if(!el||busy)return;
    const {spot,found,history}=el.dataset;
    const w=state.wishes.find(w=>w.id===Number(spot||found||history));
    if(!w)return;
    if(history)openHistory(w);else entry(w,!!found);
  }
  $('#wishes').addEventListener('click',select);
  history.onclick=async e=>{
    if(busy)return;
    const {read,unspot}=e.target.dataset;
    if(!read&&!unspot)return select(e);
    if(unspot&&!confirm('Remove this sighting and its alerts for everyone?'))return;
    busy=true;e.target.disabled=true;
    try{
      await api('sightings/'+(read||unspot)+(read?'/read':''),read?'PUT':'DELETE',{});
      await refresh();
      if(dialog.open)openHistory(selected);
    }catch(error){toast(error.message);}
    finally{busy=false;e.target.disabled=false;}
  };
  form.onsubmit=async e=>{
    e.preventDefault();
    if(busy)return;
    const w=selected,fields=form.elements;
    const data={name:w.name,release:w.release,price:fields.price.value};
    const file=photo.files[0];
    const label=save.textContent;
    busy=true;save.disabled=true;dialog.querySelector('.close').disabled=true;
    form.inert=true;$('#hunt-error').textContent='';save.textContent='Saving…';
    let saved=false;
    try{
      if(moving){
        await api('bottles','POST',{...w.details,...data,member_id:currentUser.member_id,remaining:100,remove_wish_id:w.id});
      }else{
        if(file){
          const response=await fetch('/api/photos/upload',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:await resizeMemberPhoto(file)});
          const result=await response.json();
          if(!response.ok)throw Error(result.error||'Could not upload photo.');
          data.photo_id=result.id;
        }
        await api('sightings','POST',{...data,wish_id:w.id,store:fields.store.value,location:fields.location.value});
      }
      saved=true;dialog.close();await refresh();
      toast(moving?'Moved to your cabinet.':'Sighting shared with the society.');
    }catch(error){
      if(saved)toast('Saved. Refresh to see your changes.');
      else $('#hunt-error').textContent=error.message;
    }finally{busy=false;form.inert=false;save.disabled=false;dialog.querySelector('.close').disabled=false;save.textContent=label;}
  };
  // Use the existing revision check. Never replace an open form or interrupt a tasting.
  async function check(){
    if(checking||!currentUser||!state.revision||document.hidden||busy||document.querySelector('dialog[open]')||!$('#events-view').hidden)return;
    const before=state,viewer=currentUser.id;
    checking=true;
    try{
      const update=await api('state?since='+encodeURIComponent($('#home-view').hidden?(checkedRevision||before.revision):before.revision)+'&account='+viewer);
      if(update.unchanged||before!==state||currentUser?.id!==viewer||busy||document.querySelector('dialog[open]'))return;
      checkedRevision=update.revision;
      if(!$('#home-view').hidden){
        state=update;render();renderEvents();renderWishes();renderHome();return;
      }
      if(JSON.stringify(before.sightings)===JSON.stringify(update.sightings)&&JSON.stringify(before.wishes)===JSON.stringify(update.wishes))return;
      // Refresh just the wishlist. Preserve the revision for the rest of the app.
      state.wishes=update.wishes;state.sightings=update.sightings;state.members=update.members;
      renderWishes();
    }catch{}finally{checking=false;}
  }
  $('#home-nav').addEventListener('click',check);
  $('#wishlist-nav').addEventListener('click',check);
  document.addEventListener('visibilitychange',check);
  window.setInterval(check,60000);
})();
