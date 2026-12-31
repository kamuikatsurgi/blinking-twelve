const HOUR = 3600;
const ROOM = 75;            // °F
const HEAT_RATE = 0.5;      // °F per second
const COOL_RATE = 0.13;     // °F per second
const PROOF_MAX = 100;      // too warm to start Proof above this
const CLEAN_MAX = 150;      // too warm to start Self Clean above this
const UNLOCK_AT = 300;      // door unlocks at or below this
const DOOR_LOCK_AFTER = 180;
const SABBATH_LAG = 45;     // the manual says 30 to 60 seconds
const EMPTY_TIMER_WAIT = 30;
const MAX_MINUTES = 12 * 60;

// f/c: default temperature. entry: temperature can be typed. cook/delay: works with COOK TIME/DELAY.
const oven = (lights, f, c, more) => ({ lights, f, c, entry: true, preheat: true, heats: true, limit: 12 * HOUR, ...more });
const MODES = {
  'PIZZA': oven(['PIZZA'], 400, 205),
  'AIR FRY': oven(['AIR FRY'], 400, 205, { fan: true }),
  'BAKE': oven(['BAKE'], 350, 175, { cook: true, delay: true }),
  'CONVECT ROAST': oven(['CONVECT', 'ROAST'], 350, 175, { cook: true, delay: true, fan: true }),
  'CONVECT BAKE': oven(['CONVECT', 'BAKE'], 350, 175, { cook: true, delay: true, fan: true }),
  'BROIL HI': oven(['BROIL', 'HI'], 590, 310, { entry: false, limit: HOUR }),
  'BROIL LO': oven(['BROIL', 'LO'], 550, 288, { entry: false, limit: HOUR }),
  'PROOF': oven(['PROOF'], 86, 30, { entry: false, preheat: false, heats: false, delay: true, fan: true }),
  'WARM': oven(['WARM'], 150, 65, { entry: false, preheat: false, cook: true, delay: true, limit: 3 * HOUR }),
  'SELF': { lights: ['SELF', 'CLEAN'], f: 880, c: 471, clean: true, heats: true, delay: true },
  'STEAM': { lights: ['STEAM', 'CLEAN'], f: 200, c: 93, clean: true, heats: true, delay: true },
};

// What a mode pad selects, given what is already selected.
const PAD_MODE = {
  'PIZZA': () => 'PIZZA',
  'AIR FRY': () => 'AIR FRY',
  'BAKE': () => 'BAKE',
  'CONVECT ROAST': () => 'CONVECT ROAST',
  'CONVECT BAKE': () => 'CONVECT BAKE',
  'BROIL': (now) => (now === 'BROIL HI' ? 'BROIL LO' : 'BROIL HI'),
  'PROOF': (now) => (now === 'PROOF' ? 'WARM' : 'PROOF'),
  'CLEAN': (now) => (now === 'SELF' ? 'STEAM' : 'SELF'),
};

const SETTINGS = [
  { name: 'VOL', values: [0, 1, 2] },
  { name: 'DISP', values: [1, 2, 3] },
  { name: 'HOLD', values: ['OFF', 'ON'] },
  { name: 'SABB', values: ['OFF', 'ON'] },
  { name: 'DEG', values: ['F', 'C'] },
  { name: 'CAL', values: [-25, -20, -15, -10, -5, 0, 5, 10, 15, 20, 25], stops: true },
  { name: 'SALE', values: ['OFF', 'ON'] },
];

const SABBATH_TEMPS = { 1: 200, 2: 250, 3: 300, 4: 350, 5: 400 };
const SABBATH_TIMES = { 6: 1.5 * HOUR, 7: 2 * HOUR, 8: 3 * HOUR, 9: 4 * HOUR, 0: 5 * HOUR };

const two = (n) => String(n).padStart(2, '0');
const pair = (a, b) => `${two(a)}:${two(b)}`;
const rawDigits = (raw) => pair(Math.floor(raw / 100), raw % 100);
const rawMinutes = (raw) => Math.floor(raw / 100) * 60 + (raw % 100);
const clockDigits = (m) => pair(Math.floor(m / 60) % 12 || 12, m % 60);
const isPm = (m) => m >= 720;
const hoursLeft = (s) => { const m = Math.ceil(s / 60); return pair(Math.floor(m / 60), m % 60); };

