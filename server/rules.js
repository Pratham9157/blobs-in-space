// What makes each game different. Every hook is optional:
//   start(r)            a round begins; set up r.st before players hear about it
//   tick(r, dt)         60 times a second during play
//   popped(r, v, by)    v was popped (by may be null or v)
//   hurt(r, v, by, kg)  v lost weight
//   licked(r, p, o)     p's tongue reached o
//   join(r, p) / left(r, p)
//   steer(r, p)         for bots: { to } or { from } a point, or null to just fight
import { add, sub, mul, mad, dot, len, dist, norm } from '../shared/vec.js';
import { MAP, PLANETS, MOUTHS, KICKOFF, HOLE, nearest, upAt, surfacePoint, project, headTo } from '../shared/world.js';
import { WEAPONS } from '../shared/weapons.js';

const rand = Math.random;
const pick = (a) => a[Math.floor(rand() * a.length)];
const living = (r) => [...r.players.values()].filter((p) => p.alive);
const closest = (list, p) => list.reduce((b, o) => (!b || dist(o.p, p.p) < dist(b.p, p.p) ? o : b), null);
const touching = (a, b) => dist(a.p, b.p) < a.r + b.r + 0.9;
const near = (p, at, d) => at && dist(p.p, at) < d;
export const MOUTH_R = 4.6;

// ------------------------------------------------------------ feeding time
const feed = {
  start(r) { r.st.teams = [0, 0]; r.feedAt = 0; },
  tick(r, dt) {
    for (const p of living(r)) {
      for (const t of [0, 1]) {
        if (dist(p.p, MOUTHS[t].p) > MOUTH_R + p.r) continue;
        if (t === p.team) {
          const kg = Math.min(p.mass - 70, Math.max(25, (p.mass - 70) * 1.2) * dt);
          if (kg <= 0) continue;
          p.mass -= kg; p.score += kg; r.st.teams[t] += kg;
        } else { // a raid
          const kg = Math.min(r.st.teams[t], 22 * dt);
          if (kg <= 0) continue;
          r.st.teams[t] -= kg; r.gain(p, kg);
        }
        p.safe = false;
        p.chewing = t === p.team ? 1 : -1;
        r.fed = true;
      }
    }
    if (r.fed && r.time > r.feedAt) {
      r.feedAt = r.time + 0.3; r.fed = false;
      r.set({ teams: r.st.teams });
      for (const p of r.players.values()) if (p.chewing) { r.emit('chomp', { id: p.id, m: p.chewing > 0 ? p.team : 1 - p.team, raid: p.chewing < 0 }); r.score(p, 0); p.chewing = 0; }
    }
  },
  steer(r, p) {
    const b = p.brain;
    if (p.mass > b.full) b.feeding = true;
    if (p.mass < 78) { b.feeding = false; b.full = 120 + rand() * 120; }
    return b.feeding ? { to: MOUTHS[p.team].p } : null;
  },
};

// ------------------------------------------------------------ meatball
const ball = {
  start(r) {
    r.st.teams = [0, 0];
    ball.kickoff(r, 3);
  },
  kickoff(r, wait) {
    const pl = PLANETS[MAP.arena];
    r.ball = { p: mad(project(pl, KICKOFF), upAt(pl, KICKOFF), 9), v: [0, 0, 0], r: 2.6, home: pl.i, by: null, off: true };
    r.ballAt = r.time + wait;
    r.strayAt = 0;
  },
  tick(r, dt) {
    const b = r.ball;
    if (b.off) { if (r.time > r.ballAt) { b.off = false; r.emit('drop', { p: b.p }); } return; }
    for (const p of living(r)) {
      const d = sub(b.p, p.p), l = len(d), gap = l - b.r - p.r;
      if (gap > 0) continue;
      const n = norm(d), closing = dot(sub(p.v, b.v), n);
      b.p = mad(b.p, n, -gap);
      if (closing > 0) r.kickBall(mul(n, closing * 1.25 + 3), p); // dribble; a fast roll is a proper kick
      else b.by = p;
    }
    // Big Mouths inhale
    for (const m of MOUTHS) { const d = sub(m.p, b.p), l = len(d); if (l < 17 && l > 1) b.v = mad(b.v, d, (26 / l) * dt); }
    const at = [0, 1].find((t) => dist(b.p, MOUTHS[t].p) < MOUTH_R + 1.6);
    if (at !== undefined) {
      r.st.teams[at]++;
      r.set({ teams: r.st.teams });
      const by = b.by && r.players.has(b.by.id) ? b.by : null;
      if (by && by.team === at) r.score(by, 1);
      r.emit('goal', { m: at, by: by ? by.id : 0, p: b.p });
      ball.kickoff(r, 3.5);
      return;
    }
    // lost in space, or rolled off to another planet
    r.strayAt = nearest(b.p).pl.i !== MAP.arena ? r.strayAt + dt : 0;
    if (r.strayAt > 5 || (HOLE.r && len(b.p) < HOLE.r + b.r)) ball.kickoff(r, 1.5);
  },
  left(r, p) { if (r.ball && r.ball.by === p) r.ball.by = null; },
  steer(r, p) {
    const b = r.ball;
    if (!b || b.off || p.id % 3 === 0) return null; // one in three stays a thug
    const pl = PLANETS[MAP.arena], go = headTo(pl, b.p, MOUTHS[p.team].p), d = sub(b.p, p.p);
    const behind = dot(norm(d), go) > 0.55;
    return behind ? { to: b.p, shove: b } : { to: mad(b.p, go, -(b.r + p.r + 3.5)) };
  },
};

