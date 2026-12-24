#!/usr/bin/env python3
"""Cuts the held controller and hands out of their green-screen drawings, into app/held_pad/.

    build_pad_art.py SOURCES

SOURCES holds pad (controller alone), hand (hands without thumb, index and middle finger), thumb (its loose parts) and
whole (everything together, for the index finger and the forearm), all drawn at 1344 x 756 in the same place. Only the left half is used for hands:
held_pad_art.js mirrors it. Needs numpy and Pillow. The app doesn't use this script, only its pictures.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

INK = (12, 11, 13, 255)
SS = 4                                                       # shapes are drawn larger, then made smaller, for smooth edges


def cut_out(path):
    """The drawing without its green background, edges included."""
    a = np.asarray(Image.open(path).convert('RGB')).astype(float)
    green = np.median(a[:40].reshape(-1, 3), 0)
    excess = a[..., 1] - np.maximum(a[..., 0], a[..., 2])
    alpha = np.clip(1 - excess / (green[1] - max(green[0], green[2])), 0, 1)
    solid = np.clip((alpha - .22) / .7, 0, 1)                 # a little tighter, as JPEG leaves a pale rim
    c = (a - (1 - alpha[..., None]) * green) / np.maximum(alpha[..., None], .05)
    c = np.clip(c, 0, 255)
    c[..., 1] = np.minimum(c[..., 1], np.maximum(c[..., 0], c[..., 2]))
    rim = np.clip((.98 - alpha) / .3, 0, 1)[..., None]       # every shape has an ink outline, so its rim is ink
    c = c * (1 - rim) + np.array(INK[:3]) * rim
    return Image.fromarray(np.dstack([c, solid * 255]).astype('uint8'), 'RGBA')


def mask(size, draw):
    m = Image.new('L', (size[0] * SS, size[1] * SS))
    draw(ImageDraw.Draw(m), lambda *p: [v * SS for v in p])
    return m.resize(size, Image.LANCZOS)


def polygon(size, points):
    return mask(size, lambda d, s: d.polygon([tuple(s(*p)) for p in points], fill=255))


def keep(im, m):
    out = im.copy(); out.putalpha(ImageChops.multiply(im.getchannel('A'), m)); return out


def outlined(im, points, width=3):
    """A part cut out along the middle of its outline, with a clean new outline around it."""
    size = im.size; big = Image.new('L', (size[0] * SS, size[1] * SS)); d = ImageDraw.Draw(big)
    line = [(x * SS, y * SS) for x, y in points]
    d.polygon(line, fill=255); d.line(line + line[:2], fill=255, width=width * SS, joint='curve')
    outer = big.resize(size, Image.LANCZOS)
    inner = Image.new('L', big.size); d = ImageDraw.Draw(inner); d.polygon(line, fill=255); d.line(line + line[:2], fill=0, width=int(width * .6 * SS), joint='curve')
    out = Image.new('RGBA', size, INK); out.paste(im.convert('RGB'), mask=inner.resize(size, Image.LANCZOS)); out.putalpha(outer)
    return out


def smooth(points, turns=2):
    for _ in range(turns):                                   # Chaikin's corner cutting
        points = [q for (a, b), (c, d) in zip(points, points[1:] + points[:1]) for q in ((a * .75 + c * .25, b * .75 + d * .25), (a * .25 + c * .75, b * .25 + d * .75))]
    return points


def yellow(im):
    """Brings the gold closer to CrashDummyVillain's."""
    a = np.asarray(im).astype(float); r, g, b = a[..., 0], a[..., 1], a[..., 2]
    t = np.clip((r - b) / 90 - .4, 0, 1)
    a[..., 0] = r + t * (np.minimum(255, r * 1.07) - r); a[..., 1] = g + t * (np.minimum(232, g * 1.17) - g); a[..., 2] = b + t * b * .15
    return Image.fromarray(a.clip(0, 255).astype('uint8'), 'RGBA')


def save(im, path, box):
    im.crop(box).save(path, optimize=True); print(path, box)


FACE = {'triangle': (505, 347, (63, 214, 164)), 'circle': (468, 330, (255, 93, 108)), 'cross': (510, 313, (108, 156, 255)), 'square': (545, 330, (240, 138, 216))}
GOLD = (248, 197, 28)


