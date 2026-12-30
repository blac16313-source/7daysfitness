const CACHE='7daysfitness-app-v20261230-multigym3';
const SHELL=['/app/','/app/index.html','/app/app.css?v=20261230compact1','/app/app.js?v=20261230multigym2','/app/config.js','/manifest.webmanifest','/pwa.js?v=20261230multigym2','/icons/icon.svg'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==CACHE).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET')return;
 const u=new URL(e.request.url);
 if(u.hostname.endsWith('supabase.co'))return;
 if(!u.pathname.startsWith('/app/')&&!u.pathname.endsWith('/manifest.webmanifest')&&!u.pathname.includes('/icons/'))return;
 e.respondWith(fetch(e.request).then(r=>{if(r.ok){const c=r.clone();caches.open(CACHE).then(x=>x.put(e.request,c));}return r}).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(h=>h||caches.match('/app/index.html'))));
});