import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createApp} from '../server.js';

test('society can share picks while ownership stays with the signed-in member',async t=>{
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
  assert.equal((await call('wishes','',{name:'Test'})).status,401);
  const pick={name:'Sample',release:'A',target:'50.25',note:'Look downtown',member_id:member.id};
  const first=await call('wishes',host,pick);
  assert.equal(first.status,201);
  const item='wishes/'+first.data.id;
  assert.equal((await call('wishes',host,{...pick,name:' sample '})).status,409);
  assert.equal((await call('wishes',guest,pick)).status,201);
  const state=(await call('state',guest)).data;
  assert.equal(state.wishes.length,2);
  assert.notEqual(state.wishes[1].member_id,member.id);
  assert.equal(state.wishes[1].target,50.25);
  assert.equal(state.bottles.length,0);
  const sighting={wish_id:first.data.id,name:pick.name,release:pick.release,price:'47.95',store:'Market',location:'Des Moines',member_id:1};
  assert.equal((await call('sightings','',sighting)).status,401);
  for(const invalid of [{price:0},{price:-9},{price:'3.456'},{store:' '},{location:''},{photo_id:'fake'},{release:'B'}])
    assert.equal((await call('sightings',guest,{...sighting,...invalid})).status,400);
  const posted=await call('sightings',guest,sighting);
  assert.equal(posted.status,201);
  assert.equal(posted.data.recipients,1);
  const path='sightings/'+posted.data.id;
  assert.equal((await call(path,host,null,'DELETE')).status,403);
  assert.equal((await call('state',guest)).data.sightings[0].unread,false);
  await call(path+'/read',guest,{},'PUT');
  const notice=(await call('state',host)).data.sightings[0];
  assert.equal(notice.unread,true);
  assert.equal(notice.member_id,member.id);
  assert.equal(notice.cents,4795);
  await call(path+'/read',host,{},'PUT');
  assert.equal((await call('state',host)).data.sightings[0].unread,false);
  assert.equal((await call('sightings',guest,sighting)).data.recipients,1);
  assert.equal((await call(item,guest,pick,'PUT')).status,403);
  assert.equal((await call(item,guest,null,'DELETE')).status,403);
  assert.equal((await call(item,host,{...pick,release:'B'},'PUT')).status,200);
  assert.equal((await call('state',host)).data.sightings[0].unread,false);
  assert.equal((await call('sightings',host,{...sighting,release:'B'})).data.recipients,0);
  assert.equal((await call(path,guest,null,'DELETE')).status,200);
  assert.equal((await call(item,host,null,'DELETE')).status,200);
  assert.equal((await call('state',guest)).data.wishes.length,1);
  const details={distillery:'Test Distillery',proof:101.5,year:2025,catalog_id:'test:1',age_years:8,size_ml:750,member_notes:'Private',price:99,photo_id:'not-a-photo'};
  const added=await call('wishes',host,{...pick,details});
  assert.equal(added.status,201);
  const updated=(await call('state',guest)).data;
  const own=updated.wishes.find(w=>w.id===added.data.id);
  assert.equal(own.details.proof,101.5);
  assert.equal(own.details.distillery,details.distillery);
  assert.equal(own.details.member_notes,undefined);
  assert.equal(own.details.price,undefined);
  assert.equal(own.details.photo_id,undefined);
  const transfer={...own.details,name:own.name,release:own.release,member_id:own.member_id,remaining:100,remove_wish_id:own.id};
  assert.equal((await call('bottles',guest,{...transfer,member_id:member.id})).status,400);
  assert.equal((await call('bottles',host,{...transfer,release:'Wrong'})).status,400);
  assert.equal((await call('bottles',host,{...transfer,price:-1})).status,400);
  assert.equal((await call('state',host)).data.wishes.length,2);
  assert.equal((await call('bottles',host,transfer)).status,201);
  assert.equal((await call('bottles',host,transfer)).status,400);
  const final=(await call('state',host)).data;
  assert.equal(final.wishes.length,1);
  assert.equal(final.wishes[0].member_id,member.id);
  assert.equal(final.bottles.length,1);
  assert.equal(final.sightings.length,2);
  assert.equal(final.bottles[0].from_wish,1);
  assert.equal(final.bottles[0].proof,101.5);
  assert.equal(final.bottles[0].price,null);
  assert.equal((await call('wishes',host,{...pick,details:{proof:900}})).status,400);
  for(const invalid of [{name:' '},{name:'X',target:-1},{name:'X',target:1.234}])
    assert.equal((await call('wishes',guest,invalid)).status,400);
});
