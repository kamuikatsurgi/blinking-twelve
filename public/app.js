import { act, check, prepare, runProcedure } from '/lib/runner.js';
import { match } from '/lib/match.js';

const id = new URLSearchParams(location.search).get('gadget')?.replace(/[^a-z0-9-]/g, '') || 'cosmo-oven';
const base = `/gadgets/${id}`;
const [{ createGadget }, info, manual, gadgets] = await Promise.all([
  import(`${base}/gadget.js`),
  fetch(`${base}/gadget.json`).then((r) => r.json()),
  fetch(`${base}/manual.json`).then((r) => r.json()),
  fetch('/api/gadgets').then((r) => r.json()),
]);

const $ = (sel) => document.getElementById(sel);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

let gadget = createGadget();
let current = manual[0];
let run = null;      // the guide in progress, if any
let fast = false;
let soundOn = true;
let plugged = true;

/* ---------- Sound ---------- */
let audio;
const BEEPS = {
  key: [[1400, 60]], start: [[1400, 80], [1900, 120]], error: [[300, 220]],
  'preheat-done': [[1700, 200], [1700, 200], [1700, 300]], 'cook-start': [[1100, 200], [1700, 300]],
  'cook-end': [[1700, 250], [1300, 250], [1700, 400]], alarm: [[2000, 120], [2000, 120]],
};
function beep(name) {
  if (!soundOn || !navigator.userActivation?.hasBeenActive) return;
  audio ??= new AudioContext();
  let at = audio.currentTime;
  for (const [hz, ms] of BEEPS[name] ?? []) {
    const osc = audio.createOscillator(), vol = audio.createGain();
    osc.frequency.value = hz;
    osc.type = 'square';
    vol.gain.value = 0.03;
    osc.connect(vol).connect(audio.destination);
    osc.start(at);
    osc.stop(at + ms / 1000);
    at += ms / 1000 + 0.07;
  }
}
/** Play new sounds once each, and hand them to whoever is checking the step. */
function drainTones() {
  const tones = gadget.takeTones();
  new Set(tones).forEach(beep);
  run?.tones.push(...tones);
  return tones;
}

/* ---------- Panel ---------- */
const SEGMENTS = {
  a: '4,2 18,2 15,5 7,5', b: '19,3 19,17 16,15 16,6', c: '19,19 19,33 16,30 16,21', d: '7,31 15,31 18,34 4,34',
  e: '3,19 6,21 6,30 3,33', f: '3,3 6,6 6,15 3,17', g: '5,18 7,16.5 15,16.5 17,18 15,19.5 7,19.5',
};
const GLYPHS = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', A: 'abcefg', B: 'cdefg', C: 'adef', D: 'bcdeg', E: 'adefg', F: 'aefg', G: 'acdef', H: 'bcefg', I: 'bc', J: 'bcde', L: 'def', N: 'ceg', O: 'abcdef', P: 'abefg', R: 'eg', S: 'afgcd', T: 'defg', U: 'bcdef', Y: 'bcdfg', '-': 'g' };
const digit = (ch) => `<svg viewBox="0 0 22 36">${Object.entries(SEGMENTS).map(([k, pts]) =>
  `<polygon points="${pts}" class="${GLYPHS[ch.toUpperCase()]?.includes(k) ? 'on' : ''}"/>`).join('')}</svg>`;
const colon = (on) => `<svg class="colon" viewBox="0 0 8 36"><circle cx="4" cy="12" r="2" class="${on ? 'on' : ''}"/><circle cx="4" cy="24" r="2" class="${on ? 'on' : ''}"/></svg>`;

const padInfo = new Map(info.groups.flatMap((g) => g.pads.map((p) => [p.id, p])));
const padButtons = new Map();
$('door').hidden = info.appliance !== 'oven';
$('degree').hidden = info.appliance !== 'oven' || Object.values(info.lights).flat().some((l) => l.includes('°'));
for (const group of info.groups) {
  const box = el('div', { className: `pads pads-${group.id}` });
  box.style.setProperty('--columns', group.columns);
  for (const pad of group.pads) {
    const b = el('button', { type: 'button', className: `pad ${pad.kind ?? ''}` }, el('span', { textContent: (pad.label ?? pad.id).replaceAll('/', '/\u200b') })); // may wrap after a slash
    if (/^\d$/.test(pad.id)) b.classList.add('digit');
    if (pad.sub) b.append(el('small', { textContent: pad.sub }));
    padButtons.set(pad.id, b);
    wirePad(b, pad.id);
    box.append(b);
  }
  $('panel').append(box);
}
const lamps = new Map();
for (const [row, names] of Object.entries(info.lights)) {
  for (const name of names) {
    const lamp = el('span', { textContent: name });
    lamps.set(name, lamp);
    $(`lights-${row}`).append(lamp);
  }
}

