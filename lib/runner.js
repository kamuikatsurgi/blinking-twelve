// Follows a manual's steps on a gadget and checks what the display shows.
// Used by the tests and by the page, so both judge the gadget the same way.

export function act(gadget, action) {
  if ('press' in action) gadget.press(action.press);
  else if ('hold' in action) gadget.hold(action.hold, action.seconds);
  else if ('wait' in action) gadget.tick(action.wait);
  else if ('power' in action) gadget.power(action.power);
  else throw new Error(`Unknown action: ${JSON.stringify(action)}`);
}

/** Put the gadget in the state the procedure starts from. */
export function prepare(gadget, procedure) {
  (procedure.before ?? []).forEach((a) => act(gadget, typeof a === 'string' ? { press: a } : a));
  gadget.takeTones();
}

const CHECKS = {
  digits: (want, v) => v.digits === want,
  right: (want, v) => v.right === want,
  flash: (want, v) => v.flash === want,
  heating: (want, v) => v.heating === want,
  fan: (want, v) => v.fan === want,
  ovenLight: (want, v) => v.ovenLight === want,
  lights: (want, v) => want.every((l) => v.lights.includes(l)),
  noLights: (want, v) => want.every((l) => !v.lights.includes(l)),
  tone: (want, v, tones) => tones.includes(want),
  noTone: (want, v, tones) => !tones.includes(want),
  alternates: (want, v, tones, gadget) => {
    const seen = new Set([v.digits]);
    for (let i = 0; i < 6; i++) { gadget.tick(1); seen.add(gadget.view().digits); }
    return seen.size === want.length && want.every((d) => seen.has(d));
  },
};

/** Returns a list of plain-English mismatches; empty means the step worked. */
export function check(gadget, expect = {}, tones = []) {
  const v = gadget.view();
  return Object.entries(expect).flatMap(([key, want]) => {
    if (!CHECKS[key]) throw new Error(`Unknown check: ${key}`);
    if (CHECKS[key](want, v, tones, gadget)) return [];
    const got = key === 'tone' || key === 'noTone' ? tones
      : key === 'noLights' ? v.lights
      : key === 'alternates' ? v.digits : v[key];
    return [`${key}: manual says ${JSON.stringify(want)}, gadget gave ${JSON.stringify(got)}`];
  });
}

export function runProcedure(createGadget, procedure) {
  const gadget = createGadget();
  prepare(gadget, procedure);
  const steps = procedure.steps.map((step, i) => {
    let problems;
    try {
      (step.do ?? []).forEach((a) => act(gadget, a));
      problems = check(gadget, step.expect, gadget.takeTones());
    } catch (err) {
      problems = [err.message];
    }
    return { n: i + 1, quote: step.quote, problems };
  });
  return { id: procedure.id, title: procedure.title, page: procedure.page, steps, ok: steps.every((s) => !s.problems.length) };
}
