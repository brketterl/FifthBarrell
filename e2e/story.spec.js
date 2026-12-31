import {test,expect} from '@playwright/test';
import http from 'node:http';
import {createApp} from '../server.js';

test('phone recap shares the group story and leaves personal scores behind',async({page})=>{
  let calls=0;
  const app=createApp(':memory:',{openaiLabel:{apiKey:'test',fetcher:async()=>{
    calls++;
    const choice={order:['result','split','flavors'],question:'Which pour would you pick for a second tasting?'};
    return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(choice)}]}]});
  }}});
  const server=http.createServer(app.handler);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  const post=async(path,data)=>{
    const response=await page.request.post(base+'/api/'+path,{data});
    expect(response.ok(),path).toBeTruthy();
    return response.json();
  };
  try{
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    await page.setViewportSize({width:320,height:700});
    await page.addInitScript(()=>Object.defineProperty(navigator,'share',{value:async data=>{window.shared=data.text;}}));
    await post('auth/setup',{name:'Private Host',email:'host@example.com',password:'test'});
    const me=(await (await page.request.get(base+'/api/auth/session')).json()).user.member_id;
    const member=await post('members',{name:'Private Friend'});
    const event=await post('events',{name:'Friday tasting',event_date:'2026-12-30',tasting_mode:'blind'});
    for(const [i,whiskey_name] of ['Glass A','Glass B'].entries()){
      const p=await post('events/'+event.id+'/pours',{whiskey_name});
      for(const [member_id,score] of [[me,i?9:8],[member.id,i?5:10]]){
        await post('tastings',{member_id,event_pour_id:p.id,whiskey_name,tasted_on:'2026-12-30',score,notes:'Oak, private memory'});
      }
    }
    await page.goto(base);
    await page.click('#events-nav');
    await page.click('[data-panel=results]');
    await expect(page.locator('[data-story]')).toHaveCount(0);
    for(const [i,whiskey_name] of ['Copper Ridge','Ember Creek'].entries()){
      expect((await page.request.put(base+'/api/pours/'+(i+1)+'/reveal',{data:{whiskey_name}})).ok()).toBeTruthy();
    }
    await page.click('#refresh-flight');
    await page.click('[data-story]');
    await expect(page.locator('#story-copy')).toContainText('Copper Ridge');
    await expect(page.locator('#story-personal')).toContainText('Ember Creek');
    await expect(page.locator('#story-status')).toContainText('AI-edited');
    expect(await page.locator('#story').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBeTruthy();
    await page.click('#story-share');
    const shared=await page.evaluate(()=>window.shared);
    expect(shared).toContain('Copper Ridge');
    expect(shared).not.toMatch(/private|your favorite|other tasters/i);
    await page.click('#story .close');
    await page.click('[data-story]');
    await expect(page.locator('#story-body')).toBeVisible();
    expect(calls).toBe(1);
    expect(errors).toEqual([]);
  }finally{server.closeAllConnections();server.close();app.close();}
});
