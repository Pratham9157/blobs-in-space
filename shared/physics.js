// Player movement and bullet flight. Runs in the browser for you, on the server for bots and bullets.
import {
  add, sub, mul, mad, dot, cross, len, dist, norm, clamp, smooth, clampLen, reject, rotFromTo, anyPerp, rng,
} from './vec.js';
import { PLANETS, PADS, COLLIDERS, HOLE, WORLD_R, nearest, upAt, normalAt, planetDist, capsuleDist, raycast, bounceAt } from './world.js';
import { WEAPONS } from './weapons.js';

export const GRAV = 34;

/** Mass is everything. On Opposite Day the small are huge. */
export function radiusOf(mass, opposite) {
  const r = Math.pow(Math.max(mass, 20) / 100, 0.42);
  return opposite ? clamp(1.7 / r, 0.6, 5) : clamp(r, 0.55, 6);
}

export const newBody = (p, up) => ({
  p, up, f: anyPerp(up), v: [0, 0, 0], r: 1, grounded: false, air: 0, jumps: 2,
  roll: false, slam: false, launch: 0, launchTo: -1, tongue: null, pl: 0, alt: 0, ev: [],
});

/**
 * inp: { x, z (-1..1), jump (pressed this step), roll, slam (pressed) }
 * env: { g (gravity mul), speed (mul), wells: [{p}] , mass }
 */
export function stepPlayer(s, inp, dt, env) {
  const near = nearest(s.p), pl = near.pl, n = upAt(pl, s.p);
  s.pl = pl.i;
  s.alt = near.d - s.r;

  // camera/body "up" swings toward the local gravity; heading is carried along
  const c = clamp(dot(s.up, n), -1, 1), ang = Math.acos(c);
  if (ang > 1e-4) {
    const k = 1 - Math.exp(-(s.grounded ? 14 : s.launch > 0 ? 1.6 : 5) * dt);
    let axis = cross(s.up, n);
    if (len(axis) < 1e-4) axis = anyPerp(s.up);
    const to = norm(add(mul(s.up, Math.cos(ang * k)), mul(norm(cross(norm(axis), s.up)), Math.sin(ang * k))));
    s.f = rotFromTo(s.f, s.up, to);
    s.up = to;
  }
  s.f = norm(reject(s.f, s.up));
  const right = cross(s.f, s.up);

  // ---- gravity, black hole, pocket holes ----
  if (s.launch > 0) {
    s.launch -= dt;
    if ((pl.i === s.launchTo && s.alt < 16) || s.launch <= 0) s.launch = 0;
  } else {
    const fall = 1 - 0.72 * smooth(14, 60, s.alt) + 2.2 * smooth(60, 110, s.alt); // floaty, until you are properly lost
    const hang = s.tongue ? 0.35 : 1;
    s.v = mad(s.v, n, -GRAV * fall * hang * env.g * dt);
  }
  const hd = len(s.p);
  if (hd < HOLE.pull && s.launch <= 0) s.v = mad(s.v, s.p, (-Math.min(70, 9000 / (hd * hd)) / hd) * dt);
  if (hd > WORLD_R) s.v = mad(s.v, s.p, (-60 / hd) * dt);
  for (const w of env.wells) {
    const d = sub(w.p, s.p), l = len(d);
    if (l < 24 && l > 0.5) s.v = mad(s.v, d, ((95 * (1 - l / 26)) / l) * dt);
  }

  // ---- steering ----
  let wish = add(mul(s.f, inp.z), mul(right, inp.x));
  wish = reject(wish, n);
  const wl = len(wish);
  if (wl > 1) wish = mul(wish, 1 / wl);
  const wasRoll = s.roll;
  s.roll = !!inp.roll;
  if (s.roll && !wasRoll) {
    s.ev.push('roll');
    if (s.grounded && wl > 0.1) s.v = mad(s.v, wish, 7 / Math.max(1, s.r * 0.6));
  }
  const top = (14.5 * env.speed) / Math.pow(s.r, 0.12);
  const vn = dot(s.v, n);
  let vt = mad(s.v, n, -vn);
  if (s.roll) {
    // marble mode: barely any friction, hills do the work
    vt = mul(vt, Math.exp(-(s.grounded ? 0.22 : 0.02) * dt));
    const sp = len(vt);
    vt = mad(vt, wish, (s.grounded ? 24 : 12) * env.speed * dt);
    const cap = Math.max(sp, 27 * env.speed);
    vt = clampLen(vt, cap);
  } else if (s.grounded) {
    const grip = pl.ice || env.slip ? 1.1 : 11;
    const target = mul(wish, top);
    vt = add(mul(vt, Math.exp(-grip * dt)), mul(target, 1 - Math.exp(-grip * dt)));
  } else {
    const sp = len(vt);
    vt = clampLen(mad(vt, wish, 34 * env.speed * dt), Math.max(sp, top));
  }
  s.v = mad(vt, n, vn);

  // ---- jump, air-puff, slam ----
  if (s.grounded) { s.air = 0; s.jumps = 2; } else s.air += dt;
  if (inp.jump && (s.jumps > 1 ? s.air < 0.14 : false)) {
    s.v = mad(s.v, n, 15 * Math.pow(s.r, 0.2) - Math.min(0, dot(s.v, n)));
    s.jumps = 1; s.grounded = false; s.air = 1; s.ev.push('jump');
  } else if (inp.jump && s.jumps > 0) {
    const up = dot(s.v, n);
    s.v = mad(s.v, n, Math.max(0, 14 - Math.max(0, up) * 0.4) - Math.min(0, up));
    s.v = mad(s.v, wish, 5);
    s.jumps = 0; s.tongue = null; s.ev.push('puff');
  }
  if (inp.slam && !s.grounded && s.alt > 1.2 && !s.slam) {
    s.slam = true; s.tongue = null; s.launch = 0;
    s.v = add(mul(vt, 0.3), mul(n, -46));
    s.ev.push('slam');
  }

  // ---- tongue ----
  if (s.tongue) {
    const d = sub(s.tongue, s.p), l = len(d);
    if (l < s.r + 2.2) s.tongue = null;
    else {
      const t = mul(d, 1 / l), along = dot(s.v, t);
      s.v = mad(mul(reject(s.v, t), Math.exp(-0.9 * dt)), t, Math.min(46, along + 85 * dt));
      s.launch = 0;
    }
  }
  s.v = clampLen(s.v, 90);

  // ---- move & collide ----
  const steps = Math.max(1, Math.ceil((len(s.v) * dt) / 0.45));
  s.grounded = false;
  for (let i = 0; i < steps; i++) {
    s.p = mad(s.p, s.v, dt / steps);
    collide(s);
  }
  // keep feet glued when running over curves and crests
  if (!s.grounded && s.air < 0.05 && !s.roll && !s.slam && s.launch <= 0 && s.jumps === 2) {
    const q = nearest(s.p), gap = q.d - s.r, m = upAt(q.pl, s.p);
    if (gap < 0.35 && dot(s.v, m) < 5) { s.p = mad(s.p, m, -gap); s.grounded = true; }
  }

  // ---- launch pads ----
  if (s.grounded) {
    for (const pad of PADS) {
      if (pad.pl === s.pl && dist(pad.p, s.p) < 2.6 + s.r) {
        s.v = mul(pad.dir, 74); s.launch = 3.2; s.launchTo = pad.to;
        s.grounded = false; s.jumps = 1; s.air = 1; s.slam = false; s.p = mad(s.p, pad.up, 0.6);
        s.ev.push('launch');
        break;
      }
    }
  }
}

