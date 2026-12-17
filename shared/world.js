// The worlds, described as signed distance fields.
// One description drives gravity, collision, bullet bending and the rendered meshes,
// so any shape (sphere, donut, toast, pretzel, the inside of a ball) works everywhere.
import { add, sub, mul, mad, dot, cross, len, dist, norm, clamp, smooth, anyPerp, reject, rng } from './vec.js';

export const WORLD_R = 300;
const NO_HOLE = { p: [0, 0, 0], r: 0, pull: 0 };

// arena: the planet team games are played on. links: launch pad routes [from, to, direction?].
export const MAPS = {
  drain: {
    name: 'THE DRAIN', text: 'Six planets around a black hole',
    hole: { p: [0, 0, 0], r: 5, pull: 62 }, arena: 0, seed: 20261217,
    sky: [0x04020b, 0x160520, 0x03111f], view: { c: [-84, 4, 10], d: 96, y: 34 },
    planets: [
      { name: 'CHONKHAVEN', kind: 'grass', shape: 'sphere', c: [-84, 0, 10], R: 42, up: [0, 1, 0] },
      { name: 'SLIPPY', kind: 'ice', shape: 'sphere', c: [62, 50, -58], R: 34, up: [0.4, 1, 0.2], ice: true },
      { name: 'THE DONUT', kind: 'donut', shape: 'torus', c: [58, -34, 72], R: 34, r: 14, up: [0.35, 1, -0.3] },
      { name: 'BOING', kind: 'jelly', shape: 'sphere', c: [-24, 84, 62], R: 25, up: [0, 1, 0], bounce: 0.86 },
      { name: 'BLOCKHEAD', kind: 'cube', shape: 'box', c: [-26, -70, -62], h: [17, 17, 17], r: 13, up: [0.3, 1, 0.2] },
      { name: 'HOT POTATO', kind: 'lava', shape: 'sphere', c: [-34, 62, -78], R: 28, up: [0, 1, 0], lava: -0.9 },
    ],
    links: [[0, 4], [0, 5], [0, 3], [1, 2], [1, 5], [2, 3], [2, 4], [1, 4], [3, 5], [0, 2]],
  },
  inside: {
    name: 'INSIDE OUT', text: 'You live inside the planet. Look up',
    arena: 0, seed: 77, sky: [0x0a0418, 0x24084a, 0x06202a], view: { c: [0, 0, 0], d: 30, y: 12, inside: true },
    planets: [
      { name: 'THE INSIDE', kind: 'geode', shape: 'hollow', c: [0, 0, 0], R: 54, up: [0, 1, 0] },
      { name: 'THE LAMP', kind: 'lamp', shape: 'sphere', c: [0, 0, 0], R: 11, up: [0, 1, 0], bounce: 0.8 },
    ],
    links: [[1, 0, [0.2, 1, 0.1]], [1, 0, [0.8, -0.5, 0.4]], [1, 0, [-0.7, -0.4, -0.6]]],
  },
  breakfast: {
    name: 'BREAKFAST', text: 'Fight over the most important meal of the day',
    arena: 0, seed: 815, sky: [0x10060a, 0x3a1020, 0x301a08], view: { c: [0, 4, 0], d: 78, y: 34 },
    planets: [
      { name: 'TOAST', kind: 'toast', shape: 'box', c: [0, 0, 0], h: [25, 3.5, 23], r: 5.5, up: [0.12, 1, 0.15] },
      { name: 'FRIED EGG', kind: 'egg', shape: 'disc', c: [72, 20, 14], R: 23, h: 1.5, r: 4.5, up: [-0.5, 1, 0.1], bounce: 0.95, bounceAbove: 1.4 },
      { name: 'SAUSAGE', kind: 'sausage', shape: 'capsule', c: [-64, 16, 26], h: 25, r: 11, up: [0.3, 0.25, 1] },
      { name: 'PANCAKES', kind: 'pancake', shape: 'disc', c: [4, -56, -38], R: 21, h: 4.5, r: 5, up: [0.25, 1, -0.3], ice: true },
      { name: 'HOT COFFEE', kind: 'coffee', shape: 'sphere', c: [-12, 52, -62], R: 21, up: [0, 1, 0], lava: -0.7 },
      { name: 'BLUEBERRY', kind: 'berry', shape: 'sphere', c: [38, -34, 62], R: 13, up: [0.4, 1, 0], bounce: 0.8 },
    ],
    links: [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [1, 5], [2, 4], [2, 3], [1, 4], [3, 5]],
  },
  pretzel: {
    name: 'THE PRETZEL', text: 'One road, tied in a knot',
    hole: { p: [0, 0, 0], r: 3.6, pull: 9 }, arena: 0, seed: 4, sky: [0x03060f, 0x0a1440, 0x26082c], view: { c: [0, 0, 0], d: 92, y: 46 },
    planets: [{ name: 'THE PRETZEL', kind: 'pretzel', shape: 'knot', c: [0, 0, 0], R: 20, r: 10, up: [0, 0.25, 1] }],
    links: [],
  },
  crumbs: {
    name: 'CRUMBS', text: 'Tiny moons. Jump from one to the next',
    arena: 0, seed: 99, sky: [0x02060c, 0x062a3a, 0x1c0a36], view: { c: [0, 0, 0], d: 84, y: 26 },
    planets: [
      { name: 'THE CHEESE', kind: 'cheese', shape: 'sphere', c: [0, 0, 0], R: 21, up: [0, 1, 0] },
      ...[8, 10, 9, 11, 8, 10, 9, 11].map((R, k) => {
        const a = (k / 8) * Math.PI * 2, d = 21 + 8.5 + R;
        return { name: ['OLIVE', 'PLUM', 'TRUFFLE', 'GRAPEFRUIT', 'PEA', 'MEATLOAF', 'MARSHMALLOW', 'LIME'][k], kind: 'crumb', tint: k, shape: 'sphere', c: [Math.cos(a) * d, k % 2 ? 7 : -7, Math.sin(a) * d], R, up: [0, 1, 0], ...(k === 6 ? { bounce: 0.85 } : {}) };
      }),
      { name: 'CRUMPET', kind: 'crumb', tint: 8, shape: 'sphere', c: [3, 40, -2], R: 10, up: [0, 1, 0] },
      { name: 'FISHBALL', kind: 'crumb', tint: 9, shape: 'sphere', c: [-3, -40, 2], R: 10, up: [0, 1, 0], ice: true },
    ],
    links: [[9, 10, [0, -1, 0]], [1, 5], [3, 7], [9, 2], [9, 6], [10, 4], [10, 8]],
  },
};

