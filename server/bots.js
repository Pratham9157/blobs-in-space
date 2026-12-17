// Bots use the same movement code and the same guns as people. They are just worse at it, on purpose.
import { add, sub, mul, mad, dot, cross, len, dist, norm, reject, clamp, anyPerp } from '../shared/vec.js';
import { MAP, PADS, PLANETS, nearest, upAt, onLava, headTo } from '../shared/world.js';
import { MODES, onlyGun } from '../shared/modes.js';
import { newBody, stepPlayer, solveAim, muzzle } from '../shared/physics.js';
import { WEAPONS, FREE_MASS } from '../shared/weapons.js';
import { F } from '../shared/proto.js';

export const BOT_NAMES = [
  'Gravy', 'Sir Wobbles', 'Dumpling', 'Big Kevin', 'Moist Carl', 'Pudding', 'Lord Beans', 'Meatball', 'Tiny Tim', 'Gary', 'Blobert',
  'Aunt Linda', 'Potato', 'Chunk', 'Noodle', 'Professor Ham', 'Squish', 'Baguette', 'Mr. Lumps', 'Waffles', 'Grandma', 'Turnip',
];
const rand = Math.random;

export function makeBrain(p) {
  const s = newBody(p.p, upAt(nearest(p.p).pl, p.p));
  return {
    s, think: 0, target: null, goal: null, mode: 'fight', strafe: rand() < 0.5 ? 1 : -1, swapAt: 0, fireAt: 0, jumpAt: 1, rollUntil: 0, stuck: 0,
    skill: 0.035 + rand() * 0.06, full: 120 + rand() * 120, feeding: false,
    reset(q) {
      const u = upAt(nearest(q.p).pl, q.p);
      this.s = newBody(q.p, u);
      this.s.v = q.v.slice();
      this.target = null; this.think = 0;
    },
    push(v) { this.s.v = add(this.s.v, v); this.s.grounded = false; this.s.air = 1; },
  };
}

