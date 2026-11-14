import * as THREE from 'three';
import { GameAudio } from './audio.js';
import { Stage } from './stage.js';
import { PostFX } from './post.js';
import { Race, fmtTime } from './game.js';
import { TrackData } from './track.js';
import { loadGLB } from './carmodel.js';
import { api, isNative } from './api.js';
import { initMultiplayer } from './mp.js';

const $ = (id) => document.getElementById(id);
const qa = (s) => [...document.querySelectorAll(s)];

/* ------------------------------------------------------------ renderer */
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
const audio = new GameAudio();
let S = null;            // bootstrap data
let profile = null;
let stage, race, post, mp;
let mpActive = false;
const mpCtx = { returnTo: null };
let screen = 'loading';
let trackCache = new Map();
let busy = false;

const isTouch = matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window;
document.body.classList.toggle('touch', isTouch);
document.addEventListener('contextmenu', (e) => e.preventDefault());

function setPixelRatio() {
  const q = profile ? profile.quality : 'high';
  const retro = !profile || (profile.style || 'ps2') === 'ps2';
  const pr = retro || q === 'low' ? 1 : q === 'medium' ? Math.min(devicePixelRatio, 1.5) : Math.min(devicePixelRatio, 2);
  renderer.setPixelRatio(pr); renderer.setSize(innerWidth, innerHeight, false);
  if (post) { post.style = profile ? (profile.style || 'ps2') : 'ps2'; post.resize(); }
}
addEventListener('resize', () => { setPixelRatio(); stage && stage.resize(innerWidth, innerHeight); race && race.resize(innerWidth, innerHeight); });

/* ------------------------------------------------------------ helpers */
let saveT = null;
function saveProfile() { clearTimeout(saveT); saveT = setTimeout(() => api.post('/api/profile', profile).then((p) => (profile = { ...profile, ...p })), 250); }

function show(name) {
  screen = name;
  qa('.screen').forEach((s) => s.classList.toggle('active', s.id === name));
  $('halftone').style.display = ['title', 'menu', 'garage', 'setup', 'records', 'settings', 'loading'].includes(name) ? '' : 'none';
  if (name === 'menu') { fillMenu(); stage.setLayout('menu'); }
  if (name === 'garage') { fillGarage(); stage.setLayout('garage'); }
  if (name === 'setup') { fillSetup(); stage.setLayout('menu'); }
  if (name === 'records') fillRecords();
  if (name === 'mp') { mp.fill(); stage.setLayout('menu'); }
  if (name === 'settings') fillSettings();
}
const carDef = (id) => S.cars.find((c) => c.id === id) || S.cars[0];
const carColor = (id) => (profile.colors && profile.colors[id]) || null;
const stripeOf = (id) => (profile.stripes && profile.stripes[id]) || null;
const tuneOf = (id) => (profile.tune && profile.tune[id]) || { grip: 0, power: 0 };

/* ------------------------------------------------------------ menu */
function fillMenu() {
  $('m-name').textContent = profile.name;
  $('m-car').textContent = carDef(profile.car).name.toUpperCase();
  stage.showCar(carDef(profile.car), carColor(profile.car), stripeOf(profile.car));
}

