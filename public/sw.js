const CACHE='anubis-shell-v2';
const BASE='/aarontanofficial-anubis-ai/';
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll([BASE,BASE+'manifest.webmanifest',BASE+'anubis-icon.svg'])));self.skipWaiting();});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('anubis-shell-')&&k!==CACHE).map(k=>caches.delete(k)))));self.clients.claim();});
self.addEventListener('fetch',event=>{
 const request=event.request;
 if(request.method!=='GET'||new URL(request.url).origin!==self.location.origin)return;
 if(request.mode==='navigate'){
  event.respondWith(fetch(request).then(response=>{if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(request,copy));}return response;}).catch(()=>caches.match(request).then(hit=>hit||caches.match(BASE))));
  return;
 }
 if(new URL(request.url).pathname.startsWith(BASE)){
  event.respondWith(caches.open(CACHE).then(async cache=>{
   const cached=await cache.match(request);
   const network=fetch(request).then(response=>{if(response.ok)cache.put(request,response.clone());return response;}).catch(()=>null);
   return cached||await network||new Response('',{status:504,statusText:'Offline'});
  }));
 }
});
