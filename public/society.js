// A ranking entry is one pour at one event. Repeated names never combine scores.
function societyReport({events,pours,tastings,wishes=[],members}){
  const flights=new Map(events.map(event=>[event.id,{event,people:new Set(),sum:0,count:0}]));
  const ballots=new Map(pours.map(p=>[p.id,new Map()]));
  for(const t of tastings)ballots.get(t.event_pour_id)?.set(t.member_id,t.score);
  const people=new Set(),ranked=[];
  for(const p of pours){
    const votes=ballots.get(p.id),flight=flights.get(p.event_id);
    if(!flight||!votes.size)continue;
    let sum=0;
    for(const [member,score] of votes){
      people.add(member);flight.people.add(member);sum+=score;
    }
    flight.sum+=sum;flight.count+=votes.size;
    if(votes.size>=2)ranked.push({id:p.id,event:flight.event,name:resultName(p),count:votes.size,avg:sum/votes.size});
  }
  ranked.sort((a,b)=>b.avg-a.avg||b.count-a.count||a.name.localeCompare(b.name));
  const history=[...flights.values()].filter(f=>f.count).map(f=>({...f,avg:f.sum/f.count}))
    .sort((a,b)=>b.event.event_date.localeCompare(a.event.event_date)||b.event.id-a.event.id);
  const picks=new Map(),names=new Map(members.map(m=>[m.id,m.name]));
  for(const w of wishes){
    const key=wishKey(w);
    if(!picks.has(key))picks.set(key,{id:w.id,name:[w.name,w.release].filter(Boolean).join(' · '),by:new Map()});
    picks.get(key).by.set(w.member_id,names.get(w.member_id)||'Former member');
  }
  const wanted=[...picks.values()].sort((a,b)=>b.by.size-a.by.size||a.name.localeCompare(b.name));
  return {ranked,history,wanted,tasters:people.size};
}

function societyCard({ranked,history,wanted,tasters},preview){
  const plural=(n,unit)=>n+' '+unit+(n===1?'':'s');
  const first=ranked[0],tied=ranked.filter(r=>r.avg===first.avg);
  const title=!first?'Society snapshot':ranked.length===1?'First shared score':tied.length>1?'Tied for first':'Highest rated pour';
  const headline=!first?plural(history.length,'scored flight'):tied.length>1?plural(tied.length,'pour')+' tied':escape(first.name);
  const caption=first&&tied.length===1?escape(first.event.name)+' · '+plural(first.count,'member'):plural(tasters,'taster')+' · '+plural(wanted.length,'wishlist bottle');
  const dial=first?`<div class="recap-dial"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46" pathLength="100" stroke-dasharray=".55 1.45"/><circle cx="50" cy="50" r="39" pathLength="10" stroke-dasharray="${first.avg} 10"/></svg><strong>${first.avg.toFixed(1)}</strong><small>of 10</small></div>`:'';
  function link(row,html){
    return preview?'<div class="society-row">'+html+'</div>':
      '<button type="button" class="society-row" data-report-event="'+row.event.id+'"'+(row.id?' data-report-pour="'+row.id+'"':'')+'>'+html+'</button>';
  }
  function shortList(items,render){
    return items.slice(0,3).map(render).join('')+(items.length>3?
      '<details><summary>Show '+(items.length-3)+' more</summary>'+items.slice(3).map(render).join('')+'</details>':'');
  }
  const pours=shortList(ranked,r=>link(r,`<span>${escape(r.name)}<small>${escape(r.event.name)} · ${plural(r.count,'score')}</small></span><b>${r.avg.toFixed(1)}/10</b>`));
  const chart=history.slice(0,5).map(f=>link(f,`<span>${escape(f.event.name)}<small>${escape(f.event.event_date)} · ${plural(f.people.size,'taster')} · ${plural(f.count,'score')}</small></span>
    <b>${f.avg.toFixed(1)}/10</b><svg viewBox="0 0 100 5" preserveAspectRatio="none" aria-hidden="true">
    <rect width="100" height="5" fill="#e8dbc9"/><rect class="palate-bar" width="${f.avg*10}" height="5" fill="#ac592c"/></svg>`)).join('');
  const wishes=shortList(wanted,w=>`<details class="society-pick"><summary><span>${escape(w.name)}</span><b>${plural(w.by.size,'member')}</b></summary>
    <p>${[...w.by.values()].map(escape).join(' · ')}</p>
    ${preview?'':'<button type="button" class="secondary" data-report-wish="'+w.id+'">View wishlist pick →</button>'}</details>`);
  return `<div class="recap"><div class="recap-top"><div><span class="eyebrow">${title}</span><h3>${headline}</h3><p>${caption}</p></div>${dial}</div></div>
    <section><h3>Group favorites</h3><p>Each pour needs scores from at least two members. Repeat pours stay separate by flight.</p>${pours}</section>
    <section><h3>Recent flights</h3><p>${chart?'Average of all scores in each flight, newest first.':'Your first flight will appear here once someone scores a pour.'}</p>${chart}</section>
    <section id="society-wanted"><h3>Most wanted</h3><p>${wishes?'Open a bottle to see who picked it.':'Add a bottle to the wishlist to start the list.'}</p>${wishes}</section>`;
}

