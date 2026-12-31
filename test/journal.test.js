import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

// Run the real rendering functions with lightweight output containers. Browser
// coverage separately exercises native details, focus and form controls.
function harness(hostname='localhost'){
  const nodes=new Map();
  const get=id=>{
    if(!nodes.has(id))nodes.set(id,{value:'',children:[],remove(){this.removed=true;},addEventListener(type,fn){this[type]=fn;},setAttribute(k,v){this[k]=v;},getAttribute(k){return this[k];},removeAttribute(k){delete this[k];},querySelectorAll(){return [];},elements:{remaining:{},bottle_id:{}},classList:{toggle(){}}});
    return nodes.get(id);
  };
  const context=vm.createContext({
    location:{hostname},
    document:{querySelector:get,querySelectorAll:()=>[],addEventListener(){}},
    Event,sessionStorage:new Map(),fetch:()=>new Promise(()=>{}),window:{scrollTo(){}},console
  });
  const run=code=>vm.runInContext(code,context);
  run(readFileSync(new URL('../public/live.js',import.meta.url),'utf8'));
  run(readFileSync(new URL('../public/reveal.js',import.meta.url),'utf8'));
  run(readFileSync(new URL('../public/app.js',import.meta.url),'utf8'));

  run(readFileSync(new URL('../public/palate.js',import.meta.url),'utf8'));
  run(readFileSync(new URL('../public/society.js',import.meta.url),'utf8'));
  return {get,run,context};
}
test('flight, results and searchable journal handle a large tasting',()=>{
  const {get,run}=harness();
  run(`
    currentUser={member_id:1,role:'member'};
    state.members=Array.from({length:12},(_,i)=>({id:i+1,name:'Guest '+(i+1)}));
    state.events=[{id:1,name:'December',event_date:'2026-12-01'}];
    state.tastingStages={nose:['Oak','Fruit'],palate:['Oak']};
    state.pours=Array.from({length:5},(_,i)=>({id:i+1,event_id:1,whiskey_name:'Pour '+i}));
    state.tastings=state.pours.flatMap(p=>state.members.map(m=>({
      id:100*p.id+m.id,member_id:m.id,event_pour_id:p.id,whiskey_name:p.whiskey_name,
      score:m.id%2?8.5:7.5,tasted_on:'2026-12-01',notes:m.id===1?'Cherry <pie>':'',
      flavors:{nose:{Oak:4,Fruit:0},palate:{Oak:3}}
    })));
    selectedEventId='1';
    showPanel('results');
  `);
  const results=get('#results-panel').innerHTML;
  assert.match(results,/8.0 avg · 12 tasted · You 8.5/);
  assert.match(results,/Oak \(12 members\)/);
  assert.match(results,/0.0\/5 <small>\(n=12\)/);
  assert.equal(run("wishButton({blind_label:'A',revealed:0})"),'');
  run("showPanel('journal')");
  const notes=get('#tasting-history');
  assert.equal(notes.innerHTML.match(/class="pour-row"/g).length,5);
  assert.equal(notes.innerHTML.match(/data-edit-tasting=/g).length,5);
  assert.match(notes.innerHTML,/Cherry &lt;pie&gt;/);
  get('#journal-search').value='cherry';
  run('renderJournal()');
  assert.equal(notes.innerHTML.match(/class="tasting-card"/g).length,5);
  get('#journal-search').value='chérry   December pour';
  run('renderJournal()');
  assert.equal(notes.innerHTML.match(/class="tasting-card"/g).length,5);
  get('#journal-search').value='cherry';
  get('#taster-filter').value='2';
  run('renderJournal()');
  assert.match(notes.innerHTML,/No matching/);
  run("state.tastings[0].event_pour_id=null;$('#taster-filter').value='1';renderJournal()");
  assert.match(notes.innerHTML,/Archived/);
});

test('phone scoring, words and advancing through an incomplete flight',()=>{
  const {get,run}=harness();
  const input=get('#taste-score'),half=get('#half-score');
  input.dispatchEvent=()=>run('markScore()');
  run("chooseScore(8);$('#half-score').onclick()");
  assert.equal(input.value,8.5);
  assert.equal(half.textContent,'−½');
  run("$('#half-score').onclick()");
  assert.equal(input.value,8);
  run('chooseScore(10)');
  assert.equal(half.disabled,true);
  assert.equal(run("toggleWord('Dark fruit, Oak','Oak')"),'Dark fruit');
  assert.equal(run("toggleWord('Oak and honey','Oak')"),'Oak and honey, Oak');
  run(`
    currentUser={member_id:1};
    state.pours=[1,2,3,4,5].map(id=>({id,event_id:id===4?2:1}));
    state.tastings=[{member_id:1,event_pour_id:3},{member_id:2,event_pour_id:5}];
  `);
  assert.equal(run('nextPour(state.pours[1],1).id'),5);
  assert.equal(run('nextPour(state.pours[1],2)'),null);
  assert.equal(run('nextPour(state.pours[4],1).id'),1);
  run('state.tastings.push({member_id:1,event_pour_id:1},{member_id:1,event_pour_id:2})');
  assert.equal(run('nextPour(state.pours[4],1)'),undefined);
});

