import * as THREE from 'three';
import { CarPhysics } from './physics.js';
import { loadGLB, buildCar } from './carmodel.js';
import { buildWorld, makeGantry } from './world.js';
import { applyTOD } from './toon.js';
import { Particles, SkidMarks, WindLines } from './fx.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const $ = (id) => document.getElementById(id);
const DISP = 3.6 * 1.25;      // arcade display factor (m/s -> km/h shown)
const START_IDX = 16;

/* 00'38"002 like the PS2 original */
export function fmtTime(t) {
  if (t == null || !isFinite(t)) return `--'--"---`;
  const m = Math.floor(t / 60), s = Math.floor(t % 60), ms = Math.floor((t % 1) * 1000);
  return `${String(m).padStart(2, '0')}'${String(s).padStart(2, '0')}"${String(ms).padStart(3, '0')}`;
}
const ordinal = (n) => (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'));

/* ------------------------------------------------------------------ input */
class Controls {
  constructor() {
    this.k = new Set(); this.onKey = null; this.touch = { left: 0, right: 0, gas: 0, brake: 0, hb: 0 };
    this.tilt = { on: false, invert: false, sens: 1, ax: 0, ay: 0, has: false, theta0: null };
    addEventListener('devicemotion', (e) => { const a = e.accelerationIncludingGravity; if (a && a.x != null) { this.tilt.ax = a.x; this.tilt.ay = a.y || 0; this.tilt.has = true; } });
    for (const [id, code] of [['tc-pause', 'Escape'], ['tc-cam', 'KeyC'], ['tc-reset', 'KeyR']]) {
      const el = $(id); if (el) el.addEventListener('pointerdown', (e) => { e.preventDefault(); this.onKey && this.onKey(code); });
    }
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.k.add(e.code);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (this.onKey) this.onKey(e.code);
    });
    addEventListener('keyup', (e) => this.k.delete(e.code));
    addEventListener('blur', () => { this.k.clear(); Object.keys(this.touch).forEach((k) => (this.touch[k] = 0)); });
    for (const [id, key] of [['tc-left', 'left'], ['tc-right', 'right'], ['tc-gas', 'gas'], ['tc-brake', 'brake'], ['tc-hb', 'hb']]) {
      const el = $(id); if (!el) continue;
      const set = (v) => (e) => { e.preventDefault(); this.touch[key] = v; el.classList.toggle('on', !!v); };
      el.addEventListener('pointerdown', set(1)); el.addEventListener('pointerup', set(0)); el.addEventListener('pointerleave', set(0)); el.addEventListener('pointercancel', set(0));
    }
  }
  setTilt(on, invert, sens) { Object.assign(this.tilt, { on, invert, sens }); this.tilt.theta0 = null; }
  tiltAngle() {
    const a = ((screen.orientation && screen.orientation.angle) || window.orientation || 0) * Math.PI / 180;
    const { ax, ay } = this.tilt;
    return Math.atan2(ax * Math.cos(a) - ay * Math.sin(a), ax * Math.sin(a) + ay * Math.cos(a));   // + = phone turned counter-clockwise (steer left)
  }
  calibrate() { this.tilt.theta0 = this.tilt.has ? this.tiltAngle() : null; }
  read() {
    const k = this.k, t = this.touch; let steer = 0, throttle = 0, brake = 0, handbrake = 0;
    if (k.has('KeyA') || k.has('ArrowLeft') || t.left) steer += 1;
    if (k.has('KeyD') || k.has('ArrowRight') || t.right) steer -= 1;
    if (k.has('KeyW') || k.has('ArrowUp') || t.gas) throttle = 1;
    if (k.has('KeyS') || k.has('ArrowDown') || t.brake) brake = 1;
    if (k.has('Space') || t.hb) handbrake = 1;
    if (this.tilt.on && this.tilt.has) {
      if (this.tilt.theta0 == null) this.tilt.theta0 = this.tiltAngle();
      const d = Math.atan2(Math.sin(this.tiltAngle() - this.tilt.theta0), Math.cos(this.tiltAngle() - this.tilt.theta0));
      const dead = 0.05, full = 0.5 / this.tilt.sens;
      let v = Math.max(0, Math.min(1, (Math.abs(d) - dead) / (full - dead))) * Math.sign(d);
      steer = this.tilt.invert ? -v : v;
    }
    const gp = (navigator.getGamepads && navigator.getGamepads()[0]) || null;
    if (gp) {
      const ax = Math.abs(gp.axes[0]) > 0.12 ? gp.axes[0] : 0; if (ax) steer = -ax;
      const rt = gp.buttons[7] ? gp.buttons[7].value : 0, lt = gp.buttons[6] ? gp.buttons[6].value : 0;
      if (rt > 0.05) throttle = rt; if (lt > 0.05) brake = lt;
      if (gp.buttons[0] && gp.buttons[0].pressed) throttle = 1;
      if (gp.buttons[1] && gp.buttons[1].pressed) brake = 1;
      if ((gp.buttons[2] && gp.buttons[2].pressed) || (gp.buttons[5] && gp.buttons[5].pressed)) handbrake = 1;
    }
    return { steer, throttle, brake, handbrake };
  }
}

/* ------------------------------------------------------------------ 7-segment LCD (speed readout) */
const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
function drawDigit(g, d, x, y, w, h, on, off) {
  const t = h * 0.14, s = SEG[d] || '';
  const segs = {
    a: [x + t, y, w - 2 * t, t], b: [x + w - t, y + t, t, h / 2 - t * 1.4], c: [x + w - t, y + h / 2 + t * 0.4, t, h / 2 - t * 1.4],
    d: [x + t, y + h - t, w - 2 * t, t], e: [x, y + h / 2 + t * 0.4, t, h / 2 - t * 1.4], f: [x, y + t, t, h / 2 - t * 1.4], g: [x + t, y + h / 2 - t / 2, w - 2 * t, t],
  };
  for (const [k, r] of Object.entries(segs)) { g.fillStyle = s.includes(k) ? on : off; g.fillRect(r[0], r[1], r[2], r[3]); }
}

