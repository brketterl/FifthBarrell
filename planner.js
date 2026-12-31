import {randomInt} from 'node:crypto';
// Scheduled events have no pours until the host launches the flight.
// RSVP and bottle commitments never write live attendance.
export function setupPlanner(db,events,builder){
  db.exec(`CREATE TABLE IF NOT EXISTS plans(
    event_id INTEGER PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
    start_time TEXT NOT NULL,zone TEXT NOT NULL,target INTEGER NOT NULL,launched INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS replies(
    event_id INTEGER REFERENCES plans(event_id) ON DELETE CASCADE,
    member_id INTEGER REFERENCES members(id) ON DELETE CASCADE,
    answer TEXT NOT NULL, PRIMARY KEY(event_id,member_id)
  );
  CREATE TABLE IF NOT EXISTS commitments(
    event_id INTEGER REFERENCES plans(event_id) ON DELETE CASCADE,
    member_id INTEGER REFERENCES members(id) ON DELETE CASCADE,
    bottle TEXT NOT NULL,sample TEXT, PRIMARY KEY(event_id,member_id)
  )`);
  const pending=id=>!!db.prepare('SELECT 1 FROM plans WHERE event_id=? AND launched=0').get(id);
  function schedule(input){
    const {start_time='',zone}=input,target=Number(input.target||0);
    if(typeof start_time!=='string'||(start_time&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(start_time)))throw Error('Choose a valid time.');
    if(typeof zone!=='string'||zone.length>80||!zone)throw Error('Choose a time zone.');
    try{new Intl.DateTimeFormat('en',{timeZone:zone});}catch{throw Error('Choose a valid time zone.');}
    if(!Number.isInteger(target)||target<0||target>50)throw Error('Choose a bottle goal up to 50.');
    return [start_time,zone,target];
  }
  function atomic(fn){
    db.exec('BEGIN IMMEDIATE');
    try{const result=fn();db.exec('COMMIT');return result;}
    catch(e){db.exec('ROLLBACK');throw e;}
  }
  function create(input,user){
    if(input.planned&&!user)throw Error('Sign in to plan a gathering.');
    return atomic(()=>{
      const saved=events.create(input);
      if(user)db.prepare('UPDATE events SET host_member_id=? WHERE id=?').run(user.member_id,saved.id);
      if(input.planned)db.prepare('INSERT INTO plans(event_id,start_time,zone,target) VALUES(?,?,?,?)').run(saved.id,...schedule(input));
      return saved;
    });
  }
  const offered=id=>db.prepare('SELECT * FROM commitments WHERE event_id=? ORDER BY rowid').all(id);
  function launch(event,input){
    const id=event.id,draft=builder.read(id),bottles=offered(id);
    if((input.token||null)!==(draft?.token||null))throw Error('The lineup changed. Refresh before starting.');
    if(input.count!==bottles.length)throw Error('Bottle count changed. Refresh before starting.');
    if(draft){
      draft.picks=builder.validate(draft,bottles);
      bottles.push(...draft.picks);
    }
    if(event.blind_mode){
      for(let i=bottles.length-1;i>0;i--){
        const j=randomInt(i+1);
        [bottles[i],bottles[j]]=[bottles[j],bottles[i]];
      }
    }
    bottles.forEach((b,i)=>{
      const sample='Sample '+(i+1);
      const pour=events.addPour(id,event.blind_mode?{whiskey_name:sample}:{whiskey_name:b.bottle.slice(0,250),bottle_id:b.id});
      if(event.blind_mode){
        if(b.id){b.sample=sample;b.pour_id=pour.id;}
        else db.prepare('UPDATE commitments SET sample=? WHERE event_id=? AND member_id=?').run(sample,id,b.member_id);
      }
    });
    if(draft)builder.finish(id,draft);
    db.prepare('UPDATE plans SET launched=1 WHERE event_id=?').run(id);
  }
  function change(id,action,input,user,send){
    const event=db.prepare('SELECT * FROM events WHERE id=?').get(id);
    if(!user)return send(401,{error:'Please sign in.'});
    if(!event)return send(404,{error:'Gathering not found.'});
    const me=user.member_id;
    if(['edit','launch','lineup'].includes(action)&&event.host_member_id!==me&&user.role!=='admin')
      return send(403,{error:'Only the host can manage this gathering.'});
    if(action==='lineup'){
      const immediate=!db.prepare('SELECT 1 FROM plans WHERE event_id=?').get(id);
      if(event.ended||(!immediate&&!pending(id))||db.prepare('SELECT 1 FROM pours WHERE event_id=?').get(id))
        return send(409,{error:'This flight has already started. Refresh the flight.'});
      if(immediate!==input.immediate||immediate&&!input.picks?.length)return send(409,{error:'Review the flight before publishing.'});
      atomic(()=>{
        builder.store(id,input,offered(id));
        if(immediate){
          db.prepare("INSERT INTO plans(event_id,start_time,zone,target) VALUES(?,'','UTC',0)").run(id);
          launch(event,{count:0,token:builder.read(id).token});
        }
      });
      return send(200,{ok:true});
    }
    if(!pending(id)||event.ended)return send(409,{error:'Planning has closed. Refresh to see the flight.'});
    if(action==='edit'){
      atomic(()=>{
        db.prepare('UPDATE plans SET start_time=?,zone=?,target=? WHERE event_id=?').run(...schedule(input),id);
        events.reschedule(id,input);
      });
    }else if(action==='reply'){
      if(!['going','maybe','no'].includes(input.answer))throw Error('Choose an RSVP.');
      atomic(()=>{
        db.prepare('INSERT OR REPLACE INTO replies VALUES(?,?,?)').run(id,me,input.answer);
        if(input.answer!=='going')db.prepare('DELETE FROM commitments WHERE event_id=? AND member_id=?').run(id,me);
      });
    }else if(action==='bottle'){
      if(typeof input.bottle!=='string'||input.bottle.length>150)throw Error('Use a bottle name up to 150 characters.');
      const name=input.bottle.trim();
      if(!name)db.prepare('DELETE FROM commitments WHERE event_id=? AND member_id=?').run(id,me);
      else{
        if(!db.prepare("SELECT 1 FROM replies WHERE event_id=? AND member_id=? AND answer='going'").get(id,me))
          return send(409,{error:'Choose Going before bringing a bottle.'});
        db.prepare('INSERT OR REPLACE INTO commitments(event_id,member_id,bottle) VALUES(?,?,?)').run(id,me,name);
      }
    }else if(action==='launch'){
      atomic(()=>launch(event,input));
    }
    return send(200,{ok:true});
  }
  function project(rows,user){
    if(!user)return rows;
    const plans=new Map(db.prepare('SELECT * FROM plans').all().map(p=>[p.event_id,p]));
    const replies=db.prepare('SELECT member_id,answer FROM replies WHERE event_id=?');
    const bottles=db.prepare('SELECT member_id,bottle,sample FROM commitments WHERE event_id=? ORDER BY rowid');
    return rows.map(e=>{
      const p=plans.get(e.id);
      if(!p)return e;
      const host=user.member_id===e.host_member_id||user.role==='admin';
      // A contributor must not be able to match their own bottle to a blind sample.
      if(p.launched&&!host)return {...e,plan:{launched:1,host:false}};
      const all=bottles.all(e.id);
      const plan={...p,host,count:all.length,bottles:all.filter(b=>!e.blind_mode||host||b.member_id===user.member_id)};
      if(host){
        const draft=builder.read(e.id);
        if(draft){
          if(p.launched)plan.bottles.push(...draft.picks);
          else plan.lineup=draft;
        }
      }
      if(!p.launched){
        const people=replies.all(e.id);
        plan.going=people.filter(r=>r.answer==='going').length;
        plan.mine=people.find(r=>r.member_id===user.member_id)?.answer||'';
        if(host)plan.replies=people;
      }
      return {...e,plan};
    });
  }
  return {pending,create,change,project};
}
