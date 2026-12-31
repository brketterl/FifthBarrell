import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createApp} from '../server.js';

function fixture(t,fetcher){
  const app=createApp(':memory:',{openaiLabel:fetcher?{apiKey:'mock',fetcher}:{}});
  t.after(()=>app.close());
  let cookie='';
  return async function call(path,body,headers={},method=body?'POST':'GET'){
    const request=Object.assign(Readable.from(body?[JSON.stringify(body)]:[]),{
      url:'/api/'+path,method,headers:{cookie,host:'localhost',...headers},socket:{}});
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
const response=(order,question='What made the finish memorable for you?')=>Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({order,question})}]}]});
async function flight(call,tasting_mode='open'){
  await call('auth/setup',host);
  const {id}=(await call('events',{name:'Private event',event_date:'2026-11-20',tasting_mode})).data;
  const pour=async whiskey_name=>(await call('events/'+id+'/pours',{whiskey_name})).data.id;
  const a=await pour('Glass A'),b=await pour('Glass B');
  const member=(await call('members',{name:'Private member'})).data.id;
  const rate=async(p,member_id,score)=>{
    const r=await call('tastings',{...taste,member_id,event_pour_id:p,score,flavors:{nose:{Oak:4},finish:{Oak:4}}});
    assert.equal(r.status,201);
    return r.data.id;
  };
  const recap=()=>call('story/'+id,{});
  return {id,a,b,member,rate,recap};
}
test('only completed and revealed flights are sent, with anonymous facts, no free text and one cached edit',async t=>{
  const sent=[];
  const call=fixture(t,async(url,opts)=>{
    sent.push(JSON.parse(opts.body));
    return response(['result','split','flavors']);
  });
  const {id,a,b,member,rate,recap}=await flight(call,'blind');
  assert.equal((await call('story/'+id,{},{cookie:''})).status,401);
  assert.equal((await call('story/'+id,{},{origin:'https://foreign.example'})).status,403);
  const first=await rate(a,1,9);
  await rate(a,member,8);
  await rate(b,1,7);
  await rate(b,member,10);
  assert.equal((await recap()).status,409);
  await call('pours/'+a+'/reveal',{whiskey_name:'Secret Rye'},{},'PUT');
  assert.equal((await recap()).status,409);
  assert.equal(sent.length,0);
  await call('pours/'+b+'/reveal',{whiskey_name:'Secret Malt'},{},'PUT');
  const [r,other]=await Promise.all([recap(),recap()]);
  assert.equal(r.data.mode,'ai');
  assert.deepEqual(other.data,r.data);
  assert.match(r.data.story,/Secret Rye.*Secret Malt.*tied for first at 8.5/);
  assert.match(r.data.story,/ranged from 7 to 10/);
  assert.match(r.data.story,/oak \(2 tasters\)/);
  assert.equal(sent[0].store,false);
  assert.doesNotMatch(sent[0].input,/Secret|Glass|Private|personal text|@|103|2026/i);
  await recap();
  assert.equal(sent.length,1);
  await call('tastings/'+first,{...taste,event_pour_id:a,score:10},{},'PUT');
  assert.match((await recap()).data.story,/Secret Rye.*took first place/);
  assert.equal(sent.length,2);
});
test('unfinished tasters block a story until early close, and skips never supply scores',async t=>{
  const call=fixture(t);
  const {id,a,b,member,rate,recap}=await flight(call);
  await rate(a,1,8);
  await rate(a,member,9);
  await call('skips/'+b,{},{},'PUT');
  assert.equal((await recap()).status,409);
  await call('events/'+id+'/end',{},{},'PUT');
  const r=await recap();
  assert.equal(r.data.mode,'local');
  assert.equal(r.data.ratings,2);
  assert.equal(r.data.pours,1);
  assert.match(r.data.story,/averaged 8.5/);
  assert.doesNotMatch(r.data.story,/first place/);
});
test('guest ratings count and invalid AI selections never replace results',async t=>{
  const call=fixture(t,async()=>response(['result','fiction']));
  const {id,a,b,rate,recap}=await flight(call);
  await rate(a,1,8);await rate(b,1,6);
  await call('events/'+id+'/guests',{},{},'PUT');
  const {code}=(await call('state')).data.guestLinks[0];
  const {session}=(await call('guest/join',{code,name:'Alex'})).data;
  assert.equal((await recap()).status,409);
  for(const pour of [a,b])await call('guest/save',{code,session,pour,score:9,notes:'private'});
  const r=await recap();
  assert.equal(r.data.mode,'local');
  assert.equal(r.data.ratings,4);
  assert.match(r.data.story,/Glass A took first place, averaging 8.5/);
  assert.doesNotMatch(r.data.story,/private|fiction|Alex/);
});
test('provider outage still produces an accurate recap',async t=>{
  const call=fixture(t,async()=>{throw Error('offline');});
  const {a,b,member,rate,recap}=await flight(call);
  await rate(a,1,8);await rate(b,1,4);await rate(a,member,8);await call('skips/'+b,{},{},'PUT');await call('events/1/end',{},{},'PUT');
  const r=await recap();
  assert.equal(r.data.mode,'local');
  assert.doesNotMatch(r.data.story,/first place/);
});

test('solo scores stay local even when an AI provider is configured',async t=>{
  let sent=false;
  const call=fixture(t,async()=>{sent=true;throw Error();});
  const {a,b,rate,recap}=await flight(call);
  await rate(a,1,8);await rate(b,1,4);
  assert.equal((await recap()).data.mode,'solo');
  assert.equal(sent,false);
});
