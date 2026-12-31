const two = (n) => String(n).padStart(2, '0');

export function createGadget() {
  let on = true, left = 0, running = false, ringing = false, tones = [];
  const tone = (t) => tones.push(t);

  function press(pad) {
    if (!on) return;
    if (ringing) { ringing = false; tone('key'); return; }
    if (pad === 'MIN') { if (running) return tone('error'); left = Math.min(left + 60, 99 * 60); return tone('key'); }
    if (pad === 'START') { if (!left) return tone('error'); running = !running; return tone('start'); }
    if (pad === 'CLEAR') { left = 0; running = false; return tone('key'); }
    throw new Error(`No such pad: ${pad}`);
  }
  function hold(pad) { press(pad); }
  function tick(seconds = 1) {
    for (let i = 0; i < seconds; i++) {
      if (on && running && --left === 0) { running = false; ringing = true; tone('alarm'); }
    }
  }
  function power(state) {
    if (state && !on) { left = 0; running = ringing = false; }
    on = state;
  }
  function view() {
    if (!on) return { dark: true, digits: '', flash: false, right: '', lights: [], heating: false, fan: false, ovenLight: false };
    return { dark: false, digits: `${two(Math.floor(left / 60))}:${two(left % 60)}`, flash: ringing, right: '',
             lights: running ? ['ON'] : [], heating: false, fan: false, ovenLight: false };
  }
  const takeTones = () => { const t = tones; tones = []; return t; };
  return { press, hold, tick, power, view, takeTones };
}
