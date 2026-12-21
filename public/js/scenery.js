// Builds the visible world out of the same distance fields the physics uses.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { MAP, PLANETS, PROPS, PADS, HOLE, nearest, project, upAt, heightAt, localToWorld, knotAt } from '/shared/world.js';

const C = (h) => new THREE.Color(h);
const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);

const PAL = {
  grass: { low: C(0xd9b36a), mid: C(0x58b947), alt: C(0x7ccf4f), high: C(0xb9e86b) },
  ice: { low: C(0x3aa7e0), mid: C(0xd6f1ff), alt: C(0xb4e0fa), high: C(0xffffff) },
  donut: { dough: C(0xd9954f), dough2: C(0xc67f3c), icing: C(0xff6fae), icing2: C(0xff8fc2) },
  jelly: { a: C(0x8a4dff), b: C(0xb56bff) },
  cube: { a: C(0x2fb8a6), b: C(0x289a90), top: C(0xffc94a), top2: C(0xf5b52e) },
  lava: { rock: C(0x4a3440), rock2: C(0x5c3f48), high: C(0x7a5358), lava: new THREE.Color(3.2, 0.75, 0.08), lava2: new THREE.Color(3.8, 1.25, 0.12) },
  coffee: { rock: C(0xfff0d2), rock2: C(0xf0d8ae), high: C(0xffffff), lava: new THREE.Color(0.95, 0.3, 0.05), lava2: new THREE.Color(0.6, 0.17, 0.03) },
};
// planets whose colour only depends on height: [low, mid, mid2, high], low below h0, high above h1
const PLAIN = {
  geode: [[0x2fd9c8, 0x6a4bd0, 0x7a58e0, 0xff9be8], -0.5, 2.2],
  lamp: [[0xffc24a, 0xffd25e, 0xffc24a, 0xfff0a0], -0.3, 0.3],
  sausage: [[0x5a2418, 0xd0603c, 0xc4552f, 0xe07a4c], -0.45, 0.3],
  berry: [[0x2b2f7a, 0x4a55c8, 0x5560d6, 0x6f7cf0], -0.6, 0.35],
  pretzel: [[0x8a4316, 0xb5611f, 0xc06c26, 0xd98a3a], -0.22, 0.3],
  cheese: [[0xd98a1c, 0xffcc3d, 0xffd65c, 0xffe07a], -0.9, 9],
};
const TINTS = [[0x7d9a2c, 0xa8c13c], [0x6b2f78, 0x8d3f9c], [0x4a3024, 0x6a4632], [0xff6f5a, 0xff8f74], [0x54b94a, 0x7ad85e], [0x8e4630, 0xab5a3c], [0xffc6dd, 0xffe3ee], [0x8fd13a, 0xb7ec55], [0xe0a45a, 0xf0bd78], [0xd8dfe8, 0xf2f5f8]];