/* ------------------------------------------------------------ garage */
let gIdx = 0;
function fillGarage() {
  gIdx = Math.max(0, S.cars.findIndex((c) => c.id === profile.car));
  renderGarage();
  const dots = $('g-dots'); dots.innerHTML = '';
  S.cars.forEach((c, i) => { const d = document.createElement('i'); d.onclick = () => { gIdx = i; audio.click(); renderGarage(); }; dots.appendChild(d); });
  renderDots();
}
function renderDots() { [...$('g-dots').children].forEach((d, i) => d.classList.toggle('on', i === gIdx)); }
function renderGarage() {
  const c = S.cars[gIdx];
  $('g-tag').textContent = c.tag; $('g-name').textContent = c.name; $('g-desc').textContent = c.desc;
  const st = $('g-stats'); st.innerHTML = '';
  for (const [k, lab] of [['speed', 'SPEED'], ['accel', 'ACCEL'], ['handling', 'HANDLING'], ['drift', 'DRIFT']]) {
    const t = tuneOf(c.id);
    let v = c.stats[k];
    if (k === 'speed') v += t.power * 8; if (k === 'accel') v -= t.power * 8; if (k === 'drift') v += t.grip * 12; if (k === 'handling') v -= t.grip * 6;
    v = Math.max(5, Math.min(100, v));
    st.insertAdjacentHTML('beforeend', `<div class="st"><span>${lab}</span><div class="bar"><i style="width:${v}%"></i></div><b>${Math.round(v)}</b></div>`);
  }
  const pal = $('g-palette'); pal.innerHTML = '';
  const cur = carColor(c.id);
  S.palette.forEach((p) => {
    const d = document.createElement('div'); d.className = 'sw' + (p.hex ? '' : ' stock') + ((p.hex || null) === cur ? ' sel' : '');
    if (p.hex) d.style.background = p.hex; d.title = p.name;
    d.onclick = () => { profile.colors = { ...(profile.colors || {}), [c.id]: p.hex }; stage.setPaint(p.hex); audio.click(); renderGarage(); saveProfile(); };
    pal.appendChild(d);
  });
  const sp = $('g-stripes'); sp.innerHTML = ''; const curS = stripeOf(c.id);
  [null, '#ffffff', '#101018', '#ffd21f', '#ff3d8b', '#18d4ff'].forEach((hx) => {
    const d = document.createElement('div'); d.className = 'sw' + (hx ? '' : ' stock') + ((hx || null) === curS ? ' sel' : '');
    if (hx) d.style.background = hx; d.title = hx || 'None';
    d.onclick = () => { profile.stripes = { ...(profile.stripes || {}), [c.id]: hx }; stage.setStripes(hx); audio.click(); renderGarage(); saveProfile(); };
    sp.appendChild(d);
  });
  const t = tuneOf(c.id);
  $('t-grip').value = t.grip * 100; $('t-power').value = t.power * 100;
  $('g-select').textContent = profile.car === c.id ? 'SELECTED ✓' : 'SELECT';
  renderDots();
  stage.showCar(c, cur, curS);
}
function bindGarage() {
  const step = (d) => { gIdx = (gIdx + d + S.cars.length) % S.cars.length; audio.click(); renderGarage(); };
  $('g-prev').onclick = () => step(-1); $('g-next').onclick = () => step(1);
  $('g-select').onclick = () => { profile.car = S.cars[gIdx].id; audio.confirm(); saveProfile(); renderGarage(); setTimeout(() => { const r = mpCtx.returnTo || 'menu'; mpCtx.returnTo = null; show(r); }, 250); };
  const tune = () => {
    const c = S.cars[gIdx];
    profile.tune = { ...(profile.tune || {}), [c.id]: { grip: +$('t-grip').value / 100, power: +$('t-power').value / 100 } };
    saveProfile();
  };
  $('t-grip').oninput = () => { tune(); renderStatsOnly(); }; $('t-power').oninput = () => { tune(); renderStatsOnly(); };
  function renderStatsOnly() { const c = S.cars[gIdx]; const t = tuneOf(c.id); [...$('g-stats').querySelectorAll('.st')].forEach((el, i) => { const k = ['speed', 'accel', 'handling', 'drift'][i]; let v = c.stats[k]; if (k === 'speed') v += t.power * 8; if (k === 'accel') v -= t.power * 8; if (k === 'drift') v += t.grip * 12; if (k === 'handling') v -= t.grip * 6; v = Math.max(5, Math.min(100, v)); el.querySelector('i').style.width = v + '%'; el.querySelector('b').textContent = Math.round(v); }); }
  addEventListener('keydown', (e) => { if (screen !== 'garage') return; if (e.code === 'ArrowLeft') step(-1); if (e.code === 'ArrowRight') step(1); if (e.code === 'Enter') $('g-select').click(); });
}

