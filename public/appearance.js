// Resolve the device preference before the first paint.
(()=>{
  const system=matchMedia('(prefers-color-scheme: dark)');
  const standalone=matchMedia('(display-mode: standalone)');
  let mode='system',installPrompt;
  function apply(choice){
    mode=['light','dark'].includes(choice)?choice:'system';
    const dark=mode==='dark'||mode==='system'&&system.matches;
    document.documentElement.dataset.theme=dark?'dark':'light';
    document.querySelector('meta[name="theme-color"]').content=dark?'#19141b':'#faf5ec';
    document.querySelectorAll('[data-appearance]').forEach(button=>{
      button.setAttribute('aria-pressed',String(button.dataset.appearance===mode));
    });
  }
  try{mode=localStorage.getItem('fb:appearance');}catch{}
  apply(mode);
  system.addEventListener?.('change',()=>apply(mode));
  window.addEventListener('storage',event=>{if(event.key==='fb:appearance')apply(event.newValue);});
  function installState(installed=standalone.matches||navigator.standalone===true){
    const button=document.querySelector('#install-app');
    if(!button)return;
    button.hidden=installed||!installPrompt;
    document.querySelector('#install-help').hidden=installed||!!installPrompt;
    document.querySelector('#installed-app').hidden=!installed;
  }
  window.addEventListener('beforeinstallprompt',event=>{
    event.preventDefault();
    installPrompt=event;
    installState();
  });
  window.addEventListener('appinstalled',()=>{installPrompt=null;installState(true);});
  standalone.addEventListener?.('change',()=>installState());
  document.addEventListener('DOMContentLoaded',()=>{
    apply(mode);
    for(const button of document.querySelectorAll('[data-appearance]'))button.onclick=()=>{
      apply(button.dataset.appearance);
      try{localStorage.setItem('fb:appearance',mode);}catch{}
    };
    const button=document.querySelector('#install-app');
    button.onclick=async()=>{
      const event=installPrompt;
      if(!event)return;
      installPrompt=null;button.disabled=true;
      let accepted=false;
      try{await event.prompt();accepted=(await event.userChoice).outcome==='accepted';}
      catch{}finally{button.disabled=false;installState(accepted||standalone.matches);}
    };
    installState();
    const connection=()=>{
      for(const message of document.querySelectorAll('.connection-notice'))message.hidden=navigator.onLine;
    };
    connection();
    window.addEventListener('offline',connection);
    window.addEventListener('online',connection);
    if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).catch(()=>{});
  });
})();
