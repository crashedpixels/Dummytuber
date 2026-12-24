#!/usr/bin/env python3
"""Cuts the held controller and hands out of their green-screen drawings, into app/held_pad/.

    build_pad_art.py SOURCES

SOURCES holds pads (each controller alone), hand (hands without thumb, index and middle finger), thumb (its loose parts) and
whole (everything together, for the forearm), all drawn at 1344 x 756 in the same place. Only the left half is used for hands:
held_pad.js mirrors it.
SOURCES/human holds the same in purple: hand, and top, low and two with the thumbs on different buttons and a stick. Needs numpy and Pillow. The app doesn't use this script, only its pictures.
"""
import json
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


GOLD, PALE, BLUE = (248, 197, 28), (226, 234, 255), (120, 175, 255)
SONY = {'triangle': (63, 214, 164), 'circle': (255, 93, 108), 'cross': (108, 156, 255), 'square': (240, 138, 216)}
W = 1344
flip = lambda box: (W - box[2], box[1], W - box[0], box[3])


def both(**boxes):
    """Boxes of buttons on the left of the picture, and their mirror images on the right. Names: left_right."""
    out = {}
    for names, box in boxes.items():
        a, b = names.split('_'); out[a] = box; out[b] = flip(box)
    return out


# Every controller: its buttons (boxes in the picture, which shows it upside down and mirrored), how dark its ink is and how bright its shell (dark: buttons that are nearly as dark), the middle of
# the two sticks' heads, and the ellipses behind them, from the outside in: middle, radii, and a color or the pixel that has it.
# cross, circle, square and triangle are the bottom, right, left and top button on every controller.
SHADE, WELL = (0, 0, 0), (38, 39, 45)
PADS = {
    'ps4': dict(ink=30, shell=165, colors=SONY, symbols=SONY, badge=(672, 349, 18), grips=576,
        buttons={'triangle': (487, 335, 523, 360), 'circle': (450, 318, 487, 343), 'cross': (492, 301, 528, 325), 'square': (526, 318, 564, 343),
                 'up': (820, 333, 854, 355), 'down': (818, 303, 853, 328), 'left': (846, 318, 882, 342), 'right': (791, 318, 830, 342),
                 'touchpad': (580, 326, 764, 407), 'ps': (655, 296, 689, 311), **both(options_share=(551, 350, 574, 377), r1_l1=(464, 385, 549, 431), r2_l2=(464, 431, 549, 498))},
        sticks={'r': (590, 275), 'l': (754, 275)},
        rings={'r': [(591, 300, 45, 19, SHADE), (591, 301, 42.5, 16.5, (236, 238, 244)), (591, 299, 34, 11.5, SHADE), (591, 298.5, 31.5, 9.5, WELL)]}),
    'ps5': dict(ink=160, dark=('ps', 'l1', 'r1', 'l2', 'r2'), colors=SONY, symbols=dict.fromkeys(SONY, (128, 133, 148)), badge=(672, 358, 18), grips=606,
        buttons={'triangle': (486, 335, 524, 360), 'circle': (450, 318, 488, 342), 'cross': (491, 302, 529, 324), 'square': (527, 318, 565, 342),
                 'up': (822, 332, 855, 355), 'down': (818, 305, 851, 329), 'left': (841, 318, 883, 341), 'right': (790, 318, 831, 341),
                 'touchpad': (566, 325, 778, 401), 'ps': (656, 294, 688, 303), **both(options_share=(537, 351, 557, 372), r1_l1=(464, 385, 543, 437), r2_l2=(464, 437, 543, 497))},
        sticks={'r': (590, 275), 'l': (753, 275)},
        rings={'r': [(591, 302, 47, 21, SHADE), (591, 303, 45, 19.5, (556, 304)), (591, 299, 38, 16.5, (76, 77, 84)), (591, 298, 34.5, 14, SHADE), (591, 298, 32, 11.5, WELL)]}),
    'xbox': dict(ink=22, colors={'cross': (110, 205, 80), 'circle': (240, 80, 70), 'square': (70, 145, 245), 'triangle': (250, 200, 50)}, letters='ABXY', badge=(672, 361, 13), grips=576,
        buttons={'triangle': (496, 345, 539, 372), 'circle': (461, 330, 502, 358), 'cross': (502, 308, 544, 333), 'square': (538, 325, 580, 351),
                 'up': (733, 305, 761, 318), 'down': (733, 279, 761, 296), 'left': (760, 288, 788, 305), 'right': (706, 288, 734, 305),
                 'touchpad': (655, 316, 689, 330), 'ps': (647, 350, 697, 376), **both(options_share=(614, 329, 643, 346), r1_l1=(470, 398, 575, 441), r2_l2=(470, 428, 550, 494))},
        seeds={'up': [(747, 308)], 'r1': [(520, 412)], 'l1': [(824, 412)], 'r2': [(516, 475), (512, 455), (485, 450)], 'l2': [(828, 475), (832, 455), (859, 450)]},
        sticks={'r': (598.5, 274), 'l': (826.5, 316)},
        rings={'r': [(599, 297, 41, 19.5, SHADE), (599, 297.5, 39, 17.5, (563, 302)), (599, 296, 35, 17, SHADE), (599, 296, 32, 14, WELL)],
               'l': [(826, 340, 41.5, 20, SHADE), (826, 340.5, 39.5, 18, (789, 346)), (826, 338.5, 35.5, 17, SHADE), (826, 338.5, 32.5, 14, WELL)]}),
    'switch': dict(ink=52, dark=('l1', 'r1', 'l2', 'r2'), colors=dict.fromkeys(SONY, PALE), letters='BAYX', grips=576,
        buttons={'triangle': (486, 335, 524, 360), 'circle': (450, 318, 488, 342), 'cross': (491, 302, 529, 324), 'square': (527, 318, 565, 342),
                 'up': (741, 299, 767, 318), 'down': (741, 280, 767, 293), 'left': (765, 287, 789, 307), 'right': (719, 287, 743, 307),
                 'touchpad': (703, 328, 729, 345), 'ps': (616, 328, 642, 345), **both(options_share=(580, 350, 612, 371), r1_l1=(464, 385, 543, 432), r2_l2=(464, 432, 543, 495))},
        seeds={'up': [(747, 303)], 'down': [(747, 285)]},
        sticks={'r': (590, 275), 'l': (837, 313.5)},
        rings={'r': [(591, 301, 47, 21.5, SHADE), (591, 301, 44.5, 19.5, (553, 306)), (590, 297, 33, 13.5, SHADE), (590, 297, 30.5, 11, WELL)],
               'l': [(835.5, 331, 65, 32.5, SHADE), (835.5, 331, 62.5, 30.5, (786, 318)), (836, 337, 47, 20, (800, 326)), (837, 336, 34, 14.5, SHADE), (837, 336, 31.5, 12, WELL)]}),
    # one for each hand, drawn larger than the others: made smaller around the thumb. split: the hands move on their own
    'joycons': dict(ink=28, shell=150, colors=dict.fromkeys(SONY, PALE), letters='BAYX', small=.78, arrows=True, grips=460, split=True, place=(.54, 290, 240, 505, 240), head=(26, 19, 19), box=(424, 180, 920, 462),
        buttons={'triangle': (478, 350, 510, 375), 'circle': (453, 332, 484, 356), 'cross': (484, 314, 514, 339), 'square': (509, 332, 540, 356),
                 'up': (825, 286, 855, 310), 'down': (822, 253, 851, 276), 'left': (850, 270, 880, 293), 'right': (797, 270, 826, 293),
                 'touchpad': (801, 232, 824, 250), 'ps': (520, 232, 543, 250), 'options': (515, 371, 538, 393), 'share': (806, 377, 829, 388), **both(r1_l1=(432, 394, 526, 430), r2_l2=(448, 430, 530, 459))},
        seeds={'r1': [(480, 418), (445, 400)], 'l1': [(864, 418), (899, 400)], 'r2': [(480, 445), (490, 440)], 'l2': [(864, 445), (854, 440)], 'options': [(526, 382)]},
        sticks={'r': (504.5, 271), 'l': (848.5, 333)},
        rings={'r': [(505.5, 283.5, 28, 17.5, SHADE), (505.5, 283.5, 25.8, 15, WELL)], 'l': [(847.5, 347.5, 29, 18, SHADE), (847.5, 347.5, 26.8, 15.5, WELL)]}),
}
LETTERS = {      # strokes, from -5 to 5 both ways
    'A': [[(-4, 5), (0, -5), (4, 5)], [(-2.4, 1.6), (2.4, 1.6)]], 'X': [[(-4, -5), (4, 5)], [(4, -5), (-4, 5)]], 'Y': [[(-4, -5), (0, 0), (4, -5)], [(0, 0), (0, 5)]],
    'B': [[(-3.2, -5), (-3.2, 5), (1.6, 5), (3.8, 3.8), (3.8, 1.2), (1.6, 0), (-3.2, 0)], [(1.6, 0), (3.3, -1.2), (3.3, -3.8), (1.4, -5), (-3.2, -5), (-3.2, 0)]],
    'cross': [[(-5, -5), (5, 5)], [(5, -5), (-5, 5)]], 'square': [[(-5, -5), (5, -5), (5, 5), (-5, 5), (-5, -5), (5, -5)]], 'triangle': [[(0, -6), (6, 4), (-6, 4), (0, -6), (6, 4)]],
    '+': [[(-5, 0), (5, 0)], [(0, -5), (0, 5)]], '-': [[(-5, 0), (5, 0)]],
}


