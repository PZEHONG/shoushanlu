from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 b=p.chromium.launch(channel='msedge',headless=True);page=b.new_page(viewport={'width':1280,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto('http://127.0.0.1:8768/#kailash',wait_until='networkidle');page.wait_for_selector('body[data-ready="true"][data-route="kailash"]');page.click('#terrainBtn')
 assert page.evaluate('window.__atlas.visual.routeColor')=='e33c32'
 assert page.evaluate('window.__atlas.visual.travelerKind')=='hiker'
 before=page.evaluate('window.__atlas.visual.travelerPosition');page.evaluate('window.__atlas.setProgress(.5)');after=page.evaluate('window.__atlas.visual.travelerPosition');assert before!=after
 page.click('#play');page.wait_for_timeout(600);assert page.evaluate('window.__atlas.progress')>.5
 assert not errors,errors
 page.screenshot(path='checks/terrain-hiker.png');print('Route and moving hiker OK');b.close()
