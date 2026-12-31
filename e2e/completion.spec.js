import {test,expect} from '@playwright/test';
import http from 'node:http';
import {createApp} from '../server.js';
import {catalog} from '../catalog.js';

test('complete my cabinet on a phone reviews local and requested sourced details',async({page})=>{
  const url='https://example.com/facts';
  let requests=0;
  const app=createApp(':memory:',{openaiLabel:{apiKey:'mock',fetcher:async()=>{
    requests++;
    const facts=[{key:'name',value:'Orchard Test Whiskey',url},{key:'age_years',value:'9',url}];
    return Response.json({status:'completed',output:[{type:'web_search_call',action:{sources:[{url}]}},
      {type:'message',content:[{type:'output_text',text:JSON.stringify({matches:[{reason:'Fixture',facts}]})}]}]});
  }}});
  const server=http.createServer(app.handler);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  const post=async(path,data)=>{
    const res=await page.request.post(base+'/api/'+path,{data});
    expect(res.ok(),path).toBeTruthy();return res.json();
  };
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  try{
    await post('auth/setup',{name:'Host',email:'host@example.com',password:'test'});
    const member=await post('members',{name:'Other'});
    const sample=catalog.find(b=>b.proof>0&&b.distillery&&b.name.length<80);
    const common={member_id:1,remaining:83,rating:'Favorite',member_notes:'Keep this',price:50};
    const local=await post('bottles',{...common,name:sample.name,catalog_id:sample.id});
    const other=await post('bottles',{...common,member_id:member.id,name:'Another cabinet'});
    const ai=await post('bottles',{...common,name:'Orchard Test Whiskey'});
    await page.goto(base);
    await expect(page.locator('#my-profile')).toBeVisible();
    await page.click('#cabinet-nav');
    await page.click('#complete-open');
    await expect(page.locator('[data-complete="'+other.id+'"]')).toHaveCount(0);
    await page.click('[data-complete="'+local.id+'"]');
    const save=page.locator('#complete-form button');
    await expect(save).toBeDisabled();
    for(const width of [320,375,390,430]){
      await page.setViewportSize({width,height:710});
      expect(await page.locator('#complete-dialog').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    }
    await page.check('#complete-form [value=proof]');
    await save.click();
    await expect(page.locator('#complete-status')).toContainText('Saved 1 detail');
    expect(requests).toBe(0);
    await page.click('[data-complete="'+ai.id+'"]');
    await page.click('#complete-ai');
    await expect(page.locator('.fill-fact a')).toHaveAttribute('href',url);
    await page.check('#complete-form [value=age_years]');
    await save.click();
    await expect(page.locator('#complete-status')).toContainText('Saved 1 detail');
    const {bottles}=await (await page.request.get(base+'/api/state')).json();
    expect(bottles.find(b=>b.id===local.id)).toMatchObject({...common,proof:sample.proof,distillery:''});
    expect(bottles.find(b=>b.id===ai.id)).toMatchObject({...common,age_years:9});
    expect(requests).toBe(1);
    expect(errors).toEqual([]);
  }finally{server.closeAllConnections();server.close();app.close();}
});
