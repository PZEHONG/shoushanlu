"""Rebuild the South Taihang terrain from real z12 Terrarium pixels."""
from pathlib import Path
import concurrent.futures, io, json, math
import requests
from PIL import Image

ROOT = Path(__file__).parent
BOUNDS = [113.41, 35.59, 113.78, 35.86]
ZOOM, SIZE = 12, 513
SOURCE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/'

def xy(lon, lat):
    return ((lon + 180) / 360 * 2**ZOOM * 256 - .5,
            (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 2**ZOOM * 256 - .5)

def download(key):
    x, y = key
    session = requests.Session()
    session.trust_env = False
    response = session.get(f'{SOURCE}{ZOOM}/{x}/{y}.png', timeout=30)
    response.raise_for_status()
    img = Image.open(io.BytesIO(response.content)).convert('RGB')
    if img.size != (256, 256):
        raise ValueError('Invalid DEM tile size')
    return key, img.load()

def main():
    w, s, e, n = BOUNDS
    x0, y0 = xy(w, n); x1, y1 = xy(e, s)
    keys = [(x, y) for y in range(math.floor(y0/256), math.floor((y1+1)/256)+1)
            for x in range(math.floor(x0/256), math.floor((x1+1)/256)+1)]
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        tiles = dict(pool.map(download, keys))
    def pixel(x, y):
        r, g, b = tiles[(x//256, y//256)][x%256, y%256]
        return r*256 + g + b/256 - 32768
    heights = []
    for row in range(SIZE):
        for col in range(SIZE):
            px, py = xy(w+(e-w)*col/(SIZE-1), n-(n-s)*row/(SIZE-1))
            x, y = math.floor(px), math.floor(py); fx, fy = px-x, py-y
            h = ((1-fx)*(1-fy)*pixel(x,y) + fx*(1-fy)*pixel(x+1,y)
                 + (1-fx)*fy*pixel(x,y+1) + fx*fy*pixel(x+1,y+1))
            heights.append(round(h, 2))
    data = {'n':SIZE, 'bounds':BOUNDS, 'heights':heights, 'source':'Mapzen / AWS Terrain Tiles · Terrarium',
            'zoom':ZOOM, 'accessed':'2026-10-28', 'sampling':'bilinear'}
    (ROOT/'dist/terrains/taihang.json').write_text(json.dumps(data,separators=(',',':'),ensure_ascii=False),encoding='utf-8')
    print(f'{len(keys)} tiles; {SIZE}×{SIZE}; elevation {min(heights)}–{max(heights)} m')

if __name__ == '__main__':
    main()
