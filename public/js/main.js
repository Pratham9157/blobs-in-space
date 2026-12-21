import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { add, sub, mul, mad, dot, cross, len, dist, norm, clamp, smooth, reject, lerp3, rotAxis } from '/shared/vec.js';
import { MAPS, MAP, PLANETS, PADS, useWorld, nearest, upAt, raycast } from '/shared/world.js';
import { newBody, stepPlayer, stepBullet, expandShot, solveAim, muzzle, radiusOf, fartPush, fartWait } from '/shared/physics.js';
import { WEAPONS, SWITCH, SPAWN_SAFE, HATS, COLORS } from '/shared/weapons.js';
import { F, packState, unpackSnap } from '/shared/proto.js';
import { buildWorld, FoodField } from './scenery.js';
import { Chonk, icons } from './chonk.js';
import { Fx } from './fx.js';
import { Hud, hex, tile, mapPic } from './hud.js';
import { stick, thumb, touch, haptic, immersive, initTouch, arrange, placeButtons } from './touch.js';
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
const food = new FoodField(scene);
const fx = new Fx(scene);
const look = { name: store('name', ''), color: store('color', COLORS[Math.floor(Math.random() * COLORS.length)]), hat: store('hat', HATS[1 + Math.floor(Math.random() * (HATS.length - 1))]) };
const pics = icons(look.color);
const hud = new Hud(pics.guns, (i) => setGun(i));

// the bent aiming line
const DOTS = 30;
const dots = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.6, depthWrite: false }), DOTS);
dots.frustumCulled = false; dots.count = 0;
scene.add(dots);

// ================================================================ state
const net = { ws: null, next: null, offset: null, id: 0, joined: false, inst: null, key: null, again: false, lostAt: 0, strays: 0 };
const game = { phase: 'lobby', ends: 0, results: null, options: [], lobby: { list: [], startAt: 0 }, fill: 6, map: 'meadow' };
const players = new Map();
const me = {
  alive: false, body: null, pitch: -0.12, epoch: 0, wep: 0, readyAt: 0, wait: 1, fartAt: 0, fartWait: 6, seq: 0, mass: 100, sentAt: 0, killer: 0, deadAt: 0,
  shake: 0, fov: 78, camD: 6, camP: null, camUp: [0, 1, 0],
};
const keys = new Set();
const input = { fire: false, jump: false };
const opts = { sensT: store('sensT', 1), sensM: store('sensM', 1), vol: store('vol', 0.6), gfx: store('gfx', 'auto'), steer: store('steer', true), size: store('size', 1), alpha: store('alpha', 0.8), shake: store('shake', false), flick: store('flick', false), fireAim: store('fireAim', 1.6) };
const T = () => performance.now() / 1000;
const serverNow = () => T() + (net.offset ?? 0);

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
  p = { ...m, buf: [], p: [0, 900, 0], v: [0, 0, 0], up: [0, 1, 0], look: [1, 0, 0], mass: 100, r: 1, flags: F.DEAD, alive: false, safe: false, ping: 0 };
  p.avatar = new Chonk(scene, m, m.id !== net.id);
  players.set(m.id, p);
  return p;
}
function drop(id) { const p = players.get(id); if (p) { p.avatar.dispose(); players.delete(id); } }

