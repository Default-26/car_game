import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/GLTFLoader.js';
import { makeCarMaterial, applyPaint, applyStripes, addOutline } from './toon.js';

const loader = new GLTFLoader();
const cache = new Map();

export function loadGLB(url, onProgress) {
  if (!cache.has(url)) cache.set(url, new Promise((res, rej) => loader.load(url, res, onProgress, rej)));
  return cache.get(url);
}

function radialTexture(stops) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 2, 64, 64, 62);
  stops.forEach(([o, col]) => gr.addColorStop(o, col)); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
let _blob = null, _glow = null;
const blobTexture = () => _blob || (_blob = radialTexture([[0, 'rgba(0,0,0,.8)'], [.55, 'rgba(0,0,0,.5)'], [1, 'rgba(0,0,0,0)']]));
const glowTexture = () => _glow || (_glow = radialTexture([[0, 'rgba(255,255,255,1)'], [.25, 'rgba(255,255,255,.65)'], [1, 'rgba(255,255,255,0)']]));

/* Some models (the Fiat) have the wheels baked into the body mesh as separate islands of triangles.
   Split them out so they can spin and steer. */
function subsetGeometry(geo, tris) {
  const idx = geo.index.array, out = []; const remap = new Map(); let n = 0;
  const attrs = ['position', 'normal', 'uv'].filter((a) => geo.attributes[a]);
  const src = attrs.map((a) => geo.attributes[a]);
  const lists = attrs.map(() => []);
  const newIdx = [];
  for (const t of tris) for (let k = 0; k < 3; k++) {
    const v = idx[t * 3 + k]; let m = remap.get(v);
    if (m === undefined) { m = n++; remap.set(v, m); src.forEach((a, i) => { for (let c = 0; c < a.itemSize; c++) lists[i].push(a.array[v * a.itemSize + c]); }); }
    newIdx.push(m);
  }
  const g = new THREE.BufferGeometry();
  attrs.forEach((a, i) => g.setAttribute(a, new THREE.BufferAttribute(new Float32Array(lists[i]), src[i].itemSize)));
  g.setIndex(newIdx); g.computeBoundingSphere();
  return g;
}

function autoSplitWheels(model) {
  let body = null;
  model.traverse((o) => { if (o.isMesh && o.geometry.index && (!body || o.geometry.attributes.position.count > body.geometry.attributes.position.count)) body = o; });
  if (!body) return;
  body.updateWorldMatrix(true, false);
  const geo = body.geometry, pos = geo.attributes.position, idx = geo.index.array, nTri = idx.length / 3;
  const key = (i) => `${Math.round(pos.getX(i) * 1000)},${Math.round(pos.getY(i) * 1000)},${Math.round(pos.getZ(i) * 1000)}`;
  const vid = new Map(), weld = new Int32Array(pos.count);
  for (let i = 0; i < pos.count; i++) { const k = key(i); if (!vid.has(k)) vid.set(k, vid.size); weld[i] = vid.get(k); }
  const parent = Int32Array.from({ length: vid.size }, (_, i) => i);
  const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  for (let t = 0; t < nTri; t++) {
    const a = weld[idx[t * 3]], b = weld[idx[t * 3 + 1]], c = weld[idx[t * 3 + 2]];
    parent[find(a)] = find(b); parent[find(b)] = find(c);
  }
  const groups = new Map();
  for (let t = 0; t < nTri; t++) { const r = find(weld[idx[t * 3]]); (groups.get(r) || groups.set(r, []).get(r)).push(t); }
  const m = body.matrixWorld, v = new THREE.Vector3();
  const corners = { FL: [], FR: [], RL: [], RR: [] }; const isWheel = new Set();
  for (const tris of groups.values()) {
    const bb = new THREE.Box3();
    for (const t of tris) for (let k = 0; k < 3; k++) { v.fromBufferAttribute(pos, idx[t * 3 + k]).applyMatrix4(m); bb.expandByPoint(v); }
    const s = bb.getSize(new THREE.Vector3()), c = bb.getCenter(new THREE.Vector3());
    if (s.y < 0.85 && s.z < 0.95 && s.x < 0.5 && Math.abs(c.x) > 0.55 && c.y < 0.55) {
      const key2 = (c.z > 0 ? 'F' : 'R') + (c.x > 0 ? 'L' : 'R');
      const k2 = key2 === 'FL' ? 'FL' : key2 === 'FR' ? 'FR' : key2 === 'RL' ? 'RL' : 'RR';
      corners[k2].push(...tris); tris.forEach((t) => isWheel.add(t));
    }
  }
  const bodyTris = []; for (let t = 0; t < nTri; t++) if (!isWheel.has(t)) bodyTris.push(t);
  body.geometry = subsetGeometry(geo, bodyTris);
  for (const [k, tris] of Object.entries(corners)) {
    if (!tris.length) continue;
    const g = new THREE.Group(); g.name = 'W_' + k;
    const wm = new THREE.Mesh(subsetGeometry(geo, tris), body.material);
    wm.position.copy(body.position); wm.quaternion.copy(body.quaternion); wm.scale.copy(body.scale);
    g.add(wm); body.parent.add(g);
  }
  model.updateMatrixWorld(true);
}