// The world in force. These are live bindings: useWorld() swaps all of them at once, for everyone
// who imports them. The server switches before touching each room, so rooms can be on different maps.
export let MAP = null, PLANETS = [], PADS = [], PROPS = [], COLLIDERS = [], HOLE = NO_HOLE, MOUTHS = [], KICKOFF = [0, 0, 0];
const built = new Map();
export function useWorld(id) {
  if (MAP && MAP.id === id) return false;
  const w = built.get(id) || buildMap(id);
  ({ MAP, PLANETS, PADS, PROPS, COLLIDERS, HOLE, MOUTHS, KICKOFF } = w);
  return true;
}

const basis = (up) => {
  const y = norm(up), x = anyPerp(y);
  return [x, y, cross(x, y)];
};

// The pretzel's centre line: a trefoil knot, sampled once.
const KN = 180;
const knotPoint = (R, t) => [R * (Math.sin(t) + 2 * Math.sin(2 * t)), R * (Math.cos(t) - 2 * Math.cos(2 * t)), -R * 1.15 * Math.sin(3 * t)];
/** Closest point on the knot to q (local): { i: position along it in samples, p }. */
function onKnot(pl, q) {
  const c = pl.knot;
  let bi = 0, bd = Infinity;
  for (let i = 0; i < KN; i += 4) { const p = c[i], x = p[0] - q[0], y = p[1] - q[1], z = p[2] - q[2], d = x * x + y * y + z * z; if (d < bd) { bd = d; bi = i; } }
  let best = null, at = 0;
  bd = Infinity;
  for (let k = -4; k < 4; k++) {
    const i = (bi + k + KN) % KN, a = c[i], b = c[(i + 1) % KN];
    const ab = sub(b, a), t = clamp(dot(sub(q, a), ab) / dot(ab, ab), 0, 1), p = mad(a, ab, t), d = dist(p, q);
    if (d < bd) { bd = d; best = p; at = i + t; }
  }
  return { i: at, p: best };
}
export const knotAt = (pl, f) => localToWorld(pl, knotPoint(pl.R, f * Math.PI * 2));