// ---- how much phones are helped: the host decides, and only before a game starts ----
const aids = { host: 0, now: { aim: true }, next: { aim: true }, mine: { aim: store('aids', { aim: true }).aim !== false } };
const helped = (k) => touch.on && aids.now[k];
function showAids() {
  const host = net.joined && aids.host === net.id, empty = ![...players.values()].some((p) => !p.bot);
  const name = players.get(aids.host)?.name ?? 'the host', late = aids.next.aim !== aids.now.aim;
  $('#endmatch').hidden = !host || game.phase !== 'play';
  showPeople();
  $('#fill').disabled = !host; $('#fillwho').textContent = host ? '' : `${name} decides`;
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

// ---- between matches: pick a map, then ready ----
const lobbyView = () => ({ ...game.lobby, results: game.results, options: game.options, me: net.id, host: aids.host, who: (id) => players.get(id) });
function showLobby() { if (net.joined) hud.lobby(game.phase === 'lobby' ? lobbyView() : null); showPeople(); }
/** The pause menu's list of who is here, with Kick buttons for the host. */
function showPeople() {
  if (!net.joined) return;
  const list = [...players.values()].filter((p) => !p.bot).map((p) => game.lobby.list.find((x) => x.id === p.id) ?? { id: p.id, pick: -1, ready: false });
  $('#who').replaceChildren(hud.people(list, lobbyView(), game.phase === 'lobby'));
}
function setReady(on) { if (game.phase === 'lobby') { send({ t: 'ready', on }); sfx.pick(); } }
hud.onReady = setReady;
hud.onKick = (id) => send({ t: 'kick', id });
// a stable id for this browser, so somebody the host kicked cannot simply walk back in
const cid = store('cid', null) || (() => { const c = Math.random().toString(36).slice(2) + Date.now().toString(36); save('cid', c); return c; })();

// ================================================================ network
let room = (new URLSearchParams(location.search).get('room') || '').slice(0, 20);
// your seat in this room, kept by this tab: reload the page and you walk back into it (still the host, same score)
const seat = { get: () => { try { return sessionStorage.getItem('chonk.seat.' + room); } catch { return null; } }, set: (k) => { try { k ? sessionStorage.setItem('chonk.seat.' + room, k) : sessionStorage.removeItem('chonk.seat.' + room); } catch { /* private mode */ } } };
net.key = seat.get();

/** Open a line to the server. Some hosts hang up every few minutes, so with `swap` we dial a second
 *  line while the first still works, and change over without the player noticing. */
function connect(swap = false) {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/ws?room=${encodeURIComponent(room)}&hop=${net.hops || 0}`);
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
          joinNow(ws);
          return;
        }
      } else if (swap) { net.ws = ws; net.next = null; swap = false; if (m.ttl) setTimeout(() => { if (net.ws === ws && net.joined) connect(true); }, (m.ttl - 60) * 1000); }
      live = true;
      onEvent(m);
      ready();
      return;
    }
    if (m.t === 'full') { onEvent(m); return; }
    if (m.t === 'elsewhere') { ws.elsewhere = true; return; }
    if (m.t === 'kicked') { ws.kicked = true; kicked(); return; } // the room is in another copy of the server: dial again
    if (!live || net.ws !== ws) return;
    if (Array.isArray(m)) m.forEach(onEvent); else onEvent(m);
  };
  ws.onclose = () => {
    if (ws.kicked) return;
    if (ws.elsewhere) { redial(ws, swap); return; }
    if (net.next === ws) { net.next = null; if (net.ws.readyState > 1) lost(); else setTimeout(() => { if (net.joined && !net.next && net.ws.readyState === 1) connect(true); }, 2500); return; }
    if (net.ws === ws && !net.next) lost();
  };
}
/** Each dial reaches a random copy of the server, so the right one is usually a try or two away. */
function redial(ws, swap) {
  net.hops = (net.hops || 0) + 1;
  const wait = Math.min(1500, 60 + net.hops * 40) * (0.6 + Math.random() * 0.8);
  if (net.hops > 4 && !net.joined) $('#status').textContent = 'Finding your friends\u2019 game';
  if (swap || net.next === ws) { net.next = null; setTimeout(() => { if (net.joined && !net.next && net.ws.readyState === 1) connect(true); }, wait); return; }
  if (net.ws !== ws) return;
  if (net.joined) { lost(); return; } // moved to another copy mid-game: the usual "hang on"
  setTimeout(connect, wait);
}
function ready() { net.hops = 0; $('#play').disabled = false; $('#play').textContent = 'Play'; $('#status').textContent = net.note || ''; }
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
/** The host removed us. Back to the menu, and into the public room instead. */
function kicked() {
  const was = net.joined;
  net.next?.close();
  if (was) toMenu();
  seat.set(null); room = ''; history.replaceState(null, '', '/'); net.key = null; net.again = false;
  net.note = 'The host removed you from that room.'; $('#status').textContent = net.note;
  setTimeout(() => connect(), 500);
}
function toMenu() {
  net.joined = false; net.id = 0; net.offset = null; net.lostAt = 0;
  for (const id of [...players.keys()]) drop(id);
  document.body.classList.add('menu');
  document.exitPointerLock?.();
  $('#pause').hidden = true;
  hud.lobby(null); hud.dead(null);
  $('#status').textContent = 'Lost the server. Trying again.';
}
const send = (m) => { if (net.ws.readyState === 1) net.ws.send(JSON.stringify(m)); };

function onSnap({ time, list }) {
  const est = time - T();
  net.offset = net.offset === null || est > net.offset || est < net.offset - 1 ? est : net.offset + (est - net.offset) * 0.02;
  for (const e of list) {
    const p = players.get(e.id);
    if (!p) continue;
    const alive = !(e.flags & F.DEAD);
    if (alive && !p.alive) p.buf.length = 0;
    p.alive = alive; p.safe = !!(e.flags & F.SAFE); p.mass = e.mass; p.ping = e.ping; p.r = radiusOf(e.mass);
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
  me.body.r = radiusOf(me.mass);
  if (old) { const f = reject(old.f, up); if (len(f) > 0.2) me.body.f = norm(f); }
  me.camP = null; me.camUp = up;
}

/** Everything that changes when a different game starts (or we walk in on one). */
function setGame(e) {
  Object.assign(game, { map: e.map, ends: e.ends });
  setWorld(e.map);
  e.players.forEach(meta);
  $('#now img').src = mapPic(e.map); $('#now b').textContent = MAPS[e.map].name; $('#now span').textContent = 'Most pops wins';
  setAids(e.aids);
}
function intro() { hud.intro(MAPS[game.map].name, 'Most pops in 4 minutes wins.'); }

function onEvent(e) {
  const mine = net.joined && e.id === net.id;
  switch (e.t) {
    case 'init': {
      const same = net.joined && e.id === net.id && e.inst === net.inst, smooth = same && !net.lostAt;
      if (!same) for (const id of [...players.keys()]) drop(id);
      if (e.id) { net.id = e.id; net.joined = true; net.key = e.key; seat.set(e.key); net.lostAt = 0; net.again = false; }
      net.inst = e.inst;
      for (const id of [...players.keys()]) if (!e.players.some((p) => p.id === id)) drop(id);
      setGame(e);
      food.set(e.food);
      Object.assign(game, { phase: e.phase, fill: e.fill, results: e.results, options: e.options, lobby: e.lobby });
      net.offset = e.now - T();
      syncFill();
      if (e.spawn && !smooth) {
        // our own avatar was built before we knew it was ours
        drop(e.id); meta(e.players.find((p) => p.id === e.id));
        me.mass = 100; me.epoch = e.spawn.e; me.alive = e.spawn.alive;
        resetBody(e.spawn.p, e.spawn.v);
        if (!me.alive) { me.deadP = e.spawn.p; me.deadAt = T(); me.killer = 0; }
        hud.dead(null);
        if (!same) enterGame();
        if (e.phase === 'lobby') showLobby(); else { hud.lobby(null); if (!same) intro(); }
      }
      break;
    }
    case 'full': net.again = false; $('#status').textContent = `Full: ${e.max} players are in. Invite friends starts a new room.`; $('#play').disabled = false; break;
    case 'join': { const isNew = !players.has(e.id); meta(e); if (isNew && !e.bot) hud.say([players.get(e.id), ' rolled in'], false); showAids(); showLobby(); break; }
    case 'leave': { const p = players.get(e.id); if (p && !p.bot) hud.say([p, ' rolled away'], false); drop(e.id); showAids(); showLobby(); break; }
    case 'round':
      game.phase = 'play'; game.results = null;
      setGame(e);
      if (net.joined) intro();
      food.set(e.food); fx.clear(); hud.lobby(null); sfx.event(); showAids();
      if (net.joined && !touch.on && !locked()) $('#pause').hidden = false; // one click puts the mouse back in the game
      break;
    case 'end':
      Object.assign(game, { phase: 'lobby', results: e.results, options: e.options, lobby: e.lobby });
      fx.clear(); hud.dead(null); $('#pause').hidden = true; input.fire = false; keys.clear();
      document.exitPointerLock?.(); // buttons to press now
      showLobby(); showAids(); if (net.joined) sfx.end();
      break;
    case 'lobby': game.lobby = e; showLobby(); break;
    case 'meta': meta(e); break;
    case 'score': { const p = players.get(e.id); if (p) p.score = p.kills = e.s; break; }
    case 'aids': {
      const was = aids.host;
      setAids({ host: e.host, now: e.now, next: e.next });
      if (net.joined && was && was !== e.host && e.host === net.id) hud.say(['You are the host now'], true);
      break;
    }
    case 'chose': { const p = players.get(e.id); if (p) hud.say([p, ` picked ${MAPS[e.map].name}`], mine); break; }
    case 'tp': {
      const p = players.get(e.id);
      if (!p) break;
      p.buf.length = 0; p.avatar.last = null;
      if (e.why === 'spawn') fx.puff(e.p, 18, { color: p.color, speed: 9, size: 0.25 });
      if (!mine) break;
      me.epoch = e.e; me.alive = true;
      resetBody(e.p, e.v);
      // fresh off the spawn: nobody can hurt you, and you cannot shoot yet (the reload ring counts it down)
      if (e.why === 'spawn') { me.readyAt = Math.max(me.readyAt, T() + SPAWN_SAFE); me.wait = SPAWN_SAFE; }
      hud.dead(null);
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
    case 'imp': if (me.body && me.alive) shove(e.v); break;
    case 'fart': { // somebody else's; our own was heard the moment we did it
      const p = players.get(e.id);
      if (p && !mine && p.alive) { farted(p.p, p.look, p.r); p.avatar.bump(6); }
      break;
    }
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
        hud.float(mad(v.p, v.up, v.r + 0.6), `${Math.max(1, Math.round(e.a))}kg`, e.a > 25 ? '#ffc933' : '#fff4dc', `h${e.v}`, e.a);
      }
      if (e.v === net.id) { me.hurt = Math.min(1, (me.hurt || 0) + 0.25 + e.a / 60); me.shake = Math.max(me.shake, 0.15 + e.a / 120); sfx.ouch(v.r); haptic(25); }
      break;
    }
    case 'pop': {
      const v = players.get(e.v), by = players.get(e.by);
      if (!v) break;
      v.alive = false;

      fx.puff(e.p, 50, { color: v.color, speed: 15, size: 0.2 + v.r * 0.14, life: 1.1 });
      fx.ring(e.p, upAt(nearest(e.p).pl, e.p), 4 + v.r * 2, v.color);
      sfx.pop(e.p, v.r);
      hud.pop(v, by, e, net.id);
      if (e.by === net.id && by !== v) { haptic([30, 40, 60]); sfx.kill(); me.shake = Math.max(me.shake, 0.3); }
      if (e.v === net.id) {
        me.alive = false; me.killer = by && by !== v ? by.id : 0; me.deadAt = T(); me.deadP = e.p;
        hud.dead(['Popped', 'Splat', 'Deflated', 'Burst'][Math.floor(Math.random() * 4)], by && by !== v ? `${by.name} is wearing you now.` : e.k === 'lava' ? 'The lava got you.' : e.k === 'hole' ? 'Down the drain.' : 'You did this to yourself.');
      }
      break;
    }
    case 'drain'
: { const p = players.get(e.id); if (p) { hud.say([p, ' went down the drain'], mine); if (mine) me.shake = 1; } break; }
    case 'fill': game.fill = e.n; syncFill(); break;
  }
}

function shove(v) {
  const b = me.body;
  b.v = add(b.v, v);
  if (dot(v, b.up) > 2) { b.grounded = false; b.air = Math.max(b.air, 0.1); }
}

// ================================================================ input
const KEYMAP = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r' };
addEventListener('keydown', (e) => {
  if (!net.joined || e.target.tagName === 'INPUT' || !$('#pause').hidden) return;
  if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  if (e.code === 'Tab') keys.add('tab');
  if (e.repeat) return;
  if (KEYMAP[e.code]) keys.add(KEYMAP[e.code]);
  if (e.code === 'Space') input.jump = true;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') fart();
  if (e.code === 'KeyQ') setGun((me.wep + 1) % WEAPONS.length);
  const n = /^Digit(\d)$/.exec(e.code);
  if (n) { if (game.phase === 'lobby') vote(+n[1] - 1); else setGun(+n[1] - 1); }
  if (e.code === 'KeyR' && game.phase === 'lobby') { const mine = game.lobby.list.find((x) => x.id === net.id); if (mine) setReady(!mine.ready); } // no pick yet? the server says no; it reads messages in order, so 1 then R works
});
addEventListener('keyup', (e) => {
  if (KEYMAP[e.code]) keys.delete(KEYMAP[e.code]);
  if (e.code === 'Tab') keys.delete('tab');
});
addEventListener('blur', () => { keys.clear(); input.fire = false; });
addEventListener('contextmenu', (e) => { if (net.joined) e.preventDefault(); });
renderer.domElement.addEventListener('mousedown', (e) => {
  if (!net.joined) return;
  if (touch.on) return;
  if (!locked()) { grab(); return; }
  if (e.button === 0) input.fire = input.click = true;
  if (e.button === 2) fart();
});
addEventListener('mouseup', (e) => { if (e.button === 0) input.fire = false; });
addEventListener('mousemove', (e) => {
  if (touch.on || !locked() || !me.body) return;
  // Chrome occasionally reports one absurd jump after locking; ignore it
  if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
  turn(-e.movementX * 0.0018 * opts.sensM, -e.movementY * 0.0018 * opts.sensM);
});

addEventListener('wheel', (e) => { if (locked() && net.joined && game.phase === 'play') setGun((me.wep + (e.deltaY > 0 ? 1 : WEAPONS.length - 1)) % WEAPONS.length); }, { passive: true });
/** Take another gun out. It needs a moment before it fires, so switching never beats a reload. */
function setGun(i, quiet) {
  if (!WEAPONS[i] || (i === me.wep && !quiet)) return;
  if (!quiet) { const now = T(); if (me.readyAt < now + SWITCH) { me.readyAt = now + SWITCH; me.wait = SWITCH; } sfx.pick(); }
  me.wep = i;
  hud.weapon(i);
}
/** The fart jetpack: a shove the way you are looking. It recharges, slower for big blobs. */
function fart() {
  const b = me.body, now = T();
  if (!b || !me.alive || game.phase !== 'play' || !locked() || now < me.fartAt || b.launch > 0) return; // not mid-flight from a pad: it would throw you off course
  const d = lookDir();
  fartPush(b, d);
  b.ev.length = 0;
  me.fartWait = fartWait(me.mass); me.fartAt = now + me.fartWait;
  send({ t: 'fart' });
  farted(b.p, d, b.r, true);
  players.get(net.id)?.avatar.bump(6);
  haptic(30);
}
/** The cloud and the noise, for anyone's fart. */
function farted(p, d, r, mine) {
  fx.puff(mad(p, d, -r * 1.1), 18, { color: 0xa8d860, dir: mul(d, -1), spread: 0.6, speed: 7, size: 0.34 * r, life: 0.9, grav: 0 });
  sfx.fart(mine ? null : p, r);
}
function turn(yaw, pitch) {
  me.body.f = rotAxis(me.body.f, me.body.up, yaw);
  me.pitch = clamp(me.pitch + pitch, -1.45, 1.45);
}
function vote(i) { if (game.phase === 'lobby' && game.options[i]) { send({ t: 'vote', i }); sfx.pick(); } }
function grab() {
  if (touch.on) { $('#pause').hidden = true; immersive(); return; }
  const p = renderer.domElement.requestPointerLock?.(); p?.catch?.(() => {});
}
document.addEventListener('pointerlockchange', () => {
  if (!net.joined || touch.on) return;
  if (game.phase !== 'lobby' || locked()) $('#pause').hidden = locked(); // the lobby has its own buttons
  if (!locked()) { keys.clear(); input.fire = false; }
});

const letGo = initTouch({
  look: (dx, dy, from) => { const k = opts.sensT * (from === 'fire' ? opts.fireAim : 1) * (me.aimWho && aids.now.aim ? 0.75 : 1); if (me.body && net.joined) turn(-dx * 0.0058 * k, -dy * 0.0048 * k); },
  press(a) {
    if (!net.joined) return;
    if (a === 'fire') input.fire = input.click = true;
    if (a === 'jump') input.jump = true;
    if (a === 'fart') fart();
    if (a.startsWith('gun')) setGun(+a.slice(3));
  },
  release(a) {
    if (a === 'fire') input.fire = false;
  },
  pause() { letGo(); $('#pause').hidden = false; },
});
$('#board').addEventListener('pointerdown', () => { if (touch.on) keys.has('tab') ? keys.delete('tab') : keys.add('tab'); });
let hideAt;
document.addEventListener('visibilitychange', () => {
  clearTimeout(hideAt);
  if (document.hidden) {
    letGo(); keys.clear(); input.fire = false;
    hideAt = setTimeout(() => { net.next?.close(); net.ws.close(); }, 120000); // forgotten tabs should not hold a seat
  } else if (net.asleep) { net.asleep = false; connect(); }
});

// Thumbs are clumsy: lean the view toward whoever is nearly under the crosshair, more so while the
// aiming thumb rests. With nobody around, a resting thumb means "look where I am walking".
function aimAssist(dt) {
  if (!touch.on || !me.alive || !me.camP) return;
  const b = me.body, d = lookDir(), rest = T() - thumb.at > 0.3;
  let best = null, bs = rest ? 0.34 : 0.16;
  if (aids.now.aim) for (const p of targets()) {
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
  } else if (rest && opts.steer && (stick.x || stick.z)) {
    turn(-stick.x * 1.5 * dt, (-0.12 - me.pitch) * Math.min(1, dt * 1.2));
  }
}


// ================================================================ aiming & shooting
const lookDir = () => norm(add(mul(me.body.f, Math.cos(me.pitch)), mul(me.body.up, Math.sin(me.pitch))));

/** Everybody else who is still in one piece. */
const targets = () => [...players.values()].filter((p) => p.id !== net.id && p.alive);
function aimRay(max = 240) {
  const b = me.body, d = lookDir(), o = me.camP || b.p;
  const skip = Math.max(0, dot(sub(b.p, o), d));
  const start = mad(o, d, skip);
  const hit = raycast(start, d, max);
  let best = hit ? hit.t : max, who = null;
  for (const p of targets()) {
    const v = sub(p.p, start), t = dot(v, d);
    if (t < 0 || t > best + p.r) continue;
    if (len(mad(v, d, -t)) < p.r * 1.12 + 0.15 + t * (helped('aim') ? 0.03 : 0.006)) { best = Math.max(0.5, t - p.r * 0.4); who = p; }
  }
  const p = who ? lerp3(mad(start, d, best), who.p, 0.5) : mad(start, d, best);
  return { p, d, who, hit: !!hit, pl: hit?.pl, gap: dist(p, b.p) };
}

function computeShot() {
  const b = me.body, d = lookDir(), o = muzzle(b.p, b.up, d, b.r), a = aimRay();
  me.aimWho = a.who;
  if (WEAPONS[me.wep].straight) return { o, d: a.gap < 4 && !a.who ? d : norm(sub(a.p, o)), h: 0, s: 1 }; // dead straight at whatever is under the crosshair
  const n = upAt(PLANETS[b.pl], o), e = Math.asin(clamp(dot(d, n), -1, 1)), flat = norm(reject(d, n));
  // a planet behind the horizon must not steal a level shot: that one is meant to orbit
  // (and inside the hollow planet every view ends in a wall, so there a level view means orbit too)
  const backdrop = a.hit && !a.who && b.alt < 20 && (a.pl.i !== b.pl ? e < 0.2 : PLANETS[b.pl].shape === 'hollow' && Math.abs(e) < 0.16 && a.gap > 16);
  if (a.who || (a.hit && !backdrop)) {
    let p = a.p;
    // skim the ground at chest height instead of burying distant shots
    if (!a.who && a.gap > 12) p = mad(p, upAt(a.pl, p), 1.2);
    if (a.gap < 4 && !a.who) return { o, d, h: 0.2, s: 1 };
    return { o, ...solveAim(o, p, 0) };
  }
  // Open sky. Near the horizon means "orbit"; well above it means "straight at the stars".
  if (b.alt > 20) return { o, d: norm(sub(a.p, o)), h: 0.4, s: 1 };
  if (e > 0.34) return { o, d: norm(sub(a.p, o)), h: 0.6, s: 1 };
  const el = e < 0.1 ? 0 : ((e - 0.1) / 0.24) * 0.34;
  return { o, d: norm(add(mul(flat, Math.cos(el)), mul(n, Math.sin(el)))), h: 0, s: 0 };
}
function tryFire() {
  const b = me.body, w = WEAPONS[me.wep], now = T();
  if (!me.alive || game.phase !== 'play') { input.click = false; return; }
  if (!(input.fire || input.click)) return;
  if (now < me.readyAt) return;
  input.click = false;
  me.readyAt = now + w.rate / 1000; me.wait = w.rate / 1000;
  const s = computeShot(), c = ++me.seq, seed = (Math.random() * 4e9) >>> 0;
  const msg = { t: 'f', w: me.wep, o: s.o.map((x) => +x.toFixed(2)), d: s.d, h: +s.h.toFixed(3), s: s.s ? 1 : 0, seed, c };
  send(msg);
  for (const [i, q] of expandShot({ ...msg, d: norm(s.d), id: 0, own: net.id }).entries()) { q.id = `c${c}:${i}`; fx.addBullet(q); }
  const p = players.get(net.id);
  p.avatar.kick = 1;
  sfx.shot(me.wep, null, b.r);
  fx.puff(s.o, 3, { color: w.color, speed: 5, size: 0.12, life: 0.15, glow: 2, grav: 0 });
  const kick = mul(s.d, -w.recoil / Math.pow(b.r, 0.4)), upk = dot(kick, b.up);
  b.v = add(b.v, b.grounded && upk < 3 ? reject(kick, b.up) : kick);
  if (upk > 4) { b.v = mad(b.v, b.up, -Math.min(0, dot(b.v, b.up)) * 0.6); b.grounded = false; b.air = Math.max(b.air, 0.1); }
}

// ================================================================ per-frame
function simulateMe(dt) {
  const b = me.body, p = players.get(net.id);
  const goal = radiusOf(me.mass);
  b.r += (goal - b.r) * Math.min(1, dt * 8);
  const on = me.alive && locked() && game.phase === 'play';
  const inp = {
    x: on && touch.on ? stick.x : on ? (keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0) : 0, z: on && touch.on ? stick.z : on ? (keys.has('f') ? 1 : 0) - (keys.has('b') ? 1 : 0) : 0,
    jump: on && input.jump,
  };
  input.jump = false;
  if (on) aimAssist(dt);
  const n = Math.max(1, Math.ceil(dt / (1 / 60)));
  const held = lookDir(); // in the air "up" swings toward the next planet: keep the aim where it was
  for (let i = 0; i < n; i++) {
    stepPlayer(b, inp, dt / n);
    inp.jump = false;
    for (const ev of b.ev) {
      if (ev === 'jump') { sfx.jump(null, b.r); p.avatar.bump(5); }
      if (ev === 'puff') { sfx.puff(null, b.r); fx.puff(mad(b.p, b.up, -b.r), 8, { color: 0xffffff, speed: 5, size: 0.22, life: 0.35 }); p.avatar.bump(4); }
      if (ev === 'land') { sfx.land(null, b.r); p.avatar.bump(-7); fx.puff(mad(b.p, b.up, -b.r), 5, { color: 0xe8d8b8, speed: 4, size: 0.16, life: 0.35 }); }
      if (ev === 'boing') { sfx.boing(null, b.r); p.avatar.bump(-8); }
      if (ev === 'launch') { sfx.launch(null); p.avatar.bump(9); }
    }
    b.ev.length = 0;
  }
  // and after landing, until "up" has settled on the new ground (half a second at least, a second and a half at most)
  if (!b.grounded) me.airAt = T();
  const since = T() - (me.airAt ?? -9), settling = dot(b.up, upAt(PLANETS[b.pl], b.p)) < 0.9986;
  if (since < 0.5 || (since < 1.5 && settling)) {
    const f = reject(held, b.up);
    if (len(f) > 0.15) { b.f = norm(f); me.pitch = clamp(Math.asin(clamp(dot(held, b.up), -1, 1)), -1.45, 1.45); }
  }
  tryFire();

  const flags = (b.grounded ? F.GROUND : 0) | (b.launch > 0 ? F.LAUNCH : 0);
  const d = lookDir();
  Object.assign(p, { p: b.p, v: b.v, up: b.up, look: d, flags, alive: me.alive });
  const t = T();
  if (me.alive && t - me.sentAt > 1 / 33 && net.ws.readyState === 1) {
    me.sentAt = t;
    net.ws.send(packState({ epoch: me.epoch, p: b.p, v: b.v, look: d, flags, wep: me.wep, tongue: null }));
  }
}

function interpolate(dt) {
  const t = serverNow() - 0.1;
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
    p.flags = a.flags; p.wep = a.wep;
    const n = upAt(nearest(p.p).pl, p.p);
    p.up = norm(lerp3(p.up, n, Math.min(1, dt * 10)));
  }
}

const camFwd = { v: [0, 0, 1] };
function placeCamera(dt, t) {
  let pos, at, up;
  if (net.joined && me.body && me.alive) {
    const b = me.body, d = lookDir();
    // the camera's own "up" follows the body's slowly, so crossing between planets turns the view gently
    // instead of flipping it; it only ever rolls the picture, the aim is the body's
    const cu = me.camUp || b.up, ang = Math.acos(clamp(dot(cu, b.up), -1, 1));
    // ease toward it, and never faster than a calm turn of the head (degrees per second: 100 in the air, 160 on the ground)
    const step = Math.min(ang * (1 - Math.exp(-(b.grounded ? 7 : 2.5) * dt)), (b.grounded ? 2.8 : 1.75) * dt);
    let u = b.up;
    if (ang > 1e-4 && ang < 3.1) { const ax = norm(cross(cu, b.up)); u = norm(add(mul(cu, Math.cos(step)), mul(cross(ax, cu), Math.sin(step)))); }
    if (!u.every(Number.isFinite) || len(cross(u, d)) < 0.05) u = b.up;
    const right = norm(cross(d, u));
    const head = mad(b.p, b.up, b.r * 1.05 + 0.55);
    // over the right shoulder, far enough to the side that even a huge blob never covers the crosshair
    const want = add(mul(d, -(3.9 + b.r * 3.2)), add(mul(right, 0.6 + b.r * 1.2), mul(u, 0.35 + b.r * 0.4)));
    const L = len(want), dir = mul(want, 1 / L);
    const h = raycast(head, dir, L + 0.5);
    const D = h ? Math.max(0.6, h.t - 0.5) : L;
    // in quickly when something gets between (but not in one jump), back out slowly
    me.camD += (D - me.camD) * Math.min(1, dt * (D < me.camD ? 16 : 3));
    pos = mad(head, dir, Math.min(me.camD, L));
    me.camP = pos;
    at = add(pos, d); up = u; me.camUp = u; camFwd.v = d;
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
  me.fov += (78 + clamp((sp - 24) * 0.3, 0, 8) - me.fov) * Math.min(1, dt * 3);
  if (Math.abs(cam.fov - me.fov) > 0.05) { cam.fov = me.fov; cam.updateProjectionMatrix(); }
  me.shake = Math.max(0, me.shake - dt * 2.4);
  // shaking is off unless you ask for it, and even then it only nudges the camera sideways: the crosshair stays true
  if (me.shake > 0 && opts.shake) { const s = me.shake ** 2 * 0.25; cam.translateX(Math.sin(t * 47) * s); cam.translateY(Math.sin(t * 61 + 1) * s); }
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
  const on = net.joined && me.alive && me.body && game.phase === 'play';
  if (!on) { hud.cross(false, 7); return; }
  const s = computeShot();
  hud.cross(!!me.aimWho, 5 + w.spread * 130 + me.shake * 10);
  if (w.count > 1) return; // pellets: the wide crosshair says it all
  const b = { id: 0, w: me.wep, p: s.o, v: mul(s.d, w.speed), age: 0, flown: 0, hold: s.h, str: !!s.s, life: 9, rubber: 0, n: null };
  const gap = 2.7, dt = 1 / 60;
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
  hud.markers(list.slice(0, list[0]?.king ? 3 : 2));
}

let last = T(), boardAt = 0, lastSec = -1, slow = 0, fast = 0, menuGuy = null;
function frame() {
  requestAnimationFrame(frame);
  const t = T(), dt = clamp(t - last, 0.0005, 0.1);
  last = t;
  if (stale) applyQuality();

  interpolate(dt);
  if (net.joined && me.body) { if (me.alive) simulateMe(dt); else input.jump = input.click = false; }
  placeCamera(dt, t);
  if (net.joined && me.body) setEar(me.alive ? me.body.p : me.camP, norm(cross(camFwd.v, me.camUp)));

  // the leader wears a crown and is always marked
  let king = null;
  for (const p of players.values()) if (p.alive && p.score > 0 && (!king || p.score > king.score)) king = p;
  for (const p of players.values()) {
    p.avatar.update(dt, t, { p: p.p, up: p.up, look: p.look, r: p.id === net.id && me.body ? me.body.r : p.r, flags: p.flags, wep: p.id === net.id ? me.wep : p.wep || 0, tongue: null, alive: p.alive && (p.id === net.id || p.buf.length > 0), safe: p.safe, leader: p === king, carry: null, fuse: 9, self: p.id === net.id });
  }
  setLoops(0, false, t);

  fx.update(dt, t, cam, () => null);
  food.update(t, t);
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
    menuGuy.update(dt, t, { p: q.toArray(), up: U.toArray(), look: l.normalize().toArray(), r: 1.25, flags: F.GROUND, wep: 0, alive: true });
  } else if (menuGuy) { menuGuy.dispose(); menuGuy = null; }

  // ---- hud ----
  const left = game.ends - serverNow(), sec = hud.clock(left, game.phase);
  const alone = net.joined && players.size === 1;
  hud.status(game.phase !== 'play' ? '' : alone ? (aids.host === net.id ? 'Waiting for friends. Bots are in Settings' : 'Waiting for friends') : left < 30 ? 'Last seconds' : 'Most pops wins', game.phase === 'play' && left < 30 && !alone);
  if (sec !== lastSec) { if (net.joined && game.phase === 'play' && sec <= 10 && sec > 0) sfx.tick(); lastSec = sec; }
  if (t > boardAt) {
    boardAt = t + 0.2;
    hud.board([...players.values()].map((p) => ({ id: p.id, name: p.name, color: p.color, val: p.score || 0, mass: p.alive ? p.mass : 0, alive: p.alive, bot: p.bot, ping: p.ping })).sort((a, b) => b.val - a.val || b.mass - a.mass), net.id, keys.has('tab'));
  }
  if (net.joined) {
    hud.mass(me.alive ? me.mass : 0, dt);
    hud.cooldown(clamp((me.readyAt - t) / me.wait, 0, 1));
    hud.jet(clamp(1 - (me.fartAt - t) / me.fartWait, 0, 1));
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
  [() => touch.on ? 'Big button: shoot' : 'Click to shoot', () => me.seq > 2],
  [() => touch.on ? 'Three guns: tap a small one to switch' : 'Three guns: 1, 2, 3 or Q to switch', () => me.wep !== 0],
  [() => 'Aim level and the glob goes all the way round. It fades with distance', () => me.seq > 12],
  [() => touch.on ? 'Jump, then jump again in the air' : 'Space to jump. Again in the air for a second jump', () => me.body && !me.body.grounded && me.body.jumps === 0],
  [() => touch.on ? 'Too far? Tap 💨 for a fart jetpack push' : 'Too far? Shift or right click: fart jetpack', () => me.fartAt > 0],
  [() => 'Hits steal weight. Bigger is easier to hit', () => me.seq > 30],
];
function tips(t) {
  if (!me.alive || game.phase !== 'play') return;
  // standing on a launch pad: say what it does (it waits for a jump)
  const b = me.body, pad = b && b.grounded && PADS.find((q) => q.pl === b.pl && dist(q.p, b.p) < 3.4 + b.r);
  if (pad || me.padTip) { me.padTip = !!pad; hud.tip(pad ? `${touch.on ? 'Jump' : 'Space'} to fly to ${PLANETS[pad.to].name}` : ''); if (pad) return; }
  if (done.over) return;
  const [text, did] = TIPS[done.i];
  done.at ||= t;
  if (t - done.at < 4.5) return; // let the game's own title have the first word
  hud.tip(text());
  if ((t - done.at > 6.5 && did()) || t - done.at > 14) { done.at = t - 4.2; hud.tip(''); if (++done.i >= TIPS.length) { done.over = true; save('tips', true); } }
}

// ================================================================ menu
function enterGame() {
  document.body.classList.remove('menu');
  net.note = '';
  me.hurt = 0;
  setGun(me.wep, true);
  if (!locked()) $('#pause').hidden = false;
}
// phones start in the middle and step down by themselves if they struggle
const startQuality = () => (opts.gfx === 'auto' ? (touch.on ? 1 : 2) : +opts.gfx);
const joinNow = (ws = net.ws) => { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'join', name: look.name, color: look.color, hat: look.hat, key: net.key, cid, aids: net.again ? aids.now : aids.mine })); };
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
for (const k of ['sensT', 'sensM', 'fireAim']) {
  const show = () => { $(`#${k}n`).textContent = opts[k].toFixed(2) + '\u00d7'; };
  $('#' + k).value = opts[k]; show();
  $('#' + k).oninput = (e) => { opts[k] = +e.target.value; save(k, opts[k]); show(); };
}
$('#shake').checked = opts.shake; $('#shake').onchange = (e) => { opts.shake = e.target.checked; save('shake', opts.shake); };
touch.flick = opts.flick; $('#flick').checked = opts.flick; $('#flick').onchange = (e) => { opts.flick = touch.flick = e.target.checked; save('flick', opts.flick); };
const setAlpha = () => $('#touch').style.setProperty('--o', opts.alpha);
$('#alpha').value = opts.alpha; $('#alpha').oninput = (e) => { opts.alpha = +e.target.value; save('alpha', opts.alpha); setAlpha(); };
setAlpha();
$('#move').onclick = () => { $('#pause').hidden = true; arrange.start(); };
$('#arrReset').onclick = () => arrange.reset();
$('#arrDone').onclick = () => { arrange.stop(); $('#pause').hidden = false; };
$('#vol').value = opts.vol; $('#vol').oninput = (e) => { opts.vol = +e.target.value; save('vol', opts.vol); setVolume(opts.vol); };
setVolume(opts.vol);
$('#gfx').value = opts.gfx; $('#gfx').onchange = (e) => { opts.gfx = e.target.value; save('gfx', opts.gfx); setQuality(startQuality()); };
$('#steer').checked = opts.steer; $('#steer').onchange = (e) => { opts.steer = e.target.checked; save('steer', opts.steer); };
const setSize = () => { $('#pad').style.setProperty('--k', opts.size); placeButtons(); };
$('#size').value = opts.size; $('#size').oninput = (e) => { opts.size = +e.target.value; save('size', opts.size); setSize(); };
setSize();
$('#fill').oninput = (e) => { $('#filln').textContent = e.target.value; };
$('#fill').onchange = (e) => send({ t: 'fill', n: +e.target.value });
$('#endmatch').onclick = () => send({ t: 'end' });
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
if (window.__test) window.__game = { me, players, game, net, fx, food, keys, input, opts, turn, connect, setGun, tips: done, cam, renderer, send, scene, setWorld, setQuality, onEvent, get quality() { return quality; } };

