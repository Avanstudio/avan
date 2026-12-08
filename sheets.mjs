const format = new Intl.NumberFormat('fa-IR', { useGrouping: false });
const templates = { 90: 'AS-A5P-90-v4', 160: 'AS-A4-160-v2' };
let resources;

async function load(path) {
  const response = await fetch(new URL(path, import.meta.url));
  if (!response.ok) throw new Error('sheet_template_unavailable');
  return response.json();
}

function text(value, x, y, size, anchor = 'middle') {
  return '<text x="' + x + '" y="' + y + '" font-size="' + size + '" text-anchor="' + anchor + '">' + value + '</text>';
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

export async function sheetSvg(capacity, fills = []) {
  resources ??= Promise.all([load('./engine/layouts.json'), load('./engine/symbols.json')])
    .catch(error => { resources = undefined; throw error; });
  const [layouts, symbols] = await resources;
  const layout = layouts[templates[capacity]];
  const { width = 210, height, markers, rows, columns, offsets } = layout;
  const template = ['<svg xmlns="http://www.w3.org/2000/svg" width="' + width + 'mm" height="' + height
    + 'mm" viewBox="0 0 ' + width + ' ' + height + '" font-family="Tahoma, Arial, sans-serif" fill="#141414">',
  '<title>پاسخ‌برگ ' + format.format(capacity) + ' سؤالی آشنا</title>',
  '<rect width="100%" height="100%" fill="white"/>'];
  for (const [x, y] of markers) template.push(square(x, y, 6));
  for (let row = 0; row <= rows; row += layout.control_step) {
    for (const x of layout.controls) template.push(square(x, layout.row_start + (row - .5) * layout.step, 2));
  }
  template.push(barcode(layout, symbols[capacity]));
  const fieldsX = capacity === 90 ? 113 : 157;
  template.push(text('پاسخ‌برگ آزمون آشنا', fieldsX, 15, 3.35));
  template.push(text('نام یا کد: ' + (fills.length ? 'نمونه' : '........................'), fieldsX, 23, 3));
  template.push(text('آزمون: ........................', fieldsX, 30, 3));
  template.push(text('هر پاسخ را کامل پر کنید.', fieldsX, 37, 2.75));
  for (const column of columns) {
    for (const [index, offset] of offsets.entries()) {
      template.push(text(format.format(index + 1), column + offset, layout.row_start - 4.4, 2.75));
    }
  }
  for (let index = 0; index < capacity; index += 1) {
    const column = columns[Math.floor(index / rows)];
    const y = layout.row_start + (index % rows) * layout.step;
    template.push(text(format.format(index + 1), column + 5.7, y + 1, 2.85));
    for (const [option, offset] of offsets.entries()) {
      const width = layout.option_width;
      const height = layout.option_height;
      const filled = fills[index] === option + 1 || (fills[index] === 'M' && (option === 0 || option === 2));
      template.push('<rect x="' + (column + offset - width / 2) + '" y="' + (y - height / 2)
        + '" width="' + width + '" height="' + height + '" rx=".8" fill="' + (filled ? '#101010' : 'white')
        + '" stroke="#141414" stroke-width=".23"/>');
    }
  }
  template.push('</svg>');
  return template.join('');
}

export async function demoImage() {
  const image = new Image();
  const url = URL.createObjectURL(new Blob([await sheetSvg(90, [1, 3, 0, 'M', 1, 2])], { type: 'image/svg+xml' }));
  try {
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 1299;
    canvas.height = 1837;
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('demo_image_unavailable');
    return new File([blob], 'نمونهٔ پاسخ‌برگ.png', { type: 'image/png' });
  } finally {
    URL.revokeObjectURL(url);
  }
}
