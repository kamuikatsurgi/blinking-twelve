// Checks that every quoted step really is in the manual, on the page it claims.
// Usage: pdftotext manual.pdf manual.txt && npm run check-quotes -- <gadget-id> manual.txt
import { readFileSync } from 'node:fs';
import { checkQuotes } from '../lib/judge.js';

const [id, textFile] = process.argv.slice(2);
if (!id || !textFile) {
  console.error('Usage: npm run check-quotes -- <gadget-id> <manual.txt>');
  process.exit(2);
}
const manual = JSON.parse(readFileSync(new URL(`../gadgets/${id}/manual.json`, import.meta.url), 'utf8'));
const problems = checkQuotes(manual, readFileSync(textFile, 'utf8').split('\f')); // a form feed ends each page
problems.forEach((p) => console.log(p));
const total = manual.reduce((n, p) => n + p.steps.length, 0);
console.log(`${total - problems.length} of ${total} quotes match the manual.`);
process.exit(problems.length ? 1 : 0);
