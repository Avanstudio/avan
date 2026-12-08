import { grade, parseAnswers, parseKey, reportCsv } from './grading.mjs';
import { ScanWorker, scanFile } from './scanner.mjs';
import { demoImage, sheetSvg } from './sheets.mjs';

const byId = id => document.getElementById(id);
const fa = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2, useGrouping: false });
const display = number => fa.format(number);
const worker = new ScanWorker();
const rows = [];
let currentKey = null;
let reading;
let editing;
let demoFixture;

function message(element, value) {
  element.textContent = value;
  element.hidden = !value;
}

function updateKey() {
  const field = byId('key');
  currentKey = null;
  try {
    if (field.value.trim()) currentKey = parseKey(field.value);
    field.removeAttribute('aria-invalid');
    message(byId('key-error'), '');
  } catch (error) {
    field.setAttribute('aria-invalid', 'true');
    message(byId('key-error'), error.message);
  }
  render();
}

function requireKey() {
  if (currentKey) return true;
  message(byId('key-error'), byId('key-error').textContent || 'ابتدا کلید آزمون را وارد کنید.');
  byId('key').setAttribute('aria-invalid', 'true');
  byId('key').focus();
  return false;
}

function state(row) {
  if (!row.answers.length) return ['failed', row.failure || 'خوانده نشد'];
  if (!currentKey) return ['pending', 'در انتظار کلید'];
  if (row.answers.length < currentKey.length || (row.manual && row.answers.length !== currentKey.length)) {
    return ['pending', 'تعداد سؤال ناسازگار'];
  }
  if (row.reviewedCount !== currentKey.length && needsReview(row, currentKey.length)) {
    return ['pending', 'نیاز به بازبینی'];
  }
  return ['ready', 'آماده'];
}

function needsReview(row, count) {
  return row.issues.some(issue => issue.question <= count)
    || row.answers.slice(count).some(answer => answer !== 0)
    || row.answers.slice(0, count).every(answer => answer === 0);
}

function addCell(row, value) {
  const cell = row.insertCell();
  cell.textContent = value;
  return cell;
}

function resultsForExport() {
  return rows.filter(row => state(row)[0] === 'ready').map(row => ({
    student: row.student, source: row.source, score: grade(currentKey, row.answers, byId('negative').checked),
  }));
}

function render() {
  const target = byId('results');
  target.replaceChildren();
  let ready = 0;
  for (const [index, row] of rows.entries()) {
    const [status, description] = state(row);
    const summary = status === 'ready' ? grade(currentKey, row.answers, byId('negative').checked) : null;
    ready += Number(Boolean(summary));
    const tr = target.insertRow();
    addCell(tr, row.student || row.source).dir = 'auto';
    const badge = document.createElement('span');
    badge.className = 'state ' + status;
    badge.textContent = description;
    addCell(tr, '').append(badge);
    for (const field of ['correct', 'wrong', 'blank', 'percentage']) {
      addCell(tr, summary ? display(summary[field]) + (field === 'percentage' ? '٪' : '') : '—');
    }
    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'button quiet';
    action.textContent = 'باز کردن';
    action.setAttribute('aria-label', 'بازبینی پاسخ‌برگ ' + display(index + 1));
    action.addEventListener('click', () => { if (requireKey()) openReview(row); });
    addCell(tr, '').append(action);
  }
  byId('result-table').hidden = !rows.length;
  byId('summary').textContent = rows.length
    ? display(ready) + ' پاسخ‌برگ آماده از ' + display(rows.length) + ' مورد'
    : 'پس از خواندن یا ورود دستی، نتیجه اینجا نمایش داده می‌شود.';
  byId('reset').disabled = !rows.length || Boolean(reading);
  byId('export').disabled = !ready;
}

function openReview(row) {
  editing = row;
  byId('review-title').textContent = row ? 'بازبینی پاسخ‌برگ' : 'ورود دستی پاسخ‌برگ';
  byId('review-source').textContent = row?.source || 'تعداد سؤال‌های کلید: ' + display(currentKey.length);
  byId('student').value = row?.student ?? '';
  byId('answers').value = row?.answers.slice(0, currentKey.length).map(value =>
    typeof value === 'number' ? display(value) : value
  ).join(' ') ?? '';
  byId('preview').hidden = !row?.preview;
  if (row?.preview) byId('preview-image').src = row.preview;
  else byId('preview-image').removeAttribute('src');
  const issues = row?.issues.filter(issue => issue.question <= currentKey.length) ?? [];
  const attention = row?.answers.length >= currentKey.length
    && needsReview(row, currentKey.length) && row.reviewedCount !== currentKey.length;
  const notices = [];
  if (issues.length) notices.push('علامت‌های نیازمند بازبینی در سؤال‌های ' + issues.map(issue => display(issue.question)).join('، '));
  if (row?.answers.slice(currentKey.length).some(answer => answer !== 0)) notices.push('بیرون از محدودهٔ کلید هم گزینه علامت خورده است. تعداد سؤال‌های آزمون را بررسی کنید.');
  if (row?.answers.length && row.answers.slice(0, currentKey.length).every(answer => answer === 0)) notices.push('تمام پاسخ‌های این برگه سفید خوانده شده‌اند.');
  if (row && !row.answers.length) notices.push('می‌توانید پاسخ‌ها را از روی اسکن یا برگهٔ اصلی دستی وارد کنید.');
  message(byId('review-issues'), notices.join(' '));
  message(byId('answers-error'), '');
  byId('ack').checked = false;
  byId('ack-wrap').hidden = !attention;
  byId('review').showModal();
  byId('student').focus();
}

