"""Bounded, perspective-aware reader for the application's signed standard sheet."""
import math
from functools import lru_cache
from pathlib import Path
from tempfile import TemporaryDirectory

import cv2
import numpy as np
from PIL import Image, ImageOps
from private_paths import writable_path

from layout import (HEIGHT, WIDTH, LAYOUTS, COMPACT_TEMPLATE, COMPACT_TEMPLATES, FULL_TEMPLATE, PREVIOUS_TEMPLATES,
                    LEGACY_90_TEMPLATE, LEGACY_COMPACT_TEMPLATE, bubble_centres, parse_payload,
                    point_mm, control_grid, CONTROL_SIZE_MM, OPTION_WIDTH_MM, OPTION_CORNER_MM)


Image.MAX_IMAGE_PIXELS = 25_000_000
cv2.setNumThreads(1)
MAX_SCAN_BYTES = 50 * 1024 * 1024
MAX_SCAN_PAGES = 200
MINIMUM_FILL_RATIO = .75
INK_THRESHOLD_RATIO = .90
ALIGNED_PREVIEW_MAX_EDGE = 1654
UNREADABLE_PREVIEW_MAX_EDGE = 2048


class ScanError(ValueError):
    pass


READ_ERRORS = (ValueError, OSError, cv2.error)


def _markers(binary, photo=False, recover=False):
    retrieval = cv2.RETR_LIST if photo else cv2.RETR_EXTERNAL
    contours, _ = cv2.findContours(binary, retrieval, cv2.CHAIN_APPROX_SIMPLE)
    height, width = binary.shape
    candidates = [[], [], [], []]
    # Registration controls occupy a larger fraction of a half-sheet image
    # and can reach the legacy minimum corner area after resampling.
    min_area = width * height * (.00035 if recover else .0003 if photo or width > height else .00012)
    edge_x_fraction, edge_y_fraction = (.18, .18) if recover else (.27, .24) if photo else (.22, .18)
    for contour in contours:
        area = cv2.contourArea(contour)
        if not min_area < area < width * height * .003:
            continue
        x, y, w, h = cv2.boundingRect(contour)
        if recover and (x <= 1 or y <= 1 or x+w >= width-1 or y+h >= height-1):
            continue
        if not .62 < w / h < 1.6 or area / (w * h) < .68:
            continue
        polygon = cv2.approxPolyDP(contour, (.085 if photo else .05) * cv2.arcLength(contour, True), True)
        if len(polygon) != 4 or not cv2.isContourConvex(polygon):
            continue
        moments = cv2.moments(contour); cx = moments['m10'] / moments['m00']; cy = moments['m01'] / moments['m00']
        for index, (edge_x, edge_y) in enumerate(((0, 0), (width, 0), (width, height), (0, height))):
            if abs(cx-edge_x) < width * edge_x_fraction and abs(cy-edge_y) < height * edge_y_fraction:
                candidates[index].append((math.hypot(cx-edge_x, cy-edge_y), cx, cy, area))
    selected = [min(choices) if choices else None for choices in candidates]
    areas = [choice[3] for choice in selected if choice]
    typical_area = float(np.median(areas)) if areas else 0
    # A filled answer can resemble a corner after the real corner joins a
    # scanner border. Recover from the other three controls instead.
    candidates = [choices if choice and choice[3] >= typical_area*.60 else []
                  for choices, choice in zip(candidates, selected)]
    missing = [index for index, choices in enumerate(candidates) if not choices]
    if missing and (not recover or len(missing) != 1):
        raise ScanError('missing_corner_markers')
    points = np.float32([min(choices)[1:3] if choices else (0, 0) for choices in candidates])
    if missing:
        index = missing[0]
        points[index] = points[(index-1)%4] + points[(index+1)%4] - points[(index+2)%4]
    if cv2.contourArea(points) < width * height * (.35 if photo else .45):
        raise ScanError('invalid_marker_geometry')
    return points


def _qr_crops(aligned, template):
    x, y, size = LAYOUTS[template]['qr']
    bounds = [(x-2, y-2, x+size+2, y+size+2)]
    # QR placements on already printed sheets share the same answer grid.
    if template == FULL_TEMPLATE:
        bounds += [(78, 6, 114, 42), (80, 3, 130, 53), (82, 15, 128, 58), (86, 17, 124, 55)]
    elif template == COMPACT_TEMPLATE:
        bounds.append((58, 6, 98, 42))
    for left, top, right, bottom in bounds:
        x1, y1 = point_mm(left, top)
        x2, y2 = point_mm(right, bottom)
        yield aligned[y1:y2, x1:x2]