/* ------------------------------------------------------------------ race */
export class Race {
  constructor(renderer, audio, post) {
    this.r = renderer; this.audio = audio; this.post = post; this.ctl = new Controls();
    this.cam = new THREE.PerspectiveCamera(66, innerWidth / innerHeight, 0.3, 2500);
    this.state = 'idle'; this.worlds = new Map();
    this.camMode = 0; this.ents = []; this.player = null; this.clock = 0; this.flash = 0; this.fxSpeed = 0;
    this.ctl.onKey = (c) => {
      if (this.state === 'idle') return;
      if (c === 'KeyC') { this.camMode = (this.camMode + 1) % 4; this.hudToast(['CHASE', 'CLOSE', 'HOOD', 'FAR'][this.camMode] + ' CAM'); }
      if (c === 'KeyR' && (this.state === 'racing' || this.state === 'countdown')) this.respawn();
      if ((c === 'Escape' || c === 'KeyP') && this.onPauseKey) this.onPauseKey();
    };
    this.mini = $('minimap').getContext('2d'); this.gauge = $('gauge').getContext('2d');
  }

  /* ---------- setup ---------- */
  async prepare(o, progress = () => {}) {
    this.dispose();
    this.o = o; this.track = o.track; this.quality = o.quality;
    this.track.setReverse(!!o.reverse);
    this.camMode = o.cam || 0; this.units = o.units || 'kmh';

    let w = this.worlds.get(o.trackId);
    if (!w) {
      const scene = new THREE.Scene();
      progress(0.1, 'Loading city…');
      w = await buildWorld(scene, this.track, o.quality, (e) => e.total && progress(0.1 + 0.5 * e.loaded / e.total, 'Loading city…'));
      this.worlds.set(o.trackId, w);
    }
    this.scene = w.scene; this.world = w;
    this.P = applyTOD(w, o.tod || 'day');
    this.camLights = this.P.lights;

    this.particles = new Particles(o.quality === 'low' ? 900 : 2200); this.scene.add(this.particles.points);
    this.skid = new SkidMarks(o.quality === 'low' ? 1200 : 3500); this.scene.add(this.skid.mesh);
    this.wind = new WindLines(o.quality === 'low' ? 40 : 90); this.scene.add(this.wind.obj);
    this.headlight = new THREE.SpotLight(0xfff1c8, 1400, 110, 0.62, 0.6, 1.3); this.headlight.visible = !!this.P.lights;
    this.scene.add(this.headlight, this.headlight.target);

    this.gantries = [];
    const tr = this.track;
    const place = (idx, label, color) => {
      const [x, z, h] = tr.at(idx); const hwW = 24 * tr.S * 0.98;
      const g = makeGantry(label, hwW * 2, color); g.position.set(x, 0, z); g.rotation.y = h; this.scene.add(g); this.gantries.push(g);
    };
    this.finishIdx = tr.n - 12;
    place(START_IDX, 'START', '#ffd21f');
    if (o.mode !== 'free') place(this.finishIdx, 'FINISH', '#ff3d8b');

    progress(0.65, 'Preparing cars…');
    const net = o.net || null; this.net = net ? net.conn : null;
    const nAI = !net && o.mode === 'race' ? o.rivals : 0;
    const total = net ? net.players.length : nAI + 1; const slotOfPlayer = o.mode === 'race' ? nAI : 0;
    const palette = o.palette.filter((p) => p.hex);
    const names = ['KAZE', 'NITRO', 'DRIFTER', 'ROOKIE', 'BLAZE', 'GHOST', 'VIPER', 'TURBO'];
    const stripePool = [null, '#ffffff', '#111118', '#ffd21f', '#ffffff', null];
    this.ents = [];
    let ai = 0;
    for (let s = 0; s < total; s++) {
      let def, hex, stripes, name, tune, isP, remote = false, netId = null;
      if (net) {
        const pl = net.players[s]; isP = pl.id === net.myId; remote = !isP; netId = pl.id;
        def = o.cars.find((c) => c.id === pl.car) || o.cars[0]; hex = pl.color || def.defaultColor; stripes = pl.stripes || null; name = pl.name; tune = pl.tune || { grip: 0, power: 0 };
      } else {
        isP = s === slotOfPlayer;
        def = isP ? o.car : o.cars[(ai + 1) % o.cars.length];
        hex = isP ? o.color : palette[(ai * 3 + 2) % palette.length].hex;
        stripes = isP ? o.stripes : stripePool[ai % stripePool.length];
        name = isP ? o.name : names[ai % names.length]; tune = isP ? o.tune : { grip: 0, power: 0 };
      }
      const ent = await this.makeEntity(def, hex, isP, name, tune, stripes);
      ent.remote = remote; ent.netId = netId; ent.buf = [];
      const row = Math.floor(s / 2), col = s % 2 === 0 ? 1 : -1;
      const back = 7 + row * 10 + (col < 0 ? 3.5 : 0);
      const [x, z, h] = tr.at(START_IDX - back / tr.step, col * 5.2);
      ent.phys.place(x, z, h); ent.idx = tr.nearest(x, z, START_IDX, 60); ent.sync();
      if (!isP && !remote) { ent.ai = { skill: 0.86 + Math.random() * 0.12, lane: (Math.random() - 0.5) * 12, react: Math.random() * 0.5, stuck: 0 }; ai++; }
      ent.model.setLights(!!this.P.lights, 0);
      this.ents.push(ent);
    }
    if (this.net) {
      this.netSendT = 0;
      this.netOff = [
        this.net.on('s', (m) => this.onNetState(m)),
        this.net.on('fin', (m) => { const e = this.ents.find((x) => x.netId === m.id); if (e && !e.finished) { e.finished = true; e.finishTime = m.time; } }),
        this.net.on('left', (m) => this.removeRemote(m.id)),
      ];
    }
    this.player = this.ents.find((e) => e.isPlayer);
    this.pbKey = `ar_pb_${o.car.id}_${o.trackId}_${o.reverse ? 'r' : 'f'}`;
    this.pb = parseFloat(localStorage.getItem(this.pbKey) || '0') || null;
    this.buildMinimap();
    $('h-posmax').textContent = '/ ' + total;
    $('hud-pos').style.display = o.mode === 'race' || net ? '' : 'none';
    $('hud-pills').style.display = o.mode === 'free' ? 'none' : '';
    this.camH = this.player.phys.h; this.camPos = new THREE.Vector3(); this.camInit = false;
    this.state = 'ready'; progress(1, 'Ready');
  }