function planetColor(pl, p, up, rnd) {
  const h = heightAt(pl, p), P = PAL[pl.kind], c = new THREE.Color();
  const b = pl.b, ny = up[0] * b[1][0] + up[1] * b[1][1] + up[2] * b[1][2];
  switch (pl.kind) {
    case 'grass':
      c.copy(rnd > 0.5 ? P.mid : P.alt);
      if (h < -0.7) c.lerp(P.low, Math.min(1, (-h - 0.7) * 1.4));
      if (h > 2) c.lerp(P.high, Math.min(1, (h - 2) / 3));
      break;
    case 'ice':
      c.copy(rnd > 0.5 ? P.mid : P.alt);
      if (h < -0.4) c.lerp(P.low, Math.min(1, -h / 3));
      if (h > 0.8) c.lerp(P.high, 0.8);
      break;
    case 'donut':
      if (h > 0.5) c.copy(rnd > 0.5 ? P.icing : P.icing2);
      else c.copy(rnd > 0.5 ? P.dough : P.dough2);
      break;
    case 'jelly': c.copy(P.a).lerp(P.b, rnd * 0.6 + (ny * 0.5 + 0.5) * 0.4); break;
    case 'cube':
      if (h > 1.2) c.copy(rnd > 0.5 ? P.top : P.top2);
      else c.copy(rnd > 0.5 ? P.a : P.b);
      break;
    case 'toast':
      if (Math.abs(ny) < 0.93) c.copy(C(rnd > 0.5 ? 0xa8602a : 0x9a5524));
      else if (ny > 0 && h > 1.25) c.copy(C(0xffe066));
      else c.copy(C(rnd > 0.5 ? 0xf0c684 : 0xe8ba74)).lerp(C(0xb87536), THREE.MathUtils.clamp(h > 0.6 ? (h - 0.6) * 1.5 : -h * 0.7, 0, 0.8));
      break;
    case 'egg':
      c.copy(h > 1.1 && ny > 0.3 ? C(rnd > 0.5 ? 0xffa51f : 0xff9a14) : C(rnd > 0.5 ? 0xfffdf6 : 0xf2efe4));
      if (Math.abs(ny) < 0.8) c.lerp(C(0xe0b070), 0.6);
      break;
    case 'pancake':
      if (Math.abs(ny) < 0.9) c.copy(C(rnd > 0.5 ? 0xf2cf8a : 0xe8c078));
      else c.copy(ny > 0 && h > 1 ? C(0xffe98a) : C(rnd > 0.5 ? 0xb85f16 : 0xc46a1c));
      break;
    case 'crumb': { const t = TINTS[pl.tint]; c.copy(C(t[0])).lerp(C(t[1]), THREE.MathUtils.clamp(0.5 + h * 0.35 + (rnd - 0.5) * 0.4, 0, 1)); break; }
    case 'coffee':
    case 'lava':
      if (h <= pl.lava + 0.06) c.copy(rnd > 0.6 ? P.lava2 : P.lava);
      else { c.copy(rnd > 0.5 ? P.rock : P.rock2); if (h > 2.5) c.lerp(P.high, 0.7); }
      break;
    default: {
      const [[lo, a, b2, hi], h0, h1] = PLAIN[pl.kind];
      c.copy(C(rnd > 0.5 ? a : b2));
      if (h < h0) c.lerp(C(lo), Math.min(1, (h0 - h) * 2.5));
      if (h > h1) c.lerp(C(hi), Math.min(1, (h - h1) * 0.5));
    }
  }
  return c;
}

function planetMesh(pl) {
  let g;
  const bare = (x) => mergeVertices(x.deleteAttribute('uv').deleteAttribute('normal'), 1e-3);
  if (pl.shape === 'sphere' || pl.shape === 'hollow') g = mergeVertices(new THREE.IcosahedronGeometry(pl.R, Math.round(pl.R * 0.85)).deleteAttribute('uv').deleteAttribute('normal'), 1e-3);
  else if (pl.shape === 'torus') g = mergeVertices(new THREE.TorusGeometry(pl.R, pl.r, 46, 124).rotateX(Math.PI / 2).deleteAttribute('uv').deleteAttribute('normal'), 1e-3);
  else if (pl.shape === 'capsule') g = bare(new THREE.CapsuleGeometry(pl.r, pl.h * 2, 12, 34, 40));
  else if (pl.shape === 'knot') {
    const path = new (class extends THREE.Curve { getPoint(t, o = new THREE.Vector3()) { const p = knotAt({ ...pl, c: [0, 0, 0], b: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] }, t); return o.set(...p); } })();
    g = bare(new THREE.TubeGeometry(path, 260, pl.r, 26, true));
  } else {
    const h = pl.shape === 'disc' ? [pl.R, pl.h, pl.R] : pl.h, s = h.map((x) => (x + pl.r) * 2), n = s.map((x) => Math.max(5, Math.min(44, Math.round(x / 1.45))));
    g = bare(new THREE.BoxGeometry(...s, ...n));
    if (pl.shape === 'disc') { // squeeze the square plate into a round one
      const p = g.attributes.position, k = pl.R + pl.r;
      for (let i = 0; i < p.count; i++) { const x = p.getX(i) / k, z = p.getZ(i) / k; p.setX(i, x * Math.sqrt(1 - z * z / 2) * k); p.setZ(i, z * Math.sqrt(1 - x * x / 2) * k); }
    }
  }
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const p = project(pl, localToWorld(pl, [pos.getX(i), pos.getY(i), pos.getZ(i)]));
    pos.setXYZ(i, p[0], p[1], p[2]);
  }
  g = g.toNonIndexed();
  if (pl.shape === 'hollow') { // we live on the inside, so turn every triangle round
    const a = g.attributes.position.array;
    for (let i = 0; i < a.length; i += 9) for (let k = 0; k < 3; k++) { const x = a[i + 3 + k]; a[i + 3 + k] = a[i + 6 + k]; a[i + 6 + k] = x; }
  }
  const q = g.attributes.position, col = new Float32Array(q.count * 3);
  for (let i = 0; i < q.count; i += 3) {
    const m = [0, 1, 2].map((k) => (q.array[i * 3 + k] + q.array[i * 3 + 3 + k] + q.array[i * 3 + 6 + k]) / 3);
    const rnd = Math.abs(Math.sin(m[0] * 12.9 + m[1] * 78.2 + m[2] * 37.7) * 43758.5) % 1;
    const c = planetColor(pl, m, upAt(pl, m), rnd);
    for (let k = 0; k < 3; k++) col.set([c.r, c.g, c.b], (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, flatShading: true,
    roughness: pl.ice ? 0.34 : pl.kind === 'jelly' ? 0.25 : ['donut', 'pretzel', 'sausage', 'egg', 'berry', 'pancake'].includes(pl.kind) ? 0.45 : 0.9, metalness: 0,
  });
  if (pl.kind === 'jelly') { mat.emissive = C(0x3a0f8a); mat.emissiveIntensity = 0.5; }
  if (pl.kind === 'lamp') { mat.emissive = C(0xffb030); mat.emissiveIntensity = 0.9; }
  if (pl.kind === 'geode') { mat.emissive = C(0x2a1466); mat.emissiveIntensity = 0.6; }
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = true;
  m.castShadow = pl.shape !== 'hollow' && pl.kind !== 'lamp';
  return m;
}

