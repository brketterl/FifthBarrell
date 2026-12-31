(()=>{
  const tv=$('#tv'),stage=$('#tv-stage'),status=$('#tv-status'),toggle=$('#guest-toggle');
  const link=(source,id)=>source.guestLinks?.find(l=>l.event_id===Number(id)&&l.expires>Date.now());
  let active=null;
  function controls(progress,sample){
    const event=progress?.event;
    const host=event&&(event.host_member_id===currentUser.member_id||currentUser.role==='admin');
    $('#guest-controls').hidden=!!(sample||!host||event?.ended);
    const enabled=link(state,event?.id);
    toggle.textContent=enabled?'Turn off guests':'Allow guests';
    $('#guest-help').textContent=enabled?'Guest QR active until '+new Date(enabled.expires).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})+'. Open Display mode to share it.':'Display QR is for members only.';
  }
  window.flightDisplay={controls};
  toggle.onclick=async()=>{
    const id=selectedEventId,on=link(state,id);
    if(!confirm(on?'Close guest access now? Saved scores and notes stay in the flight.':
      'Anyone with this QR link can join this flight and submit scores for up to six hours. Guest scores count toward results. Allow guests?'))return;
    toggle.disabled=true;
    try{await api('events/'+id+'/guests',on?'DELETE':'PUT',{});await refresh();}
    catch(error){toast(error.message);}finally{toggle.disabled=false;}
  };

  function codeMarkup(url){
    const qr=qrcode(0,'M');qr.addData(url);qr.make();
    const n=qr.getModuleCount();
    let path='';
    for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))path+='M'+x+' '+y+'h1v1h-1z';
    return `<svg id="tv-qr" viewBox="-4 -4 ${n+8} ${n+8}" shape-rendering="crispEdges" aria-label="Scan to join this flight" role="img"><path fill="#171119" d="${path}"/></svg>`;
  }
  function winner(source,id){
    const table=blindStandings(source,id,null);
    return table?.complete&&table.leaders.length?table.leaders.map(row=>row.name):[];
  }
  function render(a){
    if(a!==active||a.playing)return;
    const p=flightProgress(a.source,a.id,null);
    if(!p){stage.innerHTML='<h2>Flight no longer available</h2>';return;}
    const {event,done,total,skipped,finished,people,pours}=p;
    const guest=link(a.source,event.id),leaders=winner(a.source,a.id);
    const percent=total?Math.floor(100*done/total):0;
    const url=location.origin+(guest?'/guest#'+guest.code:'/#flight='+event.id);
    const join=event.ended||a.sample?'<svg aria-hidden="true" class="tv-glass" viewBox="0 0 300 310"><use href="#rocks"/></svg>':
      (typeof qrcode==='function'?codeMarkup(url):'')+'<strong>'+(guest?'Scan to join as a guest':'Scan to join')+'</strong><small>'+(guest?'Guests & members':'Member sign-in required')+'</small>';
    function page(rows,size,title,format,empty){
      const pages=Math.max(1,Math.ceil(rows.length/size)),i=a.page%pages;
      return '<section><h3>'+title+(pages>1?' · '+(i+1)+' / '+pages:'')+'</h3>'+
        (rows.slice(i*size,i*size+size).map(format).join('')||'<p>'+empty+'</p>')+'</section>';
    }
    const row=(name,count,max)=>`<div class="tv-row"><span>${escape(name)}</span><b>${max&&count===max?'✓':count+' / '+max}</b><progress value="${count}" max="${max||1}"></progress></div>`;
    const banner=leaders.length?'<div class="tv-winner"><small>'+(leaders.length>1?'Tied for first':'Flight winner')+'</small><strong>'+leaders.map(escape).join(' &amp; ')+'</strong></div>':'';
    const html=`<div class="tv-layout"><div class="tv-main">
      <div class="tv-headline"><div><div class="tv-kicker">${event.ended?'Flight ended':p.complete?'Everyone finished':event.blind_mode?'Blind tasting':'Open tasting'}</div>
      <h1>${escape(event.name)}</h1><p>${finished} of ${people.length} finished · ${done-skipped} scored${skipped?' · '+skipped+' skipped':''}</p></div>
      <div class="tv-dial"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="44" pathLength="100" stroke-dasharray=".6 1.4"/><circle cx="50" cy="50" r="38" pathLength="100" stroke-dasharray="${percent} 100"/></svg>${percent}%</div></div>
      ${banner}
      <div class="tv-columns">
      ${page(people,6,'At the table',m=>row(m.name,m.done,pours.length),'Waiting for tasters')}
      ${page(pours,6,'By pour',b=>row(b.name,b.done.size,people.length),'Waiting for pours')}
      </div></div><aside>${join}</aside></div>`;
    if(a.html!==html){stage.innerHTML=html;a.html=html;}
    a.rotates=people.length>6||pours.length>6;
  }
  function reveal(a,pours){
    a.playing=true;a.html=null;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    let count=reduced?0:3;
    const show=()=>{
      if(a!==active)return;
      const countdown=count>0;
      const leaders=winner(a.source,a.id);
      stage.innerHTML='<div class="tv-show"><div class="tv-kicker">'+(countdown?'The blind reveal':'Revealed')+'</div>'+
        (countdown?'<div class="unveil-count">'+count--+'</div>':
          '<svg class="tv-glass" viewBox="0 0 300 310" aria-hidden="true"><use href="#rocks"/></svg>'+
          pours.map(p=>'<div class="tv-name"><small>'+escape(p.blind_label)+'</small><h2>'+escape(p.whiskey_name)+'</h2></div>').join('')+
          (leaders.length?'<div class="tv-winner"><small>'+(leaders.length>1?'Tied for first':'Flight winner')+'</small><strong>'+leaders.map(escape).join(' &amp; ')+'</strong></div>':''))+'</div>';
      tv.scrollTop=0;
      a.timer=setTimeout(countdown?show:()=>{a.playing=false;render(a);poll(a);},countdown?1000:6500);
    };show();
  }
  async function poll(a){
    if(active!==a||a.sample||a.busy||a.playing||document.hidden)return;
    a.busy=true;
    const controller=new AbortController();
    a.controller=controller;
    const timeout=setTimeout(()=>controller.abort(),10000);
    try{
      const response=await fetch('/api/state?since='+encodeURIComponent(a.source.revision)+'&account='+currentUser.id,{signal:controller.signal});
      if(active!==a)return;
      if([401,403].includes(response.status)){
        status.textContent='Sign in again';stage.innerHTML='';a.rotates=false;clearInterval(a.tick);return;
      }
      if(!response.ok)throw Error();
      const data=await response.json();
      if(active!==a)return;
      status.textContent='Live';
      if(data.unchanged){render(a);return;}
      const changed=newlyRevealed(a.source,data,a.id);
      a.source=data;
      if(changed.length)reveal(a,changed);else render(a);
    }catch{if(active===a)status.textContent='Connection lost · Retrying';}
    finally{clearTimeout(timeout);a.busy=false;}
  }
  $('#open-display').onclick=()=>{
    const a=active={sample:!!liveExample,id:liveExample?'1':selectedEventId,source:liveExample?makeLiveExample():state,page:0};
    $('#tv-demo').hidden=!a.sample;
    $('#tv-demo').textContent='Play sample';
    status.textContent=a.sample?'Sample flight':'Connecting…';
    $('#tv-full').hidden=!document.fullscreenEnabled;
    render(a);tv.showModal();tv.scrollTop=0;
    a.tick=setInterval(()=>poll(a),3000);
    a.rotate=setInterval(()=>{if(a.rotates&&!a.playing){a.page++;render(a);}},9000);
    poll(a);
  };
  $('#tv-demo').onclick=()=>{
    const a=active;
    clearTimeout(a.timer);a.playing=false;a.source=makeLiveExample();render(a);
    $('#tv-demo').textContent='Restart sample';
    function step(){
      if(active!==a)return;
      const p=flightProgress(a.source,1,null),next=p.pours.find(b=>b.done.size<p.people.length);
      if(next){
        a.source.tastings.push({event_pour_id:next.id,member_id:p.people.find(m=>!next.done.has(m.id)).id});
        render(a);a.timer=setTimeout(step,900);return;
      }
      a.source.pours.forEach((b,i)=>Object.assign(b,{revealed:1,whiskey_name:['Copper Ridge','Ember Creek','Orchard Reserve'][i]}));
      a.source.tastings.forEach(t=>t.score=[7,9,8][t.event_pour_id-1]);
      reveal(a,a.source.pours);
    }
    step();
  };
  // Fullscreen the document: a modal dialog itself cannot enter fullscreen.
  $('#tv-full').onclick=async()=>{
    try{
      if(document.fullscreenElement)await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    }catch{$('#tv-full').hidden=true;}
  };
  document.addEventListener('fullscreenchange',()=>{$('#tv-full').textContent=document.fullscreenElement?'Windowed':'Full screen';});
  document.addEventListener('visibilitychange',()=>{if(active)poll(active);});
  $('#tv-exit').onclick=()=>tv.close();
  tv.onclose=()=>{
    const a=active;active=null;
    clearInterval(a.tick);clearInterval(a.rotate);clearTimeout(a.timer);a.controller?.abort();
    stage.innerHTML='';
    if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});
    if(!a.sample)refresh().catch(()=>toast('Refresh the flight to reconnect.'));
  };
})();
