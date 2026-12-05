const CACHE='anubis-shell-v3';
const BASE='/aarontanofficial-anubis-ai/';
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll([BASE,BASE+'manifest.webmanifest',BASE+'anubis-icon.svg',BASE+'anubis-icon.jpg'])));self.skipWaiting();});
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

self.addEventListener('push',event=>{
 let payload={};
 try{payload=event.data?event.data.json():{};}catch{payload={body:event.data?.text()||''};}
 event.waitUntil(self.registration.showNotification(payload.title||'ANUBIS Morning Brief',{body:payload.body||'Your daily briefing is ready.',icon:BASE+'anubis-icon.jpg',badge:BASE+'anubis-icon.jpg',tag:payload.tag||'anubis-morning-brief',data:{url:payload.url||BASE}}));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const target=event.notification.data?.url||BASE;
 event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(windows=>{
  for(const client of windows){if('focus'in client){client.navigate(target);return client.focus();}}
  return self.clients.openWindow(target);
 }));
});
