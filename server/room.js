// One match. Players own their movement; the server owns mass, bullets, hits and the clock.
import { add, sub, mul, mad, dot, len, dist, norm, clamp, reject, finite3, anyPerp } from '../shared/vec.js';
import { MAPS, MAP, PLANETS, HOLE, MOUTHS, useWorld, nearest, upAt, surfacePoint, onLava, project, headTo } from '../shared/world.js';
import { radiusOf, expandShot, stepBullet, stepBall, slurpTarget } from '../shared/physics.js';
import { WEAPONS, EVENTS, FREE_MASS, POP_MASS, START_MASS, HATS, COLORS, randomGuns } from '../shared/weapons.js';
import { MODES, TEAMS, MOULD, mates, speedOf, onlyGun } from '../shared/modes.js';
import { RULES } from './rules.js';
import { F, packSnap, unpackState } from '../shared/proto.js';
import { makeBrain, driveBot, BOT_NAMES } from './bots.js';

export const MAX_PLAYERS = 20;
const RESULTS = 18, WEIGH_IN = 30, MAX_TRAPS = 3;
export const BALL = -2; // stands in for a player id when someone licks the meatball
// burps that fall from the sky belong to nobody
const SKY = { id: 0, bot: true, sky: true, alive: false, spent: 0, p: [0, 900, 0], v: [0, 0, 0], r: 0 };
const DT = 1 / 60;
const rand = Math.random;
const pick = (a) => a[Math.floor(rand() * a.length)];
const r2 = (p) => p.map((x) => Math.round(x * 100) / 100);

const freshStats = () => ({
  kills: 0, deaths: 0, selfOwn: 0, longest: 0, peak: START_MASS, snacks: 0, squish: 0, drained: 0, fired: 0, stolen: 0, swaps: 0, lava: 0,
});

const readAids = (a) => ({ shoot: a?.shoot === true, aim: a?.aim !== false });

export class Room {
  constructor(name, opts = {}) {
    this.name = name;
    this.players = new Map();
    this.watchers = new Set(); // sockets on the menu screen
    this.bullets = [];
    this.wells = [];
    this.food = new Map();
    this.out = [];
    this.traps = new Map();
    this.nextTrap = 1;
    this.drops = new Map(); // guns lying on the ground
    this.nextDrop = 1;
    this.nextBullet = 1;
    this.nextFood = 1;
    this.fill = opts.fill ?? 6;
    this.time = 0;
    this.acc = 0;
    this.last = performance.now();
    this.snapAt = 0;
    this.round = opts.round;
    this.mode = opts.mode ?? 'chonk';
    this.map = opts.map ?? 'drain';
    this.st = {}; // public state of the current game: team totals, who has the duck, and so on
    this.ball = null;
    this.host = 0; // whoever has been here longest decides how much phones are helped
    this.aids = { shoot: false, aim: true };
    this.nextAids = this.aids; // changes wait for the next game, so nobody can flip them mid-fight
    this.votes = new Map();
    this.changeAt = 0;
    this.event = null;
    this.startRound();
  }

  get humans() { return [...this.players.values()].filter((p) => !p.bot); }
  get empty() { return this.humans.length === 0 && this.watchers.size === 0; }
  get rule() { return RULES[this.mode]; }
  emit(t, m = {}) { this.out.push({ t, ...m }); }
  set(patch) { Object.assign(this.st, patch); this.emit('st', { s: patch }); }
  score(p, n) { p.score += n; this.emit('score', { id: p.id, s: p.score }); }
  touched(p) { this.emit('meta', this.meta(p)); }
  mates(a, b) { return mates(this.mode, a, b); }

  // ------------------------------------------------------------ people
  freeId() { for (let i = 1; i < 256; i++) if (!this.players.has(i)) return i; return 0; }

  makePlayer(info, ws) {
    useWorld(this.map);
    const p = {
      score: 0, team: 0, mould: false, guns: [0, 4],
      id: this.freeId(), ws, bot: !ws, name: info.name, color: info.color, hat: info.hat,
      mass: START_MASS, r: 1, p: [0, 200, 0], v: [0, 0, 0], look: [1, 0, 0], flags: 0, wep: 0, tongue: null,
      alive: false, safe: false, safeUntil: 0, respawnAt: 0, epoch: 0, ping: 0, hist: [], lastFire: {}, spent: 0,
      stats: freshStats(), lastHurt: null, squishAt: {}, lavaAt: 0, lickAt: 0, slamAt: 0, tauntAt: 0, owed: 0,
    };
    const size = (t, humans) => [...this.players.values()].filter((q) => q.team === t && (!humans || !q.bot)).length;
    const gap = size(0, !!ws) - size(1, !!ws) || size(0) - size(1);
    p.team = gap > 0 ? 1 : gap < 0 ? 0 : rand() < 0.5 ? 0 : 1;
    this.players.set(p.id, p);
    this.rule.join?.(this, p);
    this.emit('join', this.meta(p));
    this.spawn(p);
    return p;
  }

  meta(p) {
    const color = MODES[this.mode].teams ? TEAMS[p.team].color : p.mould ? MOULD : p.color;
    return { id: p.id, name: p.name, color, hat: p.hat, bot: p.bot, kills: p.stats.kills, score: p.score, team: p.team, mould: p.mould };
  }

