// One match. Players own their movement; the server owns weight, bullets, hits and the clock.
//
// The whole game: everyone has the same gun. A hit knocks weight off the target and the shooter keeps half.
// Fall to 30kg and you pop, and whoever popped you gets a bonus. Heaviest when the clock runs out wins.
import { mad, len, dist, norm, clamp, reject, finite3, mul, sub, dot } from '../shared/vec.js';
import { MAPS, PLANETS, HOLE, useWorld, nearest, upAt, surfacePoint, onLava, project } from '../shared/world.js';
import { radiusOf, expandShot, stepBullet, fartWait } from '../shared/physics.js';
import { WEAPONS, KEEP, SPAWN_SAFE, damage, POP_MASS, START_MASS, HATS, COLORS } from '../shared/weapons.js';
import { F, packSnap, unpackState } from '../shared/proto.js';
import { makeBrain, driveBot, BOT_NAMES } from './bots.js';

export const MAX_PLAYERS = 20;
export const MAP_IDS = ['meadow', 'breakfast', 'drain']; // easy, medium, hard
const ROUND = 240, SAFE = SPAWN_SAFE, RESPAWN = 3, FOOD = 36, SNACK = 5;
const DT = 1 / 60;
const rand = Math.random;
const pick = (a) => a[Math.floor(rand() * a.length)];
const r2 = (p) => p.map((x) => Math.round(x * 100) / 100);
const freshStats = () => ({ kills: 0, deaths: 0, hits: 0, fired: 0, stolen: 0, longest: 0, peak: START_MASS, drained: 0, lava: 0 });
const readAids = (a) => ({ shoot: false, aim: a?.aim !== false }); // auto-shoot is gone: with everyone dodging it only got in the way

export class Room {
  constructor(name, opts = {}) {
    this.name = name;
    this.players = new Map();
    this.watchers = new Set(); // sockets on the menu screen
    this.bullets = [];
    this.food = new Map();
    this.out = [];
    this.nextBullet = 1;
    this.nextFood = 1;
    this.fill = opts.fill ?? 5;
    this.time = 0;
    this.acc = 0;
    this.last = performance.now();
    this.snapAt = 0;
    this.round = opts.round ?? ROUND;
    this.map = opts.map ?? 'meadow';
    this.host = 0; // whoever has been here longest decides how much phones are helped
    this.aids = { shoot: false, aim: true };
    this.nextAids = this.aids; // changes wait for the next game, so nobody can flip them mid-fight
    this.banned = new Set(); // people the host kicked out, by the id their browser keeps
    this.options = MAP_IDS.map((map) => ({ map }));
    this.openLobby(null); // nobody plays until everybody is ready
  }

  get humans() { return [...this.players.values()].filter((p) => !p.bot); }
  get empty() { return this.humans.length === 0 && this.watchers.size === 0; }
  emit(t, m = {}) { this.out.push({ t, ...m }); }
  meta(p) { return { id: p.id, name: p.name, color: p.color, hat: p.hat, bot: p.bot, kills: p.stats.kills, score: p.stats.kills }; }

  // ------------------------------------------------------------ people
  freeId() { for (let i = 1; i < 256; i++) if (!this.players.has(i)) return i; return 0; }

  makePlayer(info, ws) {
    useWorld(this.map);
    const p = {
      id: this.freeId(), ws, bot: info.bot ?? !ws, name: info.name, pick: -1, ready: false, key: null, cid: '', color: info.color, hat: info.hat,
      mass: START_MASS, r: 1, p: [0, 200, 0], v: [0, 0, 0], look: [1, 0, 0], flags: 0,
      alive: false, safe: false, safeUntil: 0, respawnAt: 0, epoch: 0, ping: 0, hist: [], lastFire: -9, wep: 0, reload: 0,
      stats: freshStats(), lastHurt: null, lavaAt: 0,
    };
    this.players.set(p.id, p);
    this.emit('join', this.meta(p));
    this.spawn(p);
    return p;
  }

