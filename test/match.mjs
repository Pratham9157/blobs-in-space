// Fast-forwards bot-only matches and prints what happened: node test/match.mjs [players] [mode|all] [map|all]
import { Room } from '../server/room.js';
import { MODES } from '../shared/modes.js';
import { MAPS, nearest } from '../shared/world.js';
const [n = 8, mode = 'chonk', map = 'drain'] = process.argv.slice(2);
for (const mo of mode === 'all' ? Object.keys(MODES) : [mode]) for (const ma of map === 'all' ? Object.keys(MAPS) : [map]) {
  const r = new Room('t', { fill: Number(n), mode: mo, map: ma }), c = {}, w = {}, t0 = performance.now();
  r.balanceBots();
  let lost = 0;
  for (let i = 0; r.phase === 'play'; i++) {
    r.tick();
    for (const e of r.out) { c[e.t] = (c[e.t] || 0) + 1; if (e.t === 'pop') { const k = e.k === 'shot' ? 'gun' + e.w : e.k; w[k] = (w[k] || 0) + 1; } }
    r.out = [];
    if (i % 60 === 0) for (const p of r.players.values()) { const q = nearest(p.p); if (p.alive && (!p.p.every(Number.isFinite) || q.d < -1.5 || q.d > 130)) lost++; }
  }
  const { title, board } = r.results;
  console.log(`\n${MODES[mo].name} on ${MAPS[ma].name}: ${((performance.now() - t0) / 1000).toFixed(1)}s. ${title.name} ${title.text}${lost ? `  LOST IN SPACE x${lost}` : ''}`);
  console.log('  scores', board.map((b) => b.score).join(' '), '| kills', board.map((b) => b.kills).join(' '), '| teams', JSON.stringify(r.st.teams?.map(Math.round)));
  console.log('  pops', JSON.stringify(w));
  const { shot, hit, snap, food, eat, gone, score, st, tp, ...rest } = c;
  console.log('  ', JSON.stringify(rest));
}
