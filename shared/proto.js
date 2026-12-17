// Compact binary packets for the two things sent constantly: your state, and everyone's state.
import { len } from './vec.js';

export const F = { GROUND: 1, ROLL: 2, SLAM: 4, FIRE: 8, TONGUE: 16, LAUNCH: 32, DEAD: 64, SAFE: 128 };

const i8 = (x) => Math.max(-127, Math.min(127, Math.round(x * 127)));
const i16 = (x) => Math.max(-32767, Math.min(32767, Math.round(x * 100)));

export function packState(s) {
  const tongue = !!s.tongue;
  const dv = new DataView(new ArrayBuffer(tongue ? 42 : 30));
  dv.setUint8(0, s.epoch);
  for (let i = 0; i < 3; i++) {
    dv.setFloat32(1 + i * 4, s.p[i], true);
    dv.setFloat32(13 + i * 4, s.v[i], true);
    dv.setInt8(25 + i, i8(s.look[i]));
  }
  dv.setUint8(28, (s.flags & ~F.TONGUE) | (tongue ? F.TONGUE : 0));
  dv.setUint8(29, s.wep);
  if (tongue) for (let i = 0; i < 3; i++) dv.setFloat32(30 + i * 4, s.tongue[i], true);
  return dv.buffer;
}

/** Returns null for anything malformed. */
export function unpackState(buf) {
  if (buf.byteLength !== 30 && buf.byteLength !== 42) return null;
  const dv = new DataView(buf.buffer || buf, buf.byteOffset || 0, buf.byteLength);
  const v3 = (o) => [dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true)];
  const out = {
    epoch: dv.getUint8(0), p: v3(1), v: v3(13),
    look: [dv.getInt8(25) / 127, dv.getInt8(26) / 127, dv.getInt8(27) / 127],
    flags: dv.getUint8(28) & 63, wep: dv.getUint8(29), tongue: null,
  };
  if (buf.byteLength === 42) out.tongue = v3(30);
  for (const a of [out.p, out.v, out.tongue || out.p]) if (!a.every(Number.isFinite) || len(a) > 420) return null;
  return out;
}

export function packSnap(time, players, ball) {
  let size = ball ? 15 : 9;
  for (const p of players) size += p.tongue ? 24 : 18;
  const dv = new DataView(new ArrayBuffer(size));
  dv.setFloat64(0, time, true);
  dv.setUint8(8, players.length);
  let o = 9;
  for (const p of players) {
    dv.setUint8(o, p.id);
    for (let i = 0; i < 3; i++) {
      dv.setInt16(o + 1 + i * 2, i16(p.p[i]), true);
      dv.setInt8(o + 7 + i, i8(p.look[i]));
    }
    dv.setFloat32(o + 10, p.mass, true);
    const fl = (p.flags & 47) | (p.tongue ? F.TONGUE : 0) | (p.alive ? 0 : F.DEAD) | (p.safe ? F.SAFE : 0);
    dv.setUint8(o + 14, fl);
    dv.setUint8(o + 15, p.wep);
    dv.setUint16(o + 16, Math.min(65535, p.ping | 0), true);
    o += 18;
    if (p.tongue) { for (let i = 0; i < 3; i++) dv.setInt16(o + i * 2, i16(p.tongue[i]), true); o += 6; }
  }
  if (ball) for (let i = 0; i < 3; i++) dv.setInt16(o + i * 2, i16(ball.p[i]), true);
  return dv.buffer;
}

export function unpackSnap(buf) {
  const dv = new DataView(buf), list = [], n = dv.getUint8(8);
  let o = 9;
  for (let k = 0; k < n; k++) {
    const g = (a) => dv.getInt16(o + a, true) / 100, h = (a) => dv.getInt8(o + a) / 127;
    const e = {
      id: dv.getUint8(o), p: [g(1), g(3), g(5)], look: [h(7), h(8), h(9)],
      mass: dv.getFloat32(o + 10, true), flags: dv.getUint8(o + 14), wep: dv.getUint8(o + 15),
      ping: dv.getUint16(o + 16, true), tongue: null,
    };
    o += 18;
    if (e.flags & F.TONGUE) { e.tongue = [g(0), g(2), g(4)]; o += 6; }
    list.push(e);
  }
  const at = (a) => dv.getInt16(o + a, true) / 100;
  return { time: dv.getFloat64(0, true), list, ball: buf.byteLength >= o + 6 ? [at(0), at(2), at(4)] : null };
}