def controller(pad, out):
    size = pad.size; mirror = lambda x: size[0] - x
    big = Image.new('RGBA', (size[0] * SS, size[1] * SS)); d = ImageDraw.Draw(big)
    e = lambda x, y, rx, ry, **k: d.ellipse([(x - rx) * SS, (y - ry) * SS, (x + rx) * SS, (y + ry) * SS], **k)

    # the stick comes off, and the ring and well it stood in are drawn again
    stick = polygon(size, [(553, 250), (627, 250), (627, 280), (612, 291), (607, 299), (573, 299), (568, 291), (553, 280)])
    art = np.asarray(pad).astype(float); lum = art[..., :3].max(-1)
    dark = Image.fromarray((np.clip((165 - lum) / 40, 0, 1) * 255).astype('uint8'))
    save(keep(pad, ImageChops.multiply(stick, dark)), out / 'stick.png', (550, 250, 630, 302))
    body = pad.copy()
    for flip in (False, True):
        hole = Image.new('L', size); hole.paste(mask((90, 52), lambda dr, s: dr.rectangle(s(0, 0, 90, 52), fill=255)), (546, 246))
        body.paste((0, 0, 0, 0), mask=hole.transpose(Image.FLIP_LEFT_RIGHT) if flip else hole)
        x = mirror(591) if flip else 591
        e(x, 300, 45, 19, fill=INK); e(x, 301, 42.5, 16.5, fill=(236, 238, 244, 255)); e(x, 299, 34, 11.5, fill=INK); e(x, 298.5, 31.5, 9.5, fill=(38, 39, 45, 255))
    ring = big.resize(size, Image.LANCZOS)
    low = mask(size, lambda dr, s: dr.rectangle(s(0, 0, size[0], 306), fill=255))      # the drawing's own lower half stays
    body.alpha_composite(keep(ring, low))

    # the mark on the touchpad and the symbols, upside down as the avatar looks at them from the other side
    big = Image.new('RGBA', big.size); d = ImageDraw.Draw(big); lit_marks = []
    e(672, 349, 18, 12.5, fill=INK); e(672, 349, 16, 10.8, fill=GOLD + (255,))
    for a in (0, 180): d.pieslice([(672 - 16) * SS, (349 - 10.8) * SS, (672 + 16) * SS, (349 + 10.8) * SS], a - 90, a, fill=INK)
    marks = big; big = Image.new('RGBA', big.size); d = ImageDraw.Draw(big)
    def symbols(color):
        for name, (x, y, own) in FACE.items():
            c = color or own; w = int(1.9 * SS); p = lambda *q: [((x + a) * SS, (y - 1 + b * .68) * SS) for a, b in q]
            if name == 'triangle': d.line(p((-6, -4), (6, -4), (0, 6), (-6, -4), (6, -4)), fill=c, width=w, joint='curve')
            elif name == 'square': d.line(p((-5, -5), (5, -5), (5, 5), (-5, 5), (-5, -5), (5, -5)), fill=c, width=w, joint='curve')
            elif name == 'cross': d.line(p((-5, -5), (5, 5)), fill=c, width=w); d.line(p((5, -5), (-5, 5)), fill=c, width=w)
            else: d.ellipse([(x - 6) * SS, (y - 1 - 4.2) * SS, (x + 6) * SS, (y - 1 + 4.2) * SS], outline=c, width=w)
    symbols(None); body.alpha_composite(marks.resize(size, Image.LANCZOS)); body.alpha_composite(big.resize(size, Image.LANCZOS))
    save(body, out / 'pad.png', (380, 250, 964, 582))

    # every button again, lit
    tint = Image.new('RGB', size, GOLD); td = ImageDraw.Draw(tint)
    for x, y, c in FACE.values(): td.rectangle([x - 18, y - 13, x + 18, y + 13], fill=c)
    td.rectangle([790, 300, 885, 358], fill=(226, 234, 255)); td.rectangle([575, 322, 768, 408], fill=(120, 175, 255))
    t = np.asarray(tint).astype(float); v = np.clip(lum / 105, 0, 1.25)[..., None]
    ramp = lambda lo, hi: np.clip((lum - lo) / (hi - lo), 0, 1)[..., None]
    w = Image.fromarray((ramp(26, 48) * (1 - ramp(120, 150)) * 255)[..., 0].astype('uint8')).filter(ImageFilter.GaussianBlur(.8))      # not the ink, nor the white shell
    w = np.asarray(w).astype(float)[..., None] / 255
    lit = art[..., :3] * (1 - w) + np.clip(t * (.5 + .5 * v), 0, 255) * w
    lit = Image.fromarray(np.dstack([lit, art[..., 3]]).clip(0, 255).astype('uint8'), 'RGBA')
    buttons = Image.new('L', size)
    for x0, y0, x1, y1 in ((552, 250, 628, 300), (447, 300, 567, 361), (551, 350, 574, 377), (576, 324, 768, 410), (464, 385, 549, 498), (655, 296, 689, 311)):
        for a, b in ((x0, x1), (mirror(x1), mirror(x0))): buttons.paste(255, (a, y0, b, y1))
    lit = keep(lit, ImageChops.multiply(dark.filter(ImageFilter.MaxFilter(5)), buttons)); big = Image.new('RGBA', big.size); d = ImageDraw.Draw(big); symbols((255, 255, 255)); lit.alpha_composite(big.resize(size, Image.LANCZOS))
    lit.alpha_composite(marks.resize(size, Image.LANCZOS))
    save(lit, out / 'lit.png', (380, 250, 964, 582))


