// Shared by the host's preview and server validation.
export const themes={
  contrast:'Distillery tour',
  proof:'Proof ladder',
  age:'Age comparison'
};
export const label=b=>[b.name,b.release,b.year].filter(Boolean).join(' · ');
const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export const identity=b=>JSON.stringify([norm(b.name),norm(b.release),b.year??null,b.proof??null]);
export const version=b=>JSON.stringify([b.member_id,identity(b),b.distillery,b.age_years]);
export function available(bottles,commitments){
  const taken=new Set(commitments.map(c=>norm(c.bottle)));
  return bottles.filter(b=>b.remaining>0&&b.rating!=='Do not Buy Again'&&
    ![label(b),b.name,[b.name,b.release].filter(Boolean).join(' ')].some(name=>taken.has(norm(name))));
}
export function candidates(bottles,theme){
  const seen=new Set();
  return bottles.filter(b=>{
    if((theme==='proof'&&!(b.proof>0))||(theme==='age'&&!(b.age_years>0)))return false;
    const k=identity(b);
    if(seen.has(k))return false;
    seen.add(k);return true;
  });
}
export function lineup(bottles,theme,size){
  const options=candidates(bottles,theme);
  const count=Math.min(size,options.length);
  if(!count)return [];
  if(theme!=='contrast'){
    const field=theme==='proof'?'proof':'age_years';
    options.sort((a,b)=>a[field]-b[field]||a.id-b.id);
    return Array.from({length:count},(_,i)=>options[Math.round(i*(options.length-1)/Math.max(1,count-1))]);
  }
  // Select distinct makers first, then maximize proof contrast.
  const selected=[],makers=new Set();
  while(selected.length<count){
    let best=-1,index=0;
    for(const [i,b] of options.entries()){
      const maker=norm(b.distillery);
      const gap=b.proof&&selected.length?Math.min(...selected.map(s=>s.proof?Math.abs(s.proof-b.proof):0)):0;
      const score=(maker&&!makers.has(maker)?300:0)+gap+(b.proof?1:0);
      if(score>best){best=score;index=i;}
    }
    const [pick]=options.splice(index,1);
    makers.add(norm(pick.distillery));selected.push(pick);
  }
  return selected;
}
export function order(picks,theme){
  if(theme==='proof')picks.sort((a,b)=>a.proof-b.proof);
  if(theme==='age')picks.sort((a,b)=>a.age_years-b.age_years);
  return picks;
}
export function explain(picks,i,theme){
  const b=picks[i],prior=picks.slice(0,i);
  if(theme==='proof'){
    if(!i)return 'Starts the comparison at '+b.proof+' proof.';
    const diff=Number((b.proof-prior.at(-1).proof).toFixed(2));
    return diff?'Steps up by '+diff+' proof.':'Same proof as the previous pour for a side-by-side comparison.';
  }
  if(theme==='age')return b.age_years+' years old'+(!i?' · Start with the youngest.':b.age_years===prior.at(-1).age_years?' · Compare bottles of the same age.':' · A longer time in oak.');
  if(!i)return b.distillery?'Opens the tour with '+b.distillery+'.':'Sets the starting point for the flight.';
  if(b.distillery&&!prior.some(p=>norm(p.distillery)===norm(b.distillery)))return 'Brings in a different producer, '+b.distillery+'.';
  if(b.proof&&prior.at(-1).proof&&b.proof!==prior.at(-1).proof)return 'Compare '+b.proof+' proof with the previous '+prior.at(-1).proof+'.';
  return b.distillery?'Another expression from '+b.distillery+'.':'An additional bottle with no recorded distillery.';
}
