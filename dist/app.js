import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';
import { TerrainView } from './terrain-view.mjs';
import { normalizeRoute, validateTerrain, sampleTerrain, extrema, locate, LRU } from './geo.mjs';
import { parseGPX, MAX_GPX_BYTES } from './gpx.mjs';
import { terrainForRoute, demCacheInfo } from './dem.mjs';
import { createMotion, sampleMotion } from './camera-motion.mjs';

const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const toast=message=>{$('toast').textContent=message;$('toast').style.opacity=1;clearTimeout(window.toastTimer);window.toastTimer=setTimeout(()=>$('toast').style.opacity=0,5000)};
let mode='globe',playing=false,progress=0,speed=1,route=null,terrain=null,view=null,globeGroup,labels=[];
let catalog=[],current=null,collectionView=false,topOnly=false,requestId=0,loadController=null,follow=false;
let last=performance.now(),recording=null,demIndex=[],loading=false,focusPointIndex=null,cameraMotion=null,cameraIntent=0;
let focusedGlobeId=null,pendingGlobeSelection=null,modeTransition=null;
const saved=new Set(),resourceCache=new LRU(6),inflight=new Map(),followOffset=new THREE.Vector3(),vec=new THREE.Vector3();
try{const raw=JSON.parse(localStorage.getItem('shoushanlu:collection')||'[]');if(Array.isArray(raw))raw.filter(x=>typeof x==='string').forEach(x=>saved.add(x));if(localStorage.getItem('shoushanlu:wugong')==='1')saved.add('wugong')}catch{}

function renderList(){
 const q=$('search').value.trim().toLowerCase();const items=catalog.filter(r=>(!collectionView||saved.has(r.id))&&(!topOnly||r.isTopTen)&&[r.name,r.region,r.variant,r.english].join(' ').toLowerCase().includes(q));
 $('catalogCount').textContent=items.length+' / '+catalog.length;$('routeList').replaceChildren();
 for(const r of items){const b=document.createElement('button');b.className='catalog-card'+(r.id===current?.id?' selected':'');b.dataset.route=r.id;b.setAttribute('aria-pressed',String(r.id===current?.id));b.innerHTML=`<span class="catalog-number">${String(catalog.indexOf(r)+1).padStart(2,'0')}</span><span><small>${esc(r.region)}</small><strong>${esc(r.name)}<em>${saved.has(r.id)?'已收录':''}</em></strong><span class="catalog-variant">${esc(r.variant)}</span><span class="status-badge ${r.trackStatus}">${r.trackStatus==='verified'?'导入轨迹':r.trackStatus==='mapped'?'地图路线 · 未闭合':'真实地形 · 轨迹待补'}</span></span>`;b.onclick=()=>selectRoute(r.id,'terrain');$('routeList').appendChild(b)}
 $('empty').hidden=items.length>0;$('empty').textContent=q?'没有找到匹配的山野，试试山名或省份。':collectionView?'山册里还没有匹配路线，先收入一座山。':'暂无匹配路线。';$('count').textContent=catalog.filter(r=>saved.has(r.id)).length;
}
function updateCollection(){const imported=current?.id==='imported';$('save').disabled=!current||imported;$('save').textContent=imported?'本地 GPX · 仅本次浏览':saved.has(current?.id)?'✓ 已收入山册':'＋ 收入山册';$('save').setAttribute('aria-pressed',String(saved.has(current?.id)));renderList()}
$('save').onclick=()=>{if(!current||current.id==='imported')return;const id=current.id;saved.has(id)?saved.delete(id):saved.add(id);try{localStorage.setItem('shoushanlu:collection',JSON.stringify([...saved]));localStorage.removeItem('shoushanlu:wugong');toast(saved.has(id)?current.name+'已收入山册':'已从山册移除')}catch{toast('本次收藏未能写入浏览器，请勿关闭页面')}updateCollection()};
for(const id of ['explore','collection'])$(id).onclick=()=>{collectionView=id==='collection';$('explore').classList.toggle('active',!collectionView);$('collection').classList.toggle('active',collectionView);$('listTitle').textContent=collectionView?'我的山册':'全部山野';renderList()};
$('search').oninput=renderList;
for(const id of ['allFilter','topFilter'])$(id).onclick=()=>{topOnly=id==='topFilter';$('allFilter').classList.toggle('active',!topOnly);$('topFilter').classList.toggle('active',topOnly);renderList()};

