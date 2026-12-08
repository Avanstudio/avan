import { isRtl, translator } from './i18n.mjs?v=2';
const templates = { 90: 'AS-A5P-90-v4', 160: 'AS-A4-160-v2' };
let resources;

async function load(path) {
  const response = await fetch(new URL(path, import.meta.url));
  if (!response.ok) throw new Error('sheet_template_unavailable');
  return response.json();
}

function text(value, x, y, size, alignNumber = false) {
  const alignment = alignNumber ? 'text-anchor="end" direction="ltr"' : 'text-anchor="middle"';
  return '<text x="' + x + '" y="' + y + '" font-size="' + size + '" ' + alignment + '>' + escapeXml(value) + '</text>';
}

function escapeXml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function square(x, y, size) {
  return '<rect x="' + (x - size / 2) + '" y="' + (y - size / 2) + '" width="' + size + '" height="' + size + '"/>';
}

function barcode(layout, modules) {
  const [x, y, size] = layout.qr;
  const path = modules.map((row, rowIndex) => [...row].map((bit, colIndex) =>
    bit === '1' ? 'M' + (colIndex + 2) + ' ' + (rowIndex + 2) + 'h1v1h-1z' : ''
  ).join('')).join('');
  return '<path transform="translate(' + x + ' ' + y + ') scale(' + (size / (modules.length + 4))
    + ')" shape-rendering="crispEdges" d="' + path + '"/>';
}

export async function sheetSvg(capacity, fills = [], locale = 'en') {
  const t = translator(locale);
  const format = new Intl.NumberFormat(locale, { useGrouping: false });
  resources ??= Promise.all([load('./engine/layouts.json'), load('./engine/symbols.json')])
    .catch(error => { resources = undefined; throw error; });
  const [layouts, symbols] = await resources;
  const layout = layouts[templates[capacity]];
  const { width = 210, height, markers, rows, columns, offsets, option_width: optionWidth, option_height: optionHeight } = layout;
  const template = ['<svg xmlns="http://www.w3.org/2000/svg" width="' + width + 'mm" height="' + height
    + 'mm" viewBox="0 0 ' + width + ' ' + height + '" direction="' + (isRtl(locale) ? 'rtl' : 'ltr')
    + '" font-family="Vazir, Tahoma, Arial, sans-serif" fill="#141414">',
  '<title>' + escapeXml(t('gradeCount', { count: format.format(capacity) })) + '</title>',
  '<rect width="100%" height="100%" fill="white"/>'];
  for (const [x, y] of markers) template.push(square(x, y, 6));
  for (let row = 0; row <= rows; row += layout.control_step) {
    for (const x of layout.controls) template.push(square(x, layout.row_start + (row - .5) * layout.step, 2));
  }
  template.push(barcode(layout, symbols[capacity]));
  const fieldsX = capacity === 90 ? 35 : 52;
  const textWidth = capacity === 90 ? 44 : 66;
  const detail = (label, y, size) => text(label, fieldsX, y, Math.min(size, textWidth / (label.length * .65)));
  template.push(detail(t('sheetHeading'), 18, 3.2));
  template.push(detail(fills.length ? t('sample') : t('student'), 24, 2.7));
  template.push(detail('........................', 29, 2.55));
  template.push(detail(t('sheetExam') + ' ........................', 35, 2.6));
  template.push(detail(t('sheetInstruction'), 41, 2.6));
  for (const column of columns) {
    for (const [index, offset] of offsets.entries()) {
      template.push(text(format.format(index + 1), column + offset, layout.row_start - 4.4, 2.75));
    }
  }
  const numberOffset = offsets[0] - optionWidth / 2 - 1.6;
  for (let index = 0; index < capacity; index += 1) {
    const column = columns[Math.floor(index / rows)];
    const y = layout.row_start + (index % rows) * layout.step;
    template.push(text(format.format(index + 1), column + numberOffset, y + 1, 2.85, true));
    for (const [option, offset] of offsets.entries()) {
      const filled = fills[index] === option + 1 || (fills[index] === 'M' && (option === 0 || option === 2));
      template.push('<rect x="' + (column + offset - optionWidth / 2) + '" y="' + (y - optionHeight / 2)
        + '" width="' + optionWidth + '" height="' + optionHeight + '" rx=".8" fill="' + (filled ? '#101010' : 'white')
        + '" stroke="#141414" stroke-width=".23"/>');
    }
  }
  template.push('</svg>');
  return template.join('');
}

export async function demoImage(locale = 'en') {
  const image = new Image();
  const url = URL.createObjectURL(new Blob([await sheetSvg(90, [1, 3, 0, 'M', 1, 2], locale)], { type: 'image/svg+xml' }));
  try {
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 1299;
    canvas.height = 1837;
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('demo_image_unavailable');
    return new File([blob], translator(locale)('demoFile'), { type: 'image/png' });
  } finally {
    URL.revokeObjectURL(url);
  }
}
