// Bots move with the same code as people and carry the same three guns, picked by range. Each one has a fixed skill:
// how long it takes to react, how far its shots stray and how well it leads a runner. Moving targets are much harder
// for them than still ones, so dodging pays. Nothing else about them is random,
// so you can learn how to beat them.
import { add, sub, mul, mad, dot, cross, len, dist, norm, reject, clamp, anyPerp } from '../shared/vec.js';
import { PADS, PLANETS, nearest, upAt, onLava, headTo, raycast, project } from '../shared/world.js';
import { newBody, stepPlayer, solveAim, muzzle, fartPush, fartWait } from '../shared/physics.js';
import { WEAPONS, SWITCH } from '../shared/weapons.js';
import { F } from '../shared/proto.js';

export const BOT_NAMES = [
  'Gravy', 'Sir Wobbles', 'Dumpling', 'Big Kevin', 'Moist Carl', 'Pudding', 'Lord Beans', 'Meatball', 'Tiny Tim', 'Gary', 'Blobert',
  'Aunt Linda', 'Potato', 'Chunk', 'Noodle', 'Professor Ham', 'Squish', 'Baguette', 'Mr. Lumps', 'Waffles', 'Grandma', 'Turnip',
];
const rand = Math.random;
const RANGE = 75; // further than this, a bot does not bother

export function makeBrain(p) {
  return {
    s: newBody(p.p, upAt(nearest(p.p).pl, p.p)),
    think: 0, fartAt: 3 + rand() * 4, target: null, seenAt: 0, goal: null, strafe: rand() < 0.5 ? 1 : -1, strafeAt: 0, fireAt: 0, jumpAt: 2,
    goalUntil: 0, skip: new Set(), checkAt: 0, from: null, unstickUntil: 0, unstick: null, hop: null,
    // a spread of players, from clumsy to decent. Nobody is perfect
    react: 0.6 + rand() * 0.45, // seconds before the first shot at a new target
    error: 0.05 + rand() * 0.045, // radians of aim error against someone standing still
    lead: 0.5 + rand() * 0.4, // how much of a runner's movement it remembers to aim ahead for
    wobble: [0, 0, 0], // a slow drift in its aim, so misses go one way for a while, like a person's
    // the distance it likes to fight at, which decides its favourite gun: brawlers, middlers, snipers
    range: ((k) => (k < 0.3 ? 6 + rand() * 4 : k < 0.6 ? 34 + rand() * 10 : 14 + rand() * 8))(rand()),
    reset(q) { this.s = newBody(q.p, upAt(nearest(q.p).pl, q.p)); this.s.v = q.v.slice(); this.target = null; this.think = 0; this.goal = null; this.hop = null; this.from = null; },
    push(v) { this.s.v = add(this.s.v, v); this.s.grounded = false; this.s.air = 1; },
  };
}

/** Is there a clear line from a to b? The gun curves round hills, so a short block on the way is fine. */
const clear = (a, b) => { const d = sub(b, a), l = len(d), h = raycast(a, mul(d, 1 / l), l); return !h || h.t > l - 1.5; };