test('draft recovery preserves half scores, free text and assessed zero, rejects stale drafts',()=>{
  const {get,run,context}=harness();
  const session=new Map();
  context.sessionStorage={getItem:k=>session.get(k),setItem:(k,v)=>session.set(k,v),removeItem:k=>session.delete(k)};
  context.FormData=class {
    constructor(form){return Object.entries(form.elements).map(([k,field])=>[k,field.value]);}
  };
  const form=get('#tasting-form');
  const descriptor={dataset:{stage:'nose',descriptor:'Oak'},value:''};
  form.querySelectorAll=()=>[descriptor];
  form.elements={member_id:{value:'1'},tasted_on:{value:'2026-12-01'},notes:{value:''},score:{value:''}};
  run(`
    state.members=[{id:1,name:'Alex'}];currentUser={member_id:1};
    tastingContext={key:'test',base:JSON.stringify(readTaste()),identity:'A'};
  `);
  descriptor.value='0';
  form.elements.notes.value='Spice';
  form.elements.score.value='7.5';
  form.input();
  descriptor.value='';
  form.elements.notes.value='';
  form.elements.score.value='';
  run('restoreDraft()');
  assert.equal(form.elements.notes.value,'Spice');
  assert.equal(form.elements.score.value,'7.5');
  assert.equal(descriptor.value,0);
  form.elements.notes.value='Another bottle';
  run("tastingContext.identity='B';restoreDraft()");
  assert.equal(session.size,0);
  assert.equal(form.elements.notes.value,'Another bottle');
});

test('failed save retains entries and a failed refresh after save closes without suggesting retry',async()=>{
  const {get,run}=harness();
  const form=get('#tasting-form'),dialog=get('#tasting-dialog');
  dialog.open=true;
  dialog.close=()=>{dialog.open=false;};
  run(`
    tastingContext={pour:{id:1,whiskey_name:'A'}};
    readTaste=()=>({score:'8.5',notes:'Smooth'});
    api=async()=>{throw Error('Offline')};
    toast=message=>{document.querySelector('#toast').textContent=message};
  `);
  await form.onsubmit({preventDefault(){}});
  assert.equal(dialog.open,true);
  assert.match(get('#tasting-error').textContent,/Offline/);
  assert.equal(get('#taste-scroll').inert,false);
  run("api=async()=>({});refresh=async()=>{throw Error('Unavailable')}");
  await form.onsubmit({preventDefault(){}});
  assert.equal(dialog.open,false);
  assert.match(get('#toast').textContent,/Tasting saved/);
});

test('home prioritizes the member’s unfinished flight today and keeps upcoming pours closed',()=>{
  const {get,run}=harness();
  run(`
    currentUser={member_id:1,name:'Jess Lane'};

    state.events=[
      {id:1,event_date:'2999-12-31',name:'Tomorrow'},
      {id:2,event_date:localDate(),name:'First'},
      {id:3,event_date:localDate(),name:'Second'},
      {id:4,event_date:'2000-12-29',name:'Yesterday'}
    ];
    state.pours=[{id:1,event_id:1},{id:2,event_id:2},{id:3,event_id:3},{id:4,event_id:3}];
    state.tastings=[{member_id:1,event_pour_id:3},{member_id:2,event_pour_id:4}];
    renderHome();
  `);
  assert.equal(get('#hero-title').textContent,'Second');
  assert.equal(get('#welcome-copy').textContent,'1 of 2 tasted');
  assert.match(get('#home-tasting').textContent,/Continue/);
  run("state.tastings.push({member_id:1,event_pour_id:4});renderHome()");
  assert.equal(get('#hero-title').textContent,'First');
  assert.match(get('#home-tasting').textContent,/Start/);
  run("state.events=state.events.filter(e=>e.event_date!==localDate());renderHome()");
  assert.equal(get('#hero-title').textContent,'Tomorrow');
  assert.match(get('#home-tasting').textContent,/View flight/);
  run('state.events=[];renderHome()');
  assert.match(get('#hero-title').textContent,/Jess/);
});