// ------------------------------------------------------------ hot potato
const bomb = {
  start(r) { r.st.bomb = null; r.bombAt = r.time + 6; r.passed = null; },
  hold(r, p, until, from) {
    r.passed = { from: from || null, at: r.time };
    p.safe = false;
    r.set({ bomb: { by: p.id, until } });
    r.emit('potato', { id: p.id, from: from ? from.id : 0 });
  },
  pass(r, from, to) { if (to.safe || (r.passed.from === to && r.time - r.passed.at < 1.5)) return; bomb.hold(r, to, Math.max(r.st.bomb.until, r.time + 3), from); },
  holder: (r) => r.st.bomb && r.players.get(r.st.bomb.by),
  tick(r) {
    const all = living(r), b = r.st.bomb;
    if (!b) {
      if (r.time > r.bombAt && all.length > 1) {
        const top = Math.max(...all.map((p) => p.score)), lead = all.filter((p) => p.score === top);
        bomb.hold(r, rand() < 0.4 ? pick(lead) : pick(all), r.time + 13 + rand() * 9);
      }
      return;
    }
    const h = bomb.holder(r);
    if (!h || !h.alive) { // popped with it: whoever is closest catches it
      const o = h ? closest(all, h) : pick(all);
      if (o) bomb.hold(r, o, Math.max(b.until, r.time + 5)); else r.set({ bomb: null });
      return;
    }
    if (r.time > b.until) {
      const from = r.passed.from && r.players.has(r.passed.from.id) ? r.passed.from : null;
      r.set({ bomb: null });
      r.bombAt = r.time + 3.5;
      r.emit('boom', { p: h.p, w: 3, big: 1 });
      h.safe = false;
      r.pop(h, from, { k: 'bomb' });
      for (const p of all) if (p !== h) r.score(p, p === from ? 3 : 1);
      return;
    }
    if (r.time - r.passed.at > 0.5) for (const o of all) if (o !== h && touching(o, h)) { bomb.pass(r, h, o); break; }
  },
  licked(r, p, o) { if (r.st.bomb && r.st.bomb.by === p.id) bomb.pass(r, p, o); },
  steer(r, p) {
    const h = bomb.holder(r);
    if (!h) return null;
    if (h === p) { const o = closest(living(r).filter((q) => q !== p && !q.safe && q !== r.passed.from), p); return o ? { to: o.p, lick: o } : null; }
    return near(p, h.p, 20) ? { from: h.p } : null;
  },
};

// ------------------------------------------------------------ golden duck
const duck = {
  start(r) { const pl = PLANETS[MAP.arena]; r.st.duck = { p: surfacePoint(pl, rand, 1), by: 0 }; r.duckLock = { id: 0, until: 0 }; r.duckSec = 0; r.duckIdle = r.time; },
  take(r, p) { p.duckLost = 0; p.safe = false; r.duckSec = 0; r.set({ duck: { p: null, by: p.id } }); r.emit('quack', { id: p.id, p: p.p }); },
  lose(r, p) {
    const pl = nearest(p.p).pl, side = norm([rand() - 0.5, rand() - 0.5, rand() - 0.5]);
    r.duckLock = { id: p.id, until: r.time + 2 };
    r.duckIdle = r.time;
    r.set({ duck: { p: project(pl, mad(p.p, side, 4 + p.r), 1), by: 0 } });
  },
  tick(r, dt) {
    const d = r.st.duck;
    if (d.by) {
      const h = r.players.get(d.by);
      if (!h) return;
      r.duckSec += dt;
      if (r.duckSec >= 1) { r.duckSec -= 1; r.score(h, 1); }
      return;
    }
    const p = closest(living(r).filter((q) => q.id !== r.duckLock.id || r.time > r.duckLock.until), { p: d.p });
    if (p && dist(p.p, d.p) < p.r + 1.8) duck.take(r, p);
    else if (r.time - r.duckIdle > 25) { r.duckIdle = r.time; r.set({ duck: { p: surfacePoint(pick(living(r).map((q) => nearest(q.p).pl)) || PLANETS[MAP.arena], rand, 1), by: 0 } }); }
  },
  hurt(r, v, by, kg) { if (r.st.duck.by === v.id && by !== v) { v.duckLost += kg; if (v.duckLost > 35 + v.mass * 0.15) duck.lose(r, v); } },
  popped(r, v) { if (r.st.duck.by === v.id) duck.lose(r, v); },
  left(r, p) { if (r.st.duck.by === p.id) duck.lose(r, p); },
  licked(r, p, o) { if (r.st.duck.by === o.id) duck.take(r, p); },
  steer(r, p) {
    const d = r.st.duck;
    if (d.by === p.id) { const o = closest(living(r).filter((q) => q !== p), p); return o && near(p, o.p, 24) ? { from: o.p } : null; }
    if (!d.by) return { to: d.p };
    const h = r.players.get(d.by);
    return h && dist(h.p, p.p) > 18 ? { to: h.p } : null;
  },
};

