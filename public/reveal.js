// Only published identities enter the presentation. Rank unrounded means and preserve ties.
function blindStandings(source,eventId,viewer){
  const event=source.events.find(e=>String(e.id)===String(eventId));
  if(!event?.blind_mode)return null;
  const pours=source.pours.filter(p=>p.event_id===event.id);
  if(!pours.length||pours.some(p=>!p.revealed))return null;
  const rows=pours.map(p=>{
    const scores=source.tastings.filter(t=>t.event_pour_id===p.id);
    const average=scores.length?scores.reduce((sum,t)=>sum+t.score,0)/scores.length:null;
    return {name:resultName(p),count:scores.length,average,mine:scores.find(t=>t.member_id===viewer)?.score};
  });
  const ranked=rows.filter(r=>r.count>=2);
  const personal=rows.filter(r=>r.mine!=null);
  for(const row of rows){
    if(row.count>=2&&ranked.length>=2)row.rank=1+ranked.filter(r=>r.average>row.average).length;
    if(row.mine!=null&&personal.length>=2)row.myRank=1+personal.filter(r=>r.mine>row.mine).length;
  }
  rows.sort((a,b)=>(a.rank??Infinity)-(b.rank??Infinity));
  return {event,rows,leaders:rows.filter(r=>r.rank===1),complete:flightProgress(source,event.id,viewer).complete};
}
function standingsMarkup(table){
  if(!table)return '';
  const {rows,leaders,complete}=table;
  const heading=complete&&leaders.length?(leaders.length>1?'Tied for first':'Flight winner'):'Blind flight standings';
  return `<section class="blind-ranks"><span class="eyebrow">${heading}</span>
    ${complete&&leaders.length?'<h3>'+leaders.map(r=>escape(r.name)).join(' &amp; ')+'</h3>':''}
    <p class="help">${!complete?'Scoring is still open. ':''}Society ranks need two pours with at least two scores each.</p>
    <table><thead><tr><th>Pour</th><th>Society</th><th>You</th></tr></thead><tbody>
    ${rows.map(r=>'<tr><th scope="row">'+escape(r.name)+'</th>'+[ [r.rank,r.average],[r.myRank,r.mine] ].map(([rank,value])=>'<td>'+(rank?'#'+rank:'—')+'<small>'+(value==null?'No score':value.toFixed(1)+'/10')+'</small></td>').join('')+'</tr>').join('')}
    </tbody></table>
    ${complete&&leaders.length?'<button type="button" class="secondary" data-share-flight>Share results card</button><small>Includes flight name, bottles and group averages only.</small>':''}
  </section>`;
}
function newlyRevealed(previous,next,eventId){
  const hidden=new Set(previous.pours.filter(p=>String(p.event_id)===String(eventId)&&p.blind_label&&!p.revealed).map(p=>p.id));
  return next.pours.filter(p=>hidden.has(p.id)&&String(p.event_id)===String(eventId)&&p.revealed);
}
function presentReveal(pours,source=state,viewer=currentUser.member_id,sample=false){
  if(!pours.length||pours.some(p=>!p.revealed||!p.blind_label))return;
  const dialog=$('#unveil'),body=$('#unveil-body'),action=$('#unveil-action');
  if(dialog.open)return;
  const table=blindStandings(source,pours[0].event_id,viewer);
  let timer,count=3;
  const title=pours.map(p=>p.blind_label).join(' · ');
  function finish(){
    clearTimeout(timer);
    body.innerHTML='<svg aria-hidden="true" class="unveil-glass" viewBox="0 0 300 310"><use href="#rocks"/></svg>'+
      pours.map(p=>'<div class="unveil-name"><span class="eyebrow">'+escape(p.blind_label)+'</span><h2>'+escape(p.whiskey_name)+'</h2><p>'+
        escape([p.distillery,p.release,p.proof!=null?p.proof+' proof':''].filter(Boolean).join(' · '))+'</p></div>').join('')+
      (table?.complete&&table.leaders.length?'<div class="unveil-winner"><span class="eyebrow">'+(table.leaders.length>1?'Tied for first':'Flight winner')+'</span><strong>'+table.leaders.map(r=>escape(r.name)).join(' &amp; ')+'</strong></div>':'');
    action.textContent=table&&!sample?'See standings':'Done';
    action.onclick=()=>{dialog.close();if(table&&!sample)showPanel('results');};
  }
  function beat(){
    if(!count)return finish();
    body.innerHTML='<p>'+escape(title)+'</p><div class="unveil-count">'+count--+'</div>';
    timer=setTimeout(beat,1000);
  }
  $('#unveil-title').textContent=sample?'Sample reveal':'The blind reveal';
  dialog.onclose=()=>{clearTimeout(timer);body.innerHTML='';action.onclick=null;};
  action.textContent='Skip countdown';action.onclick=finish;
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)finish();else beat();
  dialog.showModal();dialog.scrollTop=0;
}
// Export an explicit allowlist. Neither the canvas nor the share payload receives member data.
function podiumCard(table){
  if(!table?.complete||!table.leaders.length)return null;
  return {name:table.event.name,rows:table.rows.filter(r=>r.rank<=3).map(r=>({rank:r.rank,name:r.name,score:r.average.toFixed(1)}))};
}
async function shareFlight(card){
  if(!card)return;
  const canvas=document.createElement('canvas');
  canvas.width=1080;canvas.height=520+Math.min(card.rows.length,8)*146;
  const ctx=canvas.getContext('2d'),gold='#ffce87',cream='#fff4df';
  const wash=ctx.createLinearGradient(0,0,1080,canvas.height);
  wash.addColorStop(0,'#211822');wash.addColorStop(.65,'#4a2332');wash.addColorStop(1,'#8a4123');
  ctx.fillStyle=wash;ctx.fillRect(0,0,1080,canvas.height);
  ctx.strokeStyle=gold;ctx.lineWidth=2;ctx.strokeRect(34,34,1012,canvas.height-68);
  const line=(value,x,y,font,width,color=cream)=>{
    ctx.fillStyle=color;ctx.font=font;
    let label=String(value);
    if(ctx.measureText(label).width>width){
      const letters=Array.from(label);
      while(letters.length&&ctx.measureText(letters.join('')+'…').width>width)letters.pop();
      label=letters.join('')+'…';
    }
    ctx.fillText(label,x,y);
  };
  line('F I F T H   B A R R E L    /    S O C I E T Y',88,128,'bold 29px sans-serif',920,gold);
  line(card.name,88,246,'76px Georgia',900);
  line('BLIND FLIGHT     •     SOCIETY PODIUM',88,331,'bold 30px sans-serif',900,gold);
  card.rows.slice(0,8).forEach((r,i)=>{
    const y=454+i*146;
    line('#'+r.rank,86,y,'44px Georgia',92,gold);
    line(r.name,196,y,'46px Georgia',644);
    line(r.score,866,y,'bold 48px Georgia',148,gold);
  });
  line((card.rows.length>8?'First 8 of '+card.rows.length+' podium pours   ·   ':'')+'Group averages out of 10',88,canvas.height-98,'32px sans-serif',900);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  if(!blob)throw Error('Image unavailable');
  const file=new File([blob],'fifth-barrel-podium.png',{type:'image/png'});
  if(navigator.share&&navigator.canShare?.({files:[file]})){
    try{await navigator.share({files:[file]});return;}catch(error){if(error.name==='AbortError')return;}
  }
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=file.name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
