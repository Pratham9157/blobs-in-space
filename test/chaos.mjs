// People joining, leaving, voting, switching maps and sending junk: node test/chaos.mjs
import { Room, MAX_PLAYERS, MAP_IDS } from '../server/room.js';
import { packSnap, unpackSnap } from '../shared/proto.js';
const ws = () => ({ readyState: 1, bufferedAmount: 0, send() {}, close() { this.readyState = 3; } }), pick = (a) => a[Math.floor(Math.random() * a.length)];
let bad = 0, worst = 0, games = 0;
for (const map of MAP_IDS) for (let g = 0; g < 4; g++) {
  const r = new Room('c', { map, round: 40, fill: pick([0, 1, 2, 6, 20]) });
  const people = [];
  try {
    for (let i = 0; i < 60 * 70; i++) {
      if (Math.random() < 0.01 && people.length < MAX_PLAYERS) { const p = r.addHuman(ws(), { name: 'H', aids: pick([undefined, {}, { shoot: 'x' }, null]) }); if (p) { p.key = 'k' + Math.random(); people.push(p); } }
      if (Math.random() < 0.008 && people.length) { const p = people.splice(Math.floor(Math.random() * people.length), 1)[0]; r.remove(p); r.balanceBots(); }
      if (Math.random() < 0.004 && people.length) r.away(pick(people));
      const p = people.length && pick(people), q = pick([...r.players.values()]);
      if (p && q && Math.random() < 0.3) {
        if (p.alive && q.alive && Math.random() < 0.2) p.p = q.p.slice(); // humans own their position
        r.onMessage(p, pick([{ t: 'vote', i: pick([0, 1, 2, 9, 'x', -1]) }, { t: 'ready', on: pick([true, false, 'yes']) }, { t: 'ready', on: true }, { t: 'end' }, { t: 'kick', id: pick([q.id, p.id, 999, 'x']) }, { t: 'f', o: p.p, d: [Math.random() - 0.5, 1, Math.random()], w: pick([0, 1, 2, 3, -1, 'length', 1.5, undefined]), seed: 1 }, { t: 'f' }, { t: 'f', o: p.p, d: [NaN, 1, 0] }, { t: 'fill', n: pick([1e9, -3, 4.5, 3]) }, { t: 'aids', a: { shoot: true } }, {}]));
      }
      if (i % 600 === 0) { const s = Room.restore('c', JSON.parse(JSON.stringify(r.save()))); if (!s || s.humans.length !== r.humans.filter((h) => h.key).length) throw new Error('save and restore disagree'); }
      const t = performance.now();
      r.tick();
      worst = Math.max(worst, performance.now() - t);
      JSON.stringify(r.out); r.out = [];
      if (i % 30 === 0) {
        const s = unpackSnap(packSnap(r.time, [...r.players.values()], null));
        if (s.list.length !== r.players.size) throw new Error('snapshot mismatch');
        for (const x of r.players.values()) if (![...x.p, x.mass].every(Number.isFinite)) throw new Error('not a number: ' + x.name);
        if (r.players.size > MAX_PLAYERS) throw new Error('too many players');
        if (r.host && !r.players.has(r.host)) throw new Error('the host is gone');
      }
    }
    games++;
  } catch (e) { bad++; console.log(`${map}: ${e.stack}`); }
}
console.log(`${games} games survived, ${bad} broke, slowest tick ${worst.toFixed(0)}ms`);
process.exit(bad ? 1 : 0);