export function driveBot(room, p, dt, env) {
  const b = p.brain, s = b.s, t = room.time;
  s.r = p.r;
  const n = upAt(PLANETS[s.pl], s.p);

  if (t > b.think) {
    b.think = t + 0.35 + rand() * 0.4;
    const here = nearest(s.p).pl.i;
    b.target = null;
    let best = 70;
    for (const o of room.players.values()) {
      if (o === p || !o.alive || o.safe || room.mates(p, o)) continue;
      if (nearest(o.p).pl.i !== here) continue;
      const score = dist(o.p, s.p) - (o.mass < p.mass ? 8 : 0) - (o === room.leaderNow ? 10 : 0);
      if (score < best) { best = score; b.target = o; }
    }
    b.goal = null;
    if (!b.target || (p.mass < 75 && rand() < 0.6)) {
      let bd = 45;
      for (const f of room.food.values()) {
        const d = dist(f.p, s.p);
        if (d < bd && nearest(f.p).pl.i === here) { bd = d; b.goal = f.p; }
      }
    }
    const away = MODES[room.mode].teams && here !== MAP.arena;
    if ((!b.target && rand() < 0.3) || away) {
      // lonely: take the pad to the busiest neighbour
      const busy = (i) => (away && i === MAP.arena ? 99 : 0) + [...room.players.values()].filter((o) => o.alive && nearest(o.p).pl.i === i).length;
      const pads = PADS.filter((q) => q.pl === here).sort((a, c) => busy(c.to) - busy(a.to) || rand() - 0.5);
      if (pads[0]) { b.goal = pads[0].p; b.think = t + 4; }
    }
    if (rand() < 0.25) b.strafe *= -1;
    if (rand() < 0.12 && !b.target) b.rollUntil = t + 2;
    if (b.target && p.mass > b.target.mass * 1.5 && rand() < 0.3) b.rollUntil = t + 1.6;
  }

  let wish = [0, 0, 0], look = p.look, gap = 99;
  const job = room.phase === 'play' ? room.rule.steer?.(room, p) : null;
  let tg = b.target && b.target.alive && !room.mates(p, b.target) ? b.target : null;
  if (job?.shove && (!tg || dist(tg.p, s.p) > 16)) tg = { ...job.shove, alive: true, id: -1, mass: 0 }; // shoot the meatball
  const rolling = t < b.rollUntil;
  if (tg) {
    const d = sub(tg.p, s.p);
    gap = len(d) - tg.r - p.r;
    const flat = norm(reject(d, n)), side = cross(flat, n);
    const want = p.wep === 7 || p.wep === 1 ? 4 : 15;
    const fwd = rolling ? 1 : clamp((gap - want) / 6, -1, 1);
    wish = add(mul(flat, fwd), mul(side, rolling ? 0 : b.strafe * 0.8));
    look = norm(add(flat, mul(n, -0.1)));
  }
  if (b.goal && !rolling) {
    const d = reject(sub(b.goal, s.p), n);
    if (len(d) > 0.8) wish = norm(d); else b.goal = null;
    if (!tg) look = norm(wish);
  } else if (!tg && !job) {
    look = norm(reject(p.look, n));
    wish = look;
  }

  if (job) {
    const at = job.to || job.from, there = nearest(at).pl, here = PLANETS[s.pl];
    let go = null;
    if (there === here) go = headTo(here, s.p, at);
    else if (job.to) { // another planet: take a pad if one goes there, otherwise jump at it
      const pad = PADS.find((q) => q.pl === here.i && q.to === there.i);
      go = pad ? headTo(here, s.p, pad.p) : norm(reject(sub(at, s.p), n));
      if (!pad && s.grounded && rand() < 0.05) b.jumpAt = 0;
      if (!pad && !s.grounded && s.jumps === 1 && dot(s.v, n) < 3) b.jumpAt = 0;
    }
    if (go) {
      if (job.from) go = norm(add(mul(go, -1), mul(cross(go, n), b.strafe * 0.5)));
      wish = go;
      if (!tg) look = norm(add(go, mul(n, -0.05)));
    }
    if (job.lick && dist(job.lick.p, s.p) < 22 && rand() < 0.012) room.lick(p, job.lick.id);
  }

  s.f = norm(reject(look, s.up));
  if (len(s.f) < 0.5) s.f = anyPerp(s.up);
  const right = cross(s.f, s.up);
  const inp = { x: clamp(dot(wish, right), -1, 1), z: clamp(dot(wish, s.f), -1, 1), jump: false, roll: rolling, slam: false };
  if (len(reject(s.v, n)) < 2 && len(wish) > 0.3) b.stuck += dt; else b.stuck = 0;
  if (t > b.jumpAt || b.stuck > 0.4 || (s.grounded && onLava(PLANETS[s.pl], s.p, s.r))) {
    inp.jump = true;
    b.jumpAt = t + 0.5 + rand() * 4;
    if (b.stuck > 0.4) { b.stuck = 0; b.strafe *= -1; }
  }
  if (!s.grounded && s.alt > 2.5 && tg && gap < 5 && rand() < 0.04) inp.slam = true;

  const fall = -dot(s.v, n);
  stepPlayer(s, inp, dt, env);
  if (s.ev.includes('slamland')) room.slamLand(p, Math.max(fall, 40));
  s.ev.length = 0;

  p.p = s.p; p.v = s.v; p.look = look;
  p.flags = (s.grounded ? F.GROUND : 0) | (s.roll ? F.ROLL : 0) | (s.slam ? F.SLAM : 0) | (s.launch > 0 ? F.LAUNCH : 0);

  // ---- trigger finger ----
  const only = onlyGun(room.mode, room.st, p);
  if (only >= 0) { p.wep = only; b.swapAt = t + 1; }
  if (!tg || rolling || room.phase !== 'play') return;
  if (t > b.swapAt) {
    b.swapAt = t + 2.5 + rand() * 4;
    // which of the two suits this distance?
    const fit = (w) => rand() * 0.5 + (w === 7 ? (gap < 9 ? 1 : -1) : w === 1 || w === 9 ? (gap < 12 ? 0.8 : -0.5) : w === 2 || w === 8 ? (gap > 15 ? 0.6 : 0.2) : w === 6 ? 0.1 : 0.45) - (p.mass < FREE_MASS + 10 ? WEAPONS[w].cost * 0.03 : 0);
    p.wep = p.guns.reduce((x, y) => (fit(y) > fit(x) ? y : x));
  }
  if (p.wep === 7) { if (gap < 12) { p.flags |= F.FIRE; p.look = norm(sub(tg.p, s.p)); } return; }
  if (t < b.fireAt || gap > 60) return;
  const w = WEAPONS[p.wep];
  b.fireAt = t + (w.rate / 1000) * (w.auto ? 1.6 : 1.5 + rand());
  if (w.auto && rand() < 0.1) b.fireAt = t + 0.9;
  const lead = mad(tg.p, tg.v, clamp(gap / w.speed, 0, 0.6) * 0.7);
  const o = muzzle(s.p, s.up, look, p.r);
  const m = gap < 60 && w.kind === 'orbit' ? solveAim(o, lead, p.wep) : { d: norm(add(norm(sub(lead, o)), mul(n, w.kind === 'lob' ? 0.3 : 0.2))), h: 0, s: 0 };
  const e = b.skill;
  m.d = norm(add(m.d, [(rand() - 0.5) * e * 2, (rand() - 0.5) * e * 2, (rand() - 0.5) * e * 2]));
  room.shoot(p, { w: p.wep, o, ...m, tg: tg.id, seed: (rand() * 4e9) >>> 0 });
}