/* ------------------------------------------------------------ setup */
function fillSetup() {
  const tr = $('s-tracks'); tr.innerHTML = '';
  S.tracks.forEach((t) => { const d = document.createElement('div'); d.className = 'card' + (profile.track === t.id ? ' sel' : ''); d.innerHTML = `<b>${t.name}</b><span dir="rtl">${t.desc}</span>`; d.onclick = () => { profile.track = t.id; audio.click(); saveProfile(); fillSetup(); }; tr.appendChild(d); });
  const md = $('s-modes'); md.innerHTML = '';
  S.modes.forEach((m) => { const d = document.createElement('div'); d.className = 'card' + (profile.mode === m.id ? ' sel' : ''); d.innerHTML = `<b>${m.id === 'race' ? 'RACE' : m.id === 'time' ? 'TIME ATTACK' : 'FREE ROAM'} <em>${m.name}</em></b><span dir="rtl">${m.desc}</span>`; d.onclick = () => { profile.mode = m.id; audio.click(); saveProfile(); fillSetup(); }; md.appendChild(d); });
  const td = $('s-tod'); td.innerHTML = '';
  [['day', 'DAY'], ['sunset', 'SUNSET'], ['night', 'NIGHT']].forEach(([id, lab]) => { const d = document.createElement('div'); d.className = 'chip' + ((profile.tod || 'day') === id ? ' sel' : ''); d.textContent = lab; d.onclick = () => { profile.tod = id; audio.click(); saveProfile(); fillSetup(); }; td.appendChild(d); });
  $('s-car').textContent = carDef(profile.car).name;
  $('s-rivals').textContent = profile.rivals;
  $('s-rev').checked = !!profile.reverse;
  const hasAI = profile.mode === 'race';
  $('s-rivals').parentElement.style.opacity = hasAI ? 1 : .35;
}
function bindSetup() {
  $('s-rm').onclick = () => { profile.rivals = Math.max(0, profile.rivals - 1); $('s-rivals').textContent = profile.rivals; saveProfile(); };
  $('s-rp').onclick = () => { profile.rivals = Math.min(7, profile.rivals + 1); $('s-rivals').textContent = profile.rivals; saveProfile(); };
  $('s-rev').onchange = (e) => { profile.reverse = e.target.checked; saveProfile(); };
  $('s-go').onclick = () => { audio.confirm(); startRace(); };
}

/* ------------------------------------------------------------ records */
let recMode = 'time', recCar = null;
async function fillRecords() {
  const tabs = $('r-tabs'); tabs.innerHTML = '';
  const mk = (label, on, fn) => { const t = document.createElement('div'); t.className = 'tab' + (on ? ' on' : ''); t.textContent = label; t.onclick = () => { audio.click(); fn(); fillRecords(); }; tabs.appendChild(t); };
  mk('TIME ATTACK', recMode === 'time', () => (recMode = 'time')); mk('RACE', recMode === 'race', () => (recMode = 'race'));
  mk('ALL CARS', !recCar, () => (recCar = null));
  S.cars.forEach((c) => mk(c.name, recCar === c.id, () => (recCar = c.id)));
  const rows = await api.get(`/api/scores?track=${profile.track}&mode=${recMode}` + (recCar ? `&car=${recCar}` : ''));
  const tb = $('r-table').querySelector('tbody'); tb.innerHTML = '';
  rows.forEach((r, i) => tb.insertAdjacentHTML('beforeend', `<tr><td>${i + 1}</td><td>${esc(r.name)}</td><td>${esc((S.cars.find((c) => c.id === r.car) || {}).name || r.car)}</td><td>${fmtTime(r.time)}</td><td>${Math.round(r.top_speed)}</td></tr>`));
  $('r-empty').style.display = rows.length ? 'none' : '';
  $('r-table').style.display = rows.length ? '' : 'none';
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ------------------------------------------------------------ settings */
function fillSettings() {
  $('o-name').value = profile.name; $('o-vol').value = profile.volume * 100; $('o-music').checked = profile.music; $('o-quality').value = profile.quality; $('o-style').value = profile.style || 'ps2'; $('o-tilt').checked = !!profile.tilt; $('o-tiltinv').checked = !!profile.tiltInvert; $('o-tiltsens').value = (profile.tiltSens || 1) * 100; $('o-units').value = profile.units || 'kmh';
}
function bindSettings() {
  $('o-name').oninput = (e) => { profile.name = e.target.value.slice(0, 14) || 'DRIVER'; saveProfile(); };
  $('o-vol').oninput = (e) => { profile.volume = e.target.value / 100; audio.setVolume(profile.volume); saveProfile(); };
  $('o-music').onchange = (e) => { profile.music = e.target.checked; audio.setMusic(profile.music); saveProfile(); };
  $('o-tilt').onchange = (e) => { profile.tilt = e.target.checked; saveProfile(); };
  $('o-tiltinv').onchange = (e) => { profile.tiltInvert = e.target.checked; saveProfile(); };
  $('o-tiltsens').oninput = (e) => { profile.tiltSens = e.target.value / 100; saveProfile(); };
  $('o-fs').onclick = () => toggleFullscreen();
  $('o-style').onchange = (e) => { profile.style = e.target.value; setPixelRatio(); saveProfile(); };
  $('o-units').onchange = (e) => { profile.units = e.target.value; saveProfile(); };
  $('o-quality').onchange = (e) => { profile.quality = e.target.value; setPixelRatio(); saveProfile(); };
}

function toggleFullscreen(force) {
  const d = document, el = d.documentElement;
  if (!d.fullscreenElement && force !== false) { (el.requestFullscreen || el.webkitRequestFullscreen || (() => {})).call(el); try { screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => {}); } catch (_) {} }
  else if (d.fullscreenElement && force !== true) d.exitFullscreen && d.exitFullscreen();
}

