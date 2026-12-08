"""Adapt one browser image or rasterized PDF page to the existing OMR reader."""
from io import BytesIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import cv2
import numpy as np
from PIL import Image, ImageOps

from reader import MAX_SCAN_BYTES, READ_ERRORS, _read_page


def scan_page(data):
    if not 0 < len(data) <= MAX_SCAN_BYTES:
        raise ValueError('invalid_scan_size')
    if not data.startswith((b'\x89PNG\r\n\x1a\n', b'\xff\xd8\xff')):
        raise ValueError('unsupported_image')

    with Image.open(BytesIO(data)) as original:
        if original.width * original.height > Image.MAX_IMAGE_PIXELS or min(original.size) < 500:
            raise ValueError('invalid_image_dimensions')
        photo = ImageOps.exif_transpose(original).convert('RGB')
    photo.thumbnail((3200, 3200), Image.Resampling.LANCZOS)
    with TemporaryDirectory() as output:
        directory = Path(output)
        try:
            image = cv2.cvtColor(np.asarray(photo), cv2.COLOR_RGB2BGR)
            rows = _read_page(image, directory, 1)
        except READ_ERRORS:
            rows = [{'status': 'unreadable'}]
        result = []
        for row in rows:
            result.append({
                'status': row['status'],
                'sheet': row.get('sheet'),
                'answers': row.get('answers', []),
                'issues': row.get('automatic_decisions', []),
                'preview': (directory / row['preview']).read_bytes() if row.get('preview') else b'',
            })
        return result


def scan_to_files(data):
    rows = scan_page(data)
    for index, row in enumerate(rows):
        preview = row.pop('preview')
        row['hasPreview'] = bool(preview)
        if preview:
            Path(f'/preview-{index}.jpg').write_bytes(preview)
    return json.dumps(rows)