function choose(room, p, b) {
  const s = b.s, here = s.pl;
  const was = b.target;
  b.target = null;
  let best = RANGE;
  for (const o of room.players.values()) {
    if (o === p || !o.alive || o.safe) continue;
    const d = dist(o.p, s.p), same = nearest(o.p).pl.i === here;
    if (!same && (d > 40 || !clear(muzzle(s.p, s.up, norm(sub(o.p, s.p)), p.r), o.p))) continue;
    const score = d - (o === was ? 12 : 0) - (o.mass > p.mass * 1.5 ? 6 : 0); // stick with a fight; go for the big ones
    if (score < best && (d < 30 || clear(muzzle(s.p, s.up, norm(sub(o.p, s.p)), p.r), o.p))) { best = score; b.target = o; }
  }
  if (b.target !== was) b.seenAt = room.time;
  if (b.goal && room.time < b.goalUntil) return; // keep going where we were going
  if (b.goal && !b.seek) b.skip.add(b.goal); // could not get there: forget it
  if (b.skip.size > 40) b.skip.clear();
  b.goal = null; b.hop = null; b.seek = false;
  // hungry and nobody close: eat
  if (!b.target || (p.mass < 60 && dist(b.target.p, s.p) > 20)) {
    let bd = 40;
    for (const f of room.food.values()) {
      const d = dist(f.p, s.p);
      if (d < bd && nearest(f.p).pl.i === here && !b.skip.has(f.p)) { bd = d; b.goal = f.p; }
    }
    if (b.goal) b.goalUntil = room.time + 1 + dist(b.goal, s.p) / 9;
  }
  // nobody on this planet: take a pad toward wherever the people are
  if (!b.target) {
    const count = (i) => [...room.players.values()].filter((o) => o !== p && o.alive && nearest(o.p).pl.i === i).reduce((n, o) => n + (o.bot ? 1 : 3), 0);
    const others = [...room.players.values()].filter((o) => o !== p && o.alive && nearest(o.p).pl.i === here);
    if (others.length && !b.goal) { // somebody is on this world, out of sight: go and find them
      const o = others.reduce((x, y) => (dist(x.p, s.p) < dist(y.p, s.p) ? x : y));
      b.goal = o.p; b.seek = true; b.goalUntil = room.time + 2;
    } else if (count(here) === 0) {
      const pads = PADS.filter((q) => q.pl === here).sort((x, y) => count(y.to) - count(x.to));
      if (pads[0] && count(pads[0].to) > 0) { b.goal = pads[0].p; b.goalUntil = room.time + 1 + dist(b.goal, s.p) / 9; }
      else { // no pad goes there: walk to the near side of the closest busy world and jump across
        const to = PLANETS.filter((x) => x.i !== here && count(x.i) > 0).sort((x, y) => dist(x.c, s.p) - dist(y.c, s.p))[0];
        if (to && dist(to.c, s.p) < to.reach + PLANETS[here].reach + 30) { b.hop = to; b.goal = project(PLANETS[here], to.c, 0.5); b.goalUntil = room.time + 1 + dist(b.goal, s.p) / 9; }
      }
    }
  }
}

