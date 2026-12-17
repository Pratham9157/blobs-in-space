// The things games are about: Big Mouths, the meatball, the golden duck, whoopee cushions.
import * as THREE from 'three';
import { MOUTHS, MAP, nearest, upAt } from '/shared/world.js';
import { MODES, TEAMS } from '/shared/modes.js';
import { WEAPONS } from '/shared/weapons.js';
import { buildHat, buildGun } from './chonk.js';

const Y = new THREE.Vector3(0, 1, 0), A = new THREE.Vector3(), B = new THREE.Vector3(), Q = new THREE.Quaternion();
const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, ...o });
const mesh = (g, m, x = 0, y = 0, z = 0) => { const a = new THREE.Mesh(g, m); a.position.set(x, y, z); a.castShadow = true; return a; };
const ball = new THREE.SphereGeometry(1, 20, 14);

function beam(color, h = 50) {
  return new THREE.Mesh(new THREE.CylinderGeometry(0.5, 1, h, 14, 1, true).translate(0, h / 2, 0),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
}

function bigMouth(team) {
  const g = new THREE.Group(), skin = std(TEAMS[team].color, { emissive: TEAMS[team].color, emissiveIntensity: 0.25 }), white = std(0xfffaf0, { roughness: 0.25 }), black = std(0x180c22);
  const lips = mesh(new THREE.TorusGeometry(4.6, 1.05, 12, 40).rotateX(Math.PI / 2), skin);
  const pit = mesh(new THREE.CircleGeometry(4.4, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x22060f }), 0, 0.85);
  pit.castShadow = false;
  const tongue = mesh(ball, std(0xff6f91), 0, 0.6, 1.2); tongue.scale.set(2, 0.7, 2.5);
  g.add(lips, pit, tongue);
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + 0.16, t = mesh(new THREE.BoxGeometry(0.95, 1.1, 0.5), white, Math.sin(a) * 3.75, 0.9, Math.cos(a) * 3.75); t.rotation.y = a; g.add(t); }
  const eyes = [-1, 1].map((s) => {
    const e = new THREE.Group();
    e.position.set(s * 2.2, 4.3, -5);
    e.add(mesh(new THREE.CylinderGeometry(0.35, 0.5, 4.4, 8), skin, 0, -2.2));
    const b = new THREE.Group(), w = mesh(ball, white), p = mesh(ball, black, 0, 0, 0.95);
    w.scale.setScalar(1.25); p.scale.setScalar(0.55); b.add(w, p); e.add(b);
    g.add(e);
    return b;
  });
  const ray = beam(TEAMS[team].color, 70); ray.scale.set(1.5, 1, 1.5);
  g.add(ray);
  return { g, lips, tongue, eyes, ray, chew: 0 };
}

export class Goals {
  constructor(scene) { this.scene = scene; this.root = new THREE.Group(); scene.add(this.root); this.traps = new Map(); this.drops = new Map(); this.mouths = []; }