function collide(s) {
  const { pl, d } = nearest(s.p), base = upAt(pl, s.p);
  if (d < s.r) {
    const n = normalAt(pl, s.p);
    s.p = mad(s.p, n, s.r - d);
    hitSurface(s, n, base, s.roll ? 0 : bounceAt(pl, s.p));
  }
  if (d < s.r + 14)
    for (const c of COLLIDERS[pl.i]) {
      if (Math.abs(c.a[0] - s.p[0]) > 16 || Math.abs(c.a[1] - s.p[1]) > 16) continue;
      const q = capsuleDist(c, s.p);
      if (q.d < s.r) {
        s.p = mad(s.p, q.n, s.r - q.d);
        if (c.bounce && dot(s.v, q.n) < 1) {
          s.v = add(reject(s.v, q.n), mul(norm(add(q.n, base)), c.bounce));
          s.jumps = 1; s.air = 1; s.ev.push('boing');
        } else hitSurface(s, q.n, base, 0);
      }
    }
}

function hitSurface(s, n, base, bounce) {
  const vn = dot(s.v, n);
  const flat = dot(n, base) > 0.55;
  if (flat && s.slam) { s.slam = false; s.ev.push('slamland'); bounce = 0; s.v = mad(reject(s.v, n), n, vn); }
  else if (flat && vn < -9) s.ev.push(bounce ? 'boing' : 'land');
  if (vn < 0) {
    const b = bounce && vn < -7 ? bounce : 0;
    s.v = mad(s.v, n, -vn * (1 + b));
    if (b) { s.air = 1; s.jumps = 1; s.launch = 0; return; }
  }
  if (flat) { s.grounded = true; s.launch = 0; }
}

