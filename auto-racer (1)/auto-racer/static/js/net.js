/* LAN multiplayer client.
   Relay protocol (same in Flask `/ws` and in the Android plugin):
     server -> {t:'welcome', id, host, peers:[ids]}   once, right after connecting
     server -> {t:'joined', id} / {t:'left', id} / {t:'host', id}
     client -> anything else is forwarded verbatim to every other client. */
export const LanHost = {
  get available() { return !!(window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LanHost); },
  start: (port = 8765) => window.Capacitor.Plugins.LanHost.start({ port }),
  stop: () => window.Capacitor.Plugins.LanHost.stop(),
  ips: () => window.Capacitor.Plugins.LanHost.ips(),
};

export class Net {
  constructor() { this.ws = null; this.id = 0; this.hostId = 0; this.peers = new Set(); this.h = new Map(); this.url = ''; this.connected = false; this.rtt = 0; }
  get isHost() { return this.connected && this.id === this.hostId; }

  on(type, fn) { (this.h.get(type) || this.h.set(type, new Set()).get(type)).add(fn); return () => this.off(type, fn); }
  off(type, fn) { const s = this.h.get(type); if (s) s.delete(fn); }
  emit(type, msg) { const s = this.h.get(type); if (s) for (const fn of [...s]) fn(msg); }

  connect(url, timeout = 5000) {
    this.close(); this.url = url;
    return new Promise((resolve, reject) => {
      let done = false;
      const fail = (e) => { if (done) return; done = true; try { ws.close(); } catch (_) {} reject(e instanceof Error ? e : new Error(e || 'connection failed')); };
      let ws;
      try { ws = new WebSocket(url); } catch (e) { return fail(e); }
      this.ws = ws;
      const t = setTimeout(() => fail('timeout'), timeout);
      ws.onerror = () => fail('cannot reach host');
      ws.onclose = () => { clearTimeout(t); const was = this.connected; this.connected = false; if (!done) fail('closed'); else if (was) this.emit('close', {}); };
      ws.onmessage = (ev) => {
        let m; try { m = JSON.parse(ev.data); } catch (_) { return; }
        if (m.t === 'welcome') {
          this.id = m.id; this.hostId = m.host; this.peers = new Set(m.peers || []); this.connected = true;
          if (!done) { done = true; clearTimeout(t); resolve(m); }
        } else if (m.t === 'joined') this.peers.add(m.id);
        else if (m.t === 'left') this.peers.delete(m.id);
        else if (m.t === 'host') this.hostId = m.id;
        this.emit(m.t, m);
      };
    });
  }

  send(obj) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj)); }
  close() { this.connected = false; if (this.ws) { try { this.ws.onclose = null; this.ws.close(); } catch (_) {} } this.ws = null; this.peers.clear(); this.id = 0; this.hostId = 0; }
}
