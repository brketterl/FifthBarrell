import assert from 'node:assert/strict';
import {test} from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {Readable} from 'node:stream';
import sharp from 'sharp';
import {createApp} from '../server.js';

const script=file=>readFileSync(new URL('../public/'+file,import.meta.url),'utf8');
test('standalone app serves its manifest, Apple icon, maskable PNG, theme and worker',async t=>{
  const app=createApp(':memory:');
  t.after(()=>app.close());
  async function get(url){
    const req=Object.assign(Readable.from([]),{headers:{host:'localhost'},url,method:'GET',socket:{}});
    const result={};
    await app.handler(req,{writeHead(status,headers){result.status=status;result.headers=headers;},end(body){result.body=body;}});
    assert.equal(result.status,200,url);
    return result;
  }
  const index=(await get('/')).body.toString();
  assert.match(index,/rel="manifest" href="\/manifest.webmanifest"/);
  assert.match(index,/rel="apple-touch-icon" sizes="180x180" href="\/icon-180.png"/);
  assert.ok(index.indexOf('/appearance.js')<index.indexOf('/styles.css'));
  const res=await get('/manifest.webmanifest');
  assert.equal(res.headers['Content-Type'],'application/manifest+json');
  const manifest=JSON.parse(res.body);
  assert.equal(manifest.display,'standalone');
  assert.equal(manifest.start_url,'/');
  assert.ok(manifest.icons.some(i=>i.purpose==='maskable'));
  for(const icon of [...manifest.icons,{src:'/icon-180.png',sizes:'180x180'}]){
    const png=await get(icon.src);
    assert.equal(png.headers['Content-Type'],'image/png');
    const {width,height}=await sharp(png.body).metadata();
    assert.equal(width+'x'+height,icon.sizes);
  }
  for(const path of ['/sw.js','/appearance.js']){
    const asset=await get(path);
    assert.equal(asset.headers['Content-Type'],'text/javascript');
    assert.equal(asset.headers['Cache-Control'],'no-cache');
  }
});

test('offline fallback handles only failed page navigation and passes through authentication errors',async()=>{
  const listeners={};
  let online=false;
  const self={location:{origin:'https://test.example'},addEventListener:(name,f)=>listeners[name]=f};
  vm.runInNewContext(script('sw.js'),{self,URL,Response,fetch:async()=>{
    if(!online)throw Error('unreachable');
    return new Response('Sign in',{status:401});
  }});
  function load(path,mode='navigate',method='GET'){
    let value;
    listeners.fetch({request:{url:new URL(path,self.location.origin).href,method,mode},respondWith:result=>value=result});
    return value;
  }
  for(const path of ['/api/state','/api/auth/session','/api/photos/1','/app.js','https://other.example/'])assert.equal(load(path),undefined);
  assert.equal(load('/','cors'),undefined);
  assert.equal(load('/','navigate','POST'),undefined);
  const fallback=await load('/');
  assert.match(await fallback.text(),/Try again/);
  assert.equal(fallback.headers.get('cache-control'),'no-store');
  online=true;
  assert.equal((await load('/')).status,401);
});

test('appearance supports device changes, manual override, blocked storage, install prompt and offline status',async()=>{
  const events={},nodes={},memory={};
  const get=k=>nodes[k]??={};
  const modes=['system','light','dark'].map(appearance=>({dataset:{appearance},setAttribute(k,v){this[k]=v;}}));
  const system={matches:true,addEventListener(k,f){this.changed=f;}};
  const document={documentElement:{dataset:{}},querySelector:get,querySelectorAll:q=>q==='[data-appearance]'?modes:[get('offline')],
    addEventListener:(k,f)=>events[k]=f};
  const navigator={onLine:true};
  const ctx={document,navigator,window:{addEventListener:(k,f)=>events[k]=f},matchMedia:q=>q.includes('color-scheme')?system:{matches:false},
    localStorage:{getItem:k=>memory[k],setItem:(k,v)=>memory[k]=v}};
  vm.runInNewContext(script('appearance.js'),ctx);
  const root=document.documentElement.dataset;
  assert.equal(root.theme,'dark');
  events.DOMContentLoaded();
  modes[1].onclick();
  assert.equal(memory['fb:appearance'],'light');
  system.changed();assert.equal(root.theme,'light');
  events.storage({key:'fb:appearance',newValue:'system'});
  assert.equal(root.theme,'dark');
  system.matches=false;system.changed();assert.equal(root.theme,'light');
  ctx.localStorage.setItem=()=>{throw Error('blocked');};
  modes[2].onclick();assert.equal(root.theme,'dark');
  assert.equal(modes[2]['aria-pressed'],'true');
  navigator.onLine=false;events.offline();assert.equal(get('offline').hidden,false);
  navigator.onLine=true;events.online();assert.equal(get('offline').hidden,true);
  assert.equal(get('#install-help').hidden,false);
  let prompts=0;
  events.beforeinstallprompt({preventDefault(){},prompt(){prompts++;},userChoice:Promise.resolve({outcome:'accepted'})});
  assert.equal(prompts,0);
  assert.equal(get('#install-app').hidden,false);
  await get('#install-app').onclick();
  assert.equal(prompts,1);
  assert.equal(get('#installed-app').hidden,false);
});