const host=$('scene');let renderer;
try{renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'high-performance'})}catch(error){$('loading').textContent='无法开启三维画面，请使用支持 WebGL 的浏览器并开启硬件加速。';throw error}
renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));renderer.setClearColor(0x0b1515);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15;host.appendChild(renderer.domElement);
const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(39,1,.005,1000),controls=new OrbitControls(camera,renderer.domElement);
controls.enableDamping=true;controls.dampingFactor=.07;controls.enablePan=false;controls.autoRotateSpeed=.28;
scene.add(new THREE.HemisphereLight(0xe9f5df,0x1b2a21,1.25));const sun=new THREE.DirectionalLight(0xffebc3,2.5);sun.position.set(-15,18,14);scene.add(sun);const fill=new THREE.DirectionalLight(0x82c5cf,.45);fill.position.set(20,8,-15);scene.add(fill);
function resize(){if(!host.clientWidth||!host.clientHeight)return;camera.aspect=host.clientWidth/host.clientHeight;camera.updateProjectionMatrix();renderer.setSize(host.clientWidth,host.clientHeight)}new ResizeObserver(resize).observe(host);resize();
renderer.domElement.addEventListener('webglcontextlost',event=>{event.preventDefault();playing=false;finishRecording(false);loadController?.abort();requestId++;showError('三维显示已中断，请刷新页面恢复。',()=>location.reload());updatePlay()});
renderer.domElement.addEventListener('webglcontextrestored',()=>location.reload());
function earthPoint(lon,lat,r=5){const a=THREE.MathUtils.degToRad(lat),b=THREE.MathUtils.degToRad(lon);return new THREE.Vector3(r*Math.cos(a)*Math.cos(b),r*Math.sin(a),-r*Math.cos(a)*Math.sin(b))}
function addLabel(text,point,type='terrain'){const el=document.createElement('div');el.className='map-label'+(type==='globe'?' globe-label':'');el.textContent=text;$('labels').appendChild(el);labels.push({el,point,type});return el}
function makeGlobe(){
 globeGroup=new THREE.Group();scene.add(globeGroup);const texture=new THREE.TextureLoader().load('./earth.jpg',undefined,undefined,()=>toast('地球影像加载失败，可继续查看山体'));texture.colorSpace=THREE.SRGBColorSpace;
 globeGroup.add(new THREE.Mesh(new THREE.SphereGeometry(5,96,64),new THREE.MeshStandardMaterial({map:texture,roughness:1,metalness:0,color:0xa6c2ae})));
 globeGroup.add(new THREE.Mesh(new THREE.SphereGeometry(5.09,80,48),new THREE.ShaderMaterial({transparent:true,side:THREE.BackSide,vertexShader:'varying vec3 vN; varying vec3 vV; void main(){vN=normalize(normalMatrix*normal); vec4 p=modelViewMatrix*vec4(position,1.);vV=normalize(-p.xyz);gl_Position=projectionMatrix*p;}',fragmentShader:'varying vec3 vN; varying vec3 vV; void main(){float a=pow(1.-abs(dot(vN,vV)),3.);gl_FragColor=vec4(.35,.7,.65,a*.38);}'})));
 const positions=[];let seed=12;const random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296};
 for(let i=0;i<500;i++)positions.push(...new THREE.Vector3(random()-.5,random()-.5,random()-.5).normalize().multiplyScalar(65).toArray());
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));globeGroup.add(new THREE.Points(g,new THREE.PointsMaterial({color:0x839c8e,size:.035,transparent:true,opacity:.5})));
}
function addGlobeMarkers(){for(const r of catalog){const point=earthPoint(...r.center,5.04),el=document.createElement('button');el.className='map-label globe-dot';el.setAttribute('aria-label','定位'+r.name);el.setAttribute('aria-pressed','false');el.dataset.archive=r.id;el.title='聚焦'+r.name+'，再次点击进入山体';el.onclick=()=>{
 if(mode!=='globe')return;
 if(loading&&pendingGlobeSelection?.id===r.id){pendingGlobeSelection.enter=true;return}
 if(current?.id===r.id&&!loading){if(focusedGlobeId===r.id)enterTerrain();else focusGlobe(r)}
 else{const pending={id:r.id,enter:false};selectRoute(r.id,'globe',{focus:true,markerRequest:pending});pendingGlobeSelection=pending}
 };$('labels').appendChild(el);labels.push({el,point,type:'globe',routeId:r.id,dot:true});const label=addLabel(r.name+' · '+r.region,earthPoint(...r.center,5.28),'globe');labels.at(-1).routeId=r.id;label.dataset.archive=r.id}}
