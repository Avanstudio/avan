"""Rebuild the public form symbols. Requires OpenCV for Python."""
import json
from pathlib import Path

import cv2

from layout import template_for_count


def build_symbols():
    settings = cv2.QRCodeEncoder_Params()
    settings.correction_level = cv2.QRCodeEncoder_CORRECT_LEVEL_M
    encoder = cv2.QRCodeEncoder_create(settings)
    symbols = {}
    for count in (90, 160):
        # A public, unsigned form identifier. It is not a school-issued credential.
        payload = f"ASOMRG1|GENERAL|1|{count}|{template_for_count(count)}|{'0' * 32}"
        matrix = encoder.encode(payload)[2:-2, 2:-2]
        symbols[count] = [''.join('1' if cell == 0 else '0' for cell in row) for row in matrix]
    return symbols


if __name__ == '__main__':
    output = Path(__file__).with_name('symbols.json')
    output.write_text(json.dumps(build_symbols(), indent=2) + '\n', encoding='utf-8')
