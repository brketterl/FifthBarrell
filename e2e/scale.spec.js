import {test,expect} from '@playwright/test';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import http from 'node:http';
import {createApp} from '../server.js';

// Synthetic data only. Exercise the real state endpoint and journal in a fresh browser.
function seed(path,count){
  const db=new DatabaseSync(path);
  try{
    db.exec('BEGIN');
    for(let i=2;i<=10;i++)db.prepare('INSERT INTO members(id,name) VALUES(?,?)').run(i,'Member '+i);
    const event=db.prepare('INSERT INTO events(id,name,event_date,host_member_id,ended) VALUES(?,?,?,1,1)');
    const pour=db.prepare('INSERT INTO pours(id,event_id,whiskey_name,distillery,proof) VALUES(?,?,?,?,?)');
    const note=db.prepare(`INSERT INTO tastings(member_id,event_pour_id,whiskey_name,distillery,proof,tasted_on,score,notes,nose_notes,flavors)
      VALUES(?,?,?,?,?,?,?,?,?,?)`);
    for(let e=1;e<=count/50;e++){
      const date=new Date(Date.UTC(2025,0,e)).toISOString().slice(0,10);
      event.run(e,'Flight '+e,date);
      for(let j=1;j<=5;j++){
        const id=(e-1)*5+j,name='Reserve '+id,distillery='Mill '+j;
        pour.run(id,e,name,distillery,90+j);
        for(let m=1;m<=10;m++)note.run(m,id,name,distillery,90+j,date,5+(m+j)%6,
          id===1&&m===1?'Rare orchard':'Vanilla, oak, warm spice on the finish. Sample '+id+' by taster '+m,
          'Caramel and cherries',JSON.stringify({nose:{Caramel:m%6},finish:{Oak:j}}));
      }
    }
    db.exec('COMMIT');
  }finally{db.close();}
}
for(const count of [500,5000])test('journal scaling '+count,async({page})=>{
  test.setTimeout(120000);
  const dir=mkdtempSync(join(tmpdir(),'fb-scale-')),path=join(dir,'test.sqlite');
  const app=createApp(path),server=http.createServer(app.handler);
  try{
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    const base='http://127.0.0.1:'+server.address().port;
    const setup=await page.request.post(base+'/api/auth/setup',{data:{name:'Host',email:'test@example.com',password:'test'}});
    expect(setup.ok()).toBeTruthy();
    seed(path,count);
    await page.goto(base);
    await expect(page.locator('#my-profile')).toBeVisible();
    const metrics=await page.evaluate(async count=>{
      const el=s=>document.querySelector(s);
      const median=ns=>Number(ns.sort((a,b)=>a-b)[Math.floor(ns.length/2)].toFixed(1));
      const times=[];
      let bytes,decoded;
      for(let i=0;i<5;i++){
        const url='/api/state?benchmark='+i,start=performance.now();
        const data=await (await fetch(url)).json();
        times.push(performance.now()-start);
        if(data.tastings.length!==count)throw Error('Fixture mismatch');
        const resource=performance.getEntriesByName(new URL(url,location.href).href).at(-1);
        bytes=resource.encodedBodySize;decoded=resource.decodedBodySize;
      }
      const search=q=>{
        const input=el('#journal-search');
        input.value=q;input.dispatchEvent(new Event('input',{bubbles:true}));
      };
      const measure=action=>{
        const start=performance.now();
        action();
        void el('#tasting-history').offsetHeight;
        return performance.now()-start;
      };
      const open=[],broad=[],specific=[],mine=[];
      let cards;
      for(let i=0;i<5;i++){
        el('#events-nav').click();
        open.push(measure(()=>el('[data-panel=journal]').click()));
        cards=document.querySelectorAll('#tasting-history .tasting-card').length;
        if(!el('#note-count').textContent.startsWith(count+' '))throw Error('Incorrect total');
        broad.push(measure(()=>search('oak')));
        specific.push(measure(()=>search('orchard reserve')));
        if(!el('#tasting-history').textContent.includes('Rare orchard'))throw Error('Oldest note missing');
        el('#home-nav').click();
        mine.push(measure(()=>el('#home-journal').click()));
      }
      return {count,bytes,decoded,stateMs:median(times),openMs:median(open),broadMs:median(broad),specificMs:median(specific),mineMs:median(mine),cards};
    },count);
    console.log('FB_SCALE',JSON.stringify(metrics));
    expect(metrics.cards).toBe(0);
    expect(metrics.bytes).toBeGreaterThan(0);
    expect(metrics.bytes).toBeLessThan(metrics.decoded);
    await page.click('#events-nav');
    await page.click('[data-panel=journal]');
    const first=page.locator('#tasting-history .group').first();
    await first.locator(':scope > summary').click();
    const row=first.locator('.pour-row').first();
    await row.locator(':scope > summary').click();
    await expect(row.locator('.tasting-card')).toHaveCount(10);
    await row.locator(':scope > summary').click();
    await row.locator(':scope > summary').click();
    await expect(row.locator('.tasting-card')).toHaveCount(10);
    await page.click('#home-nav');
    await page.click('#home-journal');
    await page.evaluate(()=>restoreNote(1));
    await expect(page.locator('#tasting-history [data-note="1"]')).toContainText('Rare orchard');
    await expect(page.locator('#tasting-history [data-note="1"]')).toBeVisible();
  }finally{
    server.closeAllConnections();server.close();app.close();rmSync(dir,{recursive:true,force:true});
  }
});
