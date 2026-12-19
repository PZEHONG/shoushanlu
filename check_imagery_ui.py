from playwright.sync_api import sync_playwright
from PIL import Image
from io import BytesIO
import json, time, base64

im=Image.new('RGB',(8,8)); px=im.load()
for y in range(8):
 for x in range(8): px[x,y]=((255 if x<4 else 0),(255 if y<4 else 0),0)
buf=BytesIO(); im.save(buf,format='PNG'); picture=buf.getvalue()
with sync_playwright() as p:
 browser=p.chromium.launch(channel='msedge',headless=True)
 page=browser.new_page(viewport={'width':1280,'height':900}); errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 def catalog(route):
  data=json.loads(route.fetch().body())
  for item in data:
   if item['id'] in ('kailash','motuo'):
    item['imageryUrl']='test-'+item['id']+('.png' if item['id']=='kailash' else '.jpg')
    item['imageryMissingFraction']=0.125
    item['imageryAttribution']='© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium'
   if item['id']=='tiger':
    item['imageryUrl']='test-tiger.png';item.pop('imageryMissingFraction',None)
   if item['id']=='taihang': item['imageryUrl']='test-fail.png'
  route.fulfill(json=data)
 page.route('**/catalog.json',catalog)
 page.route('**/test-kailash.png',lambda route:route.fulfill(content_type='image/png',body=picture))
 page.route('**/test-tiger.png',lambda route:route.fulfill(content_type='image/png',body=picture))
 def slow_motuo(route):
  time.sleep(1.5);route.fulfill(content_type='image/png',body=picture)
 page.route('**/test-motuo.jpg',slow_motuo)
 page.route('**/test-fail.png',lambda route:route.fulfill(status=404,body='missing'))
 page.goto('http://127.0.0.1:8768/#kailash',wait_until='networkidle');page.wait_for_selector('body[data-ready="true"][data-route="kailash"]');page.click('#terrainBtn')
 page.wait_for_function("window.__atlas.imagery === 'satellite'")
 assert page.locator('#theme').input_value()=='satellite'
 assert page.locator('#imageryCredit').is_visible()
 assert 'ESA WorldCover project 2021' in page.locator('#imageryCredit').inner_text()
 assert page.evaluate('window.__atlas.imageUV')==[[0,1],[1,1],[0,0],[1,0]]
 pixels=page.evaluate('''async()=>{
 const THREE=await import('three'),{TerrainView}=await import('./terrain-view.mjs');
 const terrain={n:2,bounds:[0,0,1,1],heights:[0,0,0,0]},v=new TerrainView(terrain,null);
 const scene=new THREE.Scene();let mesh=v.lod.levels[0].object;scene.add(mesh);scene.add(new THREE.AmbientLight(0xffffff,2));
 const camera=new THREE.OrthographicCamera(-v.width/2,v.width/2,v.depth/2,-v.depth/2,.1,30);camera.position.set(0,10,0);camera.up.set(0,0,-1);camera.lookAt(0,0,0);
 const renderer=new THREE.WebGLRenderer({antialias:false});renderer.setSize(192,32);renderer.toneMapping=THREE.NoToneMapping;
 const target=new THREE.WebGLRenderTarget(192,32);renderer.setRenderTarget(target);
 function sample(){renderer.render(scene,camera);const pixels=new Uint8Array(192*32*4);renderer.readRenderTargetPixels(target,0,0,192,32,pixels);return [32,96,160].map(x=>Array.from(pixels.slice((16*192+x)*4,(16*192+x)*4+4)))}
 v.setTheme('atlas');const baseline=sample();
 const canvas=document.createElement('canvas');canvas.width=192;canvas.height=32;const ctx=canvas.getContext('2d');const data=ctx.createImageData(192,32);
 for(let y=0;y<32;y++)for(let x=0;x<192;x++){const i=(y*192+x)*4;data.data[i]=255;data.data[i+3]=x<64?255:x<128?128:0}ctx.putImageData(data,0,0);
 v.setImagery(new THREE.CanvasTexture(canvas));v.setTheme('satellite');const actual=sample(),levels=[];
 for(let level=1;level<3;level++){scene.remove(mesh);mesh=v.lod.levels[level].object;mesh.visible=true;scene.add(mesh);levels.push(sample())}
 v.setTheme('sand');const sand=sample();v.setTheme('satellite');const sandFallback=sample();
 target.dispose();renderer.dispose();v.dispose();return {baseline,actual,levels,sand,sandFallback};
 }''')
 opaque,partial,missing=pixels['actual'];base=pixels['baseline'][2]
 assert all(abs(a-b)<3 for a,b in zip(missing,base)),pixels
 assert opaque[0]>partial[0]>missing[0] and opaque[1]<partial[1]<missing[1],pixels
 for level in pixels['levels']: assert all(abs(a-b)<3 for a,b in zip(level[2],base)),pixels
 assert all(abs(a-b)<3 for a,b in zip(pixels['sand'][2],pixels['sandFallback'][2])),pixels
 assert '12.5%' in page.locator('#imageryCoverage').inner_text() and '配色' in page.locator('#imageryCoverage').inner_text()
 page.screenshot(path='checks/imagery-ui.png')
 # The decoded video must include the actual satellite credit on every frame.
 page.evaluate("""() => {window.creditDraws=[]; const old=CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText=function(text,...args){window.creditDraws.push(text);return old.call(this,text,...args)}}""")
 page.locator('#exportVideo').click();page.wait_for_function('window.__atlas.recording');page.wait_for_timeout(1200)
 with page.expect_download() as event: page.locator('#exportVideo').click()
 video_file='checks/imagery-recording.webm';event.value.save_as(video_file)
 draws=page.evaluate('window.creditDraws.join(" ")')
 assert 'ESA WorldCover project 2021' in draws and 'Copernicus Sentinel data' in draws, draws
 assert 'https://esa-worldcover.org/en/data-access' in draws, draws
 encoded=base64.b64encode(open(video_file,'rb').read()).decode()
 frame=page.evaluate("""async encoded=>{const data=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([data],{type:'video/webm'})),video=document.createElement('video');video.muted=true;video.src=url;await new Promise((resolve,reject)=>{video.onloadeddata=resolve;video.onerror=reject});await video.play();await new Promise(resolve=>video.requestVideoFrameCallback(resolve));const canvas=document.createElement('canvas');canvas.width=video.videoWidth;canvas.height=video.videoHeight;const ctx=canvas.getContext('2d');ctx.drawImage(video,0,0);const img=canvas.toDataURL('image/png');video.pause();URL.revokeObjectURL(url);return img}""",encoded)
 image=Image.open(BytesIO(base64.b64decode(frame.split(',')[1]))).convert('RGB');image.save('checks/imagery-recording-frame.png')
 # A dark credit panel and readable light lettering must survive WebM encoding.
 crop=image.crop((0,int(image.height*.7),image.width,image.height))
 pixels=list(crop.getdata());assert sum(max(p)<40 for p in pixels)>1000 and sum(min(p)>180 for p in pixels)>100, 'No visible attribution panel in decoded video'
 page.wait_for_function('!window.__atlas.recording')
 # A palette change cancels, rather than saving frames with the wrong credit.
 downloads=[];page.on('download',lambda d:downloads.append(d))
 page.locator('#exportVideo').click();page.wait_for_function('window.__atlas.recording');page.wait_for_timeout(500)
 page.select_option('#theme','atlas');page.wait_for_function('!window.__atlas.recording');page.wait_for_timeout(500)
 assert not downloads, 'A recording spanning different imagery must not be saved'
 assert page.evaluate('window.__atlas.imagery')=='atlas'
 # Map-derived route recordings carry OSM as well as imagery attribution.
 page.evaluate("window.__atlas.selectRoute('kailash','terrain')")
 page.wait_for_selector('body[data-ready="true"][data-route="kailash"]');page.wait_for_function("window.__atlas.imagery === 'satellite'")
 page.evaluate('window.creditDraws=[]');page.locator('#exportVideo').click();page.wait_for_function('window.__atlas.recording');page.wait_for_timeout(500)
 with page.expect_download() as mapped_video: page.locator('#exportVideo').click()
 draws=page.evaluate('window.creditDraws.join(" ")')
 assert 'OpenStreetMap contributors' in draws and 'openstreetmap.org/copyright' in draws and 'WorldCover' in draws, draws
 page.wait_for_function('!window.__atlas.recording')
 page.evaluate("window.__atlas.selectRoute('kailash','terrain')")
 page.wait_for_selector('body[data-ready="true"][data-route="kailash"]');page.wait_for_function("window.__atlas.imagery === 'satellite'")
 page.select_option('#theme','satellite');assert page.evaluate('window.__atlas.imagery')=='satellite'
 page.set_viewport_size({'width':320,'height':900});page.wait_for_timeout(100)
 a=page.locator('#imageryNotice').bounding_box();b=page.locator('#terrainNote').bounding_box()
 assert a['x']>=b['x']+b['width'] or a['y']>=b['y']+b['height'], (a,b)
 page.set_viewport_size({'width':1280,'height':900})
 page.evaluate("window.__atlas.selectRoute('motuo','terrain')");page.wait_for_selector('body[data-ready="true"][data-route="motuo"]');page.wait_for_function("window.__atlas.imagery === 'satellite'")
 assert '可能存在黑色缺测区' in page.locator('#imageryCoverage').inner_text()
 assert '缺失处显示程序' not in page.locator('#imageryStatus').text_content()
 assert '12.5%' not in page.locator('#imageryCoverage').inner_text()
 page.evaluate("window.__atlas.selectRoute('tiger','terrain')");page.wait_for_selector('body[data-ready="true"][data-route="tiger"]');page.wait_for_function("window.__atlas.imagery === 'satellite'")
 assert '可能存在黑色缺测区' in page.locator('#imageryCoverage').inner_text()
 page.evaluate("window.__atlas.selectRoute('taihang','terrain')");page.wait_for_selector('body[data-ready="true"][data-route="taihang"]');page.wait_for_function("window.__atlas.imagery === 'atlas'")
 assert page.locator('#theme').input_value()=='atlas' and page.locator('#imageryCredit').is_hidden()
 page.evaluate("window.__atlas.selectRoute('motuo','terrain'); setTimeout(()=>window.__atlas.selectRoute('kailash','terrain'),100)")
 page.wait_for_selector('body[data-ready="true"][data-route="kailash"]');page.wait_for_function("window.__atlas.imagery === 'satellite'");page.wait_for_timeout(2000)
 assert page.evaluate('window.__atlas.routeId')=='kailash' and page.evaluate('window.__atlas.imagery')=='satellite'
 assert not errors,errors
 print('satellite texture, UV, attribution, fallback, and satellite recording OK'); browser.close()
