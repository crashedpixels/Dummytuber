#!/usr/bin/env python3
"""Makes the parts of CrashDummyVillain's head that show when he turns or nods: the back of the skull, the sides, the ear pods,
the nose from the side and from below, and the underside of the jaw. rig_builder.js wraps them around the head.
Usage: python3 tools/model_art/head_parts.py   (needs Pillow and numpy; reads parts/, writes into app/defaults/rig_project)"""
import json
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
W, H, S = 700, 860, 3          # canvas px; it lies just inside the outline of the face
def outline(inset, ys=400):
    a, top, mid, bot = W / 2 - 4 - inset, 4 + inset, 430, H - 4 - inset
    pts = []
    for i in range(ys + 1):
        t = -np.pi / 2 + np.pi * i / ys
        up = t < 0
        c, s = np.cos(t), np.sin(t)
        pts.append((a * abs(c) ** (0.92 if up else 0.8), mid + (mid - top if up else bot - mid) * s))
    return [((W / 2 + x) * S, y * S) for x, y in pts] + [((W / 2 - x) * S, y * S) for x, y in reversed(pts)]
def mask(pts, blur=0):
    m = Image.new('L', (W * S, H * S)); ImageDraw.Draw(m).polygon(pts, fill=255)
    return m.filter(ImageFilter.GaussianBlur(blur * S)) if blur else m
yy, xx = np.mgrid[0:H * S, 0:W * S] / S
im = Image.new('RGBA', (W * S, H * S)); im.paste((8, 8, 10, 255), mask=mask(outline(0)))
gold = Image.new('RGB', im.size, (228, 160, 28)); gold.paste((250, 200, 32), mask=mask(outline(46), 14)); gold.paste((255, 226, 110), mask=Image.fromarray(np.where((yy < 40) , 150, 0).astype('uint8')).filter(ImageFilter.GaussianBlur(10 * S)))
im.paste(gold, mask=mask(outline(11)))
# the dark plate at the back of the head, below the crown
edge = 300 + 90 * np.abs((xx - W / 2) / (W / 2)) ** 2 * -1
low = np.asarray(mask(outline(11)))
def plate(off, col):
    m = Image.fromarray(((yy > edge + off) * (low > 0) * low).astype('uint8')); im.paste(col, mask=m)
plate(0, (8, 8, 10, 255)); plate(9, (92, 94, 100, 255)); plate(24, (52, 53, 58, 255)); plate(330, (8, 8, 10, 255)); plate(338, (38, 39, 43, 255))
shade = Image.new('RGBA', im.size, (0, 0, 0, 0)); m = np.asarray(mask(outline(11)), float) - np.asarray(mask(outline(40), 16), float); shade.putalpha(Image.fromarray((np.clip(m, 0, 255) * 0.22).astype('uint8')))
im = Image.alpha_composite(im, shade).resize((W, H), Image.LANCZOS)

HERE = os.path.dirname(os.path.abspath(__file__)); PROJECT = os.path.join(HERE, '../../app/defaults/rig_project')
CX, TOP = 2495, 584            # the middle and the top of the head on the canvas
made = []                      # (name, group, center x, center y, width, height)
def keep(img, name, cx, cy, group='head'):
    img.save(os.path.join(PROJECT, 'layers', name + '.png'), optimize=True); made.append((name, group, cx, cy, *img.size))
def part(name): return Image.open(os.path.join(HERE, 'parts', name + '.png')).convert('RGBA')
def ramp(v, a, b): return np.clip((v - a) / (b - a), 0, 1)
def fade(img, by):             # by(x, y) -> 0..1, both 0..1 across the picture
    h, w = img.size[1], img.size[0]; y, x = np.mgrid[0:h, 0:w]; A = np.asarray(img.getchannel('A'), float) * by(x / w, y / h)
    img.putalpha(Image.fromarray(A.astype('uint8'))); return img
