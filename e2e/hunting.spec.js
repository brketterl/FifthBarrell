import {test,expect} from '@playwright/test';
import http from 'node:http';
import sharp from 'sharp';
import {createApp} from '../server.js';

test('phone sighting reaches the right hunter, shows photo and moves only their own wish',async({page,browser})=>{
  const app=createApp(':memory:'),server=http.createServer(app.handler);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  const shopper=await browser.newContext({viewport:{width:375,height:812},hasTouch:true,isMobile:true});
  const guest=await shopper.newPage();
  const post=async(tab,path,data)=>{
    const response=await tab.request.post(base+'/api/'+path,{data});
    expect(response.ok(),path).toBeTruthy();
    return response.json();
  };
  try{
    await post(page,'auth/setup',{name:'Host',email:'host@example.com',password:'test'});
    const member=await post(page,'members',{name:'Shopper'});
    const invite=await post(page,'auth/invite',{member_id:member.id});
    await post(guest,'auth/join',{email:'shop@example.com',password:'test',token:invite.url.split('=')[1]});
    const wish={name:'House Reserve',release:'C923',target:65,details:{proof:108}};
    await post(page,'wishes',wish);await post(guest,'wishes',wish);
    await page.goto(base);
    await guest.goto(base);
    await guest.click('#wishlist-nav');
    await guest.click('[data-spot]');
    await guest.fill('#hunt-form [name=store]','Bottle Shop');
    await guest.fill('#hunt-form [name=location]','Downtown');
    await guest.fill('#hunt-form [name=price]','59.99');
    const image=await sharp({create:{width:80,height:100,channels:3,background:'#bb6521'}}).png().toBuffer();
    await guest.setInputFiles('#hunt-photo',{name:'shelf.png',mimeType:'image/png',buffer:image});
    await expect(guest.locator('#hunt-preview')).toBeVisible();
    await guest.click('#hunt-save');
    await expect(guest.locator('#hunt-dialog')).toBeHidden();
    await expect(guest.locator('#hunt-count')).toBeHidden();
    await page.click('#wishlist-nav');
    await expect(page.locator('#hunt-count')).toHaveText('1');
    await expect(page.locator('.hunt-latest')).toContainText('$5.01 below your target');
    await page.click('#hunt-feed');
    await expect(page.locator('#hunt-history')).toContainText('Shopper');
    await page.click('#hunt-history summary');
    await expect.poll(()=>page.locator('#hunt-history img').evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
    for(const width of [320,375,390,430]){
      await page.setViewportSize({width,height:660});
      await expect.poll(()=>page.locator('#hunt-dialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1)).toBeTruthy();
    }
    await page.click('[data-read]');
    await expect(page.locator('#hunt-count')).toBeHidden();
    await page.click('#hunt-history [data-found]');
    await expect(page.locator('#hunt-form [name=price]')).toHaveValue('');
    await page.fill('#hunt-form [name=price]','57.50');
    await page.click('#hunt-save');
    await expect(page.locator('#hunt-dialog')).toBeHidden();
    await page.click('.hunt-link');
    await expect(page.locator('#hunt-history')).toContainText('$57.50');
    await expect(page.locator('#hunt-history')).toContainText('$59.99');
    const state=await (await page.request.get(base+'/api/state')).json();
    expect(state.bottles[0]).toMatchObject({member_id:1,price:57.5,proof:108});
    expect(state.wishes).toHaveLength(1);
    expect(state.wishes[0].member_id).toBe(member.id);
  }finally{await shopper.close();server.closeAllConnections();await new Promise(r=>server.close(r));app.close();}
});
