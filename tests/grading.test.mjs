import assert from 'node:assert/strict';
import test from 'node:test';
import { grade, parseAnswers, parseKey, reportCsv } from '../grading.mjs';

test('accepts Persian, Arabic and Latin digits with separators and deleted questions', () => {
  assert.deepEqual(parseKey('۱، ٢;3 | -\n۴'), [1, 2, 3, null, 4]);
  assert.deepEqual(parseAnswers('۱،٠ ۳ m ۴', 5), [1, 0, 3, 'M', 4]);
  assert.throws(() => parseKey('----'));
  assert.throws(() => parseKey('1'.repeat(161)));
  assert.throws(() => parseAnswers('1 2', 4));
});

test('grades multi-marks as wrong, ignores removed questions and permits a negative percentage', () => {
  const key = [1, 2, 3, null];
  assert.deepEqual(grade(key, [1, 'M', 0, 4, 1], true),
    { correct: 1, wrong: 1, blank: 1, total: 3, percentage: 200 / 9 });
  assert.equal(grade(key, [4, 4, 4, 0], true).percentage, -100 / 3);
  assert.equal(grade(key, [4, 4, 4, 0], false).percentage, 0);
  assert.equal(grade(key, [1, 2], true), null);
});

test('exports UTF-8 CSV and quotes user-controlled data safely for spreadsheets', () => {
  const csv = reportCsv([{ student: '  =1+1', source: 'scan "A",1.png',
    score: { correct: 0, wrong: 1, blank: 0, total: 1, percentage: -100 / 3 } }]);
  assert.equal(csv[0], '\uFEFF');
  assert.ok(csv.includes("\"'  =1+1\",\"scan \"\"A\"\",1.png\""));
  assert.ok(csv.endsWith('"-33.33"\r\n'));
});