  /** Set the pitch for a new game. */
  reset(mode) {
    this.root.traverse((o) => { o.geometry?.dispose?.(); });
    this.root.clear();
    this.traps.clear();
    this.drops.clear();
    this.mouths = []; this.ball = this.duck = null;
    if (MODES[mode].teams) this.mouths = [0, 1].map((t) => {
      const m = bigMouth(t), at = MOUTHS[t];
      m.g.position.set(...at.p);
      m.g.quaternion.setFromUnitVectors(Y, A.set(...at.up));
      this.root.add(m.g);
      return m;
    });
    if (mode === 'ball') {
      const g = new THREE.Group(), meat = std(0x8f4a2c, { roughness: 0.75, flatShading: true, emissive: 0x4a1c08, emissiveIntensity: 0.5 });
      const b = mesh(new THREE.IcosahedronGeometry(2.55, 2), meat), p = b.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) { A.fromBufferAttribute(p, i); A.multiplyScalar(1 + 0.05 * Math.sin(A.x * 5) * Math.sin(A.y * 6) * Math.sin(A.z * 5)); p.setXYZ(i, A.x, A.y, A.z); }
      b.geometry.computeVertexNormals();
      g.add(b);
      const sauce = std(0xd8321f, { roughness: 0.2 }), leaf = std(0x58b947);
      for (let i = 0; i < 11; i++) { A.randomDirection(); const s = mesh(ball, i % 3 ? sauce : leaf, A.x * 2.35, A.y * 2.35, A.z * 2.35); s.scale.setScalar(i % 3 ? 0.7 : 0.35); g.add(s); }
      this.ball = { g, ray: beam(0xffb35a), last: null };
      this.ball.ray.scale.set(1.6, 1, 1.6);
      this.root.add(g, this.ball.ray);
    }
    if (mode === 'duck') {
      const d = buildHat('duck');
      d.traverse((o) => { if (o.material && o.material.color.getHex() === 0xffd93b) o.material = std(0xffc933, { metalness: 0.5, roughness: 0.2, emissive: 0xff9a00, emissiveIntensity: 0.6 }); });
      d.scale.setScalar(2.4);
      this.duck = { g: new THREE.Group(), d, ray: beam(0xffc933) };
      this.duck.g.add(d, this.duck.ray);
      this.root.add(this.duck.g);
    }
  }

  chew(t) { if (this.mouths[t]) this.mouths[t].chew = 1; }

  addTrap({ id, p }, color) {
    const g = new THREE.Group(), m = std(0xe8485f, { roughness: 0.6 });
    const c = mesh(ball, m, 0, 0.12); c.scale.set(1.05, 0.34, 1.05);
    const n = mesh(new THREE.CylinderGeometry(0.2, 0.34, 0.9, 10).rotateX(Math.PI / 2), m, 0, 0.14, 1.3);
    const dot = mesh(ball, std(color, { emissive: color, emissiveIntensity: 0.5 }), 0, 0.44); dot.scale.set(0.35, 0.08, 0.35); // whose is it?
    g.add(c, n, dot);
    g.position.set(...p);
    g.quaternion.setFromUnitVectors(Y, A.set(...upAt(nearest(p).pl, p)));
    this.root.add(g);
    this.traps.set(id, g);
  }
  removeTrap(id) { const g = this.traps.get(id); if (g) { this.root.remove(g); this.traps.delete(id); } return !!g; }

  addDrop({ id, w, p }) {
    const g = new THREE.Group(), gun = buildGun(w), up = upAt(nearest(p).pl, p), c = new THREE.Color(WEAPONS[w].color);
    gun.scale.setScalar(1.9);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.09, 6, 30).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(1.8) }));
    ring.position.y = -0.7;
    const ray = beam(WEAPONS[w].color, 9); ray.position.y = -0.8;
    g.add(gun, ring, ray);
    g.position.set(...p);
    g.quaternion.setFromUnitVectors(Y, A.set(...up));
    g.userData = { gun, w, p };
    this.root.add(g);
    this.drops.set(id, g);
  }
  removeDrop(id) { const g = this.drops.get(id); if (g) { this.root.remove(g); this.drops.delete(id); } }
  /** The closest gun within reach that you do not already carry: { id, w, p } */
  dropNear(p, r, have) {
    let best = null, bd = r + 3.6;
    for (const [id, g] of this.drops) {
      const { w, p: q } = g.userData, d = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
      if (d < bd && !have.includes(w)) { bd = d; best = { id, w, p: q }; }
    }
    return best;
  }

  /** s: { ball: [x,y,z] | null, duck: [x,y,z] | null, look: point the eyes follow } */
  update(dt, t, s) {
    for (const m of this.mouths) {
      m.ray.visible = !s.look || m.g.position.distanceTo(B.set(...s.look)) > 16; // not in your face when you arrive
      m.chew = Math.max(0, m.chew - dt * 2.5);
      const k = 1 + Math.sin(t * 2) * 0.03 - Math.abs(Math.sin(m.chew * 12)) * 0.16 * Math.min(1, m.chew * 3);
      m.lips.scale.set(k, 1 + (1 - k) * 4, k);
      m.tongue.position.y = 0.65 + Math.sin(t * 3) * 0.12;
      if (s.look) for (const e of m.eyes) { B.set(...s.look); e.lookAt(B); }
    }
    if (this.ball) {
      const b = this.ball, on = !!s.ball;
      b.g.visible = b.ray.visible = on;
      if (on) {
        A.set(...s.ball);
        B.set(...upAt(nearest(s.ball).pl, s.ball));
        if (b.last) { // roll it by however far it moved
          const d = A.clone().sub(b.last), l = d.length();
          if (l > 1e-4 && l < 8) b.g.quaternion.premultiply(Q.setFromAxisAngle(B.clone().cross(d).normalize(), l / 2.6));
        }
        b.last = A.clone();
        b.g.position.copy(A);
        b.ray.position.copy(A);
        b.ray.quaternion.setFromUnitVectors(Y, B);
      } else b.last = null;
    }
    if (this.duck) {
      const { g, d } = this.duck;
      g.visible = !!s.duck;
      if (s.duck) {
        g.position.set(...s.duck);
        g.quaternion.setFromUnitVectors(Y, A.set(...upAt(nearest(s.duck).pl, s.duck)));
        d.rotation.y = t * 2; d.position.y = Math.abs(Math.sin(t * 3)) * 0.8;
      }
    }
    for (const { userData: { gun } } of this.drops.values()) { gun.rotation.y = t * 1.8; gun.position.y = 0.35 + Math.sin(t * 2.6 + gun.id) * 0.15; }
    for (const g of this.traps.values()) g.scale.y = 1 + Math.sin(t * 4 + g.id) * 0.08;
  }
}
