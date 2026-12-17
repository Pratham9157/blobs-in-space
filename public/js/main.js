import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { add, sub, mul, mad, dot, cross, len, dist, norm, clamp, smooth, reject, lerp3, rotAxis } from '/shared/vec.js';
import { MAPS, MAP, PLANETS, MOUTHS, useWorld, nearest, upAt, raycast } from '/shared/world.js';
import { newBody, stepPlayer, stepBullet, expandShot, solveAim, muzzle, radiusOf, slurpTarget } from '/shared/physics.js';
import { WEAPONS, HATS, COLORS } from '/shared/weapons.js';
import { MODES, TEAMS, MOULD, mates, speedOf, onlyGun } from '/shared/modes.js';
import { Goals } from './goals.js';
import { F, packState, unpackSnap } from '/shared/proto.js';
import { buildWorld, FoodField } from './scenery.js';
import { Chonk, icons } from './chonk.js';
import { Fx } from './fx.js';
import { Hud, hex, tile, mapPic, modePic } from './hud.js';
import { stick, thumb, touch, haptic, immersive, initTouch } from './touch.js';
import { initAudio, setVolume, setEar, setLoops, sfx } from './audio.js';

const $ = (s) => document.querySelector(s);
const store = (k, d) => { try { return JSON.parse(localStorage.getItem('chonk.' + k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem('chonk.' + k, JSON.stringify(v)); } catch { /* private mode */ } };

// ================================================================ renderer
const renderer = new THREE.WebGLRenderer({ canvas: $('#view'), powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(78, 1, 0.15, 2000);
scene.add(new THREE.HemisphereLight(0xe6ecff, 0xb59ad6, 1.25));
const sun = new THREE.DirectionalLight(0xfff0d8, 2.7);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(touch.on ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -48, right: 48, top: 48, bottom: -48, near: 1, far: 190 });
sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.25;
scene.add(sun, sun.target);

const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }));
const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.42, 0.5, 1);
composer.addPass(new RenderPass(scene, cam));
composer.addPass(bloom);
composer.addPass(new OutputPass());

let quality = 2, stale = false;
// Resizing wipes the canvas, so it waits for the next frame and is redrawn in the same breath.
// Doing it straight away shows a black screen, for as long as a phone needs to rebuild its shaders.
function setQuality(q) { quality = q; stale = true; }
function applyQuality() {
  const q = quality;
  stale = false;
  renderer.setPixelRatio(Math.min(devicePixelRatio, (touch.on ? [0.8, 1.15, 1.6] : [0.75, 1, 1.5])[q]));
  if (sun.castShadow !== q > 0) {
    sun.castShadow = q > 0;
    scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
  }
  resize();
}
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(w, h);
  cam.aspect = w / h;
  cam.updateProjectionMatrix();
}
addEventListener('resize', () => { stale = true; });

let world = null;
/** Switch planets. Blocks for a moment while the new ones are built. */
function setWorld(id) {
  if (!useWorld(id) && world) return;
  world?.dispose();
  world = buildWorld(scene);
}
const goals = new Goals(scene);
const food = new FoodField(scene);
const fx = new Fx(scene);
const look = { name: store('name', ''), color: store('color', COLORS[Math.floor(Math.random() * COLORS.length)]), hat: store('hat', HATS[1 + Math.floor(Math.random() * (HATS.length - 1))]) };
const pics = icons(look.color);
const hud = new Hud(pics.guns, (k) => pickSlot(k));

// the bent aiming line
const DOTS = 30;
const dots = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.6, depthWrite: false }), DOTS);
dots.frustumCulled = false; dots.count = 0;
scene.add(dots);

// ================================================================ state
const net = { ws: null, next: null, offset: null, id: 0, joined: false, inst: null, key: null, again: false, lostAt: 0, strays: 0 };
const game = { phase: 'play', ends: 0, event: null, results: null, total: 300, wells: [], fill: 6, mode: 'chonk', map: 'drain', st: {}, ball: null, ballBuf: [], beepAt: 0 };
const BALL = -2; // how the meatball is addressed when you lick it
const players = new Map();
const me = {
  alive: false, body: null, pitch: -0.12, guns: [0, 4], slot: 0, wep: 0, near: null, epoch: 0, lastFire: {}, seq: 0, mass: 100, sentAt: 0, killer: 0, deadAt: 0,
  lickAt: 0, shake: 0, fov: 78, camD: 6, aim: null, aimT: 0, slurping: false, camP: null, camUp: [0, 1, 0],
};
const keys = new Set();
const input = { fire: false, jump: false, slam: false, tongue: false };
const opts = { sens: store('sens', 1), vol: store('vol', 0.6), gfx: store('gfx', 'auto'), auto: store('shoots', true), steer: store('steer', true), size: store('size', 1) };
const T = () => performance.now() / 1000;
const serverNow = () => T() + (net.offset ?? 0);
const isOn = (id) => game.event && game.event.id === id;
// "in control": mouse captured, or on a phone with the settings closed
const locked = () => document.pointerLockElement === renderer.domElement || (touch.on && $('#pause').hidden) || window.__test;

function meta(m) {
  let p = players.get(m.id);
  if (p) {
    const repaint = p.color !== m.color;
    Object.assign(p, m);
    if (repaint) { p.avatar.dispose(); p.avatar = new Chonk(scene, p, p.id !== net.id); }
    return p;
  }
  p = { ...m, buf: [], p: [0, 900, 0], v: [0, 0, 0], up: [0, 1, 0], look: [1, 0, 0], mass: 100, r: 1, flags: F.DEAD, wep: 0, tongue: null, alive: false, safe: false, ping: 0, seen: false };
  p.avatar = new Chonk(scene, m, m.id !== net.id);
  players.set(m.id, p);
  return p;
}
function drop(id) { const p = players.get(id); if (p) { p.avatar.dispose(); players.delete(id); } }

// ---- how much phones are helped: the host decides, and only before a game starts ----
const aids = { host: 0, now: { shoot: false, aim: true }, next: { shoot: false, aim: true }, mine: store('aids', { shoot: false, aim: true }) };
const helped = (k) => touch.on && aids.now[k];
function showAids() {
  const host = net.joined && aids.host === net.id, empty = ![...players.values()].some((p) => !p.bot);
  const name = players.get(aids.host)?.name ?? 'the host', late = aids.next.shoot !== aids.now.shoot || aids.next.aim !== aids.now.aim;
  $('#autorow').hidden = !aids.now.shoot;
  for (const [box, can, v] of [['#aids', !net.joined && empty, empty ? aids.mine : aids.now], ['#aids2', host, aids.next]]) {
    $(`${box} b`).textContent = can ? 'You are the host' : `${name} is the host`;
    $(`${box} small`).textContent = net.joined && late ? 'From the next game' : '';
    for (const i of document.querySelectorAll(`${box} input`)) { i.checked = v[i.dataset.aid]; i.disabled = !can; }
  }
}
for (const i of document.querySelectorAll('.aids input')) i.onchange = () => {
  aids.mine = { ...(net.joined ? aids.next : aids.mine), [i.dataset.aid]: i.checked };
  save('aids', aids.mine);
  if (net.joined) send({ t: 'aids', a: aids.mine });
};
function setAids(a) { Object.assign(aids, a); showAids(); }

// the game picked in the pause screen
const wish = { mode: 'chonk', map: 'drain' };
function showWish() {
  for (const [box, v] of [['#modes', wish.mode], ['#maps', wish.map]]) for (const b of $(box).children) b.setAttribute('aria-pressed', b.dataset.k === v);
  $('#about').textContent = MODES[wish.mode].how;
}

// ================================================================ network
let room = (new URLSearchParams(location.search).get('room') || '').slice(0, 20);

/** Open a line to the server. Some hosts hang up every few minutes, so with `swap` we dial a second
 *  line while the first still works, and change over without the player noticing. */
