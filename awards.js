// Only the current member and members who chose to share are eligible for this response.
export function setupAwards(db){
  db.exec('CREATE TABLE IF NOT EXISTS award_sharing(member_id INTEGER PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE)');
  const rows=db.prepare(`
    WITH flights AS (
      SELECT e.id,e.host_member_id FROM events e JOIN pours p ON p.event_id=e.id
      GROUP BY e.id HAVING MIN(p.revealed)=1
    ), earned(member_id,award) AS (
      SELECT host_member_id,'host' FROM flights
      UNION SELECT c.member_id,'contributor' FROM commitments c JOIN flights f ON f.id=c.event_id
        JOIN plans l ON l.event_id=f.id WHERE l.launched=1
      UNION SELECT member_id,'scout' FROM sightings
    )
    SELECT m.id,m.name,a.award,s.member_id IS NOT NULL AS sharing FROM members m
      LEFT JOIN award_sharing s ON s.member_id=m.id
      LEFT JOIN earned a ON a.member_id=m.id
      WHERE m.id=? OR s.member_id IS NOT NULL ORDER BY m.name COLLATE NOCASE,m.id,a.award`);
  return (id,change)=>{
    if(change!==undefined){
      if(typeof change?.sharing!=='boolean'||Object.keys(change).length!==1)throw Error('Choose whether to share your awards.');
      db.prepare(change.sharing?'INSERT OR IGNORE INTO award_sharing VALUES (?)':'DELETE FROM award_sharing WHERE member_id=?').run(id);
    }
    const result={sharing:false,mine:[],shared:[]};
    for(const row of rows.all(id)){
      if(row.id===id){
        result.sharing=!!row.sharing;
        if(row.award)result.mine.push(row.award);
      }
      if(row.sharing&&row.award)result.shared.push({name:row.name,award:row.award});
    }
    return result;
  };
}
