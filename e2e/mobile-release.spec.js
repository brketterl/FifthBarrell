import {test,expect} from '@playwright/test';
import http from 'node:http';
import {createApp} from '../server.js';

test('phone cabinet, wishlist, cross-tab drafts and live society scores',async({page,context})=>{
  test.setTimeout(60000);
  const app=createApp(':memory:'),server=http.createServer(app.handler);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const errors=[];
  context.on('weberror',e=>errors.push(e.error().message));
  async function post(path,data){
    const result=await context.request.post(base+'/api/'+path,{data});
    expect(result.ok()).toBeTruthy();
    return result.json();
  }
  try{
    await post('auth/setup',{name:'Host',email:'mobile@example.com',password:'test'});
    const guest=await post('members',{name:'Jordan'});
    const flight=await post('events',{name:'December',event_date:'2026-12-01',tasting_mode:'open'});
    const pour=await post('events/'+flight.id+'/pours',{whiskey_name:'Rye'});
    await page.emulateMedia({colorScheme:'dark'});
    await page.goto(base);
    await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
    await page.click('#my-profile');
    await page.click('[data-appearance=light]');
    await page.locator('#profile-dialog').getByRole('button',{name:'Close',exact:true}).click();
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme','light');
    await page.click('#my-profile');
    await page.click('[data-appearance=system]');
    await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
    await page.locator('#profile-dialog').getByRole('button',{name:'Close',exact:true}).click();
    await page.click('#home-palate');
    await page.click('#palate-example');
    await page.click('#find-picks');
    await expect(page.locator('#palate-picks article')).toHaveCount(2);
    await expect(page.locator('[data-pick]')).toHaveCount(0);
    await page.click('#palate-dialog .close');
    await page.click('#home-insights');
    await page.click('#society-preview');
    await expect(page.locator('#society-title')).toHaveText('Sample insights');
    await page.locator('#society-wanted summary').first().click();
    await expect(page.locator('#society-wanted details[open]')).toContainText('Alex');
    for(const width of [320,375,390,430]){
      await page.setViewportSize({width,height:width===320?568:844});
      await expect.poll(()=>page.locator('#society-dialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.querySelector('.close').getBoundingClientRect().bottom<=innerHeight)).toBeTruthy();
    }
    await page.click('#society-dialog .close');
    await page.click('#cabinet-nav');
    await page.click('#cabinet-insights');
    await page.click('#storage-sample');
    await expect(page.locator('#storage-body')).toContainText('Sample cabinet');
    await page.locator('#storage-body .stock-group summary').first().click();
    await expect(page.locator('button.stock-row')).toHaveCount(0);
    for(const width of [320,375,390,430]){
      await page.setViewportSize({width,height:width===320?568:844});
      await expect.poll(()=>page.locator('#storage-dialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.querySelector('.close').getBoundingClientRect().bottom<=innerHeight)).toBeTruthy();
    }
    await page.click('#storage-dialog .close');
    await page.click('#home-nav');
    await page.click('#home-bottle');
    await page.fill('#lookup','Unique house blend test xyz');
    await expect(page.locator('.ai-suggestion')).toBeVisible();
    await page.click('.ai-suggestion');
    await expect(page.locator('#research-query')).toHaveValue('Unique house blend test xyz');
    await page.click('#exit-research');
    await page.fill('#bottle-abv','35');
    await expect(page.locator('#bottle-form [name=proof]')).toHaveValue('70');
    await page.fill('#bottle-form [name=proof]','101.1');
    await expect(page.locator('#bottle-abv')).toHaveValue('50.55');
    for(const width of [320,375,390,430]){
      await page.setViewportSize({width,height:width===320?568:844});
      await expect.poll(()=>page.evaluate(()=>{
        const panel=document.querySelector('.bottle-scroll');
        const save=document.querySelector('#save-bottle').getBoundingClientRect();
        return panel.scrollWidth<=panel.clientWidth+1&&save.bottom<=innerHeight+1&&save.height>=44;
      })).toBeTruthy();
    }
    await page.click('#dest-wishlist');
    await page.click('#save-bottle');
    await page.click('#wish-insights');
    await page.locator('#society-wanted summary').first().click();
    await page.click('[data-report-wish]');
    await expect(page.locator('#wishes [data-wish-group]')).toBeFocused();
    await page.click('[data-acquire]');
    await expect(page.locator('#bottle-abv')).toHaveValue('50.55');
    await page.check('#move-wish');
    await page.click('#save-bottle');
    for(const layout of ['list','shelf']){
      await page.click('#layout-'+layout);
      await expect(page.locator('#layout-'+layout)).toHaveAttribute('aria-pressed','true');
      for(const width of [320,375,390,430]){
        await page.setViewportSize({width,height:844});
        await expect.poll(()=>page.locator('#bottles').evaluate(grid=>{
          const card=grid.querySelector('.bottle-card');
          if(!card)return false;
          return getComputedStyle(grid).gridTemplateColumns.split(' ').length===(grid.dataset.layout==='list'?1:2)
            &&card.scrollWidth<=card.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1;
        })).toBeTruthy();
      }
    }
    await page.click('#cabinet-insights');
    await expect(page.locator('#storage-sample')).toBeHidden();
    await expect(page.locator('#storage-body')).toContainText('101.1 proof');
    await page.click('#storage-dialog .close');
    await page.click('#favorites-only');
    await expect(page.locator('#bottles .bottle-card')).toHaveCount(0);
    await page.fill('#search','zzz');
    await page.click('#home-nav');
    await page.click('#my-cabinet');
    await expect(page.locator('#bottles .bottle-card')).toHaveCount(1);
    await page.click('#home-nav');
    await page.click('#home-bottle');
    await page.fill('#lookup','Unique house blend test xyz');
    await page.click('#duplicate-info summary');
    await expect(page.locator('#duplicate-info')).toContainText('101.1 proof');
    await expect(page.locator('#save-bottle')).toHaveText('Add another bottle');
    await page.locator('#bottle-form .close').first().click();
    await page.click('#events-nav');
    await page.click('[data-panel=live]');
    await page.click('#live-example');
    await expect(page.locator('#live-board')).toContainText('6 of 12');
    await page.click('[data-live-action=simulate]');
    await expect(page.locator('#live-board')).toContainText('7 of 12');
    for(const width of [320,375,390,430]){
      await page.setViewportSize({width,height:width===320?568:844});
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();
    }
    await page.click('#live-example');
    await page.click('[data-live-action=join]');
    await expect(page.locator('#live-board')).toContainText('Host (you)');
    await page.click('[data-live-action=taste]');
    await context.setOffline(true);
    await expect(page.locator('#tasting-form .connection-notice')).toBeVisible();
    await page.fill('#quick-note','Oak');
    await context.setOffline(false);
    await expect(page.locator('#tasting-form .connection-notice')).toBeHidden();
    await page.fill('#taste-score','8');
    const next=await context.newPage();
    await page.close();
    await next.goto(base);
    await next.click('#events-nav');
    await next.click('#resume-flight');
    await expect(next.locator('#quick-note')).toHaveValue('Oak');
    await next.click('#save-taste');
    await next.click('[data-panel=live]');
    await next.click('#live-board summary');
    await expect(next.locator('#live-board')).toContainText('1 of 1 finished');
    await post('tastings',{member_id:guest.id,event_pour_id:pour.id,whiskey_name:'Rye',tasted_on:'2026-12-01',score:6,flavors:{}});
    await expect(next.locator('#live-board')).toContainText('2 of 2 finished',{timeout:11000});
    await expect(next.locator('#live-board details')).toHaveAttribute('open','');
    await next.click('[data-live-action=results]');
    const summary=next.locator('#results-panel .group > summary').first();
    await summary.click();
    await expect(summary).toContainText('7.0 avg');
    await expect(next.locator('.recap h3')).toHaveText('Rye');
    await expect(next.locator('.recap .eyebrow')).toHaveText('Your score');
    await expect(next.locator('#results-panel .group').first()).toHaveAttribute('open','');
    await next.click('#home-nav');
    await next.click('#home-insights');
    await expect(next.locator('#society-body .recap')).toContainText('7.0');
    await next.click('[data-report-pour]');
    await expect(next.locator('#results-panel .group').first()).toHaveAttribute('open','');
    await next.click('#home-nav');
    await next.click('#home-palate');
    await expect(next.locator('#palate-body')).toContainText('1 tasting · 8.0/10 average');
    await next.click('#palate-high');
    await next.locator('#palate-body .palate-row summary').first().click();
    await expect(next.locator('#palate-body .palate-row[open]')).toContainText('Rye');
    for(const width of [320,375,390,430]){
      await next.setViewportSize({width,height:width===320?568:844});
      await expect.poll(()=>next.locator('#palate-dialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.querySelector('.close').getBoundingClientRect().bottom<=innerHeight)).toBeTruthy();
    }
    await next.click('#palate-dialog .close');
    await next.click('#home-journal');
    await next.click('#journal-palate');
    await expect(next.locator('#palate-all')).toHaveAttribute('aria-pressed','true');
    await next.route('**/api/recommendations',route=>route.fulfill({json:{mode:'ai',count:1,picks:[
      {name:'Test Reserve',proof:104,release:'B',source:'Test catalog',reason:'An oak-forward possibility.'}
    ]}}));
    await next.click('#find-picks');
    await next.click('[data-pick="0"]');
    await expect(next.locator('#lookup')).toHaveValue('Test Reserve');
    await expect(next.locator('#bottle-abv')).toHaveValue('52');
    await expect(next.locator('#save-bottle')).toHaveText('Save wish');
    expect((await (await context.request.get(base+'/api/state')).json()).wishes).toHaveLength(0);
    await next.click('#save-bottle');
    await expect(next.locator('#wishes')).toContainText('Test Reserve');
    await next.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
    await context.setOffline(true);
    await next.reload();
    await expect(next.getByRole('link',{name:'Try again'})).toBeVisible();
    await context.setOffline(false);
    await next.getByRole('link',{name:'Try again'}).click();
    await expect(next.locator('#home-view')).toBeVisible();
    expect(errors).toEqual([]);
    await next.close();
  }finally{
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    app.close();
  }
});
