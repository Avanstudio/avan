import json
from pathlib import Path
import subprocess
import sys
import unittest

import pymupdf

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'engine'))

from browser_scan import scan_page


def rasterize(capacity, fills):
    svg = subprocess.run(
        ['node', 'tests/write-sheet.mjs', str(capacity), json.dumps(fills)],
        cwd=ROOT, capture_output=True, check=True,
    ).stdout
    with pymupdf.open(stream=svg, filetype='svg') as sheet:
        return sheet[0].get_pixmap(dpi=210).tobytes('png')


class PublicSheetTest(unittest.TestCase):
    def test_scanner_reads_generated_compact_and_full_sheets(self):
        marked = [1, 3, 0, 'M', 1, 2]
        for capacity in (90, 160):
            with self.subTest(capacity=capacity):
                result, = scan_page(rasterize(capacity, marked))
                self.assertEqual(result['status'], 'detected')
                self.assertEqual(result['answers'], marked + [0] * (capacity - len(marked)))
                self.assertEqual([issue['question'] for issue in result['issues']], [4])
                self.assertTrue(result['preview'].startswith(b'\xff\xd8\xff'))


if __name__ == '__main__':
    unittest.main()
