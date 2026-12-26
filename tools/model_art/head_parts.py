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
NOSE_GROUP = 'n_mouth'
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
top = yy < 640; amber = np.array([235, 168, 28.]); k = np.clip(1 - (inside - 18) / 75, 0, 1)[..., None] ** 1.4 * (0.55 + 0.45 * np.clip((330 - yy) / 160, 0, 1))[..., None]      # one color all along the crown, so what comes up behind it matches
cont2 = cont2 * (1 - k) + amber * k
rgb[bad & top] = cont2[bad & top]; crown = fill & ~bad & (yy < 330); rgb[crown] = (rgb * (1 - k) + amber * k)[crown]
low = bad & ~top; rgb[low] = cont[low]
# the side of the cheek: one clean shaded plane from the ear to the jaw plate
dark = nd.binary_dilation(rgb.max(2) < 150, iterations=2) & (yy > 600); diag = 446 + np.minimum(ax - 226, 60) / 0.77
plane = soft((ax > np.interp(yy, [440, 500, 560, 700], [262, 265, 266, 250])) & (yy > diag) & (yy < 672) & ~dark, 0.8)[..., None]
shade = np.array([233, 170, 34.]) * (1 - np.clip((ax - 262) / 80, 0, 1)[..., None]) + np.array([214, 146, 28.]) * np.clip((ax - 262) / 80, 0, 1)[..., None]
rgb = rgb * (1 - plane) + shade * plane
from scipy.interpolate import CubicSpline
panel = CubicSpline([100, 123, 186, 303, 390, 446], [113.5, 119, 130.5, 149, 156, 155.5]); at_line = mid - panel(np.clip(yy, 100, 446))
above = (soft((ax > at_line) & (yy <= diag) & (yy < 526), 0.8) * np.clip((yy - 170) / 90, 0, 1) * ~dark)[..., None]; k = np.clip((ax - at_line) / 110, 0, 1)[..., None]
rgb = rgb * (1 - above) + (np.array([250, 196, 38.]) * (1 - k) + np.array([230, 162, 30.]) * k) * above      # and the panel above it
# the panel lines on the forehead, in full: from the crown to beside the eyes
over = Image.new('RGBA', (W * S, H * S)); d = ImageDraw.Draw(over)
q = np.linspace(100, 446, 80); xs = panel(q)
for m in (lambda x: x, lambda x: 2 * mid + 1 - x):
    d.line([(m(x - 9 * min(1, (446 - y) / 40)) * S, y * S) for x, y in zip(xs, q) if y > 150], fill=(255, 226, 92, 150), width=7 * S)
    d.line([(m(x) * S, y * S) for x, y in [*zip(xs, q), (95, 524)]], fill=(52, 28, 10, 255), width=4 * S, joint='curve')
