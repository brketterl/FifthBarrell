import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

// Run the real rendering functions with lightweight output containers. Browser
// coverage separately exercises native details, focus and form controls.
test('flight, results and searchable journal handle a large tasting',()=>{
  const nodes=new Map();
  const get=id=>{
    if(!nodes.has(id))nodes.set(id,{value:'',children:[],addEventListener(){},elements:{remaining:{},bottle_id:{}},classList:{toggle(){}}});
    return nodes.get(id);
  };
  const context=vm.createContext({
    document:{querySelector:get,querySelectorAll:()=>[],addEventListener(){}},
    fetch:()=>new Promise(()=>{}),window:{scrollTo(){}},console
  });
  const run=code=>vm.runInContext(code,context);
  run(readFileSync(new URL('../public/app.js',import.meta.url),'utf8'));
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
  get('#taster-filter').value='2';
  run('renderJournal()');
  assert.match(notes.innerHTML,/No matching/);
  run("state.tastings[0].event_pour_id=null;$('#taster-filter').value='1';renderJournal()");
  assert.match(notes.innerHTML,/Archived/);
});
