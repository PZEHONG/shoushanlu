import json
import unittest
from pathlib import Path
from PIL import Image, ImageStat

DIST = Path(__file__).parent / 'dist'

class ImageryCoverageTest(unittest.TestCase):
    def test_every_terrain_has_matching_nonblank_satellite_image(self):
        catalog = json.loads((DIST / 'catalog.json').read_text(encoding='utf-8'))
        self.assertEqual(len(catalog), 11)
        for entry in catalog:
            with self.subTest(area=entry['id']):
                terrain = json.loads((DIST / entry['terrainUrl']).read_text(encoding='utf-8'))
                self.assertEqual(entry.get('imageryBounds'), terrain['bounds'])
                self.assertEqual(entry.get('imageryAttributionUrl'), 'https://esa-worldcover.org/en/data-access')
                self.assertIn('Copernicus Sentinel', entry.get('imageryAttribution', ''))
                path = DIST / entry.get('imageryUrl', 'missing-image')
                self.assertTrue(path.is_file(), f'Missing satellite image for {entry["id"]}')
                with Image.open(path) as image:
                    self.assertEqual(list(image.size), entry['imagerySize'])
                    self.assertGreaterEqual(min(image.size), 2048)
                    if image.format == 'PNG':
                        self.assertEqual(image.mode, 'RGBA')
                        self.assertEqual(entry['imageryMaskStatus'], 'alpha')
                        histogram = image.getchannel('A').histogram()
                        missing = histogram[0] / (image.width * image.height)
                        self.assertAlmostEqual(entry['imageryMissingFraction'], missing, places=6)
                    else:
                        self.assertEqual(image.format, 'JPEG')
                        self.assertEqual(entry['imageryMaskStatus'], 'unmasked')
                        self.assertNotIn('imageryMissingFraction', entry)
                    self.assertGreater(max(ImageStat.Stat(image.convert('RGB').resize((128,128))).stddev), 5)

if __name__ == '__main__':
    unittest.main()