test('strength conversion preserves blanks, zero, and fractional proof',()=>{
  const {run}=harness();
  assert.equal(run("convertStrength('35',2)"),'70');
  assert.equal(run("convertStrength('101.1',0.5)"),'50.55');
  assert.equal(run("convertStrength('50.55',2)"),'101.1');
  assert.equal(run("convertStrength('',2)"),'');
  assert.equal(run("convertStrength('0',2)"),'0');
});

test('cabinet shortcuts reset filters and catalog context respects distinct releases',()=>{
  const {run,get}=harness();
  run("currentUser={member_id:1}; render=()=>{}");
  for(const key of ['#search','#rating-filter','#stars-filter'])get(key).value='old';
  get('#my-cabinet').onclick();
  assert.equal(get('#member-filter').value,1);
  for(const key of ['#search','#rating-filter','#stars-filter'])assert.equal(get(key).value,'');
  get('#favorites-only').onclick();
  assert.equal(get('#rating-filter').value,'Favorite');
  get('#favorites-only').onclick();
  assert.equal(get('#rating-filter').value,'');
  run(`
    state.bottles=[{catalog_id:'first',member_id:1},{catalog_id:'first',member_id:2},{catalog_id:'second',member_id:3}];
    state.tastings=[{whiskey_name:'Rye',score:8,release:'A'},{whiskey_name:'Rye',score:3,release:'B'}]
  `);
  assert.equal(run("matchContext({id:'first',name:'Rye',release:'A'})"),'In your cabinet · 1 other owner · Society 8.0/10 (1)');
});

test('device drafts survive tab loss, expire, and fall back to tab storage',()=>{
  const {run,context}=harness();
  const store=()=>({
    setItem(k,v){this[k]=v;},getItem(k){return this[k];},removeItem(k){delete this[k];}
  });
  context.localStorage=store();context.sessionStorage=store();
  const key='fb:taste:1:1:1:2:';
  context.key=key;
  assert.equal(run("storeDraft(key,{time:Date.now(),data:{notes:'oak'}})"),'device');
  context.sessionStorage=store();
  run('clearTasteDrafts(true)');
  assert.equal(JSON.parse(context.localStorage[key]).data.notes,'oak');
  run('storeDraft(key,{time:Date.now()-draftLifetime-1});clearTasteDrafts(true)');
  assert.equal(context.localStorage[key],undefined);
  context.localStorage.setItem=()=>{throw Error('Quota');};
  assert.equal(run("storeDraft(key,{time:Date.now()})"),'tab');
  run('clearTasteDrafts()');
  assert.equal(context.sessionStorage[key],undefined);
});

test('background update yields to typing, hidden tabs and newer saves',async()=>{
  const {run,context}=harness();
  context.document.querySelector=()=>null;
  run(`
    currentUser={id:1};selectedEventId='3';state.revision='one';
    let calls=0;
    api=async()=>{calls++;return {unchanged:true}};
  `);
  context.document.querySelector=s=>s==='dialog[open]'?{}:{hidden:false};
  await run('checkFlight()');
  assert.equal(run('calls'),0);
  context.document.querySelector=s=>s==='dialog[open]'?null:{hidden:false};
  context.document.hidden=true;
  await run('checkFlight()');
  assert.equal(run('calls'),0);
  context.document.hidden=false;
  await run('checkFlight()');
  assert.equal(run('calls'),1);
  await run("api=async()=>{state={revision:'saved'};return {revision:'late'}};checkFlight()");
  assert.equal(run('state.revision'),'saved');
});

test('flight recap separates personal scores from society rankings and counts distinct voices',()=>{
  const {run}=harness();
  run(`
    const lineup=[{id:1,whiskey_name:'Oak & Rye'},{id:2,whiskey_name:'Barrel B'},{id:3,whiskey_name:'Solo'}];
    const votes=new Map([
      [1,[{member_id:1,score:8,notes:'Oak, Vanilla',flavors:{nose:{Oak:5},finish:{Oak:4}}},{member_id:2,score:8,flavors:{nose:{Oak:3}}}]],
      [2,[{member_id:1,score:9,notes:'Oak, Vanilla'},{member_id:2,score:5,notes:'not Vanilla'}]],
      [3,[{member_id:2,score:10}]]
    ]);
  `);
  const html=run('flightRecap(lineup,votes,1)');
  assert.match(html,/Society favorite/);
  assert.match(html,/<h3>Oak &amp; Rye<\/h3>/);
  assert.match(html,/Your favorite<\/dt><dd>Barrel B · 9\/10/);
  assert.match(html,/Closest scores.*all 8\/10/);
  assert.match(html,/Widest split.*5–9\/10/);
  assert.match(html,/Oak \(2\)/);
  assert.doesNotMatch(html,/Vanilla|Solo/);
  assert.doesNotMatch(run('flightRecap(lineup,votes,99)'),/Your favorite/);
  const tied=run("votes.get(2)[1].score=7;flightRecap(lineup,votes,1)");
  assert.match(tied,/Society favorite · Tie/);
  assert.match(tied,/<h3>Oak &amp; Rye &amp; Barrel B<\/h3>/);
  assert.equal(run('flightRecap([],votes,1)'),'');
});

