(()=>{
  const el=id=>document.getElementById('guest-'+id);
  const code=location.hash.slice(1),join=el('join'),rate=el('rate'),status=el('status');
  let session='',current=null,busy=false,flight;
  const key='fb-guest-'+code;
  try{session=sessionStorage.getItem(key)||'';}catch{}
  const label=p=>p.revealed&&p.sample?p.sample+' · '+p.name:p.name;
  function edit(p){
    current=p;rate.hidden=!p;
    if(!p)return;
    el('bottle').textContent=label(p);
    rate.elements.score.value=p.score??'';
    rate.elements.notes.value=p.notes||'';
    el('skip').hidden=p.score!=null;
    highlight();
  }
  function highlight(){
    for(const b of el('scores').children)b.setAttribute('aria-pressed',String(Number(rate.elements.score.value)===Number(b.textContent)));
  }
  function render(data,advance){
    flight=data;join.hidden=true;el('pours').hidden=false;
    const pending=data.pours.filter(p=>!p.done);
    el('progress').textContent=data.name+' · '+(data.pours.length-pending.length)+' of '+data.pours.length+' complete';
    el('list').replaceChildren();
    for(const p of data.pours){
      const button=document.createElement('button');button.type='button';
      button.textContent=label(p)+' · '+(p.score!=null?p.score+'/10':p.done?'Skipped':'Taste');
      button.onclick=()=>{edit(p);status.textContent='';rate.scrollIntoView({block:'nearest'});};
      el('list').append(button);
    }
    if(!advance&&current&&data.pours.some(p=>p.id===current.id)){
      el('bottle').textContent=label(data.pours.find(p=>p.id===current.id));
    }else edit(pending[0]);
    if(!data.pours.length)status.textContent='Waiting for the host to add pours.';
    else if(!current)status.textContent='All done. Tap a pour to review it.';
    else if(advance)status.textContent='Saved.';
  }
  async function request(action,fields={}){
    if(busy)return;
    busy=true;rate.inert=true;join.inert=true;el('list').inert=true;
    status.textContent='';
    try{
      const response=await fetch('/api/guest/'+action,{method:'POST',credentials:'omit',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({code,session,...fields})});
      const data=await response.json();
      if(!response.ok){
        if(response.status===403){
          el('title').textContent='Flight unavailable';join.hidden=true;el('pours').hidden=true;
        }
        if(response.status===401){session='';el('pours').hidden=true;join.hidden=false;}
        throw Error(data.error);
      }
      el('title').textContent=data.event.name;
      el('member').href='/#flight='+data.event.id;
      if(action==='preview'){join.hidden=false;return;}
      if(data.session){
        session=data.session;
        try{sessionStorage.setItem(key,session);}catch{}
      }
      render(data,action==='save');
    }catch(error){
      status.textContent=error.message;
      if(!flight&&join.hidden&&el('title').textContent==='Opening flight…')el('title').textContent='Reload to retry';
    }finally{busy=false;rate.inert=false;join.inert=false;el('list').inert=false;}
  }
  for(let i=1;i<=10;i++){
    const b=document.createElement('button');b.type='button';b.textContent=i;
    b.onclick=()=>{rate.elements.score.value=i;highlight();};
    el('scores').append(b);
  }
  rate.elements.score.oninput=highlight;
  join.onsubmit=e=>{e.preventDefault();request('join',{name:join.elements.name.value});};
  rate.onsubmit=e=>{e.preventDefault();request('save',{pour:current.id,score:Number(rate.elements.score.value),notes:rate.elements.notes.value});};
  el('skip').onclick=()=>{
    if((rate.elements.notes.value||rate.elements.score.value)&&!confirm('Skip without saving this entry?'))return;
    request('save',{pour:current.id,skip:true,notes:''});
  };
  el('refresh').onclick=()=>request('state');
  request(session?'state':'preview');
})();
