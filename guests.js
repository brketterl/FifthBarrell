import {randomBytes,createHash} from 'node:crypto';
const token=()=>randomBytes(24).toString('base64url');
const hash=value=>createHash('sha256').update(value).digest('hex');

export function setupGuests(db){
  db.exec(`CREATE TABLE IF NOT EXISTS guest_links(
    event_id INTEGER PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
    code TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS flight_guests(
    id INTEGER PRIMARY KEY AUTOINCREMENT,event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    name TEXT NOT NULL COLLATE NOCASE,session_hash TEXT UNIQUE NOT NULL, UNIQUE(event_id,name)
  );
  CREATE TABLE IF NOT EXISTS guest_scores(
    id INTEGER PRIMARY KEY AUTOINCREMENT,guest_id INTEGER NOT NULL REFERENCES flight_guests(id) ON DELETE CASCADE,
    pour_id INTEGER NOT NULL REFERENCES pours(id) ON DELETE CASCADE,score REAL,notes TEXT NOT NULL,
    UNIQUE(guest_id,pour_id)
  );
  CREATE TRIGGER IF NOT EXISTS expire_guest_link AFTER UPDATE OF ended ON events WHEN NEW.ended=1
    BEGIN DELETE FROM guest_links WHERE event_id=NEW.id; END;`);
  function manage(id,user,enable){
    const event=db.prepare('SELECT * FROM events WHERE id=?').get(id);
    if(!event||!user||(user.role!=='admin'&&event.host_member_id!==user.member_id))throw Error('Only the host can manage this flight.');
    if(!enable){db.prepare('DELETE FROM guest_links WHERE event_id=?').run(id);return;}
    if(event.ended)throw Error('Scoring has ended.');
    const existing=db.prepare('SELECT expires FROM guest_links WHERE event_id=?').get(id);
    if(existing?.expires>Date.now())return;
    db.prepare('INSERT OR REPLACE INTO guest_links VALUES(?,?,?)').run(id,token(),Date.now()+6*3600000);
  }
  function handle(action,input,reply){
    const code=typeof input?.code==='string'?input.code:'';
    const event=db.prepare(`SELECT e.id,e.name FROM guest_links l JOIN events e ON e.id=l.event_id
      WHERE l.code=? AND l.expires>? AND e.ended=0`).get(code,Date.now());
    if(!event)return reply(403,{error:'Guest access is closed. Ask the host for a new QR code.'});
    if(action==='preview')return reply(200,{event});
    let session=input.session;
    if(action==='join'){
      const name=typeof input.name==='string'?input.name.trim().replace(/\s+/g,' '):'';
      if(!name||name.length>32)throw Error('Use a display name up to 32 characters.');
      if(db.prepare('SELECT 1 FROM flight_guests WHERE event_id=? AND name=?').get(event.id,name))
        return reply(409,{error:'That guest name is taken. Add an initial or choose another.'});
      if(db.prepare('SELECT count(*) n FROM flight_guests WHERE event_id=?').get(event.id).n>=100)
        return reply(409,{error:'Guest list is full.'});
      session=token();
      db.prepare('INSERT INTO flight_guests(event_id,name,session_hash) VALUES(?,?,?)').run(event.id,name,hash(session));
    }
    const guest=typeof session==='string'&&db.prepare('SELECT id,name FROM flight_guests WHERE event_id=? AND session_hash=?').get(event.id,hash(session));
    if(!guest)return reply(401,{error:'Scan the flight code to join.'});
    if(action==='save'){
      if(!Number.isSafeInteger(input.pour)||!db.prepare('SELECT 1 FROM pours WHERE event_id=? AND id=?').get(event.id,input.pour))
        return reply(404,{error:'This pour is not in the flight.'});
      const score=input.skip===true?null:input.score;
      if(input.skip!==true&&(!Number.isFinite(score)||score<1||score>10||!Number.isInteger(score*2)))
        throw Error('Choose a score between 1 and 10.');
      if(typeof input.notes!=='string'||input.notes.length>500)throw Error('Use up to 500 characters.');
      if(score===null&&db.prepare('SELECT 1 FROM guest_scores WHERE guest_id=? AND pour_id=? AND score IS NOT NULL').get(guest.id,input.pour))
        throw Error('This pour was already scored.');
      db.prepare(`INSERT INTO guest_scores(guest_id,pour_id,score,notes) VALUES(?,?,?,?)
        ON CONFLICT(guest_id,pour_id) DO UPDATE SET score=excluded.score,notes=excluded.notes`)
        .run(guest.id,input.pour,score,score===null?'':input.notes.trim());
    }
    const pours=db.prepare(`SELECT p.id,CASE WHEN p.revealed=0 THEN p.blind_label ELSE p.whiskey_name END AS name,
      p.blind_label AS sample,p.revealed,s.score,s.notes,s.id IS NOT NULL AS done FROM pours p
      LEFT JOIN guest_scores s ON s.pour_id=p.id AND s.guest_id=? WHERE p.event_id=? ORDER BY p.id`).all(guest.id,event.id);
    return reply(200,{event,name:guest.name,pours,...(action==='join'?{session}:{})});
  }
  function project(user){
    const links=user?db.prepare(`SELECT l.* FROM guest_links l JOIN events e ON e.id=l.event_id
      WHERE l.expires>? AND (e.host_member_id=? OR ?='admin')`).all(Date.now(),user.member_id,user.role):[];
    // Negative IDs distinguish guest rows from member records in the read-only flight views.
    const people=db.prepare("SELECT -id id,event_id,name || ' (guest)' name FROM flight_guests").all();
    const scores=db.prepare(`SELECT -s.id id,-s.guest_id member_id,s.pour_id event_pour_id,s.score,s.notes,
      e.event_date tasted_on,p.whiskey_name,p.release FROM guest_scores s JOIN pours p ON p.id=s.pour_id JOIN events e ON e.id=p.event_id`).all();
    return {links,people,attendance:people.map(g=>({event_id:g.event_id,member_id:g.id})),
      skips:scores.filter(s=>s.score===null).map(({member_id,event_pour_id})=>({member_id,event_pour_id})),
      tastings:scores.filter(s=>s.score!==null).map(s=>({...s,guest:true,flavors:{}}))};
  }
  return {manage,handle,project};
}