/** The meatball: a big heavy ball that rolls, bounces and ignores launch pads. */
export function stepBall(b, dt, env) {
  // it only feels its own planet, so it always comes home
  const pl = PLANETS[b.home], n = upAt(pl, b.p), alt = planetDist(pl, b.p) - b.r;
  b.v = mad(b.v, n, -GRAV * env.g * dt);
  for (const w of env.wells) {
    const q = sub(w.p, b.p), l = len(q);
    if (l < 24 && l > 0.5) b.v = mad(b.v, q, ((95 * (1 - l / 26)) / l) * dt);
  }
  if (alt < 0.4) { // rolling friction, but never enough to stop dead on a slope
    const vn = dot(b.v, n);
    b.v = mad(mul(mad(b.v, n, -vn), Math.exp(-0.5 * dt)), n, vn);
  }
  b.v = clampLen(b.v, 46);
  const bump = (m, depth) => {
    b.p = mad(b.p, m, depth);
    const vn = dot(b.v, m);
    if (vn < 0) b.v = mad(b.v, m, -vn * (vn < -5 ? 1.55 : 1));
  };
  const steps = Math.max(1, Math.ceil((len(b.v) * dt) / 0.6));
  for (let i = 0; i < steps; i++) {
    b.p = mad(b.p, b.v, dt / steps);
    const q = nearest(b.p);
    if (q.d < b.r) bump(normalAt(q.pl, b.p), b.r - q.d);
    if (q.d < b.r + 12) for (const c of COLLIDERS[q.pl.i]) { const e = capsuleDist(c, b.p); if (e.d < b.r) bump(e.n, b.r - e.d); }
  }
}

// ---------------------------------------------------------------- bullets

/** Expand one trigger pull into projectiles. Seeded, so every machine gets identical pellets. */
export function expandShot(m) {
  const w = WEAPONS[m.w], out = [], rand = rng(m.seed);
  const x = anyPerp(m.d), y = cross(m.d, x);
  for (let i = 0; i < w.count; i++) {
    let d = m.d;
    if (w.spread) {
      const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * w.spread;
      d = norm(add(d, add(mul(x, Math.cos(a) * r), mul(y, Math.sin(a) * r))));
    }
    out.push({
      id: m.id + i, own: m.own, w: m.w, p: m.o.slice(), v: mul(d, w.speed * (w.count > 1 ? 0.88 + rand() * 0.24 : 1)),
      age: 0, flown: 0, hold: m.h || 0, str: !!m.s, life: w.life * (m.mega ? 2.2 : 1), rubber: m.rubber ? 5 : 0, target: m.tg ?? -1, n: null,
    });
  }
  return out;
}

/**
 * The signature trick: a bullet flying level keeps flying level, so it goes around the planet.
 * Steep shots leave in a straight line. Returns 0 flying, 1 hit something, 2 fizzled.
 */
