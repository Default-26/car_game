"""
AUTO RACER — cel-shaded 3D racing in the browser.
Backend: Flask + SQLite.  Frontend: Three.js (served locally, works offline).

Run:   python app.py        ->  http://127.0.0.1:5000
"""
import json
import os
import sqlite3
import time
import uuid
from datetime import timedelta

from flask import Flask, g, jsonify, make_response, render_template, request
from flask_sock import Sock

BASE = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE, 'data', 'game.db')

app = Flask(__name__)
app.config['SEND_FILE_MAX_AGE_DEFAULT'] = timedelta(days=7)
app.json.ensure_ascii = False
sock = Sock(app)

# --------------------------------------------------------------------------
#  Catalog  (add a car here + drop a .glb in static/models and it appears in the menu)
# --------------------------------------------------------------------------
CARS = [
    {
        'id': 'fiat_uno',
        'name': 'Fiat Uno 1998',
        'tag': 'HATCH',
        'desc': 'Light and cheeky hatchback. Lower top speed, but it squeezes through corners like nothing else.',
        'model': '/static/models/fiat_uno.glb',
        'modelScale': 1.3,
        'paint': 'multiply',          # body is white -> tint by multiplying
        'autoWheels': True,           # wheels are islands inside the body mesh -> split at load
        'wheels': {'FL': 'W_FL', 'FR': 'W_FR', 'RL': 'W_RL', 'RR': 'W_RR'},
        'stats': {'speed': 34, 'accel': 52, 'handling': 66, 'drift': 58},
        'phys': {'topSpeed': 37, 'accel': 10.5, 'brake': 24, 'steer': 0.56, 'grip': 7.2,
                 'driftGrip': 2.4, 'wheelbase': 3.0, 'mass': 0.85, 'drag': 0.0042, 'redline': 6200},
        'engine': {'cyl': 4, 'idle': 850, 'red': 6200, 'grit': 0.55, 'tone': 'buzzy', 'turbo': False, 'gears': 4},
        'defaultColor': '#f4f4f0',
    },
    {
        'id': 'pixel_sport',
        'name': 'Pixel Sport S',
        'tag': 'DRIFT',
        'desc': 'Low-poly coupe with a huge wing. Rear-driven, loose and built for sideways action.',
        'model': '/static/models/pixel_sport.glb',
        'modelScale': 1.38,
        'paint': 'hue',
        'baseHue': 285,               # lilac body
        'wheels': {'FL': 'Cylinder', 'FR': 'Cylinder001', 'RR': 'Cylinder002', 'RL': 'Cylinder003'},
        'hide': ['Plane001', 'Camera'],
        'stats': {'speed': 74, 'accel': 78, 'handling': 58, 'drift': 94},
        'phys': {'topSpeed': 52, 'accel': 15.0, 'brake': 28, 'steer': 0.64, 'grip': 5.2,
                 'driftGrip': 1.1, 'wheelbase': 3.1, 'mass': 1.0, 'drag': 0.0036, 'redline': 8200},
        'engine': {'cyl': 6, 'idle': 900, 'red': 8200, 'grit': 0.45, 'tone': 'smooth', 'turbo': True, 'gears': 5},
        'defaultColor': '#d9b8f0',
    },
    {
        'id': 'air_gt',
        'name': 'Air GT (PS1)',
        'tag': 'GRIP',
        'desc': 'Pink track weapon with classic PS1 looks. Glued to the road and the fastest car in the garage.',
        'model': '/static/models/air_gt.glb',
        'modelScale': 2.9,
        'paint': 'hue',
        'baseHue': 330,               # pink body
        'wheels': {'FL': 'FL', 'FR': 'FR', 'RL': 'RL', 'RR': 'RR'},
        'stats': {'speed': 92, 'accel': 88, 'handling': 86, 'drift': 48},
        'phys': {'topSpeed': 60, 'accel': 17.0, 'brake': 32, 'steer': 0.52, 'grip': 9.0,
                 'driftGrip': 2.6, 'wheelbase': 3.2, 'mass': 1.1, 'drag': 0.0030, 'redline': 9000},
        'engine': {'cyl': 8, 'idle': 900, 'red': 9000, 'grit': 0.5, 'tone': 'v8', 'turbo': False, 'gears': 6},
        'defaultColor': '#f2a0c8',
    },
]

