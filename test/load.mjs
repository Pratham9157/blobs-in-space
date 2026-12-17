// Connects many fake humans to a running server: node test/load.mjs [ws://host:port] [clients]
import WebSocket from 'ws';
import { packState, unpackSnap, F } from '../shared/proto.js';
import { newBody, stepPlayer, solveAim, muzzle } from '../shared/physics.js';
import { nearest, upAt } from '../shared/world.js';
import { add, sub, norm, dist, reject } from '../shared/vec.js';
const url = process.argv[2] || 'ws://localhost:3000', N = Number(process.argv[3]) || 20;
let bytes = 0, snaps = 0, hits = 0, shots = 0, pops = 0, bad = 0, imps = 0;
const bots = [];
for (let i = 0; i < N; i++) {
  const ws = new WebSocket(`${url}/api/ws?room=${process.argv[4] || 'load'}`), c = { ws, id: 0, epoch: 0, body: null, snap: [], mass: 100, fireAt: 0, wep: [0, 1, 2, 3, 4, 5, 6, 8, 9][i % 9] };
  ws.binaryType = 'arraybuffer';
  ws.on('open', () => ws.send(JSON.stringify({ t: 'join', name: 'L' + i, color: 0xff5a5f, hat: 'cone' })));
  ws.on('message', (d, bin) => {
    if (bin) { bytes += d.byteLength; snaps++; c.snap = unpackSnap(d).list; return; }
    bytes += d.length;
    const m = JSON.parse(d);
    for (const e of Array.isArray(m) ? m : [m]) {
      if (e.t === 'init' && e.id) { c.id = e.id; c.wep = e.guns[0]; c.epoch = e.spawn.e; c.body = newBody(e.spawn.p, upAt(nearest(e.spawn.p).pl, e.spawn.p)); }
      if (e.t === 'tp' && e.id === c.id) { c.epoch = e.e; c.body = newBody(e.p, upAt(nearest(e.p).pl, e.p)); c.body.v = e.v; }
      if (e.t === 'guns' && e.id === c.id) c.wep = e.g.find((w) => w !== 7) ?? 0;
      if (e.t === 'imp' && c.body) { c.body.v = add(c.body.v, e.v); if (i === 0) imps++; }
      if (i === 0) { if (e.t === 'hit') hits++; if (e.t === 'shot') shots++; if (e.t === 'pop') pops++; }
    }
  });
  ws.on('error', () => bad++);
  bots.push(c);
}
let t = 0;
const iv = setInterval(() => {
  t += 1 / 30;
  for (const c of bots) {
    if (!c.body || c.ws.readyState !== 1) continue;
    const b = c.body;
    stepPlayer(b, { x: 0.4, z: 0.8, jump: Math.random() < 0.02, roll: false, slam: false }, 1 / 30, { g: 1, speed: 1, wells: [] });
    b.ev.length = 0;
    const foe = c.snap.filter((o) => o.id !== c.id && !(o.flags & F.DEAD)).sort((x, y) => dist(x.p, b.p) - dist(y.p, b.p))[0];
    const look = foe ? norm(sub(foe.p, b.p)) : b.f;
    const f = reject(look, b.up); if (Math.hypot(...f) > 0.1) b.f = norm(f);
    c.ws.send(packState({ epoch: c.epoch, p: b.p, v: b.v, look, flags: 1, wep: c.wep, tongue: null }));
    if (foe && t > c.fireAt && dist(foe.p, b.p) < 60) {
      c.fireAt = t + [0.12, 0.9, 1.2, 0.9, 1.5, 3.6, 1.6, 0, 1.8, 1.4][c.wep];
      const o = muzzle(b.p, b.up, look, 1);
      c.ws.send(JSON.stringify({ t: 'f', w: c.wep, o, ...solveAim(o, foe.p, c.wep), tg: foe.id, seed: 5, c: 1 }));
    }
  }
}, 1000 / 30);
setTimeout(() => {
  clearInterval(iv);
  const s = 15;
  console.log({ clients: bots.filter((c) => c.id).length, refused: bad, snapsPerSec: +(snaps / N / s).toFixed(1), KBsPerClient: +(bytes / N / s / 1024).toFixed(1), hostUploadMbps: +((bytes * 8) / s / 1e6).toFixed(2), shots, hits, pops, imps });
  process.exit(0);
}, 15000);
