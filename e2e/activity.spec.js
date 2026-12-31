import {test,expect} from '@playwright/test';
import http from 'node:http';
import {createApp} from '../server.js';

test('society feed on a narrow phone stays private, filters, refreshes and opens the correct records',async({page})=>{
  const app=createApp(':memory:'),server=http.createServer(app.handler);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  const post=async(path,data)=>{
    const r=await page.request.post(base+'/api/'+path,{data});
    expect(r.ok(),path).toBeTruthy();
    return r.json();
  };
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  try{
    await post('auth/setup',{name:'Host',email:'host@example.com',password:'test'});
    const me=(await (await page.request.get(base+'/api/auth/session')).json()).user.member_id;
    const friend=await post('members',{name:'Casey'});
    await page.setViewportSize({width:320,height:720});
    await page.goto(base);
    await expect(page.locator("#my-profile")).toBeVisible();
    await expect(page.locator('#home-view [aria-controls=activity-dialog]')).toHaveCount(0);
    for(const width of [1024,430,390,375,320]){
      await page.setViewportSize({width,height:720});
      const nav=page.locator('.sidebar .nav');
      await expect(nav).toHaveCount(6);
      expect(await nav.evaluateAll(buttons=>buttons.every(b=>b.clientWidth>=44&&b.clientHeight>=44&&b.scrollWidth<=b.clientWidth+1&&b.getBoundingClientRect().right<=innerWidth))).toBeTruthy();
      if(width<=800){
        const gap=await nav.evaluateAll(buttons=>{
          const labels=buttons.map(b=>{
            const range=document.createRange();
            range.selectNodeContents(b.id==='activity-nav'?b.querySelector('span'):[...b.childNodes].find(n=>n.nodeType===3&&n.textContent.trim()));
            return range.getBoundingClientRect();
          });
          return Math.min(...labels.slice(1).map((label,i)=>label.left-labels[i].right));
        });
        expect(gap,'Navigation label spacing at '+width+'px').toBeGreaterThanOrEqual(4);
      }
      await expect(page.locator('#activity-nav span span')).toBeVisible({visible:width>800});
    }
    await page.click('#cabinet-nav');
    await page.click('.sidebar #activity-nav');
    await page.click('#activity-dialog .close');
    await expect(page.locator('#cabinet-view')).toBeVisible();
    await page.click('#home-nav');
    await page.click('#activity-nav');
    const feed=page.locator('#activity-dialog');
    await expect(feed).toContainText('will appear here');
    const wish={name:'Orchard Rye',release:'2026',note:'PRIVATE wish'};
    const pick=await post('wishes',wish);
    const spot=await post('sightings',{...wish,wish_id:pick.id,price:59,store:'Shop',location:'PRIVATE address'});
    await post('bottles',{...wish,remove_wish_id:pick.id,remaining:100,member_id:me,price:50});
    await post('bottles',{name:'Cask & Field <Reserve>',member_id:friend.id,remaining:100,member_notes:'PRIVATE detail',proof:102});
    const event=await post('events',{name:'Blind night',event_date:'2026-03-01',tasting_mode:'blind'});
    const pour=await post('events/'+event.id+'/pours',{whiskey_name:'Sample 1'});
    await post('tastings',{event_pour_id:pour.id,member_id:me,score:8,notes:'PRIVATE tasting',whiskey_name:'Sample 1',tasted_on:'2026-03-01'});
    await page.click('#activity-refresh');
    await expect(feed).toContainText('Casey added');
    await expect(feed).not.toContainText('PRIVATE');
    await expect(feed).not.toContainText('Blind night');
    await expect(feed).toContainText('found a wishlist bottle');
    expect(await feed.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
    await page.click('[data-activity-filter=cabinet]');
    await page.click('.activity-bottle summary');
    await expect(feed).toContainText('Cask & Field <Reserve>');
    await expect(feed).toContainText('102 proof');
    await page.click('[data-activity=wish]');
    await expect(page.locator('#bottle-form [name=name]')).toHaveValue('Cask & Field <Reserve>');
    await page.keyboard.press('Escape');
    await page.click('#activity-nav');
    await page.click('[data-activity-filter=finds]');
    await expect(feed).not.toContainText('Casey');
    await page.click('[data-activity=spotted]');
    await expect(page.locator('#hunt-history')).toContainText('Shop');
    await page.click('#hunt-dialog .close');
    expect((await page.request.delete(base+'/api/sightings/'+spot.id)).ok()).toBeTruthy();
    expect((await page.request.put(base+'/api/pours/'+pour.id+'/reveal',{data:{whiskey_name:'Revealed'}})).ok()).toBeTruthy();
    await page.click('#activity-nav');
    await page.click('#activity-refresh');
    await expect(feed).toContainText('Blind night');
    await expect(feed.locator('[data-activity=spotted]')).toHaveCount(0);
    await page.click('[data-activity-filter=flight]');
    await page.click('[data-activity=flight]');
    await expect(page.locator('#results-panel')).toContainText('Revealed');
    expect(errors).toEqual([]);
  }finally{server.closeAllConnections();server.close();app.close();}
});
