const CACHE='7daysfitness-v20261225b';
const SHELL=['./','index.html','classes.html','plans.html','trainers.html','visit.html','style.css','public.js','manifest.webmanifest','pwa.js','icons/icon-192.png','icons/icon-512.png','app/','app/index.html','app/app.css?v=20261225b','app/app.js?v=20261225b','app/config.js'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET')return;
 const url=new URL(e.request.url);
 if(url.hostname.endsWith('supabase.co'))return; // live gym data: network only, never stale-cache records
 e.respondWith(fetch(e.request).then(res=>{const copy=res.clone();caches.open(CACHE).then(c=>c.put(e.request,copy));return res})
  .catch(()=>caches.match(e.request,{ignoreSearch:true}).then(hit=>hit||caches.match('app/index.html'))));
});
