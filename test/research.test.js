import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {DatabaseSync} from 'node:sqlite';
import {createApp} from '../server.js';
import {setupResearch,readMatches} from '../research.js';

const url='https://maker.example/reserve';
const fact=(key,value,source=url)=>({key,value,url:source});
const candidate=name=>({reason:'Color and packaging match.',facts:[
  fact('name',name),fact('proof','104.2'),fact('mash_bill','Test grain recipe'),
  fact('retail','$52 · 750 mL · 2026'),fact('msrp','$29','https://unseen.example/a'),
  fact('distillery','Example distillery',null),fact('year','19000'),fact('price','400')
]});
function response(matches){
  return {status:'completed',output:[{type:'web_search_call',action:{sources:[{url}]}},
    {type:'message',content:[{type:'output_text',text:JSON.stringify({matches})}]}]};
}

test('research separates citations, suggestions, unknowns and ambiguous bottles',()=>{
  const results=readMatches(response([candidate('Reserve'),candidate('Single Barrel')]));
  assert.equal(results.length,2);
  const f=results[0].fields;
  assert.equal(f.proof.value,104.2);
  assert.equal(f.retail.url,url);
  assert.equal(f.distillery.url,null);
  for(const key of ['price','msrp','year'])assert.equal(f[key],undefined);
  assert.deepEqual(readMatches(response([])),[]);
});

test('research uses the configured model, caches referenced results and shares in-flight searches',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  let calls=0,body;
  const r=setupResearch(db,{apiKey:'fake',model:'configured-model',fetcher:async(_,init)=>{
    calls++;body=JSON.parse(init.body);
    return Response.json(response([candidate('Fictional Reserve')]));
  }});
  const q={query:'the bottle with the green label',member_notes:'Do not send'};
  const [a,b]=await Promise.all([r.search(q,1),r.search(q,2)]);
  assert.equal(calls,1);assert.equal(a.matches[0].id,b.matches[0].id);
  assert.equal(body.model,'configured-model');assert.equal(body.store,false);
  assert.equal(body.tools[0].type,'web_search');assert.equal(body.text.format.strict,true);
  assert.ok(!JSON.stringify(body).includes('Do not send'));
  assert.equal((await r.search({query:'THE BOTTLE  with the green label'},3)).cached,true);
  assert.equal((await r.search({query:'Fictional Reserve'},4)).cached,true);
  assert.equal(calls,1);
  db.exec('UPDATE bottle_queries SET created=0');
  assert.deepEqual(r.cached(q.query),[]);
  assert.equal(r.profile(a.matches[0].id).fields.name.value,'Fictional Reserve');
});

test('unreferenced names are not reused and failed calls leave the catalog usable',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const q={query:'an amber label'};
  const r=setupResearch(db,{apiKey:'fake',fetcher:async()=>Response.json(response([{facts:[fact('name','Maybe',null)]}]))});
  await r.search(q,1);
  assert.deepEqual(r.cached(q.query),[]);
  await assert.rejects(setupResearch(db).search(q,1),/unavailable/);
  const bad=setupResearch(db,{apiKey:'fake',fetcher:async()=>new Response('',{status:429})});
  await assert.rejects(bad.search(q,1),/could not complete/);
  await assert.rejects(bad.search({query:'a'},1),/Describe/);
});

test('only members can research and saved references follow a wish into the cabinet',async t=>{
  let calls=0;
  const app=createApp(':memory:',{openaiLabel:{apiKey:'fake',fetcher:async()=>{
    calls++;return Response.json(response([candidate('Reserve')]));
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

  const q={query:'green label'};
  assert.equal((await call('research','',q)).status,401);
  await call('catalog?q=green%20label',host);
  assert.equal(calls,0);
  const {data}=await call('research',host,q);
  const id=data.matches[0].id;
  assert.equal((await call('catalog?q=green%20label',host)).data.savedResearch[0].id,id);
  assert.equal((await call('research/'+id)).status,401);
  assert.equal((await call('research/'+id,host)).data.fields.name.value,'Reserve');
  const details={proof:104.2,research_id:id};
  const wish=await call('wishes',host,{name:'Reserve',details});
  const state=(await call('state',host)).data;
  assert.equal(state.wishes[0].details.research_id,id);
  const bottle={name:'Reserve',member_id:state.members[0].id,remaining:100,...details};
  assert.equal((await call('bottles',host,{...bottle,research_id:'missing'})).status,400);
  assert.equal((await call('bottles',host,{...bottle,remove_wish_id:wish.data.id})).status,201);
  const saved=(await call('state',host)).data.bottles[0];
  assert.equal(saved.research_id,id);assert.equal(saved.price,null);assert.equal(saved.member_notes,'');
});
