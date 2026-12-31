import {test,expect} from '@playwright/test';
import http from 'node:http';
import {createApp} from '../server.js';

test('phone host builds, swaps, saves, launches blind and publishes an instant open flight',async({page})=>{
  const app=createApp(':memory:',{openaiLabel:{apiKey:'mock',fetcher:async()=>Response.json({
    status:'completed',output:[{type:'message',content:[{type:'output_text',text:'{"indices":[3,0,2]}'}]}]
  })}});
  const server=http.createServer(app.handler);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  const post=async(path,data)=>{
    const r=await page.request.post(base+'/api/'+path,{data});
    expect(r.ok(),path).toBeTruthy();
    return r.json();
  };
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  try{
    await post('auth/setup',{name:'Host',email:'host@example.com',password:'test'});
    const me=(await (await page.request.get(base+'/api/auth/session')).json()).user.member_id;
    const plan=await post('events',{name:'Blind evening',event_date:'2031-03-01',zone:'America/Chicago',planned:true,tasting_mode:'blind',target:3});
    const instant=await post('events',{name:'Instant',event_date:'2026-12-30'});
    await page.setViewportSize({width:320,height:700});
    await page.goto(base+'/#plan='+plan.id);
    await page.click('[data-builder]');
    await expect(page.locator('#builder-status')).toContainText('No matching');
    await page.click('#builder .close');
    for(const proof of [85,90,95,110,120])
      await post('bottles',{member_id:me,name:'Small Batch '+proof,proof,remaining:50,age_years:proof/5});
    await page.reload();
    await page.click('#events-nav');
    await page.click('[data-builder]');
    await page.selectOption('#builder-theme','proof');
    const names=page.locator('#builder-list h3');
    await expect(names).toHaveText(['Small Batch 85','Small Batch 95','Small Batch 120']);
    await page.click('#builder-ai');
    await expect(page.locator('#builder-status')).toContainText('AI selection');
    await expect(names).toHaveCount(3);
    expect(await page.locator('#builder').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
    const previous=await names.allTextContents();
    await page.selectOption('[data-swap="0"]',{index:1});
    expect(await names.allTextContents()).not.toEqual(previous);
    await page.click('#builder-use');
    await expect(page.locator('[data-builder]')).toContainText('Review lineup');
    await page.reload();
    await page.click('#events-nav');
    await page.click('[data-builder]');
    await expect(page.locator('#builder-status')).toContainText('Saved lineup');
    await page.click('#builder .close');
    page.once('dialog',d=>d.accept());
    await page.click('[data-action=launch]');
    await expect(page.locator('#live-board')).toContainText('Sample 3');
    await expect(page.locator('#live-board')).not.toContainText('Small Batch');
    await page.click('[data-panel=flight]');
    await expect(page.locator('.host-key')).toContainText('Small Batch');
    await page.selectOption('#event-select',String(instant.id));
    await page.click('[data-builder]');
    await page.selectOption('#builder-size','2');
    page.once('dialog',d=>d.accept());
    await page.click('#builder-use');
    await expect(page.locator('.flight-card')).toHaveCount(2);
    await expect(page.locator('[data-builder]')).toHaveCount(0);
    expect(errors).toEqual([]);
  }finally{server.closeAllConnections();server.close();app.close();}
});
