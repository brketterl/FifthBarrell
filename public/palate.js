// Interpret recorded attributes only. A flavor's intensity is distinct from enjoyment.
function palateStyle(pour,tasting){
  const category=pour?.category||'';
  const label=[tasting.whiskey_name,pour?.label,pour?.expression].filter(Boolean).join(' ');
  const styles=[
    [/\brye\b/i,'Rye'],[/\bbourbon\b/i,'Bourbon'],[/\bscotch\b/i,'Scotch'],
    [/\birish\b/i,'Irish whiskey'],[/\bsingle malt\b/i,'Single malt'],
    [/\bcanadian\b/i,'Canadian whisky'],[/\btennessee whiske?y\b/i,'Tennessee whiskey'],
    [/\bwheat whiske?y\b/i,'Wheat whiskey'],[/\bblended whiske?y\b/i,'Blended whiskey']
  ];
  for(const source of [category,label]){
    const hits=styles.filter(([pattern])=>pattern.test(source));
    if(hits.length===1)return hits[0][1];
    if(hits.length>1){
      if(/\bhigh[- ]rye bourbon\b/i.test(source))return 'Bourbon';
      if(/\bsingle malt scotch\b/i.test(source))return 'Scotch';
      return '';
    }
  }
  return '';
}

function palateData(tastings,pours,memberId,highOnly){
  const lookup=new Map(pours.map(p=>[p.id,p]));
  const entries=[],flavors=new Map(),styles=new Map(),proofs=[];
  const count=(map,key,entry)=>{
    if(!map.has(key))map.set(key,[]);
    map.get(key).push(entry);
  };
  for(const t of tastings){
    if(t.member_id!==memberId||highOnly&&t.score<8)continue;
    const pour=lookup.get(t.event_pour_id);
    const blind=pour&&pour.blind_label&&!pour.revealed;
    const name=blind?pour.blind_label:[t.whiskey_name,t.release].filter(Boolean).join(' · ');
    const entry={name,score:t.score,date:t.tasted_on};
    entries.push(entry);
    if(!blind){
      if(Number.isFinite(t.proof)&&t.proof>0)proofs.push(t.proof);
      const style=palateStyle(pour,t);
      if(style)count(styles,style,entry);
    }
    const tags=new Set();
    const terms=[t.notes,t.nose_notes,t.palate_notes,t.finish_notes,t.mouthfeel_notes].filter(Boolean).join(',');
    for(const part of terms.split(/[,;\n]/)){
      const word=words.find(w=>w.toLowerCase()===part.trim().toLowerCase());
      if(word)tags.add(word);
    }
    for(const stage of Object.values(t.flavors||{})){
      for(const [tag,value] of Object.entries(stage)){
        if(value>=3)tags.add(tag==='Sweetness'?'Sweet':tag);
      }
    }
    for(const tag of tags)count(flavors,tag,entry);
  }
  const rank=map=>Array.from(map,([label,samples])=>({label,samples,average:samples.reduce((sum,t)=>sum+t.score,0)/samples.length}));
  const frequency=(a,b)=>b.samples.length-a.samples.length||a.label.localeCompare(b.label);
  entries.sort((a,b)=>b.score-a.score);
  return {entries,proofs:proofs.sort((a,b)=>a-b),flavors:rank(flavors).sort(frequency),
    styles:rank(styles).sort((a,b)=>b.average-a.average||frequency(a,b))};
}

