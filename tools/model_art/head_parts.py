#!/usr/bin/env python3
"""Cuts CrashDummyVillain's face art into the parts his head is made of, and draws the ones that only show when he turns or nods.
rig_builder.js wraps them around the head. Every part is always there: what can't be seen is folded flat, so nothing fades.
Usage: python3 tools/model_art/head_parts.py   (needs Pillow, numpy and scipy; reads parts/, writes into app/defaults/rig_project)"""
import json, os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as nd
HERE = os.path.dirname(os.path.abspath(__file__)); PROJECT = os.path.join(HERE, '../../app/defaults/rig_project')
FX, FY, CX = 2114, 572, 2495      # where the face lies on the canvas, and the middle of the head
S, LINE = 4, 10                   # drawing scale, thickness of the outline
INK = (8, 8, 10, 255)
made = []
def keep(img, name, x, y, group='head'): img.save(os.path.join(PROJECT, 'layers', name + '.png'), optimize=True); made.append((name, group, x, y, *img.size))
def part(name): return Image.open(os.path.join(HERE, 'parts', name + '.png')).convert('RGBA')
def small(im): return im.resize((im.size[0] // S, im.size[1] // S), Image.LANCZOS)
def soft(m, s=0.7): return np.clip(nd.gaussian_filter(m.astype(float), s), 0, 1)

face = np.asarray(part('face')).astype(float); H, W = face.shape[:2]; yy, xx = np.mgrid[0:H, 0:W]; mid = CX - FX
# ---- the skull without the ears: between the rows of the ears its edge runs straight on
solid = face[..., 3] > 128
half = np.array([(max(mid - np.where(r)[0][0], np.where(r)[0][-1] - mid) if r.any() else 0) for r in solid], float)
a, b = 425, 742; t = (np.arange(a, b) - a) / (b - a); half[a:b] = half[a - 1] + (half[b] - half[a - 1]) * t + 22 * np.sin(np.pi * t)
half[a - 12:b + 12] = nd.gaussian_filter1d(half, 3)[a - 12:b + 12]
skull = np.abs(xx - mid) <= half[:, None]
inside = nd.distance_transform_edt(np.pad(skull, 1))[1:-1, 1:-1]
fill = inside > LINE
# ---- the face without its outline, the dark side plates and the light along the rim: those colors go on to the edge
rgb = face[..., :3].copy(); ax = np.abs(xx - mid)
plates = nd.binary_dilation((rgb.max(2) < 150) & (yy > 195) & (yy < 540) & (ax > 262), iterations=9) & (yy < 545)
rim = (yy < 640) & (inside < 46)
bad = plates | rim | ~fill
_, (iy, ix) = nd.distance_transform_edt(bad, return_indices=True); cont = rgb[iy, ix]
lines = nd.binary_dilation(rgb.max(2) < 175, iterations=4) | (rgb.min(2) > 95)      # don't carry on dark lines or shine
_, (iy, ix) = nd.distance_transform_edt(bad | (lines & (yy < 660)), return_indices=True); upper = yy < 640; cont[upper] = rgb[iy, ix][upper]
w = 9.0; cont2 = np.dstack([nd.gaussian_filter(cont[..., k], w) for k in range(3)])
top = yy < 640; amber = np.array([222, 150, 24.]); k = np.clip(1 - inside / 85, 0, 1)[..., None] ** 1.5 * 0.55
cont2 = cont2 * (1 - k) + amber * k
rgb[bad & top] = cont2[bad & top]
low = bad & ~top; rgb[low] = cont[low]
keep(Image.fromarray(np.dstack([rgb, soft(inside > LINE - 1.5) * 255]).clip(0, 255).astype('uint8'), 'RGBA'), 'face', FX, FY)
# ---- behind it: the outline of the whole head, and its color where the face ends
blank = np.zeros((H, W, 4)); blank[..., :3] = INK[:3]; blank[..., 3] = soft(skull) * 255
keep(Image.fromarray(blank.astype('uint8'), 'RGBA'), 'head_line', FX, FY)
cy = 491; ang = np.arctan2(yy - cy, xx - mid); edge = {}
for i in range(720):
    p = -np.pi + 2 * np.pi * i / 720; r = np.arange(0, 620); X = np.clip((mid + r * np.cos(p)).astype(int), 0, W - 1); Y = np.clip((cy + r * np.sin(p)).astype(int), 0, H - 1)
    e = np.where(inside[Y, X] > LINE + 8)[0][-1]; edge[i] = rgb[Y[e], X[e]]
E = nd.gaussian_filter1d(np.array([edge[i] for i in range(720)]), 6, axis=0, mode='wrap')
base = E[((ang + np.pi) / (2 * np.pi) * 720).astype(int) % 720]
dark = np.clip((yy - 455) / 3, 0, 1)[..., None]; base = base * (1 - dark) + np.array([38, 39, 43.]) * dark      # below the skull, behind the jaw
keep(Image.fromarray(np.dstack([base, soft(inside > LINE - 1) * 255]).clip(0, 255).astype('uint8'), 'RGBA'), 'head_base', FX, FY)
# ---- ears as seen from the front, one picture each
ear = solid & (ax > half[:, None] - 12) & (yy > 432) & (yy < 726); lab, n = nd.label(ear)
for s, side in (('R', xx < mid), ('L', xx > mid)):
    m = ear & side; l, n = nd.label(m); m = l == (1 + np.argmax(nd.sum(m, l, range(1, n + 1)))); ys, xs = np.where(m); x0, x1, y0, y1 = xs.min() - 2, xs.max() + 3, ys.min() - 2, ys.max() + 3
    x0, x1 = max(x0, 0), min(x1, W); im = np.dstack([face[..., :3], np.minimum(soft(nd.binary_dilation(m)) * 255, face[..., 3])])[y0:y1, x0:x1]
    keep(Image.fromarray(im.clip(0, 255).astype('uint8'), 'RGBA'), 'ear_' + s, FX + int(x0), FY + int(y0))

def canvas(w, h): im = Image.new('RGBA', (w * S, h * S)); return im, ImageDraw.Draw(im)
def poly(d, P, c): d.polygon([(x * S, y * S) for x, y in P], fill=c)
# ---- temple plate, seen from the side: its front is on the right
w, h = 330, 350; cx, cz = w / 2, h / 2
def oval(i): return [(cx + (cx - 4 - i) * np.sign(np.cos(q)) * abs(np.cos(q)) ** 0.86, cz + (cz - 4 - i) * np.sign(np.sin(q)) * abs(np.sin(q)) ** 0.86) for q in np.linspace(0, 2 * np.pi, 200)]
im, d = canvas(w, h); poly(d, oval(0), INK); poly(d, oval(9), (88, 90, 97, 255))
m = Image.new('L', im.size); ImageDraw.Draw(m).polygon([((x - 9) * S, (y + 4) * S) for x, y in oval(13)], fill=255); m2 = Image.new('L', im.size); ImageDraw.Draw(m2).polygon([(x * S, y * S) for x, y in oval(9)], fill=255)
m = Image.fromarray(np.minimum(np.asarray(m), np.asarray(m2))); im.paste((50, 51, 56, 255), mask=m)
m = Image.new('L', im.size); ImageDraw.Draw(m).polygon([((x - 60) * S, (y + 26) * S) for x, y in oval(30)], fill=255); im.paste((40, 41, 46, 255), mask=Image.fromarray(np.minimum(np.asarray(m), np.asarray(m2))))
d = ImageDraw.Draw(im); d.ellipse([(cx + 98) * S, (cz - 2) * S, (cx + 128) * S, (cz + 42) * S], fill=INK); d.ellipse([(cx + 104) * S, (cz + 4) * S, (cx + 122) * S, (cz + 36) * S], fill=(62, 63, 69, 255))
im = small(im)
keep(im, 'temple_R', CX - w // 2, 770); keep(im.transpose(Image.FLIP_LEFT_RIGHT), 'temple_L', CX - w // 2, 770)
# ---- the cap on each ear pod
D = 272; im, d = canvas(D, D)
for r, c in ((134, INK), (125, (104, 106, 112, 255)), (116, (46, 47, 52, 255)), (106, INK), (101, (250, 192, 38, 255)), (89, INK), (84, (66, 68, 74, 255)), (74, (52, 53, 59, 255)), (50, INK), (44, (40, 41, 46, 255))): d.ellipse([(D / 2 - r) * S, (D / 2 - r) * S, (D / 2 + r) * S, (D / 2 + r) * S], fill=c)
for s in 'RL': keep(small(im), 'earcap_' + s, CX - D // 2, 1158 - D // 2)
# ---- underside of the jaw: its front edge is at the top
w, h = 480, 160; im, d = canvas(w, h); poly(d, [(0, 0), (w, 0), (w, h), (0, h)], INK); poly(d, [(0, 0), (w, 0), (w, h - 9), (0, h - 9)], (44, 45, 50, 255)); poly(d, [(150, 0), (w - 150, 0), (w - 175, h - 9), (175, h - 9)], (60, 61, 67, 255))
for q in (((150, 0), (175, h)), ((w - 150, 0), (w - 175, h))): d.line([(x * S, y * S) for x, y in q], fill=INK, width=6 * S)
keep(small(im), 'chin_under', CX - w // 2, 1420)
# ---- the nose from below, and the line along its bridge
n = part('nose_bottom_nostrils'); w, h = n.size; n = n.crop((int(w * 0.03), int(h * 0.30), int(w * 0.97), int(h * 0.90))).resize((96, 64), Image.LANCZOS)
keep(n, 'nose_low', CX - 48, 1300, 'n_mouth')
w, h = 24, 170; im, d = canvas(w, h); L = [(w / 2 - (w / 2 - 1) * np.sin(np.pi * q) ** 0.7, h * q) for q in np.linspace(0, 1, 60)]; poly(d, L + [(w - x, y) for x, y in reversed(L)], (140, 82, 12, 255)); im = small(im)
for s in 'RL': keep(im, 'nose_line_' + s, CX - w // 2, 1172, 'n_mouth')

# ---- the edge of the head for rig_builder.js: half its width in units of 0.45 x the width of the face, from top to chin
A, HC, HB = 0.45 * W, 0.48 * H, 0.5 * H; rows = [r for r in range(H) if fill[r].any()]
tab = [[round((r - HC) / HB, 3), round(float((np.where(fill[r])[0][-1] - np.where(fill[r])[0][0]) / 2 / A), 3)] for r in rows[::24] + [rows[-1]]]
p = os.path.join(HERE, '../../app/rig_builder/rig_builder.js'); s = open(p).read(); i = s.index('const WIDE = '); j = s.index('\n', i); open(p, 'w').write(s[:i] + 'const WIDE = ' + json.dumps(tab, separators=(',', ':')) + ';' + s[j:])

# ---- list them in the project, back to front
BACK = ('head_line', 'head_base', 'chin_under'); OLD = ('skull_back', 'side_R', 'side_L', 'earbase_R', 'earbase_L', 'nose_side_R', 'nose_side_L')
order = [m for m in made if m[0] in BACK] + [m for m in made if m[0] == 'face'] + [m for m in made if m[0] not in BACK + ('face',)]
for file, make in (('layers/layers.json', lambda n, g, x, y, w, h: {'name': n, 'group': g, 'x': x, 'y': y, 'w': w, 'h': h}),
                   ('edits.json', lambda n, g, x, y, w, h: {'name': n, 'cx': x + w / 2, 'cy': y + h / 2, 'sx': 1, 'sy': 1, 'rot': 0, 'flip': False, 'vis': True})):
    p = os.path.join(PROJECT, file); j = json.load(open(p)); names = [m[0] for m in made]; i = [l['name'] for l in j['layers'] if l['name'] == 'face' or l['name'] not in names + list(OLD)].index('face')
    L = [l for l in j['layers'] if l['name'] not in names + list(OLD)]; new = [make(*m) for m in order]
    if file.startswith('layers'):
        for l in new:
            if l['name'] == 'face': l['group'] = 'face'
    j['layers'] = L[:i] + new + L[i:]; json.dump(j, open(p, 'w'), indent=1)
