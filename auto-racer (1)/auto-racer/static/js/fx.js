import * as THREE from 'three';

export const K = { SMOKE: 0, SPARK: 1, FLAME: 2, CHIP: 3, DUST: 4 };

/* One pooled point-sprite system for everything (single draw call). */
export class Particles {
  constructor(max = 2200) {
    this.max = max; this.i = 0;
    const a = (n) => new Float32Array(max * n);
    this.pos = a(3); this.col = a(3); this.size = a(1); this.alpha = a(1); this.kind = a(1);
    this.vel = a(3); this.life = a(1); this.maxLife = a(1); this.s0 = a(1); this.s1 = a(1); this.grav = a(1); this.drag = a(1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    g.setAttribute('kind', new THREE.BufferAttribute(this.kind, 1));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false,
      uniforms: { scale: { value: 500 } },
      vertexShader: `attribute float size; attribute float alpha; attribute float kind; attribute vec3 color;
        varying float vA; varying vec3 vC; varying float vK; uniform float scale;
        void main(){ vA=alpha; vC=color; vK=kind; vec4 mv=modelViewMatrix*vec4(position,1.);
          gl_PointSize=min(size*scale/max(-mv.z,0.1),220.); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `varying float vA; varying vec3 vC; varying float vK;
        void main(){
          vec2 p=gl_PointCoord-.5; float d=length(p); vec3 c=vC; float a=vA;
          if(vK<0.5 || vK>3.5){
            if(d>0.5) discard;
            float ring=step(0.43,d);
            vec2 q=p-vec2(-0.12,0.12); float hl=step(length(q),0.2);
            c=mix(c,vec3(0.32,0.36,0.6),ring);
            c=mix(c,vec3(0.72,0.78,0.95),step(0.1,p.y*-1.+p.x*0.5)*(1.-ring)*0.55);
          } else if(vK<1.5){
            if(d>0.5) discard; c=mix(c,vec3(1.),step(d,0.22));
          } else if(vK<2.5){
            if(d>0.5) discard; c=mix(vec3(1.,.45,.08),vec3(1.,.9,.3),step(d,0.33)); c=mix(c,vec3(1.),step(d,0.15));
          } else {
            float ring=step(0.36,max(abs(p.x),abs(p.y))); c=mix(c,vec3(0.07,0.07,0.16),ring);
          }
          gl_FragColor=vec4(c,a);
        }`,
    });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 6;
    for (let k = 0; k < max; k++) { this.pos[k * 3 + 1] = -999; this.life[k] = 0; }
  }

  emit(kind, x, y, z, vx, vy, vz, life, s0, s1, color, grav = 0, drag = 0) {
    const k = this.i; this.i = (this.i + 1) % this.max;
    this.pos[k * 3] = x; this.pos[k * 3 + 1] = y; this.pos[k * 3 + 2] = z;
    this.vel[k * 3] = vx; this.vel[k * 3 + 1] = vy; this.vel[k * 3 + 2] = vz;
    this.life[k] = this.maxLife[k] = life; this.s0[k] = s0; this.s1[k] = s1; this.grav[k] = grav; this.drag[k] = drag; this.kind[k] = kind;
    this.col[k * 3] = color[0]; this.col[k * 3 + 1] = color[1]; this.col[k * 3 + 2] = color[2];
  }

  smoke(x, z, vx, vz, power = 1) {
    const r = Math.random;
    this.emit(K.SMOKE, x + (r() - .5) * .5, 0.3, z + (r() - .5) * .5,
      vx * 0.12 + (r() - .5) * 1.8, 0.8 + r() * 1.4, vz * 0.12 + (r() - .5) * 1.8,
      0.65 + r() * 0.5, 0.4 * power, (1.5 + r() * 1.3) * power, [0.96, 0.96, 1.0], 0.0, 1.6);
  }
  dust(x, z, vx, vz) {
    const r = Math.random;
    this.emit(K.DUST, x, 0.3, z, vx * 0.1 + (r() - .5) * 2.5, 0.6 + r(), vz * 0.1 + (r() - .5) * 2.5, 0.6 + r() * 0.4, 0.5, 2.2, [0.75, 0.72, 0.68], 0, 1.8);
  }
  spark(x, y, z, vx, vz, power = 1) {
    const r = Math.random;
    this.emit(K.SPARK, x, y, z, vx + (r() - .5) * 11 * power, 1.5 + r() * 6 * power, vz + (r() - .5) * 11 * power,
      0.3 + r() * 0.5, 0.2, 0.06, [1, 0.72 + r() * 0.25, 0.2], -24, 0.3);
  }
  flame(x, y, z, vx, vy, vz) {
    const r = Math.random;
    this.emit(K.FLAME, x, y, z, vx + (r() - .5) * 1.5, vy + r(), vz + (r() - .5) * 1.5, 0.14 + r() * 0.12, 0.7, 0.15, [1, .6, .1], 0, 2);
  }
  chip(x, y, z, vx, vz, color) {
    const r = Math.random;
    this.emit(K.CHIP, x, y, z, vx + (r() - .5) * 9, 2 + r() * 6, vz + (r() - .5) * 9, 0.8 + r() * 0.6, 0.35, 0.3, color, -20, 0.2);
  }

  setScale(rtHeight, fovDeg) { this.mat.uniforms.scale.value = rtHeight / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2)); }

  update(dt) {
    for (let k = 0; k < this.max; k++) {
      if (this.life[k] <= 0) { this.alpha[k] = 0; continue; }
      this.life[k] -= dt; const t = 1 - Math.max(0, this.life[k]) / this.maxLife[k];
      const dr = Math.exp(-this.drag[k] * dt);
      this.vel[k * 3] *= dr; this.vel[k * 3 + 2] *= dr; this.vel[k * 3 + 1] = this.vel[k * 3 + 1] * (this.grav[k] ? 1 : dr) + this.grav[k] * dt;
      this.pos[k * 3] += this.vel[k * 3] * dt; this.pos[k * 3 + 1] += this.vel[k * 3 + 1] * dt; this.pos[k * 3 + 2] += this.vel[k * 3 + 2] * dt;
      if (this.pos[k * 3 + 1] < 0.06 && this.grav[k] < 0) { this.pos[k * 3 + 1] = 0.06; this.vel[k * 3 + 1] *= -0.35; this.vel[k * 3] *= 0.7; this.vel[k * 3 + 2] *= 0.7; }
      this.size[k] = this.s0[k] + (this.s1[k] - this.s0[k]) * t;
      const kd = this.kind[k];
      this.alpha[k] = (kd === 0 || kd === 4) ? 0.85 * (1 - t * t) : (kd === 1 ? 1 : (kd === 2 ? 1 - t : (t > 0.7 ? (1 - t) / 0.3 : 1)));
    }
    const g = this.geo.attributes;
    g.position.needsUpdate = g.size.needsUpdate = g.alpha.needsUpdate = g.color.needsUpdate = g.kind.needsUpdate = true;
  }
}

/* Tyre marks painted on the road (ring buffer of quads). */
export class SkidMarks {
  constructor(max = 3500) {
    this.max = max; this.n = 0; this.last = new Map();
    this.pos = new Float32Array(max * 4 * 3); this.al = new Float32Array(max * 4);
    const idx = new Uint32Array(max * 6);
    for (let i = 0; i < max; i++) { const b = i * 4; idx.set([b, b + 1, b + 2, b + 1, b + 3, b + 2], i * 6); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.al, 1));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.geo = g;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      vertexShader: 'attribute float alpha; varying float vA; void main(){ vA=alpha; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying float vA; void main(){ gl_FragColor=vec4(0.03,0.03,0.07,vA*0.62); }',
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; this.dirty = false;
  }
  add(id, x, z, strength, hw = 0.2) {
    const l = this.last.get(id);
    if (!l) { this.last.set(id, { x, z, nx: 0, nz: 0, has: false }); return; }
    const dx = x - l.x, dz = z - l.z; const d = Math.hypot(dx, dz);
    if (d < 0.35) return;
    const nx = -dz / d * hw, nz = dx / d * hw;
    const pnx = l.has ? l.nx : nx, pnz = l.has ? l.nz : nz;
    const q = this.n % this.max, b = q * 4; const p = this.pos; const y = 0.05;
    p.set([l.x + pnx, y, l.z + pnz, l.x - pnx, y, l.z - pnz, x + nx, y, z + nz, x - nx, y, z - nz], b * 3);
    this.al[b] = this.al[b + 1] = l.has ? strength : 0; this.al[b + 2] = this.al[b + 3] = strength;
    this.n++; l.x = x; l.z = z; l.nx = nx; l.nz = nz; l.has = true; this.dirty = true;
  }
  end(id) { this.last.delete(id); }
  clear() { this.pos.fill(0); this.al.fill(0); this.n = 0; this.last.clear(); this.dirty = true; }
  update() { if (this.dirty) { this.geo.attributes.position.needsUpdate = true; this.geo.attributes.alpha.needsUpdate = true; this.dirty = false; } }
}

/* White streaks whipping past the camera at speed. */
export class WindLines {
  constructor(n = 90) {
    this.n = n; this.p = new Float32Array(n * 3); this.geo = new THREE.BufferGeometry();
    this.line = new Float32Array(n * 6);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.line, 3));
    this.mat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, fog: false });
    this.obj = new THREE.LineSegments(this.geo, this.mat); this.obj.frustumCulled = false; this.obj.renderOrder = 7;
    for (let i = 0; i < n; i++) this.p[i * 3 + 1] = -100;
  }
  update(cam, vx, vz, speed01, dt) {
    const sp = Math.hypot(vx, vz); const on = speed01 > 0.55;
    this.mat.opacity += ((on ? Math.min(0.75, (speed01 - 0.5) * 1.8) : 0) - this.mat.opacity) * Math.min(1, 6 * dt);
    if (this.mat.opacity < 0.02) return;
    const dx = vx / (sp || 1), dz = vz / (sp || 1);
    const cx = cam.position.x, cz = cam.position.z;
    for (let i = 0; i < this.n; i++) {
      let px = this.p[i * 3], py = this.p[i * 3 + 1], pz = this.p[i * 3 + 2];
      const ahead = (px - cx) * dx + (pz - cz) * dz;
      if (py < 0 || ahead < -6 || ahead > 70) {
        const a = 18 + Math.random() * 50, s = (Math.random() - 0.5) * 2 * 14;
        px = cx + dx * a - dz * s; pz = cz + dz * a + dx * s; py = 0.4 + Math.random() * 9;
        this.p[i * 3] = px; this.p[i * 3 + 1] = py; this.p[i * 3 + 2] = pz;
      }
      const len = 2.5 + speed01 * 9;
      this.line[i * 6] = px; this.line[i * 6 + 1] = py; this.line[i * 6 + 2] = pz;
      this.line[i * 6 + 3] = px + dx * len; this.line[i * 6 + 4] = py; this.line[i * 6 + 5] = pz + dz * len;
    }
    this.geo.attributes.position.needsUpdate = true;
  }
}