function saveReview(event) {
  if (event.submitter?.value !== 'save') return;
  event.preventDefault();
  try {
    const answers = parseAnswers(byId('answers').value, currentKey.length);
    if (!byId('ack-wrap').hidden && !byId('ack').checked) {
      byId('ack').focus();
      throw new Error('پس از بررسی برگه، تأیید بازبینی را انتخاب کنید.');
    }
    const row = editing || { source: 'ورود دستی ' + display(rows.length + 1), issues: [] };
    if (row.answers?.length > answers.length && !row.manual) {
      row.answers.splice(0, answers.length, ...answers);
    } else {
      row.answers = answers;
      row.manual = true;
    }
    row.student = byId('student').value.trim();
    row.reviewedCount = currentKey.length;
    if (!editing) rows.push(row);
    byId('review').close();
    render();
  } catch (error) {
    message(byId('answers-error'), error.message);
  }
}

function appendScans(file, page, entries) {
  for (const [slot, detected] of entries.entries()) {
    const suffix = entries.length === 2 ? '، برگهٔ ' + display(slot + 1) : '';
    const source = file.name + ' · صفحهٔ ' + display(page) + suffix;
    const preview = detected.preview
      ? URL.createObjectURL(new Blob([detected.preview], { type: 'image/jpeg' })) : '';
    rows.push({ source, student: '', preview, answers: detected.answers || [], issues: detected.issues || [] });
  }
}

function setReading(value) {
  for (const id of ['scan', 'demo', 'files', 'key', 'manual']) byId(id).disabled = value;
  byId('cancel').hidden = !value;
}

async function readFiles(files) {
  if (reading || !requireKey()) return;
  if (!files.length) {
    message(byId('activity'), 'ابتدا فایل‌های پاسخ‌برگ را انتخاب کنید.');
    byId('files').focus();
    return;
  }
  const start = rows.length;
  reading = new AbortController();
  const { signal } = reading;
  setReading(true);
  render();
  try {
    for (const file of files) {
      signal.throwIfAborted();
      const progress = (page, total) => message(byId('activity'), 'در حال خواندن ' + file.name + ' · صفحهٔ ' + display(page) + ' از ' + display(total));
      message(byId('activity'), 'در حال آماده‌سازی موتور و خواندن ' + file.name + '…');
      try {
        for await (const { page, rows: entries } of scanFile(file, worker, signal, progress)) {
          appendScans(file, page, entries);
          render();
        }
      } catch (error) {
        signal.throwIfAborted();
        rows.push({ source: file.name, student: '', answers: [], issues: [], failure: error.message });
        render();
      }
    }
    message(byId('activity'), display(rows.length - start) + ' مورد به نتایج اضافه شد.');
  } catch (error) {
    message(byId('activity'), signal.aborted ? 'خواندن متوقف شد. نتایج خوانده‌شده در جدول هستند.' : error.message);
  } finally {
    reading = null;
    setReading(false);
    render();
  }
}

function exportResults() {
  const url = URL.createObjectURL(new Blob([reportCsv(resultsForExport())], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'ashna-exam-results.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function resetResults() {
  for (const row of rows) if (row.preview) URL.revokeObjectURL(row.preview);
  rows.length = 0;
  message(byId('activity'), '');
  render();
}

async function runDemo() {
  if (reading) return;
  if (rows.length || byId('key').value.trim()) {
    window.open(new URL('./?demo=1', location.href), '_blank', 'noopener');
    return;
  }
  byId('demo').disabled = true;
  try {
    demoFixture ??= await demoImage();
    if (rows.length || byId('key').value.trim()) {
      message(byId('activity'), 'کلید فعلی حفظ شد. برای آزمودن نمونه، دوباره دکمهٔ نمونه را بزنید.');
      return;
    }
    byId('key').value = '۱ ۲ ۳ ۴ ۱ ۲';
    updateKey();
    await readFiles([demoFixture]);
  } catch {
    message(byId('activity'), 'ساخت پاسخ‌برگ نمونه ممکن نشد.');
  } finally {
    byId('demo').disabled = false;
  }
}

async function printMode(capacity) {
  document.querySelector('.workspace').hidden = true;
  document.querySelector('.masthead').hidden = true;
  byId('print-workspace').hidden = false;
  byId('paper').classList.toggle('compact', capacity === 90);
  try {
    byId('paper').innerHTML = await sheetSvg(capacity);
    byId('print').disabled = false;
    byId('print').addEventListener('click', () => window.print());
  } catch {
    byId('paper').textContent = 'بارگیری قالب ممکن نشد. صفحه را دوباره بارگیری کنید.';
  }
}

const query = new URLSearchParams(location.search);
const capacity = Number(query.get('print'));
if (capacity === 90 || capacity === 160) {
  printMode(capacity);
} else {
  byId('key').addEventListener('input', updateKey);
  byId('negative').addEventListener('change', render);
  byId('scan').addEventListener('click', () => readFiles(Array.from(byId('files').files)));
  byId('manual').addEventListener('click', () => { if (requireKey()) openReview(null); });
  byId('review').setAttribute('aria-labelledby', 'review-title');
  byId('review-form').addEventListener('submit', saveReview);
  byId('cancel').addEventListener('click', () => reading?.abort());
  byId('demo').addEventListener('click', runDemo);
  byId('export').addEventListener('click', exportResults);
  byId('reset').addEventListener('click', resetResults);
  updateKey();
  if (query.get('demo') === '1') runDemo();
}
