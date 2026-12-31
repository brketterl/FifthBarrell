import {createHash} from 'node:crypto';
import {searchCatalog} from './catalog.js';
import {referenceURL} from './label-ai.js';

const keys=['distillery','proof','age_years','size_ml','release','year','label','expression','bourbon_notes'];
const empty=v=>v==null||String(v).trim()==='';
const normal=v=>String(v??'').normalize('NFKC').toLowerCase().replace(/[’']/g,'').replace(/\s+/g,' ').trim();
const signature=b=>createHash('sha256').update(JSON.stringify([b.id,b.name,b.catalog_id,b.research_id,...keys.map(k=>b[k])])).digest('hex');
const queryFor=b=>[b.name,b.label,b.expression,b.release,b.year,b.distillery,b.proof!=null?b.proof+' proof':'']
  .filter(v=>!empty(v)).join(' ').trim().slice(0,250);

export function setupCompletion(db,catalogById,research,validate,enabled){
  const owned=db.prepare('SELECT * FROM bottles WHERE id=? AND member_id=?');
  function candidate(b,record,local){
    if(!record)return null;
    const fields=local?{}:record.fields;
    if(local){
      for(const k of ['name',...keys]){
        const value=k==='year'?record.release_year:record[k];
        if(!empty(value))fields[k]={value,url:referenceURL(record.url)};
      }
    }
    if(!fields.name||(!local&&!fields.name.url))return null;
    const differences=[],suggestions=[];
    for(const k of keys){
      const f=fields[k];
      if(empty(f?.value))continue;
      if(!empty(b[k])){
        if(k!=='bourbon_notes'&&normal(b[k])!==normal(f.value))differences.push({key:k,value:f.value});
      }else if(local||f.url)suggestions.push({key:k,value:f.value,url:f.url});
    }
    if(!suggestions.length)return null;
    return {id:record.id,kind:local?'catalog':'research',source:local?record.source:'Bottle research',
      name:fields.name.value,url:fields.name.url,checked:local?record.last_verified:record.checked,
      exact:normal(b.name)===normal(fields.name.value),differences,suggestions};
  }
  function review(b,extra=[]){
    const seen=new Set(),matches=[];
    function add(record,local=false){
      if(!record||seen.has(record.id))return;
      seen.add(record.id);
      const result=candidate(b,record,local);
      if(result)matches.push(result);
    }
    add(catalogById.get(b.catalog_id),true);
    for(const c of searchCatalog(b.name).results)add(c,true);
    add(research.profile(b.research_id));
    for(const r of [...research.cached(queryFor(b)),...research.cached(b.name),...extra])add(r);
    const rank=m=>(m.differences.length?4:0)+(m.exact?0:2)+(m.kind==='catalog'?0:1);
    matches.sort((a,b)=>rank(a)-rank(b));
    return {matches:matches.slice(0,6).concat(matches.slice(6).filter(m=>m.kind==='research')),
      bottle:Object.fromEntries(['id','name',...keys.filter(k=>k!=='bourbon_notes')].map(k=>[k,b[k]])),
      version:signature(b),query:queryFor(b),enabled};
  }
  return async function complete(req,res,user,id,send,body){
    if(!user)return send(res,401,{error:'Please sign in.'});
    const member=user.member_id;
    const find=()=>owned.get(id,member);
    const input=req.method==='GET'?null:await body(req,4096);
    const b=find();
    if(!b)return send(res,404,{error:'Bottle unavailable in your cabinet.'});
    if(req.method==='GET')return send(res,200,review(b));

    const changed=()=>send(res,409,{error:'Bottle changed. Reopen it to review the latest details.'});
    if(input?.version!==signature(b))return changed();
    if(req.method==='POST'){
      if(!enabled)return send(res,503,{error:'AI search is unavailable.'});
      const result=await research.search({query:queryFor(b)},member);
      const latest=find();
      if(!latest||signature(latest)!==input.version)return changed();
      return send(res,200,{...review(b,result.matches),results:result.matches.map(m=>m.id),cached:result.cached});
    }
    if(req.method!=='PATCH')return send(res,405,{error:'Method not allowed.'});
    const local=input.kind==='catalog';
    const source=local?catalogById.get(input.source):research.profile(input.source);
    const match=candidate(b,source,local);
    const chosen=input.fields;
    if(!match||!Array.isArray(chosen)||!chosen.length||chosen.length>keys.length||new Set(chosen).size!==chosen.length)
      throw Error('Select details from a match.');
    if(match.differences.some(d=>['proof','year','release'].includes(d.key)))throw Error('Proof or release differs. Choose another match.');
    const updates={};
    for(const key of chosen){
      const fact=match.suggestions.find(f=>f.key===key);
      if(!fact)throw Error('Only blank fields with a source can be filled.');
      updates[key]=fact.value;
    }
    const clean=validate({...b,...updates},user,b.photo_id);
    // Names come exclusively from the allowlist. Guard each blank in the UPDATE too.
    const sql='UPDATE bottles SET '+chosen.map(k=>k+'=?').join(',')+' WHERE id=? AND member_id=? AND '+
      chosen.map(k=>"("+k+" IS NULL OR trim("+k+")='')").join(' AND ');
    if(!db.prepare(sql).run(...chosen.map(k=>clean[k]),id,member).changes)return changed();
    return send(res,200,{saved:chosen.length});
  };
}
