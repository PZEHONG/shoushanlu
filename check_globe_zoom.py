from pathlib import Path
from playwright.sync_api import sync_playwright
import json, math

ROOT=Path(__file__).parent;OUT=ROOT/'checks';OUT.mkdir(exist_ok=True)
with sync_playwright() as p:
    browser=p.chromium.launch(channel='msedge',headless=True)
    page=browser.new_page(viewport={'width':961,'height':871});errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto('http://127.0.0.1:8768/#wugong',wait_until='networkidle');page.wait_for_selector('body[data-ready="true"]')
    radius=lambda:page.evaluate('Math.hypot(...window.__atlas.cameraPosition)')
    before=radius();page.get_by_role('button',name='定位武功山',exact=True).click()
    page.wait_for_timeout(1100)
    assert radius()<before*.7,'Marker did not zoom into its region'
    assert page.locator('body').get_attribute('data-route')=='wugong'
    assert page.evaluate('window.__atlas.mode')=='globe'
    page.screenshot(path=str(OUT/'globe-focused.png'))
    page.click('#reset');page.wait_for_timeout(50);start=radius()
    page.click('#zoomIn');early=radius();assert start*.9<early<=start,'Zoom snapped to its final size'
    page.wait_for_timeout(500);assert radius()<start*.9
    # Rapid repeated presses accumulate without jumping or tunneling into the globe.
    for _ in range(10):page.click('#zoomIn',delay=5)
    page.wait_for_timeout(550);assert 6.299<=radius()<=28.001
    page.click('#reset');page.get_by_role('button',name='定位武功山',exact=True).hover();page.mouse.wheel(0,-240)
    page.wait_for_timeout(500);assert radius()<17
    page.click('#reset')
    page.evaluate('''async()=>{for(let i=0;i<40;i++){document.querySelector('.stage').dispatchEvent(new WheelEvent('wheel',{deltaY:-40,bubbles:true,cancelable:true}));await new Promise(requestAnimationFrame)}}''')
    assert radius()<15,'Wheel should respond while scrolling continues'
    # A pointer interaction interrupts focus, and reset stays reset.
    page.get_by_role('button',name='定位武功山',exact=True).click();page.click('#reset');page.wait_for_timeout(1100)
    assert abs(radius()-18)<.01
    held=[];page.route('**/terrains/motuo.json',lambda request:held.append(request))
    page.get_by_role('button',name='定位墨脱',exact=True).click()
    page.wait_for_timeout(100);assert held
    page.click('#reset');held[0].continue_()
    page.wait_for_selector('body[data-ready="true"][data-route="motuo"]');page.wait_for_timeout(1100)
    assert abs(radius()-18)<.01,'Delayed selection must respect a later reset'
    page.get_by_role('button',name='定位墨脱',exact=True).click();page.wait_for_timeout(1100)
    assert radius()<12
    page.click('#terrainBtn');assert page.evaluate('window.__atlas.mode')=='terrain'
    page.click('#globeBtn');page.emulate_media(reduced_motion='reduce')
    page.get_by_role('button',name='定位墨脱',exact=True).click();page.wait_for_timeout(100)
    assert radius()<12
    page.set_viewport_size({'width':390,'height':844});assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    assert all(math.isfinite(v) for v in page.evaluate('window.__atlas.cameraPosition'))
    assert not errors,errors
    print(json.dumps({'passed':True,'checks':['marker focus','smooth button zoom','rapid presses','wheel','reset cancellation','region selection','mode switch','reduced motion','mobile'],'errors':errors},ensure_ascii=False))
    browser.close()
