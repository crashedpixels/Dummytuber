#!/usr/bin/env python3
"""Cuts the held controller and hands out of their green-screen drawings, into app/held_pad/.

    build_pad_art.py SOURCES

SOURCES holds pad (controller alone), hand (hands without thumb, index and middle finger), thumb (its loose parts) and
whole (everything together, for the forearm), all drawn at 1344 x 756 in the same place. Only the left half is used for hands:
held_pad.js mirrors it.
SOURCES/human holds the same in purple: hand, and top, low and two with the thumbs on different buttons and a stick. Needs numpy and Pillow. The app doesn't use this script, only its pictures.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps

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
    # the whole ring finger, along the middle of the ink around it. The index and middle finger are copies of it, so all four match
    save(outlined(hand, smooth([(367, 505), (372, 499), (382, 498), (391, 502), (397, 497), (404, 494), (412, 493), (430, 497), (450, 501), (470, 505), (476, 508), (481, 504), (488, 500), (505, 493), (520, 487), (532, 483), (541, 486), (547, 494), (547, 504), (541, 514), (528, 524), (506, 536), (492, 545), (484, 544), (478, 546), (468, 547), (455, 546), (430, 542), (400, 537), (393, 533), (390, 530), (380, 530), (370, 524), (366, 515)])), out / 'finger.png', (355, 470, 560, 560))
    save(keep(thumb, polygon(size, [(398, 215), (486, 215), (486, 300), (470, 312), (425, 312), (412, 292), (398, 284)])), out / 'thumb1.png', (395, 215, 489, 312))
    save(keep(thumb, polygon(size, [(487, 200), (612, 200), (612, 285), (500, 285), (487, 272)])), out / 'thumb2.png', (484, 205, 610, 282))
    arm = polygon(size, [(0, 330), (285, 326), (295, 345), (272, 352), (262, 380), (262, 460), (276, 490), (296, 500), (290, 522), (0, 600)])
    end = mask(size, lambda d, s: d.rounded_rectangle(s(4, 300, 420, 620), 90 * SS, fill=255))
    solid = keep(whole, ImageChops.multiply(arm, end)); shape = solid.getchannel('A')
    inner = shape.filter(ImageFilter.MinFilter(7)); line = ImageChops.subtract(shape, inner); line.paste(0, (120, 0, size[0], size[1]))
    solid.paste(INK, mask=line); solid.putalpha(shape)
    save(solid, out / 'arm.png', (0, 322, 300, 592))


PLUM = (40, 30, 46, 255)                                      # the ink of the human hands


def skin(path, flip=False, green=False):
    """Only the purple hand and arm out of a drawing, with a clean outline of its own. green: nothing but the hand is in it."""
    im = Image.open(path).convert('RGB'); im = ImageOps.mirror(im) if flip else im
    a = np.asarray(im).astype(int); size = im.size
    m = Image.fromarray((((a[..., 2] - a[..., 1] > 24) & (a[..., 0] > 80)) * 255).astype('uint8'))
    m.paste(0, (size[0] // 2, 0, *size))
    shut = ImageOps.expand(m.filter(ImageFilter.MaxFilter(7)), 1, 0); ImageDraw.floodfill(shut, (0, 0), 128)      # ink lines inside the hand belong to it
    inside = shut.crop((1, 1, size[0] + 1, size[1] + 1)).point(lambda v: 0 if v == 128 else 255).filter(ImageFilter.MinFilter(7))
    ImageDraw.floodfill(inside, (320, 420), 200); inside = inside.point(lambda v: 255 if v == 200 else 0)      # the hand itself, without specks elsewhere
    big = lambda t: inside.resize((size[0] * SS, size[1] * SS), Image.BICUBIC).filter(ImageFilter.GaussianBlur(SS * 2.2)).point(lambda v: 255 if v > t else 0)
    fill = big(128); ring = fill.resize((size[0] * 2, size[1] * 2)).filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(1.5)).point(lambda v: min(255, max(0, (v - 90) * 4)))
    inner = fill.resize((size[0] * 2, size[1] * 2)).filter(ImageFilter.MinFilter(3)).resize(size, Image.LANCZOS)
    out = Image.new('RGBA', size, PLUM); out.paste(im, mask=inner); out.putalpha(ring.resize(size, Image.LANCZOS)); return out


def ramp(size, a, b, down=True):
    """A mask from nothing at a to everything at b, along y or x."""
    n = np.arange(size[1] if down else size[0]); v = np.clip((n - a) / (b - a), 0, 1)
    v = np.repeat(v[:, None], size[0], 1) if down else np.repeat(v[None], size[1], 0)
    return Image.fromarray((v * 255).astype('uint8'))


def human(src, out):
    """All in purple: held_pad.js gives it the chosen skin tone."""
    whole, top, low = skin(src / 'hand.jpg'), skin(src / 'top.jpg'), skin(src / 'low.jpg')
    inner, stick = skin(src / 'two.jpg'), skin(src / 'two.jpg', True); size = whole.size
    wrist = ramp(size, 258, 284, False)
    body = inner.copy(); body.paste(whole, mask=ImageChops.lighter(ImageChops.darker(ramp(size, 410, 418, False), ramp(size, 388, 396)), ramp(size, 470, 490)))
    body = keep(body, ramp(size, 357, 362)); closed = body.copy(); closed.paste(whole, mask=ImageOps.invert(ramp(size, 290, 320, False)))
    save(keep(body, wrist), out / 'hand.png', (246, 350, 590, 584)); save(keep(closed, ImageChops.lighter(ramp(size, 357, 362), ImageOps.invert(ramp(size, 296, 308, False)))), out / 'hand_closed.png', (240, 325, 590, 584))
    rest = Image.new('L', size, 255); rest.paste(0, (431, 364, *size))      # the index finger is a picture of its own
    for name, im in (('stick', stick), ('top', top), ('inner', inner), ('bottom', low)):
        save(keep(keep(keep(im, rest), ImageOps.invert(ramp(size, 366, 386))), wrist), out / f'thumb_{name}.png', (250, 195, 625, 390))
    # the index finger with its knuckle, without an outline where it goes over into the hand
    edge = smooth([(326, 402), (328, 352), (345, 346), (366, 350), (388, 352), (396, 346), (410, 350), (424, 356), (440, 361), (434, 372), (433, 382), (443, 386), (453, 391), (462, 397), (470, 400), (490, 402), (512, 408), (532, 422), (540, 450), (532, 466), (508, 471), (484, 467), (460, 464), (440, 465), (420, 462), (400, 453), (385, 444), (368, 426), (354, 406)])
    save(keep(top, polygon(size, edge).filter(ImageFilter.GaussianBlur(1.5))), out / 'finger.png', (312, 336, 545, 482))
    end = mask(size, lambda d, s: d.rounded_rectangle(s(4, 300, 420, 620), 90 * SS, fill=255))
    arm = keep(top, ImageChops.multiply(end, ImageOps.invert(ramp(size, 284, 292, False)))); shape = arm.getchannel('A')
    line = ImageChops.subtract(shape, shape.filter(ImageFilter.MinFilter(7))); line.paste(0, (120, 0, *size)); arm.paste(PLUM, mask=line); arm.putalpha(shape)
    save(arm, out / 'arm.png', (0, 322, 300, 592))


if __name__ == '__main__':
    src = Path(sys.argv[1]); out = Path(__file__).resolve().parent.parent / 'app' / 'held_pad'
    for kind in ('robot', 'human'): (out / kind).mkdir(parents=True, exist_ok=True)
    controller(cut_out(next(src.glob('pad.*'))), out); robot(src, out / 'robot'); human(src / 'human', out / 'human')
