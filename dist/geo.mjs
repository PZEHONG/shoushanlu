// Original implementation. World units: km, X east, Y up, Z south.
export const EXAGGERATION=1.6, CLEARANCE=.008;
const RAD=Math.PI/180;
export function localFrame(lon,lat){
 if(!Number.isFinite(lon)||!Number.isFinite(lat)||Math.abs(lat)>85)throw Error('暂不支持极地区域');
 const a=6378137,e2=6.6943799901413165e-3,s=Math.sin(lat*RAD),d=Math.sqrt(1-e2*s*s);
 const east=a/d*Math.cos(lat*RAD)*RAD/1000,north=a*(1-e2)/(d*d*d)*RAD/1000;
 return {project:(x,y)=>[(x-lon)*east,(lat-y)*north],unproject:(x,z)=>[lon+x/east,lat-z/north],east,north};
}
export function validCoord(p){return Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0])<=180&&Math.abs(p[1])<=85;}
export function distance(a,b){const dlat=(b[1]-a[1])*RAD,dlon=(b[0]-a[0])*RAD,h=Math.sin(dlat/2)**2+Math.cos(a[1]*RAD)*Math.cos(b[1]*RAD)*Math.sin(dlon/2)**2;return 6371008.8*2*Math.asin(Math.min(1,Math.sqrt(h)));}
export function extrema(values){let min=Infinity,max=-Infinity;for(const h of values)if(Number.isFinite(h)){min=Math.min(min,h);max=Math.max(max,h)}return {min,max};}
export function validateTerrain(t){
 if(!t||!Number.isInteger(t.n)||t.n<2||t.n>513||!Array.isArray(t.bounds)||t.bounds.length!==4||!t.bounds.every(Number.isFinite))throw Error('DEM 网格格式无效');
 const [w,s,e,n]=t.bounds;if(w>=e||s>=n||w< -180||e>180||s< -85||n>85||!Array.isArray(t.heights)||t.heights.length!==t.n*t.n||t.heights.some(h=>!Number.isFinite(h)||h< -12000||h>10000))throw Error('DEM 数据不完整或范围无效');
 const f=localFrame((w+e)/2,(s+n)/2);if((e-w)*f.east>200||(n-s)*f.north>200)throw Error('地形范围超过 200 km，请分段导入');
 return t;
}
export function contains(t,points){const [w,s,e,n]=t.bounds;return points.every(p=>p[0]>=w&&p[0]<=e&&p[1]>=s&&p[1]<=n);}
// PlaneGeometry triangles are (top-left, bottom-left, top-right), (bottom-left, bottom-right, top-right).
export function sampleTerrain(t,lon,lat){
 const [w,s,e,n]=t.bounds;if(lon<w-1e-9||lon>e+1e-9||lat<s-1e-9||lat>n+1e-9)throw Error('轨迹超出当前 DEM 覆盖范围');
 const x=Math.max(0,Math.min(t.n-1,(lon-w)/(e-w)*(t.n-1))),y=Math.max(0,Math.min(t.n-1,(n-lat)/(n-s)*(t.n-1)));
 const ix=Math.min(Math.floor(x),t.n-2),iy=Math.min(Math.floor(y),t.n-2),fx=x-ix,fy=y-iy,at=(a,b)=>t.heights[b*t.n+a];
 const a=at(ix,iy),b=at(ix,iy+1),c=at(ix+1,iy+1),d=at(ix+1,iy);
 return fx+fy<=1?a+(d-a)*fx+(b-a)*fy:c+(b-c)*(1-fx)+(d-c)*(1-fy);
}
export function downsample(t,step){
 if(step===1)return t;const n=Math.ceil((t.n-1)/step)+1,heights=[];
 for(let y=0;y<n;y++)for(let x=0;x<n;x++)heights.push(sampleTerrain(t,t.bounds[0]+x/(n-1)*(t.bounds[2]-t.bounds[0]),t.bounds[3]-y/(n-1)*(t.bounds[3]-t.bounds[1])));
 return {...t,n,heights};
}
export function normalizeRoute(segments,metadata={}){
 const points=[],distances=[],segmentStarts=[],legs=[],times=[];let length=0,discardedSingletons=0,inputCount=0;
 for(const segment of segments){if(!Array.isArray(segment))throw Error('轨迹分段格式错误');const clean=[];
  for(const raw of segment){if(!validCoord(raw))throw Error('GPX 包含无效经纬度或极地区域');
   if(++inputCount>50000)throw Error('轨迹超过 50,000 点，请先简化');
   const p=[raw[0],raw[1],Number.isFinite(raw[2])?raw[2]:null],time=Number.isFinite(raw[3])?raw[3]:null;
   if(clean.length&&distance(clean.at(-1),p)<.01)continue;clean.push([...p,time]);
  }
  if(clean.length<2){if(clean.length)discardedSingletons++;continue}segmentStarts.push(points.length);let previous=null;
  for(const raw of clean){const p=raw.slice(0,3),time=raw[3];
   const index=points.length;if(previous){const lengthBefore=length;length+=distance(previous,p);legs.push({from:index-1,to:index,start:lengthBefore,end:length});}
   points.push(p);distances.push(length);times.push(time);previous=p;
  }
 }
 if(points.length<2||!legs.length||length<.01)throw Error('GPX 至少需要两个不同的有效轨迹点');
 routeBounds(points);const {min,max}=extrema(points.map(p=>p[2]));
 return {...metadata,points,distances,segmentStarts,legs,times,length,discardedSingletons:discardedSingletons+(metadata.discardedSingletons||0),minAltitude:Number.isFinite(min)?min:null,maxAltitude:Number.isFinite(max)?max:null};
}
export function routeBounds(points){
 let w=Infinity,s=Infinity,e=-Infinity,n=-Infinity;for(const p of points){w=Math.min(w,p[0]);e=Math.max(e,p[0]);s=Math.min(s,p[1]);n=Math.max(n,p[1])}
 if(e-w>180)throw Error('暂不支持跨越日期变更线的轨迹');
 const padX=Math.max((e-w)*.12,.005),padY=Math.max((n-s)*.12,.005),bounds=[w-padX,s-padY,e+padX,n+padY];
 if(bounds[0]< -180||bounds[2]>180||bounds[1]< -85||bounds[3]>85)throw Error('暂不支持极地或跨日期变更线的轨迹');
 const f=localFrame((w+e)/2,(s+n)/2);if((bounds[2]-bounds[0])*f.east>200||(bounds[3]-bounds[1])*f.north>200)throw Error('轨迹范围超过 200 km，请分段导入');
 return bounds;
}
export function locate(route,progress){
 const target=Math.max(0,Math.min(1,progress))*route.length;let lo=0,hi=route.legs.length-1;
 while(lo<hi){const m=(lo+hi)>>1;if(route.legs[m].end<target)lo=m+1;else hi=m;}
 const leg=route.legs[lo];return {...leg,t:Math.max(0,Math.min(1,(target-leg.start)/(leg.end-leg.start))),distance:target};
}
export function worldPoint(t,lon,lat,base=extrema(t.heights).min){const [w,s,e,n]=t.bounds,[x,z]=localFrame((w+e)/2,(s+n)/2).project(lon,lat);return [x,(sampleTerrain(t,lon,lat)-base)/1000*EXAGGERATION+CLEARANCE,z];}
export function drapeRoute(route,t,base=extrema(t.heights).min){
 const [w,s,e,n]=t.bounds,grid=p=>[(p[0]-w)/(e-w)*(t.n-1),(n-p[1])/(n-s)*(t.n-1)],lines=[];
 const stops=new Set(route.segmentStarts.slice(1));let line=[],totalVertices=0;
 for(const leg of route.legs){if(stops.has(leg.from)&&line.length){lines.push(line);line=[]}
  const a=route.points[leg.from],b=route.points[leg.to],[ax,ay]=grid(a),[bx,by]=grid(b),dx=bx-ax,dy=by-ay,cuts=[0,1];
  // Grid rows, columns and diagonals x+y=integer form every triangle edge.
  for(const [v,d] of [[ax,dx],[ay,dy],[ax+ay,dx+dy]])if(Math.abs(d)>1e-12){const low=Math.min(v,v+d),high=Math.max(v,v+d);for(let k=Math.floor(low)+1;k<high;k++){const u=(k-v)/d;if(u>1e-10&&u<1-1e-10)cuts.push(u)}}
  cuts.sort((a,b)=>a-b);let last=-1;
  for(const u of cuts){if(u-last<1e-10)continue;last=u;if(u===0&&line.length)continue;if(++totalVertices>200000)throw Error('轨迹过于复杂，请先简化或分段导入');line.push(worldPoint(t,a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u,base));}
 }
 if(line.length)lines.push(line);return lines;
}
export class LRU{
 constructor(limit=8){this.limit=limit;this.map=new Map()}
 get size(){return this.map.size}
 get(key){if(!this.map.has(key))return;const value=this.map.get(key);this.map.delete(key);this.map.set(key,value);return value}
 set(key,value){this.map.delete(key);this.map.set(key,value);while(this.map.size>this.limit)this.map.delete(this.map.keys().next().value);return value}
}
