"""Exercise each catalog area with packaged resources and capture desktop/mobile evidence."""
from pathlib import Path
import json
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).parent
CHECKS=ROOT/'checks'/'acceptance'
CHECKS.mkdir(parents=True,exist_ok=True)
catalog=json.loads((ROOT/'dist/catalog.json').read_text(encoding='utf-8'))
with sync_playwright() as playwright:
    browser=playwright.chromium.launch(channel='msedge',headless=True)
    page=browser.new_page(viewport={'width':1280,'height':900},device_scale_factor=1)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto('http://127.0.0.1:8768',wait_until='domcontentloaded')
    page.wait_for_selector('body[data-ready="true"]',timeout=60000)
    rows=[]
    for item in catalog:
        page.evaluate('(id) => window.__atlas.selectRoute(id, "terrain")',item['id'])
        page.wait_for_selector(f'body[data-ready="true"][data-route="{item["id"]}"]',timeout=60000)
        page.wait_for_function("window.__atlas.imagery === 'satellite'",timeout=60000)
        assert page.locator('#imageryNotice').is_visible()
        assert 'WorldCover' in page.locator('#imageryCredit').inner_text()
        assert page.evaluate('window.__atlas.imageUV')==[[0,1],[1,1],[0,0],[1,0]]
        points=page.evaluate('window.__atlas.routePoints')
        assert (points>0)==(item['trackStatus'] in ('verified','mapped'))
        page.screenshot(path=str(CHECKS/f'{item["id"]}.png'))
        rows.append({'id':item['id'],'image':item['imageryUrl'],'mask':item.get('imageryMaskStatus'),
                     'missing_fraction':item.get('imageryMissingFraction'),'track_points':points,
                     'notice':page.locator('#imageryCoverage').inner_text()})
        print('checked',item['id'],flush=True)
    page.set_viewport_size({'width':390,'height':844})
    page.evaluate("window.__atlas.selectRoute('motuo','terrain')")
    page.wait_for_selector('body[data-ready="true"][data-route="motuo"]',timeout=60000)
    page.wait_for_function("window.__atlas.imagery === 'satellite'",timeout=60000)
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    assert page.locator('#imageryNotice').is_visible()
    page.screenshot(path=str(CHECKS/'mobile-motuo.png'),full_page=True)
    assert not errors,errors
    report={'areas':rows,'desktop_browser_errors':errors,'mobile':'390x844 desktop browser viewport; not a real phone performance test'}
    (CHECKS/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    print('All 11 areas and simulated mobile layout checked',flush=True)
    browser.close()
