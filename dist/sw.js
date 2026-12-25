// Cache only this game's self-contained HTML on the single local preview port.
const name='yunlan-wind-preview-v2';
const page=new URL('./',self.location.href).href;
function suitable(response) {
  return response.status===200 && response.headers.get('X-Yunlan-Preview')==='2';
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const response=await fetch(page,{cache:'no-store'});
  if(!suitable(response))throw Error('Missing preview');
  await (await caches.open(name)).put(page,response);
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  const u=new URL(event.request.url);
  if(event.request.method!=='GET'||u.origin!==self.location.origin||
    (u.pathname!=='/'&&u.pathname!=='/index.html'))return;
  event.respondWith((async()=>{
    const cache=await caches.open(name);
    try{
      const fresh=await fetch(event.request);
      if(suitable(fresh))await cache.put(page,fresh.clone());
      return fresh;
    }catch{
      return (await cache.match(page))||Response.error();
    }
  })());
});
