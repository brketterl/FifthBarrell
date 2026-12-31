import {test,expect} from '@playwright/test';
import http from 'node:http';
import {createApp} from '../server.js';

test('tonight on mobile handles empty cabinets, samples, real picks, filters and AI fallback',async({page})=>{
  const app=createApp(':memory:'),server=http.createServer(app.handler);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  const post=async(path,data)=>{
    const response=await page.request.post(base+'/api/'+path,{data});
    expect(response.ok(),path).toBeTruthy();
    return response.json();
  };
  const card=page.locator('#night-card'),dialog=page.locator('#tonight');
  try{
    await post('auth/setup',{name:'Host',email:'host@example.com',password:'test'});
    await page.goto(base);
    await page.click('#home-pour');
    await expect(card).toContainText('Start with your cabinet');
    await page.click('#night-demo');
    await expect(card).toContainText('Orchard Reserve');
    await page.click('[data-mode=explore]');
    await expect(card).toContainText('Copper Ridge Rye');
    await page.click('[data-mode=revisit]');
    await expect(card).toContainText('Ember Creek');
    await expect(page.locator('#night-ai')).toBeHidden();
    await page.click('#night-demo');
    await page.click('#night-view');
    await expect(page.locator('#bottle-dialog')).toBeVisible();
    const guest=await post('members',{name:'Guest'});
    for(const [name,member_id,remaining,rating] of [
      ['Empty',1,0,'Favorite'],['Other',guest.id,100,'Favorite'],['My favorite',1,80,'Favorite'],
      ['Long unbroken '+ 'X'.repeat(75),1,65,'']
    ])await post('bottles',{member_id,remaining,rating,name,proof:96});
    await page.reload();
    await page.click('#home-pour');
    await expect(card).toContainText('My favorite');
    await page.click('#night-ai');
    await expect(page.locator('#night-info')).toContainText('unavailable');
    await page.click('#night-next');
    await expect(card).toContainText('Long unbroken');
    for(const width of [320,375,390,430]){
      await page.setViewportSize({width,height:width===320?568:844});
      await expect.poll(()=>dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1)).toBeTruthy();
    }
    await page.selectOption('#night-flavor','sweet');
    await expect(card).toContainText('No recorded match');
    await page.click('#night-view');
    await page.click('#night-view');
    await expect(page.locator('#detail-dialog')).toContainText('My favorite');
  }finally{server.closeAllConnections();await new Promise(r=>server.close(r));app.close();}
});