  addHuman(ws, m) {
    if (this.humans.length >= MAX_PLAYERS) { // a saved seat is worth less than somebody at the door
      const gone = this.humans.filter((p) => p.backBy).sort((a, b) => a.backBy - b.backBy)[0];
      if (!gone) return null;
      this.remove(gone);
    }
    if (this.players.size >= MAX_PLAYERS) this.dropBot();
    const name = String(m.name ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 14) || 'Nameless Blob';
    const first = !this.humans.length;
    if (first && m.aids) this.aids = this.nextAids = readAids(m.aids);
    const p = this.makePlayer({
      name,
      color: COLORS.includes(m.color) ? m.color : pick(COLORS),
      hat: HATS.includes(m.hat) ? m.hat : 'none',
    }, ws);
    if (first) { this.host = p.id; this.emitAids(); }
    this.balanceBots();
    return p;
  }

  emitAids() { this.emit('aids', { host: this.host, now: this.aids, next: this.nextAids }); }

  /** Their connection went away. Keep their place for a little while. */
  away(p) { p.ws = null; p.backBy = this.time + 20; p.flags = 0; p.tongue = null; p.v = [0, 0, 0]; }
  /** Same player, new connection. */
  resume(ws, key) {
    const p = key && this.humans.find((q) => q.key === key);
    if (!p) return null;
    const old = p.ws;
    p.ws = ws; p.backBy = 0; p.safeUntil = Math.max(p.safeUntil, this.time + 1);
    if (old) old.close(1000, 'Moved');
    return p;
  }

  dropBot() {
    const all = [...this.players.values()], big = all.filter((p) => p.team).length * 2 > all.length ? 1 : 0;
    const bots = all.filter((p) => p.bot), b = (MODES[this.mode].teams && bots.filter((p) => p.team === big).pop()) || bots.pop();
    if (b) this.remove(b);
  }
  balanceBots() {
    const want = clamp(this.fill - this.humans.length, 0, MAX_PLAYERS - this.humans.length);
    let have = this.players.size - this.humans.length;
    while (have > want) { this.dropBot(); have--; }
    while (have < want) {
      const used = new Set([...this.players.values()].map((p) => p.name));
      const b = this.makePlayer({ name: pick(BOT_NAMES.filter((n) => !used.has(n))) || 'Bot', color: pick(COLORS), hat: pick(HATS) }, null);
      b.brain = makeBrain(b);
      have++;
    }
  }
  remove(p) {
    this.players.delete(p.id);
    this.votes.delete(p.id);
    this.rule.left?.(this, p);
    this.emit('leave', { id: p.id });
    if (p.id === this.host) { this.host = this.humans[0]?.id ?? 0; this.emitAids(); }
  }

  // ---- guns on the ground ----
  dropInfo(d) { return { id: d.id, w: d.w, p: r2(d.p) }; }
  dropGun(at, w) {
    if (this.mode === 'guns') return;
    if (this.drops.size >= 24) this.takeDrop(this.drops.values().next().value);
    const pl = nearest(at).pl, side = norm([rand() - 0.5, rand() - 0.5, rand() - 0.5]);
    const d = { id: this.nextDrop++, w, p: project(pl, mad(at, side, 1.5), 0.9), until: this.time + 30 };
    this.drops.set(d.id, d);
    this.emit('gundrop', this.dropInfo(d));
  }
  takeDrop(d) { this.drops.delete(d.id); this.emit('gungone', { id: d.id }); }
  /** Trade the gun in slot k for one on the ground. The old one stays behind. */
  grab(p, id, k) {
    const d = this.drops.get(id);
    if (!d || !p.alive || onlyGun(this.mode, this.st, p) >= 0 || dist(d.p, p.p) > p.r + 6 || p.guns.includes(d.w)) return;
    k = k === 1 ? 1 : 0;
    const old = p.guns[k];
    p.guns[k] = d.w;
    this.takeDrop(d);
    this.dropGun(p.p, old);
    this.emit('guns', { id: p.id, g: p.guns, k, got: 1 });
  }

  snapshotFor(p) {
    return {
      t: 'init', id: p ? p.id : 0, now: this.time, phase: this.phase, ends: this.endsAt, fill: this.fill,
      aids: { host: this.host, now: this.aids, next: this.nextAids },
      event: this.event && { id: this.event.id, until: this.event.until }, results: this.results,
      players: [...this.players.values()].map((q) => this.meta(q)),
      food: [...this.food.values()].map((f) => [f.id, ...r2(f.p), f.m]),
      wells: this.wells.map((w) => ({ p: w.p, until: w.until })),
      mode: this.mode, map: this.map, st: this.st, traps: [...this.traps.values()].map((x) => this.trapInfo(x)), tally: this.tally(), drops: [...this.drops.values()].map((d) => this.dropInfo(d)), guns: p ? p.guns : null,
      spawn: p ? { p: r2(p.p), v: p.v, e: p.epoch, alive: p.alive } : null,
    };
  }

  // ------------------------------------------------------------ round flow
  setGame(mode, map) { this.mode = mode; this.map = map; this.startRound(); }

