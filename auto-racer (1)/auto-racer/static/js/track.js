/* Track data in WORLD units (track-space * scale). Heading convention: 0 = +Z, +PI/2 = +X */
export class TrackData {
  constructor(meta, maskPixels) {
    this.meta = meta; this.S = meta.scale;
    const m = meta.mask;
    this.W = m.w; this.H = m.h; this.cell = m.cell; this.ox = m.originX; this.oz = m.originZ; this.sdScale = m.sdScale;
    this.px = maskPixels;
    this.reversed = false;
    this.setCenterline(meta.centerline, meta.curvature, false);
  }

  static async load(meta) {
    const img = new Image(); img.src = meta.mask.url;
    await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    const px = new Uint8Array(img.width * img.height);
    for (let i = 0; i < px.length; i++) px[i] = d[i * 4];
    return new TrackData(meta, px);
  }

  setCenterline(flat, curv, reverse) {
    const n = flat.length / 2; const S = this.S;
    const pts = new Float32Array(n * 2); const cv = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const j = reverse ? n - 1 - i : i;
      pts[i * 2] = flat[j * 2] * S; pts[i * 2 + 1] = flat[j * 2 + 1] * S;
      cv[i] = (curv[j] || 0) / S;
    }
    this.pts = pts; this.curv = cv; this.n = n; this.step = this.meta.step * S; this.length = n * this.step;
    this.reversed = reverse;
    // headings + normals (left = +heading side)
    this.hdg = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.min(n - 1, i + 1), b = Math.max(0, i - 1);
      this.hdg[i] = Math.atan2(pts[a * 2] - pts[b * 2], pts[a * 2 + 1] - pts[b * 2 + 1]);
    }
  }
  setReverse(r) { if (r !== this.reversed) this.setCenterline(this.meta.centerline, this.meta.curvature, r); }

  /* signed distance (world units) to the road edge: >0 inside the road */
  sd(x, z) {
    const u = (x / this.S - this.ox) / this.cell - 0.5, v = (z / this.S - this.oz) / this.cell - 0.5;
    const x0 = Math.floor(u), y0 = Math.floor(v); const fx = u - x0, fy = v - y0;
    const W = this.W, H = this.H, p = this.px;
    const g = (xx, yy) => (xx < 0 || yy < 0 || xx >= W || yy >= H) ? 0 : p[yy * W + xx];
    const a = g(x0, y0), b = g(x0 + 1, y0), c = g(x0, y0 + 1), d = g(x0 + 1, y0 + 1);
    const val = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
    return ((val - 128) / this.sdScale) * this.S;
  }
  /* unit vector pointing from the wall back into the road */
  grad(x, z) {
    const e = 1.2;
    const gx = this.sd(x + e, z) - this.sd(x - e, z), gz = this.sd(x, z + e) - this.sd(x, z - e);
    const l = Math.hypot(gx, gz);
    return l < 1e-6 ? [0, 0] : [gx / l, gz / l];
  }

  /* nearest centerline index, searched in a window around `hint` (or globally if hint < 0) */
  nearest(x, z, hint, win = 40) {
    let lo = 0, hi = this.n - 1;
    if (hint >= 0) { lo = Math.max(0, hint - win); hi = Math.min(this.n - 1, hint + win); }
    let best = lo, bd = 1e18;
    for (let i = lo; i <= hi; i++) {
      const dx = this.pts[i * 2] - x, dz = this.pts[i * 2 + 1] - z; const d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  /* point on centerline at index (float) + lateral offset (left positive) */
  at(i, off = 0) {
    i = Math.max(0, Math.min(this.n - 1.001, i));
    const i0 = Math.floor(i), f = i - i0;
    const x = this.pts[i0 * 2] * (1 - f) + this.pts[(i0 + 1) * 2] * f;
    const z = this.pts[i0 * 2 + 1] * (1 - f) + this.pts[(i0 + 1) * 2 + 1] * f;
    const h = this.hdg[i0];
    // left of heading h (forward = (sin h, cos h)) is (cos h, -sin h)
    return [x + Math.cos(h) * off, z - Math.sin(h) * off, h];
  }
  maxCurv(i, ahead) {
    let m = 0; const e = Math.min(this.n - 1, Math.floor(i + ahead));
    for (let k = Math.floor(i); k <= e; k++) m = Math.max(m, this.curv[k]);
    return m;
  }
}