def rgba(w, h): im = Image.new('RGBA', (w * S, h * S)); return im, ImageDraw.Draw(im)
def small(im): return im.resize((im.size[0] // S, im.size[1] // S), Image.LANCZOS)

keep(im, 'skull_back', CX, TOP + H // 2)

# underside of the jaw
w, h = 420, 150; im, d = rgba(w, h); k = lambda P: [(x * S, y * S) for x, y in P]
d.polygon(k([(4, 4), (w - 4, 4), (w - 30, 80), (w - 120, h - 4), (120, h - 4), (30, 80)]), fill=(8, 8, 10, 255))
d.polygon(k([(14, 12), (w - 14, 12), (w - 40, 76), (w - 125, h - 13), (125, h - 13), (40, 76)]), fill=(47, 48, 53, 255))
d.polygon(k([(130, 12), (w - 130, 12), (w - 150, h - 13), (150, h - 13)]), fill=(62, 63, 69, 255))
for a in (((130, 12), (150, h - 13)), ((w - 130, 12), (w - 150, h - 13))): d.line(k(a), fill=(8, 8, 10, 255), width=6 * S)
keep(small(im), 'chin_under', CX, TOP + 900)

# sides: the shell's dark plate, on yellow that melts into the face and the back of the skull (the jaw is the face's own). R is on the left of the screen, and shows when he looks to the right
shell = part('head_side_shell_L'); shell = shell.resize((round(shell.size[0] * 1.62), round(shell.size[1] * 1.62)), Image.LANCZOS)
a = np.asarray(shell).astype(float); h, w = a.shape[:2]; y, x = np.mgrid[0:h, 0:w]; x = x / w; y = y / h
dark = (a[..., :3].max(2) < 125) & (a[..., 3] > 200) & (y > 0.14) & (y < 0.60) & (x > 0.17) & (x < 0.84)
blob = Image.fromarray((dark * 255).astype('uint8')).filter(ImageFilter.MedianFilter(9))
seen = np.zeros((h, w), bool)      # only the big plate, not lines near it
f = blob.copy(); ImageDraw.floodfill(f, (int(w * 0.5), int(h * 0.28)), 128); seen = np.asarray(f) == 128
plate_ = np.asarray(Image.fromarray((seen * 255).astype('uint8')).filter(ImageFilter.MaxFilter(41)).filter(ImageFilter.MinFilter(37)).filter(ImageFilter.GaussianBlur(1.2)), float) / 255
r = np.hypot((x - 0.5) / 0.46, (y - 0.38) / 0.235); body = 1 - ramp(r, 0.74, 1.0)
t = ramp(x, 0.2, 0.85)[..., None]; gold_ = np.array([222, 152, 26]) * (1 - t) + np.array([246, 190, 32]) * t
A = np.maximum(body, plate_); rgb = gold_ * (1 - plate_[..., None]) + a[..., :3] * plate_[..., None]
shell = Image.fromarray(np.dstack([rgb, A * 255]).clip(0, 255).astype('uint8'), 'RGBA')
keep(shell, 'side_R', CX, TOP + shell.size[1] // 2 - 6)
keep(shell.transpose(Image.FLIP_LEFT_RIGHT), 'side_L', CX, TOP + shell.size[1] // 2 - 6)

# ear pods: the housing and the cap on it
D = 300
def disc(rings):
    im, d = rgba(D, D)
    for r, c in rings: d.ellipse([(D / 2 - r) * S, (D / 2 - r) * S, (D / 2 + r) * S, (D / 2 + r) * S], fill=c)
    return small(im)
base = disc([(148, (8, 8, 10, 255)), (138, (74, 76, 82, 255)), (120, (50, 51, 56, 255))])
cap = disc([(132, (8, 8, 10, 255)), (124, (96, 98, 104, 255)), (114, (40, 41, 46, 255)), (108, (252, 196, 40, 255)), (97, (8, 8, 10, 255)), (92, (58, 60, 66, 255)), (62, (12, 12, 14, 255)), (57, (44, 45, 50, 255))])
for s in 'RL': keep(base, 'earbase_' + s, CX, 1175); keep(cap, 'earcap_' + s, CX, 1175)

# noses. _L points to the left of the screen
n = part('nose_side_L'); n = fade(n.resize((102, round(102 * n.size[1] / n.size[0])), Image.LANCZOS), lambda x, y: ramp(y, 0.12, 0.5) * (1 - ramp(y, 0.86, 0.93)))
keep(n, 'nose_side_L', CX - 8, 1262, 'n_mouth'); keep(n.transpose(Image.FLIP_LEFT_RIGHT), 'nose_side_R', CX + 8, 1262, 'n_mouth')
n = part('nose_bottom_nostrils'); n = fade(n.resize((112, round(112 * n.size[1] / n.size[0])), Image.LANCZOS), lambda x, y: ramp(y, 0.0, 0.3))
keep(n, 'nose_low', CX, 1290, 'n_mouth')

# list them in the project: the back ones before the face, the others right after it
BACK = ('skull_back', 'chin_under')
for file, make in (('layers/layers.json', lambda n, g, cx, cy, w, h: {'name': n, 'group': g, 'x': cx - w // 2, 'y': cy - h // 2, 'w': w, 'h': h}),
                   ('edits.json', lambda n, g, cx, cy, w, h: {'name': n, 'cx': float(cx), 'cy': float(cy), 'sx': 1, 'sy': 1, 'rot': 0, 'flip': False, 'vis': True})):
    p = os.path.join(PROJECT, file); j = json.load(open(p)); names = [m[0] for m in made]
    L = [l for l in j['layers'] if l['name'] not in names]; i = [l['name'] for l in L].index('face')
    j['layers'] = L[:i] + [make(*m) for m in made if m[0] in BACK] + [L[i]] + [make(*m) for m in made if m[0] not in BACK] + L[i + 1:]
    json.dump(j, open(p, 'w'), indent=1)
