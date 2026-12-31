import {test,expect} from '@playwright/test';
import http from 'node:http';
import {createApp} from '../server.js';

test('recover a replaced member invitation, sign in or join with the newest link',async({page,browser})=>{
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
    await phone.addInitScript(()=>{
      Object.defineProperty(navigator,'share',{value:async data=>{window.requestMessage=data;}});
    });
    await post(page,'auth/setup',{name:'Host',email:'host@example.com',password:'test'});
    const person=await post(page,'members',{name:'Jamie'});
    const invite=async()=>base+(await post(page,'auth/invite',{member_id:person.id})).url;
    const old=await invite(),second=await invite();
    await phone.goto(old);
    await expect(phone.locator('#invite-help')).toBeVisible();
    await expect(phone.locator('#auth-form')).toBeHidden();
    expect(phone.url()).not.toContain('invite=');
    await phone.click('#request-invite');
    expect(await phone.evaluate(()=>window.requestMessage)).toEqual({text:await phone.inputValue('#request-text')});
    expect(await phone.inputValue('#request-text')).not.toMatch(/invite=|Jamie|example.com/);
    for(const width of [320,375,390,430]){
      await phone.setViewportSize({width,height:720});
      expect(await phone.locator('#invite-help').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    }
    await phone.click('#invite-login');
    await expect(phone.locator('#auth-title')).toHaveText('Welcome back.');
    await phone.goto(second);
    await expect(phone.locator('#auth-title')).toHaveText('Your seat is waiting.');
    await page.goto(base);
    await page.click('#members-nav');
    await page.click('[data-invite]');
    await expect(page.locator('#invite-dialog')).toBeVisible();
    const latest=await page.inputValue('#invite-link');
    const join=async()=>{
      await phone.fill('#auth-form [name=email]','jamie@example.com');
      await phone.fill('#auth-form [name=password]','test');
      await phone.click('#auth-form [type=submit]');
    };
    await join();
    await expect(phone.locator('#invite-help')).toBeVisible();
    await phone.goto(latest);
    await expect(phone.locator('#auth-title')).toHaveText('Your seat is waiting.');
    await join();
    await expect(phone.locator('#my-profile')).toBeVisible();
    expect(errors).toEqual([]);
  }finally{await member.close();server.closeAllConnections();server.close();app.close();}
});