  addHuman(ws, m) {
    if (this.humans.length >= MAX_PLAYERS) { // a saved seat is worth less than somebody at the door
      const gone = this.humans.filter((p) => p.backBy).sort((a, b) => a.backBy - b.backBy)[0];
      if (!gone) return null;
      this.remove(gone);
    }
    if (this.players.size >= MAX_PLAYERS) this.dropBot();
    const first = !this.humans.length;
    if (first && m.aids) this.aids = this.nextAids = readAids(m.aids);
    const name = String(m.name ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 14) || 'Nameless Blob';
    const p = this.makePlayer({ name, color: COLORS.includes(m.color) ? m.color : pick(COLORS), hat: HATS.includes(m.hat) ? m.hat : 'none' }, ws);
    p.cid = String(m.cid ?? '').slice(0, 40);
    if (first) { this.host = p.id; this.emitAids(); }
    this.balanceBots();
    this.emitLobby();
    return p;
  }
  emitAids() { this.emit('aids', { host: this.host, now: this.aids, next: this.nextAids }); }

  /** Their connection went away. Keep their place for a little while. */
  /** Everything needed to carry on this room in another copy of the server, should it have to move. */
  save() {
    return {
      v: 1, map: this.map, phase: this.phase, left: Math.max(0, this.endsAt - this.time), results: this.results, fill: this.fill,
      aids: this.aids, nextAids: this.nextAids, banned: [...this.banned], host: this.players.get(this.host)?.key ?? null,
      people: this.humans.filter((p) => p.key).map((p) => ({ key: p.key, cid: p.cid, name: p.name, color: p.color, hat: p.hat, stats: p.stats, pick: p.pick, ready: p.ready })),
    };
  }
  /** The other half of save(): everybody gets a saved seat and walks back into it when their browser redials. */
  static restore(name, s, opts = {}) {
    if (!s || s.v !== 1 || !MAP_IDS.includes(s.map)) return null;
    const r = new Room(name, { ...opts, fill: Number.isInteger(s.fill) ? s.fill : opts.fill, map: s.map });
    r.aids = readAids(s.aids); r.nextAids = readAids(s.nextAids);
    for (const c of Array.isArray(s.banned) ? s.banned.slice(0, 200) : []) r.banned.add(String(c));
    if (s.phase === 'play') { r.startRound(); r.endsAt = r.time + Math.min(r.round, +s.left || 0); } else r.results = s.results ?? null;
    for (const q of Array.isArray(s.people) ? s.people.slice(0, MAX_PLAYERS) : []) {
      if (typeof q.key !== 'string') continue;
      const p = r.makePlayer({ name: String(q.name).slice(0, 14), color: COLORS.includes(q.color) ? q.color : pick(COLORS), hat: HATS.includes(q.hat) ? q.hat : 'none', bot: false }, null);
      Object.assign(p, { key: q.key, cid: String(q.cid ?? '').slice(0, 40), backBy: r.time + 25, pick: Number.isInteger(q.pick) ? q.pick : -1, ready: q.ready === true });
      if (q.stats && typeof q.stats === 'object') for (const k in p.stats) if (Number.isFinite(q.stats[k])) p.stats[k] = q.stats[k];
      if (q.key === s.host) r.host = p.id;
    }
    if (!r.players.get(r.host)) r.host = r.humans[0]?.id ?? 0;
    r.balanceBots();
    return r;
  }

  /** Another copy of the server has this room: send everyone there (they dial again and land in it). */
  evict() {
    for (const ws of [...this.humans.map((p) => p.ws), ...this.watchers]) if (ws && ws.readyState === 1) { ws.send(JSON.stringify({ t: 'elsewhere' })); ws.close(4001, 'elsewhere'); }
    for (const p of [...this.humans]) this.remove(p);
    this.watchers.clear();
  }
  away(p) { p.ws = null; p.backBy = this.time + 20; p.flags = 0; p.v = [0, 0, 0]; this.emitLobby(); }
  /** Same player, new connection. */
  resume(ws, key) {
    const p = key && this.humans.find((q) => q.key === key);
    if (!p) return null;
    const old = p.ws;
    p.ws = ws; p.backBy = 0; p.safeUntil = Math.max(p.safeUntil, this.time + 1);
    if (old) old.close(1000, 'Moved');
    this.emitLobby();
    return p;
  }