let shown = '';
function render() {
  const v = gadget.view();
  const key = JSON.stringify(v);
  if (key === shown) return;
  shown = key;
  const d = v.digits.replace(':', '').padStart(4);
  $('left').innerHTML = digit(d[0]) + digit(d[1]) + colon(v.digits.includes(':')) + digit(d[2]) + digit(d[3]);
  $('right').innerHTML = [...v.right.padStart(3)].map(digit).join('');
  $('left').classList.toggle('flash', v.flash);
  $('bulbs').className = `bulbs ${v.dark ? 'dark' : v.flash ? 'blink' : ''}`; // the lights settle once the clock is set
  $('degree').classList.toggle('on', /\d/.test(v.right));
  lamps.forEach((lamp, name) => lamp.classList.toggle('on', v.lights.includes(name)));
  $('door').classList.toggle('hot', v.heating);
  $('door').classList.toggle('fan', v.fan);
  $('door').classList.toggle('lit', v.ovenLight);
  $('display').setAttribute('aria-label', v.dark ? 'Display is off'
    : `Display: ${v.digits}${v.flash ? ' flashing' : ''}${v.right ? `, ${v.right}${/\d/.test(v.right) ? ' degrees' : ''}` : ''}${v.lights.length ? `, ${v.lights.join(', ')}` : ''}`);
}

const say = (text) => { $('message').textContent = text; };
const padName = (pad) => padInfo.get(pad).label ?? pad;

function flashPad(pad, ms = 160) {
  const b = padButtons.get(pad);
  b.classList.add('down');
  setTimeout(() => b.classList.remove('down'), ms);
}

/** A person pressed a pad. */
function userAction(action) {
  const pad = action.press ?? action.hold;
  if (run?.mode === 'show') stopRun();
  if (run?.mode === 'try') {
    const want = run.want;
    if (!want) return;
    if (pad !== (want.press ?? want.hold)) return say(`Not that one. Press ${padName(want.press ?? want.hold)}.`);
    if ('hold' in want && !('hold' in action)) return say(`Keep holding ${padName(pad)} for ${want.seconds} seconds.`);
    flashPad(pad);
    run.want = null;
    return run.resolve();
  }
  flashPad(pad);
  if (!plugged) return say('Nothing happens. It\'s unplugged.');
  act(gadget, action);
  const hold = padInfo.get(pad).hold;
  say(info.notBuilt[pad] ?? (hold && 'press' in action ? `Hold ${padName(pad)} for ${hold} seconds.` : ''));
  drainTones();
  render();
}

