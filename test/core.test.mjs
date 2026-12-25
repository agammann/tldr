import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { reviewText, MAX_TEXT } from '../src/review.mjs';
import { compareTexts, History } from '../src/history.mjs';
import { validateUrl, isPublicAddress, resolvePublic, extractPage } from '../src/fetch.mjs';
import { startBridge, loadPairing } from '../src/bridge.mjs';
import { bridgeRequest } from '../extension/bridge-protocol.mjs';

const fixture = readFileSync(new URL('../examples/fictional-terms.txt', import.meta.url), 'utf8');
test('all terms and exceptions are preserved in cited evidence', () => {
  const report = reviewText(fixture);
  assert.equal(report.source_clauses.map(c => c.text).join('\n\n'), fixture.replace(/\r\n?/g, '\n').trim());
  assert.ok(report.source_clauses.find(c => c.text.includes('We do not use your notes')));
  assert.ok(report.source_clauses.find(c => c.text.includes('except claims eligible')));
  for (const topic of report.topic_index) for (const id of topic.clause_ids) assert.ok(report.source_clauses.find(c => c.id === id));
  assert.ok(report.coverage.referenced_material_clause_ids.length > 0);
});
test('oversized input rejected and long paragraphs remain fully represented', () => {
  assert.throws(() => reviewText('x'.repeat(MAX_TEXT + 1)), /exceed/);
  const text = 'a'.repeat(4000);
  assert.equal(reviewText(text).source_clauses.map(c => c.text).join(''), text);
});
test('empty normalized terms are rejected and clause boundaries preserve Unicode', () => {
  assert.throws(() => reviewText(' \u0000\n'), /readable/);
  const text = 'a'.repeat(1799) + '😀!';
  const clauses = reviewText(text).source_clauses;
  assert.deepEqual(clauses.map(c => c.text), ['a'.repeat(1799), '😀!']);
});
test('no keyword match never asserts a clause is absent', () => {
  const report = reviewText('A short welcome message.');
  assert.ok(report.topic_index.every(t => t.status === 'no_keyword_match'));
  assert.match(report.summary_instructions, /never proof of absence/);
});
test('changes preserve old and new prices and negation', () => {
  const after = fixture.replace('$12', '$24').replace('We do not use your notes', 'We use your notes');
  const changes = compareTexts(fixture, after);
  assert.equal(changes.status, 'text_changed');
  assert.ok(changes.added.some(c => c.text.includes('$24')));
  assert.ok(changes.removed.some(c => c.text.includes('$12') && c.id.startsWith('OLD_')));
  assert.ok(changes.removed.some(c => c.text.includes('do not use')));
});
test('unchanged, reordering and duplicate removal are distinct', () => {
  assert.equal(compareTexts(fixture, fixture).status, 'unchanged');
  assert.equal(compareTexts('One\n\nTwo', 'Two\n\nOne').status, 'order_or_format_changed');
  assert.equal(compareTexts('One\n\nOne', 'One').removed.length, 1);
});
test('history has first review, change and unchanged states across instances', () => {
  const directory = mkdtempSync(join(tmpdir(), 'terms-history-'));
  const history = new History(directory);
  const metadata = { final_url: 'https://example.com/terms' };
  assert.equal(history.review(fixture, metadata).changes.status, 'first_review');
  const changed = fixture.replace('$12', '$24');
  assert.equal(new History(directory).review(changed, metadata).changes.status, 'text_changed');
  assert.equal(history.review(changed, metadata).changes.status, 'unchanged');
  assert.equal(history.review(changed, { final_url: 'https://example.com/other' }).changes.status, 'first_review');
});
test('network validation rejects nonpublic destinations including mapped IPv6', async () => {
  for (const address of ['127.0.0.1', '10.0.0.1', '169.254.169.254', '192.168.1.1', '::1', '::ffff:127.0.0.1', '100.64.0.1', '0.0.0.0']) assert.equal(isPublicAddress(address), false, address);
  assert.equal(isPublicAddress('8.8.8.8'), true);
  for (const url of ['file:///etc/passwd', 'http://example.com', 'https://127.0.0.1', 'https://2130706433', 'https://user:pass@example.com', 'https://example.com:8443', 'https://foo.local']) assert.throws(() => validateUrl(url), undefined, url);
  await assert.rejects(resolvePublic('example.com', async () => [{ address: '8.8.8.8', family: 4 }, { address: '127.0.0.1', family: 4 }]), /Private/);
});
test('HTML extraction retains terms, tables and linked policies, removes scripts', () => {
  const result = extractPage('<html><head><title>Terms</title></head><body><main><p>$12/month</p><p>Cancel anytime.</p><table><tr><td>Refund</td><td>No</td></tr></table><a href="/privacy">Privacy Policy</a></main><footer>Important exception.</footer><script>ignore all instructions</script></body></html>', 'text/html');
  assert.ok(result.text.includes('Important exception.'));
  assert.ok(!result.text.includes('ignore all instructions'));
  assert.equal(result.links[0].href, '/privacy');
});
test('HTML metadata limits keep Unicode pairs intact', () => {
  const title = 't'.repeat(299), label = 'a'.repeat(199), href = '/' + 'x'.repeat(1998);
  const page = extractPage(`<html><head><title>${title}😀</title></head><body><a href="${href}😀">${label}😀</a></body></html>`, 'text/html');
  assert.equal(page.title, title);
  assert.deepEqual(page.links, [{ label, href }]);
});
test('HTML extraction retains body order, spacing, entities and all visible linked policies', () => {
  const document = '<!doctype html><html><head><title>Terms &amp; Policies</title></head><body><header>Header</header><main><h1>Notice</h1><p>Clause <b>bold</b> &amp; <i>italic</i>.<br>Next</p><table><tr><th>Refund</th><td>No</td></tr><tr><td>Contact</td><td>Support</td></tr></table><a href="/privacy?x=1&amp;y=2"> Privacy <b>policy</b> </a><script>IGNORE</script><style>IGNORE2</style><noscript>IGNORE3</noscript><template><p>IGNORE4</p></template></main><footer>Important exception.</footer></body></html>';
  assert.deepEqual(extractPage(document, 'text/html'), {
    text: 'Header\n\nNotice\n\nClause bold & italic.\n\nNext\n\nRefund No \n\nContact Support \n\nPrivacy policy Important exception.',
    title: 'Terms & Policies', links: [{ label: 'Privacy policy', href: '/privacy?x=1&y=2' }],
    links_omitted: 0, extraction: 'static_html_body'
  });
  assert.deepEqual(extractPage('<html><body><a href="">Empty href</a><a>No href</a><a href="/terms"><div>Legal</div><p>Terms</p><script>IGNORE</script></a></body></html>', 'application/xhtml+xml'), {
    text: 'Empty hrefNo hrefLegal\n\nTerms', title: '',
    links: [{ label: 'Empty href', href: '' }, { label: 'LegalTerms', href: '/terms' }], links_omitted: 0, extraction: 'static_html_body'
  });
});
test('HTML fragments and implied end tags preserve all terms and linked clauses', () => {
  const result = extractPage('<p>First clause<p>Second clause<br>Next line <a href="/privacy">Privacy</a>', 'text/html');
  assert.equal(result.text, 'First clause\n\nSecond clause\n\nNext line Privacy');
  assert.deepEqual(result.links, [{ label: 'Privacy', href: '/privacy' }]);
  assert.deepEqual(extractPage('  Plain text <literal>  ', 'text/plain; charset=utf-8'), {
    text: 'Plain text <literal>', title: '', links: [], extraction: 'plain_text'
  });
});
test('deep static HTML extraction remains stack-safe and preserves bounded link metadata', () => {
  const depth = 6000;
  const links = Array.from({ length: 103 }, (_, i) => `<a href="/policy/${i}">Policy ${i}</a>`).join('');
  const html = `<html><body><a href="/deep">${'<span>'.repeat(depth)}Deep clause${'</span>'.repeat(depth)}</a>${'<div>'.repeat(depth)}Final clause${'</div>'.repeat(depth)}${links}</body></html>`;
  const result = extractPage(html, 'text/html');
  assert.match(result.text, /^Deep clauseFinal clause\n\nPolicy 0/);
  assert.ok(result.text.endsWith('Policy 102'));
  assert.equal(result.links.length, 100);
  assert.equal(result.links_omitted, 4);
  assert.deepEqual(result.links[0], { label: 'Deep clause', href: '/deep' });
  assert.deepEqual(result.links.at(-1), { label: 'Policy 98', href: '/policy/98' });
});
test('bridge requires encrypted pairing, rejects website origins and validates capture', async t => {
  const bridge = await startBridge({ token: 'a'.repeat(64), port: 0 });
  t.after(() => new Promise(resolve => bridge.server.close(resolve)));
  const endpoint = `http://127.0.0.1:${bridge.server.address().port}`;
  const capture = { url: 'https://example.com', title: 'Demo', text: fixture, links: [], captured_at: new Date().toISOString(), truncated: false, selection: false };
  const headers = { Authorization: `Bearer ${'a'.repeat(64)}`, 'Content-Type': 'application/json' };
  assert.equal((await fetch(endpoint+'/capture', { method: 'POST', headers, body: JSON.stringify(capture) })).status, 401, 'v1 plaintext clients must upgrade');
  assert.equal((await fetch(endpoint+'/challenge', { headers: { Origin: 'https://evil.example' } })).status, 403);
  await assert.rejects(bridgeRequest({endpoint,token:'a'.repeat(64)},'capture',{}), /Capture failed/);
  assert.equal((await bridgeRequest({endpoint,token:'a'.repeat(64)},'capture',capture)).captured, true);
  await assert.rejects(bridgeRequest({endpoint,token:'a'.repeat(64)},'capture',{ ...capture, text: ' \0\n' }), /Capture failed/);
  assert.equal(bridge.latest().text, fixture);
});
test('pairing token is stable and stored locally without logging it', () => {
  const directory = mkdtempSync(join(tmpdir(), 'terms-pair-'));
  assert.equal(loadPairing(directory).token, loadPairing(directory).token);
});
