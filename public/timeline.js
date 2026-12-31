// A name alone cannot distinguish different bottles of the same release.
function bottleHistory(source,id){
  const pours=new Map(source.pours.map(p=>[p.id,p]));
  const events=new Map(source.events.map(e=>[e.id,e]));
  const visits=[];
  for(const note of source.tastings){
    const pour=pours.get(note.event_pour_id);
    if(note.event_pour_id!=null&&(!pour?.revealed||pour.bottle_id!==id))continue;
    if(!pour&&note.bottle_id!==id)continue;
    visits.push({note,event:events.get(pour?.event_id),blind:!!pour?.blind_label});
  }
  return visits.sort((a,b)=>b.note.tasted_on.localeCompare(a.note.tasted_on)||b.note.id-a.note.id);
}

function renderBottleHistory(bottle){
  const panel=$('#bottle-history');
  const all=bottleHistory(state,bottle.id);
  const mine=all.filter(v=>v.note.member_id===currentUser.member_id);
  let personal=mine.length>0,limit=4;
  const day=d=>new Date(d+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
  function entry({note:n,event,blind}){
    const text=n.notes||n.nose_notes||n.palate_notes||n.finish_notes||n.mouthfeel_notes||
      Object.values(n.flavors||{}).flatMap(f=>Object.keys(f)).join(', ');
    const context=[personal?'':owner(n.member_id),event?.name||'Journal',blind?'Blind reveal':'',event?.archived?'Archived':''].filter(Boolean);
    return `<li><button type="button" data-history-note="${n.id}">
      <span><time datetime="${escape(n.tasted_on)}">${day(n.tasted_on)}</time>
      <small>${escape(context.join(' · '))}</small>
      ${text?'<span class="history-impression">'+escape(text)+'</span>':''}</span>
      <b>${n.score}/10 <span aria-hidden="true">›</span></b></button></li>`;
  }
  function draw(){
    const list=personal?mine:all;
    const trend=personal&&mine.length>1?
      `First score ${mine.at(-1).note.score} → Latest ${mine[0].note.score} / 10`:
      list.length?(personal?'Your score '+mine[0].note.score:'Average '+meanScore(list.map(v=>v.note)))+' / 10':'';
    panel.innerHTML=`<div class="history-heading"><h3>Tasting timeline</h3>
      ${trend?'<p>'+trend+'</p>':''}</div>
      ${all.length?`<div class="history-switch" role="group" aria-label="Timeline filter">
        <button type="button" data-mine="yes" aria-pressed="${personal}">Mine (${mine.length})</button>
        <button type="button" data-mine="no" aria-pressed="${!personal}">Everyone (${all.length})</button>
      </div>`:''}
      ${list.length?`<ol>${list.slice(0,limit).map(entry).join('')}</ol>`:
      '<p class="help">'+(all.length?'You haven’t logged this bottle yet.':'No tastings linked yet. Select this cabinet bottle when adding or revealing a pour.')+'</p>'}
      ${list.length>limit?'<button type="button" class="secondary" id="history-more">Show earlier tastings</button>':''}
      <button type="button" class="primary" id="log-bottle">＋ Log a tasting</button>
      <small class="history-help">Saves to the society journal without changing inventory.</small>`;
  }
  panel.onclick=e=>{
    const b=e.target.closest('button');
    if(!b)return;
    if(b.dataset.mine){
      personal=b.dataset.mine==='yes';limit=4;draw();
      panel.querySelector('[aria-pressed="true"]').focus({preventScroll:true});
    }else if(b.id==='history-more'){
      const start=limit;limit+=8;draw();
      panel.querySelectorAll('[data-history-note]')[start].focus();
    }else if(b.id==='log-bottle'){
      taste(null,null,{bottle_id:bottle.id,whiskey_name:bottle.name,distillery:bottle.distillery,
        release:[bottle.release,bottle.year].filter(Boolean).join(' · '),proof:bottle.proof});
    }else if(b.dataset.historyNote){
      const id=Number(b.dataset.historyNote);
      $('#detail-dialog').close();
      navigate('events');
      $('#journal-search').value='';
      $('#taster-filter').value=personal?String(currentUser.member_id):'';
      showPanel('journal');
      restoreNote(id);
      const card=$('#tasting-history [data-note="'+id+'"]');
      if(card){card.tabIndex=-1;card.focus({preventScroll:true});}
    }
  };
  draw();
}
