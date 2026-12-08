function characters(text) {
  return [...text.normalize('NFKC').toUpperCase()
    .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[\s,،;؛|]+/g, '')];
}

export function parseKey(text) {
  const entries = characters(text);
  if (!entries.length || entries.length > 160 || !entries.every(item => /^[1-4-]$/.test(item))) {
    throw new Error('کلید باید ۱ تا ۱۶۰ پاسخ داشته باشد. برای هر سؤال از ۱ تا ۴ یا خط تیره استفاده کنید.');
  }
  if (entries.every(item => item === '-')) {
    throw new Error('دست‌کم یک سؤال باید گزینهٔ درست داشته باشد.');
  }
  return entries.map(item => item === '-' ? null : Number(item));
}

export function parseAnswers(text, count) {
  const entries = characters(text);
  if (entries.length !== count || !entries.every(item => /^[0-4M]$/.test(item))) {
    throw new Error('برای هر سؤال کلید، یک پاسخ از میان ۰ تا ۴ یا M وارد کنید.');
  }
  return entries.map(item => item === 'M' ? item : Number(item));
}

export function grade(key, answers, negative) {
  if (answers.length < key.length || !key.some(answer => answer !== null)) return null;
  let correct = 0;
  let wrong = 0;
  let blank = 0;
  for (const [index, expected] of key.entries()) {
    if (expected === null) continue;
    const answer = answers[index];
    if (answer === expected) correct += 1;
    else if (answer === 0) blank += 1;
    else wrong += 1;
  }
  const total = correct + wrong + blank;
  const percentage = 100 * (3 * correct - (negative ? wrong : 0)) / (3 * total);
  return { correct, wrong, blank, total, percentage };
}

function csvCell(value) {
  let text = String(value).replace(/\0/g, '');
  if (typeof value === 'string' && /^[\s\u200e\u200f\u061c]*[=+\-@\t\r\n]/u.test(text)) {
    text = "'" + text;
  }
  return '"' + text.replaceAll('"', '""') + '"';
}

export function reportCsv(entries) {
  return '\uFEFF' + [
    ['نام یا کد آزمون‌دهنده', 'پاسخ‌برگ', 'درست', 'غلط', 'سفید', 'تعداد سؤال محاسبه‌شده', 'درصد'],
    ...entries.map(({ student, source, score }) => [
      student, source, score.correct, score.wrong, score.blank, score.total,
      Number(score.percentage.toFixed(2)),
    ]),
  ].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
