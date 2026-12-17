// Every sound is synthesised on the spot. No files.
let ctx = null, master = null, noiseBuf = null, rollGain = null, slurpGain = null, volume = 0.6;
const ear = { p: [0, 0, 0], right: [1, 0, 0] };

export function initAudio() {
  if (ctx) { ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain();
  const comp = ctx.createDynamicsCompressor();
  master.gain.value = volume;
  master.connect(comp).connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const loop = (type, f, q) => {
    const s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = 0;
    s.connect(b).connect(g).connect(master); s.start();
    return { g, b };
  };
  rollGain = loop('lowpass', 160, 2);
  slurpGain = loop('bandpass', 900, 6);
}
export const setVolume = (v) => { volume = v; if (master) master.gain.value = v; };
export const setEar = (p, right) => { ear.p = p; ear.right = right; };
export function setLoops(roll, slurp, t) {
  if (!ctx) return;
  rollGain.g.gain.setTargetAtTime(Math.min(roll / 40, 0.8), ctx.currentTime, 0.05);
  rollGain.b.frequency.setTargetAtTime(90 + roll * 9, ctx.currentTime, 0.05);
  slurpGain.g.gain.setTargetAtTime(slurp ? 0.5 : 0, ctx.currentTime, 0.03);
  slurpGain.b.frequency.value = 800 + Math.sin(t * 40) * 350;
}

// routes a sound through distance and stereo position
function out(at, gain) {
  const g = ctx.createGain(), p = ctx.createStereoPanner();
  let v = gain;
  if (at) {
    const d = [at[0] - ear.p[0], at[1] - ear.p[1], at[2] - ear.p[2]], l = Math.hypot(...d);
    v *= 1 / (1 + (l / 16) ** 2);
    if (v < 0.004) return null;
    p.pan.value = Math.max(-0.8, Math.min(0.8, ((d[0] * ear.right[0] + d[1] * ear.right[1] + d[2] * ear.right[2]) / (l + 6)) * 0.9));
  }
  g.gain.value = v;
  g.connect(p).connect(master);
  return g;
}
function tone(o, { type = 'sine', f = 440, to = f, t = 0.15, v = 0.3, delay = 0, wob = 0, wobF = 20 }) {
  const s = ctx.createOscillator(), g = ctx.createGain(), n = ctx.currentTime + delay;
  s.type = type;
  s.frequency.setValueAtTime(Math.max(20, f), n);
  s.frequency.exponentialRampToValueAtTime(Math.max(20, to), n + t);
  if (wob) { const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = wobF; lg.gain.value = wob; l.connect(lg).connect(s.frequency); l.start(n); l.stop(n + t); }
  g.gain.setValueAtTime(0.0001, n);
  g.gain.linearRampToValueAtTime(v, n + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, n + t);
  s.connect(g).connect(o);
  s.start(n); s.stop(n + t + 0.02);
}
function noise(o, { f = 1000, to = f, q = 1, t = 0.15, v = 0.3, type = 'bandpass', delay = 0 }) {
  const s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain(), n = ctx.currentTime + delay;
  s.buffer = noiseBuf; b.type = type; b.Q.value = q;
  b.frequency.setValueAtTime(f, n);
  b.frequency.exponentialRampToValueAtTime(Math.max(30, to), n + t);
  g.gain.setValueAtTime(v, n);
  g.gain.exponentialRampToValueAtTime(0.0001, n + t);
  s.connect(b).connect(g).connect(o);
  s.start(n, Math.random() * 0.5); s.stop(n + t + 0.02);
}

const play = (at, gain, fn) => { if (!ctx || ctx.state !== 'running') return; const o = out(at, gain); if (o) fn(o); };
// bigger blobs sound deeper
const deep = (r) => 1 / Math.pow(Math.max(r, 0.5), 0.75);

export const sfx = {
  shot(w, at, r = 1) {
    const k = deep(r) * (0.94 + Math.random() * 0.12);
    play(at, 0.55, (o) => [
      () => { tone(o, { f: 900 * k, to: 220 * k, t: 0.07, v: 0.4, type: 'triangle' }); noise(o, { f: 2500, t: 0.03, v: 0.2 }); },
      () => { noise(o, { f: 900 * k, to: 200, t: 0.28, v: 1.1, q: 0.6 }); tone(o, { f: 260 * k, to: 60, t: 0.2, v: 0.5, type: 'square' }); },
      () => { tone(o, { f: 1700 * k, to: 90 * k, t: 0.45, v: 0.5, type: 'sawtooth' }); noise(o, { f: 4000, to: 400, t: 0.3, v: 0.5 }); tone(o, { f: 80, to: 40, t: 0.3, v: 0.8 }); },
      () => { tone(o, { f: 150 * k, to: 70 * k, t: 0.36, v: 0.6, type: 'sawtooth', wob: 30, wobF: 28 }); noise(o, { f: 300, to: 100, t: 0.2, v: 0.6 }); },
      () => { for (let i = 0; i < 3; i++) tone(o, { f: (210 + i * 35) * k, to: 260 * k, t: 0.5, v: 0.14, type: 'sawtooth', wob: 40, wobF: 31 + i * 5, delay: i * 0.04 }); },
      () => { tone(o, { f: 90 * k, to: 420 * k, t: 0.35, v: 0.5 }); },
      () => { tone(o, { f: 500 * k, to: 1500 * k, t: 0.12, v: 0.35, type: 'square' }); tone(o, { f: 1500 * k, to: 500 * k, t: 0.14, v: 0.25, type: 'square', delay: 0.1 }); },
      () => {},
      () => { tone(o, { f: 190 * k, to: 70 * k, t: 0.25, v: 0.8 }); noise(o, { f: 260, to: 90, t: 0.7, v: 0.8, type: 'lowpass' }); },
      () => { tone(o, { f: 300 * k, to: 480 * k, t: 0.12, v: 0.3, type: 'triangle' }); noise(o, { f: 900, t: 0.08, v: 0.3 }); },
    ][w]());
  },
  fart: (at, r = 1) => play(at, 1.2, (o) => { const k = deep(r); tone(o, { f: 170 * k, to: 62 * k, t: 0.75, v: 0.7, type: 'sawtooth', wob: 45 * k, wobF: 27 }); tone(o, { f: 120 * k, to: 90 * k, t: 0.6, v: 0.5, type: 'square', wob: 38 * k, wobF: 19 }); noise(o, { f: 420, to: 160, t: 0.6, v: 0.5, q: 3 }); }),
  quack: (at) => play(at, 0.9, (o) => [0, 0.17].forEach((d) => { tone(o, { f: 560, to: 330, t: 0.14, v: 0.5, type: 'sawtooth', wob: 60, wobF: 55, delay: d }); noise(o, { f: 1300, to: 800, t: 0.12, v: 0.3, q: 5, delay: d }); })),
  chomp: (at) => play(at, 0.8, (o) => { noise(o, { f: 700, to: 250, t: 0.09, v: 0.8, q: 2 }); tone(o, { f: 170, to: 80, t: 0.12, v: 0.6, delay: 0.05 }); }),
  goal: (good) => play(null, 0.6, (o) => (good ? [392, 523, 659, 784, 1047] : [392, 349, 311, 233]).forEach((f, i) => tone(o, { f, t: 0.28, v: 0.35, type: good ? 'triangle' : 'sawtooth', delay: i * 0.1 }))),
  infect: (at) => play(at, 0.9, (o) => { tone(o, { f: 160, to: 900, t: 0.35, v: 0.45, wob: 80, wobF: 13 }); for (let i = 0; i < 5; i++) tone(o, { f: 300 + Math.random() * 500, to: 700, t: 0.06, v: 0.3, delay: 0.1 + i * 0.07 }); }),
  beep: (at, hot) => play(at, 0.55, (o) => tone(o, { f: hot ? 1500 : 1050, t: 0.07, v: 0.5, type: 'square' })),
  jump: (at, r) => play(at, 0.35, (o) => tone(o, { f: 230 * deep(r), to: 520 * deep(r), t: 0.14, v: 0.5 })),
  puff: (at, r) => play(at, 0.4, (o) => { noise(o, { f: 700, to: 1800, t: 0.18, v: 0.6 }); tone(o, { f: 320 * deep(r), to: 760 * deep(r), t: 0.15, v: 0.3 }); }),
  land: (at, r) => play(at, 0.5, (o) => { tone(o, { f: 130 * deep(r), to: 45, t: 0.16, v: 0.7 }); }),
  boing: (at, r) => play(at, 0.5, (o) => tone(o, { f: 180 * deep(r), to: 520 * deep(r), t: 0.4, v: 0.5, wob: 60, wobF: 17 })),
  slam: (at, r) => play(at, 1, (o) => { tone(o, { f: 110 * deep(r), to: 28, t: 0.5, v: 1 }); noise(o, { f: 400, to: 60, t: 0.4, v: 0.9, type: 'lowpass' }); }),
  boom: (at) => play(at, 1.1, (o) => { noise(o, { f: 900, to: 50, t: 0.6, v: 1, type: 'lowpass' }); tone(o, { f: 120, to: 30, t: 0.5, v: 0.9 }); }),
  launch: (at) => play(at, 0.7, (o) => { tone(o, { f: 120, to: 1300, t: 0.6, v: 0.4, type: 'sawtooth' }); noise(o, { f: 500, to: 4000, t: 0.7, v: 0.5 }); }),
  hit: (a) => play(null, 0.32, (o) => { tone(o, { f: 700 + Math.min(a, 60) * 12, to: 1100 + a * 10, t: 0.06, v: 0.5, type: 'square' }); }),
  ouch: (r) => play(null, 0.4, (o) => { tone(o, { f: 420 * deep(r), to: 160 * deep(r), t: 0.14, v: 0.5, type: 'sawtooth' }); }),
  eat: (at, big) => play(at, big ? 0.6 : 0.3, (o) => { for (let i = 0; i < (big ? 4 : 2); i++) tone(o, { f: 320 + i * 110, to: 560 + i * 120, t: 0.07, v: 0.4, delay: i * 0.06 }); }),
  pop: (at, r) => play(at, 0.9, (o) => { tone(o, { f: 700 * deep(r), to: 90, t: 0.18, v: 0.7, type: 'triangle' }); noise(o, { f: 1800, to: 300, t: 0.3, v: 0.7 }); for (let i = 0; i < 5; i++) tone(o, { f: 300 + Math.random() * 500, to: 120, t: 0.08, v: 0.25, delay: 0.05 + i * 0.05 }); }),
  kill: () => play(null, 0.45, (o) => [523, 659, 784, 1047].forEach((f, i) => tone(o, { f, t: 0.16, v: 0.4, type: 'triangle', delay: i * 0.07 }))),
  lick: (at) => play(at, 0.5, (o) => { noise(o, { f: 600, to: 2400, t: 0.12, v: 0.5, q: 4 }); tone(o, { f: 300, to: 900, t: 0.1, v: 0.3 }); }),
  swap: () => play(null, 0.5, (o) => { tone(o, { f: 300, to: 1800, t: 0.25, v: 0.4, wob: 90, wobF: 40 }); }),
  well: (at) => play(at, 0.9, (o) => { tone(o, { f: 60, to: 180, t: 2.8, v: 0.6, type: 'sawtooth', wob: 14, wobF: 9 }); }),
  taunt(at, r) { // a scream, pitched by how big you are
    const k = deep(r) * (0.9 + Math.random() * 0.3);
    play(at, 0.9, (o) => { tone(o, { f: 620 * k, to: 820 * k, t: 0.6, v: 0.4, type: 'sawtooth', wob: 70 * k, wobF: 11 }); tone(o, { f: 930 * k, to: 1200 * k, t: 0.55, v: 0.18, type: 'square', wob: 90 * k, wobF: 13 }); });
  },
  event: () => play(null, 0.5, (o) => [392, 523, 392, 659].forEach((f, i) => tone(o, { f, t: 0.2, v: 0.35, type: 'square', delay: i * 0.12 }))),
  tick: () => play(null, 0.3, (o) => tone(o, { f: 900, t: 0.06, v: 0.5, type: 'square' })),
  end: () => play(null, 0.6, (o) => [523, 523, 523, 698, 880, 1047].forEach((f, i) => tone(o, { f, t: i > 2 ? 0.5 : 0.14, v: 0.35, type: 'triangle', delay: [0, 0.15, 0.3, 0.45, 0.6, 0.75][i] }))),
  pick: () => play(null, 0.2, (o) => tone(o, { f: 500, to: 700, t: 0.05, v: 0.4, type: 'triangle' })),
};
