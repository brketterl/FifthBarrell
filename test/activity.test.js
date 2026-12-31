import {test} from 'node:test';
import assert from 'node:assert/strict';
import {activityRows} from '../public/activity.js';

function fixture(){
  return {members:[{id:1,name:'Alex'}],bottles:[],sightings:[],events:[],pours:[],tastings:[],attendance:[],skips:[]};
}
test('activity uses local dates, newest first, with no private fields or duplicate finds',()=>{
  const src=fixture();
  const item={member_id:1,name:'River',release:'B',member_notes:'private',note:'private',location:'private',target:42,price:43};
  src.bottles=[{...item,id:7,created_at:'2026-04-04 04:00:00'},{...item,id:6,from_wish:1,created_at:'2026-04-04 05:00:00'}];
  src.sightings=[{...item,id:1,spotted_at:'2026-04-04 06:00:00'}];
  const rows=activityRows(src,'2026-04-05');
  assert.deepEqual(rows.map(r=>r.kind),['spotted','found','cabinet']);
  assert.equal(rows[0].actor,'Alex');
  assert.equal(rows[0].title,'River · B');
  assert.equal(rows[0].date,new Date('2026-04-04T06:00:00Z').toLocaleDateString('sv-SE'));
  assert.doesNotMatch(JSON.stringify(rows),/private|member_notes|price|location|target/);
  src.sightings=[];
  assert.equal(activityRows(src,'2026-04-05').length,2);
});
test('waits for all tasters or early close, all reveals and a real rating',()=>{
  const src=fixture(),event={id:1,name:'Blind night',event_date:'2026-04-05',blind_mode:1};
  const rows=()=>activityRows(src,'2026-04-05');
  src.events=[event];
  src.pours=[{id:1,event_id:1,revealed:1},{id:2,event_id:1,revealed:0,whiskey_name:'Secret'}];
  src.attendance=[{member_id:-1,event_id:1}];
  src.tastings=[{member_id:1,event_pour_id:1,notes:'private',score:9}];
  src.skips=[{member_id:1,event_pour_id:2}];
  event.ended=1;
  assert.deepEqual(rows(),[]);
  src.pours[1].revealed=1;
  assert.equal(rows().length,1);
  event.ended=0;
  assert.deepEqual(rows(),[]);
  src.tastings.push({member_id:-1,event_pour_id:1},{member_id:-1,event_pour_id:2});
  assert.equal(rows().length,1);
  assert.doesNotMatch(JSON.stringify(rows()),/Secret|private|score|member_id/);
  event.plan={launched:0};
  assert.deepEqual(rows(),[]);
  event.plan.launched=1;
  event.event_date='2026-04-06';
  assert.deepEqual(rows(),[]);
  event.event_date='2026-04-05';event.ended=1;src.tastings=[];
  assert.deepEqual(rows(),[]);
});
