import {test,expect} from '@playwright/test';
import http from 'node:http';
import sharp from 'sharp';
import jsQR from 'jsqr';
import {createApp} from '../server.js';

test('display QR opens a scoped phone tasting and follows the blind reveal',async({page,browser})=>{
  test.setTimeout(60000);
  const app=createApp(':memory:'),server=http.createServer(app.handler);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const post=async(path,data)=>{
    const response=await page.request.post(base+'/api/'+path,{data});
    expect(response.ok(),path).toBeTruthy();
    return response.json();
  };
  const scan=async()=>{
    const {data,info}=await sharp(await page.locator('#tv-qr').screenshot()).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    return jsQR(new Uint8ClampedArray(data),info.width,info.height)?.data;
  };
  const phone=await browser.newContext({viewport:{width:375,height:812},isMobile:true,hasTouch:true});
  try{
    await post('auth/setup',{name:'Host',email:'host@example.com',password:'test'});
    const host=(await (await page.request.get(base+'/api/auth/session')).json()).user.member_id;
    const event=await post('events',{name:'Blind night',event_date:'2026-12-30',tasting_mode:'blind'});
    const ids=[];
    for(const whiskey_name of ['Glass A','Glass B']){
      const p=await post('events/'+event.id+'/pours',{whiskey_name});
      ids.push(p.id);
      await post('tastings',{member_id:host,event_pour_id:p.id,whiskey_name,tasted_on:'2026-12-30',score:7,flavors:{}});
    }
    await page.setViewportSize({width:1440,height:900});
    await page.goto(base);
    await page.click('#events-nav');
    await page.click('[data-panel=live]');
    await page.click('#open-display');
    expect(await scan()).toBe(base+'/#flight='+event.id);
    await page.click('#tv-exit');
    page.once('dialog',d=>d.accept());
    await page.click('#guest-toggle');
    await expect(page.locator('#guest-toggle')).toHaveText('Turn off guests');
    await page.click('#open-display');
    const url=await scan();
    expect(url).toContain(base+'/guest#');
    const g=await phone.newPage();
    await g.goto(url);
    await g.fill('#guest-join [name=name]','Alex');
    await g.click('#guest-join button');
    await g.click('#guest-scores button:nth-child(9)');
    expect(await g.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
    await g.fill('#guest-rate textarea','Hidden text');
    await g.click('#guest-rate .primary');
    await expect(g.locator('#guest-progress')).toContainText('1 of 2');
    await g.click('#guest-skip');
    await expect(g.locator('#guest-progress')).toContainText('2 of 2');
    // Both pours need two ratings to qualify for the podium.
    await g.click('#guest-list button:nth-child(2)');
    await g.click('#guest-scores button:nth-child(6)');
    await g.click('#guest-rate .primary');
    await expect(g.locator('#guest-list')).toContainText('6/10');
    await g.reload();
    await expect(g.locator('#guest-list')).toContainText('9/10');
    await expect(page.locator('#tv-stage')).toContainText('Alex (guest)',{timeout:9000});
    await expect(page.locator('#tv-stage')).not.toContainText('Hidden text');
    for(const [i,whiskey_name] of ['Copper Ridge','Ember Creek'].entries()){
      expect((await page.request.put(base+'/api/pours/'+ids[i]+'/reveal',{data:{whiskey_name}})).ok()).toBeTruthy();
    }
    await expect(page.locator('.tv-winner')).toContainText('Copper Ridge',{timeout:24000});
    await page.request.delete(base+'/api/events/'+event.id+'/guests');
    await g.click('#guest-refresh');
    await expect(g.locator('#guest-title')).toHaveText('Flight unavailable');
  }finally{
    await phone.close();
    server.closeAllConnections();server.close();app.close();
  }
});
