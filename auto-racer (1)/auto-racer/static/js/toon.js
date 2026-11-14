import * as THREE from 'three';

/* ---------- 4-step cel ramp, shadows tinted blue like the PS2 original ---------- */
let _grad = null;
export function gradientMap() {
  if (_grad) return _grad;
  const data = new Uint8Array([
    70, 82, 150, 255,
    150, 160, 205, 255,
    222, 226, 244, 255,
    255, 255, 255, 255]);
  _grad = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  _grad.minFilter = _grad.magFilter = THREE.NearestFilter;
  _grad.generateMipmaps = false;
  _grad.needsUpdate = true;
  return _grad;
}

/* ---------- body paint (hue-shift / tint) + racing stripes ---------- */
const GLSL_HEAD = `
uniform float uHue; uniform float uBaseHue; uniform float uSat; uniform float uVal; uniform float uPaintOn;
uniform float uStripeOn; uniform vec3 uStripeCol; uniform float uStripeW;
varying vec3 vCarPos; varying vec3 vCarN;
vec3 rgb2hsv(vec3 c){vec4 K=vec4(0.,-1./3.,2./3.,-1.);vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g));
 vec4 q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r));float d=q.x-min(q.w,q.y);float e=1e-10;
 return vec3(abs(q.z+(q.w-q.y)/(6.*d+e)),d/(q.x+e),q.x);}
vec3 hsv2rgb(vec3 c){vec4 K=vec4(1.,2./3.,1./3.,3.);vec3 p=abs(fract(c.xxx+K.xyz)*6.-K.www);
 return c.z*mix(K.xxx,clamp(p-K.xxx,0.,1.),c.y);}
`;
const GLSL_BODY = `
#ifdef USE_MAP
if(uPaintOn>0.5){
  vec3 hsv=rgb2hsv(diffuseColor.rgb);
  float dh=abs(hsv.x-uBaseHue); dh=min(dh,1.-dh);
  float m=step(dh,0.13)*step(0.07,hsv.y)*step(0.35,hsv.z);
  hsv.x=fract(hsv.x+uHue*m);
  hsv.y=mix(hsv.y,clamp(hsv.y*uSat,0.,1.),m);
  hsv.z=mix(hsv.z,clamp(hsv.z*uVal,0.,1.),m);
  diffuseColor.rgb=hsv2rgb(hsv);
}
#endif
if(uStripeOn>0.5){
  float lum=dot(diffuseColor.rgb,vec3(.299,.587,.114));
  float ax=abs(vCarPos.x);
  float up=step(0.5,abs(normalize(vCarN).y));
  float s1=step(ax,uStripeW);
  float s2=step(uStripeW*1.7,ax)*step(ax,uStripeW*2.7);
  float st=max(s1,s2)*up*step(0.15,lum)*step(abs(vCarPos.z),2.9);
  diffuseColor.rgb=mix(diffuseColor.rgb,uStripeCol,st);
}
`;

export function makeCarMaterial(src, paintCfg) {
  const mat = new THREE.MeshToonMaterial({
    map: src.map || null, color: 0xffffff, gradientMap: gradientMap(),
    alphaTest: src.alphaTest || (src.alphaMode === 'MASK' ? 0.5 : 0),
    transparent: !!src.transparent, side: THREE.FrontSide,
  });
  if (mat.map) { mat.map.magFilter = THREE.NearestFilter; mat.map.anisotropy = 4; }   // chunky PS2 texels
  const uniforms = {
    uHue: { value: 0 }, uBaseHue: { value: (paintCfg.baseHue || 0) / 360 },
    uSat: { value: 1 }, uVal: { value: 1 }, uPaintOn: { value: 0 },
    uStripeOn: { value: 0 }, uStripeCol: { value: new THREE.Color('#ffffff') }, uStripeW: { value: 0.1 },
    uToCar: { value: new THREE.Matrix4() },
  };
  mat.userData.uniforms = uniforms;
  mat.userData.paintMode = paintCfg.paint;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('void main() {', 'uniform mat4 uToCar; varying vec3 vCarPos; varying vec3 vCarN;\nvoid main() {')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 wpS = modelMatrix * vec4(transformed,1.);
        vCarPos = (uToCar * wpS).xyz;
        vCarN = mat3(uToCar) * mat3(modelMatrix) * objectNormal;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', GLSL_HEAD + '\nvoid main() {')
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + GLSL_BODY);
  };
  return mat;
}