test('a partial flight uses the blind alias until reveal and does not crown a single pour',()=>{
  const {run}=harness();
  run(`
    const sample={id:1,whiskey_name:'Hidden',release:'Rare',blind_label:'Glass A',revealed:0};
    const votes=new Map([[1,[{member_id:1,score:8},{member_id:2,score:7}]]]);
  `);
  const html=run('flightRecap([sample],votes,1)');
  assert.match(html,/Your score/);
  assert.match(html,/Glass A/);
  assert.doesNotMatch(html,/Hidden|Rare|Society favorite<\/span>/);
  assert.equal(run('sample.revealed=1;resultName(sample)'),'Hidden · Rare · Glass A');
});

test('layout switching preserves filters, persists choice and tolerates blocked storage',()=>{
  const {run,get,context}=harness();
  get('#search').value='rye';
  context.localStorage={setItem(k,v){this[k]=v;}};
  get('#layout-list').onclick();
  assert.equal(context.localStorage['fb:layout'],'list');
  assert.equal(get('#bottles')['data-layout'],'list');
  assert.equal(get('#layout-list')['aria-pressed'],'true');
  assert.equal(get('#layout-shelf')['aria-pressed'],'false');
  delete context.localStorage;
  get('#layout-shelf').onclick();
  assert.equal(get('#search').value,'rye');
  assert.equal(get('#bottles')['data-layout'],'shelf');
  run("cabinetLayout('bad')");
  assert.equal(get('#layout-shelf')['aria-pressed'],'true');
});

test('palate isolates the signed-in member, deduplicates flavor stages and supports an inclusive 8 cutoff',()=>{
  const {run}=harness();
  run(`
    state.tastings=[
      {member_id:1,event_pour_id:3,score:8,proof:101.1,whiskey_name:'Barrel A',notes:'Oak, Sweet',flavors:{nose:{Oak:3,Fruit:2},finish:{Oak:5,Sweetness:4}}},
      {member_id:1,score:7,proof:90,whiskey_name:'Rye',palate_notes:'vanilla, Oak',flavors:{nose:{Floral:0}}},
      {member_id:2,score:10,proof:140,whiskey_name:'Private',notes:'Chocolate'}
    ];
    state.pours=[{id:3,revealed:1,category:'Straight Bourbon Whiskey'}];
    const all=palateData(state.tastings,state.pours,1,false);
    const high=palateData(state.tastings,state.pours,1,true);
  `);
  assert.equal(run("all.entries.length"),2);
  assert.equal(run("all.proofs.join()"),'90,101.1');
  assert.equal(run("all.flavors.map(t=>t.label+':'+t.samples.length).join()"),'Oak:2,Sweet:1,Vanilla:1');
  assert.equal(run("all.styles.map(t=>t.label+':'+t.average).join()"),'Bourbon:8,Rye:7');
  assert.equal(run('high.entries.length'),1);
  assert.equal(run("high.proofs.join()"),'101.1');
  const card=run('palateCard(all,false)');
  assert.match(card,/90–101.1 proof/);
  assert.doesNotMatch(card,/Private|Chocolate|140 proof/);
});

test('palate keeps blind pours anonymous and handles missing facts, ties and unsafe names',()=>{
  const {run}=harness();
  run(`
    state.pours=[{id:1,blind_label:'Glass A',revealed:0,category:'Rye'}];
    state.tastings=[
      {member_id:1,event_pour_id:1,whiskey_name:'Secret Bourbon',proof:130,score:7},
      {member_id:1,whiskey_name:'<img src=x>',proof:null,score:7,notes:'I dislike oak'}
    ];
  `);
  const card=run('palateCard(palateData(state.tastings,state.pours,1,false),false)');
  assert.match(card,/2 pours tied/);
  assert.match(card,/Glass A/);
  assert.match(card,/&lt;img src=x&gt;/);
  assert.match(card,/No proof recorded/);
  assert.doesNotMatch(card,/Secret|130|<img|class="palate-row"/);
  assert.match(run('palateCard(palateData(state.tastings,state.pours,1,true),true)'),/No scores of 8/);
  assert.match(run('palateCard(palateData([],[],1,false),false)'),/Start with a score/);
  assert.equal(run("palateStyle(null,{whiskey_name:'High Rye Bourbon'})"),'Bourbon');
  assert.equal(run("palateStyle(null,{whiskey_name:'Rye and Bourbon'})"),'');
});

