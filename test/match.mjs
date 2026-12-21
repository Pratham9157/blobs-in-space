// Fast-forwards bot-only matches and reports how the bots played: node test/match.mjs [players] [map|all] [rounds]
import { Room, MAP_IDS } from '../server/room.js';
import { MAPS, PLANETS, nearest } from '../shared/world.js';
import { dist } from '../shared/vec.js';
import { WEAPONS } from '../shared/weapons.js';
const [n = 8, map = 'all', rounds = 1] = process.argv.slice(2);
let bad = 0;
for (const ma of map === 'all' ? MAP_IDS : [map]) for (let k = 0; k < rounds; k++) {
  const r = new Room('t', { fill: Number(n), map: ma }), why = {}, gun = WEAPONS.map(() => ({ shots: 0, pops: 0 })), t0 = performance.now();
  r.balanceBots(); r.setMap(ma); // rooms wait in the lobby for people; bots need no asking
  let lost = 0, stuck = 0, samples = 0, apart = 0, worst = 0;
  const was = new Map(), still = new Map();
  for (let i = 0; r.phase === 'play'; i++) {
    const t = performance.now(); r.tick(); worst = Math.max(worst, performance.now() - t);
    for (const e of r.out) {
      if (e.t === 'pop') { why[e.k] = (why[e.k] || 0) + 1; if (e.k === 'shot') gun[e.w].pops++; }
      if (e.t === 'shot') gun[e.w].shots++;
    }
    r.out = [];
    if (i % 60) continue;
    const alive = [...r.players.values()].filter((p) => p.alive);
    for (const p of alive) {
      const q = nearest(p.p);
      if (!p.p.every(Number.isFinite) || q.d < -1.5 || q.d > 130) { lost++; if (process.env.WHY) console.log('   lost:', p.name, 'near', q.pl.name, 'height', q.d.toFixed(1), 'speed', Math.hypot(...p.v).toFixed(1), 'farted', (r.time - (p.brain.fartAt - 6)).toFixed(1) + 's ago?', 'pos', p.p.map(Math.round).join(',')); }
      // a bot that has not moved 2m in 5 seconds, while alive, is stuck
      const w = was.get(p.id); was.set(p.id, p.p);
      const s = w && dist(w, p.p) < 0.4 ? (still.get(p.id) || 0) + 1 : 0; still.set(p.id, s);
      if (s === 5) { stuck++; if (process.env.WHY) { const b = p.brain, st = b.s; console.log('   stuck:', PLANETS[st.pl].name, 'alt', st.alt.toFixed(2), 'ground', st.grounded, 'speed', Math.hypot(...st.v).toFixed(1), 'target', b.target?.name, 'goal', !!b.goal, 'unstick', r.time < b.unstickUntil, 'pos', p.p.map(Math.round).join(',')); } }
      samples++;
    }
    // is the fight together? share of bots with nobody within 50m
    apart += alive.filter((p) => !alive.some((o) => o !== p && dist(o.p, p.p) < 50)).length;
  }
  const { title, board } = r.results, all = [...r.players.values()];
  const fired = all.reduce((s, p) => s + p.stats.fired, 0), hits = all.reduce((s, p) => s + p.stats.hits, 0), kills = all.reduce((s, p) => s + p.stats.kills, 0);
  const mins = r.round / 60, alone = apart / samples;
  const problems = [lost && `LOST x${lost}`, stuck && `STUCK x${stuck}`, alone > 0.2 && `ALONE ${(alone * 100) | 0}%`, worst > 25 && `SLOW TICK ${worst | 0}ms`].filter(Boolean);
  bad += problems.length;
  console.log(`${MAPS[ma].name.padEnd(11)} ${n} bots, ${((performance.now() - t0) / 1000).toFixed(1)}s: ${title.name} ${title.text}. accuracy ${((hits / fired) * 100) | 0}% of ${(fired / mins / n) | 0} shots a minute each, ${(kills / mins / n).toFixed(1)} pops a minute each, alone ${(alone * 100) | 0}% of the time, pops by ${JSON.stringify(why)}, guns ${gun.map((g, i) => `${WEAPONS[i].name} ${g.shots} shots ${g.pops} pops`).join(', ')} ${problems.join(' ') || 'ok'}`);
  console.log('   ', board.map((b) => `${b.name} ${b.score}/${b.stolen}kg`).join(', '));
}
if (bad) { console.log(`${bad} problems`); process.exit(1); }