const paint = (g, color, mul = 1) => {
  g = g.index ? g.toNonIndexed() : g;
  g.deleteAttribute('uv');
  const c = new THREE.Color(color).multiplyScalar(mul), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
};
const CANDY = [0x35d0ff, 0xffe14d, 0x6ee05a, 0xff5a5f, 0xffffff, 0x8b6bff];

function propGeometry(pr) {
  const { type, s, hue } = pr, parts = [];
  const cyl = (r1, r2, h, y, c, seg = 7) => parts.push(paint(new THREE.CylinderGeometry(r1, r2, h, seg).translate(0, y, 0), c));
  const ball = (r, y, c, d = 1, x = 0, z = 0) => parts.push(paint(new THREE.IcosahedronGeometry(r, d).translate(x, y, z), c));
  const along = (g) => g.rotateZ(Math.PI / 2); // y axis -> x axis (the prop's tangent)
  if (type === 'tree') {
    cyl(0.32, 0.55, 5, 2, 0x8a5a3a);
    const c = hue > 0.8 ? 0xff9bbd : hue > 0.5 ? 0x3f9e4a : 0x2f8f5b;
    ball(2.3, 5.6, c); ball(1.5, 6.9, c, 1, 0.9, 0.3);
  } else if (type === 'rock') {
    const c = { grass: 0x9aa0a8, ice: 0x8fc7e8, cube: 0xff7a59, lava: 0x33242e, geode: 0x4a3690, toast: 0xe8402e, egg: 0x3a3a40, sausage: 0x5aa83c, pancake: 0x4a55c8, cheese: 0x8b3f9c, crumb: 0xe8d8b8 }[PLANETS[pr.pl].kind] ?? 0x9aa0a8; // on breakfast they are tomatoes, peas and blueberries
    parts.push(paint(new THREE.IcosahedronGeometry(1.95, 1).scale(1, 0.95, 1).translate(0, 0.5, 0), c));
  } else if (type === 'shroom') {
    cyl(0.45, 0.65, 2.2, 1, 0xfff1d6);
    parts.push(paint(new THREE.SphereGeometry(2, 12, 7, 0, 6.3, 0, 1.7).translate(0, 2, 0), 0xff3b5c));
    for (let i = 0; i < 5; i++) ball(0.34, 3.35, 0xfff1d6, 1, Math.cos(i * 1.26) * 1.25, Math.sin(i * 1.26) * 1.25);
  } else if (type === 'spike') {
    cyl(0, 1.3, 7, 3, 0xa8e4ff, 5); cyl(0, 0.7, 3.6, 1.4, 0xd9f5ff, 5);
    parts[1].translate(1, 0, 0.5);
  } else if (type === 'crystal') {
    const c = [0x35e8ff, 0xff6bd6, 0x8dff9a, 0xffd166][Math.floor(hue * 4)];
    for (const [r, h, x, z, k] of [[1.15, 6.6, 0, 0, 1.15], [0.75, 4, 0.95, 0.4, 0.9], [0.6, 3, -0.7, 0.75, 0.8]])
      parts.push(paint(new THREE.CylinderGeometry(r * 0.7, r * 0.55, h * 0.72, 6).translate(x, h * 0.36 - 0.4, z), c, k), paint(new THREE.ConeGeometry(r * 0.7, h * 0.28, 6).translate(x, h * 0.86 - 0.4, z), c, k * 1.25));
  } else if (type === 'salt') {
    parts.push(paint(new THREE.BoxGeometry(2.3, 2.3, 2.3).rotateX(0.5 + hue).rotateZ(hue * 3).translate(0, 0.8, 0), 0xffffff, 1.05));
  } else if (type === 'fork') {
    const st = 0xc9ced8;
    for (const x of [-0.75, -0.25, 0.25, 0.75]) parts.push(paint(new THREE.BoxGeometry(0.2, 2.6, 0.22).translate(x, 0.6, 0), st));
    parts.push(paint(new THREE.BoxGeometry(1.75, 1.2, 0.26).translate(0, 2.3, 0), st)); cyl(0.2, 0.34, 4.5, 5, st, 8); cyl(0.5, 0.34, 3, 8.4, hue > 0.5 ? 0xff5fa2 : 0x2fb8a6, 8);
  } else if (type === 'sprinkle') {
    parts.push(paint(along(new THREE.CapsuleGeometry(0.75, 3.6, 4, 9)).translate(0, 0.5, 0), CANDY[Math.floor(hue * 6)]));
  } else if (type === 'candle') {
    cyl(0.7, 0.7, 6.6, 3.2, hue > 0.5 ? 0x6fd3ff : 0xffd84d, 10);
    cyl(0.76, 0.76, 0.5, 2, 0xffffff, 10); cyl(0.76, 0.76, 0.5, 4, 0xffffff, 10);
    parts.push(paint(new THREE.SphereGeometry(0.42, 8, 6).scale(1, 1.8, 1).translate(0, 7.4, 0), 0xffb02e, 3.4));
  } else if (type === 'bean') {
    parts.push(paint(along(new THREE.CapsuleGeometry(1.3, 3.2, 5, 12)).translate(0, 0.7, 0), CANDY[Math.floor(hue * 6)]));
  } else if (type === 'pillar') {
    cyl(1.1, 1.25, 8.4, 4, 0xf4ead2, 8); cyl(1.7, 1.3, 0.8, 8.3, 0xff7a59, 8); cyl(1.5, 1.7, 0.7, 0.2, 0xff7a59, 8);
  } else if (type === 'column') {
    cyl(1.25, 1.5, 6, 2.6, 0x3b2a35, 6);
    parts.push(paint(new THREE.CylinderGeometry(1.36, 1.36, 0.2, 6).translate(0, 4.3, 0), 0xff6a1f, 2.5));
  }
  const g = mergeGeometries(parts.map((x) => { const y = x.index ? x.toNonIndexed() : x; y.deleteAttribute('normal'); return y; }));
  const up = V(pr.up), x = V(pr.t), z = new THREE.Vector3().crossVectors(x, up);
  g.applyMatrix4(new THREE.Matrix4().makeBasis(x, up, z).scale(new THREE.Vector3(s, s, s)).setPosition(V(pr.p)));
  return g;
}