over = np.asarray(over.resize((W, H), Image.LANCZOS)).astype(float); k = over[..., 3:] / 255; rgb = rgb * (1 - k) + over[..., :3] * k
keep(Image.fromarray(np.dstack([rgb, soft(inside > LINE - 1.5) * 255]).clip(0, 255).astype('uint8'), 'RGBA'), 'face', FX, FY)
# the light along the crown: it belongs to the edge of the head, wherever that is after a turn
thick = 32 * np.sin(np.clip((245 - yy) / 245, 0, 1) * np.pi / 2) ** 0.8 - 11 * np.clip(1 - ax / 210, 0, 1)
rim_a = soft((inside > LINE - 1) & (inside < LINE + thick) & (yy < 245)); g = np.clip((inside - LINE) / 34, 0, 1)[..., None]
rim_c = np.array([255, 240, 140.]) * (1 - g) + np.array([253, 221, 118.]) * g; y1 = 250
keep(Image.fromarray(np.dstack([rim_c, rim_a * 255])[:y1].clip(0, 255).astype('uint8'), 'RGBA'), 'head_rim', FX, FY)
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
# ---- the ears: drums. The wall as seen from the front (the head is on the right), and the cap that closes it
w, h = 96, 330; im, d = canvas(w, h); d.rectangle([0, 0, w * S, h * S], fill=(58, 60, 66, 255))
for y0, y1, c in ((0, 0.10, (44, 45, 50)), (0.10, 0.20, (92, 95, 102)), (0.20, 0.34, (150, 153, 160)), (0.34, 0.40, (112, 115, 122)), (0.74, 0.90, (44, 45, 50)), (0.90, 1, (32, 33, 37))): d.rectangle([0, y0 * h * S, w * S, y1 * h * S], fill=(*c, 255))
d.rectangle([56 * S, 0, 61 * S, h * S], fill=(24, 24, 28, 255))                                             # the joint in the middle
for y0, y1, c in ((0, 0.16, (190, 128, 24)), (0.16, 0.42, (255, 214, 96)), (0.42, 0.72, (238, 172, 40)), (0.72, 1, (176, 112, 22))): d.rectangle([12 * S, y0 * h * S, 25 * S, y1 * h * S], fill=(*c, 255))
d.rectangle([25 * S, 0, 30 * S, h * S], fill=INK); d.rectangle([0, 0, 12 * S, h * S], fill=INK)
d.rectangle([0, 0, w * S, 12 * S], fill=INK); d.rectangle([0, (h - 12) * S, w * S, h * S], fill=INK); d.rectangle([(w - 7) * S, 0, w * S, h * S], fill=INK)
im = small(im)
keep(im, 'ear_R', CX - 420, 993); keep(im.transpose(Image.FLIP_LEFT_RIGHT), 'ear_L', CX + 420 - w, 993)
D = 300; im, d = canvas(D, D)
def disc(r, c, dx=0, dy=0): d.ellipse([(D / 2 - r + dx) * S, (D / 2 - r + dy) * S, (D / 2 + r + dx) * S, (D / 2 + r + dy) * S], fill=(*c, 255))
def ring(r, wd, a0, a1, c): d.arc([(D / 2 - r) * S, (D / 2 - r) * S, (D / 2 + r) * S, (D / 2 + r) * S], a0, a1, fill=(*c, 255), width=wd * S)
disc(149, INK[:3]); disc(140, (238, 172, 40)); ring(140, 11, 200, 320, (255, 220, 110)); ring(140, 11, 20, 130, (186, 120, 24)); disc(129, INK[:3]); disc(123, (66, 68, 75)); ring(123, 9, 195, 305, (134, 137, 145)); ring(123, 7, 30, 130, (42, 43, 48))
disc(108, (52, 54, 60))
for a in (40, 130, 220, 310): ring(116, 16, a - 7, a + 7, (28, 28, 32))                                        # notches
disc(86, INK[:3]); disc(80, (60, 62, 69)); ring(80, 7, 190, 300, (112, 115, 123)); disc(70, (44, 45, 51))
g = Image.new('L', im.size); ImageDraw.Draw(g).ellipse([(D / 2 - 68) * S, (D / 2 - 68) * S, (D / 2 + 68) * S, (D / 2 + 68) * S], fill=255); g2 = Image.new('L', im.size); ImageDraw.Draw(g2).polygon([(x * S, y * S) for x, y in ((70, 150), (175, 60), (215, 85), (95, 205))], fill=255)
im.paste((66, 68, 76, 255), mask=Image.fromarray(np.minimum(np.asarray(g), np.asarray(g2))))                      # a sheen across the middle
im = small(im); keep(im, 'earcap_R', CX - D // 2, 1158 - D // 2); keep(im, 'earcap_L', CX - D // 2, 1158 - D // 2)
# ---- underside of the jaw: its front edge is at the top
w, h = 480, 160; im, d = canvas(w, h); poly(d, [(0, 0), (w, 0), (w, h), (0, h)], INK); poly(d, [(0, 0), (w, 0), (w, h - 9), (0, h - 9)], (44, 45, 50, 255)); poly(d, [(150, 0), (w - 150, 0), (w - 175, h - 9), (175, h - 9)], (60, 61, 67, 255))
for q in (((150, 0), (175, h)), ((w - 150, 0), (w - 175, h))): d.line([(x * S, y * S) for x, y in q], fill=INK, width=6 * S)
keep(small(im), 'chin_under', CX - w // 2, 1420)
# ---- the nose from the front, its underside, and the line along its bridge
BROWN = (92, 46, 10, 255); w, h = 112, 210; im, d = canvas(w, h)
def curve(P, c, wd):      # a line that is thin at both ends
    P = np.array(P, float); q = np.linspace(0, len(P) - 1, 60); X, Y = (CubicSpline(np.arange(len(P)), P[:, i])(q) for i in (0, 1))
    for x, y, t in zip(X, Y, np.linspace(0, 1, 60)): r = wd / 2 * (0.35 + 0.65 * np.sin(np.pi * t)); d.ellipse([(x - r) * S, (y - r) * S, (x + r) * S, (y + r) * S], fill=c)
def shape(P, c): P = np.array([*P, P[0]], float); q = np.linspace(0, len(P) - 1, 120); X, Y = (CubicSpline(np.arange(len(P)), P[:, i], bc_type='periodic')(q) for i in (0, 1)); d.polygon([(x * S, y * S) for x, y in zip(X, Y)], fill=c)
shape([(66, 40), (72, 100), (80, 146), (99, 168), (97, 188), (70, 192), (63, 165), (63, 100)], (232, 166, 32, 255))       # the shaded side
shape([(14, 186), (34, 180), (56, 188), (78, 180), (98, 186), (76, 196), (56, 200), (36, 196)], (206, 128, 28, 255))      # under the tip
shape([(50, 100), (56, 100), (60, 150), (54, 172), (46, 160)], (255, 234, 120, 255))                                      # the light on its back
curve([(22, 160), (12, 170), (11, 182), (22, 189)], BROWN, 4); curve([(90, 160), (100, 170), (101, 182), (90, 189)], BROWN, 4)
curve([(28, 188), (38, 184), (46, 191), (56, 195), (66, 191), (74, 184), (84, 188)], BROWN, 5)
keep(small(im), 'nose', CX - w // 2, 1148, NOSE_GROUP)
w, h = 112, 80; im, d = canvas(w, h); d.rectangle([0, 0, w * S, h * S], fill=(226, 154, 34, 255)); shape([(8, -4), (56, -10), (104, -4), (88, 14), (56, 22), (24, 14)], (244, 186, 44, 255))
shape([(6, 84), (14, 62), (34, 70), (56, 66), (78, 70), (98, 62), (106, 84), (56, 92)], (206, 130, 28, 255))            # the shade where it meets the lip
for m in (lambda x: x, lambda x: w - x): shape([(m(20), 58), (m(29), 38), (m(40), 38), (m(43), 50), (m(34), 58), (m(26), 63)], (84, 38, 10, 255)); d.line([(m(1) * S, 6 * S), (m(1) * S, (h - 14) * S)], fill=BROWN, width=3 * S)
m = Image.new('L', im.size); ImageDraw.Draw(m).rectangle([0, 0, w * S, 46 * S], fill=255); ImageDraw.Draw(m).ellipse([0, 10 * S, w * S, (h - 1) * S], fill=255); im.putalpha(m)      # its foot is round
keep(small(im), 'nose_low', CX - w // 2, 1280, NOSE_GROUP)
w, h = 24, 220; im, d = canvas(w, h); L = [(w / 2 - (w / 2 - 1) * np.sin(np.pi * q ** 1.6) ** 0.6, h * q) for q in np.linspace(0, 1, 60)]; poly(d, L + [(w - x, y) for x, y in reversed(L)], (70, 34, 8, 255)); im = small(im)
for s in 'RL': keep(im, 'nose_line_' + s, CX - w // 2, 1125, NOSE_GROUP)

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