test('both profile controls start with all personal scores and reflect edits',()=>{
  const {run,get}=harness();
  get('#palate-dialog').showModal=()=>{};
  run("currentUser={member_id:1};state.tastings=[{member_id:1,score:7,whiskey_name:'First'}]");
  get('#home-palate').onclick();
  assert.match(get('#palate-body').innerHTML,/First/);
  get('#palate-high').onclick();
  assert.match(get('#palate-body').innerHTML,/No scores of 8/);
  run('state.tastings[0].score=9');
  get('#journal-palate').onclick();
  assert.match(get('#palate-body').innerHTML,/9.0\/10 average/);
  assert.equal(get('#palate-all')['aria-pressed'],'true');
});

test('empty palate preview is explicit, temporary and never creates society data',()=>{
  const {run,get}=harness();
  get('#palate-dialog').showModal=()=>{};
  run("currentUser={member_id:1}");
  get('#home-palate').onclick();
  assert.equal(get('#palate-example').hidden,false);
  get('#palate-example').onclick();
  assert.equal(get('#palate-title').textContent,'Sample palate');
  assert.match(get('#palate-body').innerHTML,/3 tastings/);
  get('#palate-high').onclick();
  assert.match(get('#palate-body').innerHTML,/2 tastings/);
  assert.equal(run('state.tastings.length'),0);
  get('#journal-palate').onclick();
  assert.equal(get('#palate-title').textContent,'My palate');
  assert.doesNotMatch(get('#palate-body').innerHTML,/Orchard Hill/);
});

test('cabinet report scopes purchases and separates low, empty, favorite and unpriced bottles',()=>{
  const {run}=harness();
  run(`
    state.bottles=[
      {id:1,member_id:1,name:'Rye',price:40.10,remaining:25,proof:100,distillery:'Oak   Lane',rating:'Favorite'},
      {id:2,member_id:1,name:'Corn',price:0,remaining:0,proof:null,distillery:' oak lane '},
      {id:3,member_id:1,name:'Gift',price:null,remaining:26,proof:0,distillery:''},
      {id:4,member_id:1,name:'Bourbon',price:10.20,remaining:5,proof:105,distillery:'Valley'},
      {id:5,member_id:2,name:'Private',price:100,remaining:12,proof:90}
    ];
    const mine=cabinetReport(state.bottles,'1');
  `);
  assert.equal(run('mine.count'),4);
  assert.equal(run('mine.paid.total'),50.30);
  assert.equal(run('mine.paid.count'),3);
  assert.equal(run('mine.proof'),102.5);
  assert.equal(run('mine.proofCount'),2);
  assert.equal(run("mine.low.map(b=>b.id).join()"),'4,1');
  assert.equal(run('mine.empty.length'),1);
  assert.equal(run('mine.favorites.length'),1);
  assert.equal(run('mine.distilleries[0].bottles.length'),2);
  assert.equal(run("cabinetReport(state.bottles,'').paid.total"),150.30);
  const card=run('cabinetCard(mine,false,false)');
  assert.match(card,/3 of 4 priced/);
  assert.match(card,/\$16.77 average/);
  assert.doesNotMatch(card,/Private/);
  assert.equal(run("state.bottles.map(b=>b.id).join()"),'1,2,3,4,5');
});

test('cabinet preview is read only, resets on reopen and never mixes with live records',()=>{
  const {get,run}=harness();
  get('#storage-dialog').showModal=()=>{};
  run("currentUser={member_id:1};state.members=[{id:1,name:'Alex'}]");
  get('#cabinet-insights').onclick();
  assert.equal(get('#storage-sample').hidden,false);
  get('#storage-sample').onclick();
  const card=get('#storage-body').innerHTML;
  assert.match(card,/Sample cabinet/);
  assert.match(card,/Orchard Hill/);
  assert.doesNotMatch(card,/data-stock=/);
  assert.equal(run('state.bottles.length'),0);
  run("state.bottles=[{id:7,member_id:1,name:'<script>',distillery:'<svg>',remaining:10,price:null}]");
  get('#cabinet-insights').onclick();
  assert.equal(get('#storage-sample').hidden,true);
  const live=get('#storage-body').innerHTML;
  assert.match(live,/No prices yet/);
  assert.match(live,/&lt;script&gt;/);
  assert.match(live,/data-stock="7"/);
  assert.doesNotMatch(live,/Orchard Hill|<svg>|<script>/);
  run('detail=id=>state.opened=id');
  get('#storage-dialog').close=()=>{};
  get('#storage-body').onclick({target:{closest:()=>({dataset:{stock:'7'}})}});
  assert.equal(run('state.opened'),7);
});