function wirePad(button, pad) {
  const seconds = padInfo.get(pad).hold;
  let timer = null, held = false;
  const down = () => {
    held = false;
    clearTimeout(timer);
    if (seconds) timer = setTimeout(() => { held = true; userAction({ hold: pad, seconds }); }, seconds * 1000);
  };
  const up = () => clearTimeout(timer);
  button.addEventListener('pointerdown', down);
  ['pointerup', 'pointerleave', 'pointercancel', 'blur', 'keyup'].forEach((e) => button.addEventListener(e, up));
  button.addEventListener('keydown', (e) => {
    if (!seconds || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault(); // hold with the keyboard too, without repeat clicks
    if (!e.repeat) { down(); userAction({ press: pad }); }
  });
  button.addEventListener('click', () => { if (!held) userAction({ press: pad }); held = false; });
}

/* ---------- Guide ---------- */
const mitt = $('mitt');
function pointAt(pad) {
  const r = padButtons.get(pad).getBoundingClientRect();
  mitt.style.transform = `translate(${r.left + scrollX + r.width / 2 - 20}px, ${r.top + scrollY + r.height * 0.55}px)`;
  mitt.classList.add('on');
}
function markStep(i, state, note = '') {
  const li = $('steps').children[i];
  li.dataset.state = state;
  li.querySelector('.note').textContent = note;
  if (state === 'now') li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
}
function setPlugged(on) {
  plugged = on;
  $('plug').textContent = on ? 'Pull the plug' : 'Plug it back in';
}
function stopRun(message = '') {
  run = null;
  mitt.classList.remove('on');
  padButtons.forEach((b) => b.classList.remove('next'));
  $('show').hidden = $('try').hidden = false;
  $('stop').hidden = true;
  [...$('steps').children].forEach((li) => { if (li.dataset.state === 'now') { li.dataset.state = ''; li.removeAttribute('aria-current'); } });
  say(message);
}

const length = (sec) => sec < 60 ? `${sec} seconds` : sec < 3600 ? `${Math.round(sec / 60)} minutes`
  : sec % 3600 ? `${sec / 3600} hours` : sec === 3600 ? 'an hour' : `${sec / 3600} hours`;

/** Skip ahead, but let people see the numbers move. */
async function passTime(seconds, me) {
  say(`Skipping ahead ${length(seconds)}…`);
  const frames = Math.min(30, seconds);
  let done = 0;
  for (let f = 1; f <= frames; f++) {
    const to = Math.round((seconds * f) / frames);
    gadget.tick(to - done);
    done = to;
    drainTones();
    render();
    await sleep(50);
    if (run !== me) return;
  }
}

async function guide(mode) {
  stopRun();
  const me = run = { mode, tones: [], want: null };
  const procedure = current;
  gadget = createGadget();
  setPlugged(true);
  prepare(gadget, procedure);
  render();
  [...$('steps').children].forEach((_, i) => markStep(i, ''));
  $('show').hidden = $('try').hidden = true;
  $('stop').hidden = false;
  if ($('panel').getBoundingClientRect().top < 0 || innerWidth <= 900) $('panel').scrollIntoView({ behavior: calm ? 'auto' : 'smooth' });

  let allGood = true;
  for (const [i, step] of procedure.steps.entries()) {
    markStep(i, 'now');
    me.tones = [];
    for (const action of step.do ?? []) {
      const pad = action.press ?? action.hold;
      if (pad && mode === 'try') {
        padButtons.get(pad).classList.add('next');
        say('hold' in action ? `Your turn: hold ${padName(pad)} for ${action.seconds} seconds.` : `Your turn: press ${padName(pad)}.`);
        await new Promise((resolve) => { me.want = action; me.resolve = resolve; });
        padButtons.get(pad).classList.remove('next');
      } else if (pad) {
        say('hold' in action ? `Hold ${padName(pad)} for ${action.seconds} seconds.` : `Press ${padName(pad)}.`);
        pointAt(pad);
        await sleep(calm ? 500 : 650);
        if (run !== me) return;
        flashPad(pad, 'hold' in action ? 1200 : 220);
        mitt.classList.add('press');
        await sleep('hold' in action ? 1200 : 200);
        mitt.classList.remove('press');
      } else if ('wait' in action) {
        await passTime(action.wait, me);
        if (run !== me) return;
        continue;
      } else {
        setPlugged(action.power);
        say(action.power ? 'The power comes back.' : 'The power goes out.');
        await sleep(700);
      }
      if (run !== me) return;
      act(gadget, action);
      drainTones();
      render();
      await sleep(mode === 'show' ? 350 : 0);
      if (run !== me) return;
    }
    if (step.expect?.alternates) {
      for (let t = 0; t < 4; t++) { gadget.tick(1); drainTones(); render(); await sleep(450); if (run !== me) return; }
    }
    const problems = check(gadget, step.expect, me.tones);
    if (problems.length) allGood = false;
    markStep(i, problems.length ? 'bad' : 'good', problems.join(' '));
    if (step.you) { say(step.you); await sleep(1100); }
    await sleep(mode === 'show' ? 500 : 150);
    if (run !== me) return;
  }
  stopRun(allGood ? (mode === 'try' ? 'You did it.' : 'Done. Now you try.') : 'This copy doesn\'t match the manual here.');
}

/* ---------- Tasks and card ---------- */
function choose(procedure) {
  if (run) stopRun();
  current = procedure;
  [...document.querySelectorAll('#tasks button')].forEach((b) => b.setAttribute('aria-pressed', b.dataset.id === procedure.id));
  $('card-title').textContent = procedure.title;
  $('card-page').textContent = `Manual, page ${procedure.page}`;
  $('card-page').href = `${info.manual.url}#page=${procedure.page}`;
  $('steps').replaceChildren(...procedure.steps.map((s) => el('li', {}, el('span', { textContent: s.quote }), el('em', { className: 'note' }))));
}
for (const kind of ['steps', 'note']) {
  if (kind === 'note') $('tasks').append(el('li', { className: 'divider', textContent: 'Small print, tried out' }));
  for (const p of manual.filter((m) => m.kind === kind)) {
    const b = el('button', { type: 'button', textContent: p.title });
    b.dataset.id = p.id;
    b.addEventListener('click', () => {
      choose(p);
      if (innerWidth <= 900) $('card').scrollIntoView({ behavior: calm ? 'auto' : 'smooth' });
    });
    $('tasks').append(el('li', {}, b));
  }
}
/* ---------- Questions ---------- */
const answer = (text) => { $('answer').textContent = text; };
let voice = null; // the clip that's playing

function ask(question, aloud) {
  const heard = aloud ? `I heard: “${question}” ` : '';
  const procedure = match(question, manual);
  if (!procedure) return answer(`${heard}I can't find that in this manual. Try other words, or pick from the list.`);
  answer(`${heard}Here's “${procedure.title}”.`);
  choose(procedure);
  voice?.pause();
  if (aloud && soundOn) {
    voice = new Audio(`/api/say?${new URLSearchParams({ gadget: id, task: procedure.id })}`);
    voice.play().catch(() => {}); // the guide still runs if the voice can't
  }
  guide('show');
}
$('ask').addEventListener('submit', (e) => {
  e.preventDefault();
  if ($('question').value.trim()) ask($('question').value, false);
});

let recorder = null;
async function record() {
  let mic;
  try {
    mic = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    return answer('I can\'t use the microphone. Allow it in your browser, or type your question.');
  }
  if (run) stopRun();
  voice?.pause();
  const parts = [];
  recorder = new MediaRecorder(mic, { audioBitsPerSecond: 32000 });
  const limit = setTimeout(() => recorder.stop(), 10_000);
  recorder.ondataavailable = (e) => parts.push(e.data);
  recorder.onstop = async () => {
    clearTimeout(limit);
    mic.getTracks().forEach((t) => t.stop());
    const type = recorder.mimeType;
    recorder = null;
    $('talk').textContent = 'Ask out loud';
    $('talk').disabled = true;
    answer('Listening back…');
    try {
      const res = await fetch('/api/hear', { method: 'POST', headers: { 'content-type': type }, body: new Blob(parts, { type }) });
      const reply = await res.json();
      if (!res.ok) answer(reply.error);
      else if (!reply.heard) answer('I didn\'t hear anything. Try again a little louder.');
      else ask(reply.heard, true);
    } catch {
      answer('I couldn\'t reach the voice service. Type your question instead.');
    }
    $('talk').disabled = false;
  };
  recorder.start();
  $('talk').textContent = 'I\'m done';
  answer('Go ahead, I\'m listening. You have 10 seconds.');
}
$('talk').addEventListener('click', () => (recorder ? recorder.stop() : record()));
fetch('/api/voice').then((r) => r.json()).then((v) => { $('talk').hidden = !(v.ready && navigator.mediaDevices && window.MediaRecorder); }).catch(() => {});

$('gadget-name').textContent = `${info.name}, model ${info.model}.`;
const made = gadgets.find((g) => g.id === id)?.built;
$('gadget-made').textContent = made ? `The agent built this from a ${made.pages}-page manual in ${Math.max(1, Math.round(made.seconds / 60))} minutes.` : '';
$('gadgets').replaceChildren(...gadgets.map((g) => {
  const a = el('a', { href: `/?gadget=${g.id}`, textContent: g.name });
  if (g.id === id) a.setAttribute('aria-current', 'page');
  return a;
}));
$('bulbs').replaceChildren(...Array.from({ length: 24 }, () => el('i')));
document.title = `Blinking Twelve: ${info.name}`;
$('guesses').replaceChildren(...info.guesses.map((g) => el('li', { textContent: g })));

$('show').addEventListener('click', () => guide('show'));
$('try').addEventListener('click', () => guide('try'));
$('stop').addEventListener('click', () => stopRun());
$('check-all').addEventListener('click', () => {
  const results = manual.map((p) => runProcedure(createGadget, p));
  results.forEach((r) => { document.querySelector(`#tasks button[data-id="${r.id}"]`).dataset.result = r.ok ? 'good' : 'bad'; });
  $('score').textContent = `${results.filter((r) => r.ok).length} of ${results.length} work the way the manual says.`;
});
$('plug').addEventListener('click', () => {
  if (run) stopRun();
  setPlugged(!plugged);
  gadget.power(plugged);
  say(plugged ? 'And it\'s blinking twelve again.' : '');
  render();
});
$('speed').addEventListener('click', () => {
  fast = !fast;
  $('speed').setAttribute('aria-pressed', fast);
  say(fast ? 'One second is now a minute.' : '');
});
$('sound').addEventListener('click', () => { soundOn = !soundOn; $('sound').setAttribute('aria-pressed', soundOn); });

// Real time. The guide keeps its own time so that its checks stay exact.
let last = performance.now();
setInterval(() => {
  const now = performance.now();
  const whole = Math.floor((now - last) / 1000);
  if (!whole) return;
  last += whole * 1000;
  if (run) return;
  gadget.tick(Math.min(whole, 43200) * (fast ? 60 : 1));
  drainTones();
  render();
}, 200);

choose(current);
render();
document.documentElement.dataset.ready = '';
