import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

class LegacyCatalogGuardTest(unittest.TestCase):
    def test_legacy_generator_refuses_to_overwrite_satellite_catalog(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            shutil.copy(Path(__file__).parent / 'prepare_catalog.py', root)
            (root / 'dist').mkdir()
            catalog = root / 'dist' / 'catalog.json'
            original = json.dumps([{'id':'example', 'imageryUrl':'imagery/example.png'}])
            catalog.write_text(original, encoding='utf-8')
            (root / 'requests.py').write_text('def Session(): raise RuntimeError("unexpected network access")', encoding='utf-8')
            result = subprocess.run([sys.executable, str(root / 'prepare_catalog.py')], capture_output=True, text=True, timeout=10)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('satellite imagery', result.stderr)
            self.assertEqual(catalog.read_text(encoding='utf-8'), original)

if __name__ == '__main__':
    unittest.main()
