// The blob: body, googly eyes, hat, gun, tongue. Local axes: +x right, +y up, -z forward.
import * as THREE from 'three';
import { WEAPONS, HATS } from '/shared/weapons.js';
import { F } from '/shared/proto.js';

const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, ...o });
const mesh = (g, m, x = 0, y = 0, z = 0) => { const a = new THREE.Mesh(g, m); a.position.set(x, y, z); a.castShadow = true; return a; };
const ball = new THREE.SphereGeometry(1, 28, 20);
const small = new THREE.SphereGeometry(1, 14, 10);
const WHITE = std(0xffffff, { roughness: 0.2 }), BLACK = std(0x17101f, { roughness: 0.25 }), PINK = std(0xff6f91, { roughness: 0.3 });
const GOLD = std(0xffc933, { metalness: 0.6, roughness: 0.25, emissive: 0xff9a00, emissiveIntensity: 0.35 });

export function buildHat(kind) {
  const g = new THREE.Group(), cyl = (a, b, h, s = 18) => new THREE.CylinderGeometry(a, b, h, s);
  if (kind === 'cone') {
    const o = std(0xff7a1f);
    g.add(mesh(cyl(0.06, 0.42, 1), o, 0, 0.5), mesh(new THREE.BoxGeometry(1, 0.1, 1), o, 0, 0.02), mesh(cyl(0.2, 0.29, 0.22), WHITE, 0, 0.52));
  } else if (kind === 'propeller') {
    g.add(mesh(new THREE.SphereGeometry(0.55, 18, 8, 0, 6.3, 0, 1.57), std(0x3fa7ff)), mesh(cyl(0.05, 0.05, 0.3, 8), BLACK, 0, 0.65));
    const sp = new THREE.Group();
    sp.position.y = 0.8;
    sp.add(mesh(new THREE.BoxGeometry(1.1, 0.04, 0.18), std(0xff5a5f)), mesh(new THREE.BoxGeometry(0.18, 0.04, 1.1), std(0xffe14d)));
    g.add(sp);
    g.userData.spin = sp;
  } else if (kind === 'chef') {
    g.add(mesh(cyl(0.42, 0.4, 0.5), WHITE, 0, 0.22));
    for (let i = 0; i < 6; i++) g.add(mesh(small, WHITE, Math.cos(i * 1.05) * 0.3, 0.68, Math.sin(i * 1.05) * 0.3)), g.children.at(-1).scale.setScalar(0.33);
  } else if (kind === 'horns') {
    for (const s of [-1, 1]) { const h = mesh(new THREE.ConeGeometry(0.17, 0.75, 10), std(0xfff1d6), s * 0.5, 0.16, 0); h.rotation.z = -s * 0.55; g.add(h); }
  } else if (kind === 'tophat') {
    g.add(mesh(cyl(0.72, 0.72, 0.07, 24), BLACK), mesh(cyl(0.46, 0.42, 0.85, 24), BLACK, 0, 0.45), mesh(cyl(0.45, 0.44, 0.16, 24), std(0xff5a5f), 0, 0.15));
  } else if (kind === 'duck') {
    const y = std(0xffd93b);
    const b = mesh(small, y, 0, 0.3, 0); b.scale.set(0.38, 0.3, 0.48);
    const h = mesh(small, y, 0, 0.68, -0.3); h.scale.setScalar(0.25);
    const k = mesh(new THREE.ConeGeometry(0.12, 0.25, 8), std(0xff7a1f), 0, 0.65, -0.6); k.rotation.x = -Math.PI / 2;
    g.add(b, h, k);
    for (const s of [-1, 1]) { const e = mesh(small, BLACK, s * 0.13, 0.75, -0.49); e.scale.setScalar(0.045); g.add(e); }
  } else if (kind === 'cactus') {
    const c = std(0x3fa34d), cap = (r, l) => new THREE.CapsuleGeometry(r, l, 4, 10);
    const arm = mesh(cap(0.1, 0.3), c, 0.32, 0.62, 0), arm2 = mesh(cap(0.09, 0.2), c, -0.3, 0.45, 0);
    g.add(mesh(cyl(0.36, 0.28, 0.3), std(0xc8643c), 0, 0.12), mesh(cap(0.19, 0.6), c, 0, 0.62), arm, arm2);
  }
  return g;
}

