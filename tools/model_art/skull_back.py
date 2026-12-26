#!/usr/bin/env python3
"""Paints the back of CrashDummyVillain's head (skull_back.png). It hides behind the face and shows when he turns or nods.
Usage: python3 tools/model_art/skull_back.py   (needs Pillow and numpy; writes into app/defaults/rig_project/layers)"""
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
im.save(os.path.join(os.path.dirname(__file__), '../../app/defaults/rig_project/layers/skull_back.png'), optimize=True)
