import * as THREE from 'three';
import {downsample, extrema, localFrame, worldPoint, drapeRoute, EXAGGERATION} from './geo.mjs';
const PALETTES={atlas:['#254839','#647e54','#b8c5a4'],alpine:['#253d4a','#7f9f9c','#e1e8dd'],sand:['#806544','#b79460','#e4c28b']};

function makeHiker(size){
 const person=new THREE.Group(),scale=Math.max(.06,Math.min(.43,size*.012));person.userData.kind='hiker';
 const green=new THREE.MeshBasicMaterial({color:0x76f45a,toneMapped:false,depthTest:false}),dark=new THREE.MeshBasicMaterial({color:0x123a1c,toneMapped:false,depthTest:false});
 const add=(geometry,material,x,y,z,parent=person)=>{const m=new THREE.Mesh(geometry,material);m.position.set(x*scale,y*scale,z*scale);m.renderOrder=3;parent.add(m);return m};
 add(new THREE.SphereGeometry(.42*scale,12,8),green,0,3.05,0);
 add(new THREE.CapsuleGeometry(.33*scale,1.0*scale,4,8),green,0,2.15,0);
 add(new THREE.BoxGeometry(.66*scale,.9*scale,.28*scale),dark,0,2.15,-.34);
 for(const side of [-1,1]){
  const arm=add(new THREE.CapsuleGeometry(.12*scale,.8*scale,3,6),green,side*.52,2.15,0);arm.rotation.z=side*.26;
  const pivot=new THREE.Group();pivot.position.set(side*.2*scale,1.43*scale,0);person.add(pivot);
  add(new THREE.CapsuleGeometry(.14*scale,.9*scale,3,6),dark,0,-.62,0,pivot);(person.userData.legs??=[]).push(pivot);
 }
 return person;
}

