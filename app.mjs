import { grade, parseAnswers, parseKey, reportCsv } from './grading.mjs?v=2';
import { ScanWorker, scanFile } from './scanner.mjs?v=3';
import { demoImage, sheetSvg } from './sheets.mjs?v=2';
import { isRtl, languages, locales, translator } from './i18n.mjs?v=2';

const byId = id => document.getElementById(id);
const languageFromUrl = new URLSearchParams(location.search).get('lang');
let language = Object.hasOwn(languages, languageFromUrl) ? languageFromUrl : 'en';
let t;
let numbers;
let percentages;
const display = number => numbers.format(number);
const worker = new ScanWorker();
const rows = [];
let currentKey = null;
let reading;
let editing;
let activity;

function message(element, value) {
  element.textContent = value;
  element.hidden = !value;
}

function announce(key, parameters) {
  activity = key ? { key, parameters } : null;
  message(byId('activity'), key ? t(key, parameters) : '');
}

function errorKey(error) {
  return Object.hasOwn(locales.en, error.message) ? error.message : 'fileError';
}

function applyLanguage() {
  t = translator(language);
  numbers = new Intl.NumberFormat(language, { maximumFractionDigits: 2, useGrouping: false });
  percentages = new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 2 });
  document.documentElement.lang = language;
  document.documentElement.dir = isRtl(language) ? 'rtl' : 'ltr';
  document.title = t('title');
  for (const element of document.querySelectorAll('[data-i18n]')) element.textContent = t(element.dataset.i18n);
  byId('home-link').setAttribute('aria-label', t('home'));
  byId('result-table').setAttribute('aria-label', t('table'));
  byId('preview-image').alt = t('preview');
  byId('key').placeholder = t('keyExample');
  const suffix = language === 'en' ? '' : '?lang=' + language;
  byId('home-link').href = './' + suffix;
  byId('back-link').href = './' + suffix;
  for (const link of document.querySelectorAll('[data-capacity]')) {
    link.href = './?print=' + link.dataset.capacity + '&lang=' + language;
  }
  if (activity) announce(activity.key, activity.parameters);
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
    message(byId('key-error'), t(errorKey(error)));
  }
  render();
}

function requireKey() {
  if (currentKey) return true;
  message(byId('key-error'), byId('key-error').textContent || t('requireKey'));
  byId('key').setAttribute('aria-invalid', 'true');
  byId('key').focus();
  return false;
}

