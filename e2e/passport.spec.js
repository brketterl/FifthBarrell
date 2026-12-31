import {test,expect} from '@playwright/test';
import http from 'node:http';
import {createApp} from '../server.js';

test('personal passport on a phone filters bottles, saves a region and returns to the original note',async({page})=>{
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
    const me=(await (await page.request.get(base+'/api/auth/session')).json()).user.member_id;
    await page.setViewportSize({width:320,height:710});
    await page.goto(base);
    await expect(page.locator('#my-profile')).toBeVisible();
    await page.click('#home-palate');
    await page.click('#palate-dialog [data-passport]');
    await expect(page.locator('#passport')).toContainText('Your first stamp');
    const rate=(whiskey_name,notes,distillery)=>post('tastings',{whiskey_name,notes,distillery,member_id:me,tasted_on:'2026-12-31',score:8});
    await rate('Mill Rye','','Mill');
    await rate('Mill Rye','','Mill');
    const target=await rate('Orchard Bourbon','Vanilla and oak','Orchard');
    await page.reload();
    await page.click('#home-journal');
    await page.click('#journal-panel [data-passport]');
    const modal=page.locator('#passport');
    await expect(modal.locator('[data-facet=all] b')).toHaveText('2');
    await expect(modal.locator('[data-facet=style] b')).toHaveText('2');
    await expect(modal.locator('.pass-entry')).toHaveCount(2);
    await page.click('.pass-marks summary');
    await expect(modal.locator('.earned')).toContainText('First impression');
    await page.fill('#pass-search','orchard');
    await expect(modal.locator('.pass-entry')).toHaveCount(1);
    await page.click('.pass-entry > summary');
    await expect(modal.locator('[data-buy]')).toHaveText(['Yes','No']);
    await page.click('[data-buy=no]');
    await expect(modal.locator('[data-buy=no]')).toHaveAttribute('aria-pressed','true');
    await page.click('[data-buy=yes]');
    await expect(modal.locator('[data-buy=yes]')).toHaveAttribute('aria-pressed','true');
    await page.click('.pass-edit summary');
    await page.fill('.pass-edit [name=region]','Kentucky');
    await page.click('.pass-edit button');
    await expect(page.locator('#pass-count')).toHaveText('Passport details saved.');
    for(const width of [320,375,390,430]){
      await page.setViewportSize({width,height:720});
      const layout=await modal.evaluate(el=>{
        const edge=el.getBoundingClientRect().left+el.clientWidth;
        const offenders=[...el.querySelectorAll('*')].filter(n=>n.getBoundingClientRect().right>edge+1)
          .slice(0,8).map(n=>[n.tagName,n.id,n.getAttribute('class'),Math.round(n.getBoundingClientRect().right-edge)]);
        return {overflow:el.scrollWidth-el.clientWidth,offenders};
      });
      expect(layout.overflow,JSON.stringify({width,...layout})).toBeLessThanOrEqual(1);
    }
    await page.click('#passport .close');
    await page.click('#journal-panel [data-passport]');
    await page.selectOption('#buy-filter','yes');
    await expect(modal.locator('.pass-entry')).toHaveCount(1);
    await expect(modal.locator('.buy-label')).toContainText('Buy again? Yes');
    await page.click('.pass-entry > summary');
    await page.click('[data-buy=yes]');
    await expect(modal.locator('.pass-entry')).toHaveCount(0);
    await page.selectOption('#buy-filter','');
    await expect(modal.locator('.pass-entry')).toHaveCount(2);
    await page.click('[data-facet=region]');
    await page.selectOption('#pass-group','kentucky');
    await expect(modal.locator('.pass-entry')).toHaveCount(1);
    await page.click('.pass-entry > summary');
    await page.click('[data-visit="'+target.id+'"]');
    await expect(modal).toBeHidden();
    await expect(page.locator('#tasting-history [data-note="'+target.id+'"]')).toBeVisible();
    expect(errors).toEqual([]);
  }finally{server.closeAllConnections();server.close();app.close();}
});
