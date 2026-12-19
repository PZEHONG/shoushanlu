"""Upgrade catalog terrain from public Mapzen Terrarium tiles without changing bounds."""
from pathlib import Path
from datetime import date
import concurrent.futures
import io
import json
import math
import time
import numpy as np
import requests
from PIL import Image

ROOT = Path(__file__).parent
DIST = ROOT / 'dist'
CACHE = ROOT / 'checks' / 'dem-cache'
ZOOM = 12
SIZE = 513
SOURCE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/'

def tile_pixel(lon, lat):
    scale = 2 ** ZOOM * 256
    return ((lon + 180) / 360 * scale - .5,
            (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * scale - .5)

def fetch(key):
    x, y = key
    path = CACHE / f'{ZOOM}-{x}-{y}.png'
    for attempt in range(3):
        try:
            if path.exists():
                content = path.read_bytes()
            else:
                session = requests.Session()
                session.trust_env = False
                response = session.get(f'{SOURCE}{ZOOM}/{x}/{y}.png', timeout=40)
                response.raise_for_status()
                content = response.content
            with Image.open(io.BytesIO(content)) as image:
                if image.size != (256, 256):
                    raise ValueError('Invalid terrain tile dimensions')
                pixels = np.asarray(image.convert('RGB'), dtype=np.float64)
            if not path.exists():
                path.write_bytes(content)
            return key, pixels[:, :, 0] * 256 + pixels[:, :, 1] + pixels[:, :, 2] / 256 - 32768
        except Exception:
            if attempt == 2:
                raise
            time.sleep(attempt + 1)

def build(terrain):
    w, s, e, n = terrain['bounds']
    xs, _ = tile_pixel(np.linspace(w, e, SIZE), n)
    _, ys = tile_pixel(w, np.linspace(n, s, SIZE))
    x0, y0 = math.floor(xs.min()), math.floor(ys.min())
    x1, y1 = math.floor(xs.max()) + 1, math.floor(ys.max()) + 1
    tx0, tx1, ty0, ty1 = x0 // 256, x1 // 256, y0 // 256, y1 // 256
    keys = [(x, y) for y in range(ty0, ty1 + 1) for x in range(tx0, tx1 + 1)]
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as executor:
        tiles = dict(executor.map(fetch, keys))
    raster = np.empty(((ty1-ty0+1)*256, (tx1-tx0+1)*256), dtype=np.float64)
    for (x, y), pixels in tiles.items():
        raster[(y-ty0)*256:(y-ty0+1)*256, (x-tx0)*256:(x-tx0+1)*256] = pixels
    xx, yy = np.meshgrid(xs - tx0*256, ys - ty0*256)
    ix, iy = np.floor(xx).astype(int), np.floor(yy).astype(int)
    fx, fy = xx-ix, yy-iy
    heights = ((1-fx)*(1-fy)*raster[iy,ix] + fx*(1-fy)*raster[iy,ix+1] +
               (1-fx)*fy*raster[iy+1,ix] + fx*fy*raster[iy+1,ix+1])
    if not np.isfinite(heights).all():
        raise ValueError('Non-finite terrain sample')
    return {'n':SIZE, 'bounds':terrain['bounds'], 'heights':np.round(heights, 2).ravel().tolist(),
            'source':'Mapzen / AWS Terrain Tiles · Terrarium', 'zoom':ZOOM,
            'accessed':date.today().isoformat(), 'sampling':'bilinear'}, len(keys)

def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    catalog = json.loads((DIST/'catalog.json').read_text(encoding='utf-8'))
    for entry in catalog:
        path = DIST / entry['terrainUrl']
        terrain = json.loads(path.read_text(encoding='utf-8'))
        if terrain.get('n') == SIZE and terrain.get('zoom', 0) >= ZOOM and terrain.get('sampling') == 'bilinear':
            print(entry['id'], 'already upgraded', flush=True)
            continue
        data, count = build(terrain)
        temporary = path.with_suffix('.json.tmp')
        temporary.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        temporary.replace(path)
        print(entry['id'], count, 'tiles', min(data['heights']), max(data['heights']), flush=True)

if __name__ == '__main__':
    main()
