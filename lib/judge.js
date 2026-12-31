// Decides whether a gadget is a fair copy of its manual. Returns plain-English problems.
import { runProcedure } from './runner.js';

const GROUPS = ['modes', 'numbers', 'go', 'features'];
const FACE = /^([ \w-]{0,4}|[ \w-]{2}:[ \w-]{2})$/;
export const squash = (s) => s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();

function checkShape(info, manual) {
  const bad = [];
  if (!Array.isArray(manual) || !manual.length) return ['manual.json must be a non-empty list of procedures'];
  for (const key of ['id', 'name', 'model', 'manual', 'lights', 'groups', 'notBuilt', 'guesses']) if (!info[key]) bad.push(`gadget.json is missing "${key}"`);
  if (bad.length) return bad;
  if (info.manual.url && !/^https:\/\//.test(info.manual.url)) bad.push('manual.url must start with https://');
  for (const row of Object.keys(info.lights)) if (!['top', 'units', 'bottom'].includes(row)) bad.push(`lights: unknown row "${row}"`);
  for (const g of info.groups) if (!GROUPS.includes(g.id)) bad.push(`groups: "${g.id}" must be one of ${GROUPS.join(', ')}`);
  const pads = info.groups.flatMap((g) => g.pads.map((p) => p.id));
  const lights = Object.values(info.lights).flat();
  if (new Set(pads).size !== pads.length) bad.push('two pads share an id');
  if (new Set(manual.map((p) => p.id)).size !== manual.length) bad.push('two procedures share an id');
  if (!manual.some((p) => p.kind === 'steps')) bad.push('no procedure has kind "steps"');
  const used = new Set();
  for (const p of manual) {
    if (!['steps', 'note'].includes(p.kind)) bad.push(`${p.id}: kind must be "steps" or "note"`);
    if (!Number.isInteger(p.page) || !p.title || !p.steps?.length) { bad.push(`${p.id}: needs a title, a page number and steps`); continue; }
    const actions = [...(p.before ?? []).map((a) => (typeof a === 'string' ? { press: a } : a)), ...p.steps.flatMap((s) => s.do ?? [])];
    for (const pad of actions.map((a) => a.press ?? a.hold).filter((x) => x !== undefined)) {
      used.add(pad);
      if (!pads.includes(pad)) bad.push(`${p.id}: uses a pad the panel doesn't have: ${pad}`);
    }
    p.steps.forEach((s, i) => {
      const at = `${p.id} step ${i + 1}`;
      if (!s.quote) bad.push(`${at}: has no quote`);
      if (!s.do?.length && !s.you) bad.push(`${at}: needs "do" or "you"`);
      if (s.do?.length && !Object.keys(s.expect ?? {}).length) bad.push(`${at}: presses something but doesn't check the result`);
      for (const l of [...(s.expect?.lights ?? []), ...(s.expect?.noLights ?? [])]) if (!lights.includes(l)) bad.push(`${at}: unknown light "${l}"`);
    });
  }
  for (const pad of pads) if (!used.has(pad) && !/^\d$/.test(pad) && !info.notBuilt[pad]) bad.push(`pad "${pad}" is in no procedure and not listed in notBuilt`);
  return bad;
}

/** Mash the pads for a while and make sure the display always makes sense. */
function checkMashing(createGadget, info) {
  const pads = info.groups.flatMap((g) => g.pads.map((p) => p.id));
  const lights = Object.values(info.lights).flat();
  let seed = 12;
  const rand = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const g = createGadget();
  for (let i = 0; i < 20000; i++) {
    const pad = pads[rand(pads.length)];
    try {
      if (rand(20) === 0) g.hold(pad, 3); else g.press(pad);
      g.tick(rand(90));
      const v = g.view();
      if (typeof v.digits !== 'string' || !FACE.test(v.digits)) return [`random presses: digits showed ${JSON.stringify(v.digits)} after ${pad}`];
      if (typeof v.right !== 'string' || !/^[ \w-]{0,3}$/.test(v.right)) return [`random presses: right showed ${JSON.stringify(v.right)} after ${pad}`];
      const odd = v.lights.find((l) => !lights.includes(l));
      if (odd) return [`random presses: unknown light "${odd}" after ${pad}`];
      if (!Array.isArray(g.takeTones())) return ['takeTones() must return a list'];
    } catch (err) {
      return [`random presses: ${pad} crashed it: ${err.message}`];
    }
  }
  return [];
}

/** pages: the manual's text, one string per page. */
export function checkQuotes(manual, pages) {
  const text = pages.map(squash);
  return manual.flatMap((p) => p.steps.flatMap((s) => {
    const quote = squash(s.quote ?? '');
    if ([p.page - 1, p.page].some((i) => text[i]?.includes(quote))) return []; // steps may run on to the next page
    const at = text.findIndex((t) => t.includes(quote));
    return [`${p.id} (p.${p.page}): quote ${at < 0 ? 'is not in the manual word for word' : `is on p.${at + 1}`}: "${s.quote}"`];
  }));
}

export function judge({ createGadget, info, manual, pages }) {
  const shape = checkShape(info, manual);
  if (shape.length) return shape;
  const steps = manual.flatMap((p) => runProcedure(createGadget, p).steps
    .filter((s) => s.problems.length).map((s) => `${p.id} step ${s.n} ("${s.quote}"): ${s.problems.join('; ')}`));
  return [...steps, ...checkMashing(createGadget, info), ...(pages ? checkQuotes(manual, pages) : [])];
}
