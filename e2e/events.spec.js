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
      await page.locator('.flight-card [data-taste-pour]').first().click();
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
      await click('#save-taste');
      await expect(form).toBeHidden();
    }
    await click('[data-panel=results]');
    await expect(page.locator('#results-panel')).toContainText('8.0 avg');
    await click('#compare-flight');
    await expect(page.locator('#flight-comparison > summary')).toBeFocused();
    await expect(page.locator('.comparison')).toBeInViewport();
    await expect(page.locator('.comparison')).toContainText('3.0/5 (n=2)');
    await expect(page.locator('.comparison')).toContainText('0.0/5 (n=1)');
    await click('[data-panel=journal]');
    await page.fill('#journal-search','Caramel bourbon');
    await click('#tasting-history [data-edit-tasting]');
    await expect(form.locator('[name=nose_notes]')).toHaveValue('Caramel and vanilla');
    await form.locator('[name=score]').fill('8.5');
    await click('#save-taste');
    await expect(form).toBeHidden();
    await click('#tasting-history [data-wish-pour]');
    await click('#save-bottle');
    await expect(page.locator('#bottle-dialog')).toBeHidden();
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
    await click('#archive-event');
    await expect(page.locator('#archive-event')).toHaveText('Restore flight');
    await expect(page.locator('#event-select optgroup option')).toContainText('Society flight');
    await expect(page.locator('#home-events [data-open-event]')).toHaveCount(0);
    await expect(page.locator('#remove-event')).toBeHidden();
    await page.reload();
    await click('#events-nav');
    await click('[data-panel=results]');
    await expect(page.locator('#results-panel')).toContainText('Society Bourbon');
    await click('[data-panel=flight]');
    await click('#archive-event');
    await expect(page.locator('#archive-event')).toHaveText('Archive flight');
    await expect(page.locator('#resume-flight')).toHaveCount(0);
    page.once('dialog',d=>d.accept());
    await click('#archive-event');
    await click('.flight-delete summary');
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

test('phone: an entire flight without typing, including a tab reload',async({page},info)=>{
  test.skip(info.project.name!=='mobile','Mobile viewport checks');
  const app=createApp(':memory:'),server=http.createServer(app.handler);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const post=async(path,data)=>{
    const res=await page.request.post(base+'/api/'+path,{data});
    expect(res.ok()).toBeTruthy();
    return res.json();
  };
  try{
    await post('auth/setup',{name:'Host',email:'host@example.com',password:'test'});
    const event=await post('events',{name:'Phone flight',event_date:'2026-12-01',tasting_mode:'open'});
    for(const whiskey_name of ['First pour','Second pour'])await post('events/'+event.id+'/pours',{whiskey_name});
    const tap=selector=>page.locator(selector).tap();
    await page.goto(base);
    await tap('#events-nav');
    await tap('#resume-flight');
    for(const [width,height] of [[320,568],[375,667],[390,844],[430,932]]){
      await page.setViewportSize({width,height});
      await tap('#scores button:nth-child(8)');
      await expect.poll(()=>page.evaluate(()=>{
        const dialog=document.querySelector('#tasting-dialog');
        const scroll=document.querySelector('#taste-scroll');
        const actions=dialog.querySelectorAll('#scores button,#quick-words button,#save-taste,#next-taste');
        const save=dialog.querySelector('#save-taste').getBoundingClientRect();
        const area=scroll.getBoundingClientRect();
        const buttons=dialog.querySelectorAll('#scores button,#quick-words button');
        return scroll.scrollTop===0&&[...buttons].every(b=>b.getBoundingClientRect().bottom<=area.bottom+1)&&
          scroll.scrollWidth<=scroll.clientWidth+1&&save.bottom<=innerHeight+1&&save.top>=0&&
          [...actions].every(b=>b.offsetWidth>=44&&b.offsetHeight>=44);
      })).toBe(true);
    }
    await tap('#scores button:nth-child(8)');
    await tap('#half-score');
    await tap('#quick-words button:first-child');
    await expect(page.locator('#taste-score')).toHaveValue('8.5');
    await page.reload();
    await tap('#events-nav');
    await tap('#resume-flight');
    await expect(page.locator('#draft-info')).toBeVisible();
    await expect(page.locator('#quick-note')).toHaveValue('Vanilla');
    await tap('#next-taste');
    await expect(page.locator('#tasting-whiskey')).toHaveText('Second pour');
    await expect(page.locator('#next-taste')).toBeHidden();
    await expect(page.locator('#quick-note')).toHaveValue('');
    await page.setViewportSize({width:320,height:568});
    await tap('#scores button:nth-child(7)');
    await tap('#quick-words button:last-child');
    expect(await page.locator('#taste-scroll').evaluate(el=>el.scrollTop)).toBe(0);
    await tap('#save-taste');
    await expect(page.locator('#tasting-dialog')).toBeHidden();
    await expect(page.locator('#resume-flight')).toHaveCount(0);
    const {tastings}=await (await page.request.get(base+'/api/state')).json();
    expect(tastings).toHaveLength(2);
    expect(tastings.find(t=>t.score===7)).toMatchObject({notes:'Warm'});
    expect(tastings.find(t=>t.score===8.5)).toMatchObject({notes:'Vanilla',flavors:{}});
  }finally{
    await new Promise(resolve=>server.close(resolve));
    app.close();
  }
});

test('switching lists keeps the match and never transfers a personal note or price',async({page})=>{
  const app=createApp(':memory:'),server=http.createServer(app.handler);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  try{
    await page.request.post(base+'/api/auth/setup',{data:{name:'Host',email:'test@example.com',password:'test'}});
    await page.goto(base);
    await page.click('#home-bottle');
    await page.fill('#lookup','eagle rare');
    await page.locator('#lookup-results .lookup-result').first().click();
    const name=await page.inputValue('#lookup');
    await page.fill('#bottle-form [name=price]','69');
    await page.click('#bottle-personal summary');
    await page.fill('#bottle-form [name=member_notes]','Personal impression');
    await page.click('#dest-wishlist');
    await expect(page.locator('#lookup')).toHaveValue(name);
    await page.fill('#bottle-form [name=target]','50');
    await page.click('#save-bottle');
    await expect(page.locator('#wishes')).toContainText(name);
    await expect(page.locator('#wishes')).not.toContainText('Personal impression');
    await page.click('[data-acquire]');
    await expect(page.locator('#bottle-form [name=price]')).toHaveValue('');
    await expect(page.locator('#lookup')).toHaveValue(name);
    await page.check('#move-wish');
    await page.click('#save-bottle');
    await expect(page.locator('#bottles')).toContainText(name);
    const state=await (await page.request.get(base+'/api/state')).json();
    expect(state.wishes).toHaveLength(0);
    expect(state.bottles[0]).toMatchObject({name,member_notes:'',price:null});
  }finally{await new Promise(r=>server.close(r));app.close();}
});