function atmosphere(pl, color) {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { c: { value: C(color) } },
    vertexShader: 'varying vec3 n; varying vec3 v; void main(){ vec4 w=modelViewMatrix*vec4(position,1.); n=normalize(normalMatrix*normal); v=normalize(-w.xyz); gl_Position=projectionMatrix*w; }',
    fragmentShader: 'uniform vec3 c; varying vec3 n; varying vec3 v; void main(){ float f=pow(clamp(-dot(n,v),0.,1.),2.6); gl_FragColor=vec4(c*f*1.1,f); }',
  });
  const s = new THREE.Mesh(new THREE.SphereGeometry(pl.R * 1.24 + 2, 40, 28), m);
  s.position.copy(V(pl.c));
  return s;
}

const SKY = [0, 1, 2].map(() => ({ value: new THREE.Color() })); // recoloured per map
function sky() {
  const g = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { a: SKY[0], b: SKY[1], c2: SKY[2] },
    vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 d; uniform vec3 a,b,c2;
      float h(vec3 p){ return fract(sin(dot(p,vec3(12.9,78.2,37.7)))*43758.5); }
      float n(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
                   mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
      void main(){ vec3 q=normalize(d)*2.4; float k=n(q)+.5*n(q*2.1)+.25*n(q*4.3); float m=n(q*1.3+9.);
        vec3 c=mix(a,b,smoothstep(.7,1.35,k));
        c=mix(c,c2,smoothstep(.55,.9,m)*.7);
        gl_FragColor=vec4(c,1.); }`,
  }));
  g.add(dome);
  const N = 2600, p = new Float32Array(N * 3), c = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(820), k = 0.4 + Math.random() ** 4 * 2.2;
    p.set([v.x, v.y, v.z], i * 3);
    c.set([k, k * (0.85 + Math.random() * 0.15), k * (0.8 + Math.random() * 0.3)], i * 3);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(p, 3));
  sg.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.add(new THREE.Points(sg, new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, depthWrite: false })));
  return g;
}

let dome = null;
/** Build everything you can see on the map in force. Call dispose() before building the next one. */
export function buildWorld(stage) {
  const tick = [], scene = new THREE.Group();
  stage.add(scene);
  if (!dome) stage.add((dome = sky()));
  // the sky is written straight to the screen buffer, so its colours are given as they should look
  MAP.sky.forEach((c, k) => SKY[k].value.setRGB(((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255, THREE.LinearSRGBColorSpace));

  const glow = { grass: 0x7fd8ff, ice: 0x8fd0ff, jelly: 0xc27bff, lava: 0xff5a2a, lamp: 0xffd070, coffee: 0xffd9a8, berry: 0x8f9bff, cheese: 0xffe08a, crumb: 0xa8c8ff };
  const propMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.75 });
  for (const pl of PLANETS) {
    scene.add(planetMesh(pl));
    if (glow[pl.kind]) scene.add(atmosphere(pl, glow[pl.kind]));
    const gs = PROPS.filter((p) => p.pl === pl.i).map(propGeometry);
    if (!gs.length) continue;
    const g = mergeGeometries(gs);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, propMat);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
  }

  // launch pads
  const ringG = new THREE.TorusGeometry(2.6, 0.28, 8, 28).rotateX(Math.PI / 2);
  const discG = new THREE.CylinderGeometry(2.6, 2.9, 0.5, 28);
  const arrowG = new THREE.ConeGeometry(0.75, 1.3, 4);
  const ringM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 1.3, 1.5) });
  const discM = new THREE.MeshStandardMaterial({ color: 0x2b2140, roughness: 0.5 });
  const arrows = new THREE.InstancedMesh(arrowG, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 0.9, 1.05), transparent: true, opacity: 0.6 }), PADS.length * 5);
  arrows.frustumCulled = false;
  scene.add(arrows);
  const Y = new THREE.Vector3(0, 1, 0), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3();
  for (const pad of PADS) {
    const g = new THREE.Group();
    g.position.copy(V(pad.p));
    g.quaternion.setFromUnitVectors(Y, V(pad.up));
    const ring = new THREE.Mesh(ringG, ringM);
    ring.position.y = 0.35;
    g.add(new THREE.Mesh(discG, discM), ring);
    scene.add(g);
  }
  tick.push((t) => {
    PADS.forEach((pad, i) => {
      Q.setFromUnitVectors(Y, V(pad.dir));
      for (let k = 0; k < 5; k++) {
        const f = (k / 5 + t * 0.18) % 1; // a calm drift, not a strobe
        P.copy(V(pad.p)).addScaledVector(V(pad.dir), 1.5 + f * 9);
        S.setScalar(Math.sin(f * Math.PI) * 0.6 + 0.001);
        arrows.setMatrixAt(i * 5 + k, M.compose(P, Q, S));
      }
    });
    arrows.instanceMatrix.needsUpdate = true;
  });

  if (HOLE.r) { // the drain
  const hole = new THREE.Group();
  hole.add(new THREE.Mesh(new THREE.SphereGeometry(5, 40, 28), new THREE.MeshBasicMaterial({ color: 0x000000 })));
  const disc = new THREE.Mesh(new THREE.RingGeometry(5 * 1.15, 19, 96, 1), new THREE.ShaderMaterial({
    side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 } },
    vertexShader: 'varying vec2 p; void main(){ p=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform float t; varying vec2 p; void main(){ float r=length(p), a=atan(p.y,p.x);
      float s=sin(a*3.+t*2.4+38./r*2.)*.5+.5; float u=sin(a*7.-r*1.7+t*3.)*.5+.5;
      float f=smoothstep(19.,6.5,r); vec3 c=mix(vec3(.9,.18,.5),vec3(3.2,1.9,.8),f*f);
      gl_FragColor=vec4(c*(s*.8+u*.35+.12),f*(s*.7+.2)); }`,
  }));
  disc.rotation.set(-1.15, 0.2, 0);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(7.5, 32, 20), atmosphere(PLANETS[0], 0xffb066).material);
  hole.add(disc, halo);
  hole.scale.setScalar(HOLE.r / 5);
  scene.add(hole);
  tick.push((t) => { disc.material.uniforms.t.value = t; });
  }

  return {
    tick(t, cam) { dome.position.copy(cam.position); for (const f of tick) f(t); },
    dispose() {
      stage.remove(scene);
      scene.traverse((o) => { o.geometry?.dispose(); if (o.material && o.dispose) o.dispose(); for (const m of [o.material || []].flat()) m.dispose(); });
    },
  };
}

