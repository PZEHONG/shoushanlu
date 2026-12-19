import json, unittest
from pathlib import Path
class TaihangDetail(unittest.TestCase):
 def test_finer_terrain_has_real_source_and_coverage(self):
  t=json.loads((Path(__file__).parent/'dist/terrains/taihang.json').read_text(encoding='utf-8'))
  self.assertEqual(t['zoom'],12)
  self.assertEqual(t['n'],513)
  self.assertEqual(len(t['heights']),513**2)
  self.assertEqual(t['bounds'],[113.41,35.59,113.78,35.86])
  self.assertIn('Mapzen',t['source'])
if __name__=='__main__': unittest.main()
