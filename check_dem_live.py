"""Optional live-provider check. No fixture tiles, API keys or local GPX files."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import json

with sync_playwright() as p:
    browser=p.chromium.launch(channel='msedge',headless=True)
    context=browser.new_context();page=context.new_page()
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto('http://127.0.0.1:8768',wait_until='networkidle');page.wait_for_selector('body[data-ready="true"]')
    live=page.evaluate('''async()=>{const {loadOnlineTerrain}=await import('./dem.mjs');const {extrema}=await import('./geo.mjs');const start=performance.now();const t=await loadOnlineTerrain([[7,46],[7.002,46.002]]);return {n:t.n,bounds:t.bounds,range:extrema(t.heights),elapsedMs:Math.round(performance.now()-start),source:t.source}}''')
    assert live['n']==257 and live['range']['max']>live['range']['min']>0
    # New document gets fresh module memory; only CacheStorage can satisfy offline tiles.
    page.reload(wait_until='networkidle');page.wait_for_selector('body[data-ready="true"]')
    context.route('https://s3.amazonaws.com/**',lambda r:r.abort())
    offline=page.evaluate('''async()=>{const {loadOnlineTerrain}=await import('./dem.mjs');const {extrema}=await import('./geo.mjs');const t=await loadOnlineTerrain([[7,46],[7.002,46.002]]);return extrema(t.heights)}''')
    assert offline==live['range'] and not errors
    result={'passed':True,'liveDEM':live,'offlinePersistentCache':True,'errors':errors}
    out=Path(__file__).parent/'checks';out.mkdir(exist_ok=True)
    (out/'dem-live-result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(result,ensure_ascii=False));context.close();browser.close()
