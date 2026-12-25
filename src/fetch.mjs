import https from 'node:https';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import { parse } from 'parse5';
import { MAX_TEXT } from './review.mjs';

export const MAX_BYTES = 1024 * 1024;
export function isPublicAddress(address) {
  try { return ipaddr.process(address).range() === 'unicast'; } catch { return false; }
}
export function validateUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || (url.port && url.port !== '443') || url.username || url.password) throw new Error('Only public HTTPS URLs on port 443 without credentials are supported.');
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (!hostname.includes('.') || /(?:^|\.)(localhost|local|internal|test|invalid)$/i.test(hostname) || (isIP(hostname) && !isPublicAddress(hostname))) throw new Error('Private or reserved destinations are not allowed.');
  url.hash = '';
  return url;
}
export async function resolvePublic(hostname, resolver = lookup) {
  const records = await resolver(hostname, { all: true, verbatim: true });
  if (!records.length || records.some(r => !isPublicAddress(r.address))) throw new Error('Private or reserved destinations are not allowed.');
  return records[0];
}

function requestOnce(url, address, signal) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, {
      signal, agent: false,
      headers: { 'User-Agent': 'TermsTLDR/0.1', Accept: 'text/html,text/plain', 'Accept-Encoding': 'identity' },
      // Pin the validated DNS result. TLS still verifies the original hostname.
      lookup: (_hostname, options, callback) => options.all ? callback(null, [address]) : callback(null, address.address, address.family)
    }, response => {
      const status = response.statusCode ?? 0;
      if ([301, 302, 303, 307, 308].includes(status)) {
        response.resume();
        resolve({ redirect: response.headers.location });
        return;
      }
      if (status !== 200) { response.destroy(); reject(new Error(`Terms page returned HTTP ${status}. Paste the terms text instead.`)); return; }
      const type = (response.headers['content-type'] || '').toLowerCase();
      if (!/^(text\/html|text\/plain|application\/xhtml\+xml)(?:;|$)/.test(type)) { response.destroy(); reject(new Error('Only HTML and plain text pages are supported. Paste text from PDFs or other files.')); return; }
      if (response.headers['content-encoding'] && response.headers['content-encoding'] !== 'identity') { response.destroy(); reject(new Error('Compressed responses are not supported. Paste the terms text.')); return; }
      if (Number(response.headers['content-length']) > MAX_BYTES) { response.destroy(); reject(new Error('Terms page exceeds the 1 MiB download limit.')); return; }
      let bytes = 0;
      const chunks = [];
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > MAX_BYTES) response.destroy(new Error('Terms page exceeds the 1 MiB download limit.'));
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => resolve({ body: Buffer.concat(chunks).toString('utf8'), type }));
    });
    request.on('error', reject);
  });
}

const OMIT_TAGS = new Set(['script', 'style', 'noscript', 'template']);
const BLOCK_TAGS = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'nav', 'li', 'h1', 'h2', 'h3', 'h4', 'tr', 'br']);

// A static HTML tree is all we need. Walk it iteratively so deeply nested
// pages do not overflow text extraction, and never execute scripts or load URLs.
function* pageNodes(root, separators = false) {
  const stack = [{ node: root, closing: false }];
  while (stack.length) {
    const entry = stack.pop();
    const { node, closing } = entry;
    if (closing) { yield entry; continue; }
    if (OMIT_TAGS.has(node.tagName)) continue;
    yield entry;
    if (separators && (BLOCK_TAGS.has(node.tagName) || node.tagName === 'td' || node.tagName === 'th')) {
      stack.push({ node, closing: true });
    }
    for (let i = (node.childNodes?.length ?? 0) - 1; i >= 0; i--) {
      stack.push({ node: node.childNodes[i], closing: false });
    }
  }
}

function textContent(root) {
  const parts = [];
  for (const { node } of pageNodes(root)) if (node.nodeName === '#text') parts.push(node.value);
  return parts.join('');
}

export function extractPage(body, type) {
  if (type.startsWith('text/plain')) return { text: body.trim(), title: '', links: [], extraction: 'plain_text' };
  const document = parse(body);
  const truncate = (text, limit) => text.slice(0, text.codePointAt(limit - 1) > 0xffff ? limit - 1 : limit);
  let title = '', foundTitle = false, root = null;
  for (const { node } of pageNodes(document)) {
    if (!foundTitle && node.tagName === 'title') {
      title = truncate(textContent(node).trim(), 300);
      foundTitle = true;
    }
    if (!root && node.tagName === 'body') root = node;
    if (root && foundTitle) break;
  }
  // Retain the whole body: guessing main/article can silently omit incorporated terms.
  root ??= document;
  const parts = [], links = [];
  let linkCount = 0;
  for (const { node, closing } of pageNodes(root, true)) {
    if (closing) {
      parts.push(node.tagName === 'td' || node.tagName === 'th' ? ' ' : '\n\n');
    } else if (node.nodeName === '#text') {
      parts.push(node.value);
    } else if (node.tagName === 'a') {
      const href = node.attrs.find(attr => attr.name === 'href' && !attr.namespace);
      if (href) {
        linkCount++;
        if (links.length < 100) links.push({ label: truncate(textContent(node).trim(), 200), href: truncate(href.value, 2000) });
      }
    }
  }
  const text = parts.join('').replace(/[ \t]+/g, ' ').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return { text, title, links, links_omitted: linkCount - links.length, extraction: 'static_html_body' };
}

export async function fetchTerms(value) {
  let url = validateUrl(value);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  const aborted = new Promise((_, reject) => controller.signal.addEventListener('abort', () => reject(new Error('Terms fetch exceeded 15 seconds.')), { once: true }));
  try {
    for (let redirects = 0; redirects <= 3; redirects++) {
      const address = await Promise.race([resolvePublic(url.hostname.replace(/^\[|\]$/g, '')), aborted]);
      const result = await Promise.race([requestOnce(url, address, controller.signal), aborted]);
      if ('redirect' in result) {
        if (!result.redirect || redirects === 3) throw new Error('Missing redirect location or too many redirects.');
        url = validateUrl(new URL(result.redirect, url).href);
        continue;
      }
      const extracted = extractPage(result.body, result.type);
      if (extracted.text.length < 100) throw new Error('Too little readable text. This may require JavaScript or login; paste the terms text.');
      if (extracted.text.length > MAX_TEXT) throw new Error(`Extracted page exceeds ${MAX_TEXT} characters. Paste the relevant terms section with its scope stated.`);
      return { ...extracted, final_url: url.href, fetched_at: new Date().toISOString() };
    }
  } finally { clearTimeout(timer); }
}
