import * as THREE from 'three';
import { loadGLB } from './carmodel.js';
import { gradientMap, makeSky, applyTOD } from './toon.js';

export function toonifyWorld(root) {
  const gm = gradientMap(); const cache = new Map(); const mats = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    const src = o.material; let m = cache.get(src);
    if (!m) {
      const cut = /cutout/i.test(src.name || '') || src.alphaTest > 0;
      m = new THREE.MeshToonMaterial({
        map: src.map, gradientMap: gm, color: 0xffffff, emissive: 0x000000, emissiveMap: src.map || null,
        side: src.side, alphaTest: cut ? 0.5 : 0, transparent: false,
      });
      if (/app0/.test(o.name)) { m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -1; }
      if (src.map) { src.map.anisotropy = 8; src.map.magFilter = THREE.NearestFilter; }
      cache.set(src, m); mats.push(m);
    }
    o.material = m;
    o.matrixAutoUpdate = false; o.updateMatrix();
  });
  return mats;
}

export function makeGantry(label, width, color = '#ffd21f') {
  const g = new THREE.Group();
  const c = document.createElement('canvas'); c.width = 1024; c.height = 128;
  const x = c.getContext('2d'); const cell = 32;
  for (let i = 0; i < 32; i++) for (let j = 0; j < 4; j++) { x.fillStyle = (i + j) % 2 ? '#fff' : '#111'; x.fillRect(i * cell, j * cell, cell, cell); }
  x.fillStyle = color; x.fillRect(220, 14, 584, 100); x.strokeStyle = '#111'; x.lineWidth = 8; x.strokeRect(220, 14, 584, 100);
  x.fillStyle = '#111'; x.font = 'italic 900 84px Impact, Arial Black, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(label, 512, 68);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.magFilter = THREE.NearestFilter;
  const banner = new THREE.Mesh(new THREE.BoxGeometry(width, 3.2, 0.4),
    [0, 1, 2, 3, 4, 5].map((i) => new THREE.MeshBasicMaterial(i === 4 || i === 5 ? { map: tex } : { color: 0x111111 })));
  banner.position.y = 8.2; g.add(banner);
  const pm = new THREE.MeshToonMaterial({ color: 0x2a2a44, gradientMap: gradientMap() });
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.9, 9.6, 0.9), pm); p.position.set(s * (width / 2 - 0.5), 4.8, 0); g.add(p);
  }
  return g;
}

function glowPoints(positions, colors, size) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 3));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { scale: { value: 500 }, size: { value: size } },
    vertexShader: `attribute vec3 color; varying vec3 vC; uniform float scale,size;
      void main(){ vC=color; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=min(size*scale/max(-mv.z,0.1),160.); gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `varying vec3 vC; void main(){ vec2 p=gl_PointCoord-.5; float d=length(p); if(d>.5) discard;
      float a=step(d,0.12)*1.0+step(d,0.26)*0.45+step(d,0.5)*0.18; gl_FragColor=vec4(vC*a,1.); }`,
  });
  const pts = new THREE.Points(g, mat); pts.frustumCulled = false; pts.renderOrder = 4;
  return pts;
}

export async function buildWorld(scene, track, quality, onProgress) {
  const gltf = await loadGLB(track.meta.modelUrl, onProgress);
  const city = gltf.scene.clone(true);
  const cityMats = toonifyWorld(city);
  city.scale.setScalar(track.S); city.updateMatrixWorld(true);
  scene.add(city);

  scene.background = null; scene.fog = new THREE.Fog(0x9fdcff, 150, 760);
  const sky = makeSky(); scene.add(sky);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x666666, 1.4); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 2.4); sun.position.set(50, 45, 70); scene.add(sun, sun.target);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshToonMaterial({ color: 0x7fc08a, gradientMap: gradientMap() }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.4; scene.add(ground);

  // street lamps + neon glows (visible at sunset / night)
  const lamps = new THREE.Group(); lamps.visible = false;
  const pos = [], col = [], npos = [], ncol = [];
  const poleGeo = new THREE.BoxGeometry(0.4, 9, 0.4);
  const poles = []; const m4 = new THREE.Matrix4();
  const palette = [[1, 0.2, 0.7], [0.1, 0.9, 1], [1, 0.85, 0.2], [0.6, 0.3, 1], [0.2, 1, 0.5]];
  for (let i = 10; i < track.n - 6; i += 14) {
    const side = (i / 14) % 2 ? 1 : -1;
    const [x, z] = track.at(i, side * 10.6);
    m4.makeTranslation(x, 4.5, z); poles.push(m4.clone());
    pos.push(x, 9.2, z); col.push(1, 0.82, 0.5);
  }
  for (let i = 4; i < track.n - 4; i += 5) {
    if (Math.random() < 0.55) continue;
    const side = Math.random() < 0.5 ? 1 : -1; const [x, z] = track.at(i, side * (13 + Math.random() * 14));
    const c = palette[Math.floor(Math.random() * palette.length)];
    npos.push(x, 3 + Math.random() * 22, z); ncol.push(...c);
  }
  const inst = new THREE.InstancedMesh(poleGeo, new THREE.MeshToonMaterial({ color: 0x2d2d46, gradientMap: gradientMap() }), poles.length);
  poles.forEach((m, i) => inst.setMatrixAt(i, m)); lamps.add(inst);
  const lampGlow = glowPoints(pos, col, 4.5), neonGlow = glowPoints(npos, ncol, 6);
  lamps.add(lampGlow, neonGlow); scene.add(lamps);

  const world = { scene, city, sky, sun, hemi, ground, cityMats, lamps, glowMats: [lampGlow.material, neonGlow.material] };
  applyTOD(world, 'day');
  return world;
}