/**
 * Returns {root, wheels, materials, setPaint, setStripes, setLights, updateUniforms, length, width}
 * root: Group, origin on the ground between the axles, +Z forward.
 */
export function buildCar(def, gltf, hex, { outline = true, stripes = null } = {}) {
  const model = gltf.scene.clone(true);
  const kill = [];
  model.traverse((o) => { if ((def.hide || []).some((h) => o.name.startsWith(h))) kill.push(o); });
  kill.forEach((o) => o.parent && o.parent.remove(o));
  model.updateMatrixWorld(true);
  if (def.autoWheels) autoSplitWheels(model);

  const wheels = {};
  if (def.wheels) {
    for (const [key, nodeName] of Object.entries(def.wheels)) {
      let node = null; model.traverse((o) => { if (!node && o.name === nodeName) node = o; });
      if (!node) continue;
      const box = new THREE.Box3().setFromObject(node);
      const c = box.getCenter(new THREE.Vector3());
      const pivot = new THREE.Group(); pivot.position.copy(c); model.add(pivot);
      const spinner = new THREE.Group(); pivot.add(spinner);
      pivot.updateMatrixWorld(true);
      spinner.attach(node);
      wheels[key] = { pivot, spinner, radius: Math.max(0.05, (box.max.y - box.min.y) / 2) * def.modelScale, z: c.z * def.modelScale };
    }
  }

  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const ctr = box.getCenter(new THREE.Vector3());
  const inner = new THREE.Group(); inner.add(model);
  model.position.set(-ctr.x, -box.min.y, -ctr.z);
  inner.scale.setScalar(def.modelScale);
  const root = new THREE.Group(); root.add(inner);
  const size = box.getSize(new THREE.Vector3()).multiplyScalar(def.modelScale);

  const materials = []; const meshes = [];
  model.traverse((o) => { if (o.isMesh) meshes.push(o); });
  let body = meshes[0];
  for (const m of meshes) if (m.geometry.attributes.position.count > body.geometry.attributes.position.count) body = m;
  for (const m of meshes) {
    const mat = makeCarMaterial(m.material, def);
    mat.userData.isBody = m === body;
    m.material = mat; materials.push(mat);
  }
  root.updateMatrixWorld(true);
  if (outline) for (const m of meshes) addOutline(m, 0.06);

  const sh = new THREE.Mesh(new THREE.PlaneGeometry(size.x * 1.55, size.z * 1.3),
    new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  sh.rotation.x = -Math.PI / 2; sh.position.y = 0.045; sh.renderOrder = 2; root.add(sh);

  // head / tail light glows
  const lights = { head: [], tail: [] };
  const mk = (list, color, x, y, z, s) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
    sp.position.set(x, y, z); sp.scale.setScalar(s); sp.userData.s = s; sp.visible = false; root.add(sp); list.push(sp);
  };
  for (const sx of [-1, 1]) {
    mk(lights.head, 0xfff1c0, sx * size.x * 0.3, size.y * 0.3, size.z / 2 - 0.1, 2.2);
    mk(lights.tail, 0xff2038, sx * size.x * 0.32, size.y * 0.42, -size.z / 2 + 0.1, 1.3);
  }

  const inv = new THREE.Matrix4();
  const car = {
    root, wheels, materials, lights, length: size.z, width: size.x, height: size.y,
    setPaint: (h) => applyPaint(materials, def, h),
    setStripes: (h) => applyStripes(materials, h, Math.max(0.07, size.x * 0.045)),
    setLights(on, brake = 0) {
      for (const s of lights.head) s.visible = on;
      for (const s of lights.tail) { s.visible = on || brake > 0.1; s.scale.setScalar(s.userData.s * (brake > 0.1 ? 2.1 : 1)); s.material.color.set(brake > 0.1 ? 0xff5060 : 0xc01828); }
    },
    updateUniforms() {
      root.updateMatrixWorld(true); inv.copy(root.matrixWorld).invert();
      for (const m of materials) if (m.userData.isBody) m.userData.uniforms.uToCar.value.copy(inv);
    },
  };
  car.setPaint(hex); car.setStripes(stripes); car.updateUniforms();
  return car;
}

export function disposeCar(car) { car.materials.forEach((m) => m.dispose()); }
