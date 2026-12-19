"""Two marker presses enter terrain with a cancellable visual transition."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json

with sync_playwright() as p:
    browser=p.chromium.launch(channel='msedge',headless=True)
    page=browser.new_page(viewport={'width':961,'height':871});errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto('http://127.0.0.1:8768/#tiger',wait_until='networkidle')
    page.wait_for_selector('body[data-ready="true"]')
    marker=page.get_by_role('button',name='定位虎跳峡',exact=True)
    marker.click();page.wait_for_timeout(1050)
    assert page.evaluate('window.__atlas.mode')=='globe'
    marker.click()
    assert page.evaluate('window.__atlas.mode')=='terrain','Second press must enter the mountain'
    overlay=page.locator('.scene-transition');assert overlay.count()==1
    first=page.evaluate('window.__atlas.cameraPosition')
    page.wait_for_timeout(250)
    opacity=overlay.evaluate('(el)=>Number(getComputedStyle(el).opacity)')
    assert 0<opacity<1,'Outgoing globe must fade rather than jump'
    assert page.evaluate('window.__atlas.cameraPosition')!=first,'Incoming terrain camera must ease in'
    page.screenshot(path=str(Path(__file__).parent/'checks'/'mountain-transition.png'))
    page.wait_for_timeout(1000);assert overlay.count()==0
    assert page.locator('#pendingPanel').is_visible()
    # A rapid second press during the first focus also enters the model.
    page.click('#globeBtn');marker.dispatch_event('click');marker.dispatch_event('click')
    assert page.evaluate('window.__atlas.mode')=='terrain'
    page.click('#reset');assert overlay.count()==0
    stable=page.evaluate('window.__atlas.cameraPosition');page.wait_for_timeout(1000)
    assert max(abs(a-b) for a,b in zip(page.evaluate('window.__atlas.cameraPosition'),stable))<1e-9
    # Reset rearms the first press; reduced-motion skips both camera and fade animations.
    page.click('#globeBtn');page.emulate_media(reduced_motion='reduce')
    marker.click();assert page.evaluate('window.__atlas.mode')=='globe'
    marker.click();assert page.evaluate('window.__atlas.mode')=='terrain';assert overlay.count()==0
    page.click('#globeBtn');page.emulate_media(reduced_motion='no-preference')
    held=[];page.route('**/terrains/motuo.json',lambda r:held.append(r))
    other=page.get_by_role('button',name='定位墨脱',exact=True)
    other.dispatch_event('click');page.wait_for_timeout(100);assert held
    other.dispatch_event('click');held[0].continue_()
    page.wait_for_function('window.__atlas.routeId==="motuo"&&window.__atlas.mode==="terrain"')
    page.wait_for_timeout(1100);assert overlay.count()==0
    page.set_viewport_size({'width':390,'height':844})
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    assert not errors,errors
    print(json.dumps({'passed':True,'checks':['two presses','crossfade','camera ease','rapid presses','reset cancellation','reduced motion','loading second press','mobile'],'errors':errors}))
    browser.close()