const toLocal = (pl, p) => {
  const d = sub(p, pl.c), b = pl.b;
  return [dot(d, b[0]), dot(d, b[1]), dot(d, b[2])];
};
const dirToWorld = (pl, v) => {
  const b = pl.b;
  return [
    b[0][0] * v[0] + b[1][0] * v[1] + b[2][0] * v[2],
    b[0][1] * v[0] + b[1][1] * v[1] + b[2][1] * v[2],
    b[0][2] * v[0] + b[1][2] * v[1] + b[2][2] * v[2],
  ];
};
export const localToWorld = (pl, q) => add(pl.c, dirToWorld(pl, q));

// Local-space distance to the smooth base shape and its normal.
const from = (q, p, r) => { const v = sub(q, p), l = len(v) || 1e-6; return { d: l - r, n: [v[0] / l, v[1] / l, v[2] / l] }; };
function baseLocal(pl, q) {
  switch (pl.shape) {
    case 'sphere': return from(q, [0, 0, 0], pl.R);
    case 'hollow': { // you stand on the inside, so "up" points at the middle
      const b = from(q, [0, 0, 0], pl.R);
      return { d: -b.d, n: mul(b.n, -1) };
    }
    case 'torus': {
      const rl = Math.hypot(q[0], q[2]) || 1e-6;
      return from(q, [(q[0] / rl) * pl.R, 0, (q[2] / rl) * pl.R], pl.r);
    }
    case 'capsule': return from(q, [0, clamp(q[1], -pl.h, pl.h), 0], pl.r);
    case 'knot': return from(q, onKnot(pl, q).p, pl.r);
    case 'disc': {
      const rl = Math.hypot(q[0], q[2]) || 1e-6, k = Math.min(rl, pl.R) / rl, c = [q[0] * k, clamp(q[1], -pl.h, pl.h), q[2] * k];
      if (dist(c, q) > 1e-6) return from(q, c, pl.r);
      const top = Math.abs(q[1]) - pl.h, side = rl - pl.R;
      return top > side ? { d: top - pl.r, n: [0, Math.sign(q[1]) || 1, 0] } : { d: side - pl.r, n: [q[0] / rl, 0, q[2] / rl] };
    }
  }
  const h = pl.h, c = [clamp(q[0], -h[0], h[0]), clamp(q[1], -h[1], h[1]), clamp(q[2], -h[2], h[2])];
  if (dist(c, q) > 1e-6) return from(q, c, pl.r);
  const a = [Math.abs(q[0]) - h[0], Math.abs(q[1]) - h[1], Math.abs(q[2]) - h[2]], k = a[0] > a[1] && a[0] > a[2] ? 0 : a[1] > a[2] ? 1 : 2;
  const n = [0, 0, 0];
  n[k] = Math.sign(q[k]) || 1;
  return { d: a[k] - pl.r, n };
}

