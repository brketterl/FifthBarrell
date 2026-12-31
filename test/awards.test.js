import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createApp} from '../server.js';

test('awards require consent, protect blind commitments and allow revocation',async t=>{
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
  const read=async c=>(await call('awards',c)).data;
  const share=(c,sharing)=>call('awards',c,{sharing},'PUT');
  assert.equal((await call('awards')).status,401);
  assert.deepEqual(await read(host),{mine:[],shared:[],sharing:false});
  assert.equal((await share(host,'false')).status,400);
  assert.equal((await call('awards',host,{sharing:true,member_id:member.id},'PUT')).status,400);
  const {id}=(await call('events',host,{name:'Night',event_date:'2026-12-30',planned:true,tasting_mode:'blind',zone:'UTC'})).data;
  const plan=(action,c,d)=>call('plans/'+id+'/'+action,c,d,'PUT');
  await plan('reply',guest,{answer:'going'});
  await plan('bottle',guest,{bottle:'Secret'});
  assert.equal((await plan('launch',host,{count:1})).status,200);
  assert.deepEqual((await read(guest)).mine,[]);
  assert.deepEqual((await read(host)).mine,[]);
  const pour=(await call('state',host)).data.pours[0];
  await call('pours/'+pour.id+'/reveal',host,{whiskey_name:'Secret'},'PUT');
  assert.deepEqual((await read(guest)).mine,['contributor']);
  assert.deepEqual((await read(host)).mine,['host']);
  assert.deepEqual((await read(host)).shared,[]);
  await share(guest,true);
  assert.deepEqual((await read(host)).shared,[{name:'Chris',award:'contributor'}]);
  const pick={name:'Rye',release:'A'};
  const wish=(await call('wishes',host,{...pick,member_id:1})).data;
  for(let i=0;i<2;i++)assert.equal((await call('sightings',guest,{...pick,wish_id:wish.id,store:'Shop',location:'City',price:55})).status,201);
  assert.deepEqual((await read(host)).shared,[{name:'Chris',award:'contributor'},{name:'Chris',award:'scout'}]);
  await share(guest,false);
  assert.deepEqual((await read(host)).shared,[]);
  assert.deepEqual((await read(guest)).mine,['contributor','scout']);
});