function cameraPose(){return {position:camera.position.toArray(),target:controls.target.toArray()}}
function animateCamera(position,target,duration=700,easing='smooth'){
 cameraIntent++;
 setFollow(false);controls.autoRotate=false;$('rotate').setAttribute('aria-pressed','false');
 // Flush any remaining orbit damping before capturing the starting pose.
 const damping=controls.enableDamping;controls.enableDamping=false;controls.update();controls.enableDamping=damping;
 cameraMotion=createMotion(cameraPose(),{position,target},performance.now(),matchMedia('(prefers-reduced-motion: reduce)').matches?0:duration,true,easing);
 if(cameraMotion.duration===0){camera.position.fromArray(position);controls.target.fromArray(target);camera.lookAt(controls.target);cameraMotion=null;controls.update()}
}
function focusGlobe(r){
 if(mode!=='globe')return;focusedGlobeId=r.id;host.closest('.stage').classList.add('globe-focused');$('scale').textContent='区域聚焦 · 再次点击光点进入山体';
 animateCamera(earthPoint(...r.center,9.5).toArray(),[0,0,0],950);
}
function clearModeTransition(){
 if(!modeTransition)return;const {overlay,animation}=modeTransition;modeTransition=null;animation?.cancel();overlay.remove();overlay.width=overlay.height=0;
}
function enterTerrain(){
 if(mode!=='globe'||!view||loading)return;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;let overlay;
 if(!reduced){
  // Snapshot the current frame; the same Three.js renderer then draws the terrain.
  renderer.render(scene,camera);overlay=document.createElement('canvas');overlay.className='scene-transition';overlay.setAttribute('aria-hidden','true');overlay.width=renderer.domElement.width;overlay.height=renderer.domElement.height;
  const context=overlay.getContext('2d');if(context)context.drawImage(renderer.domElement,0,0);else overlay=null;
 }
 setMode('terrain');if(reduced)return;
 const destination=cameraPose(),target=new THREE.Vector3(...destination.target);
 camera.position.sub(target).multiplyScalar(1.28).add(target);controls.update();animateCamera(destination.position,destination.target,900);
 if(overlay){
  host.appendChild(overlay);const animation=overlay.animate([{opacity:1,transform:'scale(1)'},{opacity:0,transform:'scale(1.18)'}],{duration:900,easing:'cubic-bezier(.4,0,.2,1)',fill:'forwards'});
  const transition={overlay,animation};modeTransition=transition;animation.onfinish=()=>{if(modeTransition===transition)clearModeTransition()};
 }
}
function defaultCamera(){
 clearModeTransition();focusedGlobeId=null;cameraMotion=null;cameraIntent++;host.closest('.stage').classList.remove('globe-focused');
 setFollow(false);
 if(mode==='globe'){$('scale').textContent='地区定位 · 点击光点聚焦';camera.position.copy(earthPoint(current?.center[0]??102,current?.center[1]??33,18));controls.target.set(0,0,0);controls.minDistance=6.3;controls.maxDistance=28;controls.maxPolarAngle=Math.PI;controls.enablePan=false}
 else if(view){const size=view.size,fit=Math.max(1,.9/camera.aspect);camera.position.set(size*.98*fit,size*1.42*fit,size*1.35*fit);controls.target.set(0,-size*.06,0);controls.minDistance=Math.max(.15,size*.05);controls.maxDistance=size*6;controls.maxPolarAngle=Math.PI*.48;controls.enablePan=true}
 controls.update();
}
function setMode(next){
 if(!view)return;if(recording&&next!==mode)finishRecording(false);mode=next;playing=false;controls.autoRotate=false;$('rotate').setAttribute('aria-pressed','false');globeGroup.visible=next==='globe';view.group.visible=next==='terrain';
 $('caption').hidden=next!=='globe';$('profilePanel').hidden=next!=='terrain'||!route;$('pendingPanel').hidden=next!=='terrain'||!!route;$('terrainNote').hidden=next!=='terrain';$('terrainOptions').hidden=next!=='terrain';
 updateImageryDisplay();$('globeBtn').classList.toggle('active',next==='globe');$('terrainBtn').classList.toggle('active',next==='terrain');$('sceneTitle').textContent=next==='globe'?'地球视角':'地形视角';$('scale').textContent=next==='globe'?'地区定位 · 点击光点选择':route?(current?.trackStatus==='mapped'?'真实 DEM · 地图路线贴地':'真实 DEM · 轨迹贴地'):'区域 DEM · 轨迹待补';defaultCamera();updatePlay();
}
$('globeBtn').onclick=()=>setMode('globe');$('terrainBtn').onclick=()=>{if(mode==='globe')enterTerrain();else setMode('terrain')};$('enter').onclick=enterTerrain;
$('reset').onclick=()=>{finishRecording(false);playing=false;updatePlay();defaultCamera()};
$('rotate').onclick=()=>{clearModeTransition();cameraMotion=null;cameraIntent++;setFollow(false);controls.autoRotate=!controls.autoRotate;$('rotate').setAttribute('aria-pressed',String(controls.autoRotate))};
function zoom(mult){clearModeTransition();const endpoint=cameraMotion?.to||cameraPose(),target=new THREE.Vector3(...endpoint.target),v=new THREE.Vector3(...endpoint.position).sub(target),len=THREE.MathUtils.clamp(v.length()*mult,controls.minDistance,controls.maxDistance);animateCamera(target.clone().add(v.setLength(len)).toArray(),target.toArray(),360,'out')}
$('zoomIn').onclick=()=>zoom(.8);$('zoomOut').onclick=()=>zoom(1.25);
host.closest('.stage').addEventListener('wheel',event=>{
 if(mode!=='globe')return;event.preventDefault();event.stopImmediatePropagation();
 const pixels=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?host.clientHeight:1);
 zoom(Math.exp(THREE.MathUtils.clamp(pixels*.0012,-.4,.4)));
},{capture:true,passive:false});