/* ------------------------------------------------------------ race flow */
async function getTrack(id) {
  if (trackCache.has(id)) return trackCache.get(id);
  const def = S.tracks.find((t) => t.id === id);
  const meta = await api.get(def.meta); meta.modelUrl = def.model;
  const td = await TrackData.load(meta); trackCache.set(id, td); return td;
}

async function startRace(mpOpts) {
  if (busy) return; busy = true; mpActive = !!mpOpts;
  audio.init(); audio.setVolume(profile.volume); audio.setMusic(profile.music);
  $('loadfill').style.width = '0%'; show('loading');
  const prog = (f, t) => { $('loadfill').style.width = f * 100 + '%'; $('loadtext').textContent = t; };
  try {
    const track = await getTrack(profile.track);
    await race.prepare({
      net: mpOpts ? { conn: mpOpts.conn, players: mpOpts.players, myId: mpOpts.myId } : null,
      track, trackId: profile.track, car: carDef(profile.car), color: carColor(profile.car) || carDef(profile.car).defaultColor,
      tune: tuneOf(profile.car), stripes: stripeOf(profile.car), tod: mpOpts ? mpOpts.tod : (profile.tod || 'day'), units: profile.units || 'kmh', mode: mpOpts ? 'race' : profile.mode, rivals: mpOpts ? 0 : profile.rivals, reverse: mpOpts ? false : profile.reverse, name: profile.name,
      cars: S.cars, palette: S.palette, quality: profile.quality, cam: profile.cam,
    }, prog);
  } catch (e) { console.error(e); $('loadtext').textContent = 'Error: ' + e.message; busy = false; return; }
  stage.token++;                      // cancel pending showCar
  audio.stopMusic();
  qa('.screen').forEach((s) => s.classList.remove('active')); screen = 'racing'; $('halftone').style.display = 'none';
  if (matchMedia('(pointer:coarse)').matches) $('touch').classList.remove('hidden');
  race.ctl.setTilt(isTouch && !!profile.tilt, !!profile.tiltInvert, profile.tiltSens || 1);
  document.body.classList.toggle('tilt', isTouch && !!profile.tilt);
  race.start(); busy = false;
}

function quitToMenu(toMp) {
  race.dispose(); $('pause').classList.remove('active'); audio.stopMusic(); $('hud').classList.add('hidden'); $('touch').classList.add('hidden'); $('h-big').textContent = ''; $('h-wrong').classList.add('hidden');
  if (profile.music) audio.startMusic(false);
  if (toMp) { mpActive = false; show('mp'); return; }
  mpActive = false; show('menu');
}

async function onFinish(r) {
  $('hud').classList.add('hidden');
  const ranked = !mpActive && profile.mode !== 'free' && !profile.reverse;
  $('r-again').textContent = mpActive ? 'LOBBY' : 'AGAIN';
  $('res-title').textContent = (mpActive || profile.mode === 'race') ? `P${r.pos} / ${r.total}` : 'FINISH!';
  $('res-time').textContent = fmtTime(r.time);
  $('res-rank').textContent = r.newPB ? 'NEW PERSONAL BEST!' : '';
  const tb = $('res-table').querySelector('tbody'); tb.innerHTML = '';
  if (mpActive || profile.mode === 'race') r.standings.forEach((s, i) => tb.insertAdjacentHTML('beforeend', `<tr style="${s.you ? 'color:#ffd21f' : ''}"><td>${i + 1}</td><td>${esc(s.name)}</td><td>${esc(s.car)}</td><td>${s.time ? fmtTime(s.time) : '—'}</td></tr>`));
  qa('.screen').forEach((s) => s.classList.remove('active')); $('results').classList.add('active'); screen = 'results';
  if (ranked) {
    try { const res = await api.post('/api/scores', { time: r.time, topSpeed: r.topSpeed, car: profile.car, track: profile.track, mode: profile.mode, name: profile.name }); if (res.rank) $('res-rank').textContent = (r.newPB ? 'NEW PERSONAL BEST!  ·  ' : '') + `RECORD RANK #${res.rank}`; } catch (_) {}
  } else if (profile.reverse) $('res-rank').textContent = 'Reverse runs are not ranked';
}

