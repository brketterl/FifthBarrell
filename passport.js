// The passport is personal. Only the signed-in member can see or edit their labels.
const normalize=value=>value.normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ').replace(/[’‘]/g,"'");
const key=row=>JSON.stringify([normalize(row.whiskey_name),normalize(row.release),row.proof]);

export function setupPassport(db,catalog){
  db.exec(`CREATE TABLE IF NOT EXISTS passport_labels(
    member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    bottle_key TEXT NOT NULL,region TEXT NOT NULL,style TEXT NOT NULL,distillery TEXT NOT NULL,
    PRIMARY KEY(member_id,bottle_key)
  );
  CREATE TABLE IF NOT EXISTS passport_decisions(
    member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    bottle_key TEXT NOT NULL, choice TEXT NOT NULL CHECK(choice IN ('yes','no')),
    PRIMARY KEY(member_id,bottle_key)
  );
  CREATE TABLE IF NOT EXISTS passport_unrevealed(
    tasting_id INTEGER PRIMARY KEY REFERENCES tastings(id) ON DELETE CASCADE
  );
  CREATE TRIGGER IF NOT EXISTS passport_archive BEFORE DELETE ON pours WHEN OLD.revealed=0
    BEGIN
      INSERT OR IGNORE INTO passport_unrevealed SELECT id FROM tastings WHERE event_pour_id=OLD.id;
    END;
  CREATE TRIGGER IF NOT EXISTS passport_identified AFTER UPDATE OF whiskey_name ON tastings
    WHEN NEW.whiskey_name<>OLD.whiskey_name
    BEGIN DELETE FROM passport_unrevealed WHERE tasting_id=NEW.id; END;`);
  const rows=db.prepare(`SELECT t.id,t.whiskey_name,t.release,t.distillery,t.proof,t.tasted_on,t.score,
    p.blind_label,p.label,p.expression,p.catalog_id,e.name flight,
    (length(trim(t.notes))>0 OR length(trim(t.nose_notes))>0 OR length(trim(t.palate_notes))>0 OR
     length(trim(t.finish_notes))>0 OR length(trim(t.mouthfeel_notes))>0) noted
    FROM tastings t LEFT JOIN pours p ON p.id=t.event_pour_id LEFT JOIN events e ON e.id=p.event_id
    WHERE t.member_id=? AND (t.event_pour_id IS NULL OR p.revealed=1)
    AND NOT EXISTS(SELECT 1 FROM passport_unrevealed u WHERE u.tasting_id=t.id)
    ORDER BY t.tasted_on DESC,t.id DESC`);
  function read(member){
    const labels=new Map(db.prepare('SELECT * FROM passport_labels WHERE member_id=?').all(member)
      .map(({bottle_key,region,style,distillery})=>[bottle_key,{region,style,distillery}]));
    const decisions=new Map(db.prepare("SELECT bottle_key,choice FROM passport_decisions WHERE member_id=? AND choice IN ('yes','no')").all(member)
      .map(r=>[r.bottle_key,r.choice]));
    const groups=new Map();
    for(const t of rows.all(member)){
      // Older deleted flights can leave anonymous sample labels without a pour link.
      if(!t.flight&&!t.distillery&&!t.release&&!t.proof&&/^(sample|glass|pour|blind)\s*#?\s*([a-z]|\d+)$/i.test(t.whiskey_name))continue;
      const identity=key(t);
      if(!groups.has(identity)){
        groups.set(identity,{id:t.id,whiskey_name:t.whiskey_name,release:t.release,proof:t.proof,
          distillery:t.distillery,category:catalog.get(t.catalog_id)?.category||'',label:t.label,expression:t.expression,
          buyAgain:decisions.get(identity)||'',custom:labels.get(identity)||{region:'',style:'',distillery:''},visits:[]});
      }
      const entry=groups.get(identity);
      entry.distillery||=t.distillery;
      entry.category||=catalog.get(t.catalog_id)?.category||'';
      entry.visits.push({id:t.id,date:t.tasted_on,score:t.score,flight:t.flight,blind:!!t.blind_label,noted:!!t.noted});
    }
    return {bottles:[...groups.values()]};
  }
  function save(member,input){
    const t=rows.all(member).find(row=>row.id===input.id);
    if(!t)throw Error('Tasting unavailable. Reopen your passport.');
    if(Object.hasOwn(input,'buyAgain')){
      const choice=input.buyAgain;
      if(!['yes','no',''].includes(choice))throw Error('Choose a listed answer or clear it.');
      if(choice)db.prepare('INSERT OR REPLACE INTO passport_decisions(member_id,bottle_key,choice) VALUES(?,?,?)').run(member,key(t),choice);
      else db.prepare('DELETE FROM passport_decisions WHERE member_id=? AND bottle_key=?').run(member,key(t));
      return {buyAgain:choice};
    }
    const values=['region','style','distillery'].map(field=>{
      const value=input[field];
      if(typeof value!=='string'||value.length>100)throw Error('Use up to 100 characters per field.');
      return value.trim().replace(/\s+/g,' ');
    });
    if(values.some(Boolean))db.prepare('INSERT OR REPLACE INTO passport_labels VALUES(?,?,?,?,?)').run(member,key(t),...values);
    else db.prepare('DELETE FROM passport_labels WHERE member_id=? AND bottle_key=?').run(member,key(t));
    return read(member);
  }
  return {read,save};
}
