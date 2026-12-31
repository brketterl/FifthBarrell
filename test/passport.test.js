import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createApp} from '../server.js';

test('passport groups releases, protects personal labels and waits for blind reveals',async t=>{
  const app=createApp(':memory:');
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
  const read=async(cookie=host)=>(await call('passport',cookie)).data.bottles;
  const rate=async(data={},cookie=host)=>{
    const r=await call('tastings',cookie,{whiskey_name:'Hill Rye',member_id:1,release:'Batch 1',proof:100,score:8,tasted_on:'2026-12-30',...data});
    assert.equal(r.status,201);
    return r.data.id;
  };
  assert.equal((await call('passport')).status,401);
  assert.deepEqual(await read(),[]);
  await rate({whiskey_name:'HILL  RYE',tasted_on:'2026-11-30'});
  const id=await rate({notes:'Private paragraph'});
  await rate({release:'Batch 2'});
  await rate({proof:99});
  const other=await rate({member_id:member.id},guest);
  const mine=await read();
  assert.equal(mine.length,3);
  assert.equal(mine.find(b=>b.id===id).visits.length,2);
  assert.doesNotMatch(JSON.stringify(mine),/Private paragraph/);
  const save=(cookie,data)=>call('passport',cookie,{id,style:'Rye',region:'Private place',distillery:'Mill',...data},'PUT');
  assert.equal((await save(guest,{})).status,400);
  assert.equal((await save(host,{id:other})).status,400);
  assert.equal((await save(host,{region:'a'.repeat(101)})).status,400);
  assert.equal((await save(host,{})).status,200);
  assert.equal((await read()).find(b=>b.id===id).custom.region,'Private place');
  assert.doesNotMatch(JSON.stringify(await read(guest)),/Private place/);
  assert.doesNotMatch(JSON.stringify((await call('state',host)).data),/Private place/);
  const decide=(cookie,buyAgain,visit=id)=>call('passport',cookie,{id:visit,buyAgain},'PUT');
  assert.equal((await decide(guest,'yes')).status,400);
  assert.equal((await decide(host,'invalid')).status,400);
  assert.equal((await decide(host,'price')).status,200);
  assert.deepEqual((await read()).filter(b=>b.buyAgain).map(b=>b.id),[id]);
  assert.equal((await read(guest))[0].buyAgain,'');
  assert.equal((await decide(guest,'no',other)).status,200);
  await save(host,{region:'Updated'});
  const changed=(await read()).find(b=>b.id===id);
  assert.equal(changed.buyAgain,'price');
  assert.equal(changed.custom.region,'Updated');
  assert.doesNotMatch(JSON.stringify((await call('state',host)).data),/buyAgain/);
  await decide(host,'');
  assert.equal((await read()).find(b=>b.id===id).buyAgain,'');
  assert.equal((await read(guest))[0].buyAgain,'no');
  const event=(await call('events',host,{name:'Friday',event_date:'2026-12-30',tasting_mode:'blind'})).data;
  const add=async name=>(await call('events/'+event.id+'/pours',host,{whiskey_name:name})).data.id;
  const a=await add('Glass X'),b=await add('Mystery pour');
  const hidden=await rate({event_pour_id:a});await rate({event_pour_id:b});
  assert.equal((await decide(host,'yes',hidden)).status,400);
  assert.equal((await read()).length,3);
  await call('pours/'+a+'/reveal',host,{whiskey_name:'River Bourbon'},'PUT');
  const revealed=await read();
  assert.equal(revealed.length,4);
  assert.equal(revealed.find(item=>item.whiskey_name==='River Bourbon').visits[0].blind,true);
  await call('events/'+event.id+'/archive',host,{},'PUT');
  await call('events/'+event.id,host,{},'DELETE');
  assert.equal((await read()).length,4);
  assert.doesNotMatch(JSON.stringify(await read()),/Mystery pour/);
  await save(host,{region:'',distillery:'',style:''});
  assert.doesNotMatch(JSON.stringify(await read()),/Private place/);
});