export function buildGun(i) {
  const g = new THREE.Group(), w = WEAPONS[i], c = std(w.color, { emissive: w.color, emissiveIntensity: 0.18, roughness: 0.35 });
  const dark = std(0x2d2340, { roughness: 0.4, metalness: 0.3 }), grey = std(0xcfc6dd, { metalness: 0.4, roughness: 0.35 });
  const tube = (r1, r2, l, z, m, seg = 14) => { const t = mesh(new THREE.CylinderGeometry(r1, r2, l, seg), m, 0, 0, z); t.rotation.x = -Math.PI / 2; return t; };
  const box = (x, y, z, px, py, pz, m) => mesh(new THREE.BoxGeometry(x, y, z), m, px, py, pz);
  const orb = (r, x, y, z, m) => { const s = mesh(small, m, x, y, z); s.scale.setScalar(r); return s; };
  g.add(box(0.1, 0.28, 0.14, 0, -0.2, 0.12, dark));
  if (i === 0) g.add(orb(0.2, 0, 0.03, 0.05, c), tube(0.07, 0.12, 0.6, -0.35, dark), tube(0.11, 0.09, 0.1, -0.66, c), orb(0.13, 0, 0.24, 0.08, grey));
  if (i === 1) g.add(tube(0.3, 0.1, 0.45, -0.5, c, 18), box(0.2, 0.22, 0.55, 0, 0, 0, dark), tube(0.24, 0.24, 0.03, -0.71, BLACK, 18), orb(0.1, 0, 0.16, 0.1, c));
  if (i === 2) g.add(tube(0.055, 0.07, 1.5, -0.65, grey), box(0.16, 0.2, 0.6, 0, 0, 0.1, c), tube(0.1, 0.1, 0.4, 0.02, dark), tube(0.1, 0.1, 0.12, -1.42, c), box(0.12, 0.16, 0.3, 0, -0.06, 0.5, dark)), (g.children[3].position.y = 0.19);
  if (i === 3) g.add(tube(0.25, 0.22, 1.0, -0.25, c, 18), tube(0.3, 0.3, 0.12, -0.76, dark, 18), tube(0.2, 0.2, 0.03, -0.83, BLACK, 18), tube(0.16, 0.28, 0.2, 0.32, dark, 18));
  if (i === 4) {
    for (let k = 0; k < 4; k++) g.add(tube([0.16, 0.25, 0.25, 0.16][k], [0.16, 0.25, 0.25, 0.16][k], 0.15, 0.15 - k * 0.15, k % 2 ? dark : c, 18));
    g.add(tube(0.09, 0.12, 0.2, -0.46, BLACK));
  }
  if (i === 5) g.add(orb(0.26, 0, 0.04, -0.25, BLACK), box(0.16, 0.16, 0.5, 0, -0.06, 0.1, dark)), [0, 1].forEach((k) => { const t = mesh(new THREE.TorusGeometry(0.34, 0.035, 8, 28), c, 0, 0.04, -0.25); t.rotation.set(k * 1.2, 0.6 + k, 0); g.add(t); });
  if (i === 6) g.add(box(0.2, 0.24, 0.6, 0, 0, 0, grey), tube(0.05, 0.05, 0.5, -0.45, dark), orb(0.13, 0, 0, -0.74, c), mesh(new THREE.TorusGeometry(0.2, 0.04, 8, 20), c, 0, 0, -0.5));
  if (i === 7) g.add(tube(0.36, 0.1, 0.4, -0.5, c, 18), orb(0.26, 0, 0.02, 0.05, dark), tube(0.3, 0.3, 0.03, -0.69, BLACK, 18), mesh(new THREE.TorusGeometry(0.27, 0.06, 8, 18), grey, 0, 0, 0.05));
  if (i === 8) { // a bowling ball with finger holes, in a sling
    g.add(orb(0.36, 0, 0.05, -0.35, c), tube(0.3, 0.34, 0.3, -0.12, dark, 18), box(0.14, 0.14, 0.5, 0, -0.06, 0.2, grey));
    for (const [x, y] of [[-0.09, 0.14], [0.09, 0.14], [0, 0]]) g.add(orb(0.055, x, y + 0.05, -0.69, BLACK));
  }
  if (i === 9) { const b = orb(0.4, 0, 0, -0.3, c); b.scale.set(0.42, 0.17, 0.42); g.add(b, tube(0.15, 0.08, 0.36, -0.82, c, 12), tube(0.1, 0.1, 0.02, -1, BLACK, 12), box(0.14, 0.14, 0.4, 0, -0.06, 0.2, dark)); }
  g.userData.muzzle = [0.7, 0.75, 1.5, 0.85, 0.6, 0.5, 0.85, 0.7, 0.75, 1][i];
  return g;
}