function routeRibbon(line,width){
 const vertices=[];
 for(let i=1;i<line.length;i++){
  const a=line[i-1],b=line[i],dx=b[0]-a[0],dz=b[2]-a[2],length=Math.hypot(dx,dz);if(length<1e-9)continue;
  const x=-dz/length*width/2,z=dx/length*width/2,up=.025;
  const al=[a[0]+x,a[1]+up,a[2]+z],ar=[a[0]-x,a[1]+up,a[2]-z],bl=[b[0]+x,b[1]+up,b[2]+z],br=[b[0]-x,b[1]+up,b[2]-z];
  vertices.push(...al,...ar,...bl,...ar,...br,...bl);
 }
 const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));return geometry;
}
export class TerrainView{
 constructor(terrain,route,{theme='atlas',desert=false}={}){
  this.terrain=terrain;this.route=route;this.base=extrema(terrain.heights).min;this.top=extrema(terrain.heights).max;
  const [w,s,e,n]=terrain.bounds;this.frame=localFrame((w+e)/2,(s+n)/2);this.width=(e-w)*this.frame.east;this.depth=(n-s)*this.frame.north;this.size=Math.max(this.width,this.depth);
  this.group=new THREE.Group();this.group.scale.y=1/EXAGGERATION;this.lod=new THREE.LOD();this.lod.autoUpdate=false;this.group.add(this.lod);this.level=-1;this.grids=[1,2,4].map(step=>downsample(terrain,step));
  this.material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,side:THREE.DoubleSide});this.texture=null;this.disposed=false;this.fallbackTheme=desert?'sand':'atlas';this.palette=null;
  // Blend the image mask with the real palette in linear color space, without making the terrain transparent.
  this.material.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader
   .replace('#include <map_fragment>',`#ifdef USE_MAP
    vec4 sampledDiffuseColor = texture2D( map, vMapUv );
    diffuseColor.rgb *= mix( vColor, sampledDiffuseColor.rgb, sampledDiffuseColor.a );
   #endif`)
   .replace('#include <color_fragment>',`#ifndef USE_MAP
    #include <color_fragment>
   #endif`)};
  for(let level=0;level<3;level++){
   const t=this.grids[level],geo=new THREE.PlaneGeometry(this.width,this.depth,t.n-1,t.n-1);geo.rotateX(-Math.PI/2);
   for(let i=0;i<geo.attributes.position.count;i++)geo.attributes.position.setY(i,(t.heights[i]-this.base)/1000*EXAGGERATION);
   geo.computeVertexNormals();this.lod.addLevel(new THREE.Mesh(geo,this.material),[0,this.size*2.5,this.size*4][level],.08);
  }
  this.setTheme(theme==='atlas'&&desert?'sand':theme);this.buildWalls();this.markerPositions=[];
  if(route){
   const peak=route.points.reduce((a,p,i)=>p[2]>route.points[a][2]?i:a,0);this.markerIndices=[0,peak,route.points.length-1];
   this.markerGroup=new THREE.Group();this.group.add(this.markerGroup);
   for(let j=0;j<3;j++){const mesh=new THREE.Mesh(new THREE.SphereGeometry(Math.min(.065,this.size*.006),12,8),new THREE.MeshBasicMaterial({color:j===2?0xf0c997:0xdaef9d}));this.markerGroup.add(mesh);this.markerPositions.push(mesh.position);}
   this.traveler=makeHiker(this.size);this.group.add(this.traveler);
  }
  this.activateLevel(0);
 }
 buildWalls(){
  const t=this.grids[0],pos=this.lod.levels[0].object.geometry.attributes.position,perimeter=[];
  for(let i=0;i<t.n;i++)perimeter.push(i);for(let i=1;i<t.n;i++)perimeter.push(i*t.n+t.n-1);for(let i=t.n-2;i>=0;i--)perimeter.push((t.n-1)*t.n+i);for(let i=t.n-2;i>0;i--)perimeter.push(i*t.n);
  const wall=[];for(let j=0;j<perimeter.length;j++){const a=perimeter[j],b=perimeter[(j+1)%perimeter.length],ax=pos.getX(a),az=pos.getZ(a),ay=pos.getY(a),bx=pos.getX(b),bz=pos.getZ(b),by=pos.getY(b);wall.push(ax,ay,az,ax,-.4,az,bx,by,bz,bx,by,bz,ax,-.4,az,bx,-.4,bz)}
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(wall,3));geo.computeVertexNormals();this.group.add(new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color:0x243c31,roughness:1,side:THREE.DoubleSide})));
 }
 setTheme(theme){
  this.theme=theme;if(theme!=='satellite')this.fallbackTheme=PALETTES[theme]?theme:'atlas';
  const satellite=theme==='satellite'&&!!this.texture,nextMap=satellite?this.texture:null;
  if(this.material.map!==nextMap){this.material.map=nextMap;this.material.needsUpdate=true}
  if(this.palette===this.fallbackTheme)return;this.palette=this.fallbackTheme;
  const [low,mid,high]=PALETTES[this.fallbackTheme].map(c=>new THREE.Color(c));
  for(let k=0;k<this.lod.levels.length;k++){
   const colors=[],t=this.grids[k];for(const h of t.heights){const f=(h-this.base)/(this.top-this.base||1),color=f<.55?low.clone().lerp(mid,f/.55):mid.clone().lerp(high,(f-.55)/.45);colors.push(...color.toArray())}
   this.lod.levels[k].object.geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  }
 }
 setImagery(texture){if(this.disposed){texture.dispose();return false}this.texture?.dispose();this.texture=texture;texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=4;this.setTheme(this.theme);return true}
 setExaggeration(value){this.group.scale.y=value/EXAGGERATION;if(this.traveler)this.traveler.scale.y=1/this.group.scale.y}
 displayed(lon,lat){const p=this.world(lon,lat);p.y*=this.group.scale.y;return p}
 world(lon,lat){return new THREE.Vector3(...worldPoint(this.grids[this.level],lon,lat,this.base))}
 activateLevel(level){
  if(this.level===level)return false;this.level=level;
  if(this.path){this.group.remove(this.path);this.path.traverse(o=>o.geometry?.dispose());this.pathMaterial.dispose()}
  if(this.route){
   this.path=new THREE.Group();this.pathMaterial=new THREE.MeshBasicMaterial({color:0xe33c32,side:THREE.DoubleSide,depthTest:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});this.pathVertices=0;
   for(const line of drapeRoute(this.route,this.grids[level],this.base)){
    this.pathVertices+=line.length;const mesh=new THREE.Mesh(routeRibbon(line,Math.max(.035,this.size*.003)),this.pathMaterial);mesh.renderOrder=2;this.path.add(mesh);
   }
   this.group.add(this.path);this.markerIndices.forEach((i,j)=>this.markerPositions[j].copy(this.world(...this.route.points[i])));
  }
  return true;
 }
 update(camera){this.lod.update(camera);return this.activateLevel(this.lod.getCurrentLevel())}
 dispose(){this.disposed=true;this.texture?.dispose();this.texture=null;const materials=new Set();this.group.traverse(o=>{o.geometry?.dispose();if(o.material)materials.add(o.material)});materials.forEach(m=>m.dispose());this.group.removeFromParent()}
}
