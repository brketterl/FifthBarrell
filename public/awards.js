(()=>{
  const modal=$('#awards'),status=$('#award-status'),data=$('#award-data'),share=$('#award-share');
  const awards=[
    ['host','Gathering host','Host a flight with at least one pour.','M12 31v-9a14 14 0 0 1 28 0v9M8 32h36M26 8V5M26 32v11M17 43h18'],
    ['contributor','Bottle contributor','Commit a bottle in the planner and have the host launch the flight.','M22 9h8v12l5 5v16H17V26l5-5ZM22 14h8M17 29h18M17 37h18'],
    ['scout','Shelf scout','Share a wishlist sighting with Spotted it.','M34 34l9 9M37 23a14 14 0 1 1-28 0 14 14 0 1 1 28 0M23 16v14M16 23h14']
  ];
  let sharing=false,request=0;
  function draw(result){
    sharing=result.sharing;
    status.textContent=sharing?'Sharing with society members':'Your awards are private';
    share.textContent=sharing?'Stop sharing my awards':'Share my awards';
    $('#award-list').innerHTML=awards.map(([key,title,hint,path])=>{
      const earned=result.mine.includes(key);
      return `<div class="award-row ${earned?'earned':''}">
        <svg aria-hidden="true" width="52" height="52" viewBox="0 0 52 52" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="26" cy="26" r="24" stroke-dasharray="1 4"/><path d="${path}"/></svg>
        <div><strong>${title}</strong>${earned?'<b>Earned</b>':''}<small>${hint}</small></div></div>`;
    }).join('')+'<p>Blind flights count after every pour is revealed.</p>';
    $('#award-board').innerHTML=awards.map(([key,title])=>{
      const names=result.shared.filter(r=>r.award===key).map(r=>escape(r.name));
      return names.length?`<strong>${title}</strong><p>${names.join(' · ')}</p>`:'';
    }).join('')||'<p>No awards shared yet.</p>';
    data.hidden=false;
  }
  async function update(save){
    const token=++request;
    share.disabled=true;
    status.textContent=save?'Saving…':'Loading awards…';
    try{
      const result=await (save?api('awards','PUT',{sharing:!sharing}):api('awards'));
      if(token===request)draw(result);
    }catch(e){
      if(token===request){status.textContent=e.message;toast(e.message);}
    }finally{if(token===request)share.disabled=false;}
  }
  $('#open-awards').onclick=()=>{data.hidden=true;modal.showModal();update(false);};
  share.onclick=()=>update(true);
  modal.addEventListener('close',()=>{request++;data.hidden=true;});
})();