const S = Math.sin;
// Terrain height above the base shape. s = local surface point, n = local base normal.
function height(pl, s, n) {
  switch (pl.kind) {
    case 'grass': {
      const a = S(n[0] * 4.1 + 1.3) * S(n[1] * 4.7 + 0.4) * S(n[2] * 4.3 + 2.1);
      const b = S(n[0] * 9 + n[1] * 4) * S(n[2] * 8 - n[1] * 5);
      return 6.5 * smooth(0.15, 0.95, a) + 0.4 * b - 3 * smooth(0.2, 0.9, -a);
    }
    case 'ice': {
      // a bobsled half-pipe wraps the whole equator, with rolling ridges elsewhere
      const y = n[1] * pl.R;
      const lip = Math.exp(-((Math.abs(y) - 7.5) ** 2) / 6) * 2;
      const pipe = -4.5 * Math.exp(-(y * y) / 18);
      return pipe + lip + 1.4 * smooth(0.3, 0.6, Math.abs(n[1])) * S(n[0] * 8) * S(n[2] * 8);
    }
    case 'donut': {
      const edge = n[1] + 0.16 * S(Math.atan2(s[2], s[0]) * 9) - 0.05;
      return 1.1 * smooth(0, 0.14, edge);
    }
    case 'jelly':
      return 0.9 * S(n[0] * 6) * S(n[1] * 6 + 1) * S(n[2] * 6);
    case 'cube': {
      const f = Math.max(Math.abs(n[0]), Math.abs(n[1]), Math.abs(n[2]));
      const g = S(s[0] * 0.3 + 0.8) * S(s[1] * 0.3 + 0.8) * S(s[2] * 0.3 + 0.8);
      return 3 * smooth(0.28, 0.46, Math.abs(g)) * smooth(0.97, 0.999, f);
    }
    case 'coffee':
    case 'lava': {
      const a = S(n[0] * 3.7 + 0.5) * S(n[1] * 3.9 + 2) + S(n[2] * 4.4 + 1) * S(n[0] * 5.1);
      return Math.max(pl.lava, 3.4 * a + 0.7);
    }
    case 'geode': {
      const a = S(n[0] * 5 + 1) * S(n[1] * 5.5 + 2) * S(n[2] * 5.2 + 0.4);
      return 7 * smooth(0.2, 0.95, a) - 2.2 * smooth(0.2, 0.8, -a) + 0.3 * S(n[0] * 13) * S(n[2] * 12 + n[1] * 6);
    }
    case 'toast': {
      const face = smooth(0.9, 1, Math.abs(n[1])), e = Math.max(Math.abs(s[0]) - pl.h[0], Math.abs(s[2]) - pl.h[2]);
      const butter = n[1] > 0 ? 1.7 * (1 - smooth(5, 6.4, Math.max(Math.abs(s[0] * 0.9 + s[2] * 0.4), Math.abs(s[2] * 0.9 - s[0] * 0.4)))) : 0;
      return face * (butter + 1.1 * smooth(-5, -1, e) + 0.35 * S(s[0] * 0.8) * S(s[2] * 0.7 + 1) - 1.5 * smooth(0.45, 0.8, S(s[0] * 0.21 + 2) * S(s[2] * 0.23)));
    }
    case 'egg': {
      const r = Math.hypot(s[0], s[2]);
      return (n[1] > 0.5 ? 6.5 * smooth(11, 3, r) : 0) + 0.8 * S(s[0] * 0.28 + 1) * S(s[2] * 0.3);
    }
    case 'sausage': return -0.9 * smooth(0.82, 0.97, S(s[1] * 0.62 + s[0] * 0.16)) + 0.4 * S(s[1] * 0.2);
    case 'pancake': {
      const face = smooth(0.9, 1, Math.abs(n[1]));
      const butter = n[1] > 0 ? 1.8 * (1 - smooth(3.6, 4.8, Math.max(Math.abs(s[0]), Math.abs(s[2])))) : 0;
      return face * (butter + 0.4 * S(s[0] * 0.3) * S(s[2] * 0.33)) + (1 - face) * 0.7 * S(s[1] * 1.7);
    }
    case 'berry': return 0.5 * S(n[0] * 5) * S(n[2] * 5) - 1.6 * smooth(0.86, 0.97, n[1]);
    case 'pretzel': return 0.7 * S(s[0] * 0.19) * S(s[1] * 0.21 + 1) * S(s[2] * 0.2 + 2);
    case 'lamp': return 0.5 * S(n[0] * 6) * S(n[1] * 6) * S(n[2] * 6);
    case 'cheese': return -3.4 * smooth(0.34, 0.72, Math.abs(S(n[0] * 4 + 0.9) * S(n[1] * 4.2 + 0.7) * S(n[2] * 4.1 + 1.1)));
    case 'crumb': return 1.3 * S(n[0] * 3 + pl.tint) * S(n[1] * 3.3 + 1) * S(n[2] * 3.1 + pl.tint * 2);
  }
  return 0;
}

