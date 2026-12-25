(function(){
 if(!location.pathname.includes('/app/'))return; // public website is not the downloadable app
 if('serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('../sw.js',{scope:'../app/'}).catch(()=>{}));
 let deferred=null;const btn=document.createElement('button');btn.type='button';btn.textContent='⬇ Install gym software';btn.id='installAppBtn';
 btn.style.cssText='position:fixed;right:14px;bottom:14px;z-index:60;border:0;border-radius:99px;padding:12px 16px;background:#c8f169;color:#141a0d;font:700 13px system-ui;box-shadow:0 10px 30px #0008;cursor:pointer;display:none';
 document.addEventListener('DOMContentLoaded',()=>document.body.appendChild(btn));
 window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e;if(!matchMedia('(display-mode: standalone)').matches&&!document.getElementById('loginScreen')?.classList.contains('hidden'))btn.style.display='block'});
 btn.onclick=async()=>{if(deferred){deferred.prompt();await deferred.userChoice;deferred=null;btn.style.display='none';return}
  alert('Install this software: browser menu → Install app / Add to Home Screen. iPhone Safari: Share → Add to Home Screen. You will stay signed in on this device.');};
 setTimeout(()=>{if(!matchMedia('(display-mode: standalone)').matches&&/iphone|ipad/i.test(navigator.userAgent)&&!document.getElementById('loginScreen')?.classList.contains('hidden'))btn.style.display='block'},1200);
 window.install7DaysFitness=()=>btn.click();
})();