TRACKS = [
    {
        'id': 'chicago',
        'name': 'Chicago Downtown',
        'desc': 'Twisting downtown run, about 3.9 km with four intersections and some very tight corners.',
        'model': '/static/models/chicago.glb',
        'meta': '/api/track/chicago',
        'length_km': 3.9,
    },
]

MODES = [
    {'id': 'race', 'name': 'Race', 'desc': 'Race AI rivals from start to finish', 'ai': True},
    {'id': 'time', 'name': 'Time Attack', 'desc': 'Solo run against the clock. Your time is ranked', 'ai': False},
    {'id': 'free', 'name': 'Free Roam', 'desc': 'No timer, no rivals. Just drive', 'ai': False},
]

PALETTE = [
    {'name': 'Stock', 'hex': None},
    {'name': 'Red', 'hex': '#e5202c'},
    {'name': 'Orange', 'hex': '#ff7a1a'},
    {'name': 'Yellow', 'hex': '#ffd21f'},
    {'name': 'Green', 'hex': '#2bc454'},
    {'name': 'Cyan', 'hex': '#16c7d8'},
    {'name': 'Blue', 'hex': '#2457e6'},
    {'name': 'Purple', 'hex': '#8b3dff'},
    {'name': 'Pink', 'hex': '#ff4fa3'},
    {'name': 'White', 'hex': '#f4f4f0'},
    {'name': 'Silver', 'hex': '#9aa3ad'},
    {'name': 'Black', 'hex': '#1b1b1f'},
]

DEFAULT_PROFILE = {
    'name': 'DRIVER',
    'car': 'pixel_sport',
    'colors': {},            # carId -> hex
    'tune': {},              # carId -> {grip: -1..1, power: -1..1}
    'track': 'chicago',
    'mode': 'race',
    'rivals': 4,
    'reverse': False,
    'volume': 0.7,
    'sfxVol': 0.85,
    'musicVol': 0.55,
    'music': True,
    'quality': 'high',
    'cam': 0,
    'stripes': {},
    'tod': 'day',
    'units': 'kmh',
    'style': 'ps2',
    'tilt': False,
    'tiltInvert': False,
    'tiltSens': 1.0,
    'hostIp': '192.168.43.1',
    'hostKind': 'phone',
}

# --------------------------------------------------------------------------
#  DB
# --------------------------------------------------------------------------

def db():
    if 'db' not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
    return g.db


@app.teardown_appcontext
def close_db(_):
    d = g.pop('db', None)
    if d is not None:
        d.close()


def init_db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    con = sqlite3.connect(DB_PATH)
    con.executescript(
        """
        CREATE TABLE IF NOT EXISTS profiles (
            id TEXT PRIMARY KEY, data TEXT NOT NULL, updated REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS scores (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            pid TEXT, name TEXT, car TEXT, track TEXT, mode TEXT,
            time REAL, top_speed REAL, created REAL);
        CREATE INDEX IF NOT EXISTS idx_scores ON scores(track, mode, time);
        """
    )
    con.commit()
    con.close()


def get_pid():
    pid = request.cookies.get('pid')
    return pid if pid and len(pid) == 32 else uuid.uuid4().hex


def load_profile(pid):
    row = db().execute('SELECT data FROM profiles WHERE id=?', (pid,)).fetchone()
    prof = dict(DEFAULT_PROFILE)
    if row:
        try:
            prof.update(json.loads(row['data']))
        except ValueError:
            pass
    return prof


def with_cookie(resp, pid):
    resp.set_cookie('pid', pid, max_age=60 * 60 * 24 * 365 * 3, samesite='Lax')
    return resp

# --------------------------------------------------------------------------
#  Routes
# --------------------------------------------------------------------------

@app.route('/')
def index():
    return render_template('index.html', v=int(os.path.getmtime(os.path.join(BASE, 'static/js/main.js'))))


