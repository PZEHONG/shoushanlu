import test from 'node:test';
import assert from 'node:assert/strict';
import { localFrame, distance, validateTerrain, sampleTerrain, normalizeRoute, drapeRoute, locate, LRU, routeBounds,downsample } from '../dist/geo.mjs';

const terrain={n:3,bounds:[114,27,114.02,27.02],heights:[0,0,0,0,100,0,0,0,0]};
test('WGS84 local metric frame uses ellipsoid radii and north is negative Z',()=>{
 const f=localFrame(0,0);assert.deepEqual(f.project(0,0),[0,0]);
 assert.ok(Math.abs(f.project(1,0)[0]-111.31949)<.001);
 assert.ok(Math.abs(f.project(0,1)[1]+110.57428)<.001);
 assert.throws(()=>localFrame(0,89));
});
test('distance is geographic meters and robust for identical points',()=>{
 assert.equal(distance([0,0],[0,0]),0);assert.ok(Math.abs(distance([0,0],[1,0])-111195)<2);
});
test('terrain validation rejects malformed, nonfinite and excessive grids',()=>{
 assert.equal(validateTerrain(terrain),terrain);
 for(const t of [{...terrain,n:1},{...terrain,heights:[1]},{...terrain,bounds:[0,0,0,1]},{...terrain,heights:[NaN,...terrain.heights.slice(1)]}])assert.throws(()=>validateTerrain(t));
 assert.throws(()=>sampleTerrain(terrain,115,27));
});
test('triangle interpolation matches mesh rather than bilinear saddle',()=>{
 assert.equal(sampleTerrain(terrain,114.005,27.015),0);
 assert.ok(Math.abs(sampleTerrain(terrain,114.0075,27.0125)-50)<1e-7);
 assert.ok(Math.abs(sampleTerrain(terrain,114.01,27.01)-100)<1e-7);
 assert.equal(sampleTerrain(terrain,114.02,27),0);
});
test('route normalization excludes gaps, preserves missing altitude and removes duplicates',()=>{
 const r=normalizeRoute([[[114,27,10],[114,27,10],[114.001,27,null]],[[114.01,27,50],[114.011,27,60]]]);
 assert.equal(r.points.length,4);assert.deepEqual(r.segmentStarts,[0,2]);
 assert.ok(r.length<210);assert.equal(r.points[1][2],null);
 assert.equal(locate(r,.75).from,2);assert.equal(locate(r,1).t,1);
 assert.throws(()=>normalizeRoute([[[114,27,0],[114,27,10]]]));
 assert.throws(()=>normalizeRoute([[[181,27,0],[114,27,0]]]));
});
test('drape splits at grid/triangle crossings and lies on active terrain',()=>{
 const r=normalizeRoute([[[114,27.02,0],[114.02,27,0]]]);
 const lines=drapeRoute(r,terrain);assert.ok(lines[0].length>3);
 const f=localFrame(114.01,27.01);
 for(let i=1;i<lines[0].length;i++){
  const a=lines[0][i-1],b=lines[0][i],p=a.map((v,j)=>(v+b[j])/2);
  const [lon,lat]=f.unproject(p[0],p[2]);
  assert.ok(Math.abs(p[1]-(sampleTerrain(terrain,lon,lat)*.001*1.6+.008))<1e-7);
 }
});
test('LRU is bounded and refreshes recently accessed entries',()=>{
 const c=new LRU(2);c.set('a',1);c.set('b',2);assert.equal(c.get('a'),1);c.set('c',3);
 assert.equal(c.get('b'),undefined);assert.equal(c.size,2);
});
test('bounds reject antimeridian and excessive extent',()=>{
 assert.throws(()=>routeBounds([[179,0],[-179,0]]));
 assert.throws(()=>routeBounds([[0,0],[3,0]]));
 assert.ok(routeBounds([[114,27],[114.01,27.01]])[0]<114);
});
test('singleton segments do not create unreachable start/end markers',()=>{
 const r=normalizeRoute([[[114,27,0]],[[114.001,27,1],[114.002,27,2]],[[114.01,27,10]]]);
 assert.equal(r.points.length,2);assert.deepEqual(r.segmentStarts,[0]);assert.equal(r.discardedSingletons,2);
 assert.equal(locate(r,0).from,0);assert.equal(locate(r,1).to,r.points.length-1);
});
test('all LODs preserve exact draping through triangle and grid edges',()=>{
 const t={n:17,bounds:[114,27,114.1,27.1],heights:Array.from({length:289},(_,i)=>200+Math.sin(i*31.7)*150)};
 const r=normalizeRoute([[[114.002,27.003,0],[114.096,27.083,0]],[[114.09,27.099,0],[114.001,27.001,0]]]);
 const f=localFrame(114.05,27.05);
 for(const step of [1,2,4])for(const line of drapeRoute(r,downsample(t,step),0))for(let i=1;i<line.length;i++){
  for(const u of [.1,.5,.9]){const a=line[i-1],b=line[i],x=a[0]+(b[0]-a[0])*u,z=a[2]+(b[2]-a[2])*u,y=a[1]+(b[1]-a[1])*u,[lon,lat]=f.unproject(x,z);
   assert.ok(Math.abs(y-(sampleTerrain(downsample(t,step),lon,lat)*.001*1.6+.008))<1e-7);
  }
 }
});
test('draping rejects pathological zigzags before exhausting browser memory',()=>{
 const t={n:17,bounds:[114,27,114.1,27.1],heights:Array(289).fill(100)};
 const r=normalizeRoute([Array.from({length:15000},(_,i)=>i%2?[114.099,27.099,0]:[114.001,27.001,0])]);
 assert.throws(()=>drapeRoute(r,t),/过于复杂/);
});