function palateRows(items,total,style=false){
  return items.map(({label,samples,average})=>{
    const n=samples.length;
    const value=style?average.toFixed(1)+'/10':n+' of '+total;
    const fraction=style?average/10:n/total;
    return `<details class="palate-row"><summary><span>${escape(label)}${style?'<small> · '+n+(n===1?' tasting':' tastings')+'</small>':''}</span>
      <b>${value}</b><svg viewBox="0 0 100 5" preserveAspectRatio="none" aria-hidden="true">
      <rect width="100" height="5" fill="#e9decf"/><rect class="palate-bar" width="${100*fraction}" height="5" fill="${style?'#723648':'#b96b32'}"/></svg></summary>
      ${palateSamples(samples)}</details>`;
  }).join('');
}
function palateSamples(entries){
  return '<ul>'+entries.map(t=>'<li><span>'+escape(t.name)+'<small>'+escape(t.date)+'</small></span><b>'+t.score+'/10</b></li>').join('')+'</ul>';
}
function palateCard({entries,proofs,flavors,styles},highOnly,sample=false){
  const n=entries.length;
  if(!n)return highOnly?'<p>No scores of 8 or higher yet. Choose All scores to see your history.</p>':
    '<div class="recap"><span class="eyebrow">Your first pour</span><h3>Start with a score.</h3><p>Rate a pour in Tastings. Add a quick note like Oak or Vanilla to see it here.</p></div>';
  const top=entries.filter(t=>t.score===entries[0].score);
  const low=proofs[0],high=proofs[proofs.length-1];
  const strength=proofs.length?(low===high?low:low+'–'+high)+' proof':'No proof recorded';
  const heading=top.length===1?escape(top[0].name):top.length+' pours tied';
  const tagged=styles.reduce((sum,s)=>sum+s.samples.length,0);
  return `<div class="recap">
    <div class="recap-top"><div><span class="eyebrow">${n===1?'Your score':'Highest score'}</span>
    <h3>${heading}</h3><p>${n} ${n===1?'tasting':'tastings'} · ${meanScore(entries)}/10 average</p></div>
    <div class="recap-dial"><svg viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="46" pathLength="100" stroke-dasharray=".55 1.45"/>
    <circle cx="50" cy="50" r="39" pathLength="10" stroke-dasharray="${top[0].score} 10"/></svg>
    <strong>${top[0].score}</strong><small>of 10</small></div></div>
    ${top.length>1?'<details><summary>See tied pours</summary>'+palateSamples(top)+'</details>':''}
    <dl><div><dt>Strength</dt><dd>${strength}${proofs.length&&proofs.length<n?' · '+proofs.length+' of '+n:''}</dd></div></dl>
  </div>
  <div class="pick-panel">
    <button type="button" class="primary" id="find-picks" aria-describedby="pick-status">${sample?'Preview sample picks':'✦ Find my next bottle'}</button>
    <p role="status" id="pick-status">${sample?'See an example without sending data.':'Uses up to 24 recent tastings across all scores. Sends scores, proof, style, recognized flavor terms and matched catalog names to OpenAI. Charges may apply.'}</p>
    <div id="palate-picks"></div>
  </div>
  <section><h3>What you noticed</h3>
    ${flavors.length?'<p>Tap a note to see which pours had it.</p>'+palateRows(flavors.slice(0,4),n)+
      (flavors.length>4?'<details><summary>More notes ('+(flavors.length-4)+')</summary>'+palateRows(flavors.slice(4),n)+'</details>':''):
      '<p>Choose quick notes or rate flavor intensity during a tasting to see patterns here.</p>'}
  </section>
  <section><h3>Scores by style</h3>
    ${styles.length?'<p>Average scores from '+tagged+' of '+n+' tastings with an identifiable style.</p>'+palateRows(styles,n,true):
      '<p>No styles identified yet. A named style like Bourbon or Rye on a revealed pour helps fill this in.</p>'}
  </section>
  <details class="palate-method"><summary>How this works</summary>
    <p>Only your saved tastings count, including archived pours. Each tasting counts once per note. We count standalone quick note words and intensities of 3/5 or higher. Noticing a flavor doesn’t mean you like it.</p>
    <p>Switch to 8 and above to see what shows up in your higher scores. Strength shows the lowest and highest recorded proof. Styles come from the catalog or wording on a bottle. Unknown values and unrevealed samples are excluded from strength and style.</p>
  </details>`;
}