test('society ranking keeps separate flights, ties, blind identities and one score per member',()=>{
  const {run}=harness();
  run(`
    const source=sampleSociety();
    source.pours[1].whiskey_name='Secret';
    source.pours[1].blind_label='Glass B';
    source.pours[1].revealed=0;
    source.pours[2].whiskey_name=source.pours[0].whiskey_name;
    source.tastings=source.tastings.filter(t=>t.event_pour_id!==4);
    source.tastings.push({event_pour_id:4,member_id:3,score:10},{event_pour_id:4,member_id:3,score:10},
      {event_pour_id:null,member_id:5,score:10});
    source.tastings.filter(t=>t.event_pour_id===3).forEach(t=>t.score=8);
    const report=societyReport(source);
  `);
  assert.equal(run('report.ranked.length'),3);
  assert.equal(run('report.tasters'),3);
  assert.equal(run('report.history[0].event.id'),3);
  assert.equal(run('report.history[0].avg'),8.5);
  assert.equal(run('report.history[0].count'),4);
  assert.equal(run('report.ranked.filter(r=>r.name==="Copper Lane Rye").length'),2);
  const html=run('societyCard(report,false)');
  assert.match(html,/Tied for first/);
  assert.match(html,/Glass B/);
  assert.doesNotMatch(html,/Secret|data-report-pour="4"/);
  assert.match(html,/data-report-event="2" data-report-pour="2"/);
});

test('most wanted counts each member once per release and escapes labels',()=>{
  const {run}=harness();
  run(`
    const sample=sampleSociety();
    sample.members[0].name='<Alex>';
    sample.wishes=[
      {id:21,name:'<Reserve>',member_id:1,release:'A'},
      {id:22,name:'<reserve>',member_id:1,release:'a'},
      {id:23,name:'<Reserve>',member_id:2,release:'A'},
      {id:24,name:'<Reserve>',member_id:2,release:'B'}
    ];
    const picks=societyReport(sample);
  `);
  assert.equal(run('picks.wanted.length'),2);
  assert.equal(run('picks.wanted[0].by.size'),2);
  const html=run('societyCard(picks,false)');
  assert.match(html,/&lt;Reserve&gt; · A/);
  assert.match(html,/&lt;Alex&gt; · Morgan/);
  assert.match(html,/data-report-wish="21"/);
  assert.doesNotMatch(html,/<Reserve>|<Alex>/);
});

test('society preview is absent on production and unknown hosts even with missing scores or picks',()=>{
  for(const hostname of ['fifth-barrel-production-o606.onrender.com','society.example']){
    const {run,get}=harness(hostname);
    get('#society-dialog').showModal=()=>{};
    get('#home-insights').onclick();
    assert.equal(get('#society-preview').removed,true);
    assert.equal(get('#society-preview').onclick,undefined);
    assert.match(get('#society-body').innerHTML,/0 scored flights/);
    run("state=sampleSociety();state.wishes=[];state.events[2].name='Actual event'");
    get('#wish-insights').onclick();
    assert.match(get('#society-body').innerHTML,/Actual event/);
    assert.match(get('#society-body').innerHTML,/Add a bottle to the wishlist/);
    assert.equal(get('#society-title').textContent,'Society insights');
  }
});

test('society preview is isolated and links only open real content',()=>{
  const {run,get}=harness('fifth-barrel-testing-o606.onrender.com');
  get('#society-dialog').showModal=()=>{};
  get('#society-dialog').close=()=>{};
  get('#home-insights').onclick();
  assert.match(get('#society-body').innerHTML,/0 scored flights/);
  get('#society-preview').onclick();
  assert.match(get('#society-body').innerHTML,/Winter flight/);
  assert.doesNotMatch(get('#society-body').innerHTML,/data-report-/);
  assert.equal(run('state.events.length'),0);
  get('#home-insights').onclick();
  assert.doesNotMatch(get('#society-body').innerHTML,/Winter flight/);
  run("openFlight=id=>state.chosen=id;showPanel=panel=>state.panel=panel");
  get('#society-body').onclick({target:{closest:()=>({dataset:{reportEvent:'9'}})}});
  assert.equal(run('state.chosen'),9);
  assert.equal(run('state.panel'),'results');
});

