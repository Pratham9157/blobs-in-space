// Headless checks of the shared physics: npm test
import { add, mul, mad, dot, len, dist, norm, reject, rng, anyPerp, cross } from '../shared/vec.js';
import { MAPS, useWorld, HOLE, MOUTHS, PLANETS, PADS, PROPS, nearest, planetDist, surfacePoint, upAt, heightAt, raycast } from '../shared/world.js';
import { newBody, stepPlayer, stepBullet, expandShot, solveAim } from '../shared/physics.js';
import { WEAPONS } from '../shared/weapons.js';

let bad = 0;
const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) bad++; };
const env = { g: 1, speed: 1, wells: [] };
const idle = { x: 0, z: 0, jump: false, roll: false, slam: false };
const r = rng(7);

for (const id in MAPS) {
useWorld(id);
console.log(`\n======== ${MAPS[id].name}`);
ok(PROPS.length > 40 && MOUTHS.length === 2 && MOUTHS[0] !== MOUTHS[1], `${PROPS.length} props, mouths ${dist(MOUTHS[0].p, MOUTHS[1].p) | 0}u apart`);
if (PADS.length && id !== 'crumbs') for (const pl of PLANETS) ok(PADS.some((p) => p.pl === pl.i), `${pl.name} has ${PADS.filter((p) => p.pl === pl.i).length} launch pads`);

console.log('walking');
for (const pl of PLANETS) {
  let worst = 0, moved = 0, lost = 0;
  for (let k = 0; k < 6; k++) {
    const p = surfacePoint(pl, r, 1.2), s = newBody(p, upAt(pl, p));
    let last = s.p;
    for (let i = 0; i < 1200; i++) {
      stepPlayer(s, { ...idle, z: 1, jump: i % 97 === 0, roll: i % 400 > 250 }, 1 / 60, env);
      moved += dist(last, s.p); last = s.p;
      const d = nearest(s.p).d - s.r;
      if (d < worst) worst = d;
      if (!Number.isFinite(d)) { lost = 99; break; }
    }
    s.ev.length = 0;
  }
  ok(worst > -0.6 && moved > 400 && !lost, `${pl.name}: ran ${moved | 0}u, deepest sink ${worst.toFixed(2)}`);
}

console.log('orbits (level shots, cover removed by retrying spots)');
for (const pl of PLANETS) {
  let best = 0, sum = 0;
  const N = 24;
  for (let k = 0; k < N; k++) {
    const p = surfacePoint(pl, r, 1.3), up = upAt(pl, p);
    const d = norm(reject(norm([r() - 0.5, r() - 0.5, r() - 0.5]), up));
    const [b] = expandShot({ id: 1, own: 0, w: 2, o: p, d, seed: 1, h: 0 });
    while (stepBullet(b, 1 / 60, {}) === 0);
    best = Math.max(best, b.flown); sum += b.flown;
  }
  const around = 2 * Math.PI * (pl.shape === 'torus' ? pl.r : pl.reach);
  ok(best > around * 0.9, `${pl.name}: best flight ${best | 0}u of ${around | 0}u round trip, average ${(sum / N) | 0}u`);
}

console.log('curved aim');
for (const pl of PLANETS) {
  let hit = 0, n = 0;
  for (let k = 0; k < 60; k++) {
    const a = surfacePoint(pl, r, 1.3), up = upAt(pl, a);
    const t = norm(reject(norm([r() - 0.5, r() - 0.5, r() - 0.5]), up));
    const near = mad(a, t, 8 + r() * 22);
    const q = mad(near, upAt(pl, near), -(planetDist(pl, near) - 1.2));
    const eye = mad(a, up, 5), L = dist(eye, q), los = raycast(eye, norm(add(q, mul(eye, -1))), L);
    if (los && los.t < L - 1.5) continue; // you could not see it either
    const { d, h, s } = solveAim(a, q, 0);
    const [b] = expandShot({ id: 1, own: 0, w: 2, o: a, d, seed: 1, h, s });
    b.v = mul(d, 72);
    let cd = 99, res = 0;
    while (res === 0 && b.flown < 60) { res = stepBullet(b, 1 / 60, {}); cd = Math.min(cd, dist(b.p, q)); }
    if (res === 1 && cd > 1.8) continue; // blocked by cover
    n++; if (cd < 1.8) hit++; // the rest are ridges: the eye sees over, the gun does not
  }
  ok(hit / n > 0.8, `${pl.name}: ${hit}/${n} unobstructed shots pass through the target`);
}

console.log('launch pads');
for (const pad of PADS) {
  const s = newBody(mad(pad.p, pad.up, 1.1), pad.up);
  let seen = false, arrived = -1;
  for (let i = 0; i < 60 * 8; i++) {
    stepPlayer(s, idle, 1 / 60, env);
    if (s.ev.includes('launch')) seen = true;
    s.ev.length = 0;
    if (seen && s.pl === pad.to && s.alt < 1.5) { arrived = i / 60; break; }
  }
  ok(arrived > 0, `${PLANETS[pad.pl].name} -> ${PLANETS[pad.to].name} ${arrived.toFixed(1)}s`);
}

}
useWorld('drain');

console.log('speed');
{
  const p = surfacePoint(PLANETS[0], r, 1.3), bs = [];
  for (let i = 0; i < 200; i++) bs.push(expandShot({ id: i, own: 0, w: 0, o: p, d: anyPerp(upAt(PLANETS[0], p)), seed: i, h: 0 })[0]);
  const t = performance.now();
  for (let i = 0; i < 60; i++) for (const b of bs) stepBullet(b, 1 / 60, {});
  const ms = performance.now() - t;
  ok(ms < 500, `200 bullets for one second of game time costs ${ms.toFixed(0)}ms`);
}
console.log(bad ? `\n${bad} failed` : '\nall good');
process.exit(bad ? 1 : 0);
