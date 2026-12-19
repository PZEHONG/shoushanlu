"""Download a cloud-masked Sentinel-2 L2A test mosaic from public MPC COGs.

Outputs are separate from the application. Source provenance and missing values
are recorded; image dimensions, not native satellite resolution, are selected
by --size. Requires requests, rasterio, numpy and Pillow.
"""
import argparse
import json
from pathlib import Path

import numpy as np
import requests
import rasterio
from PIL import Image
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from rasterio.vrt import WarpedVRT

API = 'https://planetarycomputer.microsoft.com/api'


def request_json(url, **kwargs):
    r = requests.get(url, timeout=60, **kwargs)
    r.raise_for_status()
    return r.json()


def signed(href):
    return request_json(API + '/sas/v1/sign', params={'href': href})['href']


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--catalog', default='dist/catalog.json')
    p.add_argument('--region', default='motuo')
    p.add_argument('--year', type=int, default=2021)
    p.add_argument('--size', type=int, default=512)
    p.add_argument('--max-scenes', type=int, default=4)
    p.add_argument('--output', default='checks/sentinel2-gapfill')
    a = p.parse_args()
    region = next(v for v in json.loads(Path(a.catalog).read_text(encoding='utf-8')) if v['id'] == a.region)
    bounds = region['imageryBounds']
    params = {'collections': 'sentinel-2-l2a', 'bbox': ','.join(map(str, bounds)),
              'datetime': f'{a.year}-01-01T00:00:00Z/{a.year}-12-31T23:59:59Z', 'limit': 100}
    items = request_json(API + '/stac/v1/search', params=params)['features']
    items = [x for x in items if 'visual' in x['assets'] and 'SCL' in x['assets']]
    items.sort(key=lambda x: x['properties'].get('eo:cloud_cover', 100))
    transform = from_bounds(*bounds, a.size, a.size)
    rgba = np.zeros((a.size, a.size, 4), dtype=np.uint8)
    used = []
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif',
                      GDAL_HTTP_TIMEOUT='40', GDAL_HTTP_MAX_RETRY='0'):
        for item in items[:a.max_scenes]:
            print('scene', item['id'], flush=True)
            try:
                with rasterio.open(signed(item['assets']['SCL']['href'])) as src:
                    with WarpedVRT(src, crs='EPSG:4326', transform=transform, width=a.size, height=a.size,
                                   resampling=Resampling.nearest, nodata=0) as vrt:
                        scl = vrt.read(1)
                # SCL: 2 topographic shadow, 4 vegetation, 5 bare, 6 water,
                # 11 snow/ice. Exclude defective, cloud shadows, uncertain,
                # clouds and cirrus. Neither dark color nor brightness is a mask.
                valid = np.isin(scl, [2, 4, 5, 6, 11]) & (rgba[:, :, 3] == 0)
                if not valid.any():
                    continue
                with rasterio.open(signed(item['assets']['visual']['href'])) as src:
                    with WarpedVRT(src, crs='EPSG:4326', transform=transform, width=a.size, height=a.size,
                                   resampling=Resampling.bilinear, nodata=0) as vrt:
                        rgb = np.moveaxis(vrt.read([1, 2, 3]), 0, -1)
                valid &= np.any(rgb != 0, axis=-1)
                rgba[valid, :3] = rgb[valid]
                rgba[valid, 3] = 255
                used.append({'id': item['id'], 'datetime': item['properties']['datetime'],
                             'cloud_cover_scene_percent': item['properties'].get('eo:cloud_cover'),
                             'filled_pixels': int(valid.sum()),
                             'visual': item['assets']['visual']['href'], 'scl': item['assets']['SCL']['href']})
                print('filled', int(valid.sum()), 'remaining', int((rgba[:, :, 3] == 0).sum()), flush=True)
            except Exception as exc:
                print('scene failed', type(exc).__name__, str(exc), flush=True)
    out = Path(a.output)
    out.mkdir(parents=True, exist_ok=True)
    Image.fromarray(rgba, 'RGBA').save(out / f'{a.region}-{a.year}-{a.size}.png')
    report = {'region': a.region, 'bounds_wgs84': bounds, 'size': a.size,
              'native_resolution_m': {'visual': 10, 'scl': 20}, 'year': a.year,
              'valid_fraction': float((rgba[:, :, 3] != 0).mean()), 'used_scenes': used,
              'source': 'Copernicus Sentinel-2 L2A via Microsoft Planetary Computer',
              'source_url': 'https://planetarycomputer.microsoft.com/dataset/sentinel-2-l2a',
              'valid_scl_classes': [2, 4, 5, 6, 11]}
    (out / f'{a.region}-{a.year}-{a.size}.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False, indent=2), flush=True)


if __name__ == '__main__':
    main()
