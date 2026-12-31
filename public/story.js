(()=>{
  const dialog=$('#story'),status=$('#story-status'),body=$('#story-body'),actions=$('#story-actions');
  let request=0,shareText='',flight;
  function button(id,pours){
    if(pours.some(p=>!p.revealed)||!flightProgress(state,id,currentUser.member_id)?.complete)return '';
    return `<button type="button" class="open-story" aria-haspopup="dialog" data-story="${Number(id)}">
    <svg viewBox="0 0 48 48" width="45" height="45" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
    <circle cx="24" cy="24" r="21" stroke-dasharray="1 3"/><path d="M24 7Q24 24 9 24Q24 24 24 41Q24 24 39 24Q24 24 24 7Z" fill="currentColor"/><path d="M34 8v10m-5-5h10"/></svg>
    <span><strong>Tasting night recap</strong><small>AI uses group stats and shared flavor tags only</small></span><span aria-hidden="true">→</span></button>`;
  }
  window.flightStory={button};
  function personal(id){
    const rows=state.pours.filter(p=>p.event_id===id).map(p=>{
      const scores=state.tastings.filter(t=>t.event_pour_id===p.id);
      const mine=scores.find(t=>t.member_id===currentUser.member_id)?.score;
      const others=scores.filter(t=>t.member_id!==currentUser.member_id);
      const average=others.length?others.reduce((sum,t)=>sum+t.score,0)/others.length:null;
      return {name:resultName(p),mine,average};
    }).filter(r=>r.mine!=null).sort((a,b)=>b.mine-a.mine);
    if(!rows.length)return '';
    const first=rows[0],tied=rows.filter(r=>r.mine===first.mine);
    if(tied.length>1)return 'You gave '+tied.length+' pours your top score of '+first.mine+'/10.';
    return (rows.length>1?'Your favorite was ':'You rated ')+first.name+' at '+first.mine+'/10.'+
      (first.average!=null?' Other tasters averaged '+first.average.toFixed(1)+'/10.':'');
  }
  async function open(event){
    flight=event;
    const ticket=++request;
    shareText='';body.hidden=true;actions.hidden=true;$('#story-retry').hidden=true;
    $('#story-title').textContent=event.name;
    const date=new Date(event.event_date+'T12:00:00').toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric'});
    $('#story-date').textContent=date;
    status.textContent='Putting the evening together…';
    dialog.setAttribute('aria-busy','true');
    if(!dialog.open)dialog.showModal();
    dialog.scrollTop=0;
    try{
      const data=await api('story/'+event.id,'POST',{});
      if(ticket!==request||!dialog.open)return;
      const count=(n,name)=>n+' '+name+(n===1?'':'s');
      const stats=[count(data.tasters,'taster'),count(data.pours,'rated pour'),count(data.ratings,'score')].join(' · ');
      $('#story-date').textContent=date+' · '+stats;
      status.textContent=data.mode==='ai'?'AI-edited recap':data.mode==='solo'?'Personal recap · Created locally':'Recap from saved scores · AI unavailable';
      $('#story-copy').textContent=data.story;
      $('#story-question').textContent=data.question;
      const mine=personal(event.id);
      $('#story-personal').hidden=!mine;
      $('#story-personal p').textContent=mine;
      shareText=[event.name+' · Fifth Barrel Society',date+' · '+stats,data.story,data.question].join('\n\n');
      $('#story-help').textContent='Shares the event name, date, group story and question. Your comparison stays here.';
      body.hidden=false;actions.hidden=false;
    }catch(err){
      if(ticket!==request)return;
      status.textContent=err.message||'Unable to load this recap.';
      $('#story-retry').hidden=false;
    }finally{if(ticket===request)dialog.removeAttribute('aria-busy');}
  }
  $('#results-panel').addEventListener('click',ev=>{
    const b=ev.target.closest('[data-story]');
    if(!b)return;
    const event=state.events.find(e=>e.id===Number(b.dataset.story));
    if(event)open(event);
  });
  dialog.onclose=()=>{request++;shareText='';dialog.removeAttribute('aria-busy');};
  $('#story-retry').onclick=()=>open(flight);
  $('#story-share').onclick=async()=>{
    if(!shareText)return;
    try{
      if(navigator.share)return await navigator.share({text:shareText});
      await navigator.clipboard.writeText(shareText);
      $('#story-help').textContent='Group recap copied.';
    }catch(error){if(error.name!=='AbortError'&&shareText)prompt('Copy the group recap',shareText);}
  };
})();