@app.route('/api/bootstrap')
def bootstrap():
    pid = get_pid()
    resp = make_response(jsonify({
        'cars': CARS, 'tracks': TRACKS, 'modes': MODES, 'palette': PALETTE,
        'profile': load_profile(pid),
    }))
    return with_cookie(resp, pid)


@app.route('/api/track/<tid>')
def track_meta(tid):
    path = os.path.join(BASE, 'data', f'track_{tid}.json')
    if tid not in {t['id'] for t in TRACKS} or not os.path.exists(path):
        return jsonify({'error': 'unknown track'}), 404
    with open(path, encoding='utf-8') as f:
        data = json.load(f)
    resp = make_response(jsonify(data))
    resp.headers['Cache-Control'] = 'public, max-age=3600'
    return resp


@app.route('/api/profile', methods=['POST'])
def save_profile():
    pid = get_pid()
    incoming = request.get_json(silent=True) or {}
    prof = load_profile(pid)
    car_ids = {c['id'] for c in CARS}
    track_ids = {t['id'] for t in TRACKS}
    mode_ids = {m['id'] for m in MODES}

    if isinstance(incoming.get('name'), str):
        prof['name'] = (incoming['name'].strip() or 'DRIVER')[:14]
    if incoming.get('car') in car_ids:
        prof['car'] = incoming['car']
    if incoming.get('track') in track_ids:
        prof['track'] = incoming['track']
    if incoming.get('mode') in mode_ids:
        prof['mode'] = incoming['mode']
    if isinstance(incoming.get('rivals'), int):
        prof['rivals'] = max(0, min(7, incoming['rivals']))
    if isinstance(incoming.get('reverse'), bool):
        prof['reverse'] = incoming['reverse']
    if isinstance(incoming.get('music'), bool):
        prof['music'] = incoming['music']
    for k in ('sfxVol', 'musicVol'):
        if isinstance(incoming.get(k), (int, float)):
            prof[k] = max(0.0, min(1.0, float(incoming[k])))
    if isinstance(incoming.get('volume'), (int, float)):
        prof['volume'] = max(0.0, min(1.0, float(incoming['volume'])))
    if incoming.get('quality') in ('low', 'medium', 'high'):
        prof['quality'] = incoming['quality']
    for k in ('tilt', 'tiltInvert'):
        if isinstance(incoming.get(k), bool):
            prof[k] = incoming[k]
    if isinstance(incoming.get('tiltSens'), (int, float)):
        prof['tiltSens'] = max(0.4, min(2.5, float(incoming['tiltSens'])))
    if isinstance(incoming.get('hostIp'), str):
        prof['hostIp'] = incoming['hostIp'][:60]
    if incoming.get('hostKind') in ('phone', 'pc'):
        prof['hostKind'] = incoming['hostKind']
    if incoming.get('tod') in ('day', 'sunset', 'night'):
        prof['tod'] = incoming['tod']
    if incoming.get('units') in ('kmh', 'mph'):
        prof['units'] = incoming['units']
    if incoming.get('style') in ('ps2', 'hd'):
        prof['style'] = incoming['style']
    if isinstance(incoming.get('stripes'), dict):
        prof['stripes'] = {k: v for k, v in incoming['stripes'].items()
                           if k in car_ids and (v is None or (isinstance(v, str) and len(v) == 7 and v[0] == '#'))}
    if isinstance(incoming.get('cam'), int):
        prof['cam'] = max(0, min(3, incoming['cam']))
    if isinstance(incoming.get('colors'), dict):
        prof['colors'] = {k: v for k, v in incoming['colors'].items()
                          if k in car_ids and (v is None or (isinstance(v, str) and len(v) == 7 and v[0] == '#'))}
    if isinstance(incoming.get('tune'), dict):
        tune = {}
        for k, v in incoming['tune'].items():
            if k in car_ids and isinstance(v, dict):
                tune[k] = {a: max(-1.0, min(1.0, float(v.get(a, 0)))) for a in ('grip', 'power')}
        prof['tune'] = tune

    db().execute('INSERT OR REPLACE INTO profiles(id,data,updated) VALUES(?,?,?)',
                 (pid, json.dumps(prof, ensure_ascii=False), time.time()))
    db().commit()
    return with_cookie(jsonify(prof), pid)


