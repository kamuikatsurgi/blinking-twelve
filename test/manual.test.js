// Every gadget must do what its own manual says, step by step.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { runProcedure } from '../lib/runner.js';
import { judge } from '../lib/judge.js';

const root = new URL('../', import.meta.url);
const load = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
const gadgets = readdirSync(new URL('gadgets/', root), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => `gadgets/${d.name}`);

for (const dir of [...gadgets, 'agent/example']) {
  const { createGadget } = await import(new URL(`${dir}/gadget.js`, root));
  const info = load(`${dir}/gadget.json`);
  const manual = load(`${dir}/manual.json`);

  for (const procedure of manual) {
    test(`${info.id} p.${procedure.page}: ${procedure.title}`, () => {
      for (const step of runProcedure(createGadget, procedure).steps) {
        assert.deepEqual(step.problems, [], `step ${step.n}: "${step.quote}"`);
      }
    });
  }
  test(`${info.id}: passes the judge`, () => assert.deepEqual(judge({ createGadget, info, manual }), []));
}

// Written by a person from the same manual, before the agent built its oven. The agent never saw these.
// Only two light names were changed to the agent's: LOW to LO, and LOCKED to LOCK.
const { createGadget: agentOven } = await import('../gadgets/cosmo-oven/gadget.js');
for (const procedure of load('test/by-hand/cosmo-oven.json')) {
  test(`by hand: ${procedure.title}`, () => {
    assert.deepEqual(runProcedure(agentOven, procedure).steps.flatMap((s) => s.problems), []);
  });
}

test('the judge notices a bad quote, a missing check and a wrong display', async () => {
  const { createGadget } = await import('../agent/example/gadget.js');
  const info = load('agent/example/gadget.json');
  const change = (fn) => { const m = load('agent/example/manual.json'); fn(m[0].steps[0]); return m; };
  const pages = [load('agent/example/manual.json').flatMap((p) => p.steps.map((s) => s.quote)).join(' ')];
  const run = (fn) => judge({ createGadget, info, manual: change(fn), pages });
  assert.deepEqual(run(() => {}), []);
  assert.match(run((s) => { s.quote = 'Press MIN and sing.'; })[0], /not in the manual/);
  assert.match(run((s) => { delete s.expect; })[0], /doesn't check/);
  assert.match(run((s) => { s.expect.digits = '99:99'; })[0], /manual says "99:99"/);
});
