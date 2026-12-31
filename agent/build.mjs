// Turns a manual into a gadget. Claude writes it, the judge runs it, Claude fixes what failed.
//   node agent/build.mjs <manual.pdf> <gadget-id> [--url https://...] [--rounds 4] [--out folder]
// Needs Claude Code signed in, and pdftotext and pdftoppm (poppler-utils).
import { execFile } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';

const { values: opt, positionals: [pdf, id] } = parseArgs({ allowPositionals: true, options: {
  url: { type: 'string' }, rounds: { type: 'string', default: '4' }, out: { type: 'string' },
  text: { type: 'string' }, pages: { type: 'string' }, model: { type: 'string' },
} });
if (!pdf || !/^[a-z0-9-]+$/.test(id ?? '')) {
  console.error('Usage: node agent/build.mjs <manual.pdf> <gadget-id> [--url https://...]');
  process.exit(2);
}
const repo = fileURLToPath(new URL('..', import.meta.url));
const out = resolve(opt.out ?? join(repo, 'gadgets', id));
if (existsSync(out)) { console.error(`${out} already exists. Move it away first.`); process.exit(2); }
const run = promisify(execFile);
const started = Date.now();
const log = (text) => console.log(`[${Math.round((Date.now() - started) / 1000)}s] ${text}`);

// A fresh folder. Claude sees only this, so it can't touch the judge or other gadgets.
// The real path matters: the judge's read permission doesn't follow shortcuts like macOS's /var.
const work = realpathSync(mkdtempSync(join(tmpdir(), `gadget-${id}-`)));
mkdirSync(join(work, 'gadget'));
cpSync(join(repo, 'agent/CONTRACT.md'), join(work, 'CONTRACT.md'));
cpSync(join(repo, 'agent/example'), join(work, 'example'), { recursive: true });
const rawText = join(work, 'raw.txt');
if (opt.text) cpSync(opt.text, rawText); else await run('pdftotext', ['-layout', '-enc', 'UTF-8', pdf, rawText]);
if (opt.pages) cpSync(opt.pages, join(work, 'pages'), { recursive: true });
else { mkdirSync(join(work, 'pages')); await run('pdftoppm', ['-r', '80', '-png', pdf, join(work, 'pages/p')]); }
const pages = readFileSync(rawText, 'utf8').split('\f');
if (pages.join('').trim().length < 500) { console.error('This PDF has almost no text. It may be a scan.'); process.exit(1); }
writeFileSync(join(work, 'manual.txt'), pages.map((p, i) => `=== PAGE ${i + 1} ===\n${p}`).join('\n'));
log(`Read ${pages.length} pages. Working in ${work}`);

const session = randomUUID();
async function ask(prompt, first) {
  const args = ['-p', prompt, '--restricted', '--strict-mcp-config', '--permission-mode', 'acceptEdits',
    '--tools', 'Read,Write,Edit,Glob,Grep', '--output-format', 'json',
    ...(first ? ['--session-id', session] : ['--resume', session]), ...(opt.model ? ['--model', opt.model] : [])];
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const child = run('claude', args, { cwd: work, env, maxBuffer: 1 << 26, timeout: 30 * 60_000 });
  child.child.stdin.end();
  const reply = JSON.parse((await child).stdout);
  if (reply.is_error) throw new Error(reply.result);
}

async function judge() {
  const { stdout } = await run(process.execPath, ['--permission', `--allow-fs-read=${repo}`, `--allow-fs-read=${work}`,
    join(repo, 'agent/judge.mjs'), join(work, 'gadget'), rawText], { timeout: 60_000 })
    .catch((err) => {
      if (err.code === 3) throw new Error(`The judge itself failed: ${err.stderr}`);
      return { stdout: JSON.stringify([`the gadget got stuck or crashed: ${err.message.split('\n')[0]}`]) };
    });
  return JSON.parse(stdout);
}

const rounds = Number(opt.rounds);
let prompt = `Read CONTRACT.md, then build the gadget from the manual. Use the id "${id}" in gadget.json.${opt.url ? ` The manual's url is ${opt.url}` : ''}`;
for (let round = 1; round <= rounds; round++) {
  log(round === 1 ? 'Claude is reading the manual and building the gadget…' : 'Claude is fixing it…');
  await ask(prompt, round === 1);
  const problems = await judge();
  writeFileSync(join(work, `round-${round}.json`), JSON.stringify(problems, null, 1));
  if (!problems.length) {
    mkdirSync(out, { recursive: true });
    for (const f of ['gadget.js', 'gadget.json', 'manual.json']) cpSync(join(work, 'gadget', f), join(out, f));
    const seconds = Math.round((Date.now() - started) / 1000);
    writeFileSync(join(out, 'built.json'), `${JSON.stringify({ pages: pages.filter((p) => p.trim()).length, rounds: round, seconds })}\n`);
    log(`Round ${round}: everything matches the manual. Saved to ${out}`);
    process.exit(0);
  }
  log(`Round ${round}: ${problems.length} problems, such as: ${problems[0].slice(0, 200)}`);
  prompt = `The judge ran your gadget and found ${problems.length} problems. Check each one against the manual, then fix the cause.\n\n${problems.slice(0, 40).map((p) => `- ${p}`).join('\n')}`;
}
log(`Gave up after ${rounds} rounds. The unfinished gadget is in ${work}`);
process.exit(1);