function nameSprite(name, color) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 96;
  const x = c.getContext('2d');
  x.font = '900 52px "Segoe UI Black","Arial Rounded MT Bold",system-ui,sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
  x.lineWidth = 12; x.strokeStyle = '#1b1030'; x.strokeText(name, 256, 50);
  x.fillStyle = '#' + new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.35).getHexString(); x.fillText(name, 256, 50);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false, transparent: true }));
  s.scale.set(5.2, 0.98, 1);
  return s;
}

const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), M = new THREE.Matrix4(), T = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

export class Chonk {
  constructor(scene, { name, color, hat }, showName = true) {
    this.scene = scene;
    this.color = color;
    this.root = new THREE.Group();
    this.body = new THREE.Group(); // rolls and squashes
    this.root.add(this.body);
    this.skin = std(color, { roughness: 0.38 });
    const lite = std(new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.45));
    this.blob = mesh(ball, this.skin);
    const belly = mesh(ball, lite, 0, -0.16, -0.2); belly.scale.set(0.72, 0.68, 0.84);
    this.body.add(this.blob, belly);

    this.face = new THREE.Group();
    this.body.add(this.face);
    this.pupils = [];
    for (const s of [-1, 1]) {
      const e = mesh(small, WHITE, s * 0.36, 0.38, -0.78); e.scale.setScalar(0.27 + (s > 0 ? 0.03 : 0));
      const p = mesh(small, BLACK, s * 0.36, 0.38, -1.0); p.scale.setScalar(0.12);
      this.face.add(e, p);
      this.pupils.push(p);
      p.userData.home = p.position.clone();
    }
    this.mouth = mesh(small, BLACK, 0, 0.02, -0.97);
    this.face.add(this.mouth);

    this.feet = [-1, 1].map((s) => { const f = mesh(small, this.skin, s * 0.45, -0.88, -0.1); f.scale.set(0.3, 0.17, 0.42); this.root.add(f); return f; });

