#!/usr/bin/env python3
"""
Builds the drivable data for the Chicago track from static/models/chicago.glb

Outputs
  static/img/chicago_mask.png   8-bit signed-distance field of the road (128 = road edge)
  data/track_chicago.json       centerline, start grid, mask metadata

Only needed if you swap the track model. Requires: trimesh numpy scipy scikit-image pillow
"""
import json, re, os, sys
import numpy as np
import trimesh
from PIL import Image, ImageDraw
from scipy import ndimage
from skimage.graph import route_through_array

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GLB = os.path.join(ROOT, 'static/models/chicago.glb')
CELL = 2.0          # world units per mask pixel
SD_SCALE = 4.0      # mask value = 128 + sd * SD_SCALE
STEP = 6.0          # centerline resampling step (world units)

scene = trimesh.load(GLB)
tris = []
for name, g in scene.geometry.items():
    m = re.search(r'app(\d)', name)
    if m and m.group(1) == '0':          # app0 = flat asphalt tiles
        tris.append(g.vertices[g.faces][:, :, [0, 2]])
tris = np.concatenate(tris)
mn = tris.reshape(-1, 2).min(0) - 40
mx = tris.reshape(-1, 2).max(0) + 40
W = int(np.ceil((mx[0] - mn[0]) / CELL))
H = int(np.ceil((mx[1] - mn[1]) / CELL))
print('mask', W, H, 'origin', mn)

img = Image.new('L', (W, H), 0)
d = ImageDraw.Draw(img)
for t in tris:
    pts = [((p[0] - mn[0]) / CELL, (p[1] - mn[1]) / CELL) for p in t]
    d.polygon(pts, fill=255)
road = np.array(img) > 127
road = ndimage.binary_closing(road, iterations=2)   # close hairline gaps between tiles

inside = ndimage.distance_transform_edt(road) * CELL
outside = ndimage.distance_transform_edt(~road) * CELL
sd = np.where(road, inside, -outside)
mask = np.clip(128 + sd * SD_SCALE, 0, 255).astype(np.uint8)
Image.fromarray(mask).save(os.path.join(ROOT, 'static/img/chicago_mask.png'), optimize=True)

# ---- centerline -------------------------------------------------------
def to_px(x, z):
    return int((z - mn[1]) / CELL), int((x - mn[0]) / CELL)

def nearest_road(x, z):
    r, c = to_px(x, z)
    ys, xs = np.nonzero(road[max(0, r - 60):r + 60, max(0, c - 60):c + 60])
    k = np.argmin((ys - 60) ** 2 + (xs - 60) ** 2)
    return max(0, r - 60) + ys[k], max(0, c - 60) + xs[k]

# start: top end of the long straight; end: tip of the left arm
start_px = nearest_road(368, -560)
ys, xs = np.nonzero(road)
wx = xs * CELL + mn[0]; wz = ys * CELL + mn[1]
left = wx < -1300
k = np.argmin(np.where(left, wz, 1e9))
end_px = (ys[k] + 6, xs[k])   # tiny inset from the tip
cost = 1.0 / (np.clip(sd, 0.5, 60) ** 2)
cost[~road] = 1e6
path, _ = route_through_array(cost, start_px, end_px, fully_connected=True, geometric=True)
path = np.array(path, dtype=float)
pts = np.stack([path[:, 1] * CELL + mn[0], path[:, 0] * CELL + mn[1]], 1)

# smooth then resample at constant spacing
def smooth(p, s):
    return np.stack([ndimage.gaussian_filter1d(p[:, i], s, mode='nearest') for i in range(2)], 1)
pts = smooth(pts, 12)
seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
cum = np.concatenate([[0], np.cumsum(seg)])
L = cum[-1]
ss = np.arange(0, L, STEP)
cl = np.stack([np.interp(ss, cum, pts[:, 0]), np.interp(ss, cum, pts[:, 1])], 1)
cl = smooth(cl, 3)

# half width at each point (sample sd field; clamp to sane range)
def sample_sd(x, z):
    r = int(np.clip((z - mn[1]) / CELL, 0, H - 1)); c = int(np.clip((x - mn[0]) / CELL, 0, W - 1))
    return sd[r, c]
hw = np.array([sample_sd(x, z) for x, z in cl])
tang = np.gradient(cl, axis=0)
tang /= np.linalg.norm(tang, axis=1, keepdims=True)
ang = np.unwrap(np.arctan2(tang[:, 0], tang[:, 1]))     # heading with 0 = +z, pi/2 = +x
curv = np.abs(np.gradient(ang)) / STEP

out = {
    'id': 'chicago',
    'scale': 0.5,
    'mask': {'url': '/static/img/chicago_mask.png', 'w': W, 'h': H, 'cell': CELL,
             'originX': float(mn[0]), 'originZ': float(mn[1]), 'sdScale': SD_SCALE},
    'length': float(len(cl) * STEP),
    'step': STEP,
    'centerline': np.round(cl, 2).flatten().tolist(),
    'halfWidth': np.round(hw, 1).tolist(),
    'curvature': np.round(curv, 5).tolist(),
}
with open(os.path.join(ROOT, 'data/track_chicago.json'), 'w') as f:
    json.dump(out, f, separators=(',', ':'))
print('centerline points', len(cl), 'length', out['length'], 'start', cl[0], 'end', cl[-1])
print('half width min/med/max', hw.min(), np.median(hw), hw.max())

# debug preview
try:
    import matplotlib; matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    plt.figure(figsize=(10, 10))
    plt.imshow(mask, extent=[mn[0], mx[0], mx[1], mn[1]], cmap='gray')
    plt.plot(cl[:, 0], cl[:, 1], 'r-', lw=1)
    plt.plot(*cl[0], 'go'); plt.plot(*cl[-1], 'bo')
    plt.savefig(os.path.join(ROOT, 'tools/track_preview.png'), dpi=70)
except Exception as e:
    print('preview skipped', e)