/** Snacks: one instanced mesh, spun every frame. */
export class FoodField {
  constructor(scene) {
    this.items = new Map();
    const mk = (g, m) => { const x = new THREE.InstancedMesh(g, m, 420); x.frustumCulled = false; x.count = 0; scene.add(x); return x; };
    this.small = mk(new THREE.TorusGeometry(0.42, 0.22, 7, 12), new THREE.MeshStandardMaterial({ roughness: 0.4, emissive: 0xffffff, emissiveIntensity: 0.12 }));
    const burger = mergeGeometries([
      paint(new THREE.SphereGeometry(0.95, 14, 6, 0, 6.3, 0, 1.57).translate(0, 0.25, 0), 0xf0a13c),
      paint(new THREE.CylinderGeometry(1, 1, 0.2, 14).translate(0, 0.15, 0), 0x68d04a),
      paint(new THREE.CylinderGeometry(0.95, 0.95, 0.28, 14).translate(0, -0.08, 0), 0x7a3f24),
      paint(new THREE.CylinderGeometry(0.95, 0.8, 0.35, 14).translate(0, -0.4, 0), 0xf0a13c),
    ].map((g) => { const x = g.index ? g.toNonIndexed() : g; x.deleteAttribute('uv'); return x; }));
    this.big = mk(burger, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, emissive: 0xffa040, emissiveIntensity: 0.25 }));
    this.cols = [0xff6fae, 0xffe14d, 0x35d0ff, 0x9dff6b, 0xff8a4d].map(C);
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.q2 = new THREE.Quaternion(); this.s = new THREE.Vector3();
    this.y = new THREE.Vector3(0, 1, 0);
    this.v = new THREE.Vector3();
  }
  set(list) { this.items.clear(); for (const f of list) this.add(f); }
  add([id, x, y, z, m]) {
    const p = [x, y, z];
    const up = V(upAt(nearest(p).pl, p));
    this.items.set(id, { p, up, m, q: new THREE.Quaternion().setFromUnitVectors(this.y, up), born: performance.now() / 1000 });
  }
  remove(id) { const f = this.items.get(id); this.items.delete(id); return f; }
  update(t, now) {
    let a = 0, b = 0;
    for (const [id, f] of this.items) {
      const big = f.m >= 25, k = Math.min(1, (now - f.born) * 4), sc = (big ? 1.15 : 0.75 + f.m * 0.02) * k;
      this.q2.setFromAxisAngle(this.y, t * 1.6 + id);
      this.q.copy(f.q).multiply(this.q2);
      this.v.set(f.p[0], f.p[1], f.p[2]).addScaledVector(f.up, Math.sin(t * 2.4 + id) * 0.18 + (big ? 0.6 : 0.1));
      this.m.compose(this.v, this.q, this.s.setScalar(sc));
      if (big) { if (b < 420) this.big.setMatrixAt(b++, this.m); }
      else if (a < 420) { this.small.setMatrixAt(a, this.m); this.small.setColorAt(a++, this.cols[id % 5]); }
    }
    this.small.count = a; this.big.count = b;
    this.small.instanceMatrix.needsUpdate = this.big.instanceMatrix.needsUpdate = true;
    if (this.small.instanceColor) this.small.instanceColor.needsUpdate = true;
  }
}