def _qr_variants(crop):
    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    yield crop
    yield gray
    # Rasterization can soften module edges for particular QR masks.
    binary = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)[1]
    yield binary
    for source, scale in ((gray, .75), (gray, 1.2), (binary, 1.5), (binary, 2)):
        yield cv2.resize(source, None, fx=scale, fy=scale, interpolation=cv2.INTER_NEAREST)
    yield cv2.resize(crop, None, fx=2, fy=2)


def _rectify_and_decode(image):
    detector = cv2.QRCodeDetector()
    if max(image.shape[:2]) > 4096:
        image = cv2.resize(image, None, fx=4096/max(image.shape[:2]), fy=4096/max(image.shape[:2]))
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    mask = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)[1]
    turns_order = (1, 3, 0, 2) if gray.shape[0] < gray.shape[1] else (0, 2, 1, 3)
    result = _decode_with_markers(image, mask, detector, turns_order)
    if result is not None:
        return result
    result = _decode_with_markers(image, mask, detector, turns_order, photo=True, recover=True)
    if result is not None:
        return result

    # Shadows and dark backgrounds can merge a corner with other contours.
    block = 2 * (min(gray.shape) // 35) + 1
    local_mask = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY_INV, block, 12)
    result = _decode_with_markers(image, local_mask, detector, turns_order, photo=True)
    if result is not None:
        return result
    result = _decode_with_markers(image, local_mask, detector, turns_order, photo=True, recover=True)
    if result is not None:
        return result
    raise ScanError('unreadable_qr_or_alignment')


def _decode_with_markers(image, mask, detector, turns_order, photo=False, recover=False):
    for turns in turns_order:
        rotated_mask = np.ascontiguousarray(np.rot90(mask, turns))
        try:
            source = _markers(rotated_mask, photo, recover)
        except ScanError:
            continue
        current = np.ascontiguousarray(np.rot90(image, turns))
        templates = (LEGACY_COMPACT_TEMPLATE,) if current.shape[0] < current.shape[1] else (COMPACT_TEMPLATE, FULL_TEMPLATE)
        for template in templates:
            layout = LAYOUTS[template]
            transform = cv2.getPerspectiveTransform(source, np.float32([point_mm(x, y) for x, y in layout['markers']]))
            size = point_mm(layout.get('width', 210), layout['height'])
            aligned = cv2.warpPerspective(current, transform, size, borderValue=(255, 255, 255))
            valid_templates = (FULL_TEMPLATE, LEGACY_90_TEMPLATE) if template == FULL_TEMPLATE else (template,)
            gray = cv2.cvtColor(aligned, cv2.COLOR_BGR2GRAY)
            grids = {}
            for candidate in valid_templates:
                for ink_ratio in (.55, .75):
                    try:
                        grids[candidate] = _registration_grid(gray, candidate, recover, ink_ratio)
                        break
                    except ScanError:
                        continue
            # A full scan of two half sheets may have four outer markers but
            # cannot be read as a single form without that form's control grid.
            if not grids:
                continue
            if template in grids and template in PREVIOUS_TEMPLATES:
                # The previous versions have the same registration points.
                grids[PREVIOUS_TEMPLATES[template]] = grids[template]
            for crop in _qr_crops(aligned, template):
                for variant in _qr_variants(crop):
                    value, _, _ = detector.detectAndDecode(variant)
                    if not value and template == COMPACT_TEMPLATE and variant is crop:
                        value, _, _ = cv2.QRCodeDetectorAruco().detectAndDecode(crop)
                    if value:
                        try:
                            info = parse_payload(value)
                        except ValueError:
                            continue
                        if info['template_version'] in grids:
                            info['recovered_alignment'] = recover
                            return aligned, value, info, source.tolist(), turns * 90, grids[info['template_version']]
    return None


