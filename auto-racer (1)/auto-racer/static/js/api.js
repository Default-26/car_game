/* Talks to the Flask backend when it exists; otherwise falls back to a fully offline
   implementation (bundled JSON + localStorage). This is what makes the Android APK work without a server. */
export const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
let serverOK = isNative ? false : null;      // null = not tested yet

const LS = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (_) { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} },
};

async function server(url, opts) {
  if (serverOK === false) return null;
  try {
    const r = await fetch(url, opts);
    const ct = r.headers.get('content-type') || '';
    if (!r.ok || !ct.includes('json')) throw new Error('no api');
    serverOK = true;
    return await r.json();
  } catch (_) { if (serverOK === null) serverOK = false; return null; }
}

let _boot = null;
async function bootData() { return _boot || (_boot = fetch('data/bootstrap.json').then((r) => r.json())); }

function sanitizeProfile(cur, inc, S) {
  const p = { ...cur };
  const ids = (a) => new Set(a.map((x) => x.id));
  const cars = ids(S.cars), tracks = ids(S.tracks), modes = ids(S.modes);
  if (typeof inc.name === 'string') p.name = (inc.name.trim() || 'DRIVER').slice(0, 14);
  if (cars.has(inc.car)) p.car = inc.car;
  if (tracks.has(inc.track)) p.track = inc.track;
  if (modes.has(inc.mode)) p.mode = inc.mode;
  if (Number.isInteger(inc.rivals)) p.rivals = Math.max(0, Math.min(7, inc.rivals));
  for (const k of ['reverse', 'music', 'tilt', 'tiltInvert']) if (typeof inc[k] === 'boolean') p[k] = inc[k];
  if (typeof inc.volume === 'number') p.volume = Math.max(0, Math.min(1, inc.volume));
  if (['low', 'medium', 'high'].includes(inc.quality)) p.quality = inc.quality;
  if (['day', 'sunset', 'night'].includes(inc.tod)) p.tod = inc.tod;
  if (['kmh', 'mph'].includes(inc.units)) p.units = inc.units;
  if (['ps2', 'hd'].includes(inc.style)) p.style = inc.style;
  if (Number.isInteger(inc.cam)) p.cam = Math.max(0, Math.min(3, inc.cam));
  if (typeof inc.tiltSens === 'number') p.tiltSens = Math.max(0.4, Math.min(2.5, inc.tiltSens));
  if (typeof inc.hostIp === 'string') p.hostIp = inc.hostIp.slice(0, 60);
  if (['phone', 'pc'].includes(inc.hostKind)) p.hostKind = inc.hostKind;
  for (const k of ['colors', 'stripes']) if (inc[k] && typeof inc[k] === 'object') p[k] = inc[k];
  if (inc.tune && typeof inc.tune === 'object') p.tune = inc.tune;
  return p;
}

export const api = {
  async get(url) {
    const s = await server(url); if (s) return s;
    if (url.startsWith('/api/bootstrap')) {
      const S = await bootData();
      return { ...S, profile: { ...S.profile, ...LS.get('ar_profile', {}) } };
    }
    let m = url.match(/^\/api\/track\/(\w+)/);
    if (m) return fetch(`data/track_${m[1]}.json`).then((r) => r.json());
    if (url.startsWith('/api/scores')) {
      const q = new URLSearchParams(url.split('?')[1] || '');
      let rows = LS.get('ar_scores', []).filter((r) => r.track === (q.get('track') || 'chicago') && r.mode === (q.get('mode') || 'time'));
      if (q.get('car')) rows = rows.filter((r) => r.car === q.get('car'));
      return rows.sort((a, b) => a.time - b.time).slice(0, 15).map((r) => ({ name: r.name, car: r.car, time: r.time, top_speed: r.topSpeed, created: r.created }));
    }
    // meta urls that already point to data files (when the page is served as a plain static site)
    return fetch(url.replace(/^\//, '')).then((r) => r.json());
  },

  async post(url, body) {
    const s = await server(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (s) return s;
    if (url === '/api/profile') {
      const S = await bootData();
      const cur = { ...S.profile, ...LS.get('ar_profile', {}) };
      const next = sanitizeProfile(cur, body, S);
      LS.set('ar_profile', next);
      return next;
    }
    if (url === '/api/scores') {
      const t = Number(body.time);
      if (!(t > 20 && t < 3600)) return { error: 'time out of range' };
      const rows = LS.get('ar_scores', []);
      rows.push({ name: String(body.name || 'DRIVER').slice(0, 14), car: body.car, track: body.track, mode: body.mode, time: t, topSpeed: Number(body.topSpeed) || 0, created: Date.now() / 1000 });
      LS.set('ar_scores', rows.sort((a, b) => a.time - b.time).slice(0, 300));
      const rank = rows.filter((r) => r.track === body.track && r.mode === body.mode && r.time < t).length + 1;
      return { rank };
    }
    return {};
  },
};