export const baseDist = (pl, p) => baseLocal(pl, toLocal(pl, p)).d;
/** Gravity "up" at p for planet pl. */
export const upAt = (pl, p) => dirToWorld(pl, baseLocal(pl, toLocal(pl, p)).n);
export function planetDist(pl, p) {
  const q = toLocal(pl, p), b = baseLocal(pl, q);
  return b.d - height(pl, mad(q, b.n, -b.d), b.n);
}
export function heightAt(pl, p) {
  const q = toLocal(pl, p), b = baseLocal(pl, q);
  return height(pl, mad(q, b.n, -b.d), b.n);
}
export function nearest(p) {
  let best = null, bd = Infinity;
  for (const pl of PLANETS) {
    const d = baseDist(pl, p);
    if (d < bd) { bd = d; best = pl; }
  }
  return { pl: best, d: planetDist(best, p) };
}
/** True terrain normal (includes hills). */
export function normalAt(pl, p) {
  const e = 0.12, d = planetDist(pl, p);
  return norm([
    planetDist(pl, [p[0] + e, p[1], p[2]]) - d,
    planetDist(pl, [p[0], p[1] + e, p[2]]) - d,
    planetDist(pl, [p[0], p[1], p[2] + e]) - d,
  ]);
}
/** Drop any point onto the surface along the base normal. */
export function project(pl, p, lift = 0) {
  let q = p;
  for (let i = 0; i < 5; i++) q = mad(q, upAt(pl, q), -(planetDist(pl, q) - lift));
  return q;
}
export const onLava = (pl, p, r) => pl.lava !== undefined && planetDist(pl, p) < r + 0.35 && heightAt(pl, p) <= pl.lava + 0.02;

/** How springy the ground is here. */
export const bounceAt = (pl, p) => (!pl.bounce || (pl.bounceAbove && heightAt(pl, p) < pl.bounceAbove) ? 0 : pl.bounce);

/** Which way to walk from a to b, both on planet pl. Knows about knots and the undersides of flat things. */
export function headTo(pl, a, b) {
  const n = upAt(pl, a);
  if (pl.shape === 'knot') {
    const qa = toLocal(pl, a), i = onKnot(pl, qa).i, j = onKnot(pl, toLocal(pl, b)).i, d = ((j - i + KN * 1.5) % KN) - KN / 2;
    if (Math.abs(d) > 5) {
      const k = Math.floor(i) % KN, t = sub(pl.knot[(k + 1) % KN], pl.knot[k]);
      return norm(reject(mul(dirToWorld(pl, t), Math.sign(d)), n));
    }
  } else if ((pl.shape === 'disc' || pl.shape === 'box') && dot(n, upAt(pl, b)) < -0.4) {
    const out = reject(sub(a, pl.c), n); // it is on the other side: walk over the nearest edge
    if (len(out) > 1) return norm(out);
  }
  return norm(reject(sub(b, a), n));
}