def _registration_grid(gray, template, recover=False, ink_ratio=.55):
    """Locate controls and constrain any recovery using the visible control grid."""
    xs, ys = control_grid(template)
    grid = np.full((len(ys), len(xs), 2), np.nan, dtype=np.float32)
    radius = point_mm(3.5, 0)[0]
    expected_area = (CONTROL_SIZE_MM * WIDTH / 210) ** 2
    for row, y in enumerate(ys):
        for column, x in enumerate(xs):
            cx, cy = point_mm(x, y)
            crop = gray[cy-radius:cy+radius+1, cx-radius:cx+radius+1]
            binary = (crop < np.median(crop)*ink_ratio).astype(np.uint8)*255
            contours, _ = cv2.findContours(binary, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            found = []
            for contour in contours:
                area = cv2.contourArea(contour)
                if not .55*expected_area <= area <= 1.5*expected_area:
                    continue
                _, _, w, h = cv2.boundingRect(contour)
                if not .75 <= w/h <= 1.33 or area/(w*h) < .75:
                    continue
                moments = cv2.moments(contour)
                px = moments['m10']/moments['m00'] + cx-radius
                py = moments['m01']/moments['m00'] + cy-radius
                if math.hypot(px-cx, py-cy) <= radius-2:
                    found.append((px, py))
            if len(found) != 1:
                if not recover:
                    raise ScanError('missing_or_ambiguous_registration_control')
                continue
            grid[row, column] = found[0]
    if not np.isfinite(grid).all():
        _complete_registration_grid(grid, xs, ys)
    expected_x = np.array([point_mm(x, 0)[0] for x in xs])
    expected_y = np.array([point_mm(0, y)[1] for y in ys])
    horizontal = np.diff(grid[:, :, 0], axis=1) / np.diff(expected_x)[None, :]
    vertical = np.diff(grid[:, :, 1], axis=0) / np.diff(expected_y)[:, None]
    if np.any((horizontal < .8) | (horizontal > 1.2)) or np.any((vertical < .8) | (vertical > 1.2)):
        raise ScanError('invalid_registration_geometry')
    return grid


def _complete_registration_grid(grid, xs, ys):
    known = np.isfinite(grid[:, :, 0])
    if known.sum() < math.ceil(known.size*.75) or np.any(known.sum(axis=1) < 2):
        raise ScanError('insufficient_visible_registration_controls')
    if np.count_nonzero(known.any(axis=0)) < 3 or np.count_nonzero(known.any(axis=1)) < 3:
        raise ScanError('insufficient_registration_geometry')
    x, y = np.meshgrid(np.asarray(xs), np.asarray(ys))
    basis = np.stack((np.ones_like(x), x, y, x*y), axis=-1).astype(float)
    coefficients, _, _, _ = np.linalg.lstsq(basis[known], grid[known], rcond=None)
    fitted = basis @ coefficients
    if np.linalg.norm(fitted[known]-grid[known], axis=1).max() > 3:
        raise ScanError('inconsistent_registration_controls')
    grid[~known] = fitted[~known]


@lru_cache(maxsize=2)
def _sampling_offsets(option_width, option_height):
    """Sample the interior separately from the surrounding paper."""
    outer = point_mm(3.05, 0)[0]
    yy, xx = np.mgrid[-outer:outer+1, -outer:outer+1]
    mm_x, mm_y = xx*210/WIDTH, yy*297/HEIGHT
    inset = .30
    half_w, half_h = option_width/2-inset, option_height/2-inset
    corner = OPTION_CORNER_MM-inset
    dx = np.maximum(np.abs(mm_x)-half_w+corner, 0)
    dy = np.maximum(np.abs(mm_y)-half_h+corner, 0)
    inside = (dx*dx+dy*dy <= corner*corner)
    background = mm_x*mm_x+mm_y*mm_y >= 2.60**2
    return (yy[inside], xx[inside]), (yy[background], xx[background])


@lru_cache(maxsize=len(LAYOUTS))
def _centre_geometry(template):
    # Store only four anchors per option, not per sampled pixel.
    centres = np.asarray(bubble_centres(LAYOUTS[template]['capacity'], 1, template))
    xs, ys = control_grid(template)
    xs = np.array([point_mm(x, 0)[0] for x in xs])
    ys = np.array([point_mm(0, y)[1] for y in ys])
    x, y = centres[:, :, 0], centres[:, :, 1]
    column = np.clip(np.searchsorted(xs, x)-1, 0, len(xs)-2)
    row = np.clip(np.searchsorted(ys, y)-1, 0, len(ys)-2)
    width = (xs[column+1]-xs[column]).astype(np.float32)[..., None]
    height = (ys[row+1]-ys[row]).astype(np.float32)[..., None]
    u = (x-xs[column]).astype(np.float32)[..., None]/width
    v = (y-ys[row]).astype(np.float32)[..., None]/height
    first = row*len(xs)+column
    return (first, first+1, first+len(xs), first+len(xs)+1), u, v, width, height


def _coordinate_coefficients(grid, count, template):
    indices, u, v, width, height = _centre_geometry(template)
    a,b,c,d = (grid.reshape(-1, 2)[index[:count]] for index in indices)
    u,v,width,height = (value[:count] for value in (u,v,width,height))
    cross = a-b-c+d
    centre = a+(b-a)*u+(c-a)*v+cross*u*v
    return centre, (b-a+cross*v)/width, (c-a+cross*u)/height, cross/(width*height)


def _sample_pixels(gray, coefficients, offsets):
    centre, sx, sy, cross = coefficients
    oy, ox = (value.astype(np.float32)[None, :] for value in offsets)
    xy = ox*oy
    x = centre[:, 0, None]+sx[:, 0, None]*ox+sy[:, 0, None]*oy+cross[:, 0, None]*xy
    y = centre[:, 1, None]+sx[:, 1, None]*ox+sy[:, 1, None]*oy+cross[:, 1, None]*xy
    return cv2.remap(gray, x, y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=255)


def _mark_features(gray, count, template, coefficients):
    coverage = np.empty((count, 4))
    contrast = np.empty((count, 4))
    layout = LAYOUTS[template]
    inside, outside = _sampling_offsets(layout.get('option_width', OPTION_WIDTH_MM), layout['option_height'])
    for option in range(4):
        local = tuple(value[:, option, :] for value in coefficients)
        background = np.median(_sample_pixels(gray, local, outside), axis=1)
        if np.any(background < 100):
            raise ScanError('image_too_dark')
        pixels = _sample_pixels(gray, local, inside)
        coverage[:, option] = np.count_nonzero(pixels < background[:, None]*INK_THRESHOLD_RATIO, axis=1)/pixels.shape[1]
        contrast[:, option] = np.maximum(0, 1-pixels/background[:, None]).mean(axis=1)
    # Remove the printed option number and residual paper shading from the
    # comparison. All features reuse the same small pixel samples.
    contrast = np.maximum(0, contrast-np.median(contrast, axis=1)[:, None])
    return coverage, contrast


def _resolve_marks(values, contrast=None, reference=None):
    """Resolve student marks from image evidence without consulting the key."""
    marked = [index for index, value in enumerate(values) if value >= MINIMUM_FILL_RATIO]
    if not marked:
        return 0, None

    issue = 'multiple_marks' if len(marked) > 1 else None
    strength = contrast if contrast is not None else values
    options = marked
    if contrast is not None and reference is not None:
        options = [index for index in marked if contrast[index] >= reference*.35]
    if not options:
        return 0, issue or 'erased_mark'
    options.sort(key=lambda index: strength[index], reverse=True)
    selected = options[0]
    if len(options) > 1 and strength[options[1]] > strength[selected]*.40:
        return 'M', issue
    return selected+1, issue


def _sheet_ink_reference(coverage, contrast):
    clear = (np.count_nonzero(coverage >= MINIMUM_FILL_RATIO, axis=1) == 1)
    if np.count_nonzero(clear) < 8:
        return None
    selected = coverage.argmax(axis=1)
    reference = float(np.median(contrast[np.arange(len(coverage))[clear], selected[clear]]))
    return reference if reference >= .10 else None


def read_image(image, preview_path=None, review=False, *, review_target=None):
    aligned, payload, info, markers, rotation, grid = _rectify_and_decode(image)
    gray = cv2.cvtColor(aligned, cv2.COLOR_BGR2GRAY)
    template = info['template_version']
    count = info['question_count']
    coefficients = _coordinate_coefficients(grid, count, template)
    coverage, contrast = _mark_features(gray, count, template, coefficients)
    reference = _sheet_ink_reference(coverage, contrast)
    answers, decisions = [], []
    centres = np.rint(coefficients[0]).astype(int)
    if review_target is not None:
        review = payload == review_target
    diagnostic = preview_path is not None and review_target is None
    clean_preview = None
    if preview_path and review:
        clean_preview = Path(preview_path).with_name(Path(preview_path).stem + '-clean.jpg')
        clean_preview.write_bytes(encode_jpeg(aligned, ALIGNED_PREVIEW_MAX_EDGE, 84))
    for index, row in enumerate(centres):
        answer, issue = _resolve_marks(coverage[index], contrast[index], reference)
        answers.append(answer)
        if issue:
            decisions.append({'question': index+1, 'kind': issue, 'answer': answer,
                              'options': [option for option, value in enumerate(coverage[index], 1) if value >= MINIMUM_FILL_RATIO]})
        for option, centre in enumerate(row, 1):
            if diagnostic and (issue or answer == option):
                dx, dy = point_mm(3.0, 2.1)
                cv2.rectangle(aligned, (int(centre[0])-dx, int(centre[1])-dy), (int(centre[0])+dx, int(centre[1])+dy),
                              (0, 0, 210) if issue else (0, 135, 0), 2)
    if diagnostic:
        Path(preview_path).write_bytes(encode_jpeg(aligned, ALIGNED_PREVIEW_MAX_EDGE, 84))
    scale = min(1, ALIGNED_PREVIEW_MAX_EDGE / max(aligned.shape[:2]))
    return {'status': 'detected', 'qr': payload, **info, 'answers': answers, 'issues': [],
            'automatic_decisions': decisions,
            **({'clean_preview': clean_preview.name if clean_preview else None,
                'option_centres': (coefficients[0] * scale).round(3).tolist()} if review else {}),
            'fill_coverage': coverage.round(4).tolist(), 'minimum_fill_ratio': MINIMUM_FILL_RATIO,
            'ink_contrast': contrast.round(4).tolist(),
            'sheet_ink_reference': round(reference, 4) if reference is not None else None,
            'registration_controls': int(grid.shape[0]*grid.shape[1]), 'markers': markers, 'rotation': rotation,
            'confidence': round(1-len([v for v in answers if v is None])/len(answers), 4),
            'engine': 'ashna-omr-4-automatic', 'requires_human_approval': False}


def encode_jpeg(image, max_edge, quality):
    scale = min(1, max_edge / max(image.shape[:2]))
    if scale < 1:
        image = cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    ok, encoded = cv2.imencode('.jpg', image, [cv2.IMWRITE_JPEG_QUALITY, quality,
        cv2.IMWRITE_JPEG_OPTIMIZE, 1, cv2.IMWRITE_JPEG_PROGRESSIVE, 1])
    if not ok:
        raise ScanError('preview_encoding_failed')
    return encoded.tobytes()


def _read_form(image, output, number, review=False, keep_unreadable=True, target=None):
    height, width = image.shape[:2]
    preview = output / f'page-{number:04d}-{width}x{height}.jpg'
    try:
        if target is None:
            row = read_image(image, preview, review=review)
        elif number == target[0]:
            row = read_image(image, preview, review_target=target[1])
        else:
            row = read_image(image)
        return dict(row, source_page=number, **({'preview': preview.name} if target is None else {}))
    except READ_ERRORS:
        if not keep_unreadable:
            return None
        row = {'status': 'unreadable', 'source_page': number, 'error': 'rescan_clear_standard_sheet'}
        if target is None:
            original = output / f'page-{number:04d}-original-{width}x{height}.jpg'
            original.write_bytes(encode_jpeg(image, UNREADABLE_PREVIEW_MAX_EDGE, 84))
            row['preview'] = original.name
        return row


def _isolated_compact_sheet(image):
    # A flatbed can place a single A5 form sideways on an oversized canvas.
    height, width = image.shape[:2]
    minimum_side = min(height, width)
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    mask = (gray < 160).astype(np.uint8)
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    squares = []
    for contour in contours:
        x, y, w, h = cv2.boundingRect(contour)
        if not minimum_side*.012 <= min(w, h) <= max(w, h) <= minimum_side*.055 or not .74 <= w/h <= 1.35:
            continue
        (cx, cy), (side_a, side_b), _ = cv2.minAreaRect(contour)
        area = side_a*side_b
        if not area or min(side_a, side_b) < .74*max(side_a, side_b):
            continue
        ink = np.count_nonzero(mask[y:y+h, x:x+w])
        if ink >= area*.77 and cv2.contourArea(contour) >= area*.82:
            squares.append((ink, cx, cy, max(w, h)))
    squares.sort(reverse=True)
    if len(squares) < 3:
        return None
    # Two-up pages have two sets of markers. Use the normal two-sheet path.
    comparable = [square for square in squares if square[0] >= .64*squares[0][0]]
    if not 3 <= len(comparable) <= 4:
        return None
    _, xs, ys, sides = zip(*comparable)
    padding = 1.4*max(sides)
    if len(comparable) == 3:
        # When the scanner clips a corner, the other three locate the crop.
        # The normal reader still requires enough registration controls to align it.
        points = np.array(list(zip(xs, ys)))
        edges = np.linalg.norm(points - np.roll(points, -1, axis=0), axis=1)
        diagonal = np.argmax(edges)
        missing_x, missing_y = points[diagonal] + points[(diagonal+1)%3] - points[(diagonal+2)%3]
        if min(missing_x, width-missing_x, missing_y, height-missing_y) > padding:
            return None
        xs += (missing_x,)
        ys += (missing_y,)
    x1, x2, y1, y2 = min(xs), max(xs), min(ys), max(ys)
    dx, dy = x2-x1, y2-y1
    _, dimensions, _ = cv2.minAreaRect(np.float32(list(zip(xs, ys))))
    short_side, long_side = sorted(dimensions)
    if short_side < minimum_side*.40 or not .60 <= short_side/long_side <= .77:
        return None
    if dx > width*.80 and dy > height*.80:
        return None
    return image[max(0, int(y1-padding)):min(height, math.ceil(y2+padding)),
                 max(0, int(x1-padding)):min(width, math.ceil(x2+padding))]


def _read_page(image, output, number, review=False, target=None):
    cut = _isolated_compact_sheet(image)
    if cut is not None:
        cropped = _read_form(cut, output, number, review=review, keep_unreadable=False, target=target)
        if cropped and cropped.get('template_version') in COMPACT_TEMPLATES:
            return [cropped]

    # A flatbed may return an A4 image for either an uncut pair or one cut half.
    portrait = image if image.shape[0] >= image.shape[1] else np.rot90(image)
    height, width = portrait.shape[:2]
    if not .62 <= width / height <= .80:
        return [_read_form(image, output, number, review=review, target=target)]

    gray = cv2.cvtColor(portrait, cv2.COLOR_BGR2GRAY)
    margin = round(width * .03)
    ink = gray[:, margin:-margin] < 160
    # A cut sheet on an otherwise blank bed can be located before attempting
    # full-page alignment, which would repeatedly search the empty margins.
    rows = np.flatnonzero(np.count_nonzero(ink, axis=1) >= width*.012)
    columns = np.flatnonzero(np.count_nonzero(ink, axis=0) >= width*.012) + margin
    if rows.size and columns.size:
        span_y, span_x = (rows[-1]-rows[0])/width, (columns[-1]-columns[0])/width
        short_side = round(width * LAYOUTS[COMPACT_TEMPLATE]['width'] / 210)
        cut = None
        if .55 <= span_y <= .73 and .80 <= span_x <= .98:
            top = max(0, min((rows[0]+rows[-1]-short_side)//2, height-short_side))
            cut = portrait[top:top+short_side]
        elif .55 <= span_x <= .73 and .80 <= span_y <= .98:
            top = max(0, min((rows[0]+rows[-1]-width)//2, height-width))
            left = max(0, min((columns[0]+columns[-1]-short_side)//2, width-short_side))
            cut = portrait[top:top+width, left:left+short_side]
        if cut is not None:
            detected = _read_form(cut, output, number, review=review, target=target)
            if detected.get('template_version') in COMPACT_TEMPLATES:
                return [detected]

    whole = _read_form(image, output, number, review=review, target=target)
    if whole['status'] == 'detected':
        return [whole]
    halves = []
    for start, end in ((0, height//2), (height//2, height)):
        # Ignore the cut line when checking whether an odd sheet left an empty slot.
        interior = ink[start+margin:end-margin]
        if np.count_nonzero(interior) > interior.size * .0008:
            halves.append(_read_form(portrait[start:end], output, number+len(halves), review=review, target=target))
    if any(row.get('template_version') in COMPACT_TEMPLATES for row in halves):
        return halves

    return [whole]


def _read_source_page(source, document, index, output, number, review, target):
    if document is None:
        with Image.open(source) as original:
            if original.width * original.height > Image.MAX_IMAGE_PIXELS or min(original.size) < 500:
                raise ScanError('invalid_image_dimensions')
            photo = ImageOps.exif_transpose(original).convert('RGB')
        if max(photo.size) > 2048:
            reduced = photo.copy()
            reduced.thumbnail((2048, 2048), Image.Resampling.LANCZOS)
            image = cv2.cvtColor(np.asarray(reduced), cv2.COLOR_RGB2BGR)
            rows = _read_page(image, output, number, review=review, target=target)
            if any(row['status'] == 'detected' for row in rows):
                return rows
        image = cv2.cvtColor(np.asarray(photo), cv2.COLOR_RGB2BGR)
        return _read_page(image, output, number, review=review, target=target)

    page = document[index]
    try:
        width, height = page.get_size()
        scale = 200 / 72
        if min(width, height) < 100 or max(width, height) > 1500 or width*height*scale**2 > 25_000_000:
            raise ScanError('invalid_pdf_page_dimensions')

        def render(render_scale):
            bitmap = page.render(scale=render_scale, limit_image_cache=True)
            try:
                return _read_page(bitmap.to_numpy(), output, number, review=review, target=target)
            finally:
                bitmap.close()

        rows = render(scale)
        retry_scale = 250 / 72
        if any(row['status'] == 'unreadable' for row in rows) and width*height*retry_scale**2 <= 25_000_000:
            candidate = render(retry_scale)
            existing_codes = {row['qr'] for row in rows if row['status'] == 'detected'}
            candidate_codes = {row['qr'] for row in candidate if row['status'] == 'detected'}
            if existing_codes < candidate_codes:
                return candidate
        return rows
    finally:
        page.close()


def process_file(source, output, review=False, *, target=None, location=None):
    """The service invokes this in a resource-limited subprocess, never in an HTTP worker."""
    source, output = Path(source), writable_path(output)
    if not 0 < source.stat().st_size <= MAX_SCAN_BYTES:
        raise ScanError('invalid_scan_size')
    with source.open('rb') as stream:
        signature = stream.read(8)
    document = None
    if signature.startswith(b'%PDF-'):
        import pypdfium2 as pdfium
        document = pdfium.PdfDocument(source)
        count = len(document)
        if not 1 <= count <= MAX_SCAN_PAGES:
            document.close(); raise ScanError('too_many_pdf_pages')
    elif signature.startswith((b'\x89PNG\r\n\x1a\n', b'\xff\xd8\xff')):
        count = 1
    else:
        raise ScanError('only_pdf_jpeg_png_supported')
    results = []
    try:
        indices = range(count)
        number = 1
        if location is not None:
            document_page, slot = location
            if target is None or not 1 <= document_page <= count or not 0 <= slot <= 1 or slot >= target[0]:
                raise ScanError('invalid_document_location')
            indices = (document_page - 1,)
            number = target[0] - slot
        for index in indices:
            with TemporaryDirectory(prefix='page-', dir=output) as temp:
                working = Path(temp)
                try:
                    rows = _read_source_page(source, document, index, working, number, review, target)
                except READ_ERRORS:
                    rows = [{'status': 'unreadable', 'source_page': number, 'error': 'rescan_clear_standard_sheet'}]
                number += len(rows)
                if number > MAX_SCAN_PAGES + 1:
                    raise ScanError('too_many_answer_sheets')
                for slot, row in enumerate(rows):
                    if target and ((row['source_page'], row.get('qr')) != target or not row.get('clean_preview')):
                        continue
                    for field in ('preview', 'clean_preview'):
                        if name := row.get(field):
                            (working / name).replace(output / name)
                    results.append(dict(row, source_document_page=index + 1, source_document_slot=slot))
            if target and number > target[0]:
                break
    finally:
        if document is not None:
            document.close()
    return {'pages': results, 'page_count': len(results)}