  startRound() {
    useWorld(this.map);
    this.aids = this.nextAids;
    this.phase = 'play';
    this.endsAt = this.time + (this.round ?? MODES[this.mode].len);
    this.st = {};
    this.ball = null;
    this.traps.clear();
    this.drops.clear();
    this.votes.clear();
    this.nextEventAt = this.time + 35;
    this.event = null;
    this.results = null;
    this.bullets = [];
    this.wells = [];
    this.food.clear();
    for (let i = 0; i < 130; i++) this.dropFood(null, 0, true);
    const all = [...this.players.values()].sort(() => rand() - 0.5).sort((a, b) => a.bot - b.bot);
    all.forEach((p, i) => { p.stats = freshStats(); p.score = 0; p.mould = false; p.team = i % 2; });
    this.rule.start?.(this);
    this.emit('round', {
      aids: { host: this.host, now: this.aids, next: this.nextAids },
      mode: this.mode, map: this.map, st: this.st, players: all.map((p) => this.meta(p)),
      ends: this.endsAt, food: [...this.food.values()].map((f) => [f.id, ...r2(f.p), f.m]),
    });
    for (const p of all) this.spawn(p);
  }

  endRound() {
    this.phase = 'end';
    this.endsAt = this.time + RESULTS;
    this.event = null;
    this.bullets = [];
    this.wells = [];
    const all = [...this.players.values()], M = MODES[this.mode], byMass = this.mode === 'chonk';
    const board = all.map((p) => {
      const mass = p.alive ? Math.round(p.mass) : 0, score = byMass ? mass : Math.round(p.score);
      return { id: p.id, name: p.name, color: this.meta(p).color, bot: p.bot, mass, score, kills: p.stats.kills, deaths: p.stats.deaths };
    }).sort((a, b) => b.score - a.score || b.kills - a.kills);
    let title;
    if (M.teams) {
      const [a, b] = this.st.teams.map(Math.round);
      title = a === b ? { name: 'Nobody', text: `wins. ${a} all`, color: 0xfff4dc } : { name: 'TEAM ' + TEAMS[a > b ? 0 : 1].name, text: `wins ${Math.max(a, b)} to ${Math.min(a, b)}`, color: TEAMS[a > b ? 0 : 1].color };
    } else {
      const w = board[0];
      title = !w || !w.score ? { name: 'Nobody', text: 'wins', color: 0xfff4dc } : { name: w.name, color: w.color, text: byMass ? `wins at ${w.mass}kg` : `wins with ${w.score} ${w.score === 1 ? M.unit.replace(/s$/, '') : M.unit}` };
    }
    const defs = [
      ['longest', 'Long Distance Relationship', (v) => `landed a hit from ${Math.round(v)}m of flight`, 60],
      ['selfOwn', 'Own Worst Enemy', (v) => `shot themselves ${v} time${v > 1 ? 's' : ''}`, 1],
      ['squish', 'Steamroller', (v) => `flattened ${v} player${v > 1 ? 's' : ''}`, 1],
      ['drained', 'Drain Enthusiast', (v) => `fell in the black hole ${v} time${v > 1 ? 's' : ''}`, 1],
      ['swaps', 'Identity Thief', (v) => `stole ${v} place${v > 1 ? 's' : ''}`, 2],
      ['peak', 'Absolute Unit', (v) => `peaked at ${Math.round(v)}kg`, 150],
      ['lava', 'Hot Feet', (v) => `stepped in lava ${v} times`, 4],
      ['snacks', 'Pacifist (Hungry)', (v) => `ate ${v} snacks`, 10],
      ['fired', 'Spray and Pray', (v) => `fired ${v} shots`, 60],
      ['deaths', 'Pinata', (v) => `popped ${v} times`, 3],
    ];
    const awards = [];
    for (const [k, title, text, min] of defs) {
      const top = all.slice().sort((a, b) => b.stats[k] - a.stats[k])[0];
      if (top && top.stats[k] >= min) awards.push({ title, name: top.name, color: top.color, text: text(top.stats[k]) });
    }
    this.votes.clear();
    this.options = this.deal();
    this.results = { title, board, unit: byMass || M.teams ? '' : M.unit, awards: awards.slice(0, 5), options: this.options };
    this.emit('end', { ends: this.endsAt, results: this.results });
  }

  /** Three different games on three different maps, none of them the one just played. */
  deal() {
    const mix = (o, not) => Object.keys(o).filter((k) => k !== not).sort(() => rand() - 0.5);
    const maps = mix(MAPS, this.map);
    return mix(MODES, this.mode).slice(0, 3).map((mode, i) => ({ mode, map: maps[i] }));
  }
  tally() { const n = [0, 0, 0]; for (const i of this.votes.values()) n[i]++; return n; }

  // ------------------------------------------------------------ spawning & food
  spawn(p) {
    const others = [...this.players.values()].filter((q) => q !== p && q.alive);
    const crowd = PLANETS.map((pl) => others.filter((q) => nearest(q.p).pl === pl).length);
    let pl;
    if (MODES[this.mode].teams) pl = PLANETS[MAP.arena];
    else if (!others.length) pl = pick(PLANETS);
    else { // keep the fight together: land where people are, and spill over only when it gets packed
      const humans = others.filter((q) => !q.bot), i = humans.length ? nearest(pick(humans).p).pl.i : crowd.indexOf(Math.max(...crowd));
      const open = PLANETS.filter((x, k) => crowd[k] < 7).sort((a, b) => dist(a.c, PLANETS[i].c) - dist(b.c, PLANETS[i].c));
      pl = open[0] || pick(PLANETS);
    }
    let best = null, bd = -Infinity;
    for (let i = 0; i < 12; i++) {
      const c = surfacePoint(pl, rand, 5);
      let d = Math.min(60, ...others.map((q) => dist(q.p, c) - q.r - (this.mates(p, q) ? -30 : 0)));
      if (MODES[this.mode].teams) d = Math.min(d, 14) - dist(c, MOUTHS[p.team].p) * 0.5; // start on your own side
      if (d > bd) { bd = d; best = c; }
    }
    p.mass = START_MASS; p.alive = true; p.spent = 0; p.owed = 0; p.lastHurt = null; p.tongue = null;
    p.safe = true; p.safeUntil = this.time + 3;
    p.guns = randomGuns();
    if (p.bot) p.wep = p.guns[0];
    this.emit('guns', { id: p.id, g: p.guns });
    this.teleport(p, best, [0, 0, 0], 'spawn');
  }

