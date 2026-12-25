// Deliberately local, literal comparison of numbered fictional clauses.
export const beforeSample = 'C0001 | Your trial is 14 days.\nC0002 | The plan renews at $6 each month.\nC0003 | We may use notes to train AI models.';
export const afterSample = 'C0001 | Your trial is 14 days.\nC0002 | The plan renews at $12 each month.\nC0003 | We do not use notes to train AI models.';
export const guideBefore = 'C0001 | Trial lasts 14 days.\nC0002 | Renewal costs $6.\nC0003 | Paper receipts are included.';
export const guideAfter = 'C0001 | Trial lasts 14 days.\nC0002 | Renewal costs $8.\nC0004 | Email receipts are included.';
function parse(text, version) {
  if (typeof text !== 'string' || text.length > 12000) throw Error('Each sample must be at most 12,000 characters.');
  const clauses = new Map();
  const firstSeen = new Map();
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const match = /^\s*(C[0-9]{4})\s*\|\s*(\S.*?)\s*$/.exec(line);
    if (!match) throw Error(`Invalid clause format in ${version} on line ${index + 1}. Use one clause per line: C0001 | clause wording.`);
    if (clauses.has(match[1])) throw Error(`Each clause ID must be unique: ${match[1]} appears in ${version} on lines ${firstSeen.get(match[1])} and ${index + 1}.`);
    firstSeen.set(match[1], index + 1);
    clauses.set(match[1], match[2]);
  }
  if (!clauses.size || clauses.size > 24) throw Error('Enter 1 to 24 clauses in each version.');
  return clauses;
}
export function comparePractice(before, after) {
  const a = parse(before, 'Before'), b = parse(after, 'After');
  return [...new Set([...a.keys(), ...b.keys()])].sort().map(id => ({
    id, before: a.get(id) ?? null, after: b.get(id) ?? null,
    status: !a.has(id) ? 'Added' : !b.has(id) ? 'Removed' : a.get(id) === b.get(id) ? 'Unchanged' : 'Changed'
  }));
}
if (typeof document !== 'undefined') {
  const before = document.getElementById('practice-before');
  const after = document.getElementById('practice-after');
  const result = document.getElementById('practice-results');
  function render() {
    result.replaceChildren();
    try {
      const rows = comparePractice(before.value, after.value);
      const summary = document.createElement('p');
      summary.textContent = rows.filter(row => row.status !== 'Unchanged').length + ' changed, added or removed clauses.';
      result.append(summary);
      for (const row of rows) {
        const item = document.createElement('article');
        item.className = 'hosted-clause';
        const heading = document.createElement('h4');
        heading.textContent = row.id + ' · ' + row.status;
        item.append(heading);
        for (const [label, text] of [['Before', row.before], ['After', row.after]]) {
          const h = document.createElement('h5'), p = document.createElement('p');
          h.textContent = label;
          p.textContent = text ?? 'Not present';
          item.append(h, p);
        }
        result.append(item);
      }
    } catch (error) {
      result.textContent = error.message;
    }
  }
  function reset() {
    before.value = beforeSample;
    after.value = afterSample;
    render();
  }
  document.getElementById('practice-form').addEventListener('submit', event => { event.preventDefault(); render(); });
  document.getElementById('practice-reset').addEventListener('click', reset);
  document.getElementById('practice-guide-load').addEventListener('click', () => {
    before.value = guideBefore;
    after.value = guideAfter;
    render();
    before.focus();
  });
  for (const input of [before, after]) input.addEventListener('input', () => { result.textContent = 'Edited. Select Compare clauses to update the result.'; });
  reset();
}
