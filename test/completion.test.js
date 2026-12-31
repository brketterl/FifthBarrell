import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createApp} from '../server.js';

test('cabinet completion verifies sources, ownership, stale edits and AI request scope',async t=>{
  const sent=[];
  const url='https://example.com/whiskey';
  const app=createApp(':memory:',{openaiLabel:{apiKey:'test',fetcher:async(_,init)=>{
    sent.push(JSON.parse(JSON.parse(init.body).input));
    const facts=[{key:'name',value:'Fixture Small Batch',url},{key:'proof',value:'104',url},
      {key:'distillery',value:'Test Mill',url},{key:'age_years',value:'8',url:null},
      {key:'bourbon_notes',value:'Vanilla',url},{key:'price',value:'100',url}];
    return Response.json({status:'completed',output:[{type:'web_search_call',action:{sources:[{url}]}},
      {type:'message',content:[{type:'output_text',text:JSON.stringify({matches:[{reason:'Fixture',facts}]})}]}]});
  }}});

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
  const bottle={member_id:1,name:'Fixture Small Batch',release:'B12',rating:'Favorite',stars:4.5,remaining:64,
    price:88.12,member_notes:'My private notes',bourbon_notes:'My tasting notes'};
  const {id}=(await call('bottles',host,bottle)).data,path='complete/'+id;
  const read=async()=>(await call('state',host)).data.bottles.find(b=>b.id===id);
  const version=(await call(path,host)).data.version;
  assert.equal(sent.length,0);
  assert.equal((await call(path)).status,401);
  assert.equal((await call(path,guest)).status,404);
  assert.equal((await call(path,guest,{version})).status,404);
  const {matches}= (await call(path,host,{version,query:'never send this'})).data;
  assert.equal(sent.length,1);
  assert.equal(sent[0].query,'Fixture Small Batch B12');
  assert.deepEqual(Object.keys(sent[0]).sort(),['catalogHints','query']);
  assert.ok(sent[0].catalogHints.length<=4);
  const match=matches.find(m=>m.kind==='research');
  assert.deepEqual(match.suggestions.map(f=>f.key),['distillery','proof']);
  assert.equal((await call(path,host,{version})).data.cached,true);
  assert.equal(sent.length,1);
  const save=(fields,cookie=host)=>call(path,cookie,{version,fields,kind:match.kind,source:match.id},'PATCH');
  assert.equal((await save(['proof'],guest)).status,404);
  for(const key of ['name','member_notes','bourbon_notes','age_years','remaining','stars','price','release','member_id','rating','bogus']){
    assert.equal((await save(['proof',key])).status,400);
  }
  assert.equal((await read()).proof,null);
  assert.equal((await save(['proof'])).status,200);
  const saved=await read();
  for(const [k,v] of Object.entries(bottle))assert.equal(saved[k],v);
  assert.equal(saved.proof,104);
  assert.equal(saved.distillery,'');
  assert.equal((await save(['distillery'])).status,409);
  await call('bottles/'+id,host,{...bottle,proof:99},'PUT');
  const latest=(await call(path,host)).data;
  assert.ok(latest.matches.find(m=>m.id===match.id).differences.some(d=>d.key==='proof'));
  assert.equal((await call(path,host,{version:latest.version,fields:['distillery'],source:match.id,kind:'research'},'PATCH')).status,400);
  assert.equal((await read()).distillery,'');
});