test('recommendations are opt-in, escape AI text, and pass only a reviewed pick into the wishlist form',async()=>{
  const {run,get}=harness();
  const dialog=get('#palate-dialog'),button=get('#find-picks');
  get('#palate-body').querySelector=()=>button;
  dialog.showModal=()=>{dialog.open=true;};
  dialog.close=()=>{dialog.open=false;};
  run(`
    currentUser={member_id:1};state.tastings=[{member_id:1,score:8,whiskey_name:'First'}];
    let calls=0,review;
    api=async()=>{calls++;return {mode:'ai',count:1,picks:[{name:'Bottle',source:'Local',reason:'<img src=x>'}]}};
    openWish=b=>review=b;
  `);
  get('#home-palate').onclick();
  assert.equal(run('calls'),0);
  await button.onclick();
  assert.equal(run('calls'),1);
  assert.match(get('#palate-picks').innerHTML,/&lt;img src=x&gt;/);
  assert.equal(run('review'),undefined);
  get('#palate-picks').onclick({target:{closest:()=>({dataset:{pick:'0'}})}});
  assert.equal(dialog.open,false);
  assert.equal(run('review.name'),'Bottle');
  assert.equal(run('calls'),1);
});

test('live board measures only this flight, includes check-ins and hides blind identity and scores',()=>{
  const {run}=harness();
  run(`
    const sample=makeLiveExample();
    sample.pours[0].whiskey_name='Secret whiskey';
    sample.members.push({id:7,name:'Absent'});
    sample.members[0].name='<Alex>';
    sample.attendance.push({member_id:7,event_id:2});
    sample.tastings.push({event_pour_id:1,member_id:1,score:8.5,notes:'Hidden impressions'},{member_id:7,event_pour_id:44});
    sample.attendance=sample.attendance.filter(r=>r.member_id!==1);
    const board=flightProgress(sample,'1',2);
  `);
  assert.equal(run('board.total'),12);
  assert.equal(run('board.done'),6);
  assert.equal(run('board.finished'),1);
  assert.equal(run('board.me.name'),'Morgan');
  assert.equal(run('board.next.id'),3);
  const card=run('liveCard(board,false)');
  assert.match(card,/50%/);
  assert.match(card,/Glass A/);
  assert.match(card,/&lt;Alex&gt;/);
  assert.doesNotMatch(card,/8\.5|Hidden impressions|Secret whiskey|Absent|<Alex>/);
  assert.match(card,/Taste pour 3/);
  assert.match(card,/Still tasting · Sam/);
});

test('live flight sample simulates progress without writing, does not poll and exits cleanly',async()=>{
  const {get,run}=harness();
  run("currentUser={member_id:1};state=makeLiveExample();selectedEventId='1';showPanel('live')");
  const board=get('#live-board');
  assert.match(board.innerHTML,/6 of 12/);
  get('#live-example').onclick();
  assert.equal(run('!!watchingFlight()'),false);
  for(let i=0;i<6;i++)await board.onclick({target:{closest:()=>({dataset:{liveAction:'simulate'}})}});
  assert.match(board.innerHTML,/12 of 12 scores saved/);
  assert.match(board.innerHTML,/Restart sample/);
  assert.equal(run('state.tastings.length'),6);
  get('#live-example').onclick();
  assert.match(board.innerHTML,/6 of 12/);
  assert.doesNotMatch(board.innerHTML,/Restart sample/);
  run("showPanel('flight')");
  assert.equal(board.innerHTML,'');
});

test('live check-in, withdrawal and completion work without exposing sample controls on production',async()=>{
  const {get,run}=harness('fifth-barrel-production-o606.onrender.com');
  run(`
    currentUser={member_id:7};state=makeLiveExample();state.members.push({id:7,name:'Guest'});
    selectedEventId='1';showPanel('live');
    let last;
    api=async(path,method)=>{last=path+method;state.attendance=method==='PUT'?[...state.attendance,{member_id:7,event_id:1}]:state.attendance.filter(a=>a.member_id!==7)};
    refresh=async()=>renderLive();
  `);
  const board=get('#live-board');
  assert.equal(get('#live-example').onclick,undefined);
  assert.match(board.innerHTML,/Join flight/);
  const act=liveAction=>board.onclick({target:{closest:()=>({dataset:{liveAction}})}});
  await act('join');
  assert.equal(run('last'),'attendance/1PUT');
  assert.match(board.innerHTML,/Guest \(you\)/);
  await act('leave');
  assert.equal(run('last'),'attendance/1DELETE');
  assert.match(board.innerHTML,/Join flight/);
  run("state.pours=[];renderLive()");
  assert.match(board.innerHTML,/Waiting for pours/);
  assert.doesNotMatch(board.innerHTML,/Everyone finished/);
});