function connect(swap = false) {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/ws?room=${encodeURIComponent(room)}`);
  ws.binaryType = 'arraybuffer';
  if (swap) net.next = ws; else net.ws = ws;
  let hello = false, live = false;
  ws.onmessage = (e) => {
    if (typeof e.data !== 'string') { if (live && net.ws === ws) onSnap(unpackSnap(e.data)); return; }
    const m = JSON.parse(e.data);
    if (!Array.isArray(m) && m.t === 'init') {
      if (!hello) {
        hello = true;
        if (m.ttl && !swap) setTimeout(() => { if (net.ws === ws && net.joined) connect(true); }, (m.ttl - 60) * 1000);
        if (swap || net.again) {
          // the game lives in one copy of the server: knock again if we reached a different one
          if (m.inst !== net.inst && (swap || net.strays++ < 5)) return ws.close();
          joinNow(ws);
          return;
        }
      } else if (swap) { net.ws = ws; net.next = null; swap = false; setTimeout(() => { if (net.ws === ws && net.joined) connect(true); }, (m.ttl - 60) * 1000); }
      live = true;
      onEvent(m);
      ready();
      return;
    }
    if (m.t === 'full') { onEvent(m); return; }
    if (!live || net.ws !== ws) return;
    if (Array.isArray(m)) m.forEach(onEvent); else onEvent(m);
  };
  ws.onclose = () => {
    if (net.next === ws) { net.next = null; if (net.ws.readyState > 1) lost(); else setTimeout(() => { if (net.joined && !net.next && net.ws.readyState === 1) connect(true); }, 2500); return; }
    if (net.ws === ws && !net.next) lost();
  };
}
function ready() { $('#play').disabled = false; $('#play').textContent = 'Play'; $('#status').textContent = ''; }
/** No line at all. Keep the picture on screen for a while: usually we are back in a second. */
function lost() {
  if (net.joined) {
    if (!net.lostAt) { net.lostAt = T(); net.strays = 0; hud.dead('Hang on', 'Finding the game again'); }
    net.again = true; me.alive = false; input.fire = false;
    if (T() - net.lostAt > 20) toMenu();
  }
  $('#play').disabled = true; $('#play').textContent = 'Connecting';
  if (document.hidden) net.asleep = true; // nobody is looking; dial when they are
  else setTimeout(connect, net.joined ? 700 : 1500);
}
function toMenu() {
  net.joined = false; net.id = 0; net.offset = null; net.lostAt = 0;
  for (const id of [...players.keys()]) drop(id);
  document.body.classList.add('menu');
  document.exitPointerLock?.();
  $('#pause').hidden = true;
  hud.results(null); hud.dead(null);
  $('#status').textContent = 'Lost the server. Trying again.';
}
const send = (m) => { if (net.ws.readyState === 1) net.ws.send(JSON.stringify(m)); };

const friend = (p) => { const my = players.get(net.id); return !!my && mates(game.mode, my, p); };

function onSnap({ time, list, ball }) {
  if (ball) { game.ballBuf.push({ t: time, p: ball }); if (game.ballBuf.length > 14) game.ballBuf.shift(); } else game.ballBuf.length = 0;
  const est = time - T();
  net.offset = net.offset === null || est > net.offset || est < net.offset - 1 ? est : net.offset + (est - net.offset) * 0.02;
  const opp = isOn('opposite');
  for (const e of list) {
    const p = players.get(e.id);
    if (!p) continue;
    const alive = !(e.flags & F.DEAD);
    if (alive && !p.alive) p.buf.length = 0;
    p.alive = alive; p.safe = !!(e.flags & F.SAFE); p.mass = e.mass; p.ping = e.ping; p.r = radiusOf(e.mass, opp);
    if (e.id === net.id) { me.mass = e.mass; continue; }
    const prev = p.buf.at(-1);
    if (prev && dist(prev.p, e.p) > 14) p.buf.length = 0;
    p.buf.push({ t: time, ...e });
    if (p.buf.length > 14) p.buf.shift();
  }
}

function resetBody(p, v) {
  const up = upAt(nearest(p).pl, p), old = me.body;
  me.body = newBody(p, up);
  me.body.v = v.slice();
  me.body.r = radiusOf(me.mass, isOn('opposite'));
  if (old) { const f = reject(old.f, up); if (len(f) > 0.2) me.body.f = norm(f); }
  me.camP = null; me.camUp = up;
  input.tongue = false;
  if (touch.on) setRoll(false);
}

/** Everything that changes when a different game starts (or we walk in on one). */
function setGame(e) {
  Object.assign(game, { mode: e.mode, map: e.map, st: e.st, ends: e.ends, ball: null, beepAt: 0 });
  game.ballBuf.length = 0;
  setWorld(e.map);
  goals.reset(e.mode);
  e.players.forEach(meta);
  hud.mode(e.mode);
  $('#now img').src = mapPic(e.map); $('#now b').textContent = MODES[e.mode].name; $('#now span').textContent = MAPS[e.map].name;
  wish.mode = e.mode; wish.map = e.map; showWish();
  setAids(e.aids);
}
function intro() { hud.intro(MODES[game.mode], aids.now.shoot ? 'Phones shoot by themselves.' : ''); }

function onEvent(e) {
  const mine = net.joined && e.id === net.id;
  switch (e.t) {
    case 'init': {
      const same = net.joined && e.id === net.id && e.inst === net.inst, smooth = same && !net.lostAt;
      if (!same) for (const id of [...players.keys()]) drop(id);
      if (e.id) { net.id = e.id; net.joined = true; net.key = e.key; net.lostAt = 0; net.again = false; }
      net.inst = e.inst;
      for (const id of [...players.keys()]) if (!e.players.some((p) => p.id === id)) drop(id);
      setGame(e);
      for (const d of e.drops) goals.addDrop(d);
      for (const x of e.traps) goals.addTrap(x, players.get(x.own)?.color ?? 0xffffff);
      food.set(e.food);
      Object.assign(game, { phase: e.phase, event: e.event, fill: e.fill, wells: e.wells, results: e.results });
      net.offset = e.now - T();
      hud.event(e.event?.id);
      syncFill();
      if (e.guns) { me.guns = e.guns; pickSlot(me.slot, true); }
      if (e.spawn && !smooth) {
        // our own avatar was built before we knew it was ours
        drop(e.id); meta(e.players.find((p) => p.id === e.id));
        me.mass = 100; me.epoch = e.spawn.e; me.alive = e.spawn.alive;
        resetBody(e.spawn.p, e.spawn.v);
        if (!me.alive) { me.deadP = e.spawn.p; me.deadAt = T(); me.killer = 0; }
        hud.dead(null);
        if (!same) enterGame();
        if (e.phase === 'end') { hud.results(e.results); hud.tally(e.tally); } else if (!same) intro();
      }
      break;
    }
    case 'full': net.again = false; $('#status').textContent = `Full: ${e.max} players are in. Invite friends starts a new room.`; $('#play').disabled = false; break;
    case 'join': { const isNew = !players.has(e.id); meta(e); if (isNew && !e.bot) hud.say([players.get(e.id), ' rolled in'], false); showAids(); break; }
    case 'leave': { const p = players.get(e.id); if (p && !p.bot) hud.say([p, ' rolled away'], false); drop(e.id); showAids(); break; }
    case 'round':
      game.phase = 'play'; game.event = null; game.results = null; game.wells = [];
      setGame(e);
      if (net.joined) intro();
      food.set(e.food); fx.clear(); hud.results(null); hud.event(null); sfx.event();
      break;
    case 'end': game.phase = 'end'; game.ends = e.ends; game.event = null; fx.clear(); hud.event(null); if (net.joined) hud.results(e.results); hud.dead(null); sfx.end(); break;
    case 'meta': meta(e); break;
    case 'st': Object.assign(game.st, e.s); break;
    case 'score': { const p = players.get(e.id); if (p) p.score = e.s; break; }
    case 'tally': hud.tally(e.n); break;
    case 'aids': {
      const was = aids.host;
      setAids({ host: e.host, now: e.now, next: e.next });
      if (net.joined && was && was !== e.host && e.host === net.id) hud.say(['You are the host now'], true);
      break;
    }
    case 'chose': { const p = players.get(e.id); if (p) hud.say([p, ` started ${MODES[e.mode].name}`], mine); break; }
    case 'trap': goals.addTrap(e, players.get(e.own)?.color ?? 0xffffff); break;
    case 'untrap': {
      goals.removeTrap(e.id);
      if (!e.p) break;
      sfx.fart(e.p, players.get(e.v)?.r);
      fx.puff(e.p, 24, { color: 0xb6d957, speed: 9, size: 0.45, life: 0.9 }); fx.ring(e.p, upAt(nearest(e.p).pl, e.p), 4, 0xe8485f);
      break;
    }
    case 'chomp': {
      const p = players.get(e.id);
      goals.chew(e.m);
      if (p) { sfx.chomp(p.p); fx.suck(...(e.raid ? [MOUTHS[e.m].p, p.p] : [p.p, MOUTHS[e.m].p]), p.color); }
      break;
    }
    case 'drop': fx.ring(e.p, upAt(nearest(e.p).pl, e.p), 6, 0xffb35a); sfx.boing(e.p, 3); break;
    case 'goal': {
      const by = players.get(e.by), my = players.get(net.id), good = my && my.team === e.m;
      goals.chew(e.m); fx.puff(MOUTHS[e.m].p, 60, { color: TEAMS[e.m].color, speed: 20, size: 0.5, life: 1.4 }); fx.ring(MOUTHS[e.m].p, MOUTHS[e.m].up, 14, TEAMS[e.m].color);
      if (net.joined) { sfx.goal(good); hud.shout(`TEAM ${TEAMS[e.m].name} SCORES`, by ? (by.team === e.m ? `${by.name} put it away` : `Thanks to ${by.name}, who is on the other team`) : '', TEAMS[e.m].color); if (good) haptic([40, 40, 80]); }
      break;
    }
    case 'potato': {
      const p = players.get(e.id), from = players.get(e.from);
      if (!p) break;
      fx.puff(p.p, 10, { color: 0xff5a2a, speed: 8, size: 0.2, life: 0.4, glow: 2 });
      if (mine) { sfx.ouch(0.7); haptic([60, 40, 60]); hud.shout('YOU HAVE THE BOMB', from ? `${from.name} gave it to you. Touch or lick someone` : 'Touch or lick someone to pass it on', 0xff5a2a); }
      else if (e.from === net.id) hud.shout('NOT YOUR PROBLEM', `${p.name} has it now`, 0x52e0b4);
      break;
    }
    case 'quack': { const p = players.get(e.id); sfx.quack(e.p); fx.puff(e.p, 20, { color: 0xffc933, speed: 8, size: 0.2, life: 0.6, glow: 1.6 }); if (p) hud.say([p, ' has the duck'], mine); break; }
    case 'infect': {
      const p = players.get(e.id), by = players.get(e.by);
      if (!p) break;
      sfx.infect(p.p); fx.puff(p.p, 34, { color: MOULD, speed: 9, size: 0.3, life: 1 });
      hud.say(by ? [by, ' moulded ', p] : [p, ' went off'], mine || e.by === net.id);
      if (mine) { haptic([80, 40, 80]); hud.shout('YOU ARE MOULDY', 'Touch everyone who is clean', MOULD); }
      break;
    }
    case 'cured': {
      const last = players.get(e.last);
      if (net.joined) hud.shout(e.ids.includes(net.id) ? 'YOU STAYED CLEAN' : 'EVERYBODY WASHED', last ? `${last.name} was the last clean one` : `${e.ids.length} stayed clean`, 0x52e0b4);
      break;
    }
    case 'gun': sfx.event(); if (net.joined) hud.shout(WEAPONS[e.w].name, WEAPONS[e.w].blurb, WEAPONS[e.w].color); break;
    case 'event':
      game.event = e.id ? { id: e.id, until: e.until } : null;
      hud.event(e.id);
      if (e.id) sfx.event();
      break;
    case 'tp': {
      const p = players.get(e.id);
      if (!p) break;
      p.buf.length = 0; p.avatar.last = null;
      if (e.why === 'spawn') fx.puff(e.p, 18, { color: p.color, speed: 9, size: 0.25 });
      if (e.why === 'swap') { fx.ring(e.p, upAt(nearest(e.p).pl, e.p), 5, 0x35e8ff); fx.puff(e.p, 14, { color: 0x35e8ff, glow: 1.5, grav: 0 }); }
      if (!mine) break;
      me.epoch = e.e; me.alive = true;
      resetBody(e.p, e.v);
      hud.dead(null);
      if (e.why === 'swap') { sfx.swap(); me.shake = 0.5; }
      break;
    }
    case 'shot': {
      const bs = expandShot(e);
      if (e.own === net.id && bs.reduce((ok, b, i) => fx.rename(`c${e.c}:${i}`, b.id) || ok, false)) break;
      if (e.own === net.id) break; // ours, but it already landed locally
      bs.forEach((b) => fx.addBullet(b));
      const p = players.get(e.own);
      if (p) { p.avatar.kick = 1; sfx.shot(e.w, e.o, p.r); fx.puff(e.o, 2, { color: WEAPONS[e.w].color, speed: 4, size: 0.12, life: 0.15, glow: 2, grav: 0 }); }
      break;
    }
    case 'gone': {
      const b = fx.bullets.get(e.id);
      if (!b) break;
      fx.bullets.delete(e.id);
      fx.impact(b, e.p);
      break;
    }
    case 'boom': {
      fx.boom(e.p, WEAPONS[e.w].blast * (e.big ? 2 : 1), WEAPONS[e.w].color); sfx.boom(e.p);
      if (me.body) me.shake = Math.max(me.shake, 0.9 * (1 - dist(e.p, me.body.p) / 35));
      break;
    }
    case 'well': fx.well(e.p, e.until - serverNow()); game.wells.push({ p: e.p, until: e.until }); sfx.well(e.p); break;
    case 'imp': if (me.body && me.alive) shove(e.v); break;
    case 'guns': if (mine) { me.guns = e.g; pickSlot(e.got ? e.k : 0, true); if (e.got) { sfx.eat(null, true); haptic(20); } } break;
    case 'gundrop': goals.addDrop(e); break;
    case 'gungone': goals.removeDrop(e.id); break;
    case 'food': food.add(e.f); break;
    case 'eat': {
      const f = food.remove(e.id), p = players.get(e.by);
      if (!f) break;
      fx.puff(f.p, 4, { color: 0xffe9b0, speed: 4, size: 0.12, life: 0.3 });
      if (e.by === net.id || (me.body && dist(f.p, me.body.p) < 30)) sfx.eat(f.p, e.m >= 25);
      if (e.by === net.id) hud.float(f.p, `+${e.m}`, '#52e0b4');
      if (p) p.avatar.bump(1.2);
      break;
    }
    case 'hit': {
      const v = players.get(e.v), by = players.get(e.by);
      if (!v) break;
      v.avatar.flash = 0.7; v.avatar.bump(-2);
      fx.puff(v.p, Math.min(12, 2 + e.a / 5), { color: v.color, speed: 8, size: 0.13 + v.r * 0.07, life: 0.55 });
      if (by && by !== v && e.by === net.id) {
        hud.hit(); sfx.hit(e.a);
        hud.float(mad(v.p, v.up, v.r + 0.6), `${Math.max(1, Math.round(e.a))}kg`, e.a > 40 ? '#ffc933' : '#fff4dc');
      }
      if (e.v === net.id) { me.hurt = Math.min(1, (me.hurt || 0) + 0.25 + e.a / 60); me.shake = Math.max(me.shake, 0.15 + e.a / 120); sfx.ouch(v.r); haptic(25); }
      break;
    }
    case 'pop': {
      const v = players.get(e.v), by = players.get(e.by);
      if (!v) break;
      v.alive = false;
      if (by && by !== v) by.kills++;
      fx.puff(e.p, 50, { color: v.color, speed: 15, size: 0.2 + v.r * 0.14, life: 1.1 });
      fx.ring(e.p, upAt(nearest(e.p).pl, e.p), 4 + v.r * 2, v.color);
      sfx.pop(e.p, v.r);
      hud.pop(v, by, e, net.id);
      if (e.by === net.id && by !== v) { haptic([30, 40, 60]); sfx.kill(); me.shake = Math.max(me.shake, 0.3); }
      if (e.v === net.id) {
        me.alive = false; me.killer = by && by !== v ? by.id : 0; me.deadAt = T(); me.deadP = e.p;
        me.body.tongue = null;
        hud.dead(['Popped', 'Splat', 'Deflated', 'Burst'][Math.floor(Math.random() * 4)], by && by !== v ? `${by.name} is wearing you now.` : 'You did this to yourself.');
      }
      break;
    }
    case 'slam': fx.ring(e.p, upAt(nearest(e.p).pl, e.p), e.r, 0xfff1d6); fx.puff(e.p, 16, { color: 0xe8d8b8, speed: 11, size: 0.35, life: 0.5 }); sfx.slam(e.p, players.get(e.id)?.r ?? 1); if (me.body) me.shake = Math.max(me.shake, 0.8 - dist(e.p, me.body.p) / 30); break;
    case 'lick': { const p = players.get(e.id), v = e.v === BALL ? game.ball : players.get(e.v); if (p && v) { p.avatar.lickP = v.p; p.avatar.lickT = 0.35; sfx.lick(p.p); } break; }
    case 'taunt': { const p = players.get(e.id); if (p) { p.avatar.scream = 0.65; p.avatar.bump(4); sfx.taunt(p.p, p.r); } break; }
    case 'drain': { const p = players.get(e.id); if (p) { hud.say([p, ' went down the drain'], mine); if (mine) me.shake = 1; } break; }
    case 'fill': game.fill = e.n; syncFill(); break;
  }
}

function shove(v) {
  const b = me.body;
  b.v = add(b.v, v);
  if (dot(v, b.up) > 2) { b.grounded = false; b.air = Math.max(b.air, 0.1); }
}

// ================================================================ input
const KEYMAP = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r', ShiftLeft: 'roll', ShiftRight: 'roll' };
addEventListener('keydown', (e) => {
  if (!net.joined || e.target.tagName === 'INPUT' || !$('#pause').hidden) return;
  if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  if (e.code === 'Tab') keys.add('tab');
  if (e.repeat) return;
  if (KEYMAP[e.code]) keys.add(KEYMAP[e.code]);
  if (e.code === 'Space') input.jump = true;
  if (e.code === 'KeyQ') input.slam = true;
  if (e.code === 'KeyE') trade();
  if (e.code === 'KeyT') send({ t: 'taunt' });
  if (e.code === 'KeyF') tongueOn();
  const n = /^Digit(\d)$/.exec(e.code);
  if (n) { const i = +n[1] - 1; if (game.phase === 'end') vote(i); else if (i === 0 || i === 1) pickSlot(i); }
});
addEventListener('keyup', (e) => {
  if (KEYMAP[e.code]) keys.delete(KEYMAP[e.code]);
  if (e.code === 'Tab') keys.delete('tab');
  if (e.code === 'KeyF') tongueOff();
});
addEventListener('blur', () => { keys.clear(); input.fire = false; tongueOff(); });
addEventListener('contextmenu', (e) => { if (net.joined) e.preventDefault(); });
renderer.domElement.addEventListener('mousedown', (e) => {
  if (!net.joined) return;
  if (touch.on) return;
  if (!locked()) { grab(); return; }
  if (e.button === 0) input.fire = input.click = true;
  if (e.button === 2) tongueOn();
});
addEventListener('mouseup', (e) => { if (e.button === 0) input.fire = false; if (e.button === 2) tongueOff(); });
addEventListener('mousemove', (e) => {
  if (touch.on || !locked() || !me.body) return;
  // Chrome occasionally reports one absurd jump after locking; ignore it
  if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
  turn(-e.movementX * 0.0022 * opts.sens, -e.movementY * 0.0022 * opts.sens);
});
addEventListener('wheel', (e) => { if (locked() && net.joined) pickSlot(1 - me.slot); }, { passive: true });
function turn(yaw, pitch) {
  me.body.f = rotAxis(me.body.f, me.body.up, yaw);
  me.pitch = clamp(me.pitch + pitch, -1.45, 1.45);
}
const forced = () => { const p = players.get(net.id); return p ? onlyGun(game.mode, game.st, p) : -1; };
function vote(i) { if (i >= 0 && i < 3) { send({ t: 'vote', i }); hud.voted(i); sfx.pick(); } }
function pickSlot(k, quiet) {
  const only = forced();
  if (k !== me.slot && !quiet) sfx.pick();
  me.slot = k; me.wep = only >= 0 ? only : me.guns[k];
  hud.weapon(only >= 0 ? [only] : me.guns, only >= 0 ? 0 : k);
}
function trade() { if (me.near && me.alive) send({ t: 'grab', id: me.near.id, k: me.slot }); }
function setRoll(on) { on ? keys.add('roll') : keys.delete('roll'); $('#pad [data-act=roll]').classList.toggle('on', on); }
function grab() {
  if (touch.on) { $('#pause').hidden = true; immersive(); return; }
  const p = renderer.domElement.requestPointerLock?.(); p?.catch?.(() => {});
}
document.addEventListener('pointerlockchange', () => {
  if (!net.joined || touch.on) return;
  $('#pause').hidden = locked();
  if (!locked()) { keys.clear(); input.fire = false; tongueOff(); }
});

const letGo = initTouch({
  look: (dx, dy) => { const k = opts.sens * (me.aimWho && aids.now.aim ? 0.7 : 1); if (me.body && net.joined) turn(-dx * 0.0052 * k, -dy * 0.0046 * k); },
  press(a) {
    if (!net.joined) return;
    if (a === 'fire') { setRoll(false); input.fire = input.click = true; }
    if (a === 'swap') pickSlot(1 - me.slot);
    if (a === 'grab') trade();
    if (a === 'jump') input.jump = true;
    if (a === 'roll') setRoll(!keys.has('roll'));
    if (a === 'tongue') { setRoll(false); tongueOn(); }
    if (a === 'taunt') send({ t: 'taunt' });
  },
  release(a) {
    if (a === 'fire') input.fire = false;
    if (a === 'tongue') tongueOff();
  },
  pause() { letGo(); $('#pause').hidden = false; },
});
$('#board').addEventListener('pointerdown', () => { if (touch.on) keys.has('tab') ? keys.delete('tab') : keys.add('tab'); });
let hideAt;
document.addEventListener('visibilitychange', () => {
  clearTimeout(hideAt);
  if (document.hidden) {
    letGo(); keys.clear(); setRoll(false); input.fire = false;
    hideAt = setTimeout(() => { net.next?.close(); net.ws.close(); }, 120000); // forgotten tabs should not hold a seat
  } else if (net.asleep) { net.asleep = false; connect(); }
});

// Thumbs are clumsy: lean the view toward whoever is nearly under the crosshair, more so while the
// aiming thumb rests. With nobody around, a resting thumb means "look where I am walking".
function aimAssist(dt) {
  if (!touch.on || !me.alive || !me.camP) return;
  const b = me.body, d = lookDir(), rest = T() - thumb.at > 0.3;
  let best = null, bs = rest ? 0.34 : 0.16;
  if (!b.roll && aids.now.aim) for (const p of targets()) {
    if (p.hidden || p.safe) continue;
    const v = sub(p.p, me.camP), l = len(v);
    if (l > 80 || l < 3) continue;
    const a = Math.acos(clamp(dot(v, d) / l, -1, 1)) - (p.r / l) * 0.6;
    if (a < bs) { bs = a; best = mul(v, 1 / l); }
  }
  if (best) {
    if (bs <= 0) return;
    const right = norm(cross(b.f, b.up)), k = Math.min(1, dt * (rest ? 5 : input.fire ? 5.5 : 2.2));
    const yaw = Math.atan2(-dot(best, right), dot(best, b.f)), pitch = Math.asin(clamp(dot(best, b.up), -1, 1)) - me.pitch;
    if (Math.abs(yaw) < 0.6) turn(yaw * k, pitch * k);
  } else if (rest && opts.steer && (stick.x || stick.z) && !b.tongue) {
    turn(-stick.x * 1.5 * dt, (-0.12 - me.pitch) * Math.min(1, dt * 1.2));
  }
}

function tongueOn() {
  const b = me.body;
  if (!me.alive || !b || b.roll || T() < me.lickAt || game.phase !== 'play') return;
  let a = aimRay(62, true);
  if (helped('aim') && !a.who && !(a.hit && a.gap < 58)) a = tongueHelp() || a;
  if (a.who) { me.lickAt = T() + 1; send({ t: 'lick', id: a.who.id }); return; }
  if (a.hit && a.gap < 58) { b.tongue = a.p; b.grounded = false; b.air = 1; sfx.lick(b.p); }
}
/** Missed? On a phone, lick whoever is roughly ahead, or else the nearest thing to swing from. */
function tongueHelp() {
  const b = me.body, d = lookDir(), right = norm(cross(d, b.up)), up = cross(right, d);
  let who = null, bs = 0.8;
  for (const p of targets(true)) {
    const v = sub(p.p, b.p), l = len(v);
    if (l < 34 && !p.hidden && dot(v, d) / l > bs) { bs = dot(v, d) / l; who = p; }
  }
  if (who) return { who };
  // first around the crosshair, then straight ahead whatever you were looking at, then the ground
  for (const [q, x, y] of [[d, 0, 0.3], [d, 0, 0.65], [d, -0.45, 0.3], [d, 0.45, 0.3], [d, 0, 1.1], [d, -0.9, 0.4], [d, 0.9, 0.4], [b.f, 0, 0.5], [b.f, 0, 0.15], [b.f, 0, -0.25], [b.f, 0, -0.4]]) {
    const r = norm(add(q, add(mul(right, x), mul(q === d ? up : b.up, y)))), h = raycast(b.p, r, 58);
    if (h && h.t > b.r + 2.5) return { hit: true, gap: h.t, p: mad(b.p, r, h.t) };
  }
  return null;
}
function tongueOff() { if (me.body?.tongue) { me.body.tongue = null; me.body.jumps = Math.max(me.body.jumps, 1); } }

// ================================================================ aiming & shooting
const lookDir = () => norm(add(mul(me.body.f, Math.cos(me.pitch)), mul(me.body.up, Math.sin(me.pitch))));

/** Whoever is worth aiming at: not you, not your team, and the meatball counts. */
function targets(all = false) {
  const list = [...players.values()].filter((p) => p.id !== net.id && p.alive && (all || !friend(p)));
  if (game.ball) list.push(game.ball);
  return list;
}
function aimRay(max = 240, all = false) {
  const b = me.body, d = lookDir(), o = me.camP || b.p;
  const skip = Math.max(0, dot(sub(b.p, o), d));
  const start = mad(o, d, skip);
  const hit = raycast(start, d, max);
  let best = hit ? hit.t : max, who = null;
  for (const p of targets(all)) {
    const v = sub(p.p, start), t = dot(v, d);
    if (t < 0 || t > best + p.r) continue;
    if (len(mad(v, d, -t)) < p.r * 1.12 + 0.15 + t * (helped('aim') ? 0.03 : 0.006)) { best = Math.max(0.5, t - p.r * 0.4); who = p; }
  }
  const p = who ? lerp3(mad(start, d, best), who.p, 0.5) : mad(start, d, best);
  return { p, d, who, hit: !!hit, pl: hit?.pl, gap: dist(p, b.p) };
}

function computeShot() {
  const b = me.body, w = WEAPONS[me.wep], d = lookDir(), o = muzzle(b.p, b.up, d, b.r), a = aimRay();
  me.aimWho = a.who;
  if (w.kind === 'lob') return { o, d: norm(mad(norm(sub(a.p, o)), b.up, 0.16)), h: 0, s: 0 };
  if (w.kind === 'bee') return { o, d: norm(mad(d, b.up, 0.2)), h: 0, s: 0, tg: beeTarget(d) };
  const n = upAt(PLANETS[b.pl], o), e = Math.asin(clamp(dot(d, n), -1, 1)), flat = norm(reject(d, n));
  // a planet behind the horizon must not steal a level shot: that one is meant to orbit
  // (and inside the hollow planet every view ends in a wall, so there a level view means orbit too)
  const backdrop = a.hit && !a.who && b.alt < 20 && (a.pl.i !== b.pl ? e < 0.2 : PLANETS[b.pl].shape === 'hollow' && Math.abs(e) < 0.16 && a.gap > 16);
  if (a.who || (a.hit && !backdrop)) {
    let p = a.p;
    // skim the ground at chest height instead of burying distant shots
    if (!a.who && !w.blast && a.gap > 12) p = mad(p, upAt(a.pl, p), 1.2);
    if (a.gap < 4 && !a.who) return { o, d, h: 0.2, s: 1 };
    return { o, ...solveAim(o, p, me.wep) };
  }
  // Open sky. Near the horizon means "orbit"; well above it means "straight at the stars".
  if (b.alt > 20) return { o, d: norm(sub(a.p, o)), h: 0.4, s: 1 };
  if (e > 0.34) return { o, d: norm(sub(a.p, o)), h: 0.6, s: 1 };
  const el = e < 0.1 ? 0 : ((e - 0.1) / 0.24) * 0.34;
  return { o, d: norm(add(mul(flat, Math.cos(el)), mul(n, Math.sin(el)))), h: 0, s: 0 };
}
function beeTarget(d) {
  let best = -1, bs = 0.2;
  for (const p of targets()) {
    if (p === game.ball) continue;
    const v = sub(p.p, me.body.p), l = len(v), s = dot(v, d) / l - l / 120;
    if (s > bs || best < 0) { bs = s; best = p.id; }
  }
  return best;
}

function tryFire() {
  const b = me.body, w = WEAPONS[me.wep], now = T();
  me.slurping = false;
  if (!me.alive || b.roll || game.phase !== 'play') { input.click = false; return; }
  const foe = helped('shoot') && opts.auto && !w.trap && me.aimWho && !me.aimWho.safe ? dist(me.aimWho.p, b.p) : 1e9;
  if (w.kind === 'beam') { me.slurping = input.fire || foe < 16; return; }
  if (!(input.fire || input.click || foe < Math.min(90, w.speed * w.life * 0.8))) return;
  if (now - (me.lastFire[me.wep] ?? -9) < w.rate / 1000) return;
  input.click = false;
  me.lastFire[me.wep] = now;
  const s = computeShot(), c = ++me.seq, seed = (Math.random() * 4e9) >>> 0;
  const msg = { t: 'f', w: me.wep, o: s.o.map((x) => +x.toFixed(2)), d: s.d, h: +s.h.toFixed(3), s: s.s ? 1 : 0, tg: s.tg ?? -1, seed, c };
  send(msg);
  for (const [i, q] of expandShot({ ...msg, d: norm(s.d), id: 0, own: net.id, mega: isOn('mega'), rubber: isOn('rubber') }).entries()) { q.id = `c${c}:${i}`; fx.addBullet(q); }
  const p = players.get(net.id);
  p.avatar.kick = 1;
  sfx.shot(me.wep, null, b.r);
  fx.puff(s.o, 3, { color: w.color, speed: 5, size: 0.12, life: 0.15, glow: 2, grav: 0 });
  me.shake = Math.max(me.shake, w.recoil * 0.018);
  const kick = mul(s.d, -w.recoil / Math.pow(b.r, 0.4)), upk = dot(kick, b.up);
  b.v = add(b.v, b.grounded && upk < 3 ? reject(kick, b.up) : kick);
  if (upk > 4) { b.v = mad(b.v, b.up, -Math.min(0, dot(b.v, b.up)) * 0.6); b.grounded = false; b.air = Math.max(b.air, 0.1); }
}

// ================================================================ per-frame
function simulateMe(dt) {
  const b = me.body, p = players.get(net.id);
  const goal = radiusOf(me.mass, isOn('opposite'));
  b.r += (goal - b.r) * Math.min(1, dt * 8);
  game.wells = game.wells.filter((w) => w.until > serverNow());
  const env = { g: isOn('lowg') ? 0.35 : 1, speed: (isOn('zoom') ? 1.7 : 1) * speedOf(game.mode, game.st, p), wells: game.wells, slip: isOn('slip') };
  if (me.wep !== (forced() >= 0 ? forced() : me.guns[me.slot])) pickSlot(me.slot, true);
  me.near = forced() < 0 && me.alive ? goals.dropNear(b.p, b.r, me.guns) : null;
  hud.offer(me.near ? me.near.w : null);
  const on = me.alive && locked() && game.phase === 'play';
  const inp = {
    x: on && touch.on ? stick.x : on ? (keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0) : 0, z: on && touch.on ? stick.z : on ? (keys.has('f') ? 1 : 0) - (keys.has('b') ? 1 : 0) : 0,
    jump: on && input.jump, slam: on && (input.slam || (input.jump && !b.grounded && !b.jumps && !b.tongue && b.air > 0.14)), // a third press belly flops
    roll: on && keys.has('roll') && !b.tongue,
  };
  input.jump = input.slam = false;
  if (on) aimAssist(dt);
  const n = Math.max(1, Math.ceil(dt / (1 / 60)));
  for (let i = 0; i < n; i++) {
    const fall = -dot(b.v, b.up);
    stepPlayer(b, inp, dt / n, env);
    inp.jump = inp.slam = false;
    for (const ev of b.ev) {
      if (ev === 'jump') { sfx.jump(null, b.r); p.avatar.bump(5); }
      if (ev === 'puff') { sfx.puff(null, b.r); fx.puff(mad(b.p, b.up, -b.r), 8, { color: 0xffffff, speed: 5, size: 0.22, life: 0.35 }); p.avatar.bump(4); }
      if (ev === 'land') { sfx.land(null, b.r); p.avatar.bump(-7); fx.puff(mad(b.p, b.up, -b.r), 5, { color: 0xe8d8b8, speed: 4, size: 0.16, life: 0.35 }); }
      if (ev === 'boing') { sfx.boing(null, b.r); p.avatar.bump(-8); }
      if (ev === 'launch') { sfx.launch(null); me.shake = 0.5; p.avatar.bump(9); }
      if (ev === 'slamland') { send({ t: 'slam', p: Math.max(fall, 30) }); me.shake = 0.9; p.avatar.bump(-11); }
    }
    b.ev.length = 0;
  }
  tryFire();

  const flags = (b.grounded ? F.GROUND : 0) | (b.roll ? F.ROLL : 0) | (b.slam ? F.SLAM : 0) | (me.slurping ? F.FIRE : 0) | (b.launch > 0 ? F.LAUNCH : 0);
  const d = lookDir();
  Object.assign(p, { p: b.p, v: b.v, up: b.up, look: d, flags, wep: me.wep, tongue: b.tongue, alive: me.alive });
  const t = T();
  if (me.alive && t - me.sentAt > 1 / 33 && net.ws.readyState === 1) {
    me.sentAt = t;
    net.ws.send(packState({ epoch: me.epoch, p: b.p, v: b.v, look: d, flags, wep: me.wep, tongue: b.tongue }));
  }
}

function interpolate(dt) {
  const t = serverNow() - 0.1, bb = game.ballBuf;
  if (!bb.length) game.ball = null;
  else {
    let i = bb.length - 1;
    while (i > 0 && bb[i].t > t) i--;
    const a = bb[i], c = bb[i + 1] || a;
    game.ball = { id: BALL, alive: true, r: 2.6, v: [0, 0, 0], color: 0xffb35a, p: dist(a.p, c.p) > 14 ? c.p : lerp3(a.p, c.p, c === a ? 0 : clamp((t - a.t) / (c.t - a.t), 0, 1)) };
  }
  for (const p of players.values()) {
    if (p.id === net.id) continue;
    const b = p.buf;
    if (!b.length) continue;
    let i = b.length - 1;
    while (i > 0 && b[i].t > t) i--;
    const a = b[i], c = b[i + 1] || a;
    const f = c === a ? 0 : clamp((t - a.t) / (c.t - a.t), 0, 1);
    p.p = lerp3(a.p, c.p, f);
    p.look = norm(lerp3(a.look, c.look, f));
    p.v = c === a ? [0, 0, 0] : mul(sub(c.p, a.p), 1 / (c.t - a.t));
    p.flags = a.flags; p.wep = a.wep; p.tongue = a.tongue;
    const n = upAt(nearest(p.p).pl, p.p);
    p.up = norm(lerp3(p.up, n, Math.min(1, dt * 10)));
  }
}

const camFwd = { v: [0, 0, 1] };
function placeCamera(dt, t) {
  let pos, at, up;
  if (net.joined && me.body && me.alive) {
    const b = me.body, d = lookDir(), right = norm(cross(d, b.up));
    const head = mad(b.p, b.up, b.r * 1.05 + 0.55);
    const want = add(mul(d, -(3.9 + b.r * 3)), add(mul(right, 0.5 + b.r * 0.75), mul(b.up, 0.35 + b.r * 0.35)));
    const L = len(want), dir = mul(want, 1 / L);
    const h = raycast(head, dir, L + 0.5);
    const D = h ? Math.max(0.6, h.t - 0.5) : L;
    me.camD = D < me.camD ? D : me.camD + (D - me.camD) * Math.min(1, dt * 6);
    pos = mad(head, dir, me.camD);
    me.camP = pos;
    at = add(pos, d); up = b.up; me.camUp = up; camFwd.v = d;
  } else if (net.joined && me.deadP) {
    const k = players.get(me.killer), target = k && k.alive ? k : null, f = smooth(0.5, 1.6, T() - me.deadAt);
    const n = upAt(nearest(me.deadP).pl, me.deadP);
    const focus = target ? lerp3(me.deadP, target.p, f) : me.deadP;
    const from = add(mad(me.deadP, n, 9 + (target ? 3 : 0)), mul(camFwd.v, -9));
    me.camP = pos = lerp3(me.camP || from, from, Math.min(1, dt * 3));
    up = me.camUp; at = focus;
  } else {
    // menu: drift around whatever is being played right now
    const a = t * 0.05, { c, d, y, inside } = MAP.view;
    pos = [c[0] + Math.cos(a) * d, c[1] + y + Math.sin(a * 2) * y * 0.3, c[2] + Math.sin(a) * d];
    at = inside ? [-Math.sin(a) * 54, -20, Math.cos(a) * 54] : c; up = [0, 1, 0];
  }
  cam.position.set(...pos);
  cam.up.set(...up);
  cam.lookAt(...at);
  const body = me.body && net.joined ? me.body : null;
  const sp = body ? len(body.v) : 0;
  me.fov += (78 + clamp((sp - 16) * 0.55, 0, 24) - me.fov) * Math.min(1, dt * 5);
  if (Math.abs(cam.fov - me.fov) > 0.05) { cam.fov = me.fov; cam.updateProjectionMatrix(); }
  me.shake = Math.max(0, me.shake - dt * 2.4);
  if (me.shake > 0) { const s = me.shake ** 2 * 0.055; cam.rotateX((Math.random() - 0.5) * s); cam.rotateY((Math.random() - 0.5) * s); cam.rotateZ((Math.random() - 0.5) * s); }
  cam.updateMatrixWorld();

  // the sun always shines on whichever side you are standing
  const focus = body ? body.p : MAP.view.c, n = body ? body.up : [0.3, 1, 0.4];
  const sd = norm(add(mul(n, 0.8), [0.42, 0.3, 0.36]));
  sun.shadow.intensity = body ? 1 : 0;
  sun.target.position.set(...focus);
  sun.position.set(...mad(focus, sd, 95));
}

const DM = new THREE.Matrix4(), DC = new THREE.Color(), DQ = new THREE.Quaternion(), DV = new THREE.Vector3(), DS = new THREE.Vector3();
function aimLine(t) {
  dots.count = 0;
  const w = WEAPONS[me.wep];
  const on = net.joined && me.alive && me.body && !me.body.roll && game.phase === 'play';
  if (!on) { hud.cross(false, 7); return; }
  const s = computeShot();
  hud.cross(!!me.aimWho, 5 + w.spread * 60 + me.shake * 10);
  if (w.kind === 'beam' || w.kind === 'bee') return;
  const b = { id: 0, w: me.wep, p: s.o, v: mul(s.d, w.speed), age: 0, flown: 0, hold: s.h, str: !!s.s, life: 9, rubber: 0, n: null };
  const gap = w.count > 1 ? 1.2 : 2.7, dt = 1 / 60;
  let next = 2 + ((t * 8) % gap), n = 0;
  DC.set(w.color);
  while (n < DOTS) {
    const was = b.p, r = stepBullet(b, dt, {});
    while (b.flown >= next && n < DOTS) {
      const f = 1 - clamp((b.flown - next) / (w.speed * dt), 0, 1);
      const q = lerp3(was, b.p, f), z = 0.15 * (1 - n / DOTS) + 0.02;
      dots.setMatrixAt(n, DM.compose(DV.set(...q), DQ, DS.setScalar(z * Math.min(1, next / 6))));
      dots.setColorAt(n++, DC);
      next += gap;
    }
    if (r || b.age > 2.5) break;
  }
  dots.count = n;
  dots.instanceMatrix.needsUpdate = true;
  if (dots.instanceColor) dots.instanceColor.needsUpdate = true;
}

const PV = new THREE.Vector3();
function project(p) {
  PV.set(p[0], p[1], p[2]).applyMatrix4(cam.matrixWorldInverse);
  const front = PV.z < 0;
  PV.applyMatrix4(cam.projectionMatrix);
  return { x: (PV.x * 0.5 + 0.5) * innerWidth, y: (-PV.y * 0.5 + 0.5) * innerHeight, front };
}
let losAt = 0;
function markers(t, king) {
  if (!net.joined || !me.body || !me.alive) return hud.markers([]);
  const check = t > losAt;
  if (check) losAt = t + 0.25;
  const list = [];
  for (const p of players.values()) {
    if (p.id === net.id || !p.alive) continue;
    const d = dist(p.p, me.body.p);
    if (check && d < 200) { const v = sub(p.p, me.camP), l = len(v); p.hidden = !!raycast(me.camP, mul(v, 1 / l), l - p.r - 0.5); }
    const s = project(mad(p.p, p.up, p.r)), m = 34, low = touch.on ? 108 : 120; // keep clear of the guns
    const off = !s.front || s.x < m || s.y < m || s.x > innerWidth - m || s.y > innerHeight - low;
    if (!off && !p.hidden) continue;
    if (p !== king && d > 115) continue; // too far to matter
    let { x, y } = s;
    if (off) {
      let dx = x - innerWidth / 2, dy = y - innerHeight / 2;
      if (!s.front) { dx = -dx; dy = -dy; }
      const k = Math.min((innerWidth / 2 - m) / Math.max(1, Math.abs(dx)), (innerHeight / 2 - (dy > 0 ? low : m)) / Math.max(1, Math.abs(dy)));
      x = innerWidth / 2 + dx * k; y = innerHeight / 2 + dy * k;
    }
    list.push({ x, y, d: Math.round(d), color: p.color, name: p.name, king: p === king });
  }
  list.sort((a, b) => b.king - a.king || a.d - b.d);
  hud.markers([...objectives(), ...list.slice(0, list[0]?.king ? 3 : 2)]);
}
/** The thing you should be running toward (or away from), always on screen. */
function objectives() {
  const out = [], my = players.get(net.id), { bomb, duck } = game.st;
  const put = (p, name, color, lift = 4) => {
    const d = dist(p, me.body.p), n = upAt(nearest(p).pl, p), s = project(mad(p, n, lift)), m = 40, top = touch.on ? 96 : 130, low = touch.on ? 120 : 60;
    const off = !s.front || s.x < m || s.y < m || s.x > innerWidth - m || s.y > innerHeight - low;
    if (!off && d < 12) return;
    let { x, y } = s;
    if (off) {
      let dx = x - innerWidth / 2, dy = y - innerHeight / 2;
      if (!s.front) { dx = -dx; dy = -dy; }
      const k = Math.min((innerWidth / 2 - m) / Math.max(1, Math.abs(dx)), (innerHeight / 2 - (dy > 0 ? low : top)) / Math.max(1, Math.abs(dy)));
      x = innerWidth / 2 + dx * k; y = innerHeight / 2 + dy * k;
    }
    const step = y > innerHeight / 2 ? -36 : 36; // keep labels apart, always moving the same way
    for (let i = 0; i < 4 && out.some((o) => Math.abs(o.x - x) < 110 && Math.abs(o.y - y) < 34); i++) y += step;
    out.push({ x, y, d: Math.round(d), color, name, obj: true });
  };
  if (MODES[game.mode].teams && my) {
    put(MOUTHS[my.team].p, 'Your mouth', TEAMS[my.team].color, 7);
    put(MOUTHS[1 - my.team].p, 'Their mouth', TEAMS[1 - my.team].color, 7);
  }
  if (game.ball) put(game.ball.p, 'Meatball', 0xffb35a);
  for (const [it, name, color] of [[bomb, 'Bomb', 0xff3a2a], [duck, 'Duck', 0xffc933]]) {
    if (!it || it.by === net.id) continue;
    const h = players.get(it.by);
    if (h ? h.alive : it.p) put(h ? h.p : it.p, name, color);
  }
  return out;
}

/** One line about what is going on right now. Returns [text, urgent]. */
function status() {
  const s = game.st, left = (u) => Math.max(0, Math.ceil(u - serverNow())), who = (id) => players.get(id)?.name ?? 'Somebody';
  if (game.phase !== 'play') return ['', false];
  switch (game.mode) {
    case 'bomb': return !s.bomb ? ['Next bomb any moment', false] : s.bomb.by === net.id ? [`GET RID OF IT  ${left(s.bomb.until)}`, true] : [`${who(s.bomb.by)} has the bomb`, false];
    case 'duck': return !s.duck ? ['', false] : s.duck.by === net.id ? ['You have the duck. Run', false] : s.duck.by ? [`${who(s.duck.by)} has the duck`, false] : ['The duck is loose', false];
    case 'mould': {
      if (!s.wave) return ['', false];
      if (serverNow() < s.wave.from) return [players.get(net.id)?.mould ? `You are the mould. Wait ${left(s.wave.from)}` : `Run. The mould wakes in ${left(s.wave.from)}`, true];
      const clean = [...players.values()].filter((p) => !p.mould).length;
      return [players.get(net.id)?.mould ? `Touch them. ${clean} still clean` : `Stay clean for ${left(s.wave.until)}`, false];
    }
    case 'guns': return s.gun ? [`${WEAPONS[s.gun.w].name} for ${left(s.gun.until)}`, false] : ['', false];
    case 'feed': return me.alive && me.mass > 95 ? [`${Math.round(me.mass - 70)}kg ready to feed`, false] : ['Get fatter first', false];
    case 'ball': return game.ball ? ['', false] : ['Meatball incoming', false];
  }
  return game.mode === 'chonk' && game.ends - serverNow() < 30 ? ['Last seconds: hits steal double', true] : ['', false];
}

let last = T(), boardAt = 0, lastSec = -1, slow = 0, fast = 0, menuGuy = null;
function frame() {
  requestAnimationFrame(frame);
  const t = T(), dt = clamp(t - last, 0.0005, 0.1);
  last = t;
  if (stale) applyQuality();

  interpolate(dt);
  if (net.joined && me.body) { if (me.alive) simulateMe(dt); else input.jump = input.slam = input.click = false; }
  placeCamera(dt, t);
  if (net.joined && me.body) setEar(me.alive ? me.body.p : me.camP, norm(cross(camFwd.v, me.camUp)));

  const rankBy = game.mode === 'chonk' ? 'mass' : 'score', { bomb, duck } = game.st;
  let king = null;
  if (game.mode === 'chonk' || game.mode === 'guns') for (const p of players.values()) if (p.alive && (!king || p[rankBy] > king[rankBy])) king = p;
  if (king && game.mode === 'guns' && !king.score) king = null;
  for (const p of players.values()) {
    const a = p.avatar;
    a.update(dt, t, { p: p.p, up: p.up, look: p.look, r: p.id === net.id && me.body ? me.body.r : p.r, flags: p.flags, wep: p.wep, tongue: p.tongue, alive: p.alive && (p.id === net.id || p.buf.length > 0), safe: p.safe, leader: p === king && (p.mass > 115 || game.mode !== 'chonk'), carry: bomb && bomb.by === p.id ? 'bomb' : duck && duck.by === p.id ? 'duck' : null, fuse: bomb ? bomb.until - serverNow() : 9, self: p.id === net.id });
    if (p.alive && p.wep === 7 && p.flags & F.FIRE) {
      const o = slurpTarget(p, p.look, [...players.values()].filter((q) => !mates(game.mode, p, q)));
      const to = muzzle(p.p, p.up, p.look, p.r);
      if (o) fx.suck(o.p, to, o.color);
      else if (Math.random() < 0.5) fx.suck(add(to, add(mul(p.look, 7), [Math.random() * 4 - 2, Math.random() * 4 - 2, Math.random() * 4 - 2])), to, 0xffb6e8);
    }
    if (p.alive && p.flags & F.ROLL && p.flags & F.GROUND && len(p.v) > 12 && Math.random() < dt * 25)
      fx.puff(mad(p.p, p.up, -p.r), 1, { color: 0xe8d8b8, speed: 3, size: 0.2 * p.r, life: 0.4 });
  }
  for (const p of players.values()) if (p.mould && p.alive && Math.random() < dt * 5) fx.puff(p.p, 1, { color: MOULD, speed: 3 + p.r, size: 0.22 * p.r, life: 0.9, grav: -3 });
  if (bomb && game.phase === 'play' && t > game.beepAt) {
    const f = bomb.until - serverNow(), h = players.get(bomb.by);
    game.beepAt = t + clamp(f / 14, 0.09, 0.9);
    if (h && net.joined) sfx.beep(h.id === net.id ? null : h.p, f < 4);
  }
  const my = net.joined && me.alive ? me.body : null;
  setLoops(my && my.roll && my.grounded ? len(my.v) : 0, me.slurping && !!my, t);

  fx.update(dt, t, cam, (b) => { const p = players.get(b.target); return p && p.alive ? p.p : null; });
  food.update(t, t);
  goals.update(dt, t, { ball: game.ball?.p, duck: duck && !duck.by ? duck.p : null, look: my ? my.p : null });
  world?.tick(t, cam);
  aimLine(t);

  // the blob on the menu
  if (!net.joined) {
    if (!menuGuy) { menuGuy = new Chonk(scene, look, false); }
    const R = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion), U = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion), B = new THREE.Vector3(0, 0, 1).applyQuaternion(cam.quaternion);
    const wide = cam.aspect > 1;
    const q = cam.position.clone().addScaledVector(B, -7).addScaledVector(R, wide ? 2.2 : 1).addScaledVector(U, -0.9);
    const a = Math.sin(t * 0.7) * 0.7, l = B.clone().multiplyScalar(Math.cos(a)).addScaledVector(R, Math.sin(a) - 0.35);
    menuGuy.last = null; menuGuy.vel.set(0, 0, 0);
    menuGuy.update(dt, t, { p: q.toArray(), up: U.toArray(), look: l.normalize().toArray(), r: 1.25, flags: F.GROUND, wep: Math.floor(t / 2.2) % WEAPONS.length, alive: true });
  } else if (menuGuy) { menuGuy.dispose(); menuGuy = null; }

  // ---- hud ----
  const left = game.ends - serverNow(), sec = hud.clock(left, game.phase, game.mode);
  const [say, hot] = status(); hud.status(say || (game.phase === 'play' ? MODES[game.mode].goal : ''), hot);
  hud.teams(game.st.teams);
  if (sec !== lastSec) { if (net.joined && game.phase === 'play' && sec <= 10 && sec > 0) sfx.tick(); lastSec = sec; }
  if (t > boardAt) {
    boardAt = t + 0.2;
    hud.board([...players.values()].map((p) => ({ id: p.id, name: p.name, color: p.color, val: rankBy === 'mass' ? (p.alive ? p.mass : 0) : p.score, alive: p.alive, kills: p.kills, bot: p.bot, ping: p.ping })).sort((a, b) => b.val - a.val || b.kills - a.kills), net.id, keys.has('tab'), game.mode);
  }
  if (net.joined) {
    hud.mass(me.alive ? me.mass : 0, dt);
    hud.cooldowns((k) => { const i = forced() >= 0 ? forced() : me.guns[k]; return WEAPONS[i].rate < 300 ? 0 : clamp(1 - ((t - (me.lastFire[i] ?? -99)) * 1000) / WEAPONS[i].rate, 0, 1); }, me.slot);
    tips(t);
    me.hurt = Math.max(0, (me.hurt || 0) - dt * 1.8);
    hud.warn(clamp(me.hurt * 0.8 + (me.alive && me.mass < 48 ? 0.25 + Math.sin(t * 7) * 0.12 : 0), 0, 1));
  }
  hud.updateFloats(dt, project);
  markers(t, king);

  if (quality > 0) composer.render(); else renderer.render(scene, cam);

  // automatic graphics: step down if the machine is struggling
  if (opts.gfx === 'auto' && net.joined && !document.hidden) {
    if (dt > 1 / 42) slow += dt; else fast += dt;
    if (slow + fast > 4) { if (slow > fast && quality > 0) setQuality(quality - 1); slow = fast = 0; }
  }
}

// ================================================================ first time
// One hint at a time, each gone once you have done it. Never shown again after that.
const done = { at: 0, i: 0, over: store('tips', false) };
const TIPS = [
  [() => touch.on ? 'Left thumb: walk' : 'W A S D to walk', () => touch.on ? thumb.walked : keys.size > 0],
  [() => touch.on ? (aids.now.shoot && opts.auto ? 'Point at someone. It shoots by itself' : 'Big button: shoot') : 'Click to shoot', () => me.seq > 2 || me.slurping],
  [() => touch.on ? 'Jump again in the air. A third time belly flops' : 'Space to jump. Again in the air. A third time belly flops', () => me.body && !me.body.grounded && me.body.jumps === 0],
  [() => touch.on ? 'Hold Tongue to swing from things' : 'Hold right click to swing by your tongue', () => !!me.body?.tongue || me.lickAt > 0],
];
function tips(t) {
  if (done.over || !me.alive || game.phase !== 'play') return;
  const [text, did] = TIPS[done.i];
  done.at ||= t;
  if (t - done.at < 4.5) return; // let the game's own title have the first word
  hud.tip(text());
  if ((t - done.at > 6.5 && did()) || t - done.at > 14) { done.at = t - 4.2; hud.tip(''); if (++done.i >= TIPS.length) { done.over = true; save('tips', true); } }
}

// ================================================================ menu
function enterGame() {
  document.body.classList.remove('menu');
  pickSlot(me.slot, true);
  me.hurt = 0;
  if (!locked()) $('#pause').hidden = false;
}
// phones start in the middle and step down by themselves if they struggle
const startQuality = () => (opts.gfx === 'auto' ? (touch.on ? 1 : 2) : +opts.gfx);
const joinNow = (ws = net.ws) => { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'join', name: look.name, color: look.color, hat: look.hat, key: net.key, aids: net.again ? aids.now : aids.mine })); };
function choices(box, list, key, make) {
  const bs = list.map((v) => {
    const b = make(v);
    b.type = 'button';
    b.setAttribute('aria-pressed', look[key] === v);
    b.onclick = () => {
      look[key] = v; save(key, v);
      bs.forEach((x, i) => x.setAttribute('aria-pressed', list[i] === v));
      if (menuGuy) { menuGuy.dispose(); menuGuy = null; }
    };
    return b;
  });
  box.append(...bs);
}
const HATNAME = { none: 'No hat', cone: 'Cone', propeller: 'Propeller', chef: 'Chef', horns: 'Horns', tophat: 'Top hat', duck: 'Duck', cactus: 'Cactus' };
const COLNAME = ['Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Blue', 'Purple', 'Pink', 'Cream', 'Brown'];
choices($('#colors'), COLORS, 'color', (c) => { const b = document.createElement('button'); b.style.background = hex(c); b.ariaLabel = COLNAME[COLORS.indexOf(c)]; return b; });
choices($('#hats'), HATS, 'hat', (h) => { const b = document.createElement('button'); const i = new Image(); i.src = pics.hats[HATS.indexOf(h)]; i.alt = ''; b.ariaLabel = b.title = HATNAME[h]; b.append(i); return b; });
$('#name').value = look.name;
$('#join').onsubmit = (e) => {
  e.preventDefault();
  look.name = $('#name').value.trim(); save('name', look.name);
  initAudio();
  $('#play').blur();
  grab();
  joinNow();
};
$('#resume').onclick = () => { initAudio(); grab(); };
$('#sens').value = opts.sens; $('#sens').oninput = (e) => { opts.sens = +e.target.value; save('sens', opts.sens); };
$('#vol').value = opts.vol; $('#vol').oninput = (e) => { opts.vol = +e.target.value; save('vol', opts.vol); setVolume(opts.vol); };
setVolume(opts.vol);
$('#gfx').value = opts.gfx; $('#gfx').onchange = (e) => { opts.gfx = e.target.value; save('gfx', opts.gfx); setQuality(startQuality()); };
$('#auto').checked = opts.auto; $('#auto').onchange = (e) => { opts.auto = e.target.checked; save('shoots', opts.auto); };
$('#steer').checked = opts.steer; $('#steer').onchange = (e) => { opts.steer = e.target.checked; save('steer', opts.steer); };
const setSize = () => $('#pad').style.setProperty('--k', opts.size);
$('#size').value = opts.size; $('#size').oninput = (e) => { opts.size = +e.target.value; save('size', opts.size); setSize(); };
setSize();
$('#fill').oninput = (e) => { $('#filln').textContent = e.target.value; };
$('#fill').onchange = (e) => send({ t: 'fill', n: +e.target.value });
// what to play next: pictures, not words
for (const [box, key, list, pic] of [['#modes', 'mode', MODES, modePic], ['#maps', 'map', MAPS, mapPic]]) for (const k in list) {
  const b = tile(pic(k), list[k].name);
  b.dataset.k = k;
  b.onclick = () => { wish[key] = k; showWish(); };
  $(box).append(b);
}
$('#start').onclick = () => { send({ t: 'game', ...wish }); initAudio(); grab(); };
hud.onVote = vote;
function syncFill() { $('#fill').value = game.fill; $('#filln').textContent = game.fill; }
// ---- inviting people ----
// "localhost" means nothing to anybody else: invite people with this computer's network address
let base = location.origin;
const invite = () => `${base}/${room ? `?room=${encodeURIComponent(room)}` : ''}`;
async function showInvite() {
  $('#invite code').textContent = invite().replace(/^https?:\/\//, '').replace(/\/$/, '');
  $('#invite').hidden = touch.on;
  if (touch.on) return;
  const { default: qrcode } = await import('/qr/qrcode.mjs');
  const q = qrcode(0, 'M');
  q.addData(invite()); q.make();
  $('#invite img').src = q.createDataURL(6, 12);
}
const any = (l) => l[Math.floor(Math.random() * l.length)];
/** From the menu this makes a private room first. Once you are playing, friends join the game you are in. */
async function share(b) {
  if (!net.joined && !room) {
    room = `${any(['fat', 'round', 'sticky', 'wobbly', 'sweaty', 'hungry', 'greasy', 'angry'])}-${any(['moon', 'donut', 'duck', 'burp', 'toast', 'bean', 'pickle', 'potato'])}-${100 + Math.floor(Math.random() * 900)}`;
    history.replaceState(null, '', `?room=${room}`);
    net.ws.onclose = null; net.ws.close(); connect();
  }
  showInvite();
  const say = (t) => { b.textContent = t; setTimeout(() => { b.textContent = 'Invite friends'; }, 2500); };
  const data = { title: 'Blobs in Space', text: 'Get in, I need someone to shoot', url: invite() };
  if (touch.on && navigator.share) { try { await navigator.share(data); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(invite()); say('Link copied. Send it'); } catch { prompt('Send this link', invite()); }
}
for (const id of ['#friends', '#invite2']) $(id).onclick = (e) => share(e.currentTarget);
showInvite();
if (['localhost', '127.0.0.1'].includes(location.hostname))
  fetch('/net.json').then((r) => r.json()).then(({ ips }) => {
    if (!ips.length) return;
    const use = (ip) => { base = `http://${ip}:${location.port || 80}`; showInvite(); [...$('#nets').children].forEach((x) => x.setAttribute('aria-pressed', x.textContent === ip)); };
    if (ips.length > 1) ips.forEach((ip) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = ip; b.onclick = () => use(ip);
      $('#nets').append(b);
    });
    use(ips[0]);
  }).catch(() => {});

setQuality(startQuality());
connect();
frame();
if (window.__test) window.__game = { me, players, game, net, fx, food, keys, input, opts, turn, pickSlot, connect, trade, setRoll, tips: done, cam, renderer, goals, send, scene, setWorld, setQuality, onEvent, tongueOn, tongueOff, get quality() { return quality; } };
