import {test,expect} from '@playwright/test';
import http from 'node:http';
import {createApp} from '../server.js';

test('host and live viewer see only published pours, then compare and download the podium',async({page,context})=>{
  test.setTimeout(45000);
  const app=createApp(':memory:'),server=http.createServer(app.handler);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const post=async(path,data)=>{
    const response=await page.request.post(base+'/api/'+path,{data});
    expect(response.ok(),path).toBeTruthy();
    return response.json();
  };
  try{
    await post('auth/setup',{name:'Host',email:'host@example.com',password:'test'});
    const host=(await (await page.request.get(base+'/api/auth/session')).json()).user.member_id;
    const guest=await post('members',{name:'Guest'});
    const event=await post('events',{name:'Blind night',event_date:'2026-12-30',tasting_mode:'blind'});
    for(const [i,whiskey_name] of ['Glass A','Glass B'].entries()){
      const p=await post('events/'+event.id+'/pours',{whiskey_name});
      for(const [member_id,score] of [[host,i?8:9],[guest.id,i?10:6]]){
        await post('tastings',{member_id,event_pour_id:p.id,whiskey_name,tasted_on:'2026-12-30',score,flavors:{}});
      }
    }
    const viewer=await context.newPage();
    await viewer.emulateMedia({reducedMotion:'reduce'});
    for(const tab of [viewer,page]){
      await tab.goto(base);
      await tab.click('#events-nav');
      await tab.click('[data-panel=live]');
      await expect(tab.locator('#live-board')).toContainText('2 of 2 finished');
    }
    for(const [i,name] of ['Copper Ridge','Ember Creek'].entries()){
      await page.click('[data-live-action=reveal]');
      await page.fill('#pour-form [name=whiskey_name]',name);
      page.once('dialog',d=>d.accept());
      await page.click('#pour-form [type=submit]');
      await expect(page.locator('.unveil-count')).toBeVisible();
      await expect(page.locator('#unveil-body')).not.toContainText(name);
      await page.click('#unveil-action');
      await expect(page.locator('#unveil-body')).toContainText(name);
      await expect(viewer.locator('#unveil-body')).toContainText(name,{timeout:11000});
      await expect(viewer.locator('.unveil-count')).toHaveCount(0);
      if(!i)await expect(page.locator('.unveil-winner')).toHaveCount(0);
      else await expect(page.locator('.unveil-winner')).toContainText('Ember Creek');
      await viewer.click('#unveil-action');
      await page.click('#unveil-action');
    }
    const ranks=page.locator('.blind-ranks');
    await expect(ranks.locator('tbody tr').first()).toContainText('Ember Creek');
    await expect(ranks.locator('tbody tr').first().locator('td').last()).toContainText('#2');
    for(const width of [320,375,390,430]){
      await page.setViewportSize({width,height:740});
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();
    }
    const download=page.waitForEvent('download');
    await page.click('[data-share-flight]');
    expect((await download).suggestedFilename()).toBe('fifth-barrel-podium.png');
    await viewer.close();
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));app.close();}
});
