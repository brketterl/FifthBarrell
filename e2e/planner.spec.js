import {test,expect} from '@playwright/test';
import http from 'node:http';
import {createApp} from '../server.js';

test('plan a blind night, RSVP on Home, follow the invite and launch the same event',async({page,browser})=>{
  test.setTimeout(55000);
  const app=createApp(':memory:'),server=http.createServer(app.handler);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  const member=await browser.newContext({viewport:{width:320,height:720},isMobile:true,hasTouch:true});
  const phone=await member.newPage(),errors=[];
  for(const tab of [phone,page])tab.on('pageerror',err=>errors.push(err.message));
  const post=async(tab,path,data)=>{
    const response=await tab.request.post(base+'/api/'+path,{data});
    expect(response.ok(),path).toBeTruthy();
    return response.json();
  };
  try{
    await post(page,'auth/setup',{name:'Host',email:'host@example.com',password:'test'});
    const m=await post(page,'members',{name:'Jordan'});
    const invite=await post(page,'auth/invite',{member_id:m.id});
    await post(phone,'auth/join',{email:'jordan@example.com',password:'test',token:invite.url.split('=')[1]});
    await page.goto(base);
    await page.click('#home-host');
    await page.fill('#event-form [name=name]','January Night');
    await page.selectOption('#event-form [name=tasting_mode]','blind');
    await page.fill('#event-form [name=event_date]','2035-01-19');
    await page.fill('#event-form [name=start_time]','19:00');
    await page.fill('#event-form [name=location]','Club');
    await page.fill('#event-form [name=target]','4');
    await page.click('#event-form [type=submit]');
    await expect(page.locator('.night-head')).toContainText('7:00 PM');
    await page.click('[data-action=edit]');
    await page.fill('#event-form [name=start_time]','19:30');
    await page.click('#event-form [type=submit]');
    await expect(page.locator('.night-head')).toContainText('7:30 PM');
    await phone.goto(base);
    await expect(phone.locator('#home-plan')).toContainText('Club');
    await phone.click('#home-plan [data-reply=maybe]');
    await expect(phone.locator('#home-plan [data-reply=maybe]')).toHaveAttribute('aria-pressed','true');
    await phone.click('#home-plan [data-reply=going]');
    await expect(phone.locator('#home-plan')).toContainText('1 going');
    expect(await phone.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
    await phone.click('#home-tasting');
    await phone.click('[data-action=bring]');
    await phone.fill('#bring-form [name=bottle]','Hidden Rye');
    await phone.click('#bring-form [type=submit]');
    await expect(phone.locator('.night-plan')).toContainText('Hidden Rye');
    await phone.goto(base+'/#plan=1');
    await expect(phone.locator('.night-plan')).toBeVisible();
    expect(await phone.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
    await page.click('#refresh-flight');
    await expect(page.locator('.night-plan')).toContainText('Hidden Rye');
    await page.click('[data-roster] summary');
    await expect(page.locator('[data-roster]')).toContainText('Jordan');
    page.once('dialog',dialog=>dialog.accept());
    await page.click('[data-action=launch]');
    await expect(page.locator('#live-board')).toContainText('Sample 1');
    await page.click('[data-panel=flight]');
    await expect(page.locator('.host-key')).toContainText('Hidden Rye');
    await phone.reload();
    await phone.click('#events-nav');
    await expect(phone.locator('#event-content')).toContainText('Sample 1');
    await expect(phone.locator('.host-key')).toHaveCount(0);
    expect(errors).toEqual([]);
  }finally{
    await member.close();server.closeAllConnections();server.close();app.close();
  }
});