    this.hat = buildHat(hat);
    this.hat.position.y = 0.9;
    this.body.add(this.hat);
    this.crown = new THREE.Group();
    this.crown.add(mesh(new THREE.CylinderGeometry(0.5, 0.42, 0.26, 10, 1, true), GOLD));
    GOLD.side = THREE.DoubleSide;
    for (let i = 0; i < 5; i++) this.crown.add(mesh(new THREE.ConeGeometry(0.13, 0.34, 4), GOLD, Math.cos(i * 1.257) * 0.46, 0.26, Math.sin(i * 1.257) * 0.46));
    this.crown.visible = false;
    this.root.add(this.crown);
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.9, 60, 12, 1, true).translate(0, 31, 0),
      new THREE.MeshBasicMaterial({ color: 0xffc933, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.beam.visible = false;
    this.root.add(this.beam);

    // worn on the head: the golden duck, or somebody's bomb
    this.duck = buildHat('duck');
    this.duck.traverse((o) => { if (o.isMesh && o.material.color.getHex() === 0xffd93b) o.material = GOLD; });
    this.duck.scale.setScalar(1.7);
    this.bomb = new THREE.Group();
    const shell = mesh(ball, std(0x1d1626, { roughness: 0.25, emissive: 0xff2200, emissiveIntensity: 0 }), 0, 0.75); shell.scale.setScalar(0.75);
    this.spark = mesh(small, new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2, 0.4) }), 0.3, 1.95); this.spark.scale.setScalar(0.14);
    this.bomb.add(shell, mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.25, 10), std(0x8a7f99), 0.06, 1.5), mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.4, 6), std(0xe8d8b8), 0.18, 1.75), this.spark);
    this.bomb.userData.shell = shell;
    this.duck.visible = this.bomb.visible = false;
    this.root.add(this.duck, this.bomb);

    this.arm = new THREE.Group();
    this.arm.position.set(0.92, -0.08, -0.35);
    this.arm.scale.setScalar(1.05);
    this.root.add(this.arm);
    this.guns = WEAPONS.map((_, i) => { const g = buildGun(i); g.visible = false; this.arm.add(g); return g; });

    this.bubble = new THREE.Mesh(ball, new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.bubble.scale.setScalar(1.45);
    this.root.add(this.bubble);

    this.tag = showName && name ? nameSprite(name, color) : null;
    if (this.tag) scene.add(this.tag);
    this.tongue = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 8).translate(0, 0.5, 0), PINK);
    this.tongueTip = new THREE.Mesh(small, PINK);
    this.tongue.visible = this.tongueTip.visible = false;
    scene.add(this.tongue, this.tongueTip);
    scene.add(this.root);

    this.r = 1; this.spin = 0; this.squash = 0; this.squashV = 0; this.walk = 0; this.kick = 0; this.scream = 0; this.flash = 0; this.blink = 2;
    this.last = null; this.vel = new THREE.Vector3(); this.lickP = null; this.lickT = 0;
  }

  /** st: {p, up, look, r, flags, wep, tongue, alive, safe, leader} */
  update(dt, t, st) {
    const on = st.alive;
    this.root.visible = on;
    if (this.tag) this.tag.visible = on;
    if (!on) { this.tongue.visible = this.tongueTip.visible = false; this.last = null; return; }
    const p = T.set(st.p[0], st.p[1], st.p[2]);
    if (this.last) { X.copy(p).sub(this.last).divideScalar(Math.max(dt, 1e-3)); if (X.length() < 150) this.vel.lerp(X, Math.min(1, dt * 12)); else this.vel.set(0, 0, 0); this.last.copy(p); } else this.last = p.clone();
    this.r += (st.r - this.r) * Math.min(1, dt * 9);
    const r = this.r;

    Y.set(st.up[0], st.up[1], st.up[2]);
    Z.set(st.look[0], st.look[1], st.look[2]);
    const pitch = Math.asin(THREE.MathUtils.clamp(Z.dot(Y), -1, 1));
    Z.addScaledVector(Y, -Z.dot(Y)).normalize().negate(); // local +z is backwards
    X.crossVectors(Y, Z).normalize();
    this.root.matrixAutoUpdate = true;
    this.root.quaternion.setFromRotationMatrix(M.makeBasis(X, Y, Z));
    this.root.position.copy(p);
    this.root.scale.setScalar(r);

    const roll = !!(st.flags & F.ROLL), ground = !!(st.flags & F.GROUND), slam = !!(st.flags & F.SLAM);
    const vy = this.vel.dot(Y), vf = -this.vel.dot(Z), vx = this.vel.dot(X), sp = Math.hypot(vf, vx);

    // jelly spring
    const want = slam ? 0.28 : ground ? 0 : THREE.MathUtils.clamp(vy * 0.012, -0.12, 0.25);
    this.squashV += ((want - this.squash) * 190 - this.squashV * 11) * Math.min(dt, 0.033);
    this.squash = THREE.MathUtils.clamp(this.squash + this.squashV * Math.min(dt, 0.033), -0.45, 0.5);
    const sy = 1 + this.squash, sx = 1 / Math.sqrt(sy);
    if (roll) {
      this.spin -= (Math.max(sp, 4) / r) * dt;
      this.body.scale.setScalar(1);
      this.body.rotation.set(this.spin, 0, 0);
    } else {
      this.spin *= Math.exp(-dt * 14);
      this.body.scale.set(sx, sy, sx);
      this.body.rotation.set(this.spin % 6.283 + THREE.MathUtils.clamp(-vf * 0.008, -0.25, 0.25), 0, THREE.MathUtils.clamp(-vx * 0.01, -0.2, 0.2));
    }
    this.walk += (sp / r) * dt * 1.5;
    this.feet.forEach((f, i) => {
      f.visible = !roll;
      const a = this.walk * 2 + i * Math.PI, k = ground ? Math.min(1, sp / 6) : 0.4;
      f.position.z = -0.1 + Math.sin(a) * 0.38 * k;
      f.position.y = -0.88 + Math.max(0, Math.cos(a)) * 0.22 * k;
    });

    this.face.rotation.x = pitch * 0.45;
    this.blink -= dt;
    if (this.blink < 0) this.blink = 2 + Math.random() * 4;
    this.pupils.forEach((q, i) => {
      const h = q.userData.home;
      q.position.set(h.x + THREE.MathUtils.clamp(vx * 0.004, -0.06, 0.06), h.y + pitch * 0.08 - this.squashV * 0.01, h.z);
      q.scale.setScalar((this.scream > 0 ? 0.06 : 0.12) * (i ? 1.15 : 1));
      q.scale.y *= this.blink < 0.12 ? 0.1 : 1;
    });
    this.scream = Math.max(0, this.scream - dt);
    const fire = !!(st.flags & F.FIRE) && st.wep === 7;
    const open = this.scream > 0 ? 1 : st.tongue || this.lickT > 0 ? 0.7 : 0.15;
    this.mouth.scale.set(0.2 + open * 0.12, 0.05 + open * 0.28, 0.09);

    // gun
    this.kick *= Math.exp(-dt * 12);
    this.guns.forEach((g, i) => { g.visible = !roll && i === st.wep; });
    this.arm.rotation.x = pitch + this.kick * 0.5;
    this.arm.position.z = -0.35 + this.kick * 0.35 + (fire ? Math.sin(t * 60) * 0.03 : 0);
    if (this.hat.userData.spin) this.hat.userData.spin.rotation.y = t * (4 + sp);

    this.flash = Math.max(0, this.flash - dt * 6);
    this.skin.emissive.setRGB(this.flash, this.flash, this.flash);
    this.crown.visible = !!st.leader;
    this.duck.visible = st.carry === 'duck';
    this.bomb.visible = st.carry === 'bomb';
    const top = this.hat.children.length ? 1.6 : 0.95;
    this.duck.position.y = this.bomb.position.y = top;
    if (st.carry === 'duck') this.duck.rotation.z = Math.sin(t * 6) * 0.08;
    if (st.carry === 'bomb') { // blinks faster as the fuse runs down
      const k = Math.max(0, Math.sin(st.fuse < 2 ? t * 40 : t * (6 + 60 / (st.fuse + 1.5))));
      this.bomb.userData.shell.material.emissiveIntensity = k * 2;
      this.bomb.scale.setScalar(1 + k * 0.12);
      this.spark.scale.setScalar(0.1 + Math.random() * 0.12);
    }
    this.beam.visible = (!!st.leader || !!st.carry) && !st.self; // would block the leader's own view
    this.beam.material.color.setHex(st.carry === 'bomb' ? 0xff3a2a : 0xffc933);
    this.crown.position.y = 1.55 + (this.hat.children.length ? 0.6 : 0) + Math.sin(t * 2.5) * 0.06;
    this.crown.rotation.y = t;
    this.beam.scale.set(1, 1 / Math.max(1, r * 0.5), 1);
    this.bubble.visible = !!st.safe;
    if (this.tag) this.tag.position.copy(p).addScaledVector(Y, r * 1.2 + 1.3 + (st.leader || st.carry ? r * 1.5 : 0));

    // tongue
    this.lickT -= dt;
    const tip = st.tongue || (this.lickT > 0 ? this.lickP : null);
    this.tongue.visible = this.tongueTip.visible = !!tip;
    if (tip) {
      const a = X.copy(p).addScaledVector(Z, -r * 0.8), b = this.tongueTip.position.set(tip[0], tip[1], tip[2]);
      const l = a.distanceTo(b), th = 0.1 * r + 0.05;
      this.tongue.position.copy(a);
      this.tongue.quaternion.setFromUnitVectors(UP, Z.copy(b).sub(a).normalize());
      this.tongue.scale.set(th, l, th);
      this.tongueTip.scale.setScalar(th * 2.4);
    }
  }
  bump(v) { this.squashV += v; }
  muzzle(wep, out) { return this.guns[wep].localToWorld(out.set(0, 0, -this.guns[wep].userData.muzzle)); }
  dispose() {
    this.scene.remove(this.root, this.tongue, this.tongueTip);
    if (this.tag) { this.scene.remove(this.tag); this.tag.material.map.dispose(); this.tag.material.dispose(); }
    this.skin.dispose();
  }
}