function sampleSociety(){
  const members=['Alex','Morgan','Jamie'].map((name,i)=>({name,id:i+1}));
  const events=['Autumn pours','Rye night','Winter flight'].map((name,i)=>({name,id:i+1,event_date:'2026-'+(10+i)+'-12'}));
  const pours=['Copper Lane Rye','Hearthside Rye','Orchard Hill Bourbon','Maple Street Reserve']
    .map((whiskey_name,i)=>({id:i+1,event_id:Math.min(i+1,3),whiskey_name}));
  const tastings=[[7,8,7.5],[8,8,8],[9,9,9.5],[8,8.5,9]].flatMap((scores,i)=>scores.map((score,j)=>({event_pour_id:i+1,member_id:j+1,score})));
  const wishes=pours.slice(0,3).flatMap((p,i)=>members.slice(i).map(m=>({member_id:m.id,name:p.whiskey_name,release:''})));
  return {events,members,pours,tastings,wishes};
}

(()=>{
  const dialog=$('#society-dialog'),body=$('#society-body'),sample=$('#society-preview');
  const allowPreview=['localhost','127.0.0.1','[::1]','fifth-barrel-testing-o606.onrender.com'].includes(location.hostname);
  let preview=false,fromWishes=false;
  function draw(){
    const report=societyReport(preview?sampleSociety():state);
    $('#society-title').textContent=preview?'Sample insights':'Society insights';
    if(allowPreview){
      sample.hidden=!preview&&report.ranked.length>0&&report.wanted.length>0;
      sample.textContent=preview?'Sample data · Exit preview':'Preview with sample data';
    }
    body.innerHTML=societyCard(report,preview);
    dialog.scrollTop=0;
    if(fromWishes&&report.wanted.length)$('#society-wanted').scrollIntoView({block:'start'});
  }
  function open(wishes){
    preview=false;fromWishes=wishes;
    dialog.showModal();draw();
  }
  $('#home-insights').onclick=()=>open(false);
  $('#wish-insights').onclick=()=>open(true);
  if(allowPreview)sample.onclick=()=>{preview=!preview;fromWishes=false;draw();};
  else sample.remove();
  body.onclick=e=>{
    if(preview)return;
    const action=e.target.closest('button');
    if(!action)return;
    const {reportEvent,reportPour,reportWish}=action.dataset;
    if(reportEvent){
      dialog.close();openFlight(Number(reportEvent));showPanel('results');
      const target=reportPour&&$('#results-panel [data-expand="pour-'+reportPour+'"]');
      if(target){
        target.open=true;
        target.querySelector('summary').focus({preventScroll:true});
        target.scrollIntoView({block:'center'});
      }
    }else if(reportWish){
      dialog.close();$('#wish-filter').value='';$('#wish-search').value='';
      navigate('wishlist');renderWishes();
      const target=$('#wishes [data-wish-group="'+reportWish+'"]');
      target?.focus({preventScroll:true});target?.scrollIntoView({block:'center'});
    }
  };
  dialog.addEventListener('close',()=>{if(!dialog.open)body.replaceChildren();});
})();
