// Build the feed only from shared display fields. No notes, prices, RSVP lists,
// guest names or blind commitments are copied into the timeline.
export function activityRows(source,today){
  const names=new Map(source.members.map(m=>[m.id,m.name]));
  const rows=[];
  function add(item,kind,stamp){
    if(!stamp)return;
    const when=new Date(stamp.replace(' ','T')+'Z');
    if(!Number.isFinite(when.getTime()))return;
    const date=[when.getFullYear(),String(when.getMonth()+1).padStart(2,'0'),String(when.getDate()).padStart(2,'0')].join('-');
    rows.push({kind,id:item.id,date,time:when.getTime(),actor:names.get(item.member_id)||'A member',
      title:[item.name,item.release].filter(Boolean).join(' · ')});
  }
  for(const b of source.bottles)add(b,b.from_wish?'found':'cabinet',b.created_at);
  for(const s of source.sightings||[])add(s,'spotted',s.spotted_at);

  // Use the gathering date, not the last edit to a score. Each person can
  // finish a pour once, by rating or skipping it. Guests use negative IDs.
  const flights=new Map(),byPour=new Map();
  for(const e of source.events){
    if(e.event_date>today||(e.plan&&!e.plan.launched))continue;
    flights.set(e.id,{event:e,people:new Map(),count:0,rated:0,hidden:false});
  }
  for(const p of source.pours){
    const f=flights.get(p.event_id);
    if(!f)continue;
    if(!p.revealed)f.hidden=true;
    f.count++;
    byPour.set(p.id,f);
  }
  function record(f,member,pour){
    if(!f)return;
    if(!f.people.has(member))f.people.set(member,new Set());
    if(pour!=null)f.people.get(member).add(pour);
  }
  for(const a of source.attendance||[])record(flights.get(a.event_id),a.member_id);
  for(const s of source.skips||[])record(byPour.get(s.event_pour_id),s.member_id,s.event_pour_id);
  for(const t of source.tastings){
    const f=byPour.get(t.event_pour_id);
    if(!f)continue;
    f.rated++;
    record(f,t.member_id,t.event_pour_id);
  }
  for(const {event:e,people,count,rated,hidden} of flights.values()){
    if(hidden||!rated||(!e.ended&&[...people.values()].some(done=>done.size<count)))continue;
    rows.push({kind:'flight',id:e.id,title:e.name,date:e.event_date,time:0,count});
  }
  return rows.sort((a,b)=>b.date.localeCompare(a.date)||b.time-a.time||b.id-a.id||a.kind.localeCompare(b.kind));
}
