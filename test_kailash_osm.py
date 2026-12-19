import json
import math
import unittest
from pathlib import Path

ROOT = Path(__file__).parent / 'dist'

class KailashOsmTest(unittest.TestCase):
 def test_map_route_is_open_and_inside_terrain(self):
  catalog = json.loads((ROOT / 'catalog.json').read_text(encoding='utf-8'))
  item = next(r for r in catalog if r['id'] == 'kailash')
  self.assertEqual(item['trackStatus'], 'mapped')
  route = json.loads((ROOT / item['routeUrl']).read_text(encoding='utf-8'))
  self.assertEqual(route['sourceUrl'], 'https://www.openstreetmap.org/relation/1661963')
  self.assertTrue(all(p[2] is None for p in route['points']))
  self.assertGreater(route['endGapMetres'], 60)
  self.assertLess(route['endGapMetres'], 75)
  self.assertGreater(route['length'], 46000)
  self.assertLess(route['length'], 48000)
  self.assertNotEqual(route['points'][0], route['points'][-1])
  self.assertEqual(route['segmentStarts'], [0])
  w,s,e,n = item['imageryBounds']
  self.assertTrue(all(w <= p[0] <= e and s <= p[1] <= n for p in route['points']))

if __name__ == '__main__': unittest.main()
