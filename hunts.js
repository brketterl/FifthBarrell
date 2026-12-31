// A sighting belongs to a bottle and release. It survives the original wish being fulfilled.
export function setupHunts(db,photos){
  db.exec(`CREATE TABLE IF NOT EXISTS sightings(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    name TEXT NOT NULL COLLATE NOCASE, release TEXT NOT NULL COLLATE NOCASE,
    store TEXT NOT NULL, location TEXT NOT NULL, cents INTEGER NOT NULL CHECK(cents>0),
    photo_id TEXT REFERENCES photos(id) ON DELETE SET NULL,
    spotted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS sighting_bottle ON sightings(name,release,id);
  CREATE TABLE IF NOT EXISTS sighting_alerts(
    wish_id INTEGER NOT NULL REFERENCES wishes(id) ON DELETE CASCADE,
    sighting_id INTEGER NOT NULL REFERENCES sightings(id) ON DELETE CASCADE,
    PRIMARY KEY(wish_id,sighting_id)
  );
  CREATE TRIGGER IF NOT EXISTS clear_changed_alerts AFTER UPDATE OF name,release ON wishes
    WHEN OLD.name<>NEW.name OR OLD.release<>NEW.release
    BEGIN DELETE FROM sighting_alerts WHERE wish_id=NEW.id; END;`);
  const unread=db.prepare(`SELECT a.sighting_id FROM sighting_alerts a JOIN wishes w ON a.wish_id=w.id
    WHERE w.member_id=? ORDER BY a.sighting_id DESC`);
  return {
    list(member){
      const alerts=new Set(unread.all(member).map(a=>a.sighting_id));
      return db.prepare('SELECT * FROM sightings ORDER BY id DESC').all().map(s=>({...s,unread:alerts.has(s.id)}));
    },
    spot(member,input){
      const wish=db.prepare('SELECT name,release FROM wishes WHERE id=?').get(Number(input.wish_id));
      if(!wish||wish.name!==input.name||wish.release!==input.release)throw Error('This wish changed. Refresh the wishlist and try again.');
      const field=(value,label)=>{
        if(typeof value!=='string'||!value.trim()||value.trim().length>120)throw Error('Enter a '+label+' up to 120 characters.');
        return value.trim();
      };
      const store=field(input.store,'store'),location=field(input.location,'location');
      const price=input.price;
      if(!['string','number'].includes(typeof price)||!/^\d{1,7}(\.\d{1,2})?$/.test(String(price))||Number(price)<=0)
        throw Error('Enter the shelf price in dollars and cents.');
      const photo=input.photo_id??null;
      if(photo!==null&&(typeof photo!=='string'||photos.owner(photo)!==member||photos.info(photo)?.kind!=='upload'))
        throw Error('Choose your own store photo.');
      db.exec('BEGIN IMMEDIATE');
      try{
        const id=Number(db.prepare(`INSERT INTO sightings(member_id,name,release,store,location,cents,photo_id)
          VALUES(?,?,?,?,?,?,?)`).run(member,wish.name,wish.release,store,location,Math.round(Number(price)*100),photo).lastInsertRowid);
        const recipients=db.prepare(`INSERT INTO sighting_alerts(wish_id,sighting_id)
          SELECT id,? FROM wishes WHERE name=? AND release=? AND member_id<>?`).run(id,wish.name,wish.release,member).changes;
        db.exec('COMMIT');
        return {id,recipients};
      }catch(e){db.exec('ROLLBACK');throw e;}
    },
    read(member,id){
      db.prepare('DELETE FROM sighting_alerts WHERE sighting_id=? AND wish_id IN (SELECT id FROM wishes WHERE member_id=?)').run(id,member);
    },
    remove(member,id){
      return db.prepare('DELETE FROM sightings WHERE id=? AND member_id=?').run(id,member).changes>0;
    }
  };
}
