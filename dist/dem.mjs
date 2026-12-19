import {LRU, routeBounds, contains, validateTerrain} from './geo.mjs';
export const DEM_SOURCE='https://s3.amazonaws.com/elevation-tiles-prod/terrarium/';
const memory=new LRU(24),CACHE='shoushanlu-dem-v2',MAX_DISK_TILES=64;
export function tileXY(lon,lat,z){return [(lon+180)/360*2**z,(1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2*2**z]}
export const decodeTerrarium=(r,g,b)=>r*256+g+b/256-32768;
const check=signal=>signal?.throwIfAborted();
async function tile(z,x,y,signal){
 check(signal);const url=`${DEM_SOURCE}${z}/${x}/${y}.png`,cached=memory.get(url);if(cached)return cached;
 let disk;try{disk=await caches.open(CACHE)}catch{/* Storage can be disabled; network remains usable. */}
 let response;try{response=await disk?.match(url)}catch{/* Ignore unavailable storage. */}
 let fromDisk=!!response;
 async function download(){const timeout=AbortSignal.timeout(18000);return fetch(url,{signal:signal?AbortSignal.any([signal,timeout]):timeout,credentials:'omit'})}
 async function decode(res){
  if(!res.ok)throw Error('DEM 数据源响应 '+res.status);
  const blob=await res.blob();if(blob.size>2*1024*1024)throw Error('DEM 瓦片过大');
  const bitmap=await createImageBitmap(blob);try{
   if(bitmap.width!==256||bitmap.height!==256)throw Error('DEM 瓦片尺寸无效');
   const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
   const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(bitmap,0,0);
   const rgba=ctx.getImageData(0,0,256,256).data,values=new Float32Array(256*256);
   for(let i=0;i<values.length;i++){if(rgba[i*4+3]!==255)throw Error('DEM 瓦片包含缺失值');values[i]=decodeTerrarium(rgba[i*4],rgba[i*4+1],rgba[i*4+2]);}
   return values;
  }finally{bitmap.close()}
 }
 if(!response)response=await download();let values;
 try{values=await decode(response.clone())}catch(error){
  if(!fromDisk)throw error;try{await disk.delete(url)}catch{}check(signal);response=await download();fromDisk=false;values=await decode(response.clone());
 }
 check(signal);memory.set(url,values);
 if(disk&&!fromDisk){try{await disk.put(url,response);const keys=await disk.keys();for(const key of keys.slice(0,Math.max(0,keys.length-MAX_DISK_TILES)))await disk.delete(key)}catch{/* Quota/network cache failures do not block terrain. */}}
 return values;
}
export function tilePlan(bounds){
 const [w,s,e,n]=bounds;let z=12,keys;
 do{const [x0,y0]=tileXY(w,n,z),[x1,y1]=tileXY(e,s,z);keys=[];
  for(let y=Math.floor(y0-1/512);y<=Math.floor(y1+1/512);y++)for(let x=Math.floor(x0-1/512);x<=Math.floor(x1+1/512);x++)keys.push([z,x,y]);
  if(keys.length<=48)break;z--;
 }while(z>=5);
 return {z,keys};
}
export async function loadOnlineTerrain(points,{signal,onProgress=()=>{}}={}){
 const bounds=routeBounds(points),{z,keys}=tilePlan(bounds),tiles=new Map();let cursor=0,done=0;
 const group=new AbortController(),combined=signal?AbortSignal.any([signal,group.signal]):group.signal;
 try{await Promise.all(Array.from({length:Math.min(4,keys.length)},async()=>{
  while(cursor<keys.length){check(combined);const [level,x,y]=keys[cursor++],data=await tile(level,x,y,combined);tiles.set(x+','+y,data);onProgress(++done,keys.length)}
 }))}catch(error){group.abort();if(signal?.aborted)throw error;throw Error('真实 DEM 加载失败，请检查网络后重试。'+(error.name==='TimeoutError'?' 数据源响应超时。':''));}
 check(signal);const n=257,[w,s,e,north]=bounds,heights=[];
 const pixel=(x,y)=>{const tx=Math.floor(x/256),ty=Math.floor(y/256);return tiles.get(tx+','+ty)[(y-ty*256)*256+x-tx*256]};
 for(let row=0;row<n;row++)for(let col=0;col<n;col++){
  const [tx,ty]=tileXY(w+(e-w)*col/(n-1),north-(north-s)*row/(n-1),z),px=tx*256-.5,py=ty*256-.5,x=Math.floor(px),y=Math.floor(py),fx=px-x,fy=py-y;
  const h=(pixel(x,y)*(1-fx)+pixel(x+1,y)*fx)*(1-fy)+(pixel(x,y+1)*(1-fx)+pixel(x+1,y+1)*fx)*fy;
  heights.push(Math.round(h*100)/100);
 }
 return validateTerrain({n,bounds,heights,zoom:z,source:'Mapzen / AWS Terrain Tiles · Terrarium',accessed:new Date().toISOString().slice(0,10),online:true});
}
export async function terrainForRoute(points,index,getJSON,options){
 for(const entry of index)if(contains(entry,points)){const t=validateTerrain(await getJSON(entry.url));check(options?.signal);return t}
 return loadOnlineTerrain(points,options);
}
export const demCacheInfo=()=>({memoryTiles:memory.size,maxMemoryTiles:24,maxDiskTiles:MAX_DISK_TILES});