// ------------------------------------------------------------ the mould
const mould = {
  start(r) { r.waveN = 0; r.zero = null; mould.wave(r); },
  wave(r) {
    const all = [...r.players.values()].sort(() => rand() - 0.5);
    const n = all.length < 2 ? 0 : Math.max(1, Math.round(all.length / 7));
    const bad = new Set(all.filter((p) => p !== r.zero).slice(0, n));
    r.zero = [...bad][0] || null;
    for (const p of all) {
      const m = bad.has(p);
      if (p.mould !== m) { p.mould = m; r.touched(p); }
      if (p.alive && p.mass < 100) p.mass = 100;
    }
    r.waveN++;
    r.set({ wave: { n: r.waveN, from: r.time + 4, until: r.time + 60 } });
  },
  infect(r, v, by) {
    if (v.mould) return;
    v.mould = true;
    v.mass = Math.max(v.mass, 100);
    r.touched(v);
    r.emit('infect', { id: v.id, by: by ? by.id : 0 });
    if (by && by !== v) r.score(by, 5);
  },
  join(r, p) { p.mould = r.phase === 'play' && !!r.st.wave && r.time > r.st.wave.from; }, // no sneaking in clean
  tick(r) {
    const w = r.st.wave, all = living(r), sick = all.filter((p) => p.mould), clean = all.filter((p) => !p.mould);
    const everyone = [...r.players.values()];
    if (everyone.length < 2) return;
    if (!everyone.some((p) => p.mould)) return mould.wave(r); // patient zero left the game
    if (r.time > w.from && r.time < w.until)
      for (const s of sick) for (const c of clean) if (!s.safe && !c.safe && !c.mould && touching(s, c)) mould.infect(r, c, s);
    const left = everyone.filter((p) => !p.mould);
    if (left.length && r.time < w.until) { r.lastClean = left; return; }
    for (const p of left.length ? left : r.lastClean || []) if (r.players.has(p.id)) r.score(p, left.length ? 10 : 5);
    r.emit('cured', { ids: left.map((p) => p.id), last: left.length ? 0 : (r.lastClean || [])[0]?.id || 0 });
    r.lastClean = null;
    mould.wave(r);
  },
  popped(r, v, by) { if (!v.mould) { if (r.time > r.st.wave.from) mould.infect(r, v, by && by.mould ? by : null); } else if (by && by !== v && !by.mould) r.score(by, 2); },
  steer(r, p) {
    const o = closest(living(r).filter((q) => q.mould !== p.mould && !q.safe), p);
    if (!o) return null;
    if (p.mould) return r.time > r.st.wave.from ? { to: o.p } : null;
    return near(p, o.p, 17) ? { from: o.p } : null;
  },
};

// ------------------------------------------------------------ gun lottery
const guns = {
  start(r) { r.bag = []; r.st.gun = guns.draw(r); },
  draw(r) { // a shuffled bag, so every gun turns up. Identity Theft does no damage, so it sits this one out
    if (!r.bag.length) r.bag = WEAPONS.map((_, i) => i).filter((i) => i !== 6 && i !== r.st.gun?.w).sort(() => rand() - 0.5);
    return { w: r.bag.pop(), until: r.time + 20 };
  },
  tick(r) { if (r.time > r.st.gun.until) { r.set({ gun: guns.draw(r) }); r.emit('gun', { w: r.st.gun.w }); } },
  popped(r, v, by) { if (by && by !== v) r.score(by, 1); },
};

export const RULES = { chonk: {}, feed, ball, bomb, duck, mould, guns };