/** Random point on the surface of a planet. */
export function surfacePoint(pl, rand, lift = 0) {
  const u = () => rand() * 2 - 1;
  for (let i = 0; i < 30; i++) {
    const d = norm([u(), u(), u()]);
    let q;
    if (pl.shape === 'torus') {
      const t = rand() * Math.PI * 2, f = rand() * Math.PI * 2;
      const rr = pl.R + pl.r * Math.cos(f);
      q = [rr * Math.cos(t), pl.r * Math.sin(f), rr * Math.sin(t)];
    } else if (pl.shape === 'box') {
      const e = pl.h.map((x) => x + pl.r * 0.4), A = [e[1] * e[2], e[0] * e[2], e[0] * e[1]];
      let w = rand() * (A[0] + A[1] + A[2]), k = 0;
      while (k < 2 && w > A[k]) w -= A[k++];
      q = [u() * e[0], u() * e[1], u() * e[2]];
      q[k] = (rand() < 0.5 ? -1 : 1) * (pl.h[k] + pl.r);
    } else if (pl.shape === 'disc') {
      const t = rand() * Math.PI * 2, r = Math.sqrt(rand()) * (pl.R + pl.r * 0.5);
      q = [r * Math.cos(t), (rand() < 0.5 ? -1 : 1) * (pl.h + pl.r), r * Math.sin(t)];
    } else if (pl.shape === 'capsule') q = [d[0] * pl.r, u() * (pl.h + pl.r * 0.6), d[2] * pl.r];
    else if (pl.shape === 'knot') q = mad(pl.knot[Math.floor(rand() * KN)], d, pl.r);
    else q = mul(d, pl.R);
    const p = project(pl, localToWorld(pl, q), 0);
    if (pl.lava !== undefined && heightAt(pl, p) <= pl.lava + 0.4) continue;
    return lift ? mad(p, upAt(pl, p), lift) : p;
  }
  return project(pl, mad(pl.c, [0, 1, 0], pl.reach), lift);
}

// ---------- building a map ----------
const RECIPE = {
  grass: [38, 'tree', 'tree', 'tree', 'rock', 'rock', 'shroom'],
  ice: [24, 'spike', 'spike', 'rock'],
  donut: [44, 'sprinkle', 'sprinkle', 'sprinkle', 'candle'],
  jelly: [14, 'bean', 'shroom'],
  cube: [30, 'pillar', 'pillar', 'rock'],
  lava: [24, 'column', 'column', 'rock'],
  geode: [64, 'crystal', 'crystal', 'crystal', 'shroom', 'rock'],
  toast: [26, 'fork', 'rock', 'rock', 'shroom'],
  egg: [10, 'fork', 'rock'],
  sausage: [12, 'fork', 'shroom', 'rock'],
  pancake: [18, 'rock', 'rock', 'fork'],
  coffee: [14, 'salt'],
  pretzel: [80, 'salt', 'salt', 'salt', 'salt', 'shroom'],
  cheese: [14, 'rock', 'rock', 'candle', 'shroom'],
  crumb: [4, 'rock', 'shroom', 'candle'],
};

function buildMap(id) {
  const def = MAPS[id];
  // everything below reads the live bindings, so point them at the map being built
  MAP = { id, ...def };
  HOLE = def.hole || NO_HOLE;
  PADS = []; PROPS = []; MOUTHS = [];
  PLANETS = def.planets.map((x, i) => {
    const pl = { ...x, i, b: basis(x.up) };
    if (pl.shape === 'knot') pl.knot = Array.from({ length: KN }, (_, k) => knotPoint(pl.R, (k / KN) * Math.PI * 2));
    pl.reach = { torus: pl.R + pl.r, box: pl.h && Math.hypot(...[pl.h].flat()) + pl.r, disc: pl.R + pl.r, capsule: pl.h + pl.r, knot: pl.R * 3 + pl.r }[pl.shape] ?? pl.R;
    return pl;
  });
  COLLIDERS = PLANETS.map(() => []);
  const rand = rng(def.seed);
  buildPads(def.links);
  buildMouths(PLANETS[def.arena], rand);
  for (const pl of PLANETS) buildProps(pl, rand);
  const w = { MAP, PLANETS, PADS, PROPS, COLLIDERS, HOLE, MOUTHS, KICKOFF };
  built.set(id, w);
  return w;
}