function state(row) {
  if (!row.answers.length) return ['failed', row.failure || 'unreadable'];
  if (!currentKey) return ['pending', 'waitingKey'];
  if (row.answers.length < currentKey.length || (row.manual && row.answers.length !== currentKey.length)) {
    return ['pending', 'countMismatch'];
  }
  if (row.reviewedCount !== currentKey.length && needsReview(row, currentKey.length)) {
    return ['pending', 'needsReview'];
  }
  return ['ready', 'ready'];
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

function sourceLabel(row) {
  if (row.number) return t('manualRow', { number: display(row.number) });
  if (!row.page) return row.file;
  const base = row.file + ' · ' + t('page', { page: display(row.page) });
  return row.slot ? base + ' · ' + t('slot', { slot: display(row.slot) }) : base;
}

function resultsForExport() {
  return rows.filter(row => state(row)[0] === 'ready').map(row => ({
    student: row.student, source: sourceLabel(row), score: grade(currentKey, row.answers, byId('negative').checked),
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
    addCell(tr, row.student || sourceLabel(row)).dir = 'auto';
    const badge = document.createElement('span');
    badge.className = 'state ' + status;
    badge.textContent = t(description);
    addCell(tr, '').append(badge);
    for (const field of ['correct', 'wrong', 'blank', 'percentage']) {
      const value = field === 'percentage' ? percentages.format((summary?.[field] ?? 0) / 100) : display(summary?.[field] ?? 0);
      addCell(tr, summary ? value : '—');
    }
    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'button quiet';
    action.textContent = t('open');
    action.setAttribute('aria-label', t('reviewRow', { number: display(index + 1) }));
    action.addEventListener('click', () => { if (requireKey()) openReview(row); });
    addCell(tr, '').append(action);
  }
  byId('result-table').hidden = !rows.length;
  byId('summary').textContent = rows.length
    ? t('summary', { ready: display(ready), total: display(rows.length) })
    : t('empty');
  byId('reset').disabled = !rows.length || Boolean(reading);
  byId('export').disabled = !ready;
}

function openReview(row) {
  editing = row;
  byId('review-title').textContent = t(row ? 'reviewTitle' : 'manual');
  byId('review-source').textContent = row ? sourceLabel(row) : t('questionCount', { count: display(currentKey.length) });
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
  if (issues.length) {
    const questions = new Intl.ListFormat(language).format(issues.map(issue => display(issue.question)));
    notices.push(t('markedQuestions', { questions }));
  }
  if (row?.answers.slice(currentKey.length).some(answer => answer !== 0)) notices.push(t('extraMarks'));
  if (row?.answers.length && row.answers.slice(0, currentKey.length).every(answer => answer === 0)) notices.push(t('allBlank'));
  if (row && !row.answers.length) notices.push(t('manualRecovery'));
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
      throw new Error('reviewFirst');
    }
    const row = editing || { number: rows.length + 1, issues: [] };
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
    message(byId('answers-error'), t(errorKey(error)));
  }
}

function appendScans(file, page, entries) {
  for (const [slot, detected] of entries.entries()) {
    const preview = detected.preview
      ? URL.createObjectURL(new Blob([detected.preview], { type: 'image/jpeg' })) : '';
    rows.push({ file: file.name, page, slot: entries.length > 1 ? slot + 1 : 0,
      student: '', preview, answers: detected.answers || [], issues: detected.issues || [] });
  }
}

function setReading(value) {
  for (const id of ['scan', 'demo', 'files', 'key', 'manual', 'language']) byId(id).disabled = value;
  byId('cancel').hidden = !value;
}

async function readFiles(files) {
  if (reading || !requireKey()) return;
  if (!files.length) {
    announce('selectFiles');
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
      const progress = (page, total) => announce('readingPage', { file: file.name, page: display(page), total: display(total) });
      announce('loadingScanner', { file: file.name });
      try {
        for await (const { page, rows: entries } of scanFile(file, worker, signal, progress)) {
          appendScans(file, page, entries);
          render();
        }
      } catch (error) {
        signal.throwIfAborted();
        rows.push({ file: file.name, student: '', answers: [], issues: [], failure: errorKey(error) });
        render();
      }
    }
    announce('added', { count: display(rows.length - start) });
  } catch (error) {
    announce(signal.aborted ? 'stopped' : errorKey(error));
  } finally {
    reading = null;
    setReading(false);
    render();
  }
}

function exportResults() {
  const url = URL.createObjectURL(new Blob([reportCsv(resultsForExport(), t)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'avan-exam-results.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function resetResults() {
  for (const row of rows) if (row.preview) URL.revokeObjectURL(row.preview);
  rows.length = 0;
  announce('');
  render();
}

async function runDemo() {
  if (reading) return;
  if (rows.length || byId('key').value.trim()) {
    window.open(new URL('./?demo=1&lang=' + language, location.href), '_blank', 'noopener');
    return;
  }
  byId('demo').disabled = true;
  try {
    const fixture = await demoImage(language);
    if (rows.length || byId('key').value.trim()) {
      announce('demoPreserved');
      return;
    }
    byId('key').value = t('keyExample');
    updateKey();
    await readFiles([fixture]);
  } catch {
    announce('demoError');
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
    byId('paper').innerHTML = await sheetSvg(capacity, [], language);
    byId('print').disabled = false;
    byId('print').addEventListener('click', () => window.print());
  } catch {
    byId('paper').textContent = t('templateError');
  }
}

const query = new URLSearchParams(location.search);
const capacity = Number(query.get('print'));
for (const [code, label] of Object.entries(languages)) {
  const option = new Option(label, code, false, code === language);
  option.lang = code;
  byId('language').append(option);
}
applyLanguage();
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
  byId('language').addEventListener('change', event => {
    language = event.target.value;
    const url = new URL(location.href);
    url.searchParams.delete('demo');
    if (language === 'en') url.searchParams.delete('lang');
    else url.searchParams.set('lang', language);
    history.replaceState(null, '', url);
    applyLanguage();
    updateKey();
  });
  updateKey();
  if (query.get('demo') === '1') runDemo();
}
