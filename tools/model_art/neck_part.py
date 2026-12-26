"""Closes the neck: the art is an open tube, and its hole shows under the chin when he looks up. This paints a plated throat over the
hole and runs the two straps up to the top. Run from anywhere; needs Pillow and numpy. Reads parts/neck.png, writes the neck layer."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
import numpy as np
HERE = Path(__file__).parent; S = 3; INK = (6, 6, 8, 255); OX, OY = -65, -20      # drawn in the coordinates of a 1400 px view
src = Image.open(HERE / 'parts/neck.png').convert('RGBA'); W, H = src.size
im = Image.new('RGBA', (W * S, H * S)); d = ImageDraw.Draw(im)
P = lambda pts: [((x + OX) * S, (y + OY) * S) for x, y in pts]
poly = lambda pts, c: d.polygon(P(pts), fill=c)
line = lambda pts, c, w: d.line(P(pts), fill=c, width=int(w * S), joint='curve')
MID = 695
def both(f):
    f(lambda x: x); f(lambda x: 2 * MID - x)
# the throat: dark at the sides, lighter plates down the middle, each lapping over the next like the ones below it
throat = [(505, 0), (885, 0), (872, 150), (836, 330), (796, 345), (768, 402), (710, 412), (680, 412), (626, 402), (596, 345), (556, 330), (518, 150)]
poly(throat, (39, 39, 43, 255))
def lap(y, k):      # the lower edge of a plate
    return [(MID + x * k, y + h) for x, h in ((-152, 0), (-110, 18), (-98, 30), (-74, 82), (-62, 88), (-20, 95), (20, 95), (62, 88), (74, 82), (98, 30), (110, 18), (152, 0))]
for y, k in ((318, 0.92), (205, 1.03), (92, 1.12)):
    e = lap(y, k); 
    for i in range(24):      # lighter towards its lower edge
        t = i / 24; g = 46 + 14 * t; poly([(MID - 84 * k + 10 * t, y - 40 + 135 * t), (MID + 84 * k - 10 * t, y - 40 + 135 * t), (MID + 74 * k, y + 95), (MID - 74 * k, y + 95)], (int(g), int(g), int(g + 2), 255))
for y, k in ((205, 1.03), (92, 1.12)):
    e = lap(y, k); line([(x, yy + 9) for x, yy in e], (84, 84, 88, 255), 5); line(e, INK, 8)
# the shade beside the straps
both(lambda m: line([(m(530), 0), (m(536), 170), (m(560), 340)], INK, 13))
# the straps, on up to the top
def strap(m):
    poly([(m(446), 0), (m(500), 0), (m(504), 160), (m(500), 176), (m(456), 118), (m(446), 100)], (66, 67, 68, 255)); poly([(m(498), 0), (m(524), 0), (m(527), 170), (m(516), 180), (m(500), 160)], (88, 89, 89, 255))
    line([(m(498), 0), (m(501), 168)], (140, 140, 142, 255), 3)
both(strap)
im = im.resize((W, H), Image.LANCZOS); new = np.asarray(im).astype(float); old = np.asarray(src).astype(float)
# only over the hole and its rim, inside the neck's own outline
m = Image.new('L', (W * S, H * S)); d = ImageDraw.Draw(m)
d.polygon(P([(505, 0), (885, 0), (872, 150), (842, 318), (796, 336), (766, 396), (710, 405), (680, 405), (628, 396), (598, 336), (548, 318), (518, 150)]), fill=255)
both(lambda f: d.polygon(P([(f(440), 0), (f(540), 0), (f(536), 172), (f(516), 172), (f(498), 164), (f(456), 122), (f(440), 105)]), fill=255))
m = np.asarray(m.resize((W, H), Image.LANCZOS).filter(ImageFilter.GaussianBlur(3))).astype(float) / 255
core = np.asarray(src.getchannel('A').filter(ImageFilter.MinFilter(17)).filter(ImageFilter.GaussianBlur(1))).astype(float) / 255
k = (m * core * new[..., 3] / 255)[..., None]
out = old.copy(); out[..., :3] = old[..., :3] * (1 - k) + new[..., :3] * k
Image.fromarray(out.round().astype('uint8')).save(HERE / '../../app/defaults/rig_project/layers/neck.png')