  async makeEntity(def, hex, isPlayer, name, tune, stripes) {
    const gltf = await loadGLB(def.model);
    const model = buildCar(def, gltf, hex, { outline: isPlayer || this.quality !== 'low', stripes });
    const phys = new CarPhysics(def.phys, tune);
    this.scene.add(model.root);
    const e = {
      def, name, isPlayer, model, phys, hex, idx: 0, frac: 0, prog: 0, finished: false, finishTime: null, wheelAng: 0, pitch: 0, roll: 0, lastVF: 0, lastGear: 0,
      ai: null, inp: { steer: 0, throttle: 0, brake: 0, handbrake: 0 }, id: Math.random().toString(36).slice(2),
      sync() {
        const p = this.phys; model.root.position.set(p.x, 0, p.z);
        model.root.rotation.order = 'YXZ'; model.root.rotation.set(this.pitch, p.h, this.roll);
      },
    };
    if (this.audio.ctx) this.audio.addEngine(e.id, def.engine, isPlayer);
    return e;
  }

  dispose() {
    if (this.scene) {
      for (const e of this.ents) { this.scene.remove(e.model.root); this.audio.removeEngine(e.id); }
      for (const o of [this.particles && this.particles.points, this.skid && this.skid.mesh, this.wind && this.wind.obj, this.headlight, this.headlight && this.headlight.target]) o && this.scene.remove(o);
      for (const g of this.gantries || []) this.scene.remove(g);
    }
    if (this.netOff) { this.netOff.forEach((f) => f()); this.netOff = null; }
    this.net = null;
    this.ents = []; this.player = null; this.gantries = []; this.state = 'idle';
    this.audio.silenceEnv();
  }

  /* ---------- flow ---------- */
  start() {
    if (this.state !== 'ready') return;
    this.state = 'countdown'; this.cd = 0; this.cdStep = 0; this.raceT = 0; this.topSpeed = 0; this.wrongT = 0; this.driftT = 0; this.finishT = 0;
    this.sector = 0; this.sectorT0 = 0; this.splitShow = 0;
    $('hud').classList.remove('hidden'); this.ctl.calibrate();
    if (this.audio.ctx) this.audio.startMusic(true);
  }

  pause(on) {
    if (on && (this.state === 'racing' || this.state === 'countdown')) { this.prevState = this.state; this.state = 'paused'; this.audio.silenceEnv(); this.ents.forEach((e) => this.audio.updateEngine(e.id, 0.1, 0, 0, 0)); }
    else if (!on && this.state === 'paused') this.state = this.prevState;
  }

  respawn() {
    const p = this.player; if (!p) return;
    const [x, z, h] = this.track.at(p.idx, 0);
    p.phys.place(x, z, h); p.phys.vx = p.phys.vz = 0; this.hudToast('RESET');
  }

  hudBig(text, pop = true) { const el = $('h-big'); el.textContent = text; el.classList.remove('pop'); void el.offsetWidth; if (pop) el.classList.add('pop'); }
  hudToast(t) { const el = $('h-toast'); el.textContent = t; el.classList.add('on'); clearTimeout(this._tt); this._tt = setTimeout(() => { el.classList.remove('on'); this._tt = null; }, 1300); }

  /* ---------- per-frame ---------- */
  update(dtRaw) {
    if (this.state === 'idle' || this.state === 'ready') return;
    const dt = Math.min(dtRaw, 1 / 20);
    this.clock += dt;
    if (this.state === 'paused') { this.updateCamera(0); return; }
    const tr = this.track;

    if (this.state === 'countdown') {
      this.cd += dt;
      const steps = [[0.4, '3'], [1.4, '2'], [2.4, '1'], [3.4, 'GO!']];
      while (this.cdStep < steps.length && this.cd >= steps[this.cdStep][0]) {
        const t = steps[this.cdStep][1]; this.hudBig(t); this.audio.countdown(t === 'GO!');
        if (t === 'GO!') { this.state = 'racing'; setTimeout(() => { if (this.state === 'racing') $('h-big').textContent = ''; }, 900); }
        this.cdStep++;
      }
    }
    const racing = this.state === 'racing' || this.state === 'finished';
    if (this.state === 'racing') this.raceT += dt;

    const inp = this.ctl.read();
    const steps = Math.max(1, Math.ceil(dt / (1 / 90))); const h = dt / steps;
    for (let s = 0; s < steps; s++) {
      for (const e of this.ents) {
        if (e.remote) continue;
        let input;
        if (e.isPlayer) {
          if (this.state === 'racing') input = inp;
          else if (this.state === 'finished') input = this.autopilot(e);
          else input = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };
        } else input = (this.state === 'racing' || this.state === 'finished') ? this.aiInput(e, h) : { steer: 0, throttle: 0, brake: 1, handbrake: 0 };
        e.inp = input;
        e.phys.step(h, input, tr);
      }
      for (let i = 0; i < this.ents.length; i++) for (let j = i + 1; j < this.ents.length; j++) {
        const A = this.ents[i], B = this.ents[j];
        if (A.remote && B.remote) continue;
        if (A.remote) CarPhysics.collideKinematic(B.phys, A.phys); else if (B.remote) CarPhysics.collideKinematic(A.phys, B.phys);
        else CarPhysics.collide(A.phys, B.phys);
      }
    }