// launch pads: straight-line flights between neighbouring planets
function segClear(a, b, skip) {
  const L = dist(a, b), d = mul(sub(b, a), 1 / L);
  for (let t = 0; t < L; t += 2) {
    const p = mad(a, d, t);
    if (HOLE.r && len(p) < 24) return false;
    for (const pl of PLANETS) if (!skip.includes(pl.i) && baseDist(pl, p) < 6) return false;
  }
  return true;
}
function buildPads(links) {
  for (const [i, j, dir] of links) {
    const A = PLANETS[i], B = PLANETS[j];
    let a, b;
    if (dir && B.shape === 'hollow') { a = project(A, mad(A.c, norm(dir), A.R)); b = project(B, mad(B.c, norm(dir), B.R * 0.9)); }
    else { a = B.c; b = A.c; for (let k = 0; k < 24; k++) { a = project(A, b); b = project(B, a); } }
    // nudge off lava
    for (const [P, o] of [[A, 'a'], [B, 'b']]) {
      if (P.lava === undefined) continue;
      let q = o === 'a' ? a : b, best = q;
      const u = upAt(P, q), x = anyPerp(u), y = cross(u, x);
      outer: for (let r = 0; r < 22; r += 1.5)
        for (let t = 0; t < 6.28; t += 0.5) {
          const c = project(P, add(q, add(mul(x, r * Math.cos(t)), mul(y, r * Math.sin(t)))));
          if (heightAt(P, c) > P.lava + 0.8) { best = c; break outer; }
        }
      if (o === 'a') a = best; else b = best;
    }
    if (PADS.some((q) => (q.pl === i && dist(q.p, a) < 8) || (q.pl === j && dist(q.p, b) < 8))) continue;
    if (!segClear(a, b, [i, j])) continue;
    // land beside the return pad, not on it
    const beside = (P, q) => { const u = upAt(P, q); return project(P, mad(q, anyPerp(u), Math.min(11, P.reach * 0.7)), 2); };
    PADS.push({ pl: i, to: j, p: a, up: upAt(A, a), dir: norm(sub(beside(B, b), a)) });
    PADS.push({ pl: j, to: i, p: b, up: upAt(B, b), dir: norm(sub(beside(A, a), b)) });
  }
}

// The two Big Mouths for team games sit on flat ground, as far apart as the arena allows.
function buildMouths(pl, rand) {
  const c = [];
  for (let k = 0; k < 400; k++) {
    const p = surfacePoint(pl, rand), up = upAt(pl, p), q = toLocal(pl, p);
    if (PADS.some((x) => x.pl === pl.i && dist(x.p, p) < 13)) continue;
    if (pl.shape === 'box' && (Math.max(Math.abs(q[0]) - pl.h[0], Math.abs(q[2]) - pl.h[2]) > -6 || Math.max(Math.abs(q[0]), Math.abs(q[2])) < 14)) continue;
    const x = anyPerp(up), y = cross(up, x);
    let rough = 0; // how far the rim of a mouth would float above or sink into the ground
    for (let t = 0; t < 6; t++) rough = Math.max(rough, Math.abs(planetDist(pl, mad(mad(p, x, 4.6 * Math.cos(t)), y, 4.6 * Math.sin(t)))));
    c.push({ pl: pl.i, p, up, rough });
  }
  let best = -Infinity;
  for (const a of c) for (const b of c) {
    const s = dist(a.p, b.p) - (a.rough + b.rough) * 12;
    if (s > best) { best = s; MOUTHS = [a, b]; }
  }
  best = Infinity;
  for (const a of c) {
    const s = Math.abs(dist(a.p, MOUTHS[0].p) - dist(a.p, MOUTHS[1].p)) + a.rough * 4;
    if (s < best) { best = s; KICKOFF = a.p; }
  }
}

