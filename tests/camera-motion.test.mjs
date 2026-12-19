import test from 'node:test';
import assert from 'node:assert/strict';
import {createMotion,sampleMotion} from '../dist/camera-motion.mjs';
const pose=(position,target=[0,0,0])=>({position,target});
const length=v=>Math.hypot(...v);
test('camera motion starts and ends at exact poses with no overshoot',()=>{
 const from=pose([18,0,0]),to=pose([9.5,0,0]),m=createMotion(from,to,100,800,true);
 assert.deepEqual(sampleMotion(m,100).position,from.position);
 assert.deepEqual(sampleMotion(m,900).position,to.position);assert.ok(sampleMotion(m,900).done);
 assert.deepEqual(sampleMotion(m,2000).position,to.position);
 const middle=sampleMotion(m,500);assert.ok(middle.position[0]>9.5&&middle.position[0]<18);
});
test('globe focus follows an arc above the sphere, including the antipodal case',()=>{
 for(const to of [pose([-9.5,0,0]),pose([0,9.5,0])]){
  const m=createMotion(pose([18,0,0]),to,0,800,true);
  for(let now=0;now<=800;now+=10){const p=sampleMotion(m,now);assert.ok(p.position.every(Number.isFinite));assert.ok(length(p.position)>=9.5-1e-9)}
 }
});
test('zoom respects an off-origin terrain target',()=>{
 const m=createMotion(pose([10,4,2],[2,1,2]),pose([6,2.5,2],[2,1,2]),0,400,true),p=sampleMotion(m,200);
 assert.deepEqual(p.target,[2,1,2]);assert.ok(p.position[0]>6&&p.position[0]<10);
});
test('reduced motion completes immediately and input snapshots cannot be mutated',()=>{
 const from=pose([18,0,0]),to=pose([9.5,0,0]),m=createMotion(from,to,0,0,true);
 to.position[0]=99;assert.deepEqual(sampleMotion(m,0).position,[9.5,0,0]);assert.ok(sampleMotion(m,0).done);
});
test('retargeted zoom responds while wheel events continue',()=>{
 let current=pose([18,0,0]),goal=18;
 for(let i=0;i<40;i++){
  goal=Math.max(6.3,goal*Math.exp(-40*.0012));
  const motion=createMotion(current,pose([goal,0,0]),i*16,360,true,'out');
  current=sampleMotion(motion,i*16+16);
 }
 assert.ok(length(current.position)<15,'Zoom must move before scrolling ends');
 assert.ok(length(current.position)>=6.3);
});