    this.updateRemotes(dt);
    this.netSend(dt);
    const P = this.player;
    for (const e of this.ents) {
      const p = e.phys;
      e.idx = tr.nearest(p.x, p.z, e.idx, 30);
      const px = tr.pts[e.idx * 2], pz = tr.pts[e.idx * 2 + 1], hd = tr.hdg[e.idx];
      e.frac = clamp(((p.x - px) * Math.sin(hd) + (p.z - pz) * Math.cos(hd)) / tr.step, -0.5, 0.5);
      e.prog = e.idx + e.frac;
      if (!e.remote && !e.finished && this.o.mode !== 'free' && e.idx >= this.finishIdx && racing) {
        e.finished = true; e.finishTime = this.raceT;
        if (e.isPlayer) this.onPlayerFinish();
      }
      // attitude
      const ax = (p.vF - e.lastVF) / Math.max(dt, 1e-3); e.lastVF = p.vF;
      e.pitch += (clamp(-ax * 0.0035, -0.05, 0.05) - e.pitch) * Math.min(1, 8 * dt);
      e.roll += (clamp(p.yaw * Math.min(p.speed, 40) * 0.0042, -0.09, 0.09) - e.roll) * Math.min(1, 8 * dt);
      e.sync();
      e.model.updateUniforms();
      this.animateWheels(e, dt);
      this.effects(e, dt);
      e.model.setLights(!!this.P.lights, e.inp.brake > 0.2 && p.vF > 2 ? 1 : 0);
    }

    if (this.state === 'finished') {
      this.finishT += dt;
      if (this.finishT > 2.6 && !this.reported) { this.reported = true; this.onFinish && this.onFinish(this.results()); }
    }

    const order = [...this.ents].sort((a, b) => (b.finished - a.finished) || (a.finished ? a.finishTime - b.finishTime : b.prog - a.prog));
    order.forEach((e, i) => (e.place = i + 1));
    this.topSpeed = Math.max(this.topSpeed || 0, P.phys.speed * DISP);

    // sector splits
    if (this.state === 'racing' && this.o.mode !== 'free') {
      const sec = Math.floor(clamp(P.idx / this.finishIdx, 0, 0.999) * 4);
      if (sec > this.sector) { const split = this.raceT - this.sectorT0; this.sectorT0 = this.raceT; this.sector = sec; this.hudToast(`SECTOR ${sec}  ${fmtTime(split)}`); }
    }

    // wrong way
    const tx = Math.sin(tr.hdg[P.idx]), tz = Math.cos(tr.hdg[P.idx]);
    if (this.state === 'racing' && (P.phys.vx * tx + P.phys.vz * tz) < -3 && P.phys.speed > 5) this.wrongT += dt; else this.wrongT = Math.max(0, this.wrongT - dt * 2);
    $('h-wrong').classList.toggle('hidden', this.wrongT < 0.8 || this.o.mode === 'free');

    if (P.phys.drifting && this.state === 'racing') { this.driftT += dt; if (this.driftT > 0.9) { $('h-toast').textContent = `DRIFT ${this.driftT.toFixed(1)}s`; $('h-toast').classList.add('on'); } }
    else if (this.driftT > 0) { this.driftT = 0; if (!this._tt) $('h-toast').classList.remove('on'); }

