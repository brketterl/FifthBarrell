// Only intercept app navigations. Never store member data, credentials, or app responses.
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET'||request.mode!=='navigate')return;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin||url.pathname!=='/')return;
  event.respondWith(fetch(request).catch(()=>new Response(`<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#251923"><title>Fifth Barrel Society · Offline</title>
<style>body{background:radial-gradient(ellipse at top,#542639,#1d141e);color:#fff5e5;margin:0;min-height:100dvh;display:grid;place-items:center;font:16px/1.5 system-ui}
main{padding:28px;max-width:24rem}small{color:#ffd392;letter-spacing:.14em}h1{font:38px/1.1 Georgia,serif}a{display:inline-block;background:#ffcf87;color:#321929;padding:13px 24px;border-radius:32px;text-decoration:none;font-weight:600}</style>
<main><small>FIFTH BARREL SOCIETY</small><h1>Let’s reconnect.</h1>
<p>Connect to the internet to open your cabinet and flights. If you started a draft on this device, reopen that pour after reconnecting.</p>
<a href="">Try again</a></main></html>`,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"}})));
});
