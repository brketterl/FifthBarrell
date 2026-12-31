// Shared by the instant picker and the optional server-side AI shortlist.
export const moods={
  familiar:[],explore:[],revisit:[],
  sweet:['sweet','sweetness','caramel','vanilla','honey','maple','toffee'],
  spicy:['spice','spicy','baking spice','pepper','cinnamon','clove'],
  rich:['oak','oaky','chocolate','coffee','leather','tobacco','rich'],
  fruity:['fruit','fruity','cherry','apple','peach','pear','citrus','orange']
};
const normalize=value=>String(value||'').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
function descriptors(b,history){
  const parts=[b.bourbon_notes,b.name,b.expression];
  for(const t of history){
    parts.push(t.notes,t.nose_notes,t.palate_notes,t.finish_notes,t.mouthfeel_notes);
    for(const stage of Object.values(t.flavors||{})){
      for(const [tag,intensity] of Object.entries(stage))if(intensity>=3)parts.push(tag);
    }
  }
  const text=' '+normalize(parts.filter(Boolean).join(' '))+' ';
  return [...new Set(Object.values(moods).flat())].filter(tag=>text.includes(' '+tag+' '));
}
export function tonightChoices(source,member,mood,mode=mood){
  if(!member||!Object.hasOwn(moods,mood))return [];
  const pours=new Map(source.pours.map(p=>[p.id,p]));
  const history=source.tastings.filter(t=>{
    if(t.member_id!==member)return false;
    const pour=pours.get(t.event_pour_id);
    return !t.event_pour_id||!!pour?.revealed;
  });
  const pool=source.bottles.filter(b=>b.member_id===member&&b.remaining>0&&b.rating!=='Do not Buy Again');
  const rows=pool.map(b=>{
    const matches=history.filter(t=>{
      const p=pours.get(t.event_pour_id);
      if(t.bottle_id===b.id)return true;
      if(p?.catalog_id&&b.catalog_id)return p.catalog_id===b.catalog_id;
      if(t.bottle_id||normalize(t.whiskey_name)!==normalize(b.name))return false;
      return normalize(t.release)===normalize(b.release)&&(!t.proof||!b.proof||t.proof===b.proof);
    });
    const last=matches.map(t=>t.tasted_on).sort().at(-1);
    const average=matches.length?matches.reduce((sum,t)=>sum+t.score,0)/matches.length:null;
    const tags=descriptors(b,matches),match=tags.find(tag=>moods[mood].includes(tag));
    const preference=(b.rating==='Favorite'?4:b.rating==='Daily Drinker'?1:0)+(b.stars!=null?b.stars*2-6:0)+(average!=null?average-5:0);
    let reason=b.rating==='Favorite'?'You marked this bottle as a favorite.':
      average!=null?'Your average for this whiskey is '+average.toFixed(1)+'/10.':
      b.stars!=null?'You gave this bottle '+b.stars+' out of 5 stars.':
      b.rating==='Daily Drinker'?'You marked this as a regular pick.':
      'A starting point from your cabinet. Ratings will help personalize your picks.';
    if(mode==='explore')reason=!last?'No matching tasting in your journal yet.':'You’ve logged this whiskey '+(matches.length===1?'once.':matches.length+' times.');
    if(mode==='revisit')reason=last?'Last recorded tasting · '+new Date(last+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):'No recorded tasting for this whiskey yet.';
    if(match)reason='Matched on '+match+'.';
    return {b,reason,tags,last,count:matches.length,average,preference,match};
  });
  rows.sort((a,b)=>{
    if(mode==='explore'&&a.count!==b.count)return a.count-b.count;
    if(mode==='revisit'){
      const order=(a.last||'9999').localeCompare(b.last||'9999');
      if(order)return order;
    }
    return b.preference-a.preference||b.b.remaining-a.b.remaining||a.b.id-b.b.id;
  });
  const seen=new Set();
  return rows.filter(row=>{
    if(moods[mood].length&&!row.match)return false;
    const key=JSON.stringify([normalize(row.b.name),normalize(row.b.release),row.b.year,row.b.proof]);
    if(seen.has(key))return false;
    seen.add(key);return true;
  });
}