  teleport(p, pos, v, why) {
    p.p = pos; p.v = v; p.hist = []; p.epoch = (p.epoch + 1) & 255; p.tongue = null;
    p.r = radiusOf(p.mass, this.is('opposite'));
    if (p.brain) p.brain.reset(p);
    this.emit('tp', { id: p.id, p: r2(pos), v: r2(v), e: p.epoch, why });
  }

  dropFood(p, m, quiet) {
    if (!p) {
      // bigger planets get more, and team games keep it where the fight is
      const pl = MODES[this.mode].teams && rand() < 0.7 ? PLANETS[MAP.arena] : this.foodPlanet();
      p = surfacePoint(pl, rand, 0.9);
      m = rand() < 0.07 ? 30 : 7;
    }
    const f = { id: this.nextFood++, p, m: Math.round(m) };
    this.food.set(f.id, f);
    if (!quiet) this.emit('food', { f: [f.id, ...r2(p), f.m] });
  }
  foodPlanet() {
    let k = rand() * PLANETS.reduce((s, pl) => s + pl.reach, 0);
    return PLANETS.find((pl) => (k -= pl.reach) <= 0) || PLANETS[0];
  }
  spill(at, m, n) {
    if (this.food.size > 320) return;
    const pl = nearest(at).pl, up = upAt(pl, at);
    for (let i = 0; i < n; i++) {
      const side = reject(norm([rand() - 0.5, rand() - 0.5, rand() - 0.5]), up);
      this.dropFood(project(pl, mad(at, side, 2 + rand() * 4), 0.9), m / n);
    }
  }

  is(id) { return !!this.event && this.event.id === id; }
  leader() {
    let b = null;
    for (const p of this.players.values()) if (p.alive && (!b || p.mass > b.mass)) b = p;
    return b;
  }

  // ------------------------------------------------------------ violence
  gain(p, m) {
    if (!p.alive) return;
    p.mass = Math.min(4000, p.mass + m);
    if (p.mass > p.stats.peak) p.stats.peak = p.mass;
  }

  push(p, v) {
    const k = mul(v, 1 / Math.pow(Math.max(p.r, 0.6), 0.7));
    if (p.brain) p.brain.push(k);
    else this.send(p, { t: 'imp', v: r2(k) });
  }

  hurt(v, amount, by, info) {
    if (!v.alive || this.phase !== 'play' || v.safe) return;
    const self = by === v;
    if (by && this.mates(by, v)) return;
    if (this.mode === 'guns' && !self) amount *= 1.4;
    amount = Math.min(amount, v.mass);
    v.mass -= amount;
    if (by && !self) {
      let g = amount * 0.6;
      if (this.is('ransom') && v === this.leaderNow) g *= 3;
      if (this.mode === 'chonk' && this.endsAt - this.time < WEIGH_IN) g *= 2;
      this.gain(by, g);
      by.stats.stolen += g;
      v.lastHurt = { by, at: this.time };
      if (info.dist > by.stats.longest) by.stats.longest = info.dist;
    }
    v.owed += amount * 0.4;
    if (v.owed > 9 && v.mass > POP_MASS) { this.spill(v.p, v.owed, 1); v.owed = 0; }
    this.emit('hit', { v: v.id, by: by ? by.id : 0, a: Math.round(amount * 10) / 10, w: info.w ?? -1, k: info.k });
    this.rule.hurt?.(this, v, by, amount);
    if (v.mass <= POP_MASS) this.pop(v, by, info);
  }

  pop(v, by, info) {
    const self = !by || by === v;
    if (self && info.k !== 'bomb' && v.lastHurt && this.time - v.lastHurt.at < 6 && v.lastHurt.by.alive) by = v.lastHurt.by;
    v.alive = false;
    v.tongue = null;
    v.respawnAt = this.time + 3.2;
    v.stats.deaths++;
    if (by === v) v.stats.selfOwn++;
    if (by && by !== v) { by.stats.kills++; this.gain(by, 25); }
    this.spill(v.p, 45, 5);
    this.emit('pop', { v: v.id, by: by ? by.id : 0, w: info.w ?? -1, k: info.k, d: Math.round(info.dist || 0), p: r2(v.p) });
    if (onlyGun(this.mode, this.st, v) < 0) this.dropGun(v.p, v.guns.includes(v.wep) ? v.wep : v.guns[0]);
    this.rule.popped?.(this, v, by);
  }