def robot(src, out):
    hand, thumb, whole = (yellow(cut_out(next(src.glob(n + '.*')))) for n in ('hand', 'thumb', 'whole')); size = hand.size
    save(hand, out / 'hand.png', (246, 238, 556, 584))
    # along the middle of the ink around each part of the index finger
    save(outlined(whole, smooth([(368, 390), (377, 380), (390, 378), (400, 379), (412, 378), (426, 380), (440, 390), (455, 401), (458, 407), (447, 409), (438, 414), (431, 425), (430, 440), (432, 452), (429, 456), (416, 450), (400, 441), (386, 429), (391, 422), (381, 419), (371, 411), (366, 401)])), out / 'finger1.png', (360, 372, 466, 462))
    save(outlined(whole, smooth([(446, 410), (456, 411), (463, 411), (472, 410), (490, 414), (510, 418), (521, 424), (523, 434), (519, 447), (517, 459), (513, 467), (502, 469), (480, 465), (462, 461), (450, 456), (438, 455), (432, 445), (432, 430), (438, 416)])), out / 'finger2.png', (426, 404, 530, 475))
    save(outlined(whole, smooth([(519, 429), (528, 424), (545, 424), (562, 429), (574, 438), (578, 450), (574, 462), (564, 469), (545, 471), (526, 471), (517, 464), (516, 450)])), out / 'finger3.png', (508, 417, 585, 477))
    save(keep(thumb, polygon(size, [(398, 215), (486, 215), (486, 300), (470, 312), (425, 312), (412, 292), (398, 284)])), out / 'thumb1.png', (395, 215, 489, 312))
    save(keep(thumb, polygon(size, [(487, 200), (612, 200), (612, 285), (500, 285), (487, 272)])), out / 'thumb2.png', (484, 205, 610, 282))
    arm = polygon(size, [(0, 330), (285, 326), (295, 345), (272, 352), (262, 380), (262, 460), (276, 490), (296, 500), (290, 522), (0, 600)])
    end = mask(size, lambda d, s: d.rounded_rectangle(s(4, 300, 420, 620), 90 * SS, fill=255))
    solid = keep(whole, ImageChops.multiply(arm, end)); shape = solid.getchannel('A')
    inner = shape.filter(ImageFilter.MinFilter(7)); line = ImageChops.subtract(shape, inner); line.paste(0, (120, 0, size[0], size[1]))
    solid.paste(INK, mask=line); solid.putalpha(shape)
    save(solid, out / 'arm.png', (0, 322, 300, 592))


if __name__ == '__main__':
    src = Path(sys.argv[1]); out = Path(__file__).resolve().parent.parent / 'app' / 'held_pad'
    (out / 'robot').mkdir(parents=True, exist_ok=True)
    controller(cut_out(next(src.glob('pad.*'))), out); robot(src, out / 'robot')
