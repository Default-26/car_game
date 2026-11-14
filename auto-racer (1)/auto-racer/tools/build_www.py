#!/usr/bin/env python3
"""
Builds ./www  — a fully static copy of the game (no Flask needed).
Used by Capacitor (Android APK) and can be hosted on GitHub Pages / any static host.

    python tools/build_www.py
"""
import json
import os
import re
import shutil
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
OUT = os.path.join(ROOT, 'www')


def rel(obj):
    """'/static/x' -> 'static/x' everywhere (works from any sub-path)."""
    if isinstance(obj, str):
        return obj[1:] if obj.startswith('/static/') else obj
    if isinstance(obj, list):
        return [rel(x) for x in obj]
    if isinstance(obj, dict):
        return {k: rel(v) for k, v in obj.items()}
    return obj


def main():
    import app as game      # reads catalog; creates data/game.db as a side effect (ignored by git)

    if os.path.exists(OUT):
        shutil.rmtree(OUT)
    os.makedirs(os.path.join(OUT, 'data'))
    shutil.copytree(os.path.join(ROOT, 'static'), os.path.join(OUT, 'static'),
                    ignore=shutil.ignore_patterns('_*', '*.map'))

    # index.html: resolve the Jinja url_for() calls by hand
    html = open(os.path.join(ROOT, 'templates', 'index.html'), encoding='utf-8').read()
    html = re.sub(r"\{\{\s*url_for\('static',\s*filename='([^']+)'\)\s*\}\}", r'./static/\1', html)
    html = html.replace('{{ v }}', str(int(time.time())))
    open(os.path.join(OUT, 'index.html'), 'w', encoding='utf-8').write(html)

    boot = rel({'cars': game.CARS, 'tracks': game.TRACKS, 'modes': game.MODES,
                'palette': game.PALETTE, 'profile': game.DEFAULT_PROFILE})
    for t in boot['tracks']:
        t['meta'] = 'data/track_%s.json' % t['id']
    json.dump(boot, open(os.path.join(OUT, 'data', 'bootstrap.json'), 'w', encoding='utf-8'), ensure_ascii=False)

    for t in game.TRACKS:
        src = os.path.join(ROOT, 'data', 'track_%s.json' % t['id'])
        meta = rel(json.load(open(src, encoding='utf-8')))
        json.dump(meta, open(os.path.join(OUT, 'data', 'track_%s.json' % t['id']), 'w'), separators=(',', ':'))

    size = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(OUT) for f in fs)
    print('www built: %.1f MB' % (size / 1e6))


if __name__ == '__main__':
    main()