export function driveBot(room, p, dt) {
  const b = p.brain, s = b.s, t = room.time;
  s.r = p.r;
  const pl = PLANETS[s.pl], n = upAt(pl, s.p);
  if (t > b.think) { b.think = t + 0.3; choose(room, p, b); }
  if (t > b.strafeAt) { b.strafeAt = t + 0.8 + rand() * 1.6; b.strafe = rand() < 0.5 ? 1 : -1; }

  const tg = b.target && b.target.alive && !b.target.safe ? b.target : null;
  let wish = null, look = p.look;
  if (tg) {
    const d = sub(tg.p, s.p), gap = len(d) - tg.r - p.r;
    const toward = headTo(pl, s.p, tg.p), side = cross(toward, n);
    const fwd = clamp((gap - b.range) / 8, -0.8, 1);
    wish = add(mul(toward, fwd), mul(side, b.strafe * 0.75));
    look = norm(add(norm(reject(d, n)), mul(n, -0.05)));
  }
  const toPad = b.goal && PADS.find((q) => q.p === b.goal); // pads need a jump
  if (b.goal) {
    const d = reject(sub(b.goal, s.p), n);
    if (b.hop && len(d) < 3 + p.r) { b.goal = null; b.leap = 0.9; b.leapTo = b.hop; b.hop = null; }
    else if (len(d) < 1) b.goal = null;
    else if (!tg) { wish = headTo(pl, s.p, b.goal); look = wish; } else wish = norm(add(wish, mul(headTo(pl, s.p, b.goal), 0.6)));
  }
  if (!wish) { // wander, but keep going somewhere
    wish = norm(reject(s.f, n));
    if (len(wish) < 0.5) wish = anyPerp(n);
    look = wish;
  }
  wish = norm(reject(wish, n));

  // never walk into lava
  const ahead = mad(s.p, wish, 2.5 + p.r);
  if (pl.lava !== undefined && onLava(pl, nearest(ahead).pl === pl ? ahead : s.p, p.r + 0.5)) wish = norm(add(mul(wish, -0.3), cross(wish, n)));
  // stuck against something: back off sideways for a moment
  if (t < b.unstickUntil) wish = b.unstick;

  s.f = norm(reject(look, s.up));
  if (len(s.f) < 0.5) s.f = anyPerp(s.up);
  const right = cross(s.f, s.up);
  const inp = { x: clamp(dot(wish, right), -1, 1), z: clamp(dot(wish, s.f), -1, 1), jump: false };
  if (b.leap > 0) { // jumping to the next moon: up, then once more at the top, aimed at it
    b.leap -= dt;
    wish = norm(reject(sub(b.leapTo.c, s.p), n));
    inp.x = clamp(dot(wish, right), -1, 1); inp.z = clamp(dot(wish, s.f), -1, 1);
    if (s.grounded && b.leap > 0.6) inp.jump = true;
    if (!s.grounded && s.jumps === 1 && dot(s.v, n) < 4) inp.jump = true;
  }
  let stuck = false;
  if (t > b.checkAt) { // judged by ground actually covered, not by how hard it tries
    stuck = !!b.from && dist(b.from, s.p) < 0.8 && t > b.unstickUntil;
    b.from = s.p; b.checkAt = t + 0.7;
  }
  if (stuck) {
    b.unstick = norm(add(mul(wish, -0.5), mul(cross(wish, n), rand() < 0.5 ? 1 : -1)));
    b.unstickUntil = t + 0.9;
    inp.jump = true;
  }
  if (tg && t > b.jumpAt && s.grounded) { inp.jump = true; b.jumpAt = t + 1.5 + rand() * 3; } // a hop makes it harder to hit
  if (!s.grounded && s.jumps === 1 && s.air > 0.35 && tg && rand() < 0.02) inp.jump = true;
  if (s.grounded && onLava(pl, s.p, s.r)) inp.jump = true;
  if (toPad && s.grounded && dist(toPad.p, s.p) < 2.6 + p.r) inp.jump = true;

  // the fart jetpack, same as everyone's: to close in on someone too far for its gun, or to get away when nearly popped
  if (tg && s.grounded && t > b.fartAt && room.phase === 'play') {
    const to = sub(tg.p, s.p), gap = len(to);
    const chase = gap > b.range + 9 && gap < 40 && nearest(tg.p).pl === pl, flee = p.mass < 45 && gap < 14;
    if (chase || flee) {
      fartPush(s, flee ? mad(mul(to, -1 / gap), n, 0.3) : mad(mul(to, 1 / gap), n, 0.15));
      b.fartAt = t + fartWait(p.mass) + 1 + rand() * 3;
      room.emit('fart', { id: p.id });
    }
  }
  stepPlayer(s, inp, dt);
  s.ev.length = 0;
  p.p = s.p; p.v = s.v; p.look = look;
  p.flags = (s.grounded ? F.GROUND : 0) | (s.launch > 0 ? F.LAUNCH : 0);

  // ---- trigger finger ----
  if (!tg || room.phase !== 'play' || t < b.fireAt || t - b.seenAt < b.react) return;
  const gap = dist(tg.p, s.p);
  if (gap > RANGE) return;
  const o = muzzle(s.p, s.up, look, p.r), line = clear(o, tg.p);
  // the right tool for the distance: pellets up close, the long gun across open ground, the glob otherwise
  const want = line && gap < 13 ? 1 : line && gap > 32 ? 2 : 0;
  if (want !== p.wep) { p.wep = want; b.fireAt = t + SWITCH + 0.1; return; }
  const w = WEAPONS[p.wep];
  b.fireAt = t + (w.rate / 1000) * (1.5 + rand() * 0.8);
  const lead = mad(tg.p, tg.v, clamp(gap / w.speed, 0, 0.8) * b.lead);
  const m = w.straight ? { d: norm(sub(lead, o)), h: 0, s: 1 } : solveAim(o, lead, 0);
  // people who dodge are hard to hit: sideways speed and being in the air both spoil the aim
  const across = len(reject(sub(tg.v, s.v), norm(sub(tg.p, s.p))));
  const tracked = Math.min(1, (t - b.seenAt) / 4);
  const e = b.error * (1.25 - tracked * 0.35) * (1 + across / 15) * (tg.flags & F.GROUND ? 1 : 1.3);
  b.wobble = add(mul(b.wobble, 0.6), [(rand() - 0.5) * e * 1.6, (rand() - 0.5) * e * 1.6, (rand() - 0.5) * e * 1.6]);
  m.d = norm(add(m.d, add(b.wobble, [(rand() - 0.5) * e, (rand() - 0.5) * e, (rand() - 0.5) * e])));
  room.shoot(p, { o, ...m, w: p.wep, seed: (rand() * 4e9) >>> 0 });
}
