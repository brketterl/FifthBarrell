import {createHash} from 'node:crypto';
import {readPhotoBytes} from './photos.js';
import {tastingStages} from './tasting.js';

const vocabulary=new Set([...Object.values(tastingStages).flat(),'Sweet','Smooth','Warm']);
const list=items=>new Intl.ListFormat('en').format(items);
const number=value=>Number(value.toFixed(2)).toString();
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

// Only aggregate facts and controlled vocabulary leave the app. Names are
// substituted locally after the editor chooses a sequence of verified sentences.
function summarize(pours,notes){
  const people=new Set(),mentions=new Map(),rows=[];
  for(const [index,p] of pours.entries()){
    const ratings=notes.filter(n=>n.pour===p.id);
    if(!ratings.length)continue;
    const scores=ratings.map(n=>n.score),low=Math.min(...scores),high=Math.max(...scores);
    const label=[p.whiskey_name,p.release,p.blind_label].filter(Boolean).join(' · ');
    const row={label,count:scores.length,avg:scores.reduce((a,b)=>a+b,0)/scores.length,low,high,gap:high-low,index:index+1};
    rows.push(row);
    for(const note of ratings){
      people.add(note.person);
      const terms=note.notes.split(',').map(x=>x.trim());
      for(const stage of Object.values(JSON.parse(note.flavors)))
        for(const [tag,value] of Object.entries(stage))if(value>=3)terms.push(tag);
      for(const tag of terms)if(vocabulary.has(tag)){
        if(!mentions.has(tag))mentions.set(tag,new Set());
        mentions.get(tag).add(note.person);
      }
    }
  }
  const shared=[...mentions].filter(([,s])=>s.size>1).sort((a,b)=>b[1].size-a[1].size||a[0].localeCompare(b[0])).slice(0,3);
  const group=rows.filter(r=>r.count>=2).sort((a,b)=>b.avg-a.avg);
  const leaders=group.filter(r=>r.avg===group[0].avg);
  const lines={};
  const names=selected=>selected.length>3?selected.length+' pours':list(selected.map(r=>'[P'+r.index+']'));
  if(group.length>=2){
    const top=leaders[0],score=top.avg.toFixed(1)+'/10';
    lines.result=leaders.length>1?names(leaders)+' tied for first at '+score+'.':
      names(leaders)+' took first place, averaging '+score+' across '+top.count+' scores.';
    if(leaders.length===1){
      const second=group.filter(r=>r.avg===group[1].avg);
      const margin=number(top.avg-group[1].avg);
      if(+margin>0&&+margin<=1)lines.chase=names(second)+' finished just '+margin+(margin==='1'?' point':' points')+' behind.';
    }
  }else if(rows.length===1){
    const r=rows[0];
    lines.result=names(rows)+(r.count===1?' received a single score of ':' averaged ')+number(r.avg)+'/10.';
  }else lines.result='The table scored '+rows.length+' pours. A group favorite needs at least two ratings on each of two pours.';
  if(group.length){
    const wide=Math.max(...group.map(r=>r.gap)),tight=Math.min(...group.map(r=>r.gap));
    const split=group.filter(r=>r.gap===wide),close=group.filter(r=>r.gap===tight);
    if(wide>0&&split.length===1){
      const r=split[0];
      lines.split='Scores for '+names(split)+' ranged from '+number(r.low)+' to '+number(r.high)+' out of 10.';
    }
    if(tight===0)lines.agreement=close.length===1?'Everyone who rated '+names(close)+' gave it '+number(close[0].low)+'/10.':'Tasters gave identical scores within each of these pours: '+names(close)+'.';
    else if(tight<wide&&close.length===1)lines.agreement='The table came closest on '+names(close)+', with scores from '+number(close[0].low)+' to '+number(close[0].high)+'.';
  }
  if(shared.length)lines.flavors='Across the flight, '+list(shared.map(([term,s])=>term.toLowerCase()+' ('+s.size+' tasters)'))+' stood out in the shared notes.';
  const labels=Object.fromEntries(rows.map(r=>[r.index,r.label+(rows.some(x=>x!==r&&x.label===r.label)?' · Pour '+r.index:'')]));
  const facts={tasters:people.size,ratings:notes.length,pours:rows.length,lines};
  return {facts,labels};
}

