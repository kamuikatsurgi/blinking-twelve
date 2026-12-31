const MAX_TIME = 99 * 60 + 59;
const STEP = 30;

// Seconds before steam is detected, then seconds counted down. All invented.
const SENSOR = {
  'Sc-1': [60, 120], 'Sc-2': [120, 120], 'Sc-3': [180, 180], 'Sc-4': [150, 150],
  'Sc-5': [60, 90], 'Sc-6': [180, 240], 'Sc-7': [240, 720],
  'Sr-1': [45, 45], 'Sr-2': [90, 90], 'Sr-3': [75, 75], 'Sr-4': [30, 30], 'Sr-5': [25, 20],
  Pop: [60, 90],
};
// Heaviest weight in tenths of a pound (from the manual); seconds per tenth (invented).
const DEFROST = {
  dEF1: { max: 60, rate: 36 }, dEF2: { max: 60, rate: 36 },
  dEF3: { max: 40, rate: 36 }, dEF4: { max: 20, rate: 18 },
};
const MENUS = {
  'SENSOR COOK': ['Sc-1', 'Sc-2', 'Sc-3', 'Sc-4', 'Sc-5', 'Sc-6', 'Sc-7'],
  'SENSOR REHEAT': ['Sr-1', 'Sr-2', 'Sr-3', 'Sr-4', 'Sr-5'],
  POPCORN: ['Pop'],
  DEFROST: ['dEF1', 'dEF2', 'dEF3', 'dEF4'],
};

const two = (n) => String(n).padStart(2, '0');
const clockText = (s) => `${two(Math.floor(s / 60))}:${two(s % 60)}`;
const entryText = (buf) => { const p = buf.padStart(4, '0'); return `${p.slice(0, 2)}:${p.slice(2)}`; };
const entrySeconds = (buf) => {
  const p = buf.padStart(4, '0');
  return Math.min(Number(p.slice(0, 2)) * 60 + Number(p.slice(2)), MAX_TIME);
};

