// Cache this game's HTML, Three.js vendor bundle, Blender GLB models, and R9 VFX textures on the local preview port.
const name='yunlan-wind-preview-v9';
const page=new URL('./',self.location.href).href;
const MODELS=[
  'hero','enemy_guard','enemy_heavy','boss_zhenshan','convoy_lead',
  'weapon_katana','weapon_spear','weapon_greatsword','weapon_dual','flysword',
  'hall','archway','maple_tree','pine_tree','lantern',
  'chest_0','chest_1','chest_2','chest_3',
  'vfx_slash_arc','vfx_heavy_cleave','vfx_spear_helix','vfx_parry_ring'
];
const VFX_TEXTURES=['ink_slash','lava_crack','wind_noise','parry_seal'];
const ASSETS=[
  new URL('./assets/vendor/three-bundle.min.js',self.location.href).href,
  ...MODELS.map(m=>new URL('./assets/models/'+m+'.glb',self.location.href).href),
  ...VFX_TEXTURES.map(t=>new URL('./assets/vfx/'+t+'.webp',self.location.href).href)
];
function suitable(response){
  return response.status===200 && response.headers.get('X-Yunlan-Preview')==='2';
}
function cacheableAsset(response){
  return response.status===200 && (response.type==='basic'||response.type==='default');
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const response=await fetch(page,{cache:'no-store'});
  if(!suitable(response))throw Error('Missing preview');
  const cache=await caches.open(name);
  await cache.put(page,response);
  await Promise.all(ASSETS.map(async u=>{
    try{
      const r=await fetch(u,{cache:'no-store'});
      if(cacheableAsset(r))await cache.put(u,r);
    }catch{}
  }));
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const k of await caches.keys()){
    if(k!==name&&k.startsWith('yunlan-wind-preview-'))await caches.delete(k);
  }
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const u=new URL(event.request.url);
  if(event.request.method!=='GET'||u.origin!==self.location.origin)return;
  const isPage=u.pathname==='/'||u.pathname==='/index.html'||u.pathname.endsWith('/yunlan-wind/')||u.pathname.endsWith('/yunlan-wind/index.html');
  const isAsset=u.pathname.includes('/assets/vendor/')||u.pathname.includes('/assets/models/')||u.pathname.includes('/assets/vfx/');
  if(!isPage&&!isAsset)return;
  event.respondWith((async()=>{
    const cache=await caches.open(name);
    if(isAsset){
      const hit=await cache.match(event.request);
      if(hit)return hit;
      try{
        const fresh=await fetch(event.request);
        if(cacheableAsset(fresh))await cache.put(event.request,fresh.clone());
        return fresh;
      }catch{
        return Response.error();
      }
    }
    try{
      const fresh=await fetch(event.request);
      if(suitable(fresh))await cache.put(page,fresh.clone());
      return fresh;
    }catch{
      return (await cache.match(page))||Response.error();
    }
  })());
});