  shoot(p, m) {
    const w = WEAPONS[m.w], only = onlyGun(this.mode, this.st, p);
    if (!w || w.kind === 'beam' || !p.alive || this.phase !== 'play' || (only >= 0 ? only !== m.w : !p.guns.includes(m.w))) return;
    if (this.time - (p.lastFire[m.w] ?? -9) < (w.rate / 1000) * 0.82) return;
    p.lastFire[m.w] = this.time;
    p.safe = false;
    p.stats.fired++;
    const cost = clamp(p.mass - FREE_MASS, 0, w.cost);
    p.mass -= cost;
    p.spent += cost;
    const shot = {
      id: this.nextBullet, own: p.id, w: m.w, o: r2(m.o), d: norm(m.d), h: clamp(+m.h || 0, 0, 2), s: m.s ? 1 : 0,
      tg: Number.isInteger(m.tg) ? m.tg : -1, seed: m.seed >>> 0, c: m.c,
      mega: this.is('mega'), rubber: this.is('rubber'),
    };
    this.nextBullet += w.count;
    this.emit('shot', shot);
    for (const b of expandShot(shot)) { b.owner = p; this.bullets.push(b); }
  }

  // ---- whoopee cushions ----
  trapInfo(x) { return { id: x.id, p: r2(x.p), own: x.own.id }; }
  layTrap(b) {
    const own = b.owner, mine = [...this.traps.values()].filter((x) => x.own === own);
    if (mine.length >= MAX_TRAPS) this.dropTrap(mine[0]);
    const { pl } = nearest(b.p), x = { id: this.nextTrap++, p: project(pl, b.p, 0.2), own, at: this.time, until: this.time + 45 };
    x.up = upAt(pl, x.p);
    this.traps.set(x.id, x);
    this.emit('trap', this.trapInfo(x));
  }
  dropTrap(x) { this.traps.delete(x.id); this.emit('untrap', { id: x.id }); }
  stepTraps() {
    for (const x of this.traps.values()) {
      if (this.time > x.until) { this.dropTrap(x); continue; }
      if (this.time - x.at < 0.6) continue;
      for (const o of this.players.values()) {
        if (!o.alive || dist(o.p, x.p) > o.r + 1.5 || (o === x.own && this.time - x.at < 2)) continue;
        this.traps.delete(x.id);
        this.emit('untrap', { id: x.id, v: o.id, p: r2(x.p) });
        const w = WEAPONS[9];
        this.push(o, mul(x.up, w.knock));
        if (o !== x.own) this.hurt(o, w.dmg + w.pct * o.mass, x.own, { w: 9, k: 'shot', dist: 0 }); // your own is a trampoline
        break;
      }
    }
  }

  blast(at, b, w) {
    const R = w.blast, by = b.owner.sky ? null : b.owner;
    this.emit('boom', { p: r2(at), w: b.w });
    if (this.ball) {
      const d = sub(this.ball.p, at), l = len(d) - this.ball.r;
      if (l < R) this.kickBall(mul(norm(add(norm(d), mul(upAt(nearest(at).pl, at), 0.3))), 30 * (1 - Math.max(0, l) / R * 0.6)), by);
    }
    for (const o of [...this.players.values()]) {
      if (!o.alive) continue;
      const d = sub(o.p, at), l = len(d) - o.r;
      if (l > R) continue;
      const f = 1 - clamp(l, 0, R) / R * 0.7;
      const n = norm(add(norm(d), mul(upAt(nearest(o.p).pl, o.p), 0.5)));
      this.push(o, mul(n, w.knock * f));
      this.hurt(o, (w.dmg + w.pct * o.mass) * f * (o === b.owner ? 0.22 : 1), by, { w: b.w, k: by ? 'shot' : 'sky', dist: b.flown });
    }
  }

  kickBall(v, by) {
    if (!this.ball || this.ball.off) return;
    this.ball.v = add(this.ball.v, v);
    if (!by) return;
    this.ball.by = by;
    // a little help: every kick leans toward the kicker's own mouth
    const pl = PLANETS[MAP.arena];
    this.ball.v = mad(this.ball.v, headTo(pl, this.ball.p, MOUTHS[by.team].p), len(v) * 0.3);
  }

  // Where did the shooter see this player? Rewind by their lag, fading to "now" for long orbits.
  posFor(o, b) {
    const own = b.owner;
    if (own.bot || o === own) return o.p;
    const back = clamp(own.ping / 1000 + 0.1, 0, 0.45) * Math.max(0, 1 - b.age / 1.5);
    const t = this.time - back, h = o.hist;
    if (!h.length || back < 0.01) return o.p;
    for (let i = h.length - 1; i >= 0; i--) if (h[i].t <= t) return h[i].p;
    return h[0].p;
  }

