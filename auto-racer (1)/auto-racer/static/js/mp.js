import { Net, LanHost } from './net.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ctx: { S, profile(), saveProfile(), show(name), audio, isNative, carDef(id), carColor(id), stripeOf(id), tuneOf(id), startMpRace(opts) } */
export function initMultiplayer(ctx) {
  const net = new Net();
  const players = new Map();
  let lobby = { tod: 'day' };
  let hosting = false;          // true when this phone runs the native relay

  const myInfo = () => {
    const p = ctx.profile(); const def = ctx.carDef(p.car);
    return { id: net.id, name: p.name, car: p.car, color: ctx.carColor(p.car) || def.defaultColor, stripes: ctx.stripeOf(p.car), tune: ctx.tuneOf(p.car) };
  };
  const sendHello = () => { const me = myInfo(); players.set(net.id, me); net.send({ t: 'hello', ...me }); renderLobby(); };

  function setMsg(t, bad) { const el = $('mp-msg'); el.textContent = t || ''; el.style.color = bad ? '#ff7a85' : ''; }

  function showPanel(lobbyOn) { $('mp-connect').classList.toggle('hidden', lobbyOn); $('mp-lobby').classList.toggle('hidden', !lobbyOn); }

  function fill() {
    const p = ctx.profile();
    document.querySelectorAll('#mp-kind .chip').forEach((c) => c.classList.toggle('sel', c.dataset.k === (p.hostKind || 'phone')));
    $('mp-ip').value = p.hostIp || '';
    $('mp-host').style.display = (p.hostKind || 'phone') === 'pc' ? 'none' : '';
    if (net.connected) { sendHello(); showPanel(true); } else { showPanel(false); }
  }

  function wsUrl(role) {
    const p = ctx.profile(); const kind = p.hostKind || 'phone'; let ip = ($('mp-ip').value || '').trim().replace(/^wss?:\/\//, '').replace(/\/.*$/, '');
    if (kind === 'phone') {
      if (role === 'host') return 'ws://127.0.0.1:8765';
      if (!ip) throw new Error('Enter the host IP (shown on the host phone)');
      return 'ws://' + (ip.includes(':') ? ip : ip + ':8765');
    }
    if (!ip) { if (!ctx.isNative && /^https?:$/.test(location.protocol)) return `ws://${location.host}/ws`; throw new Error('Enter the PC address, e.g. 192.168.1.20'); }
    return 'ws://' + (ip.includes(':') ? ip : ip + ':5000') + '/ws';
  }

  async function connect(role) {
    const p = ctx.profile(); setMsg('Connecting…');
    try {
      let ips = [];
      if ((p.hostKind || 'phone') === 'phone' && role === 'host') {
        if (!LanHost.available) throw new Error('Phone hosting works inside the Android app. In a browser use "PC SERVER".');
        const r = await LanHost.start(8765); ips = r.ips || []; hosting = true;
      }
      const url = wsUrl(role);
      players.clear();
      await net.connect(url);
      $('mp-addr').textContent = hosting ? ('· others join: ' + (ips.join('  /  ') || 'see hotspot IP')) : '· ' + url.replace('ws://', '');
      sendHello(); if (net.isHost) net.send({ t: 'lobby', ...lobby });
      setMsg(''); showPanel(true); ctx.audio.confirm();
    } catch (e) {
      if (hosting) { try { LanHost.stop(); } catch (_) {} hosting = false; }
      setMsg((e && e.message) || String(e), true);
    }
  }

  function leave() {
    net.close(); players.clear(); if (hosting) { try { LanHost.stop(); } catch (_) {} hosting = false; }
    showPanel(false);
  }

  function renderLobby() {
    const tb = $('mp-players').querySelector('tbody'); tb.innerHTML = '';
    [...players.values()].sort((a, b) => a.id - b.id).forEach((pl) => {
      const car = (ctx.S.cars.find((c) => c.id === pl.car) || {}).name || pl.car;
      tb.insertAdjacentHTML('beforeend', `<tr style="${pl.id === net.id ? 'color:#ffd21f' : ''}"><td>${esc(pl.name)}${pl.id === net.id ? ' (you)' : ''}</td><td>${esc(car)}</td><td>${pl.id === net.hostId ? 'HOST' : ''}</td></tr>`);
    });
    const host = net.isHost;
    $('mp-hostopts').classList.toggle('hidden', !host);
    $('mp-start').style.display = host ? '' : 'none';
    $('mp-lmsg').textContent = host ? (players.size < 2 ? 'Waiting for players… (you can start alone to test)' : `${players.size} players ready`) : 'Waiting for the host to start…';
    const td = $('mp-tod'); td.innerHTML = '';
    [['day', 'DAY'], ['sunset', 'SUNSET'], ['night', 'NIGHT']].forEach(([id, lab]) => {
      const d = document.createElement('div'); d.className = 'chip' + (lobby.tod === id ? ' sel' : ''); d.textContent = lab;
      d.onclick = () => { lobby.tod = id; net.send({ t: 'lobby', ...lobby }); renderLobby(); ctx.audio.click(); }; td.appendChild(d);
    });
  }

  function beginRace(m) {
    const arr = (m.grid || []).map((id) => players.get(id)).filter(Boolean);
    if (!arr.length) return;
    ctx.startMpRace({ conn: net, players: arr, myId: net.id, tod: m.tod || 'day' });
  }

  /* ---- network events ---- */
  net.on('hello', (m) => { players.set(m.id, { ...m }); renderLobby(); });
  net.on('joined', () => { sendHello(); if (net.isHost) net.send({ t: 'lobby', ...lobby }); });
  net.on('left', (m) => { players.delete(m.id); renderLobby(); });
  net.on('host', () => renderLobby());
  net.on('lobby', (m) => { lobby = { tod: m.tod || 'day' }; renderLobby(); });
  net.on('start', (m) => beginRace(m));
  net.on('close', () => { players.clear(); showPanel(false); setMsg('Disconnected from host', true); if (ctx.inMpRace()) ctx.quitToMp(); });

  /* ---- DOM ---- */
  document.querySelectorAll('#mp-kind .chip').forEach((c) => (c.onclick = () => { const p = ctx.profile(); p.hostKind = c.dataset.k; ctx.saveProfile(); ctx.audio.click(); fill(); }));
  $('mp-ip').onchange = () => { ctx.profile().hostIp = $('mp-ip').value.trim(); ctx.saveProfile(); };
  $('mp-host').onclick = () => { ctx.audio.init(); ctx.profile().hostIp = $('mp-ip').value.trim(); ctx.saveProfile(); connect('host'); };
  $('mp-join').onclick = () => { ctx.audio.init(); ctx.profile().hostIp = $('mp-ip').value.trim(); ctx.saveProfile(); connect('join'); };
  $('mp-start').onclick = () => {
    const grid = [...players.keys()].sort((a, b) => a - b);
    const msg = { t: 'start', grid, tod: lobby.tod };
    net.send(msg); beginRace(msg); ctx.audio.confirm();
  };
  $('mp-change').onclick = () => { ctx.returnTo = 'mp'; ctx.show('garage'); };
  $('mp-leave').onclick = () => { leave(); ctx.show('mp'); };
  $('mp-back').onclick = () => { if (net.connected) leave(); ctx.show('menu'); };

  return { fill, net, get connected() { return net.connected; }, leave };
}
