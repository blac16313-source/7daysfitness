(function(){
 if(!location.pathname.includes('/app/'))return;
 const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
 if('serviceWorker' in navigator){
  window.addEventListener('load',()=>navigator.serviceWorker.register('../sw.js',{scope:'/app/'}).catch(()=>{}));
 }
 let deferred=null;
 let installed=standalone();
 const btn=document.createElement('button');
 btn.type='button';btn.textContent='Install management app';btn.id='installAppBtn';
 btn.style.cssText='position:fixed;right:16px;bottom:16px;z-index:1000;border:1px solid #c7bda9;border-radius:999px;padding:13px 18px;background:#f0e8d9;color:#25271f;font:700 13px system-ui;box-shadow:0 8px 28px #25271f24;cursor:pointer;display:none';
 function signedIn(){return !document.getElementById('appShell')?.classList.contains('hidden')}
 function refresh(){
  const link=document.getElementById('installLink');
  if(link)link.style.display=(installed||standalone())?'none':'';
  if(installed||standalone()||!signedIn()){btn.style.display='none';return}
  btn.style.display='block';
  btn.textContent=deferred?'↓ Install management app':'How to install management app';
 }
 document.addEventListener('DOMContentLoaded',()=>{document.body.appendChild(btn);refresh()});
 const shell=document.getElementById('appShell');
 if(shell&&'MutationObserver'in window)new MutationObserver(refresh).observe(shell,{attributes:true,attributeFilter:['class']});
 window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e;refresh()});
 window.addEventListener('appinstalled',()=>{installed=true;deferred=null;refresh()});
 const displayMode=matchMedia('(display-mode: standalone)');
 if(displayMode.addEventListener)displayMode.addEventListener('change',refresh);
 btn.addEventListener('click',async()=>{
  if(deferred){
   const promptEvent=deferred;deferred=null;
   await promptEvent.prompt();
   const choice=await promptEvent.userChoice;
   if(choice?.outcome==='accepted')btn.textContent='Installing…';
   refresh();
   return;
  }
  alert('To install: open your browser menu (⋮) and choose “Install app” or “Add to Home screen”. The installed 7 Days Fitness Management icon opens the management dashboard directly. On iPhone: Share → Add to Home Screen.');
 });
 window.install7DaysFitness=()=>btn.click();
 refresh();
})();