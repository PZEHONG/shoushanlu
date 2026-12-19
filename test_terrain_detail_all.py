import json
import math
import unittest
from pathlib import Path

ROOT = Path(__file__).parent / 'dist'

class TerrainDetailTest(unittest.TestCase):
    def test_all_catalog_terrain_has_consistent_high_detail(self):
        catalog = json.loads((ROOT / 'catalog.json').read_text(encoding='utf-8'))
        for item in catalog:
            with self.subTest(area=item['id']):
                terrain = json.loads((ROOT / item['terrainUrl']).read_text(encoding='utf-8'))
                self.assertEqual(terrain['n'], 513)
                self.assertGreaterEqual(terrain['zoom'], 12)
                self.assertEqual(terrain['sampling'], 'bilinear')
                self.assertEqual(len(terrain['heights']), 513 * 513)
                self.assertTrue(all(math.isfinite(h) for h in terrain['heights']))

if __name__ == '__main__':
    unittest.main()
