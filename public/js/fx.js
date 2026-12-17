// Goo, trails, explosions, pocket holes.
import * as THREE from 'three';
import { WEAPONS } from '/shared/weapons.js';
import { stepBullet } from '/shared/physics.js';
import { nearest, upAt } from '/shared/world.js';

const MAXP = 1100, MAXB = 600, TRAIL = 16;
const HC = new THREE.Color(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), D = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
const rnd = () => Math.random() * 2 - 1;

export class Fx {
  constructor(scene) {
    this.scene = scene;
    this.parts = [];
    this.goo = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 0.35, emissive: 0xffffff, emissiveIntensity: 0.05 }), MAXP);
    this.goo.frustumCulled = false; this.goo.count = 0;
    this.goo.setColorAt(0, new THREE.Color(1, 1, 1));
    scene.add(this.goo);

    this.bullets = new Map();
    this.heads = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshBasicMaterial(), MAXB);
    this.heads.frustumCulled = false; this.heads.count = 0;
    this.heads.setColorAt(0, new THREE.Color(1, 1, 1));
    scene.add(this.heads);
    this.colors = WEAPONS.map((w) => new THREE.Color(w.color));

    const g = new THREE.BufferGeometry();
    this.tp = new Float32Array(MAXB * TRAIL * 6 * 3);
    this.tc = new Float32Array(MAXB * TRAIL * 6 * 3);
    g.setAttribute('position', new THREE.BufferAttribute(this.tp, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.tc, 3).setUsage(THREE.DynamicDrawUsage));
    this.ribbon = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.ribbon.frustumCulled = false;
    scene.add(this.ribbon);

    this.shells = [];
    this.shellG = new THREE.IcosahedronGeometry(1, 3);
    this.ringG = new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2);
    this.wells = [];
    this.acc = 0;
  }

  // ---- particles ----
  puff(p, n, { color = 0xffffff, speed = 8, size = 0.2, life = 0.6, dir = null, spread = 1, glow = 1, grav = 18 } = {}) {
    const c = new THREE.Color(color).multiplyScalar(glow);
    for (let i = 0; i < n; i++) {
      if (this.parts.length >= MAXP) this.parts.shift();
      D.set(rnd(), rnd(), rnd()).normalize().multiplyScalar(spread * speed * (0.3 + Math.random() * 0.7));
      if (dir) D.x += dir[0] * speed, D.y += dir[1] * speed, D.z += dir[2] * speed;
      const up = grav ? upAt(nearest(p).pl, p) : [0, 0, 0];
      const l = life * (0.6 + Math.random() * 0.7);
      this.parts.push({ x: p[0], y: p[1], z: p[2], vx: D.x, vy: D.y, vz: D.z, s: size * (0.5 + Math.random()), l, L: l, c, gx: -up[0] * grav, gy: -up[1] * grav, gz: -up[2] * grav });
    }
  }
  suck(from, to, color) {
    const l = 0.22, c = new THREE.Color(color).multiplyScalar(1.5);
    for (let i = 0; i < 2; i++) {
      if (this.parts.length >= MAXP) this.parts.shift();
      const x = from[0] + rnd() * 0.7, y = from[1] + rnd() * 0.7, z = from[2] + rnd() * 0.7;
      this.parts.push({ x, y, z, vx: (to[0] - x) / l, vy: (to[1] - y) / l, vz: (to[2] - z) / l, s: 0.15 + Math.random() * 0.15, l, L: l, c, gx: 0, gy: 0, gz: 0 });
    }
  }

  boom(p, radius, color) {
    const m = new THREE.Mesh(this.shellG, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.position.set(...p);
    this.scene.add(m);
    this.shells.push({ m, t: 0, L: 0.38, r: radius });
    this.puff(p, 26, { color, speed: 17, size: 0.4, life: 0.8, glow: 1.4 });
    this.puff(p, 12, { color: 0xfff1d6, speed: 10, size: 0.6, life: 0.6 });
  }
  ring(p, up, radius, color) {
    const m = new THREE.Mesh(this.ringG, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.6), transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    m.position.set(...p);
    m.quaternion.setFromUnitVectors(Y, D.set(...up));
    this.scene.add(m);
    this.shells.push({ m, t: 0, L: 0.45, r: radius });
  }
  well(p, secs) {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(this.shellG, new THREE.MeshBasicMaterial({ color: 0x000000 })));
    for (let i = 0; i < 3; i++) {
      const t = new THREE.Mesh(new THREE.TorusGeometry(1.5 + i * 0.6, 0.07, 6, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xa66bff).multiplyScalar(2.4) }));
      t.rotation.set(i * 1.1, i * 2, 0);
      g.add(t);
    }
    g.position.set(...p);
    this.scene.add(g);
    this.wells.push({ g, p, t: secs });
  }

  // ---- bullets ----
  addBullet(b) {
    b.trail = [b.p];
    b.k = 0;
    this.bullets.set(b.id, b);
    if (this.bullets.size > MAXB) this.bullets.delete(this.bullets.keys().next().value);
  }
  rename(from, to) {
    const b = this.bullets.get(from);
    if (b) { this.bullets.delete(from); b.id = to; this.bullets.set(to, b); }
    return !!b;
  }
  impact(b, p) {
    const w = WEAPONS[b.w];
    if (!w.blast) this.puff(p, b.w === 2 || b.w === 8 ? 14 : 4, { color: w.color, speed: 6, size: 0.14, life: 0.35, glow: 1.3 });
  }
  clear() { this.bullets.clear(); for (const w of this.wells) this.scene.remove(w.g); this.wells = []; }

  update(dt, t, cam, targetPos) {
    // bullets run at the server's fixed rate so paths match exactly
    this.acc = Math.min(this.acc + dt, 0.2);
    while (this.acc >= 1 / 60) {
      this.acc -= 1 / 60;
      for (const [id, b] of this.bullets) {
        const was = b.rubber, r = stepBullet(b, 1 / 60, { targetPos });
        if (++b.k % 2 === 0 || b.rubber !== was) { b.trail.push(b.p); if (b.trail.length > TRAIL) b.trail.shift(); }
        if (r) { if (r === 1) this.impact(b, b.p); this.bullets.delete(id); }
      }
    }
    let n = 0, v = 0;
    const cx = cam.position.x, cy = cam.position.y, cz = cam.position.z, tp = this.tp, tc = this.tc;
    for (const b of this.bullets.values()) {
      if (n >= MAXB) break;
      const w = WEAPONS[b.w], c = this.colors[b.w];
      const e = this.acc, hx = b.p[0] + b.v[0] * e, hy = b.p[1] + b.v[1] * e, hz = b.p[2] + b.v[2] * e;
      const grow = w.perUnit ? 1 + Math.min(1.6, b.flown / 160) : 1, s = w.size * grow * (b.w === 4 ? 0.8 + Math.sin(t * 50 + b.id) * 0.2 : 1);
      D.set(b.v[0], b.v[1], b.v[2]).normalize();
      Q.setFromUnitVectors(Y, D);
      M.compose(P.set(hx, hy, hz), Q, S.set(s * 0.8, s * (w.kind === 'orbit' && !w.blast ? 1.7 : 1), s * 0.8));
      this.heads.setMatrixAt(n, M);
      const g = b.w === 5 ? 0.35 : 2.1;
      this.heads.setColorAt(n++, HC.setRGB(c.r * g + 0.35, c.g * g + 0.35, c.b * g + 0.35));
      const pts = b.trail, N = pts.length;
      let ax = hx, ay = hy, az = hz, lx = 0, ly = 0, lz = 0, first = true;
      for (let i = N - 1; i >= 0; i--) {
        const q = pts[i], dx = ax - q[0], dy = ay - q[1], dz = az - q[2], ex = cx - q[0], ey = cy - q[1], ez = cz - q[2];
        let sx = dy * ez - dz * ey, sy = dz * ex - dx * ez, sz = dx * ey - dy * ex;
        const l = Math.hypot(sx, sy, sz);
        if (l < 1e-4) continue;
        const f1 = (i + 1) / N, f0 = i / N, wd = s * 0.75;
        sx = (sx / l) * wd; sy = (sy / l) * wd; sz = (sz / l) * wd;
        if (first) { lx = sx; ly = sy; lz = sz; first = false; }
        const o = v * 3;
        tp[o] = ax + lx * f1; tp[o + 1] = ay + ly * f1; tp[o + 2] = az + lz * f1;
        tp[o + 3] = ax - lx * f1; tp[o + 4] = ay - ly * f1; tp[o + 5] = az - lz * f1;
        tp[o + 6] = q[0] + sx * f0; tp[o + 7] = q[1] + sy * f0; tp[o + 8] = q[2] + sz * f0;
        for (let k = 0; k < 3; k++) { tp[o + 9 + k] = tp[o + 6 + k]; tp[o + 12 + k] = tp[o + 3 + k]; }
        tp[o + 15] = q[0] - sx * f0; tp[o + 16] = q[1] - sy * f0; tp[o + 17] = q[2] - sz * f0;
        for (let k = 0; k < 6; k++) {
          const a = (k === 0 || k === 1 || k === 4 ? f1 : f0) * 0.95;
          tc[o + k * 3] = c.r * a; tc[o + k * 3 + 1] = c.g * a; tc[o + k * 3 + 2] = c.b * a;
        }
        v += 6; ax = q[0]; ay = q[1]; az = q[2]; lx = sx; ly = sy; lz = sz;
      }
      if (b.w === 3 && Math.random() < dt * 40) this.puff(b.p, 1, { color: 0xffd9a0, speed: 1.5, size: 0.3, life: 0.5, grav: 0 });
    }
    this.heads.count = n;
    this.heads.instanceMatrix.needsUpdate = true;
    this.heads.instanceColor.needsUpdate = true;
    const g = this.ribbon.geometry;
    g.setDrawRange(0, v);
    for (const a of [g.attributes.position, g.attributes.color]) { a.clearUpdateRanges(); a.addUpdateRange(0, v * 3); a.needsUpdate = true; }

    // goo
    let k = 0;
    Q.identity();
    this.parts = this.parts.filter((q) => (q.l -= dt) > 0);
    for (const q of this.parts) {
      q.vx += q.gx * dt; q.vy += q.gy * dt; q.vz += q.gz * dt;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      this.goo.setMatrixAt(k, M.compose(P.set(q.x, q.y, q.z), Q, S.setScalar(q.s * Math.min(1, (q.l / q.L) * 1.6))));
      this.goo.setColorAt(k++, q.c);
    }
    this.goo.count = k;
    this.goo.instanceMatrix.needsUpdate = true;
    this.goo.instanceColor.needsUpdate = true;

    this.shells = this.shells.filter((s) => {
      s.t += dt;
      const f = s.t / s.L;
      if (f >= 1) { this.scene.remove(s.m); s.m.material.dispose(); return false; }
      s.m.scale.setScalar(s.r * (1 - (1 - f) ** 3));
      s.m.material.opacity = (1 - f) * 0.75;
      return true;
    });
    this.wells = this.wells.filter((w) => {
      w.t -= dt;
      if (w.t <= 0) { this.scene.remove(w.g); return false; }
      w.g.children.forEach((c, i) => { if (i) { c.rotation.x += dt * (2 + i); c.rotation.y += dt * 3; } });
      w.g.scale.setScalar(Math.min(1, (3 - w.t) * 4 + 0.1) * (1 + Math.sin(t * 20) * 0.06));
      if (Math.random() < dt * 60) { const a = [w.p[0] + rnd() * 12, w.p[1] + rnd() * 12, w.p[2] + rnd() * 12]; this.suck(a, w.p, 0xa66bff); }
      return true;
    });
  }
}
