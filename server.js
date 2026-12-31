import {setupCompletion} from './completion.js';
import {setupAwards} from './awards.js';
import {setupPassport} from './passport.js';
import {setupBuilder} from './flight-builder.js';
import {setupStory} from './story.js';
import {setupPlanner} from './planner.js';
import http from 'node:http';
import {gzip} from 'node:zlib';
import {promisify} from 'node:util';
import { createHash, timingSafeEqual, randomUUID } from 'node:crypto';
import { setupAuth } from './auth.js';
import { requestSecurity } from './request-security.js';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { searchCatalog, catalog } from './catalog.js';
import { setupTastings, tastingStages } from './tasting.js';
import { setupEvents } from './events.js';
import {searchLabel} from './label-search.js';
import {setupGuests} from './guests.js';
import {setupHunts} from './hunts.js';
import {setupPhotos,readPhotoBytes} from './photos.js';
import {setupRecommendations} from './recommendations.js';
import {setupResearch} from './research.js';
import {setupLabelAI} from './label-ai.js';
import {loadOpenAIConfig} from './openai-config.js';

const compress=promisify(gzip);
async function sendState(req,res,state){
  const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Accept-Encoding'};
  const json=JSON.stringify(state);
  // Keep small responses and clients that decline gzip on the plain JSON path.
  const accepts=(req.headers['accept-encoding']||'').split(',').some(item=>
    /^gzip(?:\s*;\s*q\s*=\s*(?:1(?:\.0*)?|0\.\d*[1-9]\d*))?$/i.test(item.trim()));
  let payload=json;
  if(accepts&&json.length>=16384){
    payload=await compress(json,{level:4});
    headers['Content-Encoding']='gzip';
  }
  res.writeHead(200,headers);
  res.end(payload);
}
const root = dirname(fileURLToPath(import.meta.url));
export const ratings = ['Favorite', 'Daily Drinker', 'Just OK', 'Do not Buy Again'];
export function createApp(dbPath = join(root, 'data', 'society.sqlite'), {allowUnconfigured = false, accessPassword, requireAuth = false, publicOrigin, photoFetch, openaiLabel} = {}) {
  const security=requestSecurity(publicOrigin);
  const labelAI=setupLabelAI(openaiLabel);
  if(requireAuth&&!accessPassword)throw new Error('ACCESS_PASSWORD is required when REQUIRE_AUTH=true.');
  const digest=value=>createHash('sha256').update(value).digest();
  const expectedAuth=accessPassword?digest(`society:${accessPassword}`):null;
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  // SQLite counts writes on this connection. data_version tracks other connections.
  const instance=randomUUID();
  const changes=db.prepare('SELECT total_changes() AS writes, data_version AS external FROM pragma_data_version');
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS members (id INTEGER PRIMARY KEY, name TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS bottles (id INTEGER PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    name TEXT NOT NULL, distillery TEXT NOT NULL DEFAULT '', proof REAL, year INTEGER, rating TEXT NOT NULL,
    remaining REAL NOT NULL, price REAL, bourbon_notes TEXT NOT NULL DEFAULT '', member_notes TEXT NOT NULL DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP);`);
  db.exec(`CREATE TABLE IF NOT EXISTS wishes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    name TEXT NOT NULL COLLATE NOCASE, release TEXT NOT NULL COLLATE NOCASE,
    target REAL, note TEXT NOT NULL, UNIQUE(member_id,name,release)
  )`);
  if(!db.prepare('PRAGMA table_info(wishes)').all().some(c=>c.name==='details'))
    db.exec("ALTER TABLE wishes ADD COLUMN details TEXT NOT NULL DEFAULT '{}'");
  const tastings=setupTastings(db);
  const events=setupEvents(db);
  db.exec(`CREATE TABLE IF NOT EXISTS flight_attendance (
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    PRIMARY KEY(event_id,member_id)
  )`);
  if(!db.prepare('PRAGMA table_info(events)').all().some(c=>c.name==='ended'))
    db.exec('ALTER TABLE events ADD COLUMN ended INTEGER NOT NULL DEFAULT 0');
  db.exec(`CREATE TABLE IF NOT EXISTS flight_skips (
    event_pour_id INTEGER NOT NULL REFERENCES pours(id) ON DELETE CASCADE,
    member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    PRIMARY KEY(event_pour_id,member_id)
  )`);
  if(!db.prepare('PRAGMA table_info(events)').all().some(c=>c.name==='archived'))
    db.exec('ALTER TABLE events ADD COLUMN archived INTEGER NOT NULL DEFAULT 0');
  const pourFlight=db.prepare('SELECT e.ended FROM events e JOIN pours p ON p.event_id=e.id WHERE p.id=?');
  const locked={error:'Scoring has ended. Ask the host to reopen the flight.'};
  const research=setupResearch(db,openaiLabel);
  const recommend=setupRecommendations(db,catalog,openaiLabel);
  const photos=setupPhotos(db,photoFetch);
  const hunts=setupHunts(db,photos);
  const bottleColumns=new Set(db.prepare('PRAGMA table_info(bottles)').all().map(c=>c.name));
  for(const [name,type] of [['research_id','TEXT'],['stars','REAL CHECK(stars BETWEEN 0.5 AND 5 AND stars*2=CAST(stars*2 AS INTEGER))'],['catalog_id','TEXT'],['age_years','REAL'],['size_ml','REAL'],['release','TEXT'],['label','TEXT'],['expression','TEXT'],['photo_id','TEXT REFERENCES photos(id) ON DELETE SET NULL']])if(!bottleColumns.has(name))db.exec(`ALTER TABLE bottles ADD COLUMN ${name} ${type}`);
  // Preserve ratings from the original whole-star column while widening its constraint.
  if(db.prepare('PRAGMA table_info(bottles)').all().find(c=>c.name==='stars')?.type==='INTEGER'){
    db.exec(`BEGIN; ALTER TABLE bottles RENAME COLUMN stars TO legacy_stars;
      ALTER TABLE bottles ADD COLUMN stars REAL CHECK(stars BETWEEN 0.5 AND 5 AND stars*2=CAST(stars*2 AS INTEGER));
      UPDATE bottles SET stars=legacy_stars; COMMIT;`);
  }
  if(!bottleColumns.has('from_wish'))db.exec('ALTER TABLE bottles ADD COLUMN from_wish INTEGER NOT NULL DEFAULT 0');
  const auth=setupAuth(db,security);
  const guests=setupGuests(db);
  const story=setupStory(db,openaiLabel);
  const builder=setupBuilder(db,openaiLabel);
  const planner=setupPlanner(db,events,builder);
  const catalogById=new Map(catalog.map(b=>[b.id,b]));
  const awards=setupAwards(db);
  const complete=setupCompletion(db,catalogById,research,bottle,!!openaiLabel?.apiKey);
  const passport=setupPassport(db,catalogById);
  const withLabel=row=>({...row,...('photo_id' in row?{photo:photos.info(row.photo_id)}:{}),label:row.label??catalogById.get(row.catalog_id)?.label??'',expression:row.expression??catalogById.get(row.catalog_id)?.expression??''});
  const send = (res, status, body) => { res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}); res.end(JSON.stringify(body)); };
  async function body(req,limit=65536) {
    if(req.savedBody)return req.savedBody;
    let value=''; for await (const part of req) { value += part; if (value.length>limit) throw new Error('Request is too large.'); }
    try { return JSON.parse(value); } catch { throw new Error('Please send valid JSON.'); }
  }
  function bottle(input,user,existingPhoto) {
    const result = {};
    for (const key of ['name','distillery','bourbon_notes','member_notes','release','label','expression']) {
      if (input[key] != null && typeof input[key] !== 'string') throw new Error('Invalid text field.');
      result[key]=(input[key] || '').trim();
      if (result[key].length>10000) throw new Error('Text is too long.');
    }
    if (!result.name) throw new Error('Bottle name is required.');
    if(input.catalog_id!=null&&typeof input.catalog_id!=='string')throw new Error('Invalid catalog reference.');
    if(Object.hasOwn(input,'photo_id')){
      if(input.photo_id!==null&&typeof input.photo_id!=='string')throw Error('Choose a valid bottle photo.');
      result.photo_id=input.photo_id||null;
      if(result.photo_id){const photoOwner=photos.owner(result.photo_id);if(photoOwner==null||(!user||user.role!=='admin'&&photoOwner!==user.member_id&&existingPhoto!==result.photo_id))throw Error('Choose your own uploaded photo or an image from search.');}
    }
    if(Object.hasOwn(input,'research_id')){
      const id=input.research_id||null;
      if(id&&(typeof id!=='string'||!research.profile(id)))throw Error('Invalid bottle reference.');
      result.research_id=id;
    }
    result.catalog_id=input.catalog_id?.trim()||null;
    if(result.catalog_id?.length>250)throw new Error('Catalog reference is too long.');
    if (input.rating!=null && input.rating!=='' && !ratings.includes(input.rating)) throw new Error('Choose a bottle preference.');
    result.rating=input.rating||'';
    const stars=input.stars;
    if(stars==null||stars==='')result.stars=null;
    else {
      if(!['number','string'].includes(typeof stars)||!Number.isInteger(Number(stars)*2)||Number(stars)<0.5||Number(stars)>5)throw new Error('Choose a star rating from 0.5 to 5 in half-star increments.');
      result.stars=Number(stars);
    }
    for (const [key,min,max,optional] of [['member_id',1,Number.MAX_SAFE_INTEGER,false],['proof',0,200,true],['year',1700,2200,true],['remaining',0,100,false],['price',0,10000000,true],['age_years',0,200,true],['size_ml',1,100000,true]]) {
      const raw=input[key];
      if (optional && (raw==null || raw==='')) { result[key]=null; continue; }
      if (raw==null || raw==='' || typeof raw==='boolean') throw new Error(`Please enter ${key.replace('_',' ')}.`);
      const n=Number(raw);
      if (!Number.isFinite(n)||n<min||n>max||(['year','member_id'].includes(key)&&!Number.isInteger(n))) throw new Error(`Invalid ${key.replace('_',' ')}.`);
      result[key]=n;
    }
    if (!db.prepare('SELECT id FROM members WHERE id=?').get(result.member_id)) throw new Error('Choose an existing member.');
    return result;
  }
  const handler = async (req,res) => {
    const url = new URL(req.url,'http://localhost');
    try {
      if(url.pathname==='/health'&&['GET','HEAD'].includes(req.method)){db.prepare('SELECT 1').get();return send(res,200,{ok:true});}
      // The shared gate protects first-run setup only. Member accounts take over afterward.
      if(expectedAuth&&!auth.enabled()){
        const header=req.headers.authorization||'';
        const supplied=/^Basic [A-Za-z0-9+/]+=*$/i.test(header)?Buffer.from(header.slice(6),'base64').toString('utf8'):'';
        if(!timingSafeEqual(digest(supplied),expectedAuth)){res.writeHead(401,{'WWW-Authenticate':'Basic realm="Fifth Barrel Society", charset="UTF-8"','Cache-Control':'no-store'});return res.end('Sign in with the society username and shared password.');}
      }
      const guestAction=url.pathname.match(/^\/api\/guest\/(preview|join|state|save)$/);
      if(guestAction&&req.method==='POST'){
        if(!auth.enabled()||!security.acceptsOrigin(req))return send(res,403,{error:'Access denied.'});
        return guests.handle(guestAction[1],await body(req,4096),(status,value)=>send(res,status,value));
      }
      if(await auth.handle(req,res,url,body,send))return;
      const user=auth.user(req);
      if(url.pathname.startsWith('/api/')&&!auth.enabled()&&!allowUnconfigured){
        if(url.pathname==='/api/state'&&req.method==='GET')return send(res,200,{members:db.prepare('SELECT id,name FROM members ORDER BY name').all()});
        return send(res,403,{error:'Create the society administrator account first.'});
      }
      if(url.pathname.startsWith('/api/') && auth.enabled()){
        if(!user)return send(res,401,{error:'Please sign in to your society account.'});
        if(!['GET','HEAD'].includes(req.method)){
          if(!security.acceptsOrigin(req))return send(res,403,{error:'Invalid request origin.'});
          const admin=user.role==='admin';
          const owned=(table,id)=>db.prepare(`SELECT member_id FROM ${table} WHERE id=?`).get(Number(id))?.member_id===user.member_id;
          const host=id=>db.prepare('SELECT host_member_id FROM events WHERE id=?').get(Number(id))?.host_member_id===user.member_id;
          const parts=url.pathname.split('/');
          if(parts[2]==='members'&&!admin)return send(res,403,{error:'Only administrators can manage members.'});
          if(parts[2]==='events'&&parts[3]&&!admin&&!host(parts[3]))return send(res,403,{error:'Only the host can manage this tasting.'});
          if(parts[2]==='pours'&&!admin&&!host(db.prepare('SELECT event_id FROM pours WHERE id=?').get(Number(parts[3]))?.event_id))return send(res,403,{error:'Only the host can manage or reveal this pour.'});
          if(['bottles','tastings'].includes(parts[2])){
            if(parts[3]&&!admin&&!owned(parts[2],parts[3]))return send(res,403,{error:'You can only change your own bottles and tasting notes.'});
            if(['POST','PUT'].includes(req.method)){const input=await body(req);if(!admin&&Number(input.member_id)!==user.member_id)return send(res,403,{error:'Choose your own member profile.'});req.savedBody=input;}
          }
        }
      }
      if(url.pathname==='/api/awards'&&['GET','PUT'].includes(req.method)){
        if(!user)return send(res,401,{error:'Sign in to see awards.'});
        return send(res,200,awards(user.member_id,req.method==='PUT'?await body(req,1024):undefined));
      }
      const completion=url.pathname.match(/^\/api\/complete\/(\d+)$/);
      if(completion)return await complete(req,res,user,Number(completion[1]),send,body);
      if(url.pathname==='/api/passport'&&['GET','PUT'].includes(req.method)){
        if(!user)return send(res,401,{error:'Sign in to see your passport.'});
        return send(res,200,req.method==='GET'?passport.read(user.member_id):passport.save(user.member_id,await body(req,4096)));
      }
      const recap=url.pathname.match(/^\/api\/story\/(\d+)$/);
      if(recap&&req.method==='POST'){
        if(!user)return send(res,401,{error:'Sign in to read the recap.'});
        const result=await story(Number(recap[1]));
        return result?send(res,200,result):send(res,409,{error:'Refresh the flight. Recaps need completed scoring and all bottles revealed.'});
      }
      if(url.pathname==='/api/tonight'&&req.method==='POST'){
        if(!user)return send(res,401,{error:'Please sign in.'});
        const {mood,mode}=await body(req);
        return send(res,200,await recommend.tonight(user.member_id,mood,mode));
      }
      if(url.pathname==='/api/recommendations'&&req.method==='POST'){
        if(!user)return send(res,401,{error:'Please sign in.'});
        return send(res,200,await recommend(user.member_id));
      }
      if(url.pathname.startsWith('/api/research')){
        if(!user)return send(res,401,{error:'Please sign in.'});
        if(url.pathname==='/api/research'&&req.method==='POST')
          return send(res,200,await research.search(await body(req,4096),user.member_id));
        const ref=url.pathname.match(/^\/api\/research\/([a-f0-9-]{36})$/);
        if(ref&&req.method==='GET'){
          const result=research.profile(ref[1]);
          return result?send(res,200,result):send(res,404,{error:'Reference unavailable.'});
        }
      }
      if(url.pathname.startsWith('/api/label-recognition')&&!user)return send(res,401,{error:'Please sign in to read bottle labels.'});
      if(url.pathname==='/api/label-recognition/status'&&req.method==='GET')return send(res,200,{available:labelAI.available()});
      if(url.pathname==='/api/label-recognition'&&req.method==='POST')return send(res,200,await labelAI.recognize(await body(req,8*1024*1024),user.member_id));
      if(url.pathname.startsWith('/api/photos/')&&!user)return send(res,401,{error:'Please sign in to manage bottle photos.'});
      if(url.pathname==='/api/photos/search'&&req.method==='POST')return send(res,200,await photos.search((await body(req)).query));
      if(url.pathname==='/api/photos/upload'&&req.method==='POST')return send(res,201,await photos.upload(await readPhotoBytes(req),user.member_id));
      if(url.pathname==='/api/photos/import'&&req.method==='POST')return send(res,201,await photos.import((await body(req)).token,user.member_id));
      const photoMatch=url.pathname.match(/^\/api\/photos\/([a-f0-9-]{36})$/);
      if(photoMatch&&['GET','HEAD'].includes(req.method)){const photo=photos.get(photoMatch[1]);if(!photo)return send(res,404,{error:'Photo not found.'});res.writeHead(200,{'Content-Type':'image/webp','Cache-Control':'private, max-age=86400','X-Content-Type-Options':'nosniff'});return res.end(req.method==='HEAD'?undefined:photo.data);}
      if(url.pathname==='/api/catalog/label' &&req.method==='POST')return send(res,200,{results:searchLabel((await body(req)).text)});
      const sighting=url.pathname.match(/^\/api\/sightings(?:\/(\d+)(\/read)?)?$/);
      if(sighting){
        if(!user)return send(res,401,{error:'Sign in to see sightings.'});
        const member=user.member_id,id=Number(sighting[1]);
        if(!sighting[1]&&req.method==='POST')return send(res,201,hunts.spot(member,await body(req)));
        if(id&&sighting[2]&&req.method==='PUT'){
          hunts.read(member,id);
          return send(res,200,{ok:true});
        }
        if(id&&!sighting[2]&&req.method==='DELETE'){
          if(!hunts.remove(member,id))return send(res,403,{error:'Only the person who posted a sighting can remove it.'});
          return send(res,200,{ok:true});
        }
      }
      const wish=url.pathname.match(/^\/api\/wishes(?:\/(\d+))?$/);
      if(wish){
        if(!user)return send(res,401,{error:'Sign in to manage your wishlist.'});
        const id=Number(wish[1]),member=user.member_id;
        if(wish[1]&&!db.prepare('SELECT id FROM wishes WHERE id=? AND member_id=?').get(id,member))
          return send(res,403,{error:'You can only change your own picks.'});
        if(id&&req.method==='DELETE'){
          db.prepare('DELETE FROM wishes WHERE id=? AND member_id=?').run(id,member);
          return send(res,200,{ok:true});
        }
        if((!wish[1]&&req.method==='POST')||(id&&req.method==='PUT')){
          const input=await body(req);
          const field=(key,max=250)=>{
            const value=input[key]??'';
            if(typeof value!=='string'||value.length>max)throw Error('Invalid wishlist '+key+'.');
            return value.trim();
          };
          const name=field('name'),release=field('release'),note=field('note',500);
          if(!name)throw Error('Enter a bottle name.');
          // Only bottle identity is shared between the two destinations.
          let details=null;
          if(input.details!=null){
            const values=input.details;
            if(typeof values!=='object'||Array.isArray(values))throw Error('Invalid bottle details.');
            const candidate={name,release,member_id:member,remaining:100};
            const keys=['distillery','proof','year','label','expression','age_years','size_ml','catalog_id','research_id'];
            for(const key of keys)candidate[key]=values[key];
            const validated=bottle(candidate,user);
            details=JSON.stringify(Object.fromEntries(keys.map(k=>[k,validated[k]])));
          }
          const raw=input.target;
          const target=raw==null||raw===''?null:Number(raw);
          if(target!==null&&(!['string','number'].includes(typeof raw)||!/^\d+(\.\d{1,2})?$/.test(String(raw))||target>10000000))
            throw Error('Enter a valid target price.');
          if(db.prepare('SELECT id FROM wishes WHERE member_id=? AND name=? AND release=? AND id<>?').get(member,name,release,id||0))
            return send(res,409,{error:'Already on your wishlist. Specify a different release or edit your pick.'});
          if(id){
            const result=db.prepare('UPDATE wishes SET name=?,release=?,target=?,note=?,details=COALESCE(?,details) WHERE id=? AND member_id=?').run(name,release,target,note,details,id,member);
            return result.changes?send(res,200,{id}):send(res,404,{error:'Pick no longer exists.'});
          }
          const saved=db.prepare('INSERT INTO wishes(member_id,name,release,target,note,details) VALUES(?,?,?,?,?,?)').run(member,name,release,target,note,details??'{}');
          return send(res,201,{id:Number(saved.lastInsertRowid)});
        }
      }
      const suggestion=url.pathname.match(/^\/api\/plans\/(\d+)\/suggest$/);
      if(suggestion&&req.method==='POST')return builder.suggest(Number(suggestion[1]),await body(req,4096),user,(code,value)=>send(res,code,value));
      const planning=url.pathname.match(/^\/api\/plans\/(\d+)\/(edit|reply|bottle|launch|lineup)$/);
      if(planning&&req.method==='PUT')return planner.change(Number(planning[1]),planning[2],await body(req,65536),user,(code,value)=>send(res,code,value));
      const scheduled=url.pathname.match(/^\/api\/(?:events\/(\d+)\/(?:guests|pours|end)|attendance\/(\d+))$/);
      if(scheduled&&planner.pending(Number(scheduled[1]||scheduled[2])))return send(res,409,{error:'Wait for the host to start the flight.'});
      const guestAccess=url.pathname.match(/^\/api\/events\/(\d+)\/guests$/);
      if(guestAccess&&['PUT','DELETE'].includes(req.method)){
        guests.manage(Number(guestAccess[1]),user,req.method==='PUT');
        return send(res,200,{ok:true});
      }
      const archive=url.pathname.match(/^\/api\/events\/(\d+)\/archive$/);
      if(archive&&['PUT','DELETE'].includes(req.method)){
        if(!user)return send(res,401,{error:'Sign in to manage a flight.'});
        // The events route above limits changes to the host or an administrator.
        const id=Number(archive[1]);
        if(planner.pending(id))return send(res,409,{error:'Use Manage gathering for a scheduled flight.'});
        const save=req.method==='PUT';
        const result=db.prepare(save?'UPDATE events SET archived=1,ended=1 WHERE id=? AND archived=0':
          'UPDATE events SET archived=0 WHERE id=? AND archived=1').run(id);
        if(!result.changes)return send(res,409,{error:'Flight changed. Refresh and try again.'});
        return send(res,200,{ok:true});
      }
      const ending=url.pathname.match(/^\/api\/events\/(\d+)\/end$/);
      if(ending&&['PUT','DELETE'].includes(req.method)){
        if(!user)return send(res,401,{error:'Sign in to manage a flight.'});
        const id=Number(ending[1]);
        const flight=db.prepare('SELECT host_member_id,archived FROM events WHERE id=?').get(id);
        if(!flight)return send(res,404,{error:'Flight not found.'});
        if(user.role!=='admin'&&flight.host_member_id!==user.member_id)return send(res,403,{error:'Only the host can end this flight.'});
        if(flight.archived)return send(res,409,{error:'Restore the flight before reopening scoring.'});
        if(req.method==='PUT'&&!db.prepare('SELECT 1 FROM pours WHERE event_id=?').get(id))
          return send(res,409,{error:'Add a pour before ending this flight.'});
        db.prepare('UPDATE events SET ended=? WHERE id=?').run(req.method==='PUT'?1:0,id);
        return send(res,200,{ok:true});
      }
      const skip=url.pathname.match(/^\/api\/skips\/(\d+)$/);
      if(skip&&['PUT','DELETE'].includes(req.method)){
        if(!user)return send(res,401,{error:'Sign in to skip a pour.'});
        const id=Number(skip[1]),flight=pourFlight.get(id);
        if(!flight)return send(res,404,{error:'Pour not found.'});
        if(flight.ended)return send(res,409,locked);
        if(req.method==='PUT'){
          if(db.prepare('SELECT 1 FROM tastings WHERE event_pour_id=? AND member_id=?').get(id,user.member_id))
            return send(res,409,{error:'You already scored this pour.'});
          db.prepare('INSERT OR IGNORE INTO flight_skips VALUES(?,?)').run(id,user.member_id);
        }else db.prepare('DELETE FROM flight_skips WHERE event_pour_id=? AND member_id=?').run(id,user.member_id);
        return send(res,200,{ok:true});
      }
      const attendance=url.pathname.match(/^\/api\/attendance\/(\d+)$/);
      if(attendance&&['PUT','DELETE'].includes(req.method)){
        if(!user)return send(res,401,{error:'Please sign in to join a flight.'});
        const id=Number(attendance[1]);
        if(!db.prepare('SELECT 1 FROM events WHERE id=?').get(id))return send(res,404,{error:'Flight not found.'});
        if(db.prepare('SELECT ended FROM events WHERE id=?').get(id).ended)return send(res,409,locked);
        const sql=req.method==='PUT'?'INSERT OR IGNORE INTO flight_attendance(event_id,member_id) VALUES(?,?)':
          'DELETE FROM flight_attendance WHERE event_id=? AND member_id=?';
        db.prepare(sql).run(id,user.member_id);
        return send(res,200,{ok:true});
      }
      if (url.pathname==='/api/state' && req.method==='GET') {
        const {writes,external}=changes.get();
        const revision=instance+'-'+writes+'-'+external;
        if(url.searchParams.has('since')){
          if(!user||String(user.id)!==url.searchParams.get('account'))return send(res,403,{error:'Session changed.'});
          if(url.searchParams.get('since')===revision)return send(res,200,{unchanged:true});
        }
        const guest=guests.project(user);
        return await sendState(req,res,{revision,guests:guest.people,guestLinks:guest.links,sightings:user?hunts.list(user.member_id):[],skips:db.prepare('SELECT * FROM flight_skips').all().concat(guest.skips),attendance:db.prepare('SELECT event_id,member_id FROM flight_attendance').all().concat(guest.attendance),wishes:db.prepare('SELECT * FROM wishes ORDER BY id DESC').all().map(w=>({...w,details:JSON.parse(w.details)})),members:db.prepare('SELECT m.*,a.role FROM members m LEFT JOIN accounts a ON a.member_id=m.id ORDER BY m.name COLLATE NOCASE').all(),bottles:db.prepare('SELECT * FROM bottles ORDER BY created_at DESC,id DESC').all().map(withLabel),tastings:tastings.all().concat(guest.tastings),tastingStages,events:planner.project(events.all(),user),pours:events.pours().map(p=>({...withLabel(p),category:p.revealed?catalogById.get(p.catalog_id)?.category||'':''}))});
      }
      if (url.pathname==='/api/events' && req.method==='POST') {const saved=planner.create(await body(req),user);return send(res,201,saved);}
      const eventMatch=url.pathname.match(/^\/api\/events\/(\d+)$/);
      const eventPours=url.pathname.match(/^\/api\/events\/(\d+)\/pours$/);
      if (eventPours && req.method==='POST') {
        const input=await body(req);
        if(db.prepare('SELECT ended FROM events WHERE id=?').get(Number(eventPours[1]))?.ended)return send(res,409,locked);
        const saved=events.addPour(Number(eventPours[1]),input);
        return send(res,saved?201:404,saved||{error:'Event not found.'});
      }
      const pourMatch=url.pathname.match(/^\/api\/pours\/(\d+)$/);
      const revealMatch=url.pathname.match(/^\/api\/pours\/(\d+)\/reveal$/);
      if(revealMatch&&req.method==='PUT'){
        const saved=events.reveal(Number(revealMatch[1]),await body(req));
        return send(res,saved?200:404,saved||{error:'Pour not found.'});
      }
      if ((eventMatch||pourMatch) && req.method==='DELETE') {
        if(pourMatch&&pourFlight.get(Number(pourMatch[1]))?.ended)return send(res,409,locked);
        if(eventMatch&&user){
          const id=Number(eventMatch[1]);
          if(!planner.pending(id)&&!db.prepare('SELECT archived FROM events WHERE id=?').get(id)?.archived)
            return send(res,409,{error:'Archive the flight before deleting it permanently.'});
        }
        const removed=eventMatch?events.remove(Number(eventMatch[1])):events.removePour(Number(pourMatch[1]));
        return send(res,removed?200:404,removed?{ok:true}:{error:'Event or pour not found.'});
      }
      const tastingMatch=url.pathname.match(/^\/api\/tastings\/(\d+)$/);
      if ((url.pathname==='/api/tastings' && req.method==='POST') || (tastingMatch && req.method==='PUT')) {
        const input=await body(req);
        const previous=tastingMatch&&db.prepare('SELECT event_pour_id FROM tastings WHERE id=?').get(Number(tastingMatch[1]));
        if((previous?.event_pour_id&&pourFlight.get(previous.event_pour_id)?.ended)||
          (input.event_pour_id&&pourFlight.get(Number(input.event_pour_id))?.ended))return send(res,409,locked);
        const saved=tastings.save(input,tastingMatch?Number(tastingMatch[1]):null);
        if(saved&&input.event_pour_id)db.prepare('DELETE FROM flight_skips WHERE event_pour_id=? AND member_id=?').run(Number(input.event_pour_id),Number(input.member_id));
        return send(res,saved?(tastingMatch?200:201):404,saved||{error:'Tasting not found.'});
      }
      if (tastingMatch && req.method==='DELETE') {
        const previous=db.prepare('SELECT event_pour_id FROM tastings WHERE id=?').get(Number(tastingMatch[1]));
        if(previous?.event_pour_id&&pourFlight.get(previous.event_pour_id)?.ended)return send(res,409,locked);
        const removed=tastings.remove(Number(tastingMatch[1]));
        return send(res,removed?200:404,removed?{ok:true}:{error:'Tasting not found.'});
      }
      if (url.pathname==='/api/catalog' && req.method==='GET') {
        const q=url.searchParams.get('q')||'',source=url.searchParams.get('source')||'',offset=url.searchParams.get('offset')||0;
        const data=searchCatalog(q,{source,offset});
        if(user&&!source&&!Number(offset)&&q.length>=2&&q.length<=250)
          data.savedResearch=research.cached(q).map(m=>({id:m.id,name:m.fields.name.value}));
        return send(res,200,data);
      }
      if (url.pathname==='/api/members' && req.method==='POST') {
        const input=await body(req); const name=typeof input.name==='string'?input.name.trim():'';
        if (!name||name.length>100) throw new Error('Enter a member name (up to 100 characters).');
        const id=Number(db.prepare('INSERT INTO members(name) VALUES (?)').run(name).lastInsertRowid);
        return send(res,201,{id,name});
      }
      const member=url.pathname.match(/^\/api\/members\/(\d+)$/);
      if (member && req.method==='DELETE') {
        if(db.prepare("SELECT id FROM accounts WHERE member_id=? AND role='admin'").get(Number(member[1])))return send(res,403,{error:'Administrator profiles cannot be removed.'});
        if (!db.prepare('DELETE FROM members WHERE id=?').run(Number(member[1])).changes) return send(res,404,{error:'Member not found.'});
        return send(res,200,{ok:true});
      }
      const match=url.pathname.match(/^\/api\/bottles\/(\d+)$/);
      if ((url.pathname==='/api/bottles' && req.method==='POST') || (match && req.method==='PUT')) {
        const input=await body(req);
        const b=bottle(input,user,match?db.prepare('SELECT photo_id FROM bottles WHERE id=?').get(Number(match[1]))?.photo_id:null); const keys=Object.keys(b);
        if (match) {
          const changed=db.prepare(`UPDATE bottles SET ${keys.map(k=>`${k}=?`).join(',')} WHERE id=?`).run(...keys.map(k=>b[k]),Number(match[1])).changes;
          if (!changed) return send(res,404,{error:'Bottle not found.'});
          return send(res,200,{ok:true});
        }
        if(input.remove_wish_id!=null){
          if(!user||user.member_id!==b.member_id)return send(res,403,{error:'Only move your own pick into your cabinet.'});
          db.exec('BEGIN IMMEDIATE');
          try{
            const removed=db.prepare('DELETE FROM wishes WHERE id=? AND member_id=? AND name=? AND release=?').run(Number(input.remove_wish_id),user.member_id,b.name,b.release);
            if(!removed.changes)throw Error('This pick changed. Uncheck removal to save the bottle separately.');
            b.from_wish=1;keys.push('from_wish');
            const id=Number(db.prepare(`INSERT INTO bottles (${keys.join(',')}) VALUES (${keys.map(()=>'?').join(',')})`).run(...keys.map(k=>b[k])).lastInsertRowid);
            db.exec('COMMIT');
            return send(res,201,{id,...b});
          }catch(error){db.exec('ROLLBACK');throw error;}
        }
        const id=Number(db.prepare(`INSERT INTO bottles (${keys.join(',')}) VALUES (${keys.map(()=>'?').join(',')})`).run(...keys.map(k=>b[k])).lastInsertRowid);
        return send(res,201,{id,...b});
      }
      if (match && req.method==='DELETE') {
        if (!db.prepare('DELETE FROM bottles WHERE id=?').run(Number(match[1])).changes) return send(res,404,{error:'Bottle not found.'});
        return send(res,200,{ok:true});
      }
      if (url.pathname.startsWith('/api/')) return send(res,404,{error:'Not found.'});
      if (!['GET','HEAD'].includes(req.method)) return send(res,405,{error:'Method not allowed.'});
      const files={'/':'index.html','/appearance.js':'appearance.js','/sw.js':'sw.js',
        '/manifest.webmanifest':'manifest.webmanifest','/icon-180.png':'icon-180.png','/icon-192.png':'icon-192.png','/icon-512.png':'icon-512.png','/research.js':'research.js','/complete.js':'complete.js','/timeline.js':'timeline.js','/awards.js':'awards.js','/passport.js':'passport.js','/builder.js':'builder.js','/lineup.js':'lineup.js','/activity.js':'activity.js','/feed.js':'feed.js','/story.js':'story.js','/planner.js':'planner.js','/app.js':'app.js','/hunting.js':'hunting.js','/tonight.js':'tonight.js','/pour-picker.js':'pour-picker.js','/guest':'guest.html','/guest.js':'guest.js','/display.js':'display.js','/live.js':'live.js','/reveal.js':'reveal.js','/palate.js':'palate.js','/society.js':'society.js','/styles.css':'styles.css','/logo.svg':'logo.svg','/scan.js':'scan.js','/photos.js':'photos.js','/label-ai.js':'label-ai.js'};
      const vendor={
        '/vendor/qr.js':'qrcode-generator/dist/qrcode.js',
        '/vendor/tesseract.js':'tesseract.js/dist/tesseract.min.js',
        '/vendor/worker.min.js':'tesseract.js/dist/worker.min.js',
        '/vendor/lang/eng.traineddata.gz':'@tesseract.js-data/eng/4.0.0/eng.traineddata.gz'
      };
      const core=url.pathname.match(/^\/vendor\/core\/(tesseract-core(?:-simd|-relaxedsimd)?(?:-lstm)?\.wasm(?:\.js)?)$/);
      const asset=vendor[url.pathname]||(core?'tesseract.js-core/'+core[1]:null);
      if(asset){res.writeHead(200,{'Content-Type':asset.endsWith('.js')?'text/javascript':asset.endsWith('.wasm')?'application/wasm':'application/octet-stream','Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; object-src 'none'"});return res.end(req.method==='HEAD'?undefined:readFileSync(join(root,'node_modules',asset)));}
      const file=files[url.pathname]; if (!file) return send(res,404,{error:'Not found.'});
      const types={svg:'image/svg+xml',js:'text/javascript',css:'text/css',html:'text/html',webmanifest:'application/manifest+json',png:'image/png'};
      res.writeHead(200,{'Content-Type':types[file.split('.').pop()],'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; style-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; img-src 'self' data: blob: https://upload.wikimedia.org https://thumb.wikimedia.org; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"});
      res.end(req.method==='HEAD'?undefined:readFileSync(join(root,'public',file)));
    } catch(error) { send(res,400,{error:error.message}); }
  };
  return {handler,close:()=>db.close()};
}
if (process.argv[1] && fileURLToPath(import.meta.url)===process.argv[1]) {
  const openaiConfig=loadOpenAIConfig();
  console.log('OpenAI label recognition configured: '+(openaiConfig.apiKey?'yes':'no'));
  const app=createApp(process.env.DB_PATH, {accessPassword:process.env.ACCESS_PASSWORD, requireAuth:process.env.REQUIRE_AUTH === 'true', publicOrigin:process.env.PUBLIC_ORIGIN || process.env.RENDER_EXTERNAL_URL,openaiLabel:openaiConfig}); const server=http.createServer(app.handler);
  server.listen(Number(process.env.PORT||3000),process.env.HOST||'127.0.0.1',()=>console.log(`Fifth Barrel Society listening on port ${server.address().port}`));
  const shutdown = () => server.close(() => { app.close(); });
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}