export function applyPaint(materials, cfg, hex) {
  const col = new THREE.Color(hex || '#ffffff');
  const hsl = {}; col.getHSL(hsl);
  for (const m of materials) {
    const u = m.userData.uniforms;
    if (cfg.paint === 'multiply') {
      m.color.set(m.userData.isBody ? (hex || '#ffffff') : '#ffffff');
      u.uPaintOn.value = 0;
    } else {
      m.color.set('#ffffff');
      if (!hex) { u.uPaintOn.value = 0; continue; }
      u.uPaintOn.value = 1;
      u.uHue.value = (hsl.h - (cfg.baseHue || 0) / 360 + 1) % 1;
      u.uSat.value = THREE.MathUtils.clamp(hsl.s / 0.35, 0, 3.2);
      u.uVal.value = THREE.MathUtils.clamp(hsl.l / 0.62, 0.22, 1.25);
    }
  }
}

export function applyStripes(materials, hex, width = 0.12) {
  for (const m of materials) {
    if (!m.userData.isBody) continue;
    const u = m.userData.uniforms;
    u.uStripeOn.value = hex ? 1 : 0;
    if (hex) u.uStripeCol.value.set(hex);
    u.uStripeW.value = width;
  }
}

/* ---------- inverted-hull outline with welded normals ---------- */
function smoothNormals(geo) {
  const pos = geo.attributes.position, nrm = geo.attributes.normal;
  const map = new Map(), key = (i) => `${Math.round(pos.getX(i) * 400)},${Math.round(pos.getY(i) * 400)},${Math.round(pos.getZ(i) * 400)}`;
  for (let i = 0; i < pos.count; i++) {
    const k = key(i); let a = map.get(k);
    if (!a) map.set(k, (a = [0, 0, 0]));
    a[0] += nrm.getX(i); a[1] += nrm.getY(i); a[2] += nrm.getZ(i);
  }
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const a = map.get(key(i)); const l = Math.hypot(a[0], a[1], a[2]) || 1;
    out[i * 3] = a[0] / l; out[i * 3 + 1] = a[1] / l; out[i * 3 + 2] = a[2] / l;
  }
  return new THREE.BufferAttribute(out, 3);
}

const outlineMat = (thick, color = 0x070711) => new THREE.ShaderMaterial({
  uniforms: { uThick: { value: thick }, uColor: { value: new THREE.Color(color) } },
  vertexShader: `uniform float uThick; attribute vec3 smoothNormal;
    void main(){ gl_Position = projectionMatrix*modelViewMatrix*vec4(position+smoothNormal*uThick,1.); }`,
  fragmentShader: `uniform vec3 uColor; void main(){ gl_FragColor=vec4(uColor,1.); }`,
  side: THREE.BackSide,
});

export function addOutline(mesh, worldThickness) {
  if (!mesh.geometry.attributes.normal) return;
  if (!mesh.geometry.attributes.smoothNormal) mesh.geometry.setAttribute('smoothNormal', smoothNormals(mesh.geometry));
  mesh.updateWorldMatrix(true, false);
  const s = new THREE.Vector3(); mesh.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), s);
  const k = Math.max(1e-4, (s.x + s.y + s.z) / 3);
  const o = new THREE.Mesh(mesh.geometry, outlineMat(worldThickness / k));
  o.name = '_outline'; o.matrixAutoUpdate = false; o.frustumCulled = mesh.frustumCulled;
  mesh.add(o);
  return o;
}

