// Finds the procedure a question is about, by comparing words. No model needed.
const SKIP = new Set(`a an the some any i im id my me you your we it its is are am be do does did can could would should will how what whats when where
  why which who to of in on for at by with and or if so this that there have has want need please tell show help get make go
  oven stove range machine gadget thing something way fix degrees minutes hours oclock pm use turn`.split(/\s+/));

// Different words people use for the same thing. Each line becomes its first word.
const SAME = new Map(['flash blink', 'child kid toddler children', 'power electricity outage', 'broil grill', 'timer countdown', 'warm hot',
  'fan convection', 'light lamp bulb', 'lock unlock', 'defrost thaw', 'stop cancel'].flatMap((line) => line.split(' ').map((w) => [stem(w), stem(line.split(' ')[0])])));

function stem(w) {
  return w.replace(/(ing|ers|er|ed|es|s|e)$/, (end) => (w.length - end.length >= 3 ? '' : end)).replace(/([^aeiouls])\1$/, '$1');
}
export const words = (text) => [...new Set(text.toLowerCase().replace(/['’.]/g, '').split(/[^a-z0-9]+/).filter((w) => w && !/^\d/.test(w) && !SKIP.has(w)).map((w) => SAME.get(stem(w)) ?? stem(w)))];

const stops = (text) => /\b(stop|cancel|clear|off|end|quit)/i.test(text);

// How much a well-filled sample phrase matters, how much an unknown word counts, and how close is close enough.
// Picked from the middle of the range that gets every question in the tests right.
const fill = 0.6, stranger = 1, enough = 0.62;

/** Returns the best procedure, or null when nothing is close enough. */
export function match(question, manual) {
  const asked = words(question);
  const phrases = manual.map((p) => [p.title, ...(p.ask ?? [])].map(words));
  const count = new Map();
  for (const list of phrases) for (const w of new Set(list.flat())) count.set(w, (count.get(w) ?? 0) + 1);
  // A word that few procedures share says more about which one is meant.
  // Words this manual never uses ("steak", "guests") count a little against a match.
  const weight = (w) => (count.has(w) ? Math.log(1 + manual.length / count.get(w)) : stranger);
  const sum = (list) => list.reduce((n, w) => n + weight(w), 0);

  let best = null, top = 0;
  manual.forEach((p, i) => {
    for (const phrase of phrases[i]) {
      const shared = sum(phrase.filter((w) => asked.includes(w)));
      if (!shared) continue;
      const score = fill * (shared / sum(phrase)) + (1 - fill) * (shared / sum(asked)) + (p.kind === 'steps' ? 0.02 : 0) - (stops(p.title) && !stops(question) ? 0.1 : 0);
      if (score > top) { top = score; best = p; }
    }
  });
  return top >= enough ? best : null;
}
