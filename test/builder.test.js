import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createApp} from '../server.js';

import {available,version,lineup} from '../public/lineup.js';

test('themes favor distinct makers or span recorded attributes and skip unavailable bottles',()=>{
  const bottles=[90,95,100,110,120].map((proof,id)=>({id,name:'Glass '+id,proof,distillery:id<3?'Maker A':'Maker B',age_years:15-id,remaining:30}));
  const options=available([...bottles,{...bottles[0]},{name:'Empty',remaining:0},{name:'Pass',remaining:10,rating:'Do not Buy Again'}],[{bottle:'Glass 1'}]);
  assert.equal(options.length,5);
  assert.deepEqual(lineup(options,'proof',3).map(b=>b.proof),[90,110,120]);
  assert.deepEqual(lineup(options,'age',2).map(b=>b.age_years),[11,15]);
  assert.equal(new Set(lineup(options,'contrast',2).map(b=>b.distillery)).size,2);
  assert.equal(lineup(options,'proof',6).length,4);
});

test('only the host or admin can build, AI data is limited, stale stock blocks launch, and blind samples stay private',async t=>{
  const sent=[];
  const fetcher=async(url,opts)=>{
    sent.push(JSON.parse(opts.body));
    return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({indices:[2,0]})}]}]});
  };
  const app=createApp(':memory:',{openaiLabel:{apiKey:'mock',fetcher}});
  t.after(()=>app.close());
  async function call(path,cookie='',data,method=data?'POST':'GET'){
    const req=Object.assign(Readable.from(data?[JSON.stringify(data)]:[]),{
      url:'/api/'+path,method,headers:{cookie,host:'localhost'},socket:{}
    });
    const result={};
    await app.handler(req,{
      setHeader(k,v){if(k.toLowerCase()==='set-cookie')result.cookie=v.split(';')[0];},
      writeHead(code){result.status=code;},
      end(value){result.data=JSON.parse(value);}
    });
    return result;
  }
  const host=(await call('auth/setup','',{name:'Alex',email:'alex@example.com',password:'test password'})).cookie;
  const member=(await call('members',host,{name:'Chris'})).data;
  const invite=(await call('auth/invite',host,{member_id:member.id})).data;
  const guest=(await call('auth/join','',{email:'chris@example.com',password:'test password',token:invite.url.split('=')[1]})).cookie;
  const state=async(cookie=host)=>(await call('state',cookie)).data;
  const create=async(planned,tasting_mode='blind')=>(await call('events',host,{name:'Private night',event_date:'2027-01-01',planned,tasting_mode,zone:'America/Chicago'})).data.id;
  const id=await create(true);
  const update=(action,data,cookie=host)=>call('plans/'+id+'/'+action,cookie,data,action==='suggest'?'POST':'PUT');
  for(const proof of [90,100,110]){
    const r=await call('bottles',host,{name:'Rare '+proof,member_id:1,proof,remaining:60,price:222,member_notes:'private text',rating:'Favorite',distillery:'Mill'});
    assert.equal(r.status,201);
  }
  const bottles=(await state()).bottles;
  const ids=bottles.map(b=>b.id),query={theme:'proof',ids,size:2};
  const picks=bottles.map(b=>({id:b.id,version:version(b)}));
  const draft={theme:'proof',immediate:false,picks};
  assert.equal((await update('lineup',draft,guest)).status,403);
  assert.equal((await update('suggest',query,guest)).status,403);
  assert.equal(sent.length,0);
  assert.deepEqual((await update('suggest',query)).data,{mode:'ai',ids:[ids[2],ids[0]]});
  await update('suggest',query);
  assert.equal(sent.length,1);
  assert.equal(sent[0].store,false);
  assert.doesNotMatch(sent[0].input,/Alex|private|Favorite|member_id|price|222|remaining|email|Chris/i);
  assert.equal((await update('lineup',{...draft,picks:[picks[0],picks[0]]})).status,400);
  assert.equal((await update('lineup',draft)).status,200);
  assert.equal((await update('lineup',draft)).status,400);
  const plan=(await state()).events[0].plan;
  assert.equal(plan.lineup.picks.length,3);
  assert.equal(plan.count,0);
  assert.equal((await state(guest)).events[0].plan.lineup,undefined);
  await update('reply',{answer:'going'},guest);
  await update('bottle',{bottle:'Extra'},guest);
  const b=bottles[0];
  await call('bottles/'+b.id,host,{...b,remaining:0},'PUT');
  assert.equal((await update('launch',{count:1,token:plan.lineup.token})).status,400);
  assert.equal((await state()).pours.length,0);
  assert.equal((await update('lineup',{...draft,picks:picks.slice(1),token:plan.lineup.token})).status,200);
  const token=(await state()).events[0].plan.lineup.token;
  assert.equal((await update('launch',{count:1,token})).status,200);
  const shared=await state(guest);
  assert.equal(shared.pours.length,3);
  assert.ok(shared.pours.every(p=>!p.revealed&&!p.bottle_id&&p.whiskey_name.startsWith('Sample ')));
  assert.equal(shared.events[0].plan.bottles,undefined);
  assert.equal((await state()).events[0].plan.bottles.length,3);
  assert.equal((await update('launch',{count:1,token})).status,409);
  const open=await create(false,'open');
  const save=()=>call('plans/'+open+'/lineup',host,{...draft,immediate:true,picks:picks.slice(1)},'PUT');
  assert.equal((await save()).status,200);
  assert.equal((await save()).status,409);
  const poured=(await state()).pours.filter(p=>p.event_id===open);
  assert.deepEqual(poured.map(p=>p.proof),[90,100]);
  assert.ok(poured.every(p=>p.bottle_id));
});
