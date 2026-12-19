"""Build georeferenced satellite textures from ESA WorldCover's 2021 composite.

The WMS 1.3.0 EPSG:4326 axis order is latitude, longitude. Images cover
exactly the terrain bbox, with the northern edge at the top. Resampled output
pixels do not increase the approximately 10 m source resolution.
"""
import concurrent.futures
import io
import json
from pathlib import Path
import time

import requests
from PIL import Image, ImageStat

ROOT = Path(__file__).resolve().parent
DIST = ROOT / 'dist'
SERVICE = 'https://titiler.terrascope.be/wms'
LAYER = 'esa-worldcover-s2rgbnir-10m-2021-v2_tcc'
SIZE = 2048
ATTRIBUTION = '© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium'
ATTRIBUTION_URL = 'https://esa-worldcover.org/en/data-access'


def request_params(bounds, size=SIZE):
    west, south, east, north = bounds
    if not (west < east and south < north):
        raise ValueError(f'Invalid terrain bounds: {bounds}')
    return {'service':'WMS', 'version':'1.3.0', 'request':'GetMap',
            'layers':LAYER, 'styles':'', 'crs':'EPSG:4326',
            'bbox':','.join(map(str, (south, west, north, east))),
            'width':size, 'height':size, 'format':'image/png', 'transparent':'TRUE', 'time':'2021-01-01'}


def verify_image(content, size):
    with Image.open(io.BytesIO(content)) as im:
        im.load()
        if im.format != 'PNG' or im.mode != 'RGBA' or im.size != (size, size):
            raise ValueError(f'Unexpected image format or dimensions: {im.format} {im.size}')
        missing = im.getchannel('A').histogram()[0] / (size * size)
        if missing >= 1:
            raise ValueError('Image is entirely transparent')
        stats = ImageStat.Stat(im.convert('RGB').resize((128, 128)))
        if max(stats.stddev) <= 5:
            raise ValueError('Image appears blank')
        return missing


def quadrants(bounds):
    west, south, east, north = bounds
    mid_x, mid_y = (west + east) / 2, (south + north) / 2
    return [(0, 0, [west, mid_y, mid_x, north]), (1, 0, [mid_x, mid_y, east, north]),
            (0, 1, [west, south, mid_x, mid_y]), (1, 1, [mid_x, south, east, mid_y])]


def get_chunk(bounds):
    for attempt in range(3):
        try:
            session = requests.Session()
            session.trust_env = False
            response = session.get(SERVICE, params=request_params(bounds, SIZE // 2), timeout=90)
            response.raise_for_status()
            if not response.headers.get('Content-Type', '').lower().startswith('image/png'):
                raise ValueError(f"Unexpected content type {response.headers.get('Content-Type')}")
            image = Image.open(io.BytesIO(response.content))
            image.load()
            if image.format != 'PNG' or image.mode != 'RGBA' or image.size != (SIZE // 2, SIZE // 2):
                raise ValueError('Unexpected chunk format or dimensions')
            return image
        except Exception as error:
            print(f'Chunk {bounds}: attempt {attempt + 1} failed: {error}', flush=True)
            if attempt == 2:
                raise
            time.sleep(2 * (attempt + 1))


def build_entry(entry):
    terrain = json.loads((DIST / entry['terrainUrl']).read_text(encoding='utf-8'))
    bounds = terrain['bounds']
    path = DIST / 'imagery' / f"{entry['id']}.png"
    receipt = ROOT / 'checks' / 'imagery-cache' / f"{entry['id']}.json"
    key = {'bounds': bounds, 'size': SIZE, 'layer': LAYER}
    if path.exists() and receipt.exists() and json.loads(receipt.read_text(encoding='utf-8')) == key:
        content = path.read_bytes()
    else:
        combined = Image.new('RGBA', (SIZE, SIZE))
        for x, y, chunk_bounds in quadrants(bounds):
            combined.paste(get_chunk(chunk_bounds), (x * SIZE // 2, y * SIZE // 2))
            print(f"{entry['id']}: tile {x},{y} ready", flush=True)
        buffer = io.BytesIO()
        combined.save(buffer, format='PNG')
        content = buffer.getvalue()
        verify_image(content, SIZE)
        temporary = path.with_suffix('.png.tmp')
        temporary.write_bytes(content)
        temporary.replace(path)
        receipt.parent.mkdir(parents=True, exist_ok=True)
        receipt.write_text(json.dumps(key), encoding='utf-8')
    missing = verify_image(content, SIZE)
    print(f"{entry['id']}: {SIZE}x{SIZE}, {len(content)} bytes, missing {missing:.2%}", flush=True)
    return entry['id'], {'imageryUrl': f"imagery/{entry['id']}.png", 'imageryBounds': bounds,
        'imagerySize': [SIZE, SIZE], 'imageryAttribution': ATTRIBUTION,
        'imageryAttributionUrl': ATTRIBUTION_URL, 'imageryMissingFraction': missing, 'imageryMaskStatus': 'alpha'}


def main():
    (DIST / 'imagery').mkdir(parents=True, exist_ok=True)
    catalog_path = DIST / 'catalog.json'
    catalog = json.loads(catalog_path.read_text(encoding='utf-8'))
    failed = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
        futures = {executor.submit(build_entry, entry): entry['id'] for entry in catalog}
        for future in concurrent.futures.as_completed(futures):
            try:
                ident, update = future.result()
                # Preserve entries and fields updated during download.
                current = json.loads(catalog_path.read_text(encoding='utf-8'))
                entry = next(item for item in current if item['id'] == ident)
                entry.update(update)
                temporary = catalog_path.with_suffix('.json.tmp')
                temporary.write_text(json.dumps(current, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
                temporary.replace(catalog_path)
                old = DIST / 'imagery' / f'{ident}.jpg'
                if old.exists():
                    old.unlink()
            except Exception as error:
                failed.append(futures[future])
                print(f'{futures[future]} failed: {error}', flush=True)
    if failed:
        raise SystemExit(f'Failed imagery: {", ".join(failed)}; existing catalog entries were kept.')
    print(f'Updated {len(catalog)} catalog entries', flush=True)


if __name__ == '__main__':
    main()
