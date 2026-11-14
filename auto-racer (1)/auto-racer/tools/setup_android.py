#!/usr/bin/env python3
"""Run once after `npx cap add android`: installs the LAN-host plugin, landscape lock, permissions, dependency."""
import os
import re
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, 'android', 'app')
PKG = 'com.autoracer.game'
JAVA_DIR = os.path.join(APP, 'src', 'main', 'java', *PKG.split('.'))

os.makedirs(JAVA_DIR, exist_ok=True)
for f in ('LanHostPlugin.java', 'MainActivity.java'):
    shutil.copy(os.path.join(ROOT, 'android-plugin', f), os.path.join(JAVA_DIR, f))
print('plugin sources installed in', JAVA_DIR)

# --- manifest: landscape, permissions, cleartext
mf = os.path.join(APP, 'src', 'main', 'AndroidManifest.xml')
s = open(mf, encoding='utf-8').read()
if 'sensorLandscape' not in s:
    s = re.sub(r'(<activity\b)', r'\1\n            android:screenOrientation="sensorLandscape"', s, count=1)
for perm in ('ACCESS_NETWORK_STATE', 'ACCESS_WIFI_STATE', 'CHANGE_WIFI_MULTICAST_STATE', 'WAKE_LOCK'):
    tag = '<uses-permission android:name="android.permission.%s" />' % perm
    if tag not in s:
        s = s.replace('</manifest>', '    %s\n</manifest>' % tag)
if 'usesCleartextTraffic' not in s:
    s = s.replace('<application', '<application\n        android:usesCleartextTraffic="true"', 1)
open(mf, 'w', encoding='utf-8').write(s)
print('manifest patched')

# --- gradle dependency for the WebSocket relay
gr = os.path.join(APP, 'build.gradle')
g = open(gr, encoding='utf-8').read()
dep = 'implementation "org.java-websocket:Java-WebSocket:1.5.6"'
if dep not in g:
    g = re.sub(r'(dependencies\s*\{)', r'\1\n    ' + dep, g, count=1)
open(gr, 'w', encoding='utf-8').write(g)
print('gradle dependency added')
