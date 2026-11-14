/* Fully procedural audio (no files needed). */
export class GameAudio {
  constructor() { this.ctx = null; this.vol = 0.7; this.musicOn = true; this.engines = new Map(); this._musicTimer = null; }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    this.ctx = new C();
    this.master = this.ctx.createGain(); this.master.gain.value = this.vol; this.master.connect(this.ctx.destination);
    this.sfx = this.ctx.createGain(); this.sfx.connect(this.master);
    this.mus = this.ctx.createGain(); this.mus.gain.value = 0.22; this.mus.connect(this.master);
    // shared noise buffer
    const len = this.ctx.sampleRate * 2, buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    // tire screech + wind (looping noise through filters)
    this.tire = this._noiseLoop(1500, 6, 0); this.wind = this._noiseLoop(700, 0.6, 0, 'lowpass');
    this.scr = this._noiseLoop(2600, 2, 0);
  }

  _noiseLoop(freq, q, gain, type = 'bandpass') {
    const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain(); g.gain.value = gain;
    s.connect(f); f.connect(g); g.connect(this.sfx); s.start();
    return { s, f, g };
  }

  setVolume(v) { this.vol = v; if (this.master) this.master.gain.value = v; }
  setMusic(on) { this.musicOn = on; if (this.mus) this.mus.gain.value = on ? 0.22 : 0; }

  /* ---- engine voices (player = full, AI = quiet + distance fade) ---- */
  addEngine(id, cfg, isPlayer) {
    if (!this.ctx) return;
    const o1 = this.ctx.createOscillator(), o2 = this.ctx.createOscillator(), o3 = this.ctx.createOscillator();
    o1.type = cfg.type || 'sawtooth'; o2.type = 'square'; o3.type = 'triangle';
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 2.5;
    const g = this.ctx.createGain(); g.gain.value = 0;
    const pan = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    [o1, o2, o3].forEach((o) => { const og = this.ctx.createGain(); og.gain.value = o === o1 ? 0.5 : (o === o2 ? 0.22 : 0.3); o.connect(og); og.connect(lp); o.start(); });
    lp.connect(g); if (pan) { g.connect(pan); pan.connect(this.sfx); } else g.connect(this.sfx);
    this.engines.set(id, { o1, o2, o3, lp, g, pan, base: cfg.base, isPlayer });
  }
  updateEngine(id, rpm, throttle, vol = 1, pan = 0) {
    const e = this.engines.get(id); if (!e) return;
    const t = this.ctx.currentTime;
    const f = e.base * (0.6 + rpm * 3.6);
    e.o1.frequency.setTargetAtTime(f, t, 0.03); e.o2.frequency.setTargetAtTime(f * 0.5, t, 0.03); e.o3.frequency.setTargetAtTime(f * 2.01, t, 0.03);
    e.lp.frequency.setTargetAtTime(500 + rpm * 1800 + throttle * 900, t, 0.05);
    e.g.gain.setTargetAtTime((e.isPlayer ? 0.16 : 0.07) * vol * (0.55 + throttle * 0.45), t, 0.05);
    if (e.pan) e.pan.pan.setTargetAtTime(pan, t, 0.08);
  }
  removeEngine(id) { const e = this.engines.get(id); if (!e) return; try { e.o1.stop(); e.o2.stop(); e.o3.stop(); } catch (_) {} e.g.disconnect(); this.engines.delete(id); }
  clearEngines() { [...this.engines.keys()].forEach((k) => this.removeEngine(k)); }

  /* slip 0..1, speed 0..1, scrape 0..1 */
  updateEnv(slip, speed, scrape) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    this.tire.g.gain.setTargetAtTime(Math.min(0.5, slip * 0.55), t, 0.05);
    this.tire.f.frequency.setTargetAtTime(1100 + speed * 900, t, 0.1);
    this.wind.g.gain.setTargetAtTime(speed * speed * 0.35, t, 0.1);
    this.scr.g.gain.setTargetAtTime(scrape * 0.32, t, 0.04);
  }

  silenceEnv() { if (this.ctx) { const t = this.ctx.currentTime; [this.tire, this.wind, this.scr].forEach((n) => n.g.gain.setTargetAtTime(0, t, 0.05)); } }

  crash(strength) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.playbackRate.value = 0.6 + Math.random() * 0.4;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600 + strength * 2200;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.15 + strength * 0.8, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    s.connect(f); f.connect(g); g.connect(this.sfx); s.start(t, Math.random(), 0.4);
    const o = this.ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.25);
    const og = this.ctx.createGain(); og.gain.setValueAtTime(0.5 * strength + 0.1, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(og); og.connect(this.sfx); o.start(t); o.stop(t + 0.35);
  }

  beep(freq = 660, dur = 0.18, type = 'square', vol = 0.18) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = freq;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.sfx); o.start(t); o.stop(t + dur + 0.02);
  }
  click() { this.beep(900, 0.05, 'square', 0.08); }
  confirm() { this.beep(660, 0.08, 'square', 0.1); setTimeout(() => this.beep(990, 0.1, 'square', 0.1), 70); }
  countdown(go) { go ? (this.beep(1320, 0.5, 'square', 0.22)) : this.beep(660, 0.2, 'square', 0.2); }
  finish() { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.beep(f, 0.25, 'triangle', 0.2), i * 120)); }

  /* ---- tiny synthwave loop ---- */
  startMusic(intense = false) {
    if (!this.ctx || this._musicTimer) return;
    const bpm = intense ? 138 : 112; const step = 60 / bpm / 2; let n = 0;
    const bass = [45, 45, 52, 45, 48, 48, 55, 48, 43, 43, 50, 43, 47, 47, 54, 50];
    const lead = [69, 0, 72, 0, 76, 74, 72, 0, 67, 0, 71, 0, 74, 72, 71, 0];
    const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const tick = () => {
      const t = this.ctx.currentTime + 0.05; const i = n % 16;
      this._note(mtof(bass[i]), t, step * 0.9, 'sawtooth', 0.35, 420);
      if (lead[i]) this._note(mtof(lead[i] + (Math.floor(n / 16) % 4 === 3 ? 5 : 0)), t, step * 1.6, 'square', 0.13, 2600);
      if (i % 4 === 0) this._kick(t);
      if (i % 2 === 1) this._hat(t);
      n++;
    };
    this._musicTimer = setInterval(tick, step * 1000);
  }
  stopMusic() { clearInterval(this._musicTimer); this._musicTimer = null; }
  _note(f, t, dur, type, vol, cutoff) {
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = f;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cutoff;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(lp); lp.connect(g); g.connect(this.mus); o.start(t); o.stop(t + dur + 0.05);
  }
  _kick(t) {
    const o = this.ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.12);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.8, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    o.connect(g); g.connect(this.mus); o.start(t); o.stop(t + 0.2);
  }
  _hat(t) {
    const s = this.ctx.createBufferSource(); s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.18, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    s.connect(f); f.connect(g); g.connect(this.mus); s.start(t, Math.random(), 0.06);
  }
}