async function edit(facts,{apiKey,model='gpt-5.4-mini',fetcher=fetch}){
  const properties={order:{type:'array',items:{type:'string',enum:Object.keys(facts.lines)}},question:{type:'string'}};
  const response=await fetcher('https://api.openai.com/v1/responses',{
    method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},
    signal:AbortSignal.timeout(20000),redirect:'error',
    body:JSON.stringify({model,store:false,reasoning:{effort:'low'},max_output_tokens:1000,
      instructions:'Edit a brief whiskey club recap for a phone. Choose the strongest story from the verified lines. Return an ordered list of two to four different line keys, including result. Use fewer if needed. Prefer a close finish, a wide split or recurring flavors. Write one warm, specific, open-ended question for the group to discuss about those findings, under 130 characters. No assertions, proper names, numbers, bottle references, bracketed placeholders, or flavors outside the supplied facts. End with a question mark.',
      input:JSON.stringify(facts),text:{format:{type:'json_schema',strict:true,name:'flight_story',schema:{type:'object',properties,required:Object.keys(properties),additionalProperties:false}}}})
  });
  if(!response.ok)throw Error('Unavailable');
  const data=JSON.parse((await readPhotoBytes(response.body,100000)).toString());
  if(data.status!=='completed')throw Error('Incomplete');
  const {order,question}=JSON.parse(data.output.find(x=>x.type==='message').content.find(x=>x.type==='output_text').text);
  if(!Array.isArray(order)||order.length>4||order.length<Math.min(2,Object.keys(facts.lines).length)||
    new Set(order).size!==order.length||!order.includes('result')||order.some(k=>typeof k!=='string'||!Object.hasOwn(facts.lines,k))||
    typeof question!=='string'||!/^([A-Za-z][A-Za-z ,’'—-]{8,128})\?$/.test(question))throw Error('Invalid edit');
  return {order,question};
}

export function setupStory(db,config={}){
  db.exec(`CREATE TABLE IF NOT EXISTS flight_stories(
    event_id INTEGER PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
    fingerprint TEXT NOT NULL, selection TEXT NOT NULL)`);
  const pending=new Map(),retry=new Map();
  function snapshot(id){
    const event=db.prepare('SELECT ended FROM events WHERE id=?').get(id);
    const pours=db.prepare('SELECT id,whiskey_name,release,blind_label,revealed FROM pours WHERE event_id=? ORDER BY id').all(id);
    if(!event||!pours.length||pours.some(p=>!p.revealed))return null;
    const notes=db.prepare(`SELECT t.member_id person,p.id pour,t.score,t.notes,t.flavors FROM tastings t JOIN pours p ON p.id=t.event_pour_id WHERE p.event_id=?
      UNION ALL SELECT -s.guest_id,p.id,s.score,s.notes,'{}' FROM guest_scores s JOIN pours p ON p.id=s.pour_id WHERE p.event_id=? AND s.score IS NOT NULL`).all(id,id);
    if(!notes.length)return null;
    if(!event.ended){
      const roster=db.prepare(`SELECT member_id person,NULL pour FROM flight_attendance WHERE event_id=?
        UNION ALL SELECT -id,NULL FROM flight_guests WHERE event_id=?
        UNION ALL SELECT s.member_id,p.id FROM flight_skips s JOIN pours p ON p.id=s.event_pour_id WHERE p.event_id=?
        UNION ALL SELECT -s.guest_id,p.id FROM guest_scores s JOIN pours p ON p.id=s.pour_id WHERE p.event_id=? AND s.score IS NULL`).all(id,id,id,id);
      const progress=new Map();
      for(const {person,pour} of [...roster,...notes]){
        if(!progress.has(person))progress.set(person,new Set());
        if(pour!=null)progress.get(person).add(pour);
      }
      if([...progress.values()].some(s=>s.size!==pours.length))return null;
    }
    const summary=summarize(pours,notes);
    return {...summary,key:digest(summary)};
  }
  return async function story(id){
    const snap=snapshot(id);
    if(!snap)return null;
    const {facts,labels,key}=snap;
    const eligible=facts.tasters>=2;
    const cached=eligible&&db.prepare('SELECT selection FROM flight_stories WHERE event_id=? AND fingerprint=?').get(id,key);
    let choice=cached&&JSON.parse(cached.selection);
    if(eligible&&!choice&&config.apiKey&&!(retry.get(id)>Date.now())){
      if(pending.has(id)&&pending.get(id).key!==key)return null;
      if(!pending.has(id)){
        const request=edit(facts,config).then(result=>{
          if(snapshot(id)?.key!==key)return;
          db.prepare('INSERT OR REPLACE INTO flight_stories VALUES(?,?,?)').run(id,key,JSON.stringify(result));
          return result;
        }).catch(()=>{retry.set(id,Date.now()+60000);}).finally(()=>pending.delete(id));
        pending.set(id,{key,request});
      }
      choice=await pending.get(id).request;
      if(snapshot(id)?.key!==key)return null;
    }
    const order=choice?.order||Object.keys(facts.lines).slice(0,4);
    return {mode:choice?'ai':eligible?'local':'solo',tasters:facts.tasters,ratings:facts.ratings,pours:facts.pours,
      story:order.map(k=>facts.lines[k].replace(/\[P(\d+)\]/g,(_,n)=>labels[n])).join(' '),
      question:choice?.question||'Which pour would you revisit, and what would you look for the second time?'};
  };
}
