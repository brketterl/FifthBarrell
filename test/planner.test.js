import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createApp} from '../server.js';

test('planning keeps blind commitments private and launches once without checking anyone in',async t=>{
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
  const details={name:'Night',event_date:'2027-04-02',location:'Club',planned:true,tasting_mode:'blind',start_time:'19:15',zone:'America/Chicago',target:4};
  const state=async(cookie=host)=>(await call('state',cookie)).data;
  for(const bad of [{start_time:'25:00'},{zone:'Wrong'},{target:-1},{event_date:'2027-02-30'}])
    assert.equal((await call('events',host,{...details,...bad})).status,400);
  assert.deepEqual((await state()).events,[]);
  const {id}=(await call('events',host,details)).data;
  const plan=(action,data={},cookie=host)=>call('plans/'+id+'/'+action,cookie,data,'PUT');
  assert.equal((await plan('edit',details,guest)).status,403);
  assert.equal((await plan('launch',{count:0},guest)).status,403);
  assert.equal((await plan('reply',{answer:'yes'})).status,400);
  assert.equal((await plan('bottle',{bottle:'Secret A'})).status,409);
  assert.equal((await call('events/'+id+'/pours',host,{whiskey_name:'A'})).status,409);
  for(const path of ['attendance/'+id,'events/'+id+'/guests','events/'+id+'/end'])
    assert.equal((await call(path,host,{},'PUT')).status,409);
  await plan('reply',{answer:'going',member_id:member.id});
  await plan('reply',{answer:'maybe'},guest);
  await plan('bottle',{bottle:'Secret A'});
  const view=(await state(guest)).events[0].plan;
  assert.equal(view.mine,'maybe');
  assert.equal(view.going,1);
  assert.equal(view.count,1);
  assert.deepEqual(view.bottles,[]);
  assert.equal(view.replies,undefined);
  await plan('reply',{answer:'going'},guest);
  await plan('bottle',{bottle:'Secret B'},guest);
  await plan('reply',{answer:'no'},guest);
  assert.equal((await state()).events[0].plan.count,1);
  await plan('edit',{...details,event_date:'2027-04-03',start_time:'18:00'});
  const edited=(await state()).events[0];
  assert.equal(edited.event_date,'2027-04-03');
  assert.equal(edited.plan.start_time,'18:00');
  assert.equal(edited.plan.replies.length,2);
  assert.equal((await plan('launch',{count:2})).status,400);
  assert.equal((await plan('launch',{count:1})).status,200);
  assert.equal((await plan('launch',{count:1})).status,409);
  assert.equal((await plan('reply',{answer:'going'},guest)).status,409);
  const live=await state();
  assert.deepEqual(live.attendance,[]);
  assert.equal(live.pours.length,1);
  assert.equal(live.pours[0].whiskey_name,'Sample 1');
  assert.equal(live.events[0].plan.bottles[0].sample,'Sample 1');
  assert.ok(!JSON.stringify(await state(guest)).includes('Secret A'));
  const open=(await call('events',host,{...details,tasting_mode:'open'})).data.id;
  for(const [action,data] of [['reply',{answer:'going'}],['bottle',{bottle:'Open pour'}],['launch',{count:1}]])
    assert.equal((await call('plans/'+open+'/'+action,host,data,'PUT')).status,200);
  assert.ok((await state(guest)).pours.some(p=>p.whiskey_name==='Open pour'));
});
