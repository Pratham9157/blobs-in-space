// People joining, leaving, voting, switching games and sending junk, in every mode on every map: node test/chaos.mjs
import { Room, MAX_PLAYERS } from '../server/room.js';
import { MODES } from '../shared/modes.js';
import { MAPS } from '../shared/world.js';
import { packSnap, unpackSnap } from '../shared/proto.js';
const ws = () => ({ readyState: 1, bufferedAmount: 0, send() {} }), pick = (a) => a[Math.floor(Math.random() * a.length)];
let bad = 0, worst = 0, games = 0;
for (const mode in MODES) for (const map in MAPS) {
  const r = new Room('c', { mode, map, round: 40, fill: pick([0, 1, 2, 6, 20]) });
  const people = [];
  try {
    for (let i = 0; i < 60 * 70; i++) {
      if (Math.random() < 0.01 && people.length < MAX_PLAYERS) { const p = r.addHuman(ws(), { name: 'H' }); if (p) people.push(p); }
      if (Math.random() < 0.008 && people.length) { const p = people.splice(Math.floor(Math.random() * people.length), 1)[0]; r.remove(p); r.balanceBots(); }
      const p = people.length && pick(people), q = pick([...r.players.values()]);
      if (p && q && Math.random() < 0.3) {
        if (p.alive && q.alive && Math.random() < 0.2) p.p = q.p.slice(); // humans own their position
        r.onMessage(p, pick([{ t: 'lick', id: q.id }, { t: 'lick', id: -2 }, { t: 'slam', p: 50 }, { t: 'vote', i: pick([0, 1, 2, 9, 'x', -1]) }, { t: 'taunt' }, { t: 'grab', id: [...r.drops.keys()][0], k: pick([0, 1, 7]) }, { t: 'game', mode: 'nope', map: 'constructor' }, { t: 'f', w: Math.floor(Math.random() * 11), o: p.p, d: [Math.random() - 0.5, 1, Math.random()], seed: 1 }, { t: 'f' }, { t: 'fill', n: 1e9 }, {}]));
      }
      if (i === 60 * 50) r.setGame(pick(Object.keys(MODES)), pick(Object.keys(MAPS)));
      const t = performance.now();
      r.tick();
      worst = Math.max(worst, performance.now() - t);
      JSON.stringify(r.out); r.out = [];
      if (i % 30 === 0) {
        const s = unpackSnap(packSnap(r.time, [...r.players.values()], r.ball && !r.ball.off ? r.ball : null));
        if (s.list.length !== r.players.size || !!s.ball !== !!(r.ball && !r.ball.off)) throw new Error('snapshot mismatch');
        for (const x of r.players.values()) if (![...x.p, x.mass, x.score].every(Number.isFinite)) throw new Error('not a number: ' + x.name);
        const all = [...r.players.values()], a = all.filter((x) => x.team).length;
        if (MODES[r.mode].teams && all.length > 3 && Math.abs(all.length - 2 * a) > Math.max(3, all.length * 0.5)) throw new Error(`lopsided teams ${a} of ${all.length}`);
        JSON.stringify(r.snapshotFor(null));
      }
    }
    games++;
  } catch (e) { bad++; console.log(`FAIL ${mode} on ${map}:`, e.stack.split('\n').slice(0, 4).join('\n')); }
}
console.log(`${games} games survived, ${bad} broke, slowest tick ${worst.toFixed(0)}ms`);
process.exit(bad ? 1 : 0);
