import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createApp} from '../server.js';
import {catalog} from '../catalog.js';

function fixture(t,fetcher){
  const app=createApp(':memory:',{openaiLabel:fetcher?{apiKey:'mock',fetcher}:{}});
  t.after(()=>app.close());
  let cookie='';
  return async function call(path,body,headers={}){
    const request=Object.assign(Readable.from(body?[JSON.stringify(body)]:[]),{
      url:'/api/'+path,method:body?'POST':'GET',headers:{cookie,host:'localhost',...headers},socket:{}});
    const res={};
    await app.handler(request,{
      setHeader(k,v){if(k.toLowerCase()==='set-cookie')cookie=v.split(';')[0];},
      writeHead(code){res.status=code;},end(value){res.data=JSON.parse(value);}
    });
    return res;
  };
}
const host={name:'Private host',email:'private@example.com',password:'test password'};
const taste={member_id:1,tasted_on:'2026-11-20',whiskey_name:'Manual entry',proof:103,score:8.5,notes:'Oak, personal text'};
const respond=picks=>Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({picks})}]}]});

test('recommendations use only the session member, controlled notes and existing catalog picks',async t=>{
  const calls=[];
  const call=fixture(t,async(url,options)=>{
    calls.push(JSON.parse(options.body));
    return respond([{index:9999,reason:'unknown'},{index:0,reason:'A nearby proof.'},{index:0,reason:'duplicate'}]);
  });
  await call('auth/setup',host);
  assert.equal((await call('recommendations',{},{cookie:''})).status,401);
  assert.equal((await call('recommendations',{},{origin:'https://foreign.example'})).status,403);
  assert.equal((await call('recommendations',{})).status,400);
  const guest=(await call('members',{name:'Guest'})).data;
  await call('tastings',{...taste,member_id:guest.id,proof:144,score:2,notes:'Chocolate'});
  await call('tastings',{...taste,flavors:{nose:{Oak:5,Fruit:1},finish:{Oak:3}}});
  await call('bottles',{name:catalog[0].name,member_id:1,remaining:100});
  await call('wishes',{name:catalog[1].name});
  await call('tastings',{...taste,whiskey_name:catalog[2].name,proof:101});
  assert.equal(calls.length,0);
  const result=await call('recommendations',{member_id:guest.id});
  assert.equal(result.status,200);
  assert.equal(result.data.mode,'ai');
  assert.equal(result.data.picks.length,1);
  assert.equal(calls[0].store,false);
  assert.doesNotMatch(calls[0].input,/Private host|private@example|personal text|Manual entry|Guest/);
  const input=JSON.parse(calls[0].input);
  assert.equal(input.history.length,2);
  assert.deepEqual(input.history.map(h=>h.score),[8.5,8.5]);
  assert.deepEqual(input.history.map(h=>h.tags),[['Oak'],['Oak']]);
  assert.equal(result.data.picks[0].name,input.candidates[0].name);
  for(const b of catalog.slice(0,3))assert.ok(!input.candidates.some(c=>c.name===b.name));
  await call('recommendations',{});
  assert.equal(calls.length,1);
  assert.equal((await call('state')).data.wishes.length,1);
  await call('wishes',{name:result.data.picks[0].name});
  const changed=await call('recommendations',{});
  assert.notEqual(changed.data.picks[0].name,result.data.picks[0].name);
  assert.equal(calls.length,2);
});

test('unrevealed samples contribute only score and controlled sensory terms',async t=>{
  let history;
  const call=fixture(t,async(url,options)=>{
    history=JSON.parse(JSON.parse(options.body).input).history;
    return respond([{index:0,reason:'Try a similar profile.'}]);
  });
  await call('auth/setup',host);
  const event=(await call('events',{name:'Blind flight',event_date:'2026-11-20',tasting_mode:'blind'})).data;
  const pour=(await call('events/'+event.id+'/pours',{whiskey_name:'Sample Rye'})).data;
  await call('tastings',{...taste,event_pour_id:pour.id});
  await call('recommendations',{});
  assert.deepEqual(history,[{score:8.5,proof:null,style:'',catalogName:null,tags:['Oak']}]);
});

test('provider failure, invalid choices and missing configuration use local alternatives',async t=>{
  for(const provider of [undefined,async()=>{throw Error('private error');},async()=>respond([{index:-1,reason:'unknown'}])]){
    const call=fixture(t,provider);
    await call('auth/setup',host);
    await call('tastings',taste);
    const {data}=await call('recommendations',{});
    assert.equal(data.mode,'catalog');
    assert.equal(data.picks.length,3);
    assert.ok(data.picks.every(p=>catalog.some(b=>b.id===p.catalog_id&&b.name===p.name)));
    assert.doesNotMatch(JSON.stringify(data),/private error/);
  }
});

import {tonightChoices} from '../public/pour-picker.js';

test('tonight ranks only available personal bottles and ignores hidden and other members’ notes',()=>{
  const bottles=['Favorite','Old','New','Empty','Avoid','Other'].map((name,i)=>({
    id:i+1,name,member_id:i===5?2:1,rating:i===0?'Favorite':i===4?'Do not Buy Again':'',remaining:i===3?0:70
  }));
  const source={bottles,pours:[{id:1,revealed:0}],tastings:[
    {...taste,bottle_id:1},{...taste,bottle_id:2,tasted_on:'2025-02-03',notes:'pear'},
    {...taste,bottle_id:3,event_pour_id:1,notes:'Vanilla'},{...taste,bottle_id:3,member_id:2,notes:'Pepper'}
  ]};
  const picks=m=>tonightChoices(source,1,m).map(p=>p.b.name);
  assert.deepEqual(picks('familiar'),['Favorite','Old','New']);
  assert.equal(picks('explore')[0],'New');
  assert.equal(picks('revisit')[0],'Old');
  assert.deepEqual(picks('sweet'),[]);
  assert.deepEqual(picks('spicy'),[]);
  assert.deepEqual(picks('fruity'),['Old']);
  assert.deepEqual(picks('rich'),['Favorite']);
  assert.deepEqual(tonightChoices(source,88,'familiar'),[]);
});

test('AI tonight validates choices, caches requests and excludes names and written notes',async t=>{
  const calls=[];
  const call=fixture(t,async(url,options)=>{
    calls.push(JSON.parse(options.body));
    return respond([{index:888,reason:'invalid'},{index:1,reason:'An option to revisit.'}]);
  });
  await call('auth/setup',host);
  const ask={mood:'familiar',member_id:2};
  assert.equal((await call('tonight',ask,{cookie:''})).status,401);
  assert.equal((await call('tonight',ask,{origin:'https://foreign.example'})).status,403);
  assert.equal((await call('tonight',{mood:'custom'})).status,400);
  for(const name of ['Private one','Private two'])await call('bottles',{name,member_id:1,remaining:80,bourbon_notes:'caramel, sensitive'});
  await call('tastings',{...taste,bottle_id:1});
  const result=(await call('tonight',ask)).data;
  assert.deepEqual(result,{mode:'ai',id:2,reason:'An option to revisit.'});
  assert.deepEqual((await call('tonight',ask)).data,result);
  assert.equal(calls.length,1);
  assert.match(calls[0].input,/caramel/);
  assert.doesNotMatch(calls[0].input,/private|sensitive|personal text|member_id|bottle_id/i);
  assert.equal(calls[0].store,false);
});