(()=>{
  const dialog=$('#palate-dialog'),body=$('#palate-body');
  const all=$('#palate-all'),high=$('#palate-high');
  let preview=false;
  const example=$('#palate-example');
  const samples=[
    {member_id:0,whiskey_name:'Orchard Hill Bourbon',score:9,proof:100,notes:'Vanilla, Oak, Caramel'},
    {member_id:0,whiskey_name:'Copper Lane Rye',score:8,proof:108,notes:'Oak, Spice'},
    {member_id:0,whiskey_name:'Amber Grove Bourbon',score:7,proof:90,notes:'Caramel, Vanilla'}
  ];
  let requestVersion=0;
  function addPicks(){
    const trigger=body.querySelector?.('#find-picks');
    if(!trigger)return;
    const status=$('#pick-status'),results=$('#palate-picks');
    trigger.onclick=async()=>{
      if(trigger.disabled)return;
      const version=++requestVersion;
      trigger.disabled=true;
      status.textContent='Comparing bottles with your scores…';
      try{
        const data=preview?{mode:'sample',picks:[
          {name:'Riverside Double Oak',proof:102,reason:'Your sample scores lean toward oak and caramel. This is a similar proof to your highest score.'},
          {name:'North Bank Rye',proof:106,reason:'A spicier direction to explore after your 8/10 rye.'}
        ]}:await api('recommendations','POST',{});
        if(version!==requestVersion||!dialog.open)return;
        const sample=data.mode==='sample';
        status.textContent=!data.picks.length?'No new matches in the current catalog.':
          sample?'Sample picks only. No AI request was made.':
          data.mode==='ai'?'AI suggestions from '+data.count+(data.count===1?' tasting. An early guess.':' tastings. Check the label before buying.'):
          'AI unavailable. These alternatives come from the catalog.';
        results.innerHTML=data.picks.map((pick,i)=>`<article class="pour-pick">
          <h4>${escape(pick.name)}</h4>
          <small>${escape([pick.release,pick.proof!=null?pick.proof+' proof':'',pick.distillery].filter(Boolean).join(' · '))}</small>
          <p>${escape(pick.reason)}</p>
          ${sample?'':'<small>'+safeSourceLink(pick.url,pick.source)+(pick.license?' · '+safeSourceLink(pick.license,'CC BY 4.0'):'')+'</small><button type="button" class="secondary" data-pick="'+i+'">♡ Review for wishlist</button>'}
        </article>`).join('');
        if(!sample)results.onclick=e=>{
          const index=e.target.closest('[data-pick]')?.dataset.pick;
          if(index==null||!data.picks[index])return;
          dialog.close();
          openWish(data.picks[index]);
        };
        trigger.hidden=true;
        status.scrollIntoView({block:'start'});
      }catch(error){
        if(version!==requestVersion)return;
        status.textContent=error.message||'Could not load picks. Try again.';
        trigger.disabled=false;
      }
    };
  }
  function show(highOnly){
    requestVersion++;
    const data=preview?palateData(samples,[],0,highOnly):palateData(state.tastings,state.pours,currentUser.member_id,highOnly);
    example.hidden=!preview&&(highOnly||data.entries.length>0);
    example.textContent=preview?'Sample data · Exit preview':'Preview with sample data';
    $('#palate-title').textContent=preview?'Sample palate':'My palate';
    all.setAttribute('aria-pressed',String(!highOnly));
    high.setAttribute('aria-pressed',String(highOnly));
    $('#palate-switch').hidden=!highOnly&&!data.entries.length;
    body.innerHTML=palateCard(data,highOnly,preview);
    addPicks();
    dialog.scrollTop=0;
  }
  example.onclick=()=>{preview=!preview;show(false);};
  all.onclick=()=>show(false);
  high.onclick=()=>show(true);
  $('#home-palate').onclick=$('#journal-palate').onclick=()=>{
    if(!currentUser)return;
    preview=false;
    show(false);
    dialog.showModal();
    dialog.scrollTop=0;
  };
  dialog.addEventListener('close',()=>{if(!dialog.open){requestVersion++;body.replaceChildren();}});
})();
