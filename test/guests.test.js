import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createApp} from '../server.js';

test('guest links isolate sessions, pours and member access and expire when closed',async t=>{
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
  const create=async name=>{
    const event=(await call('events',host,{name,event_date:'2026-12-30',tasting_mode:'blind'})).data;
    const pour=(await call('events/'+event.id+'/pours',host,{whiskey_name:'Glass A'})).data;
    return {event,pour:pour.id};
  };
  const {event,pour}=await create('Blind night'),other=await create('Other');
  const path='events/'+event.id,manage=path+'/guests';
  const state=async(cookie=host)=>(await call('state',cookie)).data;
  assert.deepEqual((await state()).guestLinks,[]);
  assert.equal((await call(manage,guest,{},'PUT')).status,403);
  await call(manage,host,{},'PUT');
  const [{code,expires}]=(await state()).guestLinks;
  assert.ok(expires>Date.now()&&expires<=Date.now()+21600000);
  assert.deepEqual((await state(guest)).guestLinks,[]);
  const clock=t.mock.method(Date,'now',()=>expires+1);
  assert.equal((await call('guest/preview','',{code})).status,403);
  clock.mock.restore();
  const send=(action,params={})=>call('guest/'+action,'',{code,...params});
  assert.equal((await send('preview',{code:'wrong'})).status,403);
  assert.deepEqual((await send('preview')).data,{event:{id:event.id,name:'Blind night'}});
  const {session}=(await send('join',{name:'Pat'})).data;
  assert.ok(session);
  assert.equal((await send('join',{name:'pat'})).status,409);
  const second=(await send('join',{name:'Sam'})).data.session;
  assert.equal((await call('state','session='+session)).status,401);
  assert.equal((await send('state')).status,401);
  const entry={session,pour,score:9.5,notes:'Honey'};
  assert.equal((await send('save',{...entry,pour:other.pour})).status,404);
  assert.equal((await send('save',{...entry,score:11})).status,400);
  assert.equal((await send('save',entry)).data.pours[0].score,9.5);
  assert.equal((await send('state',{session:second})).data.pours[0].notes,null);
  await send('save',{session:second,pour,skip:true,notes:''});
  await send('save',{...entry,score:8});
  const result=await state();
  assert.equal(result.members.length,2);
  assert.equal(result.guests.length,2);
  assert.equal(result.skips.length,1);
  assert.equal(result.tastings.length,1);
  assert.equal(result.tastings[0].score,8);
  await call(manage,host,{},'DELETE');
  assert.equal((await send('save',entry)).status,403);
  await call(manage,host,{},'PUT');
  const fresh=(await state()).guestLinks[0].code;
  assert.notEqual(fresh,code);
  await call(path+'/end',host,{},'PUT');
  await call(path+'/end',host,{},'DELETE');
  assert.equal((await send('preview',{code:fresh})).status,403);
  assert.equal((await state()).tastings[0].notes,'Honey');
  assert.equal((await call(path,host,{},'DELETE')).status,409);
  assert.equal((await call(path+'/archive',guest,{},'PUT')).status,403);
  await call(manage,host,{},'PUT');
  assert.equal((await call(path+'/archive',host,{},'PUT')).status,200);
  const archived=await state();
  assert.equal(archived.events.find(e=>e.id===event.id).archived,1);
  assert.equal(archived.guestLinks.length,0);
  assert.equal(archived.tastings[0].event_pour_id,pour);
  assert.equal(archived.tastings[0].notes,'Honey');
  assert.equal(archived.pours.find(p=>p.id===pour).revealed,0);
  assert.equal((await call(path+'/end',host,{},'DELETE')).status,409);
  assert.equal((await call(path+'/archive',guest,{},'DELETE')).status,403);
  assert.equal((await call(path+'/archive',host,{},'DELETE')).status,200);
  assert.equal((await state()).events.find(e=>e.id===event.id).ended,1);
  assert.equal((await state()).tastings[0].notes,'Honey');
  assert.equal((await call(path+'/end',host,{},'DELETE')).status,200);
  await call(path+'/archive',host,{},'PUT');
  await call(path,host,{},'DELETE');
  assert.deepEqual((await state()).guests,[]);
  assert.deepEqual((await state()).tastings,[]);
});