  dropBot() { const b = [...this.players.values()].filter((p) => p.bot).pop(); if (b) this.remove(b); }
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
    this.emit('leave', { id: p.id });
    if (p.id === this.host) { this.host = this.humans[0]?.id ?? 0; this.emitAids(); }
    this.emitLobby();
  }
  /** The host showed them the door. They cannot come straight back in. */
  kick(p) {
    if (p.cid) this.banned.add(p.cid);
    if (p.ws && p.ws.readyState === 1) { p.ws.send(JSON.stringify({ t: 'kicked' })); p.ws.close(4003, 'kicked'); }
    p.ws = null;
    this.remove(p);
    this.balanceBots();
  }

  snapshotFor(p) {
    return {
      t: 'init', id: p ? p.id : 0, now: this.time, phase: this.phase, ends: this.endsAt, fill: this.fill,
      aids: { host: this.host, now: this.aids, next: this.nextAids }, results: this.results, options: this.options, lobby: this.lobby(),
      players: [...this.players.values()].map((q) => this.meta(q)),
      food: [...this.food.values()].map((f) => [f.id, ...r2(f.p), f.m]),
      map: this.map, spawn: p ? { p: r2(p.p), v: p.v, e: p.epoch, alive: p.alive } : null,
    };
  }

  // ------------------------------------------------------------ round flow
  setMap(map) { this.map = map; this.startRound(); }

  startRound() {
    useWorld(this.map);
    this.aids = this.nextAids;
    this.phase = 'play';
    this.endsAt = this.time + this.round;
    this.startAt = 0;
    this.results = null;
    this.bullets = [];
    this.food.clear();
    for (let i = 0; i < FOOD; i++) this.dropFood(true);
    for (const p of this.players.values()) p.stats = freshStats();
    this.emit('round', {
      map: this.map, ends: this.endsAt, aids: { host: this.host, now: this.aids, next: this.nextAids },
      players: [...this.players.values()].map((p) => this.meta(p)), food: [...this.food.values()].map((f) => [f.id, ...r2(f.p), f.m]),
    });
    for (const p of this.players.values()) this.spawn(p);
  }

  /** Between matches: everybody picks a map and says they are ready. No clock: it waits for people. */
  openLobby(results) {
    useWorld(this.map);
    this.phase = 'lobby';
    this.endsAt = this.time;
    this.startAt = 0;
    this.bullets = [];
    this.results = results;
    for (const p of this.players.values()) { p.pick = -1; p.ready = false; }
    if (!this.food.size) for (let i = 0; i < FOOD; i++) this.dropFood(true);
    this.emit('end', { results, options: this.options, lobby: this.lobby() });
  }
  lobby() { return { list: this.humans.map((p) => ({ id: p.id, pick: p.pick, ready: p.ready })), startAt: this.startAt }; }
  /** Everyone still connected is ready: start in a moment (and stop if anyone changes their mind). */
  emitLobby() {
    if (this.phase !== 'lobby') return;
    const here = this.humans.filter((p) => p.ws), go = here.length > 0 && here.every((p) => p.ready);
    if (go && !this.startAt) this.startAt = this.time + 2;
    if (!go) this.startAt = 0;
    this.emit('lobby', this.lobby());
  }
  /** The most picked map. A tie goes to the host's pick, if it is one of them. */
  chosenMap() {
    const n = this.options.map(() => 0);
    for (const p of this.humans) if (p.pick >= 0) n[p.pick]++;
    const top = Math.max(...n), tied = this.options.map((_, i) => i).filter((i) => n[i] === top);
    const hp = this.players.get(this.host)?.pick;
    return this.options[tied.includes(hp) ? hp : tied[0]].map;
  }

  endRound() {
    this.bullets = [];
    const all = [...this.players.values()];
    const board = all.map((p) => ({ id: p.id, name: p.name, color: p.color, bot: p.bot, score: p.stats.kills, stolen: Math.round(p.stats.stolen), deaths: p.stats.deaths }))
      .sort((a, b) => b.score - a.score || b.stolen - a.stolen);
    const w = board[0];
    const title = w && w.score ? { name: w.name, color: w.color, text: `wins with ${w.score} pop${w.score > 1 ? 's' : ''}` } : { name: 'Nobody', text: 'wins', color: 0xfff4dc };
    const defs = [ // things you did, not things that happened to you
      ['longest', 'Round the World', (v) => `landed a hit after ${Math.round(v)}m of flight`, 70],
      ['acc', 'Sharpshooter', (v) => `hit ${Math.round(v * 100)}% of their shots`, 0.3],
      ['stolen', 'Pickpocket', (v) => `stole ${Math.round(v)}kg`, 150],
      ['peak', 'Absolute Unit', (v) => `peaked at ${Math.round(v)}kg`, 200],
    ];
    for (const p of all) p.stats.acc = p.stats.fired >= 15 ? p.stats.hits / p.stats.fired : 0;
    const awards = [];
    for (const [k, t, text, min] of defs) {
      const top = all.slice().sort((a, b) => b.stats[k] - a.stats[k])[0];
      if (top && top.stats[k] >= min) awards.push({ title: t, name: top.name, color: top.color, text: text(top.stats[k]) });
    }
    this.openLobby({ title, board, awards });
  }

  // ------------------------------------------------------------ spawning & food
  spawn(p) {
    const others = [...this.players.values()].filter((q) => q !== p && q.alive);
    // land where the people are, so a small match is never spread over six planets
    const busy = PLANETS.map((pl) => others.filter((q) => nearest(q.p).pl === pl).length * (pl.reach || 1));
    const humans = others.filter((q) => !q.bot);
    let pl = humans.length ? nearest(pick(humans).p).pl : others.length ? PLANETS[busy.indexOf(Math.max(...busy))] : PLANETS[0];
    if (others.filter((q) => nearest(q.p).pl === pl).length >= 8) pl = pick(PLANETS);
    let best = null, bd = -Infinity;
    for (let i = 0; i < 14; i++) { // somewhere nobody is standing, but not across the universe either
      const c = surfacePoint(pl, rand, 5);
      const d = Math.min(...others.map((q) => dist(q.p, c)), 200);
      const s = Math.min(d, 30) - Math.max(0, d - 60) * 0.2;
      if (s > bd) { bd = s; best = c; }
    }
    p.mass = START_MASS; p.alive = true; p.lastHurt = null;
    p.safe = true; p.safeUntil = this.time + SAFE; p.spawnedAt = this.time;
    this.teleport(p, best, [0, 0, 0], 'spawn');
  }

  teleport(p, pos, v, why) {
    p.p = pos; p.v = v; p.hist = []; p.epoch = (p.epoch + 1) & 255;
    p.r = radiusOf(p.mass);
    if (p.brain) p.brain.reset(p);
    this.emit('tp', { id: p.id, p: r2(pos), v: r2(v), e: p.epoch, why });
  }

  dropFood(quiet) {
    let k = rand() * PLANETS.reduce((s, pl) => s + pl.reach, 0);
    const pl = PLANETS.find((x) => (k -= x.reach) <= 0) || PLANETS[0];
    const f = { id: this.nextFood++, p: surfacePoint(pl, rand, 0.9), m: SNACK };
    this.food.set(f.id, f);
    if (!quiet) this.emit('food', { f: [f.id, ...r2(f.p), f.m] });
  }

  // ------------------------------------------------------------ violence
  gain(p, m) {
    if (!p.alive) return;
    p.mass = Math.min(2000, p.mass + m);
    if (p.mass > p.stats.peak) p.stats.peak = p.mass;
  }
  push(p, v) {
    const k = mul(v, 1 / Math.pow(Math.max(p.r, 0.6), 0.7));
    if (p.brain) p.brain.push(k);
    else this.send(p, { t: 'imp', v: r2(k) });
  }

  /** Weight leaves v. If someone caused it, they keep half: fights end, and they end in favour of better aim. */
  hurt(v, amount, by, info) {
    if (!v.alive || this.phase !== 'play' || v.safe) return;
    if (by === v) by = null;
    amount = Math.min(amount, v.mass - POP_MASS + 0.01);
    v.mass -= amount;
    if (by) { this.gain(by, amount * KEEP); by.stats.stolen += amount * KEEP; v.lastHurt = { by, at: this.time }; }
    this.emit('hit', { v: v.id, by: by ? by.id : 0, a: Math.round(amount * 10) / 10, k: info.k });
    if (v.mass <= POP_MASS + 0.02) this.pop(v, by, info);
  }

  pop(v, by, info) {
    if (!by && v.lastHurt && this.time - v.lastHurt.at < 5 && v.lastHurt.by.alive) by = v.lastHurt.by; // you knocked them in the lava
    v.alive = false;
    v.respawnAt = this.time + RESPAWN;
    v.stats.deaths++;
    if (by) { by.stats.kills++; by.stats.stolen += 40; this.gain(by, 40); this.emit('score', { id: by.id, s: by.stats.kills }); }
    this.emit('pop', { v: v.id, by: by ? by.id : 0, k: info.k, w: info.w, d: Math.round(info.dist || 0), p: r2(v.p) });
  }

  shoot(p, m) {
    m.w = m.w ?? 0;
    const w = Number.isInteger(m.w) ? WEAPONS[m.w] : null;
    // the reload belongs to the gun you last fired, so switching guns never skips it
    if (!w || !p.alive || this.phase !== 'play' || this.time - p.lastFire < p.reload * 0.85) return;
    if (p.spawnedAt && this.time - p.spawnedAt < SAFE - 0.15) return; // fresh off the spawn: protected, and harmless too
    p.lastFire = this.time; p.reload = w.rate / 1000; p.wep = m.w;
    p.safe = false; // the short cover after a reconnect ends when you shoot
    p.stats.fired++;
    const shot = { id: this.nextBullet, own: p.id, w: m.w, o: r2(m.o), d: norm(m.d), h: clamp(+m.h || 0, 0, 2), s: m.s ? 1 : 0, seed: m.seed >>> 0, c: m.c };
    this.emit('shot', shot);
    this.nextBullet += w.count;
    for (const b of expandShot(shot)) { b.owner = p; b.sid = shot.id; this.bullets.push(b); }
  }

  // Where did the shooter see this player? Rewind by their lag, fading to "now" for long flights.
  posFor(o, b) {
    const own = b.owner;
    if (own.bot) return o.p;
    const back = clamp(own.ping / 1000 + 0.1, 0, 0.4) * Math.max(0, 1 - b.age / 1.5);
    const t = this.time - back, h = o.hist;
    if (!h.length || back < 0.01) return o.p;
    for (let i = h.length - 1; i >= 0; i--) if (h[i].t <= t) return h[i].p;
    return h[0].p;
  }

  stepBullets() {
    const keep = [];
    for (const b of this.bullets) {
      const from = b.p, res = stepBullet(b, DT);
      const seg = sub(b.p, from), L2 = dot(seg, seg) || 1e-6;
      let bestT = 2, hitP = null;
      for (const o of this.players.values()) {
        if (!o.alive || o === b.owner) continue; // your own shots never come back for you
        const c = this.posFor(o, b), t = clamp(dot(sub(c, from), seg) / L2, 0, 1);
        if (t < bestT && dist(mad(from, seg, t), c) < o.r + WEAPONS[b.w].size + 0.3) { bestT = t; hitP = o; }
      }
      if (hitP) {
        const at = mad(from, seg, bestT);
        this.emit('gone', { id: b.id, p: r2(at), hit: hitP.id });
        if (hitP.safe) continue;
        const own = b.owner;
        if (own.lastHitShot !== b.sid) { own.lastHitShot = b.sid; own.stats.hits++; } // a shotgun blast is one shot
        if (b.flown > own.stats.longest) own.stats.longest = b.flown;
        const w = WEAPONS[b.w];
        this.push(hitP, mul(norm(b.v), w.knock));
        this.hurt(hitP, damage(w, b.flown, hitP.mass), own, { k: 'shot', w: b.w, dist: b.flown });
        continue;
      }
      if (res === 0) { keep.push(b); continue; }
      this.emit('gone', { id: b.id, p: r2(b.p), n: b.hitN && res === 1 ? r2(b.hitN) : undefined });
    }
    this.bullets = keep;
  }

  // ------------------------------------------------------------ per-tick rules
  contact(p) {
    const reach = p.r + 1.3;
    for (const f of this.food.values()) {
      const dx = f.p[0] - p.p[0], dy = f.p[1] - p.p[1], dz = f.p[2] - p.p[2];
      if (dx * dx + dy * dy + dz * dz < reach * reach) {
        this.food.delete(f.id);
        this.gain(p, f.m);
        this.emit('eat', { id: f.id, by: p.id, m: f.m });
      }
    }
    const n = nearest(p.p);
    if (n.pl.lava !== undefined && this.time > p.lavaAt && onLava(n.pl, p.p, p.r)) {
      p.lavaAt = this.time + 0.45;
      p.stats.lava++;
      this.push(p, mul(upAt(n.pl, p.p), 17 * Math.pow(Math.max(p.r, 0.6), 0.7)));
      p.safe = false;
      this.hurt(p, 8 + p.mass * 0.04, null, { k: 'lava' });
    }
    if (p.alive && HOLE.r && len(p.p) < HOLE.r + p.r * 0.6) { // the drain takes everything
      p.stats.drained++;
      p.safe = false;
      this.emit('drain', { id: p.id });
      this.hurt(p, p.mass, null, { k: 'hole' });
    }
  }

  // ------------------------------------------------------------ messages
  onBinary(p, buf) {
    const s = unpackState(buf);
    if (!s || s.epoch !== p.epoch || !p.alive) return;
    p.p = s.p; p.v = s.v; p.look = norm(s.look); p.flags = s.flags & (F.GROUND | F.LAUNCH); if (WEAPONS[s.wep]) p.wep = s.wep;
  }

  onMessage(p, m) {
    useWorld(this.map);
    switch (m.t) {
      case 'fart': // the push itself happens where the player moves (their own device); everyone else gets to hear it
        if (this.phase !== 'play' || !p.alive || this.time - (p.fartAt ?? -99) < fartWait(p.mass) * 0.8) return;
        p.fartAt = this.time;
        this.emit('fart', { id: p.id });
        break;
      case 'vote':
        if (this.phase !== 'lobby' || !Number.isInteger(m.i) || !this.options[m.i]) return;
        p.pick = m.i;
        this.emitLobby();
        break;
      case 'ready': // only once you have picked a map, and you can take it back
        if (this.phase !== 'lobby' || (m.on === true && p.pick < 0)) return;
        p.ready = m.on === true;
        this.emitLobby();
        break;
      case 'end': // the host can stop a match early and send everyone to pick the next one
        if (p.id === this.host && this.phase === 'play') this.endRound();
        break;
      case 'kick': {
        const v = this.players.get(m.id);
        if (p.id === this.host && v && !v.bot && v !== p) { console.log(`[${this.name}] ${v.name} was kicked`); this.kick(v); }
        break;
      }
      case 'f':
        if (!finite3(m.o) || !finite3(m.d) || len(m.d) < 0.5 || dist(m.o, p.p) > 8 + p.r * 3) return;
        this.shoot(p, m);
        break;
      case 'aids':
        if (p.id !== this.host) return;
        this.nextAids = readAids(m.a);
        this.emitAids();
        break;
      case 'fill':
        if (p.id === this.host && Number.isInteger(m.n)) { // bots are the host's call, like the phone aids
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
    if (this.phase === 'lobby') {
      if (this.startAt && t > this.startAt) return this.setMap(this.chosenMap());
    } else {
      if (t > this.endsAt) return this.endRound();
      if (this.food.size < FOOD && rand() < 0.012) this.dropFood(); // a trickle, so the weight is won from people
    }

    for (const p of this.humans) if (p.backBy && t > p.backBy) { this.remove(p); this.balanceBots(); console.log(`[${this.name}] ${p.name} left (${this.humans.length} playing)`); }
    for (const p of [...this.players.values()]) {
      p.r += (radiusOf(p.mass) - p.r) * 0.12;
      if (!p.alive) { if (t > p.respawnAt && this.phase === 'play') this.spawn(p); continue; }
      if (p.backBy) p.safe = true; else if (p.safe && t > p.safeUntil) p.safe = false;
      if (p.brain) driveBot(this, p, DT);
      p.hist.push({ t, p: p.p });
      if (p.hist.length > 36) p.hist.shift();
      if (this.phase === 'play') {
        this.contact(p);
        if (p.mass > 300) p.mass -= (p.mass - 300) * 0.006 * DT; // giants slowly deflate
      }
    }
    if (this.phase === 'play') this.stepBullets();
    if (t >= this.snapAt) { this.snapAt = t + 0.05; this.wantSnap = true; }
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
      const b = packSnap(this.time, [...this.players.values()], null);
      for (const w of socks) if (w.bufferedAmount < 200000) w.send(b);
    }
  }
}