// Typed clock time to minutes since midnight, or null if there is no such time.
function timeOfDay(raw, pm) {
  const h = Math.floor(raw / 100), m = raw % 100;
  if (h < 1 || h > 12 || m > 59) return null;
  return (h % 12) * 60 + m + (pm ? 720 : 0);
}

export function createGadget() {
  // Kept through a power cut.
  const saved = { VOL: 2, DISP: 3, HOLD: 'OFF', SABB: 'OFF', DEG: 'F', CAL: 0, SALE: 'OFF' };
  let on = true, temp = ROOM, doorLocked = false, tones = [], fraction = 0;

  // Lost in a power cut.
  let minutes, seconds, clockSet, timerLeft, ringing, ringAge, locked, warmZone, light;
  let entry, sel, job, ended, endedAge, menu, bake, cooktopAge;

  function reset() {
    minutes = 0; seconds = 0; clockSet = false;
    timerLeft = null; ringing = false; ringAge = 0;
    locked = false; warmZone = false; light = false;
    entry = null;   // digits being typed: { type, raw, pm, age }
    sel = null;     // mode chosen but not started: { key, set, typed, hours }
    job = null;     // mode waiting or running
    ended = false; endedAge = 0;
    menu = null;    // { index, editing, choice }
    bake = newBake();
    cooktopAge = 0;
  }
  function newBake() { return { temp: null, time: null, on: false, left: null, shown: false, lag: 0 }; }
  reset();

  const sabbath = () => saved.SABB === 'ON';
  const demo = () => saved.SALE === 'ON';
  const celsius = () => saved.DEG === 'C';
  const running = () => job !== null && job.wait === null;

  function tone(name) {
    if (sabbath() || saved.VOL === 0) return;
    // A repeating alarm nobody has collected yet only needs to be there once.
    if (tones.length && tones[tones.length - 1] === name && (name === 'alarm' || name === 'cook-end' || name === 'error')) return;
    tones.push(name);
  }

  // ---- Starting and stopping the oven ----

  function temperatureOk(s) {
    if (!MODES[s.key].entry) return true;
    const [low, high] = celsius() ? [78, 285] : [170, 550];
    return s.set >= low && s.set <= high;
  }

  // Things that stop a mode from starting right now.
  function blocked(key) {
    if (key === 'PROOF') return temp > PROOF_MAX;
    if (key === 'SELF') return locked || warmZone || temp > CLEAN_MAX;
    if (key === 'STEAM') return locked;
    return false;
  }

  function makeJob(s) {
    const mode = MODES[s.key];
    return {
      key: s.key, set: s.set, target: celsius() ? s.set * 9 / 5 + 32 : s.set,
      wait: null, at: null, age: 0, ran: 0, cookLeft: null, preheating: Boolean(mode.preheat),
      cycleLeft: mode.clean ? (s.key === 'SELF' ? s.hours * HOUR : HOUR / 2) : null,
    };
  }

  function begin() {
    job.wait = null;
    cooktopAge = 0;
    if (job.key === 'SELF') light = false;
  }

  function stopJob() {
    job = null;
    cooktopAge = 0;
    if (entry && (entry.type === 'cook' || entry.type === 'delay')) entry = null;
  }

  function choose(key) {
    return { key, set: celsius() ? MODES[key].c : MODES[key].f, typed: false, hours: 5 };
  }

  // ---- Pads ----

  function press(pad) {
    if (!on) return;
    if (ringing) { ringing = false; return tone('key'); }
    pad = String(pad);
    if (pad === 'LOCK') return tone('error');           // it has to be held
    if (locked && pad !== 'CLEAR') return tone('error');
    if (menu) return pressMenu(pad);
    if (sabbath()) return pressSabbath(pad);
    if (ended) {
      ended = false;
      if (pad === 'CLEAR') return tone('key');
    }
    if (/^[0-9]$/.test(pad)) return pressNumber(Number(pad));
    if (Object.hasOwn(PAD_MODE, pad)) return pressMode(pad);
    switch (pad) {
      case 'START': return pressStart();
      case 'CLEAR': return pressClear();
      case 'CLOCK': return pressClock();
      case 'TIMER': return pressTimer();
      case 'COOK TIME': return pressCookTime();
      case 'DELAY': return pressDelay();
      case 'SETTINGS': return pressSettings();
      case 'OVEN LIGHT':
        if (running() && (job.key === 'SELF' || job.key === 'PROOF')) return tone('error');
        light = !light;
        return tone('key');
      case 'WARM ZONE':
        warmZone = !warmZone;
        cooktopAge = 0;
        return tone('key');
      default: return tone('error');
    }
  }

  function hold(pad, secs = 0) {
    if (pad !== 'LOCK' || secs < 3 || !on || ringing) return press(pad);
    if (menu || sabbath()) return tone('error');
    locked = !locked;
    if (locked) entry = null;
    tone('key');
  }

  function pressNumber(d) {
    if (entry) {
      entry.raw = ((entry.raw ?? 0) * 10 + d) % 10000;
      return tone('key');
    }
    if (sel && MODES[sel.key].entry) {
      sel.set = sel.typed ? (sel.set * 10 + d) % 1000 : d;
      sel.typed = true;
      return tone('key');
    }
    if (sel && sel.key === 'SELF' && d >= 3 && d <= 5) {
      sel.hours = d;
      return tone('key');
    }
    tone('error');
  }

  function pressMode(pad) {
    if (job) return tone('error');
    entry = null;
    sel = choose(PAD_MODE[pad](sel && sel.key));
    tone('key');
  }

  function pressClear() {
    if (!entry && !sel && !job) return tone('error');
    entry = null;
    sel = null;
    stopJob();
    tone('key');
  }

  function pressClock() {
    if (entry && entry.type === 'clock') { entry.pm = !entry.pm; return tone('key'); }
    const timed = job && (job.wait !== null || job.cookLeft !== null || job.cycleLeft !== null);
    if (timed || timerLeft !== null) return tone('error');
    entry = { type: 'clock', raw: null, pm: isPm(minutes) };
    tone('key');
  }

  function pressTimer() {
    if (timerLeft !== null) timerLeft = null;
    else if (entry && entry.type === 'timer') entry = null;
    else entry = { type: 'timer', raw: null, age: 0 };
    tone('key');
  }

  function pressCookTime() {
    const key = sel ? sel.key : job && job.cookLeft === null ? job.key : null;
    const already = entry && entry.type === 'cook';
    if (!clockSet || !key || !MODES[key].cook || already) return tone('error');
    entry = { type: 'cook', raw: null };
    tone('key');
  }

  function pressDelay() {
    if (entry && entry.type === 'delay') { entry.pm = !entry.pm; return tone('key'); }
    if (!clockSet || !sel || !MODES[sel.key].delay) return tone('error');
    entry = { type: 'delay', raw: null, pm: isPm(minutes) };
    tone('key');
  }

  function pressStart() {
    if (entry) return { clock: enterClock, timer: enterTimer, cook: enterCookTime, delay: enterDelay }[entry.type]();
    if (!sel || !temperatureOk(sel) || blocked(sel.key)) return tone('error');
    job = makeJob(sel);
    sel = null;
    begin();
    tone('start');
  }

  function enterClock() {
    const raw = entry.raw ?? Number(clockDigits(minutes).replace(':', ''));
    const time = timeOfDay(raw, entry.pm);
    if (time === null) return tone('error');
    minutes = time; seconds = 0; clockSet = true; entry = null;
    tone('key');
  }

  function enterTimer() {
    const mins = rawMinutes(entry.raw ?? 0);
    if (mins > MAX_MINUTES) return tone('error');
    entry = null;
    if (mins === 0) return tone('key');
    timerLeft = mins * 60;
    tone('start');
  }

  function enterCookTime() {
    const mins = rawMinutes(entry.raw ?? 0);
    if (mins === 0 || mins > MAX_MINUTES) return tone('error');
    if (sel) {
      if (!temperatureOk(sel) || blocked(sel.key)) return tone('error');
      job = makeJob(sel);
      sel = null;
      begin();
    }
    job.cookLeft = mins * 60;
    entry = null;
    tone('start');
  }

  function enterDelay() {
    const at = entry.raw === null ? minutes : timeOfDay(entry.raw, entry.pm);
    if (at === null || !temperatureOk(sel)) return tone('error');
    const ahead = (at - minutes + 1440) % 1440;
    if (ahead === 0 || ahead > MAX_MINUTES) return tone('error');
    job = makeJob(sel);
    job.wait = ahead * 60 - seconds;
    job.at = at;
    sel = null;
    entry = null;
    tone('start');
  }

  // ---- Settings: 5 is "+" and 0 is "–" ----

  function pressSettings() {
    if (job) return tone('error');
    sel = null;
    entry = null;
    menu = { index: 0, editing: false, choice: 0 };
    tone('key');
  }

  function pressMenu(pad) {
    const item = SETTINGS[menu.index];
    if (pad === 'CLEAR' || pad === 'SETTINGS') { menu = null; return tone('key'); }
    if (pad === '5' || pad === '0') {
      const step = pad === '5' ? 1 : -1;
      if (!menu.editing) {
        menu.index = (menu.index + step + SETTINGS.length) % SETTINGS.length;
        return tone('key');
      }
      const next = menu.choice + step, count = item.values.length;
      if (item.stops && (next < 0 || next >= count)) return tone('error');
      menu.choice = (next + count) % count;
      return tone('key');
    }
    if (pad === 'START') {
      if (!menu.editing) {
        menu.editing = true;
        menu.choice = item.values.indexOf(saved[item.name]);
        return tone('key');
      }
      menu.editing = false;
      saved[item.name] = item.values[menu.choice];
      if (item.name === 'SABB') {
        bake = newBake();
        if (sabbath()) { timerLeft = null; light = false; warmZone = false; ended = false; tones = []; }
      }
      return tone('key');
    }
    tone('error');
  }

  // ---- Sabbath mode (always silent) ----

  function pressSabbath(pad) {
    if (pad === 'SETTINGS') { if (!bake.on) pressSettings(); return; }
    if (Object.hasOwn(SABBATH_TEMPS, pad)) { bake.temp = SABBATH_TEMPS[pad]; return; }
    if (Object.hasOwn(SABBATH_TIMES, pad)) { if (!bake.on) bake.time = SABBATH_TIMES[pad]; return; }
    if (pad === 'START' && bake.temp !== null && !bake.on) {
      bake.on = true;
      bake.left = bake.time;
      bake.lag = 0;
    }
    if (pad === 'CLEAR') stopBake();
  }

  function stopBake() {
    bake.on = false; bake.temp = null; bake.time = null; bake.left = null; bake.lag = 0;
  }

  // ---- Time ----

  function tick(secs = 1) {
    fraction += secs;
    while (fraction >= 1) { fraction -= 1; second(); }
  }

  function second() {
    if (on) {
      if (clockSet && ++seconds === 60) { seconds = 0; minutes = (minutes + 1) % 1440; }
      tickTimer();
      if (ended && ++endedAge % 10 === 0) tone('cook-end');
      if (job) tickJob();
      if (sabbath()) tickSabbath();
    }
    tickTemperature();
  }

  function tickTimer() {
    if (entry && entry.type === 'timer' && entry.raw === null && ++entry.age >= EMPTY_TIMER_WAIT) entry = null;
    if (ringing) { if (++ringAge % 2 === 0) tone('alarm'); return; }
    if (timerLeft !== null && --timerLeft <= 0) {
      timerLeft = null; ringing = true; ringAge = 0;
      tone('alarm');
    }
  }

  function tickJob() {
    job.age++;
    if (job.wait !== null) {
      if (--job.wait > 0) return;
      if (blocked(job.key)) { stopJob(); return tone('error'); }
      begin();
      return tone('cook-start');
    }
    job.ran++;
    if (job.cycleLeft !== null) return tickClean();
    if (job.cookLeft !== null) {
      if (--job.cookLeft > 0) return;
      tone('cook-end');
      stopJob();
      if (saved.HOLD === 'ON') job = makeJob(choose('WARM'));
      else { ended = true; endedAge = 0; }
      return;
    }
    if (job.ran >= MODES[job.key].limit) { stopJob(); tone('cook-end'); }
  }

  function tickClean() {
    if (job.key === 'SELF') {
      if (job.ran >= DOOR_LOCK_AFTER) doorLocked = true;
      if (warmZone) {
        cooktopAge++;
        if (cooktopAge % 3 === 0) tone('error');
        if (cooktopAge >= 120) return stopJob();
      }
    }
    if (--job.cycleLeft <= 0) { stopJob(); tone('cook-end'); }
  }

  function tickSabbath() {
    if (bake.on && bake.left !== null && --bake.left <= 0) stopBake();
    if (bake.shown === bake.on) bake.lag = 0;
    else if (++bake.lag >= SABBATH_LAG) { bake.shown = bake.on; bake.lag = 0; }
  }

  function tickTemperature() {
    let target = ROOM;
    if (on && !demo()) {
      if (running()) target = job.target;
      else if (sabbath() && bake.on) target = bake.temp;
    }
    if (temp < target) temp = Math.min(target, temp + HEAT_RATE);
    else temp = Math.max(target, temp - COOL_RATE);

    if (running() && job.preheating && !demo() && temp >= job.target) {
      job.preheating = false;
      tone('preheat-done');
    }
    if (on && doorLocked && !(running() && job.key === 'SELF') && temp <= UNLOCK_AT) doorLocked = false;
  }

  function power(state) {
    state = Boolean(state);
    if (state === on) return;
    on = state;
    reset();
  }

  // ---- Display ----

  function view() {
    if (!on) return { dark: true, digits: '', flash: false, right: '', lights: [], heating: false, fan: false, ovenLight: false };
    const mode = running() ? MODES[job.key] : null;
    const heating = !demo() && Boolean((mode && mode.heats) || (sabbath() && bake.on));
    const out = {
      dark: false, digits: '', flash: false, right: '', lights: [], heating,
      fan: Boolean(mode && mode.fan),
      ovenLight: light || Boolean(running() && job.key === 'PROOF'),
    };
    const lights = out.lights;
    if (locked || doorLocked) lights.push('LOCK');
    if (doorLocked) lights.push('DOOR LOCKED');
    if (sabbath()) lights.push(bake.shown ? '] [' : ']');
    if (menu) { showMenu(out); return out; }
    if (sabbath()) return out;

    if (warmZone) lights.push('WARMING ZONE');
    if (timerLeft !== null || ringing) lights.push('TIMER');
    if (job && job.wait !== null) lights.push('DELAY START');
    const active = sel || job;
    if (active) {
      lights.push(...MODES[active.key].lights);
      if (!MODES[active.key].clean) {
        const preheating = running() && job.preheating;
        out.right = String(preheating ? Math.floor(celsius() ? (temp - 32) * 5 / 9 : temp) : active.set);
        lights.push(celsius() ? '°C' : '°F');
      }
    }
    showDigits(out);
    return out;
  }

  function showMenu(out) {
    const item = SETTINGS[menu.index];
    out.digits = item.name;
    if (!menu.editing) return;
    const value = item.values[menu.choice];
    if (item.name !== 'CAL') { out.right = String(value); return; }
    out.right = two(Math.abs(value));
    if (value < 0) out.lights.push('-');
    out.lights.push('°F');
  }

  function showDigits(out) {
    const lights = out.lights;
    const show = (digits, ...units) => { out.digits = digits; lights.push(...units); };
    const showTime = (m) => show(clockDigits(m), isPm(m) ? 'PM' : 'AM');

    if (ringing) return show('00:00', 'MIN', 'SEC');
    if (entry) {
      if (entry.type === 'timer' || entry.type === 'cook') return show(rawDigits(entry.raw ?? 0), 'HR', 'MIN');
      out.flash = true;
      return show(entry.raw === null ? clockDigits(minutes) : rawDigits(entry.raw), entry.pm ? 'PM' : 'AM');
    }
    if (ended) return show('00:00', 'HR', 'MIN');
    if (sel && MODES[sel.key].clean) return show(sel.key === 'SELF' ? pair(sel.hours, 0) : '00:30', 'HR', 'MIN');
    if (timerLeft !== null) {
      if (timerLeft >= HOUR) return show(pair(Math.floor(timerLeft / HOUR), Math.floor(timerLeft / 60) % 60), 'HR', 'MIN');
      return show(pair(Math.floor(timerLeft / 60), timerLeft % 60), 'MIN', 'SEC');
    }
    if (job && job.wait !== null) return showTime(job.age % 6 < 3 ? minutes : job.at);
    if (job && job.cookLeft !== null) return show(hoursLeft(job.cookLeft), 'HR', 'MIN');
    if (job && job.cycleLeft !== null) return show(hoursLeft(job.cycleLeft), 'HR', 'MIN');
    out.flash = !clockSet;
    showTime(minutes);
  }

  const takeTones = () => { const t = tones; tones = []; return t; };
  return { press, hold, tick, power, view, takeTones };
}
