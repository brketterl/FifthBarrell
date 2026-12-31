import {test,expect} from '@playwright/test';
import http from 'node:http';
import {createApp} from '../server.js';

test('cabinet timeline keeps duplicate bottles separate, logs a tasting and opens the journal',async({page})=>{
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
    const bottle={name:'River Reserve',member_id:1,proof:96,remaining:75,rating:'Favorite',member_notes:'Inventory only'};
    const first=await post('bottles',bottle),other=await post('bottles',bottle);
    const friend=await post('members',{name:'Jordan'});
    const rate=(b,member_id,notes)=>post('tastings',{bottle_id:b.id,whiskey_name:b.name,member_id,notes,score:7,tasted_on:'2025-01-01'});
    await rate(first,1,'Older tasting');
    await rate(first,friend.id,'Jordan tasting');
    await rate(other,1,'Different bottle');
    await page.setViewportSize({width:320,height:710});
    await page.goto(base);
    await expect(page.locator('#my-profile')).toBeVisible();
    await page.click('#cabinet-nav');
    const open=b=>page.click('#bottles [data-bottle="'+b.id+'"]');
    await open(first);
    const panel=page.locator('#bottle-history');
    await expect(panel).toContainText('Older tasting');
    await expect(panel).not.toContainText('Inventory only');
    await page.click('[data-mine=no]');
    await expect(panel).toContainText('Jordan tasting');
    await expect(panel).not.toContainText('Different bottle');
    for(const width of [320,375,390,430]){
      await page.setViewportSize({width,height:710});
      expect(await panel.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    }
    await page.click('#log-bottle');
    await page.click('#scores button:nth-child(9)');
    await page.click('#quick-words button:first-child');
    await page.click('#close-taste');
    await page.click('#close-detail');
    await open(other);
    await page.click('#log-bottle');
    await expect(page.locator('#quick-note')).toHaveValue('');
    await page.click('#close-taste');
    await page.click('#close-detail');
    await open(first);
    await page.click('#log-bottle');
    await expect(page.locator('#quick-note')).toHaveValue('Vanilla');
    await expect(page.locator('#next-taste')).toBeHidden();
    await page.click('#save-taste');
    await expect(panel).toContainText('First score 7 → Latest 9');
    const data=await (await page.request.get(base+'/api/state')).json();
    expect(data.bottles.find(b=>b.id===first.id)).toMatchObject(bottle);
    expect(data.tastings).toHaveLength(4);
    const saved=data.tastings.find(t=>t.score===9);
    expect(saved).toMatchObject({bottle_id:first.id,event_pour_id:null,notes:'Vanilla'});
    await page.click('[data-history-note="'+saved.id+'"]');
    await expect(page.locator('#tasting-history [data-note="'+saved.id+'"]')).toBeVisible();
    expect(errors).toEqual([]);
  }finally{server.closeAllConnections();server.close();app.close();}
});