// props: decoration that is also cover. Colliders are capsules {a,b,r}
function buildProps(pl, rand) {
  const [count, ...types] = RECIPE[pl.kind] || [0];
  const mine = [];
  for (let n = 0, tries = 0; n < count && tries < 900; tries++) {
    const p = surfacePoint(pl, rand), up = upAt(pl, p);
    if (PADS.some((q) => q.pl === pl.i && dist(q.p, p) < 9)) continue;
    if (MOUTHS.some((q) => q.pl === pl.i && dist(q.p, p) < 11)) continue;
    if (mine.some((q) => dist(q.p, p) < 6.5)) continue;
    const type = types[Math.floor(rand() * types.length)], s = 0.75 + rand() * 0.75;
    const t = norm(reject(norm([rand() - 0.5, rand() - 0.5, rand() - 0.5]), up));
    const pr = { type, pl: pl.i, p, up, t, s, hue: rand() };
    const C = (a, b, r, extra) => COLLIDERS[pl.i].push({ a, b, r, ...extra });
    const at = (h) => mad(p, up, h * s);
    if (type === 'tree') { C(at(0), at(4), 0.5 * s); C(at(5.6), at(5.6), 2.3 * s); }
    else if (type === 'rock') C(at(0.5), at(0.5), 1.9 * s);
    else if (type === 'shroom') { C(at(0), at(1.8), 0.6 * s); C(at(2.2), at(2.2), 1.9 * s, { bounce: 30 }); }
    else if (type === 'spike' || type === 'crystal') { C(at(0), at(3), 1.15 * s); C(at(3), at(6.4), 0.5 * s); }
    else if (type === 'sprinkle') C(add(at(0.5), mul(t, -1.8 * s)), add(at(0.5), mul(t, 1.8 * s)), 0.75 * s);
    else if (type === 'candle') C(at(0), at(6.5), 0.7 * s);
    else if (type === 'bean') C(add(at(0.7), mul(t, -1.6 * s)), add(at(0.7), mul(t, 1.6 * s)), 1.3 * s);
    else if (type === 'pillar') C(at(0), at(8), 1.2 * s);
    else if (type === 'column') C(at(0), at(5), 1.4 * s);
    else if (type === 'salt') C(at(0.8), at(0.8), 1.5 * s);
    else if (type === 'fork') C(at(0), at(9.5), 0.6 * s);
    PROPS.push(pr);
    mine.push(pr);
    n++;
  }
}

/** Distance from p to a capsule's surface, plus outward normal. */
export function capsuleDist(c, p) {
  const ab = sub(c.b, c.a), ap = sub(p, c.a), L = dot(ab, ab);
  const t = L > 1e-6 ? clamp(dot(ap, ab) / L, 0, 1) : 0;
  const v = [ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t], l = len(v);
  return { d: l - c.r, n: l > 1e-6 ? mul(v, 1 / l) : [0, 1, 0] };
}

/** Sphere-trace terrain + props. Returns {t, p, pl} or null. */
export function raycast(o, d, max = 260) {
  let t = 0;
  for (let i = 0; i < 160 && t < max; i++) {
    const p = mad(o, d, t), n = nearest(p);
    let h = n.d;
    if (h < 14) for (const c of COLLIDERS[n.pl.i]) { const q = capsuleDist(c, p).d; if (q < h) h = q; }
    if (h < 0.06) return { t, p, pl: n.pl };
    t += Math.max(h * 0.75, 0.05);
  }
  return null;
}

useWorld('drain');