/* ------------------------------------------------------------ boot */
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (screen === 'racing' || screen === 'paused') { race.update(dt); race.render(); }
  else if (screen === 'results') { race.update(dt); race.render(); }
  else { stage.update(dt); stage.render(); }
  requestAnimationFrame(loop);
}

async function boot() {
  setPixelRatio();
  const prog = (f, t) => { $('loadfill').style.width = f * 100 + '%'; if (t) $('loadtext').textContent = t; };
  prog(0.05, 'Loading…');
  S = await api.get('/api/bootstrap'); profile = S.profile;
  if (isTouch && !localStorage.getItem('ar_seen')) { localStorage.setItem('ar_seen', '1'); profile.quality = 'medium'; profile.rivals = 3; profile.tilt = false; saveProfile(); }
  post = new PostFX(renderer); post.style = profile.style || 'ps2'; post.resize();
  stage = new Stage(renderer, post); stage.resize(innerWidth, innerHeight);
  race = new Race(renderer, audio, post); race.resize(innerWidth, innerHeight);
  race.onFinish = onFinish;
  race.onPauseKey = () => {
    if (screen === 'racing') { if (!mpActive) race.pause(true); screen = 'paused'; $('pause').classList.add('active'); }
    else if (screen === 'paused') { if (!mpActive) race.pause(false); screen = 'racing'; $('pause').classList.remove('active'); }
  };
  // preload all cars so the garage is instant
  let loaded = 0;
  await Promise.all(S.cars.map((c) => loadGLB(c.model).then(() => prog(0.1 + 0.8 * (++loaded / S.cars.length), 'Loading cars…'))));
  await stage.showCar(carDef(profile.car), carColor(profile.car), stripeOf(profile.car));
  prog(1, 'Ready');

  mp = initMultiplayer({
    S, profile: () => profile, saveProfile, show, audio, isNative, carDef, carColor, stripeOf, tuneOf,
    startMpRace: (o) => startRace(o), inMpRace: () => mpActive && screen !== 'mp', quitToMp: () => quitToMenu(true),
    get returnTo() { return mpCtx.returnTo; }, set returnTo(v) { mpCtx.returnTo = v; },
  });
  bindGarage(); bindSetup(); bindSettings();
  qa('[data-go]').forEach((b) => (b.onclick = () => { audio.init(); audio.click(); let to = b.dataset.go; if (to === 'menu' && screen === 'garage' && mpCtx.returnTo) { to = mpCtx.returnTo; mpCtx.returnTo = null; } show(to); }));
  $('btn-start').onclick = () => { if (isTouch && !isNative) toggleFullscreen(true); audio.init(); audio.setVolume(profile.volume); audio.setMusic(profile.music); audio.confirm(); if (profile.music) audio.startMusic(false); show('menu'); };
  addEventListener('keydown', (e) => { if (screen === 'title' && (e.code === 'Enter' || e.code === 'Space')) $('btn-start').click(); });
  addEventListener('keydown', (e) => { if (e.code === 'Escape' && ['garage', 'setup', 'records', 'settings'].includes(screen)) show('menu'); });
  $('p-resume').onclick = () => race.onPauseKey();
  $('p-restart').onclick = () => { if (mpActive) return; $('pause').classList.remove('active'); race.pause(false); startRace(); };
  $('p-quit').onclick = () => { $('pause').classList.remove('active'); quitToMenu(mpActive); };
  $('r-again').onclick = () => (mpActive ? quitToMenu(true) : startRace());
  $('r-menu').onclick = () => { if (mpActive && mp.connected) mp.leave(); quitToMenu(); };

  setTimeout(() => show('title'), 250);
  requestAnimationFrame(loop);
  window.__game = { get race() { return race; }, get stage() { return stage; }, get profile() { return profile; }, show, startRace };
}
boot().catch((e) => { console.error(e); $('loadtext').textContent = 'Error: ' + e.message; });
