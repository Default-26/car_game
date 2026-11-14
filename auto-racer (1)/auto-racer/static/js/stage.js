import * as THREE from 'three';
import { loadGLB, buildCar } from './carmodel.js';
import { gradientMap } from './toon.js';

export class Stage {
  constructor(renderer, post) {
    this.r = renderer; this.post = post;
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(32, 1, 0.1, 200);
    this.t = 0; this.yaw = -0.6; this.vel = 0; this.drag = false; this.idle = 0;
    this.shift = 2.6;            // lateral screen shift (menu vs garage)
    this.targetShift = 2.6;
    this.car = null; this.token = 0;

    // radial comic stripes background (screen space)
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: { t: { value: 0 }, asp: { value: 1 } },
      vertexShader: 'varying vec2 vU; void main(){ vU=position.xy; gl_Position=vec4(position.xy,0.999,1.); }',
      fragmentShader: `varying vec2 vU; uniform float t; uniform float asp;
        void main(){
          vec2 p=vU*vec2(asp,1.); float a=atan(p.y,p.x)+t*0.05; float r=length(p);
          float s=step(0.5,fract(a*3.0));
          vec3 c1=vec3(0.03,0.02,0.12), c2=vec3(0.08,0.03,0.22);
          vec3 c=mix(c1,c2,s);
          c=mix(c,vec3(1.0,0.24,0.55),smoothstep(1.1,2.2,r)*0.35);
          vec2 g=fract(gl_FragCoord.xy/9.)-.5; float dot_=smoothstep(.34,.28,length(g))*smoothstep(0.2,1.6,r)*0.10;
          c+=dot_;
          c+=vec3(1.,.8,.2)*smoothstep(.55,0.,r)*0.18;
          gl_FragColor=vec4(c,1.); }`,
    }));
    bg.frustumCulled = false; bg.renderOrder = -100; this.bg = bg; this.scene.add(bg);

    // platform
    const gm = gradientMap();
    const plat = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.8, 0.3, 48), new THREE.MeshToonMaterial({ color: 0x23233a, gradientMap: gm }));
    disc.position.y = -0.15; plat.add(disc);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.09, 8, 64), new THREE.MeshBasicMaterial({ color: 0xffd21f }));
    rim.rotation.x = Math.PI / 2; rim.position.y = 0.01; plat.add(rim);
    const ring2 = new THREE.Mesh(new THREE.RingGeometry(3.2, 3.28, 64), new THREE.MeshBasicMaterial({ color: 0x18d4ff, side: THREE.DoubleSide }));
    ring2.rotation.x = -Math.PI / 2; ring2.position.y = 0.01; plat.add(ring2);
    this.scene.add(plat); this.plat = plat;

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x554466, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.6); key.position.set(4, 7, 5); this.scene.add(key);
    const rimL = new THREE.DirectionalLight(0x66ddff, 1.6); rimL.position.set(-6, 3, -5); this.scene.add(rimL);

    this.holder = new THREE.Group(); this.scene.add(this.holder);

    const el = renderer.domElement;
    el.addEventListener('pointerdown', (e) => { if (!this.active) return; this.drag = true; this.lastX = e.clientX; el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', (e) => { if (!this.drag) return; const dx = e.clientX - this.lastX; this.lastX = e.clientX; this.yaw += dx * 0.011; this.vel = dx * 0.011 * 40; this.idle = 0; });
    el.addEventListener('pointerup', () => { this.drag = false; });
  }

  async showCar(def, hex, stripes = null) {
    const my = ++this.token;
    const gltf = await loadGLB(def.model);
    if (my !== this.token) return;
    if (this.car) { this.holder.remove(this.car.root); this.car = null; }
    this.def = def;
    this.car = buildCar(def, gltf, hex, { outline: true, stripes });
    this.holder.add(this.car.root);
    this.yaw = -0.7;
  }
  setPaint(hex) { if (this.car) this.car.setPaint(hex); }
  setStripes(hex) { if (this.car) this.car.setStripes(hex); }

  setLayout(mode) { this.targetShift = mode === 'garage' ? 1.2 : 2.9; }

  update(dt) {
    this.t += dt; this.idle += dt;
    if (!this.drag) { this.vel *= Math.pow(0.04, dt); this.yaw += this.vel * dt; if (this.idle > 1.5) this.yaw += dt * 0.35; }
    this.shift += (this.targetShift - this.shift) * (1 - Math.exp(-5 * dt));
    this.holder.rotation.y = this.yaw;
    this.plat.rotation.y = this.yaw * 0.5;
    if (this.car) {
      const bob = Math.sin(this.t * 1.6) * 0.012; this.car.root.position.y = bob;
      for (const w of Object.values(this.car.wheels)) w.spinner.rotation.x += dt * 1.5;
      this.car.updateUniforms();
    }
    const L = this.car ? this.car.length : 5;
    const d = Math.max(9.5, L * 2.15);
    this.cam.position.set(0, 2.4 + L * 0.08, d); this.cam.lookAt(0, 0.9, 0);
    this.cam.setViewOffset(innerWidth, innerHeight, -this.shift * innerHeight * 0.09, 0, innerWidth, innerHeight);
    this.bg.material.uniforms.t.value = this.t; this.bg.material.uniforms.asp.value = innerWidth / innerHeight;
  }

  resize(w, h) { this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
  render() { this.post.render(this.scene, this.cam, { speed: 0, time: this.t, grade: { tint: [1.0, 1.0, 1.04], shadow: [0.85, 0.9, 1.15], sat: 1.25, contrast: 1.08, bright: 1.0 } }); }
}
