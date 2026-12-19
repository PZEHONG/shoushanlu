import unittest
from prepare_imagery import request_params
import prepare_imagery

class WmsCoordinatesTest(unittest.TestCase):
    def test_epsg4326_uses_latitude_longitude_axis_order(self):
        params = request_params([114.1, 27.4, 114.2, 27.6])
        self.assertEqual(params['bbox'], '27.4,114.1,27.6,114.2')
        self.assertEqual(params['version'], '1.3.0')
        self.assertEqual(params['crs'], 'EPSG:4326')
        self.assertEqual(params['time'], '2021-01-01')

    def test_tile_quadrants_cover_bounds_north_to_south_without_gap(self):
        self.assertEqual(prepare_imagery.quadrants([10, 20, 14, 24]), [
            (0, 0, [10, 22, 12, 24]), (1, 0, [12, 22, 14, 24]),
            (0, 1, [10, 20, 12, 22]), (1, 1, [12, 20, 14, 22])])

if __name__ == '__main__':
    unittest.main()