  stepBullets() {
    const ctx = { targetPos: (b) => { const t = this.players.get(b.target); return t && t.alive ? t.p : null; } };
    const keep = [];
    for (const b of this.bullets) {
      const w = WEAPONS[b.w], from = b.p;
      for (const q of this.wells) {
        const d = sub(q.p, b.p), l = len(d);
        if (l < 20 && l > 1) { const sp = len(b.v); b.v = mul(norm(mad(b.v, d, (6 / l) * (1 - l / 22) * sp * DT)), sp); b.n = null; }
      }
      let res = stepBullet(b, DT, ctx), hitP = null;
      const seg = sub(b.p, from), L2 = dot(seg, seg) || 1e-6;
      let bestT = 2;
      for (const o of this.players.values()) {
        if (!o.alive || (o === b.owner && b.age < 0.8) || this.mates(b.owner, o) || this.time < (b.seen?.get(o.id) ?? 0)) continue;
        const c = this.posFor(o, b);
        const t = clamp(dot(sub(c, from), seg) / L2, 0, 1);
        if (t < bestT && dist(mad(from, seg, t), c) < o.r + w.size + 0.35) { bestT = t; hitP = o; }
      }
      if (this.ball && !this.ball.off && !b.owner.sky && this.time > (b.kicked ?? 0)) {
        const B = this.ball, t = clamp(dot(sub(B.p, from), seg) / L2, 0, 1);
        if (t < bestT && dist(mad(from, seg, t), B.p) < B.r + w.size) {
          if (b.w === 6 && b.owner.alive) { // steal the meatball's identity
            const was = B.p; B.p = mad(b.owner.p, b.owner.look, 0.1); B.v = b.owner.v.slice(); B.by = b.owner;
            this.teleport(b.owner, mad(was, upAt(nearest(was).pl, was), 1), [0, 0, 0], 'swap');
          } else if (!w.blast) this.kickBall(mul(norm(b.v), w.knock * 0.55 + w.dmg * 0.16), b.owner);
          if (w.pierce) b.kicked = this.time + 0.7;
          else {
            this.emit('gone', { id: b.id, p: r2(mad(from, seg, t)) });
            if (w.trap) this.layTrap(b); else if (w.kind === 'lob') this.openWell(b); else if (w.blast) this.blast(mad(from, seg, t), b, w);
            continue;
          }
        }
      }
      if (hitP && w.pierce) { // keeps rolling
        (b.seen ??= new Map()).set(hitP.id, this.time + 0.9);
        this.bulletHit(b, w, hitP, mad(from, seg, bestT));
        hitP = null;
      }
      if (hitP) {
        const at = mad(from, seg, bestT);
        this.emit('gone', { id: b.id, p: r2(at), hit: hitP.id });
        this.bulletHit(b, w, hitP, at);
        continue;
      }
      if (res === 0) { keep.push(b); continue; }
      this.emit('gone', { id: b.id, p: r2(b.p), n: b.hitN && res === 1 ? r2(b.hitN) : undefined });
      if (res === 1) {
        if (w.trap) this.layTrap(b);
        else if (w.kind === 'lob') this.openWell(b);
        else if (w.blast) this.blast(b.p, b, w);
        if (b.owner.spent >= 7) { this.spill(b.p, b.owner.spent, 1); b.owner.spent = 0; } // missed shots become snacks
      } else if (w.kind === 'lob' && !w.trap) this.openWell(b);
    }
    this.bullets = keep.length > 600 ? keep.slice(-600) : keep;
  }

  openWell(b) {
    const w = { p: mad(b.p, upAt(nearest(b.p).pl, b.p), 2.5), until: this.time + 3, b };
    this.wells.push(w);
    this.emit('well', { p: r2(w.p), until: w.until });
  }

  bulletHit(b, w, o, at) {
    const me = b.owner;
    if (w.trap) return this.layTrap(b);
    if (w.kind === 'lob') return this.openWell(b);
    if (w.blast) return this.blast(at, b, w);
    if (b.w === 6) {
      if (!me.alive || o === me || o.safe) return;
      const a = me.p, av = me.v, c = o.p, cv = o.v;
      this.teleport(me, c, cv, 'swap');
      this.teleport(o, a, av, 'swap');
      me.stats.swaps++;
      o.lastHurt = { by: me, at: this.time };
      return;
    }
    let dmg = w.dmg + w.pct * o.mass;
    if (w.perUnit) dmg += Math.min(w.perMax, b.flown * w.perUnit);
    if (o === me) dmg *= 0.6;
    this.push(o, mul(norm(b.v), w.knock));
    this.hurt(o, dmg, me, { w: b.w, k: 'shot', dist: b.flown });
  }

  // ------------------------------------------------------------ per-tick rules
  contact(p) {
    // eating
    const reach = p.r + 1.3;
    for (const f of this.food.values()) {
      const dx = f.p[0] - p.p[0], dy = f.p[1] - p.p[1], dz = f.p[2] - p.p[2];
      if (dx * dx + dy * dy + dz * dz < reach * reach) {
        this.food.delete(f.id);
        this.gain(p, f.m);
        p.stats.snacks++;
        this.emit('eat', { id: f.id, by: p.id, m: f.m });
      }
    }
    // lava
    const n = nearest(p.p);
    if (n.pl.lava !== undefined && this.time > p.lavaAt && onLava(n.pl, p.p, p.r)) {
      p.lavaAt = this.time + 0.45;
      p.stats.lava++;
      this.push(p, mul(upAt(n.pl, p.p), 17 * Math.pow(Math.max(p.r, 0.6), 0.7)));
      this.hurt(p, 7 + p.mass * 0.03, null, { k: 'lava' });
    }
    // the drain
    if (p.alive && HOLE.r && len(p.p) < HOLE.r + p.r * 0.6) {
      p.stats.drained++;
      const d = norm([rand() - 0.5, rand() - 0.5, rand() - 0.5]);
      this.emit('drain', { id: p.id });
      p.safe = false;
      this.hurt(p, p.mass * 0.25, null, { k: 'hole' });
      if (p.alive) { // spat back out: hard, if there is room
        if (HOLE.r >= 5) this.teleport(p, mul(d, 30), mul(d, 72), 'drain');
        else this.teleport(p, surfacePoint(PLANETS[MAP.arena], rand, 26), [0, 0, 0], 'drain');
      }
    }
    // rolling over people
    if (p.alive && p.flags & F.ROLL && len(p.v) > 15) {
      for (const o of this.players.values()) {
        if (o === p || !o.alive || o.safe || o.r > p.r * 0.97 || this.mates(p, o)) continue;
        if (dist(o.p, p.p) > o.r + p.r + 0.5 || this.time < (p.squishAt[o.id] || 0)) continue;
        p.squishAt[o.id] = this.time + 0.7;
        p.stats.squish++;
        const up = upAt(nearest(o.p).pl, o.p);
        this.push(o, add(mul(norm(p.v), 16), mul(up, 13)));
        this.hurt(o, 16 + len(p.v) * 0.5 + p.mass * 0.05, p, { k: 'squish' });
      }
    }
    // slurp
    if (p.alive && p.wep === 7 && (p.guns.includes(7) || onlyGun(this.mode, this.st, p) === 7) && p.flags & F.FIRE && this.phase === 'play' && this.time - (p.lastFire[7] ?? -9) > 0.1) {
      const o = slurpTarget(p, p.look, [...this.players.values()].filter((q) => !this.mates(p, q)));
      p.lastFire[7] = this.time;
      if (this.ball) {
        const d = sub(p.p, this.ball.p), l = len(d);
        if (l < 15 && dot(d, p.look) / l < -0.7) this.kickBall(mul(d, 3.4 / l), p);
      }
      if (o) {
        p.safe = false;
        this.push(o, mul(norm(sub(p.p, o.p)), 1.6));
        this.hurt(o, WEAPONS[7].dmg + WEAPONS[7].pct * o.mass, p, { w: 7, k: 'slurp' });
      }
    }
  }

