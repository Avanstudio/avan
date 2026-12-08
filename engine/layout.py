"""Metric geometry shared by the print document and the optical reader."""
import json
import re
from pathlib import Path

WIDTH, HEIGHT = 1654, 2339
OPTION_WIDTH_MM, OPTION_CORNER_MM = 5.2, .8
CONTROL_SIZE_MM = 2.0
COMPACT_TEMPLATE = 'AS-A5P-90-v4'
FULL_TEMPLATE = 'AS-A4-160-v2'
PREVIOUS_TEMPLATES = {COMPACT_TEMPLATE: 'AS-A5P-90-v3', FULL_TEMPLATE: 'AS-A4-160-v1'}
LEGACY_COMPACT_TEMPLATE = 'AS-A5-90-v2'
COMPACT_TEMPLATES = (COMPACT_TEMPLATE, PREVIOUS_TEMPLATES[COMPACT_TEMPLATE], LEGACY_COMPACT_TEMPLATE)
LEGACY_90_TEMPLATE = 'AS-A4-90-v1'
LAYOUTS = json.loads(Path(__file__).with_name('layouts.json').read_text(encoding='utf-8'))

def template_for_count(count):
    if type(count) is not int or not 1 <= count <= 160:
        raise ValueError('invalid_question_count')
    return COMPACT_TEMPLATE if count <= 90 else FULL_TEMPLATE

def point_mm(x, y):
    return round(x * WIDTH / 210), round(y * HEIGHT / 297)

def control_grid(template):
    layout = LAYOUTS[template]
    return layout['controls'], tuple(layout['row_start'] + (row-.5)*layout['step']
                                    for row in range(0, layout['rows']+1, layout['control_step']))

def bubble_centres(count, page, template=None):
    if page != 1:
        raise ValueError('invalid_page')
    layout = LAYOUTS[template or template_for_count(count)]
    return [[point_mm(layout['columns'][i//layout['rows']] + offset,
                      layout['row_start']+(i%layout['rows'])*layout['step']) for offset in layout['offsets']]
            for i in range(count)]

def parse_payload(payload):
    parts = payload.split('|') if isinstance(payload, str) and len(payload) <= 180 else []
    if len(parts) != 6 or parts[0] not in ('ASOMR1', 'ASOMRG1') or not re.fullmatch('[a-f0-9]{32}', parts[5]):
        raise ValueError('invalid_qr')
    general = parts[0] == 'ASOMRG1'
    if not re.fullmatch('GENERAL' if general else 'AS-[a-f0-9]{24}', parts[1]) or parts[2] != '1' or not parts[3].isdigit():
        raise ValueError('invalid_qr')
    count = int(parts[3])
    template = parts[4]
    expected = template_for_count(count)
    valid_templates = (LEGACY_90_TEMPLATE, *COMPACT_TEMPLATES) if count <= 90 else (expected, PREVIOUS_TEMPLATES[expected])
    if template not in valid_templates or (general and count not in (90, 160)):
        raise ValueError('invalid_template')
    return dict(sheet=parts[1], page=1, question_count=count, template_version=template, general=general)
