import {test,expect} from '@playwright/test';
import http from 'node:http';
import {createApp} from '../server.js';

test('society awards are private by default and sharing can be reversed on a phone',async({page})=>{
  const app=createApp(':memory:'),server=http.createServer(app.handler);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  const post=async(path,data)=>{
    const response=await page.request.post(base+'/api/'+path,{data});
    expect(response.ok(),path).toBeTruthy();
    return response.json();
  };
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  try{
    await post('auth/setup',{name:'Host',email:'host@example.com',password:'test'});
    await page.setViewportSize({width:320,height:710});
    await page.goto(base);
    await expect(page.locator('#my-profile')).toBeVisible();
    const event=await post('events',{name:'Winter',event_date:'2026-12-30',tasting_mode:'open'});
    await post('events/'+event.id+'/pours',{whiskey_name:'River'});
    await page.click('#members-nav');
    await page.click('#open-awards');
    await expect(page.locator('#award-status')).toContainText('private');
    await expect(page.locator('.award-row.earned')).toContainText('Gathering host');
    await expect(page.locator('#award-board')).toContainText('No awards shared');
    await page.click('#award-share');
    await expect(page.locator('#award-board')).toContainText('Host');
    await page.click('#awards .close');
    await page.click('#open-awards');
    await expect(page.locator('#award-share')).toHaveText('Stop sharing my awards');
    for(const width of [320,375,390,430]){
      await page.setViewportSize({width,height:710});
      expect(await page.locator('#awards').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    }
    await page.click('#award-share');
    await expect(page.locator('#award-board')).toContainText('No awards shared');
    expect(errors).toEqual([]);
  }finally{server.closeAllConnections();server.close();app.close();}
});
