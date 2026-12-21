import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { MAX_TEXT } from '../src/review.mjs';
import { History } from '../src/history.mjs';

test('the newest review survives retention when the clock moves back', t => {
  const directory = mkdtempSync(join(tmpdir(), 'tldr-clock-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  t.mock.timers.enable({ apis: ['Date'], now: 60000 });
  const history = new History(directory);
  const page = i => ({ final_url: `https://example.invalid/${i}`, extraction: 'plain_text' });
  for (let i = 0; i < 30; i++) history.review('Original.', page(i));
  t.mock.timers.setTime(0);
  history.review('New terms.', page(30));
  const reopened = new History(directory);
  assert.equal(reopened.review('Revised.', page(30)).changes.status, 'text_changed');
  assert.equal(reopened.review('Original.', page(0)).changes.status, 'first_review');
});

test('malformed saved history stays intact and restoring the backup restores exact comparison', () => {
  const directory = mkdtempSync(join(tmpdir(), 'tldr-history-recovery-'));
  try {
    const history = new History(directory), file = join(directory, 'history.json');
    const metadata = { final_url: 'https://example.com/terms', extraction: 'rendered_page_text' };
    const before = 'You pay $12 monthly.\n\nCancel at any time. Refunds are unavailable except where law requires them.';
    history.review(before, metadata);
    const backup = readFileSync(file);
    for (const invalid of ['{bad', 'null', '[]', '"edited"', '{"not-a-baseline":{"text":"edited"}}']) {
      writeFileSync(file, invalid);
      assert.throws(() => history.review(before.replace('$12', '$24'), metadata), /Saved history could not be read.*Preserve/);
      assert.equal(readFileSync(file, 'utf8'), invalid);
    }
    writeFileSync(file, backup);
    assert.equal(new History(directory).review(before, metadata).changes.status, 'unchanged');
    const changes = history.review(before.replace('$12', '$24'), metadata).changes;
    assert.deepEqual(changes.removed.map(c => c.text), ['You pay $12 monthly.']);
    assert.deepEqual(changes.added.map(c => c.text), ['You pay $24 monthly.']);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('a legacy NUL-only baseline compares as empty and advances only on readable input', () => {
  const directory = mkdtempSync(join(tmpdir(), 'tldr-legacy-history-'));
  try {
    const history = new History(directory), file = join(directory, 'history.json');
    const metadata = { final_url: 'https://example.invalid/terms', extraction: 'plain_text' };
    const current = 'Fee due monthly.\n\nCancel anytime.\n\nCancel anytime.';
    history.review('Original text.', metadata);
    const records = JSON.parse(readFileSync(file, 'utf8'));
    const [baseline] = Object.values(records);

    baseline.text = '\0'.repeat(MAX_TEXT + 1);
    writeFileSync(file, JSON.stringify(records));
    assert.throws(() => history.review(current, metadata), /Terms exceed/);
    assert.equal(readFileSync(file, 'utf8'), JSON.stringify(records));

    for (const legacy of ['\0'.repeat(120), ' \0\r\n\0\t']) {
      baseline.text = legacy;
      writeFileSync(file, JSON.stringify(records));
      assert.throws(() => history.review(legacy, metadata), /readable/);
      assert.equal(readFileSync(file, 'utf8'), JSON.stringify(records));

      const { changes, source_clauses } = history.review(current, metadata);
      assert.equal(changes.status, 'text_changed');
      assert.equal(changes.baseline_saved_at, baseline.saved_at);
      assert.equal(changes.baseline_url, metadata.final_url);
      assert.deepEqual(changes.added, source_clauses);
      assert.deepEqual(changes.removed, []);
      assert.match(changes.interpretation, /no readable text/i);
      assert.equal(new History(directory).review(current, metadata).changes.status, 'unchanged');
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