@app.route('/api/scores', methods=['GET'])
def get_scores():
    track = request.args.get('track', 'chicago')
    mode = request.args.get('mode', 'time')
    car = request.args.get('car')
    q = 'SELECT name, car, time, top_speed, created FROM scores WHERE track=? AND mode=?'
    args = [track, mode]
    if car:
        q += ' AND car=?'
        args.append(car)
    q += ' ORDER BY time ASC LIMIT 15'
    rows = [dict(r) for r in db().execute(q, args).fetchall()]
    return jsonify(rows)


@app.route('/api/scores', methods=['POST'])
def post_score():
    pid = get_pid()
    d = request.get_json(silent=True) or {}
    try:
        t = float(d['time'])
        top = float(d.get('topSpeed', 0))
    except (KeyError, TypeError, ValueError):
        return jsonify({'error': 'bad payload'}), 400
    if d.get('car') not in {c['id'] for c in CARS} or d.get('track') not in {t_['id'] for t_ in TRACKS}:
        return jsonify({'error': 'bad ids'}), 400
    if d.get('mode') not in ('race', 'time'):
        return jsonify({'error': 'mode not ranked'}), 400
    if not (20.0 < t < 3600.0):          # sanity guard against absurd times
        return jsonify({'error': 'time out of range'}), 400
    name = (str(d.get('name') or 'DRIVER').strip() or 'DRIVER')[:14]
    con = db()
    con.execute('INSERT INTO scores(pid,name,car,track,mode,time,top_speed,created) VALUES(?,?,?,?,?,?,?,?)',
                (pid, name, d['car'], d['track'], d['mode'], t, top, time.time()))
    con.commit()
    rank = con.execute('SELECT COUNT(*)+1 AS r FROM scores WHERE track=? AND mode=? AND time<?',
                       (d['track'], d['mode'], t)).fetchone()['r']
    return with_cookie(jsonify({'rank': rank}), pid)


# --------------------------------------------------------------------------
#  Multiplayer relay  (ws://<ip>:5000/ws)
#  Dumb broadcast relay: every message a client sends is forwarded to all the others.
#  The same protocol is implemented natively inside the Android APK for phone-hosted games.
# --------------------------------------------------------------------------
import threading

_peers = {}            # id -> websocket
_lock = threading.Lock()
_state = {'next': 1, 'host': 0}


def _send(ws, obj):
    try:
        ws.send(json.dumps(obj))
    except Exception:
        pass


@sock.route('/ws')
def relay(ws):
    with _lock:
        pid = _state['next']
        _state['next'] += 1
        if not _peers:
            _state['host'] = pid
        peers = list(_peers.keys())
        _peers[pid] = ws
        host = _state['host']
    _send(ws, {'t': 'welcome', 'id': pid, 'host': host, 'peers': peers})
    for other_id, other in list(_peers.items()):
        if other_id != pid:
            _send(other, {'t': 'joined', 'id': pid})
    try:
        while True:
            msg = ws.receive()
            if msg is None:
                break
            for other_id, other in list(_peers.items()):
                if other_id != pid:
                    try:
                        other.send(msg)
                    except Exception:
                        pass
    except Exception:
        pass
    finally:
        with _lock:
            _peers.pop(pid, None)
            if _state['host'] == pid:
                _state['host'] = min(_peers) if _peers else 0
            new_host = _state['host']
        for other in list(_peers.values()):
            _send(other, {'t': 'left', 'id': pid})
            if new_host:
                _send(other, {'t': 'host', 'id': new_host})


@app.route('/api/lan')
def lan_info():
    """Helps the PC-hosted lobby show a join address."""
    import socket
    ips = []
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = info[4][0]
            if not ip.startswith('127.') and ip not in ips:
                ips.append(ip)
    except OSError:
        pass
    return jsonify({'ips': ips, 'port': int(os.environ.get('PORT', '5000'))})


init_db()

if __name__ == '__main__':
    host = os.environ.get('HOST', '127.0.0.1')
    port = int(os.environ.get('PORT', '5000'))
    print(f'\n  AUTO RACER  ->  http://{host}:{port}\n')
    app.run(host=host, port=port, debug=False, threaded=True)
