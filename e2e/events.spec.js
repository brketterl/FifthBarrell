import {test,expect} from '@playwright/test';
import http from 'node:http';
import {createApp} from '../server.js';

test('rate, compare, find a saved note and share a wish',async({page})=>{
  const app=createApp(':memory:'),server=http.createServer(app.handler);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  const post=async(path,data)=>{
    const response=await page.request.post(base+'/api/'+path,{data});
    expect(response.ok()).toBeTruthy();
    return response.json();
  };
  try{
    await post('auth/setup',{name:'Host',email:'host@example.com',password:'test'});
    const guest=await post('members',{name:'Jordan'});
    await page.goto(base);
    const click=selector=>page.locator(selector).click();
    await click('#home-host');
    await page.fill('#event-form [name=name]','Society flight');
    await click('#event-form [type=submit]');
    for(const name of ['Society Bourbon','Society Rye']){
      await click('#add-pour');
      await page.fill('#pour-form [name=whiskey_name]',name);
      await click('#pour-form [type=submit]');
      await expect(page.locator('#pour-dialog')).toBeHidden();
    }
    const form=page.locator('#tasting-form');
    for(let i=0;i<2;i++){
      await page.locator('[data-taste-pour]').first().click();
      await click('#context summary');
      if(!i)await form.locator('[name=member_id]').selectOption(String(guest.id));
      await click('#guided > summary');
      await form.locator('.tasting-stage summary').first().click();
      await form.locator('[data-descriptor=Vanilla]').selectOption(i?'4':'2');
      if(i){
        await form.locator('.tasting-stage summary').nth(1).click();
        await form.locator('[data-stage=palate][data-descriptor=Sweetness]').selectOption('0');
        await form.locator('[name=nose_notes]').fill('Caramel and vanilla');
      }
      await form.locator('#scores button').nth(i?8:6).click();
      await click('#tasting-form [type=submit]');
      await expect(form).toBeHidden();
    }
    await click('[data-panel=results]');
    await expect(page.locator('#results-panel')).toContainText('8.0 avg');
    await page.locator('#results-panel .group > summary').last().click();
    await expect(page.locator('.comparison')).toContainText('3.0/5 (n=2)');
    await expect(page.locator('.comparison')).toContainText('0.0/5 (n=1)');
    await click('[data-panel=journal]');
    await page.fill('#journal-search','Caramel');
    await click('#tasting-history [data-edit-tasting]');
    await expect(form.locator('[name=nose_notes]')).toHaveValue('Caramel and vanilla');
    await form.locator('[name=score]').fill('8.5');
    await click('#tasting-form [type=submit]');
    await expect(form).toBeHidden();
    await click('#tasting-history [data-wish-pour]');
    await click('#wish-form [type=submit]');
    await expect(page.locator('#wish-dialog')).toBeHidden();
    await page.reload();
    await expect(page.locator('#account-label')).toContainText('Host');
    await click('#wishlist-nav');
    await expect(page.locator('#wishes')).toContainText('Society Bourbon');
    await expect(page.locator('#wishes')).toContainText('Host');
    await click('#events-nav');
    await expect(page.locator('.flight-score').first()).toContainText('8.5');
    await click('[data-panel=journal]');
    await expect(page.locator('#tasting-history')).toContainText('Sweetness 0/5');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    const download=page.waitForEvent('download');
    await click('#export-data');
    expect((await download).suggestedFilename()).toMatch(/fifth-barrel-society/);
    await click('[data-panel=flight]');
    page.once('dialog',d=>d.accept());
    await click('#remove-event');
    await expect(page.locator('.flight-card')).toHaveCount(0);
    await click('[data-panel=journal]');
    await expect(page.locator('#tasting-history')).toContainText('Society Bourbon');
    expect(errors).toEqual([]);
  }finally{
    await new Promise(resolve=>server.close(resolve));
    app.close();
  }
});
