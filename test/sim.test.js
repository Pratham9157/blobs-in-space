// Headless checks of the shared physics: npm test
import { add, mul, mad, dot, len, dist, norm, reject, rng, anyPerp, cross } from '../shared/vec.js';
import { MAPS, useWorld, PLANETS, PADS, PROPS, nearest, planetDist, surfacePoint, upAt, heightAt, raycast } from '../shared/world.js';
import { newBody, stepPlayer, stepBullet, expandShot, solveAim, fartPush, fartWait, radiusOf } from '../shared/physics.js';
import { WEAPONS, damage } from '../shared/weapons.js';

let bad = 0;
const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) bad++; };
const env = {};
const idle = { x: 0, z: 0, jump: false };
const r = rng(7);

for (const id in MAPS) {
useWorld(id);
console.log(`\n======== ${MAPS[id].name}`);
ok(PROPS.length > 40, `${PROPS.length} props`);
if (PADS.length) for (const pl of PLANETS) ok(PADS.some((p) => p.pl === pl.i), `${pl.name} has ${PADS.filter((p) => p.pl === pl.i).length} launch pads`);

console.log('walking');
for (const pl of PLANETS) {
  let worst = 0, moved = 0, lost = 0;
  for (let k = 0; k < 6; k++) {
    const p = surfacePoint(pl, r, 1.2), s = newBody(p, upAt(pl, p));
    let last = s.p;
    for (let i = 0; i < 1200; i++) {
      stepPlayer(s, { ...idle, z: 1, jump: i % 97 === 0 }, 1 / 60, env);
      moved += dist(last, s.p); last = s.p;
      const d = nearest(s.p).d - s.r;
      if (d < worst) worst = d;
      if (!Number.isFinite(d)) { lost = 99; break; }
    }
    s.ev.length = 0;
  }
  ok(worst > -0.6 && moved > 400 && !lost, `${pl.name}: ran ${moved | 0}u, deepest sink ${worst.toFixed(2)}`);
}

console.log('orbits: a level shot hugs the ground for its whole flight');
for (const pl of PLANETS) {
  let best = 0, sum = 0;
  const N = 24;
  for (let k = 0; k < N; k++) {
    const p = surfacePoint(pl, r, 1.3), up = upAt(pl, p);
    const d = norm(reject(norm([r() - 0.5, r() - 0.5, r() - 0.5]), up));
    const [b] = expandShot({ id: 1, own: 0, w: 0, o: p, d, seed: 1, h: 0 });
    while (stepBullet(b, 1 / 60, {}) === 0);
    best = Math.max(best, b.flown); sum += b.flown;
  }
  const around = 2 * Math.PI * (pl.shape === 'torus' ? pl.r : pl.reach), full = WEAPONS[0].speed * WEAPONS[0].life;
  ok(best > Math.min(around, full) * 0.9, `${pl.name}: best flight ${best | 0}u of ${Math.min(around, full) | 0}u, average ${(sum / N) | 0}u`);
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
    const [b] = expandShot({ id: 1, own: 0, w: 0, o: a, d, seed: 1, h, s });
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
  let seen = false, arrived = -1, early = false;
  for (let i = 0; i < 60 * 8; i++) {
    stepPlayer(s, { ...idle, jump: i > 30 && s.grounded && !seen }, 1 / 60, env); // standing half a second first: only the jump launches
    if (i <= 30 && s.ev.includes('launch')) early = true;
    if (s.ev.includes('launch')) seen = true;
    s.ev.length = 0;
    if (seen && s.pl === pad.to && s.alt < 1.5) { arrived = i / 60; break; }
  }
  ok(arrived > 0, `${PLANETS[pad.pl].name} -> ${PLANETS[pad.to].name} ${arrived.toFixed(1)}s`);
  ok(!early, `${PLANETS[pad.pl].name}: standing on the pad does not launch you`);
}

}
useWorld('drain');

console.log('fart jetpack');
for (const mass of [100, 400]) {
  useWorld('meadow');
  const pl = PLANETS[0], p = surfacePoint(pl, rng(5), 1.2), s = newBody(p, upAt(pl, p));
  s.r = radiusOf(mass);
  for (let i = 0; i < 60; i++) stepPlayer(s, idle, 1 / 60, env);
  const a = s.p, was = s.grounded;
  fartPush(s, s.f);
  let air = 0;
  for (let i = 0; i < 120; i++) { stepPlayer(s, idle, 1 / 60, env); if (!s.grounded) air = i / 60; }
  const moved = dist(a, s.p);
  ok(was && moved > (mass > 200 ? 6 : 8) && moved < 15 && air < 0.8, `${mass}kg: a fart carries you ${moved.toFixed(1)}m, ${air.toFixed(2)}s in the air`);
}
ok(fartWait(100) === 6 && fartWait(30) === 6 && fartWait(2000) === 10 && fartWait(250) > 7, `recharge 6s normally, up to 10s for the huge (250kg: ${fartWait(250).toFixed(1)}s)`);
useWorld('drain');

console.log('guns');
{
  const [G, S, L] = WEAPONS;
  ok(damage(G, 10, 100) === G.dmg + G.pct * 100, `glob up close: ${damage(G, 10, 100).toFixed(1)}kg`);
  ok(damage(G, 150, 100) < damage(G, 10, 100) * 0.3, `glob all the way round: ${damage(G, 150, 100).toFixed(1)}kg`);
  ok(damage(L, 200, 100) === damage(L, 5, 100), 'the long gun does not fade');
  const pops = (w, d) => Math.ceil(70 / (damage(w, d, 100) * w.count));
  ok(pops(S, 5) <= 2 && pops(S, 35) >= 4, `sneeze pops in ${pops(S, 5)} up close, ${pops(S, 35)} far away (all pellets hitting)`);
  ok(pops(L, 60) === 3, `long gun pops in ${pops(L, 60)} hits at any range`);
  const p = surfacePoint(PLANETS[0], r, 1.3), d = anyPerp(upAt(PLANETS[0], p));
  const a = expandShot({ id: 10, own: 0, w: 1, o: p, d, seed: 99, h: 0 }), b = expandShot({ id: 10, own: 0, w: 1, o: p, d, seed: 99, h: 0 });
  ok(a.length === S.count && a.every((x, i) => x.id === 10 + i && dot(x.v, b[i].v) / len(x.v) / len(b[i].v) > 0.99999), 'pellets spread the same way everywhere');
  const [x] = expandShot({ id: 1, own: 0, w: 2, o: p, d, seed: 1, h: 0 }), v0 = norm(x.v);
  for (let i = 0; i < 20; i++) stepBullet(x, 1 / 60, {});
  ok(dot(norm(x.v), v0) > 0.9999, 'the long gun flies straight off a level shot');
}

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