  slamLand(p, power) {
    if (!p.alive || this.phase !== 'play' || this.time - p.slamAt < 0.5) return;
    p.slamAt = this.time;
    const R = 4.5 + p.r * 2.4;
    this.emit('slam', { id: p.id, p: r2(p.p), r: R });
    if (this.ball) {
      const d = sub(this.ball.p, p.p), l = len(d) - this.ball.r;
      if (l < R) this.kickBall(add(mul(norm(d), 26), mul(upAt(nearest(p.p).pl, p.p), 12)), p);
    }
    for (const o of [...this.players.values()]) {
      if (o === p || !o.alive) continue;
      const d = sub(o.p, p.p), l = len(d) - o.r;
      if (l > R) continue;
      const f = 1 - (Math.max(0, l) / R) * 0.6;
      this.push(o, add(mul(norm(d), 12 * f), mul(upAt(nearest(o.p).pl, o.p), 17 * f)));
      this.hurt(o, (10 + 9 * p.r) * f * clamp(power / 40, 0.5, 1.4), p, { k: 'slam' });
    }
  }

  lick(p, id) {
    if (id === BALL && this.ball && p.alive && this.time > p.lickAt && dist(this.ball.p, p.p) < 80) {
      p.lickAt = this.time + 1;
      const B = this.ball, up = upAt(nearest(B.p).pl, B.p);
      this.kickBall(add(mul(norm(sub(p.p, B.p)), 24), mul(up, 7)), p);
      this.emit('lick', { id: p.id, v: BALL });
      return;
    }
    const o = this.players.get(id);
    if (!o || o === p || !p.alive || !o.alive || this.time < p.lickAt || dist(o.p, p.p) > 80) return;
    p.lickAt = this.time + 1;
    const d = norm(sub(o.p, p.p)), l = dist(o.p, p.p);
    const share = o.mass / (o.mass + p.mass); // the lighter one does the travelling
    const pow = clamp(l * 1.7, 18, 50);
    const lift = mul(upAt(nearest(p.p).pl, p.p), 7);
    const raw = (q, v) => (q.brain ? q.brain.push(v) : this.send(q, { t: 'imp', v: r2(v) }));
    raw(p, add(mul(d, pow * share * 1.2), lift));
    if (!o.safe) raw(o, add(mul(d, -pow * (1 - share) * 1.2), lift));
    this.emit('lick', { id: p.id, v: o.id });
    if (!o.safe) this.rule.licked?.(this, p, o);
  }

  // ------------------------------------------------------------ messages
  onBinary(p, buf) {
    const s = unpackState(buf);
    if (!s || s.epoch !== p.epoch || !p.alive) return;
    p.p = s.p; p.v = s.v; p.look = norm(s.look); p.flags = s.flags; p.tongue = s.tongue;
    p.wep = s.wep < WEAPONS.length ? s.wep : 0;
  }

  onMessage(p, m) {
    useWorld(this.map);
    switch (m.t) {
      case 'vote':
        if (this.phase !== 'end' || !this.options[m.i]) return;
        this.votes.set(p.id, m.i);
        this.emit('tally', { n: this.tally() });
        if (this.votes.size >= this.humans.length) this.endsAt = Math.min(this.endsAt, this.time + 3); // everyone has voted
        break;
      case 'game':
        if (!Object.hasOwn(MODES, m.mode) || !Object.hasOwn(MAPS, m.map) || this.time < this.changeAt) return;
        this.changeAt = this.time + 4;
        this.emit('chose', { id: p.id, mode: m.mode, map: m.map });
        this.setGame(m.mode, m.map);
        break;
      case 'f':
        if (!finite3(m.o) || !finite3(m.d) || len(m.d) < 0.5 || dist(m.o, p.p) > 8 + p.r * 3) return;
        this.shoot(p, m);
        break;
      case 'slam': this.slamLand(p, clamp(+m.p || 0, 0, 90)); break;
      case 'lick': this.lick(p, m.id); break;
      case 'grab': this.grab(p, m.id, m.k); break;
      case 'taunt':
        if (this.time > p.tauntAt) { p.tauntAt = this.time + 0.8; this.emit('taunt', { id: p.id }); }
        break;
      case 'aids':
        if (p.id !== this.host) return;
        this.nextAids = readAids(m.a);
        this.emitAids();
        break;
      case 'fill':
        if (Number.isInteger(m.n)) {
          this.fill = clamp(m.n, 0, MAX_PLAYERS);
          this.balanceBots();
          this.emit('fill', { n: this.fill });
        }
        break;
    }
  }