def placed(pad, k, x, y, to_x, to_y):
    """Each half made smaller, with the point x, y of the left one ending up at to_x, to_y."""
    out = Image.new('RGBA', pad.size); half = pad.width // 2; size = (round(half * k), round(pad.height * k)); at = (round(to_x - x * k), round(to_y - y * k))
    out.alpha_composite(pad.crop((0, 0, half, pad.height)).resize(size, Image.LANCZOS), at)
    out.alpha_composite(pad.crop((half, 0, pad.width, pad.height)).resize(size, Image.LANCZOS), (pad.width - at[0] - size[0], at[1]))
    return out


def swap_home(pad):
    """The square button belongs on the avatar's left Joy-Con and the round one on the right."""
    square = polygon(pad.size, [(522.5, 233), (542, 233), (540, 249), (520.5, 249)]); disc = mask(pad.size, lambda d, s: d.ellipse(s(801.5, 233, 821.5, 249), fill=255))
    moved = [ImageOps.mirror(keep(pad, m)) for m in (square, disc)]
    for box, at in (((518, 230, 545, 252), (512, 241)), ((798, 230, 825, 252), (830, 241))): pad.paste(pad.getpixel(at), box)
    for m in moved: pad.alpha_composite(m)


def controller(name, src, out):
    p = PADS[name]; pad = cut_out(next(src.glob(name + '.*'))); size = pad.size; out = out / name; out.mkdir(exist_ok=True)
    if name == 'switch':                                     # its square button belongs on the other side, the avatar's left
        a, b = pad.crop((608, 324, 650, 350)), pad.crop((694, 324, 736, 350)); pad.paste(b, (608, 324)); pad.paste(a, (694, 324))
    if 'place' in p: pad = placed(pad, *p['place']); swap_home(pad)
    art = np.asarray(pad).astype(float); lum = art[..., :3].max(-1)
    layer = lambda: (lambda big: (big, ImageDraw.Draw(big)))(Image.new('RGBA', (size[0] * SS, size[1] * SS)))
    ellipse = lambda d, x, y, rx, ry, **k: d.ellipse([(x - rx) * SS, (y - ry) * SS, (x + rx) * SS, (y + ry) * SS], **k)
    middle = lambda b: ((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)

    # the sticks come off, and what they covered is drawn again: the shell from both sides, and the well they stood in
    x, y = p['sticks']['r']; wide, up, down = p.get('head', (31.5, 17, 18)); k = wide / 31.5
    head = lambda x, y, more=0: mask(size, lambda d, s: (d.ellipse(s(x - wide - more, y - up - more, x + wide + more, y + down - 7 + more), fill=255), d.ellipse(s(x - wide - more, y - up + 6 - more, x + wide + more, y + down + more), fill=255)))
    neck = polygon(size, [(x - 18 * k, y + 12), (x + 18 * k, y + 12), (x + 16 * k, y + 25), (x - 16 * k, y + 25)])
    stick = keep(pad, ImageChops.lighter(head(x, y), neck)); at = (int(x) - 40, int(y) - 25, int(x) + 40, int(y) + 27)
    save(stick, out / 'stick.png', at)
    body = pad.copy()
    for side, (sx, sy) in p['sticks'].items():
        rings = p['rings'].get(side) or [(W - r[0], *r[1:]) for r in p['rings']['r']]; well = rings[-1]
        hole = ImageChops.lighter(head(sx, sy, 4), mask(size, lambda d, s: d.ellipse(s(well[0] - well[2], well[1] - well[3], well[0] + well[2], well[1] + well[3]), fill=255)))
        a = np.asarray(pad).astype(float); a[..., :3] *= a[..., 3:] / 255; gone = np.asarray(hole) > 0
        for row in np.nonzero(gone.any(1))[0]:
            xs = np.nonzero(gone[row])[0]; x0, x1 = xs[0] - 1, xs[-1] + 1; t = (np.arange(x0, x1 + 1) - x0)[:, None] / (x1 - x0)
            right = a[row, x1:x1 + 3].mean(0); left = right if side == 'l' and 'l' in p['rings'] else a[row, x0 - 2:x0 + 1].mean(0)      # a D-pad is beside those
            a[row, x0:x1 + 1] = left * (1 - t) + right * t
        a[..., :3] /= np.maximum(a[..., 3:] / 255, .01); patch = Image.fromarray(a.clip(0, 255).astype('uint8'), 'RGBA'); big, d = layer()
        for rx, ry, w, h, c in rings:
            if len(c) == 2: c = tuple(int(v) for v in art[c[1] - 1:c[1] + 2, (W - c[0] if side == 'l' and side not in p['rings'] else c[0]) - 1:][:, :3, :3].mean((0, 1)))
            ellipse(d, rx, ry, w, h, fill=INK if c is SHADE else (*c, 255))
        patch.alpha_composite(big.resize(size, Image.LANCZOS)); body.paste(patch, mask=hole)

    # symbols and letters, upside down as the avatar looks at them from the other side
    def symbols(color=None):
        big, d = layer()
        def draw(sign, box, c, k=1.0, thick=1.9):
            x, y = middle(box); lift = 1.5
            if sign == 'circle': d.ellipse([(x - 6) * SS, (y - lift - 4.2) * SS, (x + 6) * SS, (y - lift + 4.2) * SS], outline=c, width=int(thick * SS)); return
            for line in LETTERS[sign]: d.line([((x - a * k) * SS, (y - lift - b * .68 * k) * SS) for a, b in line], fill=c, width=int(thick * SS), joint='curve')
        for n, button in enumerate(('cross', 'circle', 'square', 'triangle')):
            letters = p.get('letters'); own = p['colors'][button] if letters else p['symbols'][button]
            draw(letters[n] if letters else button, p['buttons'][button], color or own, (1.25 if letters else 1) * p.get('small', 1), 1.9 if 'small' in p or not letters else 2.3)
        if name == 'switch': draw('+', p['buttons']['options'], color or PALE, .9, 2); draw('-', p['buttons']['share'], color or PALE, .9, 2)
        for button, (a, b) in {'up': (0, 1), 'down': (0, -1), 'left': (1, 0), 'right': (-1, 0)}.items() if 'arrows' in p else ():
            x, y = middle(p['buttons'][button]); d.polygon([((x + a * q - b * r) * SS, (y - 1.5 + (b * q + a * r) * .7) * SS) for q, r in ((4, 0), (-3, 4.5), (-3, -4.5))], fill=color or PALE)
        if 'badge' in p:
            x, y, r = p['badge']; q = r * .69; ellipse(d, x, y, r, q, fill=INK); r -= 2; q -= 1.7; ellipse(d, x, y, r, q, fill=(*GOLD, 255))
            for a in (0, 180): d.pieslice([(x - r) * SS, (y - q) * SS, (x + r) * SS, (y + q) * SS], a - 90, a, fill=INK)
        return big.resize(size, Image.LANCZOS)
    body.alpha_composite(symbols()); box = p.get('box', (376, 250, 968, 612)); save(body, out / 'pad.png', box)

    # every button again, lit: what lies inside its ink line
    clear = lambda b: Image.fromarray(np.where((lum > (32 if b in p.get('dark', ()) else p['ink'])) & (lum < (150 if b in p.get('dark', ()) else p.get('shell', 256))), 255, 0).astype('uint8')); lit = np.zeros((size[1], size[0], 4))
    def glow(image, m, tint):
        a = np.asarray(image).astype(float); l = a[..., :3].max(-1); w = np.asarray(m).astype(float) / 255; top = np.percentile(l[w > .5], 70)
        c = np.array(tint) * (.45 + .55 * np.clip(l / top, 0, 1.25))[..., None]; return np.dstack([c.clip(0, 255), w * 255])
    for button, b in p['buttons'].items():
        m = Image.new('L', size); window = clear(button).crop(b); taken = Image.new('L', window.size)
        spots = p.get('seeds', {}).get(button) or [middle(b)] + ([(middle(b)[0], b[1] + (b[3] - b[1]) * f) for f in (.2, .35, .65, .8)] if button[1:] in ('1', '2') else [])
        for q in spots:
            q = (int(q[0] - b[0]), int(q[1] - b[1])); f = window.copy()
            if f.getpixel(q) == 255: ImageDraw.floodfill(f, q, 128); taken = ImageChops.lighter(taken, f.point(lambda v: 255 if v == 128 else 0))
        if not taken.getbbox(): sys.exit(f'{name}: no {button} at {b}')
        m.paste(taken.filter(ImageFilter.MaxFilter(3)), b[:2]); m = m.filter(ImageFilter.GaussianBlur(.6))
        tint = p['colors'].get(button) or (PALE if button in ('up', 'down', 'left', 'right') else BLUE if button == 'touchpad' else GOLD); g = glow(pad, m, tint)
        lit = np.where((g[..., 3] > lit[..., 3])[..., None], g, lit)
    lit = Image.fromarray(lit.astype('uint8'), 'RGBA'); signs = symbols((255, 255, 255)); lit.alpha_composite(signs); save(lit, out / 'lit.png', box)
    a = np.asarray(stick).astype(float); l = a[..., :3].max(-1); w = np.clip((l - 22) / 22, 0, 1)[..., None]; c = np.array(GOLD) * (.45 + .55 * np.clip(l / 85, 0, 1.25))[..., None]
    save(Image.fromarray(np.dstack([a[..., :3] * (1 - w) + c.clip(0, 255) * w, a[..., 3]]).astype('uint8'), 'RGBA'), out / 'stick_lit.png', at)
    px, py = PADS['ps4']['sticks']['r']      # home: how far each stick is from where the PS4 controller has it, on the left side
    home = {k: [round((a if k == 'r' else size[0] - a) - px, 1), round(b - py, 1)] for k, (a, b) in p['sticks'].items()}
    return {'grips': p['grips'], 'home': home, 'stick': at[:2], 'sticks': {k: [round(a - x, 1), round(b - y, 1)] for k, (a, b) in p['sticks'].items()},
            'buttons': p['buttons'], 'colors': {k: '#%02x%02x%02x' % v for k, v in p['colors'].items()}, 'box': box[:2], 'split': p.get('split', False)}


def controllers(src, out):
    maps = {name: controller(name, src, out) for name in PADS}
    (out / 'pads.js').write_text('// Written by tools/build_pad_art.py: where everything is on each controller, in pixels of its 1344 x 756 drawing\nexport const PADS = '
                                 + json.dumps(maps, indent=1, default=list).replace('\n   ', ' ').replace('\n  ]', ']').replace('\n  }', ' }') + ';\n')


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
    controllers(src / 'pads', out); robot(src, out / 'robot'); human(src / 'human', out / 'human')