/* ---------- time of day presets ---------- */
export const TOD = {
  day: {
    top: '#1b84ff', mid: '#5cd0ff', bot: '#e6f7ff', fog: '#9fdcff', fogNear: 150, fogFar: 760,
    hemiSky: '#e4f3ff', hemiGround: '#7a6a58', hemiI: 1.45, sunCol: '#fff1d2', sunI: 2.5, sunDir: [0.5, 0.5, 0.7],
    stars: 0, cloud: '#ffffff', cloudShade: '#9fc8f5', emissive: 0, lamps: false, lights: false,
    grade: { tint: [1.0, 1.0, 1.02], shadow: [0.82, 0.95, 1.22], sat: 1.32, contrast: 1.12, bright: 1.0 },
  },
  sunset: {
    top: '#3a3fd0', mid: '#ff7e5f', bot: '#ffd98a', fog: '#ffb48c', fogNear: 120, fogFar: 640,
    hemiSky: '#ffc9a0', hemiGround: '#5a3a46', hemiI: 1.2, sunCol: '#ff9a5a', sunI: 2.6, sunDir: [0.75, 0.16, 0.5],
    stars: 0.1, cloud: '#ffd2b0', cloudShade: '#c4577a', emissive: 0.12, lamps: true, lights: true,
    grade: { tint: [1.08, 0.98, 0.94], shadow: [0.78, 0.78, 1.18], sat: 1.4, contrast: 1.15, bright: 1.0 },
  },
  night: {
    top: '#04051c', mid: '#101a58', bot: '#3b2b86', fog: '#161a4a', fogNear: 60, fogFar: 520,
    hemiSky: '#6a78d8', hemiGround: '#1c1b3a', hemiI: 0.8, sunCol: '#9ab6ff', sunI: 1.1, sunDir: [-0.4, 0.55, 0.5],
    stars: 1, cloud: '#3a3f9a', cloudShade: '#1a1c5a', emissive: 0.26, lamps: true, lights: true,
    grade: { tint: [0.95, 1.04, 1.12], shadow: [0.6, 0.95, 1.2], sat: 1.45, contrast: 1.2, bright: 1.08 },
  },
};

/* ---------- sky dome: posterised gradient, painted flat clouds, stars, sun ---------- */
export function makeSky() {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, bot: { value: new THREE.Color() },
      cloud: { value: new THREE.Color() }, cloudShade: { value: new THREE.Color() },
      sun: { value: new THREE.Vector3(0.5, 0.45, 0.7).normalize() }, stars: { value: 0 }, t: { value: 0 },
    },
    vertexShader: `varying vec3 vP; void main(){ vP=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec3 vP; uniform vec3 top,mid,bot,cloud,cloudShade,sun; uniform float stars,t;
      float h21(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
      float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vn(p); p*=2.03; a*=.5; } return s; }
      void main(){
        vec3 d=normalize(vP);
        float h=clamp(d.y,0.,1.);
        vec3 c=mix(bot,mid,smoothstep(0.0,0.22,h)); c=mix(c,top,smoothstep(0.18,0.85,h));
        c=floor(c*6.+0.5)/6.;
        // painted clouds
        vec2 cp=d.xz/(d.y+0.32)*1.4+vec2(t*0.004,0.);
        float n=fbm(cp*1.3);
        float n2=fbm(cp*1.3+vec2(-0.12,0.1));
        float cl=step(0.57,n)*smoothstep(0.015,0.16,d.y);
        float shade=cl*(1.-step(0.57,n2));
        c=mix(c,cloud,cl); c=mix(c,cloudShade,shade*0.85);
        // stars
        vec2 sp=floor(d.xz/(d.y+0.4)*70.);
        float st=step(0.985,h21(sp))*stars*smoothstep(0.1,0.4,d.y)*(1.-cl);
        c+=vec3(st);
        float s=dot(d,normalize(sun));
        c=mix(c,vec3(1.,.97,.82),step(0.9968,s));
        c+=vec3(1.,.85,.5)*0.18*step(0.985,s)*step(s,0.9968);
        gl_FragColor=vec4(c,1.); }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), m);
  sky.scale.setScalar(900); sky.renderOrder = -10; sky.frustumCulled = false;
  return sky;
}

export function applyTOD(world, tod) {
  const P = TOD[tod] || TOD.day;
  const u = world.sky.material.uniforms;
  u.top.value.set(P.top); u.mid.value.set(P.mid); u.bot.value.set(P.bot);
  u.cloud.value.set(P.cloud); u.cloudShade.value.set(P.cloudShade); u.stars.value = P.stars;
  u.sun.value.set(...P.sunDir).normalize();
  world.scene.fog.color.set(P.fog); world.scene.fog.near = P.fogNear; world.scene.fog.far = P.fogFar;
  world.hemi.color.set(P.hemiSky); world.hemi.groundColor.set(P.hemiGround); world.hemi.intensity = P.hemiI;
  world.sun.color.set(P.sunCol); world.sun.intensity = P.sunI;
  world.sunDir = new THREE.Vector3(...P.sunDir).normalize();
  world.ground.material.color.set(tod === 'night' ? '#1d3a3a' : tod === 'sunset' ? '#6a8a5a' : '#7fc08a');
  for (const m of world.cityMats) {
    m.emissive.set('#ffffff'); m.emissiveIntensity = P.emissive;
  }
  if (world.lamps) world.lamps.visible = P.lamps;
  world.preset = P;
  return P;
}
