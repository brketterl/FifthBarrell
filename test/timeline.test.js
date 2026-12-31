import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const history=vm.runInNewContext(readFileSync(new URL('../public/timeline.js',import.meta.url),'utf8')+'\nbottleHistory');

test('timeline distinguishes cabinet IDs, groups guest and archived visits and waits for blind reveals',()=>{
  const note={bottle_id:3,whiskey_name:'Reserve',tasted_on:'2026-12-02'};
  const source={events:[{id:4,archived:1}],pours:[{id:7,event_id:4,bottle_id:3,revealed:0,blind_label:'A'}],
    tastings:[{...note,id:1},{...note,id:2,bottle_id:4},{...note,id:3,bottle_id:null},
      {...note,id:4,event_pour_id:7},{...note,id:-1,event_pour_id:7,guest:true,bottle_id:undefined},
      {...note,id:5,tasted_on:'2026-11-01'}]};
  const ids=()=>Array.from(history(source,3),v=>v.note.id);
  assert.deepEqual(ids(),[1,5]);
  source.pours[0].revealed=1;
  assert.deepEqual(ids(),[4,1,-1,5]);
  assert.equal(history(source,3)[0].event.archived,1);
  assert.equal(history(source,3)[0].blind,true);
  assert.deepEqual(Array.from(history(source,4),v=>v.note.id),[2]);
});