    this.flash = Math.max(0, this.flash - dt * 3.2);
    this.particles.update(dt); this.skid.update();
    this.updateAudio(dt);
    this.updateCamera(dt);
    this.updateHud();
  }

  /* ---------- wheels ---------- */
  animateWheels(e, dt) {
    const p = e.phys; e.wheelAng += p.vF * dt;
    const brake = e.inp.brake > 0.3 && p.vF > 3;
    for (const [k, w] of Object.entries(e.model.wheels)) {
      // locked when handbraking (rear) or braking very hard; otherwise rolling with speed
      const lock = (e.inp.handbrake && (k === 'RL' || k === 'RR') && p.speed > 4);
      if (!lock) w.spinner.rotation.x = (e.wheelAng + (e.inp.throttle > 0.9 && p.speed < 9 ? this.clock * 18 : 0)) / w.radius;
      if (k === 'FL' || k === 'FR') w.pivot.rotation.y = p.steer * 0.5;
    }
    if (brake) e.model.root.rotation.x += 0;   // (pitch handled above)
  }

  /* ---------- particles, skids, sparks ---------- */
  effects(e, dt) {
    const p = e.phys, s = Math.sin(p.h), c = Math.cos(p.h), pr = this.particles, inp = e.inp;
    const rear = (side) => [p.x + c * side * 0.95 - s * 1.7, p.z - s * side * 0.95 - c * 1.7];
    const moving = p.speed > 3;
    const hardBrake = inp.brake > 0.6 && p.vF > 16;
    const launch = inp.throttle > 0.85 && p.speed < 12 && p.vF > -1 && this.state === 'racing' && this.raceT < 4.5;
    const slide = p.drifting || (inp.handbrake && p.speed > 8);
    const skidding = slide || hardBrake || launch;
    const strength = clamp(Math.abs(p.vL) / 5 + (hardBrake ? 0.55 : 0) + (launch ? 0.5 : 0), 0.28, 1);
    for (const side of [-1, 1]) {
      const [rx, rz] = rear(side); const id = e.id + side;
      if (skidding && moving) {
        this.skid.add(id, rx, rz, strength);
        if (Math.random() < (slide ? 0.7 : 0.4)) pr.smoke(rx, rz, p.vx, p.vz, slide ? 1.1 : 0.8);
      } else this.skid.end(id);
    }
    if (skidding && (hardBrake || p.drifting) && Math.random() < 0.35) { for (const side of [-1, 1]) { const fx = p.x + c * side * 0.95 + s * 1.5, fz = p.z - s * side * 0.95 + c * 1.5; if (hardBrake) { this.skid.add(e.id + 'f' + side, fx, fz, strength * 0.7); } } }
    else { this.skid.end(e.id + 'f-1'); this.skid.end(e.id + 'f1'); }

    // exhaust flames on upshift / lift-off pops
    const L = e.model.length / 2;
    const ex = (side) => [p.x + c * side * 0.55 - s * (L + 0.1), p.z - s * side * 0.55 - c * (L + 0.1)];
    if (p.gear > e.lastGear && e.lastGear > 0 && inp.throttle > 0.5 && p.speed > 8) for (let i = 0; i < 7; i++) { const [fx, fz] = ex(i % 2 ? 1 : -1); pr.flame(fx, 0.5, fz, -s * 6 + p.vx * 0.5, 0.2, -c * 6 + p.vz * 0.5); }
    if (e.prevThr > 0.6 && inp.throttle < 0.1 && p.rpm > 0.7 && Math.random() < 0.6) { const [fx, fz] = ex(Math.random() < 0.5 ? 1 : -1); pr.flame(fx, 0.5, fz, -s * 4, 0.3, -c * 4); }
    e.prevThr = inp.throttle; e.lastGear = p.gear;

    // wall scrape sparks + dust
    if (p.scrape > 0.5 && p.speed > 5) {
      const wx = p.x - p.wallN[0] * 1.25, wz = p.z - p.wallN[1] * 1.25;
      for (let i = 0; i < 3; i++) pr.spark(wx, 0.5 + Math.random() * 0.4, wz, p.vx * 0.35, p.vz * 0.35, 1);
      if (Math.random() < 0.4) pr.dust(wx, wz, p.vx, p.vz);
    }
    // impacts
    if (p.hit > 0.01) {
      const near = e.isPlayer || e.model.root.position.distanceTo(this.player.model.root.position) < 45;
      if (near) this.audio.crash(p.hit);
      if (e.isPlayer) { this.shake = Math.max(this.shake || 0, p.hit); this.flash = Math.max(this.flash, Math.min(0.5, p.hit * 0.8)); }
      const col = new THREE.Color(e.hex || '#cccccc'); const cc = [col.r, col.g, col.b];
      const wx = p.x - p.wallN[0] * 1.2, wz = p.z - p.wallN[1] * 1.2;
      for (let i = 0; i < 10 + p.hit * 18; i++) pr.spark(wx, 0.7, wz, p.vx * 0.2, p.vz * 0.2, 1.3);
      for (let i = 0; i < 4 + p.hit * 8; i++) pr.chip(p.x, 0.8, p.z, p.vx * 0.25, p.vz * 0.25, i % 3 ? cc : [0.1, 0.1, 0.14]);
      for (let i = 0; i < 4; i++) pr.dust(wx, wz, p.vx * 0.3, p.vz * 0.3);
      p.hit = 0;
    }
    // launch burst at GO
    if (this.state === 'racing' && this.raceT < dt * 1.5 && !e.launched) { e.launched = true; for (let i = 0; i < 6; i++) { const [rx, rz] = rear(i % 2 ? 1 : -1); pr.smoke(rx, rz, 0, 0, 1.1); } }
  }

  onPlayerFinish() {
    this.state = 'finished'; this.finishT = 0; this.reported = false;
    const t = this.player.finishTime;
    if (this.o.mode !== 'free' && (!this.pb || t < this.pb)) { this.pb = t; localStorage.setItem(this.pbKey, String(t)); this.newPB = true; } else this.newPB = false;
    this.hudBig(this.o.mode === 'race' ? `${this.player.place || 1}${ordinal(this.player.place || 1)}!` : 'FINISH!');
    this.audio.finish();
    this.flash = 0.4;
    if (this.net) this.net.send({ t: 'fin', id: this.net.id, time: t });
  }

  results() {
    const t = this.player.finishTime;
    const order = [...this.ents].sort((a, b) => (b.finished - a.finished) || (a.finished ? a.finishTime - b.finishTime : b.prog - a.prog));
    return {
      time: t, topSpeed: this.topSpeed, pos: order.indexOf(this.player) + 1, total: this.ents.length, newPB: this.newPB,
      standings: order.map((e) => ({ name: e.name, car: e.def.name, time: e.finishTime, you: e.isPlayer })),
    };
  }

  /* ---------- multiplayer ---------- */
  netSend(dt) {
    if (!this.net || !this.net.connected || !this.player) return;
    this.netSendT -= dt; if (this.netSendT > 0) return; this.netSendT = 1 / 20;
    const p = this.player.phys, i = this.player.inp, r = (v) => Math.round(v * 100) / 100;
    this.net.send({ t: 's', id: this.net.id, x: r(p.x), z: r(p.z), h: Math.round(p.h * 1000) / 1000, vx: r(p.vx), vz: r(p.vz), yaw: r(p.yaw), st: r(p.steer), rpm: r(p.rpm), g: p.gear, th: i.throttle > 0.1 ? 1 : 0, br: i.brake > 0.1 ? 1 : 0, hb: i.handbrake ? 1 : 0, dr: p.drifting ? 1 : 0, sl: r(p.slip), fin: this.player.finished ? 1 : 0 });
  }
  onNetState(m) {
    const e = this.ents.find((x) => x.netId === m.id); if (!e) return;
    m.rt = performance.now() / 1000; e.buf.push(m); if (e.buf.length > 30) e.buf.shift();
  }
  removeRemote(id) {
    const i = this.ents.findIndex((x) => x.netId === id); if (i < 0) return;
    const e = this.ents[i]; this.scene.remove(e.model.root); this.audio.removeEngine(e.id); this.ents.splice(i, 1);
    $('h-posmax').textContent = '/ ' + this.ents.length; this.hudToast(`${e.name} LEFT`);
  }
  updateRemotes(dt) {
    const now = performance.now() / 1000 - 0.1;       // render 100ms in the past
    for (const e of this.ents) {
      if (!e.remote || !e.buf.length) continue;
      const b = e.buf; let a = null, c = null;
      for (let i = b.length - 1; i >= 0; i--) { if (b[i].rt <= now) { a = b[i]; c = b[i + 1] || null; break; } }
      const p = e.phys; let s;
      if (!a) s = b[0];
      else if (!c) {                                    // extrapolate briefly
        const dtE = Math.min(0.35, now - a.rt); s = { ...a, x: a.x + a.vx * dtE, z: a.z + a.vz * dtE, h: a.h + a.yaw * dtE };
      } else {
        const k = (now - a.rt) / Math.max(1e-3, c.rt - a.rt); let dh = c.h - a.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        s = { ...c, x: a.x + (c.x - a.x) * k, z: a.z + (c.z - a.z) * k, h: a.h + dh * k };
      }
      p.x = s.x; p.z = s.z; p.h = s.h; p.vx = s.vx; p.vz = s.vz; p.yaw = s.yaw; p.steer = s.st; p.rpm = s.rpm; p.gear = s.g; p.slip = s.sl; p.drifting = !!s.dr;
      p.speed = Math.hypot(s.vx, s.vz); p.vF = s.vx * Math.sin(s.h) + s.vz * Math.cos(s.h); p.vL = s.vx * Math.cos(s.h) - s.vz * Math.sin(s.h);
      e.inp = { steer: s.st, throttle: s.th, brake: s.br, handbrake: s.hb };
    }
  }

  /* ---------- AI ---------- */
  aiInput(e, dt) {
    const tr = this.track, p = e.phys, a = e.ai, i = e.idx;
    if (this.raceT < a.react) return { steer: 0, throttle: 0, brake: 1, handbrake: 0 };
    const look = 11 + p.speed * 0.5;
    const li = i + look / tr.step;
    const hw = 24 * tr.S;
    let lane = clamp(a.lane, -hw * 0.55, hw * 0.55);
    for (const o of this.ents) {
      if (o === e) continue; const dx = o.phys.x - p.x, dz = o.phys.z - p.z; const d = Math.hypot(dx, dz);
      if (d < 18) { const fwd = dx * Math.sin(p.h) + dz * Math.cos(p.h); if (fwd > 0) { const side = dx * Math.cos(p.h) - dz * Math.sin(p.h); lane += (side > 0 ? -1 : 1) * 3.5 * (1 - d / 18); } }
    }
    const [tx, tz] = tr.at(li, clamp(lane, -hw * 0.6, hw * 0.6));
    const err = wrap(Math.atan2(tx - p.x, tz - p.z) - p.h);
    const steer = clamp(err * 2.0, -1, 1);
    const curv = tr.maxCurv(i, 14 + p.speed * 0.5 / tr.step);
    let rubber = 1;
    if (this.player) rubber = 1 + clamp((this.player.idx - e.idx) * 0.0012, -0.05, 0.07);
    const vMax = Math.min(p.p.topSpeed * a.skill * rubber, Math.sqrt((30 + p.p.grip * 2.6) * a.skill / Math.max(curv, 0.0006)));
    let throttle = 1, brake = 0;
    if (p.speed > vMax * 1.04) { throttle = 0; brake = clamp((p.speed - vMax) / 8, 0.2, 1); }
    else if (p.speed > vMax) throttle = 0.3;
    if (Math.abs(err) > 0.9) throttle *= 0.5;
    if (p.speed < 1.5 && this.raceT > 3) { a.stuck += dt; if (a.stuck > 2.2) { const [x, z, h] = tr.at(e.idx + 2, 0); p.place(x, z, h); a.stuck = 0; } } else a.stuck = 0;
    return { steer, throttle, brake, handbrake: 0 };
  }

  autopilot(e) {
    const tr = this.track, p = e.phys;
    const [tx, tz] = tr.at(e.idx + 5 + p.speed * 0.15, 0);
    const err = wrap(Math.atan2(tx - p.x, tz - p.z) - p.h);
    return { steer: clamp(err * 2, -1, 1), throttle: p.speed < p.p.topSpeed * 0.35 ? 0.6 : 0, brake: p.speed > p.p.topSpeed * 0.4 ? 0.3 : 0, handbrake: 0 };
  }

  /* ---------- audio ---------- */
  updateAudio() {
    const a = this.audio; if (!a.ctx) return;
    const P = this.player; const inp = this.ctl.k;
    const gas = inp.has('KeyW') || inp.has('ArrowUp') || this.ctl.touch.gas;
    const thr = (this.state === 'racing' || this.state === 'countdown') && gas ? 1 : 0.15;
    for (const e of this.ents) {
      if (e.isPlayer) a.updateEngine(e.id, e.phys.rpm, thr, 1, 0);
      else {
        const dx = e.phys.x - P.phys.x, dz = e.phys.z - P.phys.z; const d = Math.hypot(dx, dz);
        const side = (dx * Math.cos(P.phys.h) - dz * Math.sin(P.phys.h));
        a.updateEngine(e.id, e.phys.rpm, 0.8, clamp(1 - d / 90, 0, 1), clamp(side / 25, -1, 1));
      }
    }
    a.updateEnv(this.state === 'racing' ? P.phys.slip * (P.phys.drifting ? 1 : 0.35) : 0, clamp(P.phys.speed / P.phys.p.topSpeed, 0, 1), P.phys.scrape * (P.phys.speed > 4 ? 1 : 0));
  }

  /* ---------- camera ---------- */
  updateCamera(dt) {
    const P = this.player; if (!P) return; const p = P.phys; const cam = this.cam;
    let targetH = p.h;
    if (p.speed > 6) { const vh = Math.atan2(p.vx, p.vz); const d = wrap(vh - p.h); targetH = p.h + clamp(d, -0.6, 0.6) * 0.45; }
    this.camH += wrap(targetH - this.camH) * Math.min(1, (this.camMode === 3 ? 3 : 6.5) * dt || 1);
    let h = this.camH, dist, up, la;
    if (this.state === 'countdown') {
      const k = clamp(this.cd / 3.4, 0, 1), e = 1 - Math.pow(1 - k, 3);
      h += (1 - e) * 2.2; dist = 8.8 + (1 - e) * 6; up = 2.9 + (1 - e) * 1.8; la = 5; this.camH = p.h;
    } else if (this.camMode === 0) { dist = 8.6; up = 2.9; la = 7; }
    else if (this.camMode === 1) { dist = 5.8; up = 1.9; la = 6; }
    else if (this.camMode === 3) { dist = 17; up = 11; la = 8; }
    else { dist = -0.6; up = 1.25; la = 14; }
    const s = Math.sin(h), c = Math.cos(h);
    const want = new THREE.Vector3(p.x - s * dist, up, p.z - c * dist);
    if (this.camMode === 2 && this.state !== 'countdown') { want.set(p.x + Math.sin(p.h) * 0.9, 1.25, p.z + Math.cos(p.h) * 0.9); h = p.h; }
    if (!this.camInit) { this.camPos.copy(want); this.camInit = true; }
    this.camPos.lerp(want, this.camMode === 2 ? 1 : Math.min(1, (dt || 1) * 14));
    cam.position.copy(this.camPos);
    if (this.shake > 0.001) { cam.position.x += (Math.random() - .5) * this.shake * 1.4; cam.position.y += (Math.random() - .5) * this.shake; this.shake *= 0.86; }
    const sp = clamp(p.speed / p.p.topSpeed, 0, 1.1);
    cam.lookAt(p.x + Math.sin(h) * la, 1.2, p.z + Math.cos(h) * la);
    const fov = 64 + sp * 20 + (this.camMode === 2 ? 6 : 0);
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov += (fov - cam.fov) * Math.min(1, 5 * (dt || 1)); cam.updateProjectionMatrix(); }
    this.fxSpeed = this.state === 'racing' || this.state === 'finished' ? clamp((sp - 0.3) / 0.7, 0, 1) : 0;
    this.world.sky.position.copy(cam.position); this.world.sky.material.uniforms.t.value = this.clock;
    this.world.sun.position.set(p.x + this.world.sunDir.x * 80, 20 + this.world.sunDir.y * 80, p.z + this.world.sunDir.z * 80);
    this.world.sun.target.position.set(p.x, 0, p.z);
    this.wind.update(cam, p.vx, p.vz, this.state === 'racing' ? sp : 0, dt || 0.016);
    if (this.headlight.visible) {
      this.headlight.position.set(p.x + Math.sin(p.h) * 1.5, 1.0, p.z + Math.cos(p.h) * 1.5);
      this.headlight.target.position.set(p.x + Math.sin(p.h) * 30, 0, p.z + Math.cos(p.h) * 30);
    }
  }

  /* ---------- HUD ---------- */
  updateHud() {
    const P = this.player, p = P.phys;
    const place = P.place || 1;
    $('h-pos').textContent = place; $('h-ord').textContent = ordinal(place);
    const t = this.state === 'countdown' ? 0 : (this.state === 'finished' ? P.finishTime : this.raceT);
    $('h-time').textContent = fmtTime(t);
    $('h-best').textContent = fmtTime(this.pb || 0);
    $('h-split').textContent = fmtTime(this.state === 'racing' ? this.raceT - this.sectorT0 : 0);
    $('h-lapn').textContent = Math.round(clamp(P.idx / this.finishIdx, 0, 1) * 100) + '%';
    this.drawGauge();
    this.drawMinimap();
  }

  drawGauge() {
    const g = this.gauge, P = this.player, p = P.phys; const W = 420, H = 360;
    g.clearRect(0, 0, W, H);
    const cx = 285, cy = 175, R = 128;
    const redK = Math.round(P.def.phys.redline / 1000); const maxK = Math.max(8, redK + 1);
    const a0 = 0.75 * Math.PI, sweep = 1.5 * Math.PI;           // dial runs 135deg -> 405deg (clockwise)
    const ang = (v) => a0 + (v / maxK) * sweep;
    // face
    g.save();
    g.fillStyle = 'rgba(8,8,22,.78)'; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill();
    g.lineWidth = 6; g.strokeStyle = '#ecefff'; g.stroke();
    g.lineWidth = 3; g.strokeStyle = '#05050f'; g.beginPath(); g.arc(cx, cy, R + 4, 0, 7); g.stroke();
    // red zone
    g.lineWidth = 12; g.strokeStyle = '#ff2d3d'; g.beginPath(); g.arc(cx, cy, R - 14, ang(redK - 0.9), ang(maxK)); g.stroke();
    // ticks + numbers
    g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'italic 900 24px Impact, Arial Black, sans-serif';
    for (let k = 0; k <= maxK * 2; k++) {
      const v = k / 2, a = ang(v), major = k % 2 === 0;
      g.lineWidth = major ? 4 : 2; g.beginPath();
      g.moveTo(cx + Math.cos(a) * (R - 6), cy + Math.sin(a) * (R - 6)); g.lineTo(cx + Math.cos(a) * (R - (major ? 24 : 16)), cy + Math.sin(a) * (R - (major ? 24 : 16))); g.stroke();
      if (major) { g.fillStyle = v >= redK - 0.9 ? '#ff7a85' : '#fff'; g.fillText(String(v), cx + Math.cos(a) * (R - 44), cy + Math.sin(a) * (R - 44)); }
    }
    g.fillStyle = '#9ab'; g.font = '700 11px Tahoma, sans-serif'; g.fillText('x1000rpm', cx, cy + 40); g.fillText('REV', cx + 62, cy + 78);
    // needle
    const na = ang(clamp(p.rpm, 0, 1.02) * maxK * 0.93);
    g.strokeStyle = '#ff2d3d'; g.lineWidth = 5; g.lineCap = 'round'; g.beginPath();
    g.moveTo(cx - Math.cos(na) * 22, cy - Math.sin(na) * 22); g.lineTo(cx + Math.cos(na) * (R - 18), cy + Math.sin(na) * (R - 18)); g.stroke();
    g.fillStyle = '#111'; g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, 11, 0, 7); g.fill(); g.stroke();
    // turbo mini gauge
    const tx = 372, ty = 268, tr = 40, boost = clamp(p.rpm * (P.inp && P.inp.throttle > 0.1 ? 1 : 0.35), 0, 1);
    g.fillStyle = 'rgba(8,8,22,.8)'; g.beginPath(); g.arc(tx, ty, tr, 0, 7); g.fill(); g.strokeStyle = '#ecefff'; g.lineWidth = 3; g.stroke();
    const ta = 0.75 * Math.PI + boost * 1.5 * Math.PI;
    g.strokeStyle = '#ff2d3d'; g.lineWidth = 3; g.beginPath(); g.moveTo(tx, ty); g.lineTo(tx + Math.cos(ta) * (tr - 7), ty + Math.sin(ta) * (tr - 7)); g.stroke();
    g.fillStyle = '#9ab'; g.font = '700 9px Tahoma'; g.fillText('TURBO', tx, ty + 22);
    // gear tag
    const gear = p.gear === -1 ? 'R' : p.gear === 0 ? 'N' : String(p.gear);
    g.save(); g.translate(112, 62); g.transform(1, 0, -0.22, 1, 0, 0);
    g.fillStyle = '#000'; g.fillRect(-4, -4, 66, 70); g.strokeStyle = '#fff'; g.lineWidth = 3; g.strokeRect(-4, -4, 66, 70);
    g.fillStyle = '#fff'; g.font = 'italic 900 58px Impact, Arial Black, sans-serif'; g.fillText(gear, 29, 33); g.restore();
    g.fillStyle = '#ffd21f'; g.font = 'italic 900 15px Impact, sans-serif'; g.fillText('AT', 128, 118);
    // speed LCD
    const mph = this.units === 'mph'; const v = Math.round(p.speed * DISP * (mph ? 0.6214 : 1));
    g.fillStyle = '#05050a'; g.strokeStyle = '#ff9a1a'; g.lineWidth = 3;
    g.beginPath(); g.roundRect(70, 262, 232, 76, 8); g.fill(); g.stroke();
    const ds = String(clamp(v, 0, 999)).padStart(3, '0');
    for (let i = 0; i < 3; i++) drawDigit(g, +ds[i], 86 + i * 52, 274, 38, 52, '#ff9a1a', '#2c1b0c');
    g.fillStyle = '#ff9a1a'; g.font = 'italic 900 20px Impact, Arial Black, sans-serif'; g.textAlign = 'left'; g.fillText(mph ? 'mph' : 'km/h', 246, 316);
    g.restore();
  }

  buildMinimap() {
    const tr = this.track; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < tr.n; i++) { x0 = Math.min(x0, tr.pts[i * 2]); x1 = Math.max(x1, tr.pts[i * 2]); z0 = Math.min(z0, tr.pts[i * 2 + 1]); z1 = Math.max(z1, tr.pts[i * 2 + 1]); }
    const W = 200, pad = 14, sc = Math.min((W - pad * 2) / (x1 - x0), (W - pad * 2) / (z1 - z0));
    const ox = (W - (x1 - x0) * sc) / 2 - x0 * sc, oz = (W - (z1 - z0) * sc) / 2 - z0 * sc;
    this.mm = { sc, ox, oz };
    const off = document.createElement('canvas'); off.width = off.height = W; const g = off.getContext('2d');
    g.lineCap = g.lineJoin = 'round';
    const path = () => { g.beginPath(); for (let i = 0; i < tr.n; i++) { const X = tr.pts[i * 2] * sc + ox, Y = tr.pts[i * 2 + 1] * sc + oz; i ? g.lineTo(X, Y) : g.moveTo(X, Y); } g.stroke(); };
    g.strokeStyle = '#05050f'; g.lineWidth = 8; path();
    g.strokeStyle = '#f4f6ff'; g.lineWidth = 4; path();
    this.mmBg = off;
  }
  drawMinimap() {
    const g = this.mini, { sc, ox, oz } = this.mm; g.clearRect(0, 0, 200, 200); g.drawImage(this.mmBg, 0, 0);
    for (const e of this.ents) {
      g.fillStyle = e.isPlayer ? '#ff3d3d' : '#18d4ff'; g.strokeStyle = '#05050f'; g.lineWidth = 2;
      g.beginPath(); g.arc(e.phys.x * sc + ox, e.phys.z * sc + oz, e.isPlayer ? 6 : 4, 0, 7); g.fill(); g.stroke();
    }
  }

  render() {
    if (!this.scene) return;
    const rtH = this.post.rt ? this.post.rt.height : 448;
    this.particles.setScale(rtH, this.cam.fov);
    for (const m of this.world.glowMats) m.uniforms.scale.value = rtH / (2 * Math.tan(THREE.MathUtils.degToRad(this.cam.fov) / 2));
    this.post.render(this.scene, this.cam, { speed: this.fxSpeed, time: this.clock, flash: this.flash, grade: this.P.grade });
  }
  resize(w, h) { this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
}
