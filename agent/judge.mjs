// Runs a finished gadget folder in a locked-down process and prints its problems as JSON.
// Start it with: node --permission --allow-fs-read=... agent/judge.mjs <gadget folder> <manual.txt>
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { judge } from '../lib/judge.js';

const [dir, textFile] = process.argv.slice(2);
let problems = [];
try {
  const read = (name) => readFileSync(join(dir, name), 'utf8');
  const code = read('gadget.js');
  const outside = code.match(/\b(import|require|eval|Function|fetch|XMLHttpRequest|WebSocket|document|window|globalThis|process|localStorage|setTimeout|setInterval|Date)\b/);
  // This code also runs in visitors' browsers, so it may only be plain logic.
  if (outside) problems = [`gadget.js may only contain plain logic, but it mentions "${outside[0]}"`];
  else {
    const { createGadget } = await import(pathToFileURL(join(dir, 'gadget.js')));
    const pages = readFileSync(textFile, 'utf8').split('\f');
    problems = judge({ createGadget, info: JSON.parse(read('gadget.json')), manual: JSON.parse(read('manual.json')), pages });
  }
} catch (err) {
  // Our own setup is wrong, not the gadget. Don't ask Claude to fix that.
  if (err.code === 'ERR_ACCESS_DENIED') { console.error(err.message, err.resource ?? ''); process.exit(3); }
  problems = [`it doesn't run: ${err.message}`];
}
console.log(JSON.stringify(problems));
