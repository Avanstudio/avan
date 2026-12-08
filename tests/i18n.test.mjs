import assert from 'node:assert/strict';
import test from 'node:test';
import { isRtl, languages, locales, translator } from '../i18n.mjs';
import { reportCsv } from '../grading.mjs';

test('all ten locales provide every message and preserve its placeholders', () => {
  const placeholders = message => (message.match(/\{\w+\}/g) ?? []).sort();
  assert.equal(Object.keys(languages).length, 10);
  for (const [language, messages] of Object.entries(locales)) {
    for (const [key, english] of Object.entries(locales.en)) {
      assert.equal(typeof messages[key], 'string', language + ': ' + key);
      assert.deepEqual(placeholders(messages[key]), placeholders(english), language + ': ' + key);
    }
  }
  assert.equal(translator()('title'), 'Avan Exam Grader');
  assert.equal(translator('fa')('title'), 'سامانه تصحیح آزمون آوان');
  assert.equal(isRtl('fa'), true);
  assert.equal(isRtl('ar'), true);
  assert.equal(isRtl('en'), false);
  assert.match(reportCsv([], translator('es')), /Aciertos/);
});