function updatePlay(){
 $('play').textContent=playing?'Ⅱ':'▶';$('play').setAttribute('aria-label',playing?'暂停路线':'播放路线');$('playState').textContent=playing?'正在沿路线游览':progress>=1?'已走完整条路线':'拖动进度，探索起伏';
 $('exportVideo').disabled=!route||loading||!window.MediaRecorder||!renderer.domElement.captureStream;$('exportVideo').textContent=recording?'结束录制':'录制回放';
}
function clock(seconds){return Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0')}
function setProgress(p,pointIndex=null){
 if(!route||!view?.traveler)return;focusPointIndex=pointIndex;progress=THREE.MathUtils.clamp(p,0,1);const leg=pointIndex===null?locate(route,progress):{from:pointIndex,to:pointIndex,t:0,distance:route.distances[pointIndex]},a=route.points[leg.from],b=route.points[leg.to],lon=THREE.MathUtils.lerp(a[0],b[0],leg.t),lat=THREE.MathUtils.lerp(a[1],b[1],leg.t);
 view.traveler.position.copy(view.world(lon,lat));const [ax,az]=view.frame.project(a[0],a[1]),[bx,bz]=view.frame.project(b[0],b[1]);if(Math.hypot(bx-ax,bz-az)>1e-8)view.traveler.rotation.y=Math.atan2(bx-ax,bz-az);$('currentKm').textContent=(leg.distance/1000).toFixed(1);
 $('altitude').textContent=`${route.elevationSource==='dem'?'DEM':'记录'} ${Math.round(THREE.MathUtils.lerp(a[2],b[2],leg.t))} m · 地表 ${Math.round(sampleTerrain(terrain,lon,lat))} m`;
 $('progress').value=Math.round(progress*1000);$('progress').setAttribute('aria-valuetext',`${(leg.distance/1000).toFixed(2)} / ${(route.length/1000).toFixed(2)} 千米`);
 $('profileCursor').setAttribute('x1',progress*700);$('profileCursor').setAttribute('x2',progress*700);$('replayTime').textContent=clock(progress*Number($('duration').value))+' / '+clock(Number($('duration').value));
}
$('play').onclick=()=>{if(!route||loading)return;if(progress>=1)setProgress(0);playing=!playing;if(recording&&!playing)finishRecording(true);last=performance.now();updatePlay()};
$('progress').oninput=event=>{finishRecording(false);playing=false;setProgress(Number(event.target.value)/1000);updatePlay()};
$('speed').onclick=()=>{if(recording)return;speed=speed===1?2:speed===2?4:1;$('speed').textContent=speed+'×'};
$('duration').onchange=()=>{finishRecording(false);setProgress(progress)};
function setFollow(value){follow=!!value&&!!route&&mode==='terrain';$('follow').setAttribute('aria-pressed',String(follow));if(follow){controls.autoRotate=false;$('rotate').setAttribute('aria-pressed','false');const d=Math.max(.8,Math.min(view.size*.3,4));followOffset.set(d*.7,d*.8,d);}}
$('follow').onclick=()=>{clearModeTransition();cameraMotion=null;cameraIntent++;setFollow(!follow)};controls.addEventListener('start',()=>{clearModeTransition();cameraMotion=null;cameraIntent++;setFollow(false)});
$('theme').onchange=()=>{if(recording){finishRecording(false);playing=false;updatePlay();toast('地表模式已切换，录制已取消。')}view?.setTheme($('theme').value);updateImageryDisplay()};
$('exaggeration').onchange=()=>{view?.setExaggeration(Number($('exaggeration').value));const p=$('terrainNote').querySelector('p');if(p)p.textContent=`真实高程地形 · 高度比例 ${Number($('exaggeration').value).toFixed(1)}×`};
document.addEventListener('visibilitychange',()=>{last=performance.now();if(document.hidden){playing=false;finishRecording(false);updatePlay()}});

function finishRecording(save=true){if(!recording)return;const r=recording;if(r.stopping){r.save=r.save&&save;return}r.save=save;r.stopping=true;if(r.recorder.state!=='inactive')r.recorder.stop()}
function drawRecordingFrame(r){
 if(!r.canvas||r.stopping)return;
 const ctx=r.canvas.getContext('2d'),w=r.canvas.width,h=r.canvas.height;ctx.drawImage(renderer.domElement,0,0,w,h);
 const font=Math.max(12,Math.min(20,Math.round(w/45))),pad=Math.max(8,Math.round(font*.7)),lineHeight=Math.round(font*1.4),lines=[];
 ctx.font=`${font}px sans-serif`;ctx.textBaseline='top';
 for(const paragraph of r.credits){let line='';for(const word of paragraph.split(/\s+/)){let candidate=line?line+' '+word:word;if(line&&ctx.measureText(candidate).width>w-2*pad){lines.push(line);line='';candidate=word}if(ctx.measureText(candidate).width<=w-2*pad){line=candidate;continue}for(const character of Array.from(word)){if(line&&ctx.measureText(line+character).width>w-2*pad){lines.push(line);line=''}line+=character}}if(line)lines.push(line)}
 const panelHeight=lines.length*lineHeight+pad*2;ctx.fillStyle='rgba(0,0,0,.82)';ctx.fillRect(0,h-panelHeight,w,panelHeight);ctx.fillStyle='#fff';lines.forEach((line,i)=>ctx.fillText(line,pad,h-panelHeight+pad+i*lineHeight));
}
$('exportVideo').onclick=()=>{
 if(recording){finishRecording(true);playing=false;updatePlay();return}
 if(!route||loading)return;if($('theme').value==='satellite'&&view?.imageryState==='loading'){toast('卫星影像正在加载，请加载完成后录制。');return}let stream,canvas;
 try{
  const mime=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(m=>MediaRecorder.isTypeSupported(m));if(!mime)throw Error('此浏览器不支持 WebM 录制，请使用新版 Edge 或 Chrome');
  const satellite=!!view?.material.map,mapped=current?.trackStatus==='mapped',credits=[];if(satellite)credits.push(view.imageryCredit,view.imageryCreditUrl);if(mapped)credits.push('© OpenStreetMap contributors · ODbL 1.0','https://www.openstreetmap.org/copyright');if(credits.length){canvas=document.createElement('canvas');canvas.width=renderer.domElement.width;canvas.height=renderer.domElement.height}
  const r={canvas,credits,chunks:[],bytes:0,save:true,name:route.name||current.name};
  if(canvas){renderer.render(scene,camera);drawRecordingFrame(r)}
  stream=(canvas||renderer.domElement).captureStream(30);const recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:6000000});Object.assign(r,{recorder,stream});recording=r;
  recorder.ondataavailable=event=>{if(event.data.size){r.chunks.push(event.data);r.bytes+=event.data.size;if(r.bytes>100*1024*1024){finishRecording(true);toast('已达到录制大小上限，保存当前片段')}}};
  recorder.onerror=()=>{r.save=false;finishRecording(false);toast('浏览器录制失败，请重试')};
  recorder.onstop=()=>{stream.getTracks().forEach(t=>t.stop());if(r.canvas)r.canvas.width=r.canvas.height=0;clearTimeout(r.timer);if(r.save&&r.bytes){const url=URL.createObjectURL(new Blob(r.chunks,{type:mime})),link=document.createElement('a');link.href=url;link.download=r.name.replace(/[<>:"/\\|?*]/g,'_')+'-3D.webm';link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);toast('已生成 WebM：含三维画面'+(r.canvas?'及数据来源署名':'')+'，不含面板与音频')}r.chunks=[];if(recording===r)recording=null;updatePlay()};
  speed=1;$('speed').textContent='1×';setProgress(0);playing=true;recorder.start(500);r.timer=setTimeout(()=>finishRecording(true),95000);last=performance.now();toast('正在录制三维画面；再次点击可结束并保存');updatePlay();
 }catch(error){stream?.getTracks().forEach(t=>t.stop());if(canvas)canvas.width=canvas.height=0;recording=null;toast(error.message);updatePlay()}
};

const DEFAULT_IMAGERY_CREDIT='EOxCloudless by EOX (Contains modified Copernicus Sentinel data 2016)';
function updateImageryDisplay(){
 const visible=mode==='terrain'&&!!view?.material.map,credit=$('imageryCredit');$('imageryNotice').hidden=!visible;
 const masked=view?.imageryMasked,missing=view?.imageryMissingFraction,coverage=masked?`影像缺失处（约 ${(missing*100).toFixed(1)}%）显示程序地形配色。`:'影像可能存在黑色缺测区。';$('imageryCoverage').textContent=coverage;
 if(view?.imageryCredit){credit.textContent=view.imageryCredit;credit.href=view.imageryCreditUrl}
 const status=$('imageryStatus');if(view?.imageryState==='loading')status.textContent='卫星影像正在加载，地形暂以程序配色显示。';
 else if(view?.imageryState==='ready'){const size=current?.imagerySize;const spacing=size?`；打包影像约 ${Math.round(view.width*1000/size[0])}×${Math.round(view.depth*1000/size[1])} 米/像素`:'';status.textContent=`地表影像：${view.imageryCredit}；源数据约 10 米${spacing}；${coverage}其他模式均为程序配色。`;}
 else if(view?.imageryState==='error')status.textContent='卫星影像加载失败，当前使用程序配色。';
 else status.textContent='当前区域未提供卫星影像，地表为程序配色。';
}
function loadImagery(candidate,r,t){
 const url=r.id==='imported'?null:(r.imageryUrl||t.imageryUrl),option=$('theme').querySelector('option[value="satellite"]');
 const missing=r.imageryMissingFraction??t.imageryMissingFraction;let png=false;try{png=!!url&&new URL(url,location.href).pathname.toLowerCase().endsWith('.png')}catch{}
 candidate.imageryMissingFraction=missing;candidate.imageryMasked=png&&Number.isFinite(missing)&&missing>=0&&missing<=1;
 candidate.imageryCredit=r.imageryAttribution||t.imageryAttribution||DEFAULT_IMAGERY_CREDIT;
 const creditUrl=r.imageryAttributionUrl||t.imageryAttributionUrl||'https://s2maps.eu/';
 try{const parsed=new URL(creditUrl,location.href);candidate.imageryCreditUrl=['https:','http:'].includes(parsed.protocol)?parsed.href:'https://s2maps.eu/'}catch{candidate.imageryCreditUrl='https://s2maps.eu/'}
 candidate.imageryState=url?'loading':'unavailable';option.disabled=!url;$('theme').value=url?'satellite':'atlas';candidate.setTheme($('theme').value);updateImageryDisplay();
 if(!url)return;
 new THREE.TextureLoader().load(url,texture=>{
  if(candidate!==view||candidate.disposed){texture.dispose();return}
  candidate.imageryState='ready';candidate.setImagery(texture);updateImageryDisplay();
 },undefined,()=>{
  if(candidate!==view||candidate.disposed)return;
  candidate.imageryState='error';option.disabled=true;if($('theme').value==='satellite'){$('theme').value='atlas';candidate.setTheme('atlas')}
  updateImageryDisplay();toast('卫星影像加载失败，已使用地形配色。');
 });
}

function metrics(){
 if(!route)return;let up=0,down=0;for(const l of route.legs){const d=route.points[l.to][2]-route.points[l.from][2];if(d>0)up+=d;else down-=d}
 $('ascent').textContent=Math.round(up)+' / '+Math.round(down)+' m';$('pointCount').textContent=route.points.length.toLocaleString()+' 点 · '+route.segmentStarts.length+' 段';
 const times=route.times.filter(Number.isFinite);$('recordTime').textContent=times.length===route.points.length&&times.every((t,i)=>!i||t>=times[i-1])?clock((times.at(-1)-times[0])/1000):'无完整有效时间';
 $('elevationSource').textContent=route.elevationSource==='recorded'?'GPX/KML 记录海拔':route.elevationSource==='dem'?'DEM 采样海拔':'记录海拔 + DEM 补缺';
}
function renderDetails(){
 const r=current;$('detailName').textContent=r.name;$('detailEnglish').textContent=r.english;$('detailDescription').textContent=r.description;document.querySelector('.details .eyebrow span').textContent=r.id==='imported'?'LOCAL GPX':'NO. '+String(catalog.indexOf(r)+1).padStart(3,'0');
 $('coordinates').textContent=Math.abs(r.center[1]).toFixed(2)+'° '+(r.center[1]>=0?'N':'S')+' · '+Math.abs(r.center[0]).toFixed(2)+'° '+(r.center[0]>=0?'E':'W');$('enter').textContent='走进'+r.name+' ↗';$('caption').querySelector('span').textContent=r.english;
 $('terrainNote').innerHTML=`<span>${esc(r.english)}</span><h2>${esc(r.name)}<span>${esc(r.variant)}</span></h2><p>真实高程地形 · 高度比例 ${Number($('exaggeration').value).toFixed(1)}×</p>`;
 const mapped=r.trackStatus==='mapped';$('distanceLabel').textContent=route?(mapped?'地图路线长度':'轨迹里程'):'轨迹状态';$('altitudeLabel').textContent=route?(mapped?'路线采样最高海拔':'轨迹最高海拔'):'地形状态';$('distance').innerHTML=route?(route.length/1000).toFixed(1)+'<em> km</em>':'<span class="pending-value">待补</span>';$('maxAlt').innerHTML=route?Math.round(route.maxAltitude)+'<em> m</em>':'<span class="pending-value">已收录</span>';
 $('dataNote').textContent=route?(mapped?'OSM 地图编辑路线，非 GPS 实测；首尾缺口约 67 米，未连接。海拔由 DEM 采样。':'按导入轨迹计算，分段间不补连线'):'当前仅展示代表区域，不代表完整路线。';$('detailHeading').textContent=route?'这条路的起伏':'这份档案已包含';$('routeData').hidden=!route;
 $('milestones').replaceChildren();
 if(!route)$('milestones').innerHTML='<li><strong>地球定位</strong><small>地区代表位置，不是登山入口</small></li><li><strong>真实区域地形</strong><small>可自由旋转、缩放，查看山谷起伏</small></li><li><strong>待补可核实轨迹</strong><small>暂不显示里程、路线或海拔曲线</small></li>';
 else{
  (mapped?['缺口端点','采样最高点','缺口另一端']:['起点','轨迹最高点','终点']).forEach((name,j)=>{const i=view.markerIndices[j],point=view.markerPositions[j];const el=addLabel(name,point);el.dataset.milestone=String(j);const li=document.createElement('li'),b=document.createElement('button');b.innerHTML=`<strong>${name}</strong><small>${(route.distances[i]/1000).toFixed(1)} km · ${Math.round(route.points[i][2])} m</small>`;b.onclick=()=>{setMode('terrain');setProgress(route.distances[i]/route.length,i);updatePlay()};li.appendChild(b);$('milestones').appendChild(li)});
  $('totalKm').textContent=(route.length/1000).toFixed(1);let path='';const starts=new Set(route.segmentStarts),{min,max}=extrema(route.points.map(p=>p[2]));
  for(let i=0;i<route.points.length;i++){const x=route.distances[i]/route.length*700,y=59-(route.points[i][2]-min)/(max-min||1)*52;path+=(starts.has(i)?'M':'L')+x.toFixed(2)+','+y.toFixed(2)}
  $('profilePath').setAttribute('d',path);$('areaPath').setAttribute('d','');metrics();setProgress(0);
 }
 $('sourceDetails').innerHTML=route?`<p>轨迹：${esc(route.source)}${route.author?'；原作者 '+esc(route.author):''}。</p><p>坐标：WGS84 局部米制投影；地表采样匹配当前地形三角面。地形显示高度比例可调，曲线使用记录海拔，缺失值用 DEM 补足。</p>${r.id==='imported'?'<p>GPX 仅在当前页面内存中解析，不会上传或保存文件。重新载入页面后需再次导入。</p>':''}`:`<p>名单：<a href="${r.sourceUrl}" target="_blank" rel="noreferrer">新民周刊 · 国内十大徒步路线</a>（2025-11-17），非官方排名。</p><p>地理背景：<a href="${r.geoSourceUrl}" target="_blank" rel="noreferrer">查看来源</a>。</p><p>轨迹状态：尚未取得可核实的完整轨迹；不依据景点连线推算里程。</p>`;
 if(mapped)$('sourceDetails').innerHTML='<p>地图路线：<a href="https://www.openstreetmap.org/relation/1661963" target="_blank" rel="noreferrer">OpenStreetMap 关系 1661963</a> · © OpenStreetMap contributors · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">ODbL 1.0</a>。这是一条地图编辑路线，不是 GPS 实测轨迹，海拔按当前 DEM 采样。</p><p>原关系首尾相距约 67 米，本页未连接。另有 <a href="https://www.openstreetmap.org/way/516365110" target="_blank" rel="noreferrer">OSM 桥梁</a>恰好连接两端，但其步行通行性未核实，未加入路线。地图数据不表示路线当前开放。</p>';
 const gridX=Math.round(view.width*1000/(terrain.n-1)),gridY=Math.round(view.depth*1000/(terrain.n-1));$('demStatus').textContent=`${terrain.source} · z${terrain.zoom??'—'} · ${terrain.n}×${terrain.n} · 网格约 ${gridX}×${gridY} m${terrain.accessed?' · 获取 '+terrain.accessed:''}${terrain.online?' · 在线加载':' · 已打包'}`;
 $('importSummary').hidden=r.id!=='imported';$('importSummary').textContent=r.id==='imported'?'当前：'+r.name+' · 仅本次浏览':'';updateCollection();
}
async function getJSON(url){
 const hit=resourceCache.get(url);if(hit)return hit;if(inflight.has(url))return inflight.get(url);
 const task=(async()=>{const response=await fetch('./'+url,{signal:AbortSignal.timeout(18000)});if(!response.ok)throw Error('数据加载失败：'+url);const raw=await response.text();if(raw.length>6*1024*1024)throw Error('数据文件过大');const value=JSON.parse(raw);if(url==='terrain.json'||url.startsWith('terrains/'))validateTerrain(value);if(url==='route.json')normalizeRoute([value.points],value);resourceCache.set(url,value);return value})();
 inflight.set(url,task);try{return await task}finally{inflight.delete(url)}
}
function beginLoad(message){
 clearModeTransition();pendingGlobeSelection=null;
 loadController?.abort();loadController=new AbortController();const ticket=++requestId;finishRecording(false);playing=false;loading=true;updatePlay();$('loading').hidden=false;$('loading').textContent=message;$('importStatus').textContent=message;document.body.dataset.ready='loading';return {ticket,signal:loadController.signal};
}
function showError(message,retry){
 loading=false;$('loading').hidden=false;$('loading').replaceChildren(document.createTextNode(message));
 const button=document.createElement('button');button.className='retry';button.textContent='重试';button.onclick=retry;$('loading').appendChild(button);
 if(view){const keep=document.createElement('button');keep.className='retry';keep.textContent='继续浏览当前地形';keep.onclick=()=>{$('loading').hidden=true;document.body.dataset.ready='true';$('importStatus').textContent='可重新选择路线或导入 GPX'};$('loading').appendChild(keep)}
 $('importStatus').textContent=message;document.body.dataset.ready='error';updatePlay();
}
function activate(r,t,track,nextMode,options={}){
 validateTerrain(t);let normalized=null;
 if(track){
  const starts=track.segmentStarts||[0],segments=starts.map((start,i)=>track.points.slice(start,starts[i+1]??track.points.length).map((p,j)=>[...p,track.times?.[start+j]??null]));normalized=normalizeRoute(segments,track);
  let missing=0;normalized.points=normalized.points.map(p=>{if(p[2]===null){missing++;return [p[0],p[1],sampleTerrain(t,p[0],p[1])]}return p});
  const {min,max}=extrema(normalized.points.map(p=>p[2]));normalized.minAltitude=min;normalized.maxAltitude=max;normalized.elevationSource=missing===normalized.points.length?'dem':missing?'mixed':'recorded';
 }
 const candidate=new TerrainView(t,normalized,{theme:$('theme').value,desert:r.id==='tengger'});candidate.setExaggeration(Number($('exaggeration').value));
 view?.dispose();labels=labels.filter(l=>{if(l.type==='terrain'){l.el.remove();return false}return true});
 current=r;terrain=t;route=normalized;view=candidate;scene.add(view.group);progress=0;loading=false;loadImagery(candidate,r,t);
 renderDetails();setMode(nextMode);for(const l of labels)if(l.dot)l.el.setAttribute('aria-pressed',String(l.routeId===r.id));
 if(options.restorePose&&options.pose){camera.position.fromArray(options.pose.position);controls.target.fromArray(options.pose.target);controls.update()}
 if(options.focus&&nextMode==='globe'){focusGlobe(r);if(options.markerRequest?.enter)enterTerrain()}
 $('loading').hidden=true;$('importStatus').textContent=r.id==='imported'?'GPX 已导入，选择其他路线可返回档案':'支持 GPX 1.0/1.1 · 最大 8 MB / 50,000 点';
 document.body.dataset.ready='true';document.body.dataset.route=r.id;history.replaceState(null,'','#'+r.id);
}
async function selectRoute(id,nextMode=mode,options={}){
 const r=catalog.find(x=>x.id===id);if(!r)return;const pose=mode==='globe'?cameraPose():null,intent=cameraIntent;cameraMotion=null;const {ticket}=beginLoad('正在展开'+r.name+'…');
 try{const [t,track]=await Promise.all([getJSON(r.terrainUrl),r.routeUrl?getJSON(r.routeUrl):null]);if(ticket!==requestId)return;const uninterrupted=intent===cameraIntent,restorePose=options.focus&&mode==='globe'&&nextMode==='globe';activate(r,t,track,nextMode,{...options,focus:options.focus&&uninterrupted,restorePose,pose:uninterrupted?pose:cameraPose()})}
 catch(error){if(ticket!==requestId)return;console.warn(error.message);showError('这份地形暂时无法加载：'+error.message,()=>selectRoute(id,nextMode,options))}
}
async function importFile(file){
 if(!file)return;const {ticket,signal}=beginLoad('正在读取 GPX…');
 try{
  if(!/\.gpx$/i.test(file.name))throw Error('请选择 .gpx 文件');if(file.size>MAX_GPX_BYTES)throw Error('GPX 文件不能超过 8 MB');
  const imported=parseGPX(await file.text(),file.name);signal.throwIfAborted();
  const t=await terrainForRoute(imported.points,demIndex,getJSON,{signal,onProgress:(done,total)=>{if(ticket===requestId){$('loading').textContent=`正在加载真实 DEM · ${done} / ${total}`;$('importStatus').textContent='正在加载 DEM，可选择其他路线取消'}}});
  if(ticket!==requestId)return;const [w,s,e,n]=t.bounds;
  activate({id:'imported',name:imported.name,english:'YOUR TRAIL / GPX',variant:'本地轨迹',center:[(w+e)/2,(s+n)/2],description:'沿着自己的脚步，重新认识这片山野。'},t,imported,'terrain');
  toast('GPX 已导入：'+imported.points.length+' 点，分段间不补连线'+(imported.discardedSingletons?'；已忽略 '+imported.discardedSingletons+' 个孤立点分段':''));
 }catch(error){if(ticket!==requestId)return;showError(error.message||'GPX 导入失败',()=>importFile(file))}
 finally{if(ticket===requestId)$('gpxFile').value=''}
}
$('importGpx').onclick=()=>$('gpxFile').click();$('gpxFile').onchange=event=>importFile(event.target.files[0]);

function frame(now){
 requestAnimationFrame(frame);const elapsed=Math.max(0,(now-last)/1000),dt=Math.min(elapsed,.1);last=now;if(document.hidden)return;
 if(playing&&!loading&&mode==='terrain'){setProgress(progress+elapsed*speed/Number($('duration').value));if(progress>=1){playing=false;finishRecording(true);updatePlay()}}
 if(view?.traveler){const swing=playing&&!matchMedia('(prefers-reduced-motion: reduce)').matches?Math.sin(now*.009)*.5:0;view.traveler.userData.legs.forEach((leg,i)=>leg.rotation.x=i?swing:-swing)}
 if(view&&mode==='terrain'){
  if(follow&&view.traveler){const target=view.group.localToWorld(view.traveler.position.clone()).add(new THREE.Vector3(0,.12,0)),position=target.clone().add(followOffset);const [lon,lat]=view.frame.unproject(position.x,position.z);
   if(lon>=terrain.bounds[0]&&lon<=terrain.bounds[2]&&lat>=terrain.bounds[1]&&lat<=terrain.bounds[3])position.y=Math.max(position.y,view.displayed(lon,lat).y+.25);
   const alpha=1-Math.exp(-5*dt);controls.target.lerp(target,alpha);camera.position.lerp(position,alpha);
  }
 }
 if(cameraMotion){const pose=sampleMotion(cameraMotion,now);camera.position.fromArray(pose.position);controls.target.fromArray(pose.target);camera.lookAt(controls.target);if(pose.done){cameraMotion=null;controls.update()}}
 else controls.update();
 if(view&&mode==='terrain'){
  if(view.update(camera))setProgress(progress,focusPointIndex);
  const lodText=`LOD ${view.level+1} · ${view.grids[view.level].n}×${view.grids[view.level].n}`;if($('lodStatus').textContent!==lodText)$('lodStatus').textContent=lodText;
  if(follow){const [lon,lat]=view.frame.unproject(camera.position.x,camera.position.z);if(lon>=terrain.bounds[0]&&lon<=terrain.bounds[2]&&lat>=terrain.bounds[1]&&lat<=terrain.bounds[3])camera.position.y=Math.max(camera.position.y,view.displayed(lon,lat).y+.25)}
 }
 for(const l of labels){let visible=l.type===mode&&(!l.routeId||l.dot||l.routeId===current?.id)&&!(playing&&l.type==='terrain');if(visible&&mode==='globe')visible=l.point.dot(vec.copy(camera.position).sub(l.point))>0;
  if(visible){vec.copy(l.point);if(l.type==='terrain'){view.group.localToWorld(vec);vec.y+=.16;}vec.project(camera);visible=vec.z> -1&&vec.z<1&&Math.abs(vec.x)<1&&Math.abs(vec.y)<1;l.el.style.left=(vec.x*.5+.5)*host.clientWidth+'px';l.el.style.top=((-vec.y*.5+.5)*host.clientHeight+(l.el.dataset.milestone==='1'?-24:0))+'px'}l.el.hidden=!visible;
 }
 renderer.render(scene,camera);if(recording?.canvas&&!recording.stopping)try{drawRecordingFrame(recording)}catch(error){finishRecording(false);playing=false;updatePlay();toast('影像录制失败，请重试。')}
}
makeGlobe();defaultCamera();requestAnimationFrame(frame);
window.__atlas={get imagery(){return view?.material.map?'satellite':(view?.theme==='satellite'?'atlas':view?.theme)},get imageUV(){const uv=view?.lod.levels[0].object.geometry.attributes.uv,n=view?.grids[0].n;if(!uv)return null;return [0,n-1,(n-1)*n,n*n-1].map(i=>[uv.getX(i),uv.getY(i)])},get routePoints(){return route?.points.length||0},get terrainVertices(){return terrain?.n**2},get exaggeration(){return view?.group.scale.y*1.6},get visual(){return {routeColor:view?.pathMaterial?.color.getHexString(),travelerKind:view?.traveler?.userData.kind,travelerPosition:view?.traveler?.position.toArray()}},get routeKm(){return route?route.length/1000:null},get routeId(){return current?.id},get catalogCount(){return catalog.length},get mode(){return mode},get progress(){return progress},get following(){return follow},get lod(){return view?.level},get pathVertices(){return view?.pathVertices||0},get segmentCount(){return route?.segmentStarts.length||0},get cache(){return {resources:resourceCache.size,...demCacheInfo()}},get rendererInfo(){return {...renderer.info.memory}},get recording(){return !!recording},get cameraPosition(){return camera.position.toArray()},selectRoute,setProgress,importFile};
async function init(){try{[catalog,demIndex]=await Promise.all([getJSON('catalog.json'),getJSON('dem-index.json')]);addGlobeMarkers();renderList();const hash=location.hash.slice(1);await selectRoute(catalog.some(r=>r.id===hash)?hash:'wugong','globe')}catch(error){showError('山野目录加载失败，请重试。',()=>location.reload())}}
init();