export function createGadget() {
  let on = true;
  let door = false;
  let tones = [];
  let part = 0; // part of a second not yet counted

  // Modes: clockMode, clockSet, idle, cookTime, power, select, weight,
  // timerSet, timerRun, cook, paused, end
  let mode, buf, code, level, job, left, endKind, endFor;
  let clock, clockSecs, h24, pendingH24, modeFixed, locked, locShow;

  const tone = (t) => { tones.push(t); };
  const error = () => tone('error');

  function idle() {
    mode = 'idle';
    buf = ''; code = ''; level = 10; job = null; left = 0; endKind = ''; endFor = 0;
  }

  function plugIn() {
    idle();
    clock = null; clockSecs = 0;
    h24 = false; pendingH24 = false; modeFixed = false;
    locked = false; locShow = 0;
    part = 0;
    mode = 'clockMode';
  }

  function startCook(next) {
    if (door) return error();
    job = next;
    left = next.left;
    mode = 'cook';
    tone('start');
  }

  function finish(kind) {
    idle();
    mode = 'end';
    endKind = kind;
    tone(kind === 'timer' ? 'alarm' : 'cook-end');
  }

  function pressDoor() {
    door = !door;
    if (!door) return;
    if (mode === 'cook') {
      if (job.sensing > 0) idle();
      else mode = 'paused';
    } else if (mode === 'end' && endKind === 'cook') {
      idle();
    }
  }

  function pressDigit(d) {
    if (mode === 'idle' || mode === 'clockMode') { idle(); mode = 'cookTime'; buf = d; return tone('key'); }
    if (mode === 'power') { level = Number(d); return tone('key'); }
    const room = { cookTime: 4, timerSet: 4, clockSet: 4, weight: 2 }[mode];
    if (!room || buf.length >= room) return error();
    buf += d;
    tone('key');
  }

  function setClock() {
    const p = buf.padStart(4, '0');
    const h = Number(p.slice(0, 2));
    const m = Number(p.slice(2));
    const ok = buf !== '' && m < 60 && (pendingH24 ? h < 24 : h >= 1 && h <= 12);
    buf = ok ? buf : '';
    if (!ok) return error();
    h24 = pendingH24;
    modeFixed = true;
    clock = (h24 ? h : h % 12) * 60 + m;
    clockSecs = 0;
    idle();
    tone('key');
  }

  function pressStart() {
    switch (mode) {
      case 'clockMode': mode = 'clockSet'; buf = ''; return tone('key');
      case 'clockSet': return setClock();
      case 'idle': return startCook({ kind: 'cook', level: 10, left: STEP, sensing: 0 });
      case 'cookTime':
      case 'power': {
        const secs = entrySeconds(buf);
        if (!secs) { if (mode === 'cookTime') buf = ''; return error(); }
        return startCook({ kind: 'cook', level, left: secs, sensing: 0 });
      }
      case 'select':
        if (DEFROST[code]) { mode = 'weight'; buf = ''; return tone('key'); }
        return startCook({ kind: 'sensor', level: 10, sensing: SENSOR[code][0], left: SENSOR[code][1] });
      case 'weight': {
        const weight = Number(buf);
        const { max, rate } = DEFROST[code];
        if (!weight || weight > max) { buf = ''; return error(); }
        const secs = weight * rate;
        return startCook({ kind: 'defrost', level: 3, left: secs, sensing: 0, chimeAt: Math.floor(secs / 2) });
      }
      case 'timerSet': {
        const secs = entrySeconds(buf);
        if (!secs) { buf = ''; return error(); }
        left = secs;
        mode = 'timerRun';
        return tone('start');
      }
      case 'cook':
        if (job.sensing > 0 || left >= MAX_TIME) return error();
        left = Math.min(left + STEP, MAX_TIME);
        return tone('key');
      case 'paused':
        if (door) return error();
        mode = 'cook';
        return tone('start');
      default: return error();
    }
  }

  function pressClear() {
    if (mode === 'cook' && job.sensing === 0) mode = 'paused';
    else idle();
    tone('key');
  }

  function pressTimer() {
    if (mode === 'clockMode') {
      if (modeFixed) return error();
      pendingH24 = !pendingH24;
      return tone('key');
    }
    if (mode === 'idle') { mode = 'timerSet'; buf = ''; return tone('key'); }
    if (mode === 'timerSet' || mode === 'timerRun') { idle(); return tone('key'); }
    error();
  }

  function pressMenu(pad) {
    if (!['idle', 'clockMode', 'select'].includes(mode)) return error();
    const list = MENUS[pad];
    const at = mode === 'select' ? list.indexOf(code) : -1;
    if (at >= 0 && list.length === 1) return error();
    idle();
    mode = 'select';
    code = list[(at + 1) % list.length];
    tone('key');
  }

  function refuseLocked() {
    locShow = 1;
    error();
  }

  function press(pad) {
    if (!on) return;
    if (pad === 'DOOR OPEN') return pressDoor();
    if (locked) return refuseLocked();
    if (mode === 'end') { idle(); return tone('key'); }
    if (/^[0-9]$/.test(pad)) return pressDigit(String(pad));
    if (pad === 'START') return pressStart();
    if (pad === 'CLEAR') return pressClear();
    if (pad === 'TIMER') return pressTimer();
    if (pad === 'POWER LEVEL') {
      if (mode === 'cookTime' && entrySeconds(buf) > 0) { mode = 'power'; level = 10; return tone('key'); }
      if (mode === 'power' && level !== 10) { level = 10; return tone('key'); }
      return error();
    }
    if (Object.hasOwn(MENUS, pad)) return pressMenu(pad);
    error();
  }

  function hold(pad, seconds = 3) {
    if (!on) return;
    if (seconds < 3 || (pad !== 'CLEAR' && pad !== 'TIMER')) return press(pad);
    if (pad === 'CLEAR' && locked) {
      locked = false;
      locShow = 0;
      return tone('key');
    }
    if (locked) return refuseLocked();
    const busy = ['cook', 'paused', 'timerRun'].includes(mode);
    if (pad === 'CLEAR') {
      if (busy) return pressClear();
      idle();
      locked = true;
      locShow = 1;
      return tone('key');
    }
    if (busy) return error();
    idle();
    mode = 'clockMode';
    pendingH24 = h24;
    tone('key');
  }

  function second() {
    if (clock !== null && ++clockSecs >= 60) { clockSecs = 0; clock = (clock + 1) % 1440; }
    if (locShow > 0) locShow--;
    if (mode === 'timerRun') {
      if (--left <= 0) finish('timer');
    } else if (mode === 'cook') {
      if (job.sensing > 0) { job.sensing--; return; }
      left--;
      if (left <= 0) return finish('cook');
      if (job.kind === 'defrost' && !job.chimed && left <= job.chimeAt) { job.chimed = true; tone('alarm'); }
    } else if (mode === 'end' && endKind === 'cook') {
      if (++endFor % 60 === 0) tone('cook-end');
    }
  }

  function tick(seconds = 1) {
    if (!on) return;
    part += seconds;
    while (part >= 1 - 1e-9) { part = Math.max(0, part - 1); second(); }
  }

  function power(state) {
    if (Boolean(state) === on) return;
    on = Boolean(state);
    plugIn();
  }

  function timeOfDay() {
    if (clock === null) return '';
    const h = Math.floor(clock / 60);
    return `${two(h24 ? h : h % 12 || 12)}:${two(clock % 60)}`;
  }

  function digits() {
    if (locShow > 0) return 'Loc';
    switch (mode) {
      case 'clockMode': return pendingH24 ? '24H' : '12H';
      case 'clockSet':
      case 'cookTime':
      case 'timerSet': return entryText(buf);
      case 'power': return level === 10 ? 'P-HI' : `P-${level}0`;
      case 'select': return code;
      case 'weight': return buf || '0';
      case 'cook': return job.sensing > 0 ? code : clockText(left);
      case 'paused':
      case 'timerRun': return clockText(left);
      case 'end': return 'End';
      default: return timeOfDay();
    }
  }

  function lights() {
    const lit = [];
    const active = mode === 'cook' || mode === 'paused';
    if (DEFROST[code]) lit.push('DEFROST');
    else if (code) lit.push('SENSOR');
    if (active) lit.push('COOK');
    if (mode === 'weight') lit.push('LBS');
    if (mode === 'timerSet' || mode === 'timerRun') lit.push('TIMER');
    if (locked) lit.push('LOCK');
    return lit;
  }

  function view() {
    if (!on) {
      return { dark: true, digits: '', flash: false, right: '', lights: [], heating: false, fan: false, ovenLight: false };
    }
    const cooking = mode === 'cook';
    return {
      dark: false, digits: digits(), flash: false, right: '', lights: lights(),
      heating: cooking && job.level > 0, fan: cooking, ovenLight: cooking || door,
    };
  }

  const takeTones = () => { const t = tones; tones = []; return t; };

  plugIn();
  return { press, hold, tick, power, view, takeTones };
}
