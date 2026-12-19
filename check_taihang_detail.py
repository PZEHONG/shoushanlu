from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 browser=p.chromium.launch(channel='msedge',headless=True)
 page=browser.new_page(viewport={'width':1440,'height':960})
 page.goto('http://127.0.0.1:8768/#taihang',wait_until='networkidle')
 page.wait_for_selector('body[data-ready="true"]')
 page.click('#terrainBtn')
 assert page.locator('#exaggeration').input_value()=='1'
 assert page.evaluate('window.__atlas.exaggeration')==1
 page.select_option('#exaggeration','1.6')
 assert page.evaluate('window.__atlas.exaggeration')==1.6
 assert '1.6×' in page.locator('#terrainNote').inner_text()
 assert '513×513' in page.locator('#demStatus').text_content()
 browser.close()