/** Little pictures, drawn once: every gun, and a head in every hat. */
export function icons(skin) {
  const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  const s = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
  s.add(new THREE.HemisphereLight(0xffffff, 0xb08fd0, 3.2));
  const d = new THREE.DirectionalLight(0xffffff, 2.5);
  d.position.set(3, 5, 1);
  s.add(d);
  const shoot = (o) => { s.add(o); r.render(s, cam); const u = r.domElement.toDataURL(); s.remove(o); return u; };
  const view = (w, h, ...at) => { r.setSize(w, h, false); cam.top = h / w; cam.bottom = -h / w; cam.updateProjectionMatrix(); cam.position.set(...at); cam.lookAt(0, 0, 0); };
  view(176, 104, 6, 1.6, -2);
  const guns = WEAPONS.map((_, i) => {
    const g = buildGun(i), b = new THREE.Box3().setFromObject(g), c = b.getCenter(new THREE.Vector3()), z = b.getSize(new THREE.Vector3());
    g.scale.setScalar(1.65 / Math.max(z.z, z.y * 1.6));
    g.position.copy(c).multiplyScalar(-g.scale.x);
    return shoot(g);
  });
  view(96, 96, 2.2, 0.9, -6);
  const hats = HATS.map((h) => {
    const g = new THREE.Group(), hat = buildHat(h);
    hat.position.y = 0.9;
    g.add(mesh(ball, std(skin, { roughness: 0.4 })), hat);
    for (const x of [-0.36, 0.36]) { const e = mesh(small, WHITE, x, 0.38, -0.78), p = mesh(small, BLACK, x, 0.38, -1); e.scale.setScalar(0.28); p.scale.setScalar(0.12); g.add(e, p); }
    g.scale.setScalar(0.6); g.position.y = -0.36;
    return shoot(g);
  });
  r.dispose();
  r.forceContextLoss();
  return { guns, hats };
}
