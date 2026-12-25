import test from 'node:test';
import assert from 'node:assert/strict';
import { comparePractice, beforeSample, afterSample } from '../website/practice-compare.mjs';

test('fictional sample reports two changed clauses and one unchanged', () => {
  assert.deepEqual(comparePractice(beforeSample, afterSample).map(row => row.status), ['Unchanged','Changed','Changed']);
});
test('comparison is ID-based, preserves literal text and detects additions and removals', () => {
  assert.deepEqual(comparePractice('C0002 | old\nC0001 | same', 'C0003 | new\nC0001 | same').map(row => [row.id,row.status,row.before,row.after]),
    [['C0001','Unchanged','same','same'],['C0002','Removed','old',null],['C0003','Added',null,'new']]);
});
test('duplicates and malformed or empty samples fail instead of guessing clause identity', () => {
  assert.throws(() => comparePractice('C0001 | a\nC0001 | b', afterSample), /C0001 appears in Before on lines 1 and 2/);
  assert.throws(() => comparePractice(beforeSample, '\r\nC0001 | a\r\n\r\nC0001 | b'), /C0001 appears in After on lines 2 and 4/);
  assert.throws(() => comparePractice('not a numbered clause', afterSample), /Invalid clause format in Before on line 1\. Use one clause per line/);
  assert.throws(() => comparePractice('  ', afterSample), /1 to 24/);
});

test('malformed clause diagnostics identify the version and physical line', () => {
  assert.throws(() => comparePractice(beforeSample, '\r\nC0001 | First\r\n\r\nC0002 missing separator'), /Invalid clause format in After on line 4\. Use one clause per line/);
  assert.throws(() => comparePractice('C0001 | valid\n\nC0002 |', afterSample), /Invalid clause format in Before on line 3\./);
  assert.equal(comparePractice(beforeSample, 'C0001 | <fictional> & example')[0].after, '<fictional> & example');
});