  send(p, m) { if (p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(m)); }

  // ------------------------------------------------------------ main loop
  update() {
    const now = performance.now();
    if (!this.humans.length) { this.last = now; this.flush(); return; } // only people reading the menu: wait for somebody to play
    this.acc = Math.min(this.acc + (now - this.last) / 1000, 0.25);
    this.last = now;
    while (this.acc >= DT) { this.acc -= DT; this.tick(); }
    this.flush();
  }

  tick() {
    useWorld(this.map);
    this.time += DT;
    const t = this.time;
    if (this.phase === 'end') {
      if (t > this.endsAt) {
        const n = this.tally(), top = Math.max(...n), o = pick(this.options.filter((_, i) => n[i] === top));
        this.setGame(o.mode, o.map);
      }
    } else {
      if (t > this.endsAt) return this.endRound();
      if (this.event && t > this.event.until) {
        this.event = null;
        this.nextEventAt = t + 22 + rand() * 12;
        this.emit('event', { id: null });
      }
      if (!this.event && t > this.nextEventAt && this.endsAt - t > WEIGH_IN + 12) this.startEvent(pick(EVENTS.filter((e) => e.id !== 'ransom' || this.mode === 'chonk')).id);
      if (this.is('burps') && rand() < DT * (1.5 + this.players.size * 0.35)) this.burp();
      if (this.is('feast') && this.food.size < 300 && rand() < 0.22) this.dropFood();
      if (this.food.size < 130 && rand() < 0.12) this.dropFood();
    }
    this.leaderNow = this.leader();

    const env = { g: this.is('lowg') ? 0.35 : 1, speed: this.is('zoom') ? 1.7 : 1, wells: this.wells, slip: this.is('slip') };
    for (const p of this.humans) if (p.backBy && t > p.backBy) { this.remove(p); this.balanceBots(); console.log(`[${this.name}] ${p.name} left (${this.humans.length} playing)`); }
    for (const p of [...this.players.values()]) {
      const r = radiusOf(p.mass, this.is('opposite'));
      p.r += (r - p.r) * 0.12;
      if (!p.alive) { if (t > p.respawnAt && this.phase === 'play') this.spawn(p); continue; }
      if (p.backBy) p.safe = true; else if (p.safe && t > p.safeUntil) p.safe = false;
      if (p.brain) driveBot(this, p, DT, { ...env, speed: env.speed * speedOf(this.mode, this.st, p) });
      p.hist.push({ t, p: p.p });
      if (p.hist.length > 36) p.hist.shift();
      if (this.phase === 'play') {
        this.contact(p);
        if (p.mass > 350) p.mass -= (p.mass - 350) * 0.004 * DT; // giants slowly deflate
      }
    }

    if (this.phase === 'play') {
      this.stepBullets();
      this.stepTraps();
      this.rule.tick?.(this, DT);
      if (this.ball && !this.ball.off) stepBall(this.ball, DT, env);
    }
    for (const d of this.drops.values()) if (t > d.until) this.takeDrop(d);
    for (const w of this.wells) {
      if (t < w.until || w.done) continue;
      w.done = true;
      this.blast(w.p, w.b, WEAPONS[5]);
    }
    this.wells = this.wells.filter((w) => !w.done);

    if (t >= this.snapAt) { this.snapAt = t + 0.05; this.wantSnap = true; }
  }

  /** One burp out of the sky, aimed roughly at somebody. */
  burp() {
    const who = pick([...this.players.values()].filter((p) => p.alive));
    if (!who) return;
    const pl = nearest(who.p).pl, up = upAt(pl, who.p), side = reject([rand() - 0.5, rand() - 0.5, rand() - 0.5], up);
    const to = mad(who.p, side, 22), o = mad(to, up, 34);
    const shot = { id: this.nextBullet++, own: 0, w: 3, o: r2(o), d: norm(sub(to, o)), h: 2, s: 1, tg: -1, seed: 1, mega: false, rubber: false };
    this.emit('shot', shot);
    for (const b of expandShot(shot)) { b.owner = SKY; this.bullets.push(b); }
  }

  startEvent(id) {
    this.event = { id, until: this.time + 20 };
    this.emit('event', { id, until: this.event.until });
  }

  flush() {
    const socks = [...this.humans.map((p) => p.ws), ...this.watchers].filter((w) => w && w.readyState === 1);
    if (this.out.length) {
      const s = JSON.stringify(this.out);
      this.out = [];
      for (const w of socks) w.send(s);
    }
    if (this.wantSnap) {
      this.wantSnap = false;
      const b = packSnap(this.time, [...this.players.values()], this.ball && !this.ball.off ? this.ball : null);
      for (const w of socks) if (w.bufferedAmount < 200000) w.send(b);
    }
  }
}
