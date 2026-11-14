/* Arcade car model. Heading h: forward = (sin h, cos h), left = (cos h, -sin h). steer +1 = left. */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class CarPhysics {
  constructor(phys, tune = {}) {
    // tune.grip  -1..1  : negative = more grip, positive = looser (drift)
    // tune.power -1..1  : negative = more accel, positive = more top speed
    const tg = tune.grip || 0, tp = tune.power || 0;
    this.p = {
      ...phys,
      topSpeed: phys.topSpeed * (1 + 0.07 * tp),
      accel: phys.accel * (1 - 0.14 * tp),
      grip: phys.grip * (1 - 0.18 * tg),
      driftGrip: phys.driftGrip * (1 - 0.30 * tg),
    };
    this.x = 0; this.z = 0; this.h = 0; this.vx = 0; this.vz = 0; this.yaw = 0;
    this.steer = 0; this.speed = 0; this.vF = 0; this.vL = 0; this.slip = 0;
    this.rpm = 0.15; this.gear = 1; this.drifting = false;
    this.wallN = [0, 0];
    this.hit = 0;           // last wall/car impact strength (consumed by audio/fx)
    this.scrape = 0;        // 0..1 while rubbing a wall
    this.boostT = 0;
    this.radius = 2.4;
  }

  place(x, z, h) { this.x = x; this.z = z; this.h = h; this.vx = this.vz = this.yaw = 0; this.steer = 0; }

  step(dt, inp, track) {
    const p = this.p;
    const fx = Math.sin(this.h), fz = Math.cos(this.h), lx = Math.cos(this.h), lz = -Math.sin(this.h);
    let vF = this.vx * fx + this.vz * fz;
    let vL = this.vx * lx + this.vz * lz;

    // ---- steering (smoothed, speed-sensitive) ----
    const target = clamp(inp.steer, -1, 1);
    const rate = Math.abs(target) > Math.abs(this.steer) ? 5.5 : 8.5;
    this.steer += clamp(target - this.steer, -rate * dt, rate * dt);

    // ---- longitudinal ----
    const sp = Math.abs(vF);
    const top = p.topSpeed * (this.boostT > 0 ? 1.12 : 1);
    if (inp.throttle > 0.01) {
      const r = clamp(vF / top, 0, 1);
      const a = p.accel * (1 - Math.pow(r, 2.2)) * (this.boostT > 0 ? 1.4 : 1);
      if (vF < -0.5) vF += p.brake * dt; else vF += a * inp.throttle * dt;
    }
    if (inp.brake > 0.01) {
      if (vF > 0.8) vF -= p.brake * inp.brake * dt;
      else vF -= p.accel * 0.55 * inp.brake * (1 - clamp(-vF / (top * 0.3), 0, 1)) * dt;   // reverse
    }
    if (inp.throttle < 0.01 && inp.brake < 0.01) vF -= Math.sign(vF) * Math.min(sp, 2.2 * dt);  // engine braking
    vF -= vF * sp * p.drag * dt;
    if (inp.handbrake) vF -= Math.sign(vF) * Math.min(sp, 3.5 * dt);
    this.boostT = Math.max(0, this.boostT - dt);

    // ---- lateral grip / drift ----
    const slipRatio = Math.abs(vL) / (Math.abs(vF) + 4);
    let grip = p.grip;
    if (inp.handbrake) grip = p.driftGrip * 0.55;
    else if (inp.throttle > 0.6 && Math.abs(this.steer) > 0.55 && sp > top * 0.45) grip = p.grip * 0.62;  // power-over
    grip = grip + (p.driftGrip - grip) * clamp((slipRatio - 0.35) * 2.2, 0, 1) * 0.0;  // keep predictable
    vL *= Math.exp(-grip * dt);
    this.slip = clamp(Math.abs(vL) / 9, 0, 1);
    this.drifting = Math.abs(vL) > 4.2 && sp > 10;

    // ---- yaw ----
    const sgn = vF >= 0 ? 1 : -1;
    const steerLimit = p.steer / (1 + Math.pow(sp / (top * 0.55), 2.0) * 1.15);
    let yawT = (this.steer * steerLimit * Math.min(sp, 34) / p.wheelbase) * sgn * 1.0;
    if (inp.handbrake) yawT *= 1.55;
    if (this.drifting) yawT += -vL * 0.045 * Math.sign(this.steer || 1) * 0.0;
    this.yaw += (yawT - this.yaw) * (1 - Math.exp(-(this.drifting ? 5.5 : 9.5) * dt));

    this.h += this.yaw * dt;
    const nfx = Math.sin(this.h), nfz = Math.cos(this.h), nlx = Math.cos(this.h), nlz = -Math.sin(this.h);
    this.vx = nfx * vF + nlx * vL; this.vz = nfz * vF + nlz * vL;
    this.x += this.vx * dt; this.z += this.vz * dt;

    this.collideWalls(dt, track);

    this.vF = this.vx * nfx + this.vz * nfz;
    this.vL = this.vx * nlx + this.vz * nlz;
    this.speed = Math.hypot(this.vx, this.vz);

    // ---- gearbox / rpm (for HUD + audio) ----
    const gears = p.gears || 5;
    const ratio = clamp(Math.abs(this.vF) / top, 0, 1.02);
    const g = clamp(Math.floor(ratio * gears * 0.98) + 1, 1, gears);
    const lo = (g - 1) / gears / 0.98, hi = g / gears / 0.98;
    const rr = clamp((ratio - lo) / (hi - lo), 0, 1);
    const targetRpm = 0.22 + rr * 0.72 + (inp.throttle > 0.1 ? 0.04 : 0);
    this.rpm += (targetRpm - this.rpm) * (1 - Math.exp(-14 * dt));
    this.gear = this.vF < -1 ? -1 : (sp < 0.6 ? 0 : g);
  }

  collideWalls(dt, track) {
    // sample the 4 corners + centre against the road distance field
    const hw = 1.25, hl = 2.3;
    const fx = Math.sin(this.h), fz = Math.cos(this.h), lx = Math.cos(this.h), lz = -Math.sin(this.h);
    const pts = [[0, 0], [hw, hl], [-hw, hl], [hw, -hl], [-hw, -hl], [hw, 0], [-hw, 0]];
    let pushX = 0, pushZ = 0, worst = 0, nx = 0, nz = 0, hits = 0, frontHit = 0;
    for (const [a, b] of pts) {
      const px = this.x + lx * a + fx * b, pz = this.z + lz * a + fz * b;
      const d = track.sd(px, pz);
      const margin = 0.35;
      if (d < margin) {
        const g = track.grad(px, pz);
        const pen = margin - d;
        pushX += g[0] * pen; pushZ += g[1] * pen; hits++;
        if (pen > worst) { worst = pen; nx = g[0]; nz = g[1]; }
        if (b > 0) frontHit += 1;
      }
    }
    this.scrape = Math.max(0, this.scrape - dt * 3);
    if (!hits) return;
    this.x += pushX / hits * 1.05; this.z += pushZ / hits * 1.05;
    this.wallN = [nx, nz];
    const vn = this.vx * nx + this.vz * nz;        // <0 : moving into the wall
    if (vn < 0) {
      const rest = 0.22;
      this.vx -= (1 + rest) * vn * nx; this.vz -= (1 + rest) * vn * nz;
      if (-vn > 2.5) this.hit = Math.max(this.hit, clamp(-vn / 25, 0.05, 1));
    }
    // friction while rubbing & align nose with wall
    const tx = -nz, tz = nx; const fwdT = fx * tx + fz * tz; const sgn = fwdT >= 0 ? 1 : -1;
    const tangAng = Math.atan2(tx * sgn, tz * sgn);
    let da = tangAng - this.h; da = Math.atan2(Math.sin(da), Math.cos(da));
    this.h += da * Math.min(1, 2.2 * dt) * (frontHit ? 1 : 0.4);
    this.vx *= 1 - 0.9 * dt; this.vz *= 1 - 0.9 * dt;
    this.yaw *= 0.9;
    this.scrape = 1;
  }

  /* car-vs-car circle collision */
  static collide(a, b) {
    const dx = b.x - a.x, dz = b.z - a.z; const d = Math.hypot(dx, dz); const min = a.radius + b.radius;
    if (d >= min || d < 1e-5) return;
    const nx = dx / d, nz = dz / d; const pen = min - d;
    const ma = a.p.mass, mb = b.p.mass, t = ma + mb;
    a.x -= nx * pen * (mb / t); a.z -= nz * pen * (mb / t);
    b.x += nx * pen * (ma / t); b.z += nz * pen * (ma / t);
    const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
    if (rv < 0) {
      const j = -(1 + 0.25) * rv / (1 / ma + 1 / mb);
      a.vx -= j / ma * nx; a.vz -= j / ma * nz; b.vx += j / mb * nx; b.vz += j / mb * nz;
      const s = clamp(-rv / 20, 0.05, 0.8); a.hit = Math.max(a.hit, s); b.hit = Math.max(b.hit, s);
      a.yaw += (Math.random() - 0.5) * 0.6; b.yaw += (Math.random() - 0.5) * 0.6;
    }
  }

  /* a remote (network) car that we cannot push: only the local car reacts */
  static collideKinematic(local, remote) {
    const dx = remote.x - local.x, dz = remote.z - local.z; const d = Math.hypot(dx, dz); const min = local.radius + remote.radius;
    if (d >= min || d < 1e-5) return;
    const nx = dx / d, nz = dz / d, pen = min - d;
    local.x -= nx * pen; local.z -= nz * pen;
    const rv = (remote.vx - local.vx) * nx + (remote.vz - local.vz) * nz;
    if (rv < 0) {
      const j = -(1 + 0.25) * rv * 0.6;          // remote counts as a heavier car
      local.vx -= j * nx; local.vz -= j * nz;
      local.hit = Math.max(local.hit, Math.min(0.7, -rv / 22));
      local.yaw += (Math.random() - 0.5) * 0.5;
    }
  }
}
