"""Real browser integration, using installed Edge. Run against python serve.py."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json, math, io, base64
from PIL import Image

ROOT=Path(__file__).parent
OUT=ROOT/'checks'; OUT.mkdir(exist_ok=True)
def gpx(segments,name='本地山径'):
    return '<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>'+name+'</name>'+''.join('<trkseg>'+''.join('<trkpt lon="%s" lat="%s">%s</trkpt>'%(p[0],p[1],('' if len(p)<3 or p[2] is None else '<ele>%s</ele>'%p[2])+('' if len(p)<4 else '<time>%s</time>'%p[3])) for p in seg)+'</trkseg>' for seg in segments)+'</trk></gpx>'

with sync_playwright() as p:
    browser=p.chromium.launch(channel='msedge',headless=True)
    context=browser.new_context(viewport={'width':1440,'height':960},accept_downloads=True)
    page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto('http://127.0.0.1:8768',wait_until='networkidle');page.wait_for_selector('body[data-ready="true"]')
    page.click('#terrainBtn')
    page.evaluate('''async()=>{const {LOD}=await import('three');const original=LOD.prototype.update;window.__lateLODCalls=0;LOD.prototype.update=function(camera){if(new Error().stack.includes('projectObject'))window.__lateLODCalls++;return original.call(this,camera)}}''')
    # Corrupt bundled data is not cached: restoring origin makes Retry work.
    bad_dem=lambda r:r.fulfill(status=200,content_type='application/json',body='{"n":1,"bounds":[0,0,1,1],"heights":[0]}')
    page.route('**/terrains/gongga.json',bad_dem)
    page.evaluate("window.__atlas.selectRoute('gongga','terrain')")
    page.wait_for_selector('body[data-ready="error"]')
    page.unroute('**/terrains/gongga.json',bad_dem)
    page.get_by_role('button',name='重试',exact=True).click()
    page.wait_for_selector('body[data-ready="true"][data-route="gongga"]',timeout=5000)
    page.evaluate("window.__atlas.selectRoute('kailash','terrain')");page.wait_for_selector('body[data-ready="true"][data-route="kailash"]')
    assert page.locator('#milestones li').count()==3
    assert page.evaluate('window.__atlas.pathVertices')>page.evaluate('window.__atlas.routePoints')
    # All browser-only parser cases, including namespaced GPX 1.0 route fallback.
    checks=page.evaluate('''async () => {
      const {parseGPX}=await import('./gpx.mjs');
      const bad=['no xml','<gpx>','<gpx><trk><trkseg><trkpt lat="27"/></trkseg></trk></gpx>',
      '<!DOCTYPE gpx [<!ENTITY a "x">]><gpx/>',
      '<gpx><trk><trkseg><trkpt lat="NaN" lon="114"/><trkpt lat="27" lon="114"/></trkseg></trk></gpx>',
      '<gpx><trk><trkseg><trkpt lat="27" lon="114"><ele>oops</ele></trkpt><trkpt lat="27.01" lon="114"/></trkseg></trk></gpx>'];
      for(const xml of bad){let rejected=false;try{parseGPX(xml)}catch{rejected=true}if(!rejected)throw Error('Accepted bad GPX '+xml)}
      const r=parseGPX('<x:gpx xmlns:x="http://www.topografix.com/GPX/1/0"><x:rte><x:rtept lon="114" lat="27"/><x:rtept lon="114.01" lat="27"/></x:rte></x:gpx>');
      if(r.points.length!==2||r.points[0][2]!==null)throw Error('GPX 1.0 route failed');return bad.length+1;
    }''')
    print('parser cases',checks,flush=True)
    # Local bundled coverage, distinct track segments, duplicate points, missing elevations.
    route_json=json.loads((ROOT/'dist/kailash-osm-route.json').read_text(encoding='utf-8'))
    points=route_json['points']
    a=[*points[0][:2], 4900]
    b=[*points[80][:2], 4910]
    c,d=points[500][:2],points[550][:2]
    xml=gpx([[a,a,b],[c[:2],d[:2]]],name='&lt;山径&gt;')
    def upload(xml,name='test.gpx'):
        page.locator('#gpxFile').set_input_files({'name':name,'mimeType':'application/gpx+xml','buffer':xml.encode()})
    upload(xml);page.wait_for_selector('body[data-ready="true"][data-route="imported"]')
    assert page.evaluate('window.__atlas.segmentCount')==2
    assert page.evaluate('window.__atlas.routePoints')==4
    assert page.locator('#detailName').inner_text()=='<山径>'
    assert 'DEM 补缺' in page.locator('#elevationSource').inner_text()
    assert page.locator('#save').is_disabled()
    expected=page.evaluate('''async p=>{const {distance}=await import('./geo.mjs');return (distance(p[0],p[1])+distance(p[2],p[3]))/1000}''',[a,b,c,d])
    assert abs(page.evaluate('window.__atlas.routeKm')-expected)<.000001
    page.locator('#progress').fill('600');assert abs(page.evaluate('window.__atlas.progress')-.6)<.001
    page.click('#follow');page.wait_for_timeout(400);assert page.evaluate('window.__atlas.following')
    before=page.evaluate('window.__atlas.cameraPosition');page.click('#play');page.wait_for_timeout(500);page.click('#play')
    after=page.evaluate('window.__atlas.cameraPosition');assert before!=after and all(math.isfinite(v) for v in after)
    page.click('#reset');assert not page.evaluate('window.__atlas.following')
    page.select_option('#duration','15');page.evaluate('window.__atlas.setProgress(0)');page.click('#play');page.wait_for_timeout(100)
    earlier=page.evaluate('window.__atlas.progress')
    page.evaluate('const until=performance.now()+400;while(performance.now()<until){}')
    page.wait_for_timeout(20)
    assert page.evaluate('window.__atlas.progress')-earlier>.02,'Playback slowed by dropped frames'
    page.click('#play');page.select_option('#duration','70')
    for theme in ['alpine','sand','atlas']:page.select_option('#theme',theme)
    # Exercise all LOD levels and correct route recreation.
    for _ in range(8):page.click('#zoomOut')
    page.wait_for_timeout(200);assert page.evaluate('window.__atlas.lod')==2
    for _ in range(10):page.click('#zoomIn')
    page.wait_for_timeout(200);assert page.evaluate('window.__atlas.lod')==0
    assert page.evaluate('window.__lateLODCalls')==0,'Renderer independently selected LOD after route sampling'
    page.evaluate('window.__atlas.setProgress(1)');page.click('#play');page.wait_for_timeout(150)
    assert 0<page.evaluate('window.__atlas.progress')<.1;page.click('#play')
    page.screenshot(path=str(OUT/'v2-desktop.png'))
    # Highest point at a disconnected segment start shares distance with the previous end.
    # Explicit milestone selection must reach that point, rather than the prior segment.
    upload(gpx([[a,b],[[c[0],c[1],9000],[d[0],d[1],8500]]]))
    page.wait_for_selector('body[data-ready="true"][data-route="imported"]')
    page.locator('#milestones button').nth(1).click()
    assert '记录 9000 m' in page.locator('#altitude').inner_text()
    # Malformed input and oversize files retain the previous valid terrain.
    upload('<gpx>');page.wait_for_selector('body[data-ready="error"]');assert page.evaluate('window.__atlas.routeId')=='imported'
    page.get_by_role('button',name='继续浏览当前地形').click()
    upload('x'*(8*1024*1024+1));page.wait_for_selector('body[data-ready="error"]');assert '8 MB' in page.locator('#loading').inner_text()
    page.get_by_role('button',name='继续浏览当前地形').click()
    # Synthetic tile transport tests the Terrarium decoding path, not data accuracy.
    tile=io.BytesIO();Image.new('RGB',(256,256),(128,100,0)).save(tile,format='PNG')
    requests=[]
    def mock_tile(request):
        requests.append(request.request.url);request.fulfill(status=200,content_type='image/png',body=tile.getvalue(),headers={'Access-Control-Allow-Origin':'*'})
    page.route('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/**',mock_tile)
    # Structurally corrupt persistent tile must be evicted and fetched again.
    page.evaluate('''async()=>{const {tilePlan,routeBounds}=await import('./geo.mjs').then(async g=>({...g,...await import('./dem.mjs')}));const {DEM_SOURCE}=await import('./dem.mjs');const {keys}=tilePlan(routeBounds([[7,46],[7.002,46.002]]));const c=await caches.open('shoushanlu-dem-v2');for(const [z,x,y] of keys)await c.put(`${DEM_SOURCE}${z}/${x}/${y}.png`,new Response('broken image'));}''')
    upload(gpx([[[7,46],[7.002,46.002]]]))
    page.wait_for_selector('body[data-ready="true"][data-route="imported"]',timeout=40000)
    assert requests and '在线加载' in page.locator('#demStatus').text_content()
    assert page.locator('#elevationSource').inner_text()=='DEM 采样海拔'
    assert page.locator('#maxAlt').inner_text().startswith('100')
    assert page.evaluate('window.__atlas.cache.memoryTiles')<=24
    # Failed tile requests cannot substitute a fabricated terrain.
    page.unroute('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/**',mock_tile)
    page.route('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/**',lambda r:r.fulfill(status=503,body='Unavailable',headers={'Access-Control-Allow-Origin':'*'}))
    upload(gpx([[[8,46],[8.002,46.002]]]))
    page.wait_for_selector('body[data-ready="error"]',timeout=40000);assert '真实 DEM 加载失败' in page.locator('#loading').inner_text()
    # New selection wins an outstanding import.
    page.evaluate('''async()=>{window.__atlas.importFile(new File(['<gpx/>'],'late.gpx'));await window.__atlas.selectRoute('kailash','terrain')}''')
    page.wait_for_selector('body[data-ready="true"][data-route="kailash"]')
    # Let the initial satellite layer finish before checking palette recording.
    page.wait_for_function("window.__atlas.imagery === 'satellite'")
    page.select_option('#theme','atlas')
    page.wait_for_function("window.__atlas.imagery === 'atlas'")
    # WebM really downloads and is nonempty; switch cancels an active recorder.
    if not page.locator('#exportVideo').is_disabled():
        page.click('#exportVideo')
        page.wait_for_function('window.__atlas.recording')
        page.wait_for_timeout(1600)
        with page.expect_download() as event:page.click('#exportVideo')
        download=event.value;download.save_as(str(OUT/'v2-capture.webm'))
        assert (OUT/'v2-capture.webm').stat().st_size>1000
        video=page.evaluate('''async encoded=>{const data=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([data],{type:'video/webm'})),video=document.createElement('video');video.muted=true;video.src=url;await new Promise((resolve,reject)=>{video.onloadeddata=resolve;video.onerror=reject});await video.play();await new Promise(resolve=>video.requestVideoFrameCallback(resolve));const canvas=document.createElement('canvas');canvas.width=160;canvas.height=90;const ctx=canvas.getContext('2d');ctx.drawImage(video,0,0,160,90);const pixels=ctx.getImageData(0,0,160,90).data;let min=255,max=0;for(let i=0;i<pixels.length;i+=4){min=Math.min(min,pixels[i]);max=Math.max(max,pixels[i])}const result={width:video.videoWidth,height:video.videoHeight,frameRange:max-min};video.pause();URL.revokeObjectURL(url);return result}''',base64.b64encode((OUT/'v2-capture.webm').read_bytes()).decode())
        assert video['width']>100 and video['height']>100 and video['frameRange']>20,video
        print('decoded WebM',video,flush=True)
        page.wait_for_function('!window.__atlas.recording')
        page.click('#exportVideo');page.evaluate("window.__atlas.selectRoute('gongga','terrain')")
        page.wait_for_selector('body[data-ready="true"][data-route="gongga"]');page.wait_for_function('!window.__atlas.recording')
    # Bounded CPU/GPU resources after repeated region changes.
    for i in range(3):
        page.evaluate("window.__atlas.selectRoute('kailash','terrain')");page.wait_for_selector('body[data-ready="true"][data-route="kailash"]')
        page.evaluate("window.__atlas.selectRoute('gongga','terrain')");page.wait_for_selector('body[data-ready="true"][data-route="gongga"]')
    assert page.evaluate('window.__atlas.cache.resources')<=6
    assert page.evaluate('window.__atlas.rendererInfo.geometries')<20
    page.evaluate("window.__atlas.selectRoute('kailash','terrain')");page.wait_for_selector('body[data-ready="true"][data-route="kailash"]')
    page.set_viewport_size({'width':390,'height':844});assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.evaluate("document.getElementById('toast').style.opacity=0")
    page.screenshot(path=str(OUT/'v2-mobile.png'),full_page=True)
    page.set_viewport_size({'width':1440,'height':960});page.click('#reset')
    page.screenshot(path=str(OUT/'v2-desktop.png'))
    assert not errors,errors
    print(json.dumps({'passed':True,'parserCases':checks,'mockTiles':len(requests),'errors':errors,'checks':['GPX segments','missing elevations','escaping','seek','follow','LOD','themes','end replay','invalid and large file','Terrarium decoding','network failure','import race','WebM','resource bounds','mobile']},ensure_ascii=False),flush=True)
    context.close();browser.close()