export function stepBullet(b, dt, ctx) {
  const w = WEAPONS[b.w];
  b.age += dt;
  if (b.age > b.life) return 2;
  const { pl, d } = nearest(b.p), n = upAt(pl, b.p);
  const speed = len(b.v) || 1;

  if (w.kind === 'lob') {
    b.v = mad(b.v, n, -26 * (1 - 0.7 * smooth(14, 60, d)) * dt);
  } else if (w.kind === 'bee') {
    const t = ctx && ctx.targetPos ? ctx.targetPos(b) : null;
    if (t && b.age > 0.25) {
      let to = norm(sub(t, b.p));
      if (d < 3) to = norm(mad(to, n, 0.9));
      b.v = mul(norm(add(b.v, mul(to, speed * 5.5 * dt))), w.speed);
    } else b.v = mad(b.v, n, (3 - Math.min(d, 6)) * 4 * dt);
  } else if (b.str && b.age < b.hold) {
    b.n = null; // clear line of sight: fly dead straight to the aim point first
  } else {
    const s = dot(b.v, n) / speed;
    if (b.hug && d > 16) b.hug = false;
    const k = b.hug ? 1 : (1 - smooth(16, 34, d)) * (1 - smooth(0.3, 0.55, Math.abs(s)));
    if (b.n && b.pl === pl.i && k > 0) {
      let m = n;
      if (k < 1) m = norm(add(mul(b.n, 1 - k), mul(n, k)));
      b.v = rotFromTo(b.v, b.n, m);
    }
    b.n = n; b.pl = pl.i;
    if ((b.hug || Math.abs(s) < 0.3) && d < 16 && !(ctx && ctx.pure)) {
      let vn = dot(b.v, n);
      if (b.age > b.hold) {
        // in orbit: look ahead and ride over hills at chest height
        b.hug = true;
        const ahead = planetDist(pl, mad(b.p, reject(b.v, n), 3.2 / speed));
        const low = Math.min(d, ahead);
        vn += (clamp((1.3 - low) * speed * 0.3, -0.16 * speed, 0.72 * speed) - vn) * Math.min(1, (low < 1.3 ? 0.32 : 0.07) * speed * dt);
      }
      if (d < 1) { vn = Math.max(vn, (1 - d) * 14); if (d < 0.35) b.p = mad(b.p, n, 0.35 - d); }
      b.v = mul(norm(mad(reject(b.v, n), n, vn)), speed);
    }
  }

  const sub2 = Math.ceil((speed * dt) / 0.9);
  for (let i = 0; i < sub2; i++) {
    b.p = mad(b.p, b.v, dt / sub2);
    if (ctx && ctx.pure) continue;
    const q = nearest(b.p);
    let hit = null;
    if (q.d < 0.12) hit = normalAt(q.pl, b.p);
    else if (q.d < 14)
      for (const c of COLLIDERS[q.pl.i]) {
        const e = capsuleDist(c, b.p);
        if (e.d < 0.12) { hit = e.n; break; }
        if (b.hug && b.flown > 30 && e.d < 1.6) { // a bullet in orbit slips around trees
          const side = reject(e.n, upAt(q.pl, b.p)), into = dot(b.v, side);
          if (into < 0) b.v = mul(norm(mad(b.v, side, -into * Math.min(1, 1.9 - e.d))), speed);
        }
      }
    if (hit) {
      b.hitN = hit;
      const vn = dot(b.v, hit);
      if (b.rubber > 0 && w.kind !== 'lob' && vn < 0) {
        b.rubber--; b.v = mad(b.v, hit, -2 * vn); b.p = mad(b.p, hit, 0.3); b.n = null; b.hold = 0;
      } else if (w.kind === 'bee' && vn < 0) { b.v = mad(b.v, hit, -1.6 * vn); b.p = mad(b.p, hit, 0.2); }
      else if (vn < 0 || q.d < -0.5) return 1;
    }
  }
  b.flown += speed * dt;
  if (len(b.p) < HOLE.r) return 2;
  return 0;
}

/**
 * Find the launch direction whose *bent* path passes through target point T.
 * Returns { d, h, s }: h is how long to hold aim before relaxing into orbit height,
 * s means there is a clear line, so fly straight during the hold.
 */
export function solveAim(M, T, wi) {
  const w = WEAPONS[wi], L = dist(M, T);
  let dir = norm(sub(T, M)), best = dir, bestErr = Infinity, time = L / w.speed;
  if (L < 2) return { d: dir, h: 0.1, s: 1 };
  const block = raycast(M, dir, L);
  if (!block || block.t > L - 0.9) return { d: dir, h: time + 0.03, s: 1 };
  const dt = clamp(L / w.speed / 28, 0.004, 0.05);
  for (let it = 0; it < 7; it++) {
    const b = { id: 0, w: wi, p: M, v: mul(dir, w.speed), age: 0, flown: 0, hold: 99, life: 99, rubber: 0, n: null };
    let cp = M, cd = Infinity, ct = 0;
    for (let i = 0; i < 48; i++) {
      stepBullet(b, dt, { pure: true });
      const d = dist(b.p, T);
      if (d < cd) { cd = d; cp = b.p; ct = b.age; } else if (d > cd + 8) break;
    }
    if (cd < bestErr) { bestErr = cd; best = dir; time = ct; }
    if (cd < 0.25) break;
    dir = norm(add(mul(dir, Math.max(L, 4)), mul(sub(T, cp), it < 4 ? 0.95 : 0.55)));
  }
  if (bestErr > 4) return { d: norm(sub(T, M)), h: 0.05, s: 0 };
  return { d: best, h: time + 0.06, s: 0 };
}

/** Where the muzzle sits for a body looking along `look`. */
export function muzzle(p, up, look, r) {
  const right = norm(cross(look, up));
  return add(p, add(mul(look, r * 0.9 + 0.35), add(mul(right, r * 0.5), mul(up, r * 0.15))));
}

/** The vacuum gun's victim: nearest body inside a cone. */
export function slurpTarget(me, look, list) {
  let best = null, bd = 13;
  for (const o of list) {
    if (o === me || !o.alive) continue;
    const d = sub(o.p, me.p), l = len(d), gap = l - me.r - o.r;
    if (gap < bd && dot(d, look) / (l || 1) > 0.72) { bd = gap; best = o; }
  }
  return best;
}
export { PLANETS };
