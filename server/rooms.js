// Rooms and the WebSocket conversation. Shared by the local server (index.js) and Vercel (api/ws.js).
import { randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { Room, MAX_PLAYERS } from './room.js';
import { Directory } from './directory.js';

// Hosts like Vercel close every connection after a few minutes. Clients are told how long they
// have, and move to a fresh connection before it runs out, keeping the same player.
const TTL = process.env.VERCEL ? 300 : Number(process.env.TTL) || 0;
const INST = randomUUID().slice(0, 8); // two people only share a game if they reach the same copy of this process

const rooms = new Map();
const dir = new Directory(INST, !!process.env.VERCEL);
const roomName = (raw) => String(raw || 'main').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 20) || 'main';
dir.stateOf = (name) => rooms.get(name)?.save() ?? null;
const getRoom = (name, saved) => {
  if (!rooms.has(name)) {
    if (rooms.size >= 12) return null;
    // the public room keeps bots so nobody plays alone; a room made for friends starts with only people
    const opts = { round: Number(process.env.ROUND) || undefined, fill: name === 'main' ? undefined : 0 };
    let room = null;
    try { room = saved ? Room.restore(name, saved, opts) : null; } catch (e) { console.error(`[${name}] could not restore`, e); }
    if (room) console.log(`[${name}] carried on here with ${room.humans.length} saved seats`);
    rooms.set(name, room || new Room(name, opts));
  }
  return rooms.get(name);
};

let clock = null;
function run() {
  clock ??= setInterval(() => {
    for (const [name, room] of rooms) {
      if (room.empty) { rooms.delete(name); dir.release(name); continue; }
      try { room.update(); } catch (e) { console.error(`[${name}]`, e); }
    }
    if (!rooms.size) { clearInterval(clock); clock = null; } // nobody here: cost nothing
  }, 8);
}

/** For checking a deployment: which copy answered, and whether the copies can see each other. */
export const about = async (raw) => {
  const name = roomName(raw), here = dir.capture(), v = dir.on ? await dir.read(name) : null;
  return { inst: INST, cacheInRequest: here, shared: dir.shared, room: name, owner: v?.inst ?? null, claimAge: v ? Math.round((Date.now() - v.at) / 1000) : null, errors: dir.errors, lastError: dir.lastError, rooms: [...rooms.keys()], owned: [...dir.owned] };
};

export function attach(server) {
  const wss = new WebSocketServer({ server, maxPayload: 4096 });
  wss.on('error', () => {}); // startup errors are reported once, by the http server
  // a room lives in one copy of this process; everybody else is sent to dial again until they reach it
  dir.onLost = (name) => { const room = rooms.get(name); if (room) room.evict(); };
  wss.on('connection', async (ws, req) => {
    dir.capture();
    const q = new URL(req.url, 'http://x').searchParams, name = roomName(q.get('room')), hops = Math.min(99, Number(q.get('hop')) || 0);
    const where = await dir.mine(name, rooms.has(name) && !rooms.get(name).empty, hops);
    if (!where.ok) {
      if (ws.readyState === 1) { ws.send(JSON.stringify({ t: 'elsewhere' })); ws.close(4001, 'elsewhere'); }
      return;
    }
    if (where.took) console.log(`[${name}] taken over after ${hops} redials`);
    if (ws.readyState !== 1) return;
    const room = getRoom(name, where.state);
    if (!room) { ws.close(1013, 'Too many rooms'); return; }
    let me = null, budget = 200, refill = performance.now(), sentAt = 0, heard = performance.now();
    ws.binaryType = 'nodebuffer';
    room.watchers.add(ws);
    room.balanceBots();
    run();
    const init = (p) => ws.send(JSON.stringify({ ...room.snapshotFor(p), inst: INST, ttl: TTL, key: p ? p.key : null }));
    init(null);

    const ping = setInterval(() => {
      if (performance.now() - heard > 12000) { ws.terminate(); return; } // a phone that went to sleep or lost signal
      if (ws.readyState === 1) { sentAt = performance.now(); ws.ping(); }
    }, 1000);
    ws.on('pong', () => { heard = performance.now(); if (me) { const d = performance.now() - sentAt; me.ping = me.ping ? me.ping * 0.7 + d * 0.3 : d; } });

    ws.on('message', (data, binary) => {
      const now = performance.now();
      budget = Math.min(200, budget + (now - refill) * 0.15);
      refill = now;
      heard = now;
      if (--budget < 0) return;
      if (binary) { if (me && me.ws === ws) room.onBinary(me, data); return; }
      let m;
      try { m = JSON.parse(data); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (m.t === 'join' && !me) {
        if (room.banned.has(String(m.cid ?? '').slice(0, 40)) && m.cid) { ws.send(JSON.stringify({ t: 'kicked' })); ws.close(4003, 'kicked'); return; }
        room.flush(); // everything before this moment is already in the init packet
        me = room.resume(ws, m.key);
        const back = !!me;
        if (!me) me = room.addHuman(ws, m);
        if (!me) { ws.send(JSON.stringify({ t: 'full', max: MAX_PLAYERS })); return; }
        me.key ??= randomUUID();
        room.watchers.delete(ws);
        init(me);
        if (!back) console.log(`[${room.name}] ${me.name} joined (${room.humans.length} playing)`);
      } else if (me && me.ws === ws) room.onMessage(me, m);
    });
    ws.on('error', () => {});
    ws.on('close', () => {
      clearInterval(ping);
      room.watchers.delete(ws);
      if (me && me.ws === ws) room.away(me); // they may be back in a moment
    });
  });
  return wss;
}