test('live updates preserve an expanded pour when another member scores',()=>{
  const {get,run}=harness();
  run("currentUser={member_id:1};state=makeLiveExample();selectedEventId='1';showPanel('live')");
  const board=get('#live-board'),detail={dataset:{expand:'live-pour-1'},open:false};
  board.querySelectorAll=s=>s==='details[open]'?[{dataset:detail.dataset}]:[detail];
  run("state.tastings.push({member_id:4,event_pour_id:1});renderLive()");
  assert.equal(detail.open,true);
  assert.match(board.innerHTML,/7 of 12/);
});

test('blind standings wait for identities, preserve ties and keep private data off the podium',()=>{
  const {run}=harness();
  run(`
    state=makeLiveExample();currentUser={member_id:1,role:'member'};
    state.events[0].blind_mode=1;state.events[0].host_member_id=2;
    state.tastings=state.members.flatMap(m=>state.pours.map(p=>({member_id:m.id,event_pour_id:p.id,
      score:(m.id===1?[9,7,6]:m.id===2?[7,9,6]:[8,8,6])[p.id-1],notes:'secret'})));
    const old=structuredCopy(state);
    function structuredCopy(obj){return JSON.parse(JSON.stringify(obj));}
    state.pours[0].revealed=1;state.pours[0].whiskey_name='<Oak>';
  `);
  assert.equal(run('blindStandings(state,1,1)'),null);
  assert.equal(run('newlyRevealed(old,state,1).length'),1);
  assert.equal(run('newlyRevealed(old,state,2).length'),0);
  assert.doesNotMatch(run('liveCard(flightProgress(state,1,1),false)'),/data-live-action="reveal"/);
  assert.match(run('currentUser.member_id=2;liveCard(flightProgress(state,1,2),false)'),/Reveal Glass B/);
  run("state.pours.forEach(p=>p.revealed=1);const table=blindStandings(state,'1',1)");
  assert.equal(run('table.rows.map(r=>r.rank).join()'),'1,1,3');
  assert.equal(run('table.rows.map(r=>r.myRank).join()'),'1,2,3');
  assert.match(run('standingsMarkup(table)'),/Tied for first/);
  assert.match(run('standingsMarkup(table)'),/&lt;Oak&gt;/);
  assert.doesNotMatch(run('JSON.stringify(podiumCard(table))'),/mine|myRank|Alex|secret|member_id/);
  assert.equal(run('state.tastings.pop();podiumCard(blindStandings(state,1,1))'),null);
  assert.equal(run('state.events[0].blind_mode=0;blindStandings(state,1,1)'),null);
});

test('a skipped pour advances the member without a rating and early close counts only submitted scores',()=>{
  const {run}=harness();
  run(`
    state=makeLiveExample();currentUser={member_id:3,role:'admin'};
    state.skips=[{event_pour_id:2,member_id:3}];
    state.pours.forEach(p=>p.whiskey_name='Mystery');
    state.tastings.forEach(t=>t.score=t.event_pour_id===2?9:7);
    const playing=flightProgress(state,1,3);
  `);
  assert.equal(run('playing.skipped'),1);
  assert.equal(run('playing.next.id'),3);
  assert.equal(run('nextPour(state.pours[0],3).id'),3);
  assert.equal(run('flightStatus(state.events[0]).next.id'),3);
  assert.match(run('liveCard(playing,false)'),/6 scores saved · 1 skipped · 5 missing/);
  assert.match(run('liveCard(playing,false)'),/End flight &amp; reveal/);
  run("state.events[0].ended=1;const closed=flightProgress(state,1,3)");
  assert.equal(run('closed.complete'),true);
  assert.equal(run('closed.finished'),1);
  assert.equal(run('closed.next'),null);
  assert.doesNotMatch(run('liveCard(closed,false)'),/Everyone finished|Skip this pour|Taste pour|Undo skip/);
  assert.equal(run('blindStandings(state,1,3)'),null);
  run("state.pours.forEach(p=>p.revealed=1);const final=blindStandings(state,1,3)");
  assert.equal(run('final.leaders[0].average'),9);
  assert.equal(run('final.leaders[0].count'),2);
  assert.equal(run('final.leaders[0].mine'),undefined);
  assert.equal(run('podiumCard(final).rows.length'),2);
  assert.equal(run('state.events[0].ended=0;podiumCard(blindStandings(state,1,3))'),null);
});
