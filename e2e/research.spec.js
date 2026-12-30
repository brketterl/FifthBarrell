import {test,expect} from '@playwright/test';
import http from 'node:http';
import {createApp} from '../server.js';

test('text search, choice, review, cached reuse and blind flight boundaries',async({page})=>{
  const url='https://producer.example/whiskey';
  let calls=0;
  const matches=['Reserve','Barrel Proof'].map(name=>({reason:'Green label',facts:[
    {key:'name',value:name,url},{key:'proof',value:'103.2',url},
    {key:'distillery',value:'Tentative distillery',url:null},
    {key:'history',value:'Background on the distillery',url}
  ]}));
  const fetcher=async()=>{
    calls++;
    return Response.json({status:'completed',output:[
      {type:'web_search_call',action:{sources:[{url}]}},
      {type:'message',content:[{type:'output_text',text:JSON.stringify({matches})}]}
    ]});
  };
  const app=createApp(':memory:',{openaiLabel:{apiKey:'test',fetcher}});
  const server=http.createServer(app.handler);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  try{
    const post=async(path,data)=>(await page.request.post(base+'/api/'+path,{data})).json();
    await post('auth/setup',{name:'Host',email:'host@example.com',password:'demo'});
    await post('events',{name:'Mystery',event_date:'2026-12-30',tasting_mode:'blind'});
    await page.goto(base);
    await page.click('#home-bottle');
    await page.fill('#lookup','green label');
    await page.click('#ask-bottle');
    expect(calls).toBe(0);
    await page.click('#run-research');
    await page.locator('.research-choice').first().click();
    await expect(page.locator('[data-fact=distillery]')).not.toBeChecked();
    await expect(page.locator('[data-fact=proof]')).toBeChecked();
    await page.click('#apply-research');
    await expect(page.locator('#lookup')).toHaveValue('Reserve');
    await expect(page.locator('#bottle-form [name=proof]')).toHaveValue('103.2');
    await expect(page.locator('#bottle-form [name=distillery]')).toHaveValue('');
    await page.click('#dest-wishlist');
    await page.click('#save-bottle');
    await page.click('#wishes [data-profile]');
    await expect(page.locator('#research-results')).toContainText('Background on the distillery');
    await page.click('#exit-research');
    await page.click('#new-wish');
    await page.fill('#lookup','green label');
    await page.locator('.saved-match').first().click();
    await expect(page.locator('#research-results')).toContainText('Reserve');
    expect(calls).toBe(1);
    await page.click('#exit-research');
    await page.locator('#bottle-dialog .close').first().click();
    await page.click('#events-nav');
    await page.click('#add-pour');
    await expect(page.locator('#ask-pour')).toBeHidden();
  }finally{await new Promise(r=>server.close(r));app.close();}
});
