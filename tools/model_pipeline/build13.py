"""Rig the user's (upscaled) crash-test-dummy pack as a Live2D model for VTube Studio.

usage: build3.py LAYER_DIR OUT_DIR
LAYER_DIR comes from layers3.py (cropped layer PNGs + layers.json with canvas offsets and anchors).
"""
import json, math, os, sys
import numpy as np
from PIL import Image, ImageFilter
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import moc3lib as M

LAYER_DIR, OUT = sys.argv[1], sys.argv[2]
NAME = 'CrashDummyVillain'
META = json.load(open(os.path.join(LAYER_DIR, 'layers.json')))
ANC = META['anchors']
CW, CH = ANC['CANVAS']
PPU = float(CW)
ORIGIN = (CW / 2.0, CH / 2.0)
ATLAS = 4096
LAYERS = {l['name']: l for l in META['layers']}
ORDER = [l['name'] for l in META['layers']]
EYE = {'L': np.array(ANC['EYE_L']), 'R': np.array(ANC['EYE_R'])}
MOUTH = np.array(ANC['MOUTH'])
FCX = ANC['FCX']
K = ANC['K']

# ------------------------------------------------------------------ parameters
EXP = ['ParamExpAngry', 'ParamExpShock']
PARAMS = [
    ('ParamAngleX', -30, 0, 30, 'Angle X'), ('ParamAngleY', -30, 0, 30, 'Angle Y'), ('ParamAngleZ', -30, 0, 30, 'Angle Z'),
    ('ParamEyeLOpen', 0, 1, 1, 'Eye L Open'), ('ParamEyeROpen', 0, 1, 1, 'Eye R Open'),
    ('ParamEyeBallX', -1, 0, 1, 'Eyeball X'), ('ParamEyeBallY', -1, 0, 1, 'Eyeball Y'),
    ('ParamBrowLY', -1, 0, 1, 'Brow L Y'), ('ParamBrowRY', -1, 0, 1, 'Brow R Y'),
    ('ParamMouthForm', -1, 0, 1, 'Mouth Form'), ('ParamMouthOpenY', 0, 0, 1, 'Mouth Open'),
    ('ParamBodyAngleX', -10, 0, 10, 'Body Angle X'), ('ParamBodyAngleY', -10, 0, 10, 'Body Angle Y'),
    ('ParamBodyAngleZ', -10, 0, 10, 'Body Angle Z'), ('ParamBreath', 0, 0, 1, 'Breath'),
    ('ParamArmLA', -10, 0, 10, 'Arm L Swing (+ = out)'), ('ParamArmRA', -10, 0, 10, 'Arm R Swing (+ = out)'),
    ('ParamArmLB', -10, 0, 10, 'Forearm L Swing'), ('ParamArmRB', -10, 0, 10, 'Forearm R Swing'),
    ('ParamExpAngry', 0, 0, 1, 'Angry (tight lips)'),
    ('ParamExpShock', 0, 0, 1, 'Shocked (wide eyes, small irises)'),
]
KEYS = {p[0]: [p[1], p[2], p[3]] if p[1] < p[2] < p[3] else [p[1], p[3]] for p in PARAMS}
KEYS['ParamEyeLOpen'] = KEYS['ParamEyeROpen'] = [0, 0.4, 1]
KEYS['ParamMouthOpenY'] = [0, 0.3, 1]
for _p in ('ParamArmLA', 'ParamArmRA', 'ParamArmLB', 'ParamArmRB'):
    KEYS[_p] = [-10, -5, 0, 5, 10]           # finer keys keep big swings rigid
PIDX = {p[0]: i for i, p in enumerate(PARAMS)}


def combos(params):
    out = [{}]
    for p in params:
        out = [dict(c, **{p: k}) for k in KEYS[p] for c in out]
    return out


# ------------------------------------------------------------------ geometry helpers
class Rect:
    def __init__(self, x0, y0, x1, y1):
        self.x0, self.y0, self.x1, self.y1 = map(float, (x0, y0, x1, y1))

    def norm(self, P):
        P = np.asarray(P, float)
        return np.stack([(P[..., 0] - self.x0) / (self.x1 - self.x0), (P[..., 1] - self.y0) / (self.y1 - self.y0)], -1)

    def grid(self, n):
        X, Y = np.meshgrid(np.linspace(self.x0, self.x1, n + 1), np.linspace(self.y0, self.y1, n + 1))
        return np.stack([X.ravel(), Y.ravel()], 1)


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def bilinear(grid_pts, n, rect, P):
    g = grid_pts.reshape(n + 1, n + 1, 2)
    q = rect.norm(P) * n
    ci = np.clip(np.floor(q[..., 0]).astype(int), 0, n - 1)
    ri = np.clip(np.floor(q[..., 1]).astype(int), 0, n - 1)
    fu = (q[..., 0] - ci)[..., None]
    fv = (q[..., 1] - ri)[..., None]
    return (g[ri, ci] * (1 - fu) * (1 - fv) + g[ri, ci + 1] * fu * (1 - fv) +
            g[ri + 1, ci] * (1 - fu) * fv + g[ri + 1, ci + 1] * fu * fv)


def union_rect(names, margin):
    xs0 = min(LAYERS[n]['x'] for n in names)
    ys0 = min(LAYERS[n]['y'] for n in names)
    xs1 = max(LAYERS[n]['x'] + LAYERS[n]['w'] for n in names)
    ys1 = max(LAYERS[n]['y'] + LAYERS[n]['h'] for n in names)
    return Rect(xs0 - margin, ys0 - margin, xs1 + margin, ys1 + margin)


# groups from layers3: body, head, face, n_mouth, n_eyes, n_brows, x1..x4
LEGS = {'shin_R', 'shin_L', 'shoe_R', 'shoe_L', 'knee_R', 'knee_L'}
HIPS = {'pelvis', 'thigh_R', 'thigh_L'}
EFFECTS_HEAD = set()
UPPER = [n for n in ORDER if LAYERS[n]['group'] == 'body' and n not in LEGS and n not in HIPS]
HEADL = [n for n in ORDER if LAYERS[n]['group'] != 'body']
FACEL = [n for n in HEADL if n not in ('face', 'ear_L', 'ear_R') and n not in EFFECTS_HEAD]

BODY_RECT0 = union_rect(UPPER, 40)               # shapes the body lean
BODY_RECT = union_rect(UPPER, 300)               # the body warp itself (roomy, so swung arms stay inside it)
HEAD_RECT = union_rect([n for n in ['face', 'ear_L', 'ear_R'] if n in LAYERS] + sorted(n for n in EFFECTS_HEAD if n in LAYERS), 60)
FACE_RECT = union_rect(FACEL, 30)
HIP_Y = ANC['HIP_Y']
HIP = np.array([FCX, HIP_Y])
SHOULDER_Y = ANC['SHOULDER_Y']
CHIN_Y = LAYERS['face']['y'] + LAYERS['face']['h']
NECK = np.array([FCX, CHIN_Y - 0.06 * LAYERS['face']['h']])
N_BODY, N_HEAD, N_FACE = 7, 6, 5
HW = LAYERS['face']['w']


def body_warp_pts(c):
    P = BODY_RECT.grid(N_BODY)
    bx, by, br = c['ParamBodyAngleX'] / 10.0, c['ParamBodyAngleY'] / 10.0, c['ParamBreath']
    x, y = P[:, 0].copy(), P[:, 1].copy()
    w = smooth((HIP_Y - y) / (HIP_Y - SHOULDER_Y))
    sx = (x - FCX) / (0.5 * (BODY_RECT0.x1 - BODY_RECT0.x0))
    x = x + bx * w * HW * (0.07 + 0.05 * (1 - sx ** 2))
    y = y - by * w * HW * 0.05 * (1 - 0.3 * sx ** 2)
    x = x + (x - FCX) * by * w * 0.02
    y = y - br * HW * 0.02 * w ** 1.5
    x = x + (x - FCX) * br * 0.01 * w
    return np.stack([x, y], 1)


def head_warp_pts(c):
    P = HEAD_RECT.grid(N_HEAD)
    ax, ay = c['ParamAngleX'] / 30.0, c['ParamAngleY'] / 30.0
    n = HEAD_RECT.norm(P)
    U, V = n[:, 0], n[:, 1]
    # the whole head turns: its middle (face, target mark, seams) swings toward the turn, the near side squeezes,
    # the far side widens, and the outline leans a little; strongest at the face's height, less at the crown and chin
    band = 0.75 + 0.25 * np.sin(np.pi * V)
    dU = ax * (0.13 * np.sin(np.pi * U) * band + 0.025) - ay * 0.012 * (U - 0.5) * (0.5 - V) * 2
    dV = -ay * (0.022 * np.sin(np.pi * V) + 0.008) + ax * 0.006 * np.sin(np.pi * U) * (V - 0.5) * 2
    dU2 = 0
    W_, H_ = HEAD_RECT.x1 - HEAD_RECT.x0, HEAD_RECT.y1 - HEAD_RECT.y0
    return np.stack([HEAD_RECT.x0 + (U + dU + dU2) * W_, HEAD_RECT.y0 + (V + dV) * H_], 1)


def face_warp_pts(c):
    P = FACE_RECT.grid(N_FACE)
    ax, ay = c['ParamAngleX'] / 30.0, c['ParamAngleY'] / 30.0
    n = FACE_RECT.norm(P)
    U, V = n[:, 0], n[:, 1]
    # the features slide toward the turn and bunch up on the far side (a 3D-ish head turn)
    dU = ax * 0.025 * np.sin(np.pi * U)          # features sit a touch further forward than the shell
    dV = -ay * (0.06 * np.sin(np.pi * V) + 0.01)
    W_, H_ = FACE_RECT.x1 - FACE_RECT.x0, FACE_RECT.y1 - FACE_RECT.y0
    return np.stack([FACE_RECT.x0 + (U + dU) * W_, FACE_RECT.y0 + (V + dV) * H_], 1)


SH = {s: np.array(ANC['SHOULDER_' + s], float) for s in 'LR'}
EL = {s: np.array(ANC['ELBOW_' + s], float) for s in 'LR'}
N_NECK = 6
NECK_RECT = union_rect(['neck'], 20)


def neck_warp_pts(c):
    P = NECK_RECT.grid(N_NECK)
    hw = bilinear(head_warp_pts(c), N_HEAD, HEAD_RECT, P)
    a = np.radians(0.3 * c['ParamAngleZ'])
    q = hw - NECK
    hp = np.stack([q[:, 0] * np.cos(a) - q[:, 1] * np.sin(a), q[:, 0] * np.sin(a) + q[:, 1] * np.cos(a)], 1) + NECK
    top, bot = CHIN_Y - 10.0, CHIN_Y + 330.0      # more of the neck column follows the head
    t = smooth((bot - P[:, 1]) / (bot - top)) ** 0.8 * smooth((330.0 - np.abs(P[:, 0] - FCX)) / 150.0)
    return P + t[:, None] * (hp - P)


HIPS_RECT = union_rect(sorted(HIPS), 40)
N_HIPS = 6
KNEE_Y = min(LAYERS[k]['y'] for k in ('knee_R', 'knee_L')) + 60


def hips_warp_pts(c):
    P = HIPS_RECT.grid(N_HIPS)
    a = np.radians(HIPS_SIGN * 0.5 * c['ParamBodyAngleZ'])
    q = P - HIP
    R = np.stack([q[:, 0] * np.cos(a) - q[:, 1] * np.sin(a), q[:, 0] * np.sin(a) + q[:, 1] * np.cos(a)], 1) + HIP
    pel_bot = LAYERS['pelvis']['y'] + LAYERS['pelvis']['h']
    t = smooth((KNEE_Y - P[:, 1]) / (KNEE_Y - pel_bot))        # 1 down to the pelvis bottom, 0 at the knees
    return P + t[:, None] * (R - P)


def neck_origin(c):
    return bilinear(body_warp_pts(c), N_BODY, BODY_RECT, NECK[None])[0] - HIP


def identity_face(c):
    return FACE_RECT.grid(1)


def exp_sum(c, which):
    return max(0.0, 1.0 - sum(c[e] for e in which))


def parent_of_name(n):
    if n.startswith(('arm_', 'shoulder_')):
        return 'arm_' + n[-1]
    if n.startswith(('forearm_', 'hand_')):
        return 'forearm_' + n[-1]
    return None


def rot_pts(P, c0, deg):
    """rotate canvas points about c0 (same sense as a Live2D rotation deformer: +deg turns clockwise on screen)"""
    a = np.radians(deg); cs, sn = np.cos(a), np.sin(a)
    d = np.asarray(P, float) - c0
    return np.stack([d[:, 0] * cs - d[:, 1] * sn, d[:, 0] * sn + d[:, 1] * cs], 1) + c0


# Warp deformers only (no rotation deformers): every turn is a warp whose grid is rotated as a whole, which turns its
# contents exactly. This is the most common Live2D structure and reads the same in every Cubism runtime.
ARMSET = {s: [n for n in ORDER if parent_of_name(n) in ('arm_' + s, 'forearm_' + s)] for s in 'LR'}
FARMSET = {s: [n for n in ORDER if parent_of_name(n) == 'forearm_' + s] for s in 'LR'}
ARM_RECT = {s: union_rect(ARMSET[s], 60) for s in 'LR'}
FARM_RECT = {s: union_rect(FARMSET[s], 60) for s in 'LR'}
BROT_RECT = union_rect(UPPER + HEADL, 400)
HROT_RECT = union_rect([n for n in HEADL], 120)
N_ROT = 2
ARM_DEG, FARM_DEG = 3.0, 4.0      # degrees per unit: arms swing +/-30 deg at the shoulder, +/-40 deg at the elbow (body tracking)


def bodyrot_pts(c):
    return rot_pts(BROT_RECT.grid(N_ROT), HIP, 0.5 * c['ParamBodyAngleZ'])


def headrot_pts(c):
    disp = bilinear(body_warp_pts(c), N_BODY, BODY_RECT, NECK[None])[0] - NECK
    return rot_pts(HROT_RECT.grid(N_ROT), NECK, 0.3 * c['ParamAngleZ'] + 0.15 * c['ParamBodyAngleX']) + disp


def arm_pts(s, sign):
    return lambda c: rot_pts(ARM_RECT[s].grid(N_ROT), SH[s], sign * ARM_DEG * c['ParamArm%sA' % s])


def farm_pts(s, sign):
    return lambda c: rot_pts(FARM_RECT[s].grid(N_ROT), EL[s], sign * FARM_DEG * c['ParamArm%sB' % s])


DEFORMERS = [
    dict(id='Warp_Hips', type='warp', parent=None, n=N_HIPS, rect=HIPS_RECT, params=['ParamBodyAngleZ'], kf=hips_warp_pts),
    dict(id='Warp_BodyRot', type='warp', parent=None, n=N_ROT, rect=BROT_RECT, params=['ParamBodyAngleZ'], kf=bodyrot_pts),
    dict(id='Warp_Body', type='warp', parent='Warp_BodyRot', n=N_BODY, rect=BODY_RECT,
         params=['ParamBodyAngleX', 'ParamBodyAngleY', 'ParamBreath'], kf=body_warp_pts),
    dict(id='Warp_ArmR', type='warp', parent='Warp_Body', n=N_ROT, rect=ARM_RECT['R'], params=['ParamArmRA'], kf=arm_pts('R', 1)),
    dict(id='Warp_ForearmR', type='warp', parent='Warp_ArmR', n=N_ROT, rect=FARM_RECT['R'], params=['ParamArmRB'], kf=farm_pts('R', 1)),
    dict(id='Warp_ArmL', type='warp', parent='Warp_Body', n=N_ROT, rect=ARM_RECT['L'], params=['ParamArmLA'], kf=arm_pts('L', -1)),
    dict(id='Warp_ForearmL', type='warp', parent='Warp_ArmL', n=N_ROT, rect=FARM_RECT['L'], params=['ParamArmLB'], kf=farm_pts('L', -1)),
    dict(id='Warp_Neck', type='warp', parent='Warp_Body', n=N_NECK, rect=NECK_RECT,
         params=['ParamAngleX', 'ParamAngleY', 'ParamAngleZ'], kf=lambda c: neck_warp_pts(c)),
    dict(id='Warp_HeadRot', type='warp', parent='Warp_BodyRot', n=N_ROT, rect=HROT_RECT,
         params=['ParamAngleZ', 'ParamBodyAngleX', 'ParamBodyAngleY', 'ParamBreath'], kf=headrot_pts),
    dict(id='Warp_Head', type='warp', parent='Warp_HeadRot', n=N_HEAD, rect=HEAD_RECT, params=['ParamAngleX', 'ParamAngleY'], kf=head_warp_pts),
    dict(id='Warp_Face', type='warp', parent='Warp_Head', n=N_FACE, rect=FACE_RECT, params=['ParamAngleX', 'ParamAngleY'], kf=face_warp_pts),
]
DEF_BY_ID = {d['id']: d for d in DEFORMERS}


def to_parent_space(parent, P):
    P = np.asarray(P, float)
    if parent is None:
        return np.stack([(P[..., 0] - ORIGIN[0]) / PPU, (P[..., 1] - ORIGIN[1]) / PPU], -1)
    return DEF_BY_ID[parent]['rect'].norm(P)


# ------------------------------------------------------------------ mesh keyforms (canvas px)
EYE_W = 0.62 * HW * 0.33
HIPS_SIGN = 1.0


ETOP = {s: ANC['EYETOP_' + s] for s in 'LR'}
EBOT = {s: ANC['EYEBOT_' + s] for s in 'LR'}
ELINE = {s: np.array(ANC['EYELINE_' + s], float) for s in 'LR'}
TLINE = {s: np.array(ANC['EYETOPLINE_' + s], float) for s in 'LR'}
KW = {0: 0.0, 0.4: 0.55, 1: 1.0}          # how open the eye white is
KL = {0: 0.4, 0.4: 0.8, 1: 1.0}           # how thick the lash stays


def lid_slide(side, c, Q):
    """every point of the lid drops by the same amount as the lid's edge in its column (a straight slide)"""
    o = c['ParamEye%sOpen' % side]
    x = Q[:, 0]
    top = eye_top_y(side, x)
    yc = eye_closed_y(side, x)
    Q[:, 1] += (1 - KW[o]) * (yc + 2 - top)
    return Q


def lidlow_slide(side, c, Q):
    """the lower lid rises straight up to the meeting line"""
    o = c['ParamEye%sOpen' % side]
    x = Q[:, 0]
    Q[:, 1] += (1 - KW[o]) * (eye_closed_y(side, x) - eye_bot_y(side, x))
    return Q


def eye_top_y(side, x):
    L = TLINE[side]
    return np.interp(x, L[:, 0], L[:, 1])


MEET = {s: np.array(ANC['EYEMEET_' + s], float) for s in 'LR'}


def eye_closed_y(side, x):
    # both lids meet on a straight line between the eye's corners
    (x0, y0), (x1, y1) = MEET[side]
    return y0 + (np.asarray(x, float) - x0) * (y1 - y0) / (x1 - x0)


def eye_bot_y(side, x):
    L = ELINE[side]
    return np.interp(x, L[:, 0], L[:, 1])


def eye_squash(side, c, Q, lash=False):
    """top-down blink: the eye white closes onto its lower outline; the upper lash rides the white's top edge"""
    o = c['ParamEye%sOpen' % side]
    yc = eye_closed_y(side, Q[:, 0])
    kw = KW[o]
    if not lash:
        Q[:, 1] = yc + (Q[:, 1] - yc) * kw
        return Q
    top = eye_top_y(side, Q[:, 0])
    edge = yc + (top - yc) * kw                  # where the white's top edge is now
    Q[:, 1] = edge + (Q[:, 1] - top) * KL[o]
    return Q


def eye_fn(side):
    return lambda c, P: eye_squash(side, c, P.copy())


def iris_fn(side):
    def f(c, P):
        Q = P.copy()
        Q[:, 0] += c['ParamEyeBallX'] * EYE_W * 0.16
        Q[:, 1] -= c['ParamEyeBallY'] * EYE_W * 0.07
        return eye_squash(side, c, Q)
    return f


def open_op(side):
    return lambda c: 0.0 if c['ParamEye%sOpen' % side] == 0 else 1.0


def closed_op(side):
    return lambda c: 1.0 if c['ParamEye%sOpen' % side] == 0 else 0.0


def brow_fn(side):
    ex = EYE[side][0]
    p = 'ParamBrow%sY' % side

    def f(c, P):
        b = c[p]
        Q = P.copy()
        inner = np.clip((FCX - P[:, 0]) / (EYE_W * 0.6) * (1 if side == 'L' else -1) + 0.0, -1.5, 1.5)
        inner = np.clip(((ex - P[:, 0]) if side == 'L' else (P[:, 0] - ex)) / (EYE_W * 0.6), -1.5, 1.5)
        Q[:, 1] -= b * EYE_W * (0.14 if b > 0 else 0.07)
        if b < 0:
            Q[:, 1] += -b * EYE_W * 0.035 * (inner + 0.3)
        else:
            Q[:, 1] -= b * EYE_W * 0.04 * (1 - inner ** 2)
        return Q
    return f


MW = LAYERS['lip_low']['w']
MLINE_Y = MOUTH[1]


def mouth_curve(c, x):
    f = c['ParamMouthForm']                    # the same lips bend: corners up for a smile, down for a frown
    s = np.clip((x - MOUTH[0]) / (MW / 2), -1.3, 1.3)
    return -f * MW * 0.06 * s ** 2 + f * MW * 0.02


def oo(c):
    return min(1.0, c['ParamMouthOpenY'] / 0.3)


def smile(c):
    return max(0.0, c['ParamMouthForm'])


OPEN_H = LAYERS['lip_low']['h'] * 1.05


def _s(x):
    return np.clip((x - MOUTH[0]) / (MW / 2), -1, 1)


def pinch(x):
    # how far the lips part along the mouth: fully in the middle, joined at the corners
    return np.clip(1 - (_s(x) / 0.85) ** 2, 0, 1) ** 0.8


def up_dy(c, x):
    return mouth_curve(c, x) - c['ParamMouthOpenY'] * OPEN_H * 0.24 * pinch(x) ** 1.4


def low_dy(c, x):
    return mouth_curve(c, x) + c['ParamMouthOpenY'] * OPEN_H * pinch(x)


def lipup_fn(c, P):
    Q = P.copy(); Q[:, 1] += up_dy(c, P[:, 0]); return Q


def liplow_fn(c, P):
    Q = P.copy(); Q[:, 1] += low_dy(c, P[:, 0]); return Q


CX_M = MOUTH[0]


def teeth_up_fn(c, P):                        # upper teeth are fixed to the skull: they ride the upper lip's centre, unbent
    Q = P.copy(); Q[:, 1] += float(up_dy(c, CX_M)); return Q


def teeth_low_fn(c, P):                       # lower teeth ride the jaw (the lower lip's centre), unbent
    Q = P.copy(); Q[:, 1] += float(low_dy(c, CX_M)); return Q


def tongue_fn(c, P):
    Q = P.copy(); Q[:, 1] += 0.85 * float(low_dy(c, CX_M)); return Q


def inner_fn(c, P):                           # the inside of the mouth drops half as far as the jaw
    Q = P.copy(); Q[:, 1] += 0.5 * float(low_dy(c, CX_M) + up_dy(c, CX_M)); return Q


MB_TOP, MB_H = ANC['MOUTH_BACK_TOP'], ANC['MOUTH_BACK_H']
MLINE = np.array(ANC['MOUTH_LINE'], float)


def mouth_line(x):
    return np.interp(x, MLINE[:, 0], MLINE[:, 1])


def mback_fn(c, P):
    """the opening spans exactly the gap between the lips: top edge on the upper lip, bottom edge on the lower lip"""
    x = P[:, 0]
    v = np.clip((P[:, 1] - MB_TOP) / MB_H, 0, 1)
    # pinched in at the corners, so it never shows past the ends of the lips
    t = pinch(x)
    mc = mouth_curve(c, x)
    top = mouth_line(x) + up_dy(c, x) - 3 * t
    bot = mouth_line(x) + low_dy(c, x) + 3 * t
    Q = P.copy(); Q[:, 1] = top + (bot - top) * v
    return Q


def tight_op(c):                    # one set of lips for everything: no swapped-in mouths, so nothing fades
    return 0.0


def grin_op(c):
    return 0.0


def grin_fn(c, P):
    f = smile(c)
    Q = P.copy()
    G = LAYERS['grin']
    gcx, gcy = G['x'] + G['w'] / 2, G['y'] + G['h'] / 2
    Q[:, 0] = gcx + (P[:, 0] - gcx) * (0.85 + 0.15 * f)
    Q[:, 1] = gcy + (P[:, 1] - gcy) * (0.7 + 0.3 * f)
    return Q


MP = ['ParamMouthOpenY', 'ParamMouthForm', 'ParamExpAngry']
INSIDE = ['mouth_back']
MESH_SPECS = {
    'mouth_back': dict(params=MP, fn=mback_fn),
    'mouth_inner': dict(params=MP, fn=inner_fn, masks=INSIDE),
    'tongue': dict(params=MP, fn=tongue_fn, masks=INSIDE),
    'teeth_low': dict(params=MP, fn=teeth_low_fn, masks=INSIDE),
    'teeth_up': dict(params=MP, fn=teeth_up_fn, masks=INSIDE),
    'lip_low': dict(params=MP, fn=liplow_fn),
    'lip_up': dict(params=MP, fn=lipup_fn),
    'grin': dict(params=MP, fn=lambda c, P: P, opf=grin_op),             # unused (kept so the editor still lists it)
    'lips_tight': dict(params=MP, fn=lambda c, P: P, opf=tight_op),
}


def shock_eye(side, c, Q):
    k = c['ParamExpShock']
    ex, ey = EYE[side]
    Q[:, 1] = ey + (Q[:, 1] - ey) * (1 + 0.18 * k)
    return Q


def iris_fn2(side):
    def f(c, P):
        Q = P.copy()
        ex, ey = EYE[side]
        k = c['ParamExpShock']
        cx = LAYERS['iris_' + side]['x'] + LAYERS['iris_' + side]['w'] / 2
        cy = LAYERS['iris_' + side]['y'] + LAYERS['iris_' + side]['h'] / 2
        Q[:, 0] = cx + (Q[:, 0] - cx) * (1 - 0.3 * k)
        Q[:, 1] = cy + (Q[:, 1] - cy) * (1 - 0.3 * k)
        Q[:, 0] += c['ParamEyeBallX'] * EYE_W * 0.16
        Q[:, 1] -= c['ParamEyeBallY'] * EYE_W * 0.07
        return eye_squash(side, c, shock_eye(side, c, Q))
    return f


for s in 'LR':
    eo = 'ParamEye%sOpen' % s
    # natural blink: the eyeball (white, iris, pupil) stays put; an eyelid of skin slides down over it and the lash
    # rides the lid's lower edge
    MESH_SPECS['eyewhite_' + s] = dict(params=['ParamExpShock'], fn=(lambda s: lambda c, P: shock_eye(s, c, P.copy()))(s))
    MESH_SPECS['iris_' + s] = dict(params=['ParamEyeBallX', 'ParamEyeBallY', 'ParamExpShock'], masks=['eyewhite_' + s],
                                   fn=(lambda s: lambda c, P: iris_move(s, c, P.copy()))(s))
    MESH_SPECS['lidskin_' + s] = dict(params=[eo, 'ParamExpShock'], fn=(lambda s: lambda c, P: lid_slide(s, c, shock_eye(s, c, P.copy())))(s))
    MESH_SPECS['lidlow_' + s] = dict(params=[eo, 'ParamExpShock'], fn=(lambda s: lambda c, P: lidlow_slide(s, c, shock_eye(s, c, P.copy())))(s))
    # the upper lash rides the lid edge down and flattens into the closed-eye arc
    MESH_SPECS['lash_' + s] = dict(params=[eo, 'ParamExpShock'], fn=(lambda s: lambda c, P: eye_squash(s, c, shock_eye(s, c, P.copy()), lash=True))(s))
    MESH_SPECS['brow_' + s] = dict(params=['ParamBrow%sY' % s], fn=brow_fn(s))


def iris_move(side, c, Q):
    I = LAYERS['iris_' + side]
    k = c['ParamExpShock']
    cx, cy = I['x'] + I['w'] / 2, I['y'] + I['h'] / 2
    Q[:, 0] = cx + (Q[:, 0] - cx) * (1 - 0.3 * k) + c['ParamEyeBallX'] * EYE_W * 0.16
    Q[:, 1] = cy + (Q[:, 1] - cy) * (1 - 0.3 * k) - c['ParamEyeBallY'] * EYE_W * 0.06
    return Q


GROUP_PARENT = {'head': 'Warp_Head', 'n_eyes': 'Warp_Face', 'n_brows': 'Warp_Face', 'n_mouth': 'Warp_Face'}


def parent_of(name):
    g = LAYERS[name]['group']
    if name in LEGS:
        return None
    if name in HIPS:
        return 'Warp_Hips'
    if name == 'neck':
        return 'Warp_Neck'
    if name.startswith(('arm_', 'shoulder_')):
        return 'Warp_Arm' + name[-1]
    if name.startswith(('forearm_', 'hand_')):
        return 'Warp_Forearm' + name[-1]
    if g == 'body':
        return 'Warp_Body'
    if name in EFFECTS_HEAD:
        return 'Warp_Head'
    return GROUP_PARENT[g]


def part_of(name):
    p = parent_of(name)
    if p in (None, 'Warp_BodyRot', 'Warp_Body', 'Warp_Neck', 'Warp_Hips') or (p or '').startswith(('Warp_Arm', 'Warp_Forearm')):
        return 'PartBody'
    if p in ('Warp_Head', 'Warp_HeadRot'):
        return 'PartHead'
    return 'PartFace'


def grid_n(name):
    l = LAYERS[name]
    big = max(l['w'], l['h'])
    if name in ('face', 'neck'):
        return 10
    if name == 'mouth_back':
        return 10
    if name.startswith(('eyewhite', 'iris', 'lash', 'lidskin', 'lidlow')):
        return 10
    if name.startswith(('mouth', 'lip', 'eye', 'iris', 'brow', 'lash', 'grin', 'teeth', 'tongue')):
        return int(np.clip(round(big / 60), 3, 7))
    return int(np.clip(round(big / 220), 2, 9))


PARTS = [('PartRoot', None, 'Crash Dummy Villain'), ('PartBody', 'PartRoot', 'Body'),
         ('PartHead', 'PartRoot', 'Head'), ('PartFace', 'PartHead', 'Face')]
NICE = {}


# ------------------------------------------------------------------ atlas
def bleed(im):
    a = np.asarray(im).astype(np.float32)
    alpha = a[:, :, 3:] / 255
    out = a.copy()
    filled = alpha[:, :, 0] > 0.99
    pre = Image.fromarray(np.uint8(np.clip(a[:, :, :3] * alpha, 0, 255)))
    al = Image.fromarray(np.uint8(alpha[:, :, 0] * 255))
    for r in (2, 4, 8):
        pb = np.asarray(pre.filter(ImageFilter.BoxBlur(r))).astype(np.float32)
        ab = np.asarray(al.filter(ImageFilter.BoxBlur(r))).astype(np.float32)[:, :, None] / 255
        col = np.where(ab > 1e-3, pb / np.maximum(ab, 1e-3), 0)
        need = (~filled) & (ab[:, :, 0] > 1e-3)
        out[need, :3] = out[need, :3] * alpha[need] + col[need] * (1 - alpha[need])
        filled |= need
    return Image.fromarray(np.uint8(np.clip(out, 0, 255)), 'RGBA')


def build_atlases():
    imgs = {n: Image.open(os.path.join(LAYER_DIR, n + '.png')).convert('RGBA') for n in ORDER}
    order = sorted(ORDER, key=lambda n: -imgs[n].height)
    pages = [[]]
    x = y = shelf = 0
    gap = 8
    place = {}
    for n in order:
        w, h = imgs[n].size
        assert w <= ATLAS and h <= ATLAS, n
        if x + w > ATLAS:
            x, y, shelf = 0, y + shelf + gap, 0
        if y + h > ATLAS:
            pages.append([])
            x = y = shelf = 0
        place[n] = (len(pages) - 1, x, y)
        pages[-1].append(n)
        x += w + gap
        shelf = max(shelf, h)
    atlases = []
    for pi, names in enumerate(pages):
        A = Image.new('RGBA', (ATLAS, ATLAS), (0, 0, 0, 0))
        for n in names:
            A.paste(imgs[n], place[n][1:])
        atlases.append(bleed(A))
    return imgs, place, atlases


def make_mesh(name, img, at, n):
    l = LAYERS[name]
    x0, y0, w, h = l['x'], l['y'], l['w'], l['h']
    alpha = np.asarray(img.getchannel('A'))
    xs = np.linspace(0, w, n + 1)
    ys = np.linspace(0, h, n + 1)
    verts, pts, tris = {}, [], []

    def vid(i, j):
        if (i, j) not in verts:
            verts[(i, j)] = len(pts)
            pts.append((xs[j], ys[i]))
        return verts[(i, j)]
    for i in range(n):
        for j in range(n):
            cell = alpha[max(int(ys[i]) - 2, 0):int(math.ceil(ys[i + 1])) + 2, max(int(xs[j]) - 2, 0):int(math.ceil(xs[j + 1])) + 2]
            if cell.size == 0 or cell.max() <= 2:
                continue
            a, b, c, d = vid(i, j), vid(i, j + 1), vid(i + 1, j), vid(i + 1, j + 1)
            tris += [(a, b, c), (b, d, c)]
    L = np.array(pts, float)
    _, ax, ay = at
    uv = np.stack([(L[:, 0] + ax) / ATLAS, (L[:, 1] + ay) / ATLAS], 1)
    P = L + np.array([x0, y0])
    return P, uv, np.array(tris, int)


# ------------------------------------------------------------------ assemble moc
def assemble(imgs, place):
    kpos = []

    def add_pos(arr):
        b = len(kpos)
        kpos.extend(np.asarray(arr, float).ravel().tolist())
        return b
    keys, pb_begin, pb_count = [], [], []
    for pid, *_ in PARAMS:
        pb_begin.append(len(keys))
        keys += KEYS[pid]
        pb_count.append(len(KEYS[pid]))
    kb_list = [()]

    def kb(params):
        t = tuple(PIDX[p] for p in params)
        if t not in kb_list:
            kb_list.append(t)
        return kb_list.index(t)
    part_ids = [p[0] for p in PARTS]
    pidx = {p: i for i, p in enumerate(part_ids)}
    D = dict(ids=[], kb=[], parentPart=[], parentDef=[], types=[], spec=[])
    W = dict(kb=[], kbeg=[], kcnt=[], vc=[], n=[])
    R = dict(kb=[], kbeg=[], kcnt=[])
    WK = dict(op=[], pos=[])
    RK = dict(op=[], ang=[], ox=[], oy=[], sc=[])
    didx = {d['id']: i for i, d in enumerate(DEFORMERS)}
    for d in DEFORMERS:
        k = kb(d['params'])
        D['ids'].append(d['id'])
        D['kb'].append(k)
        D['parentPart'].append(pidx['PartFace' if d['id'] in ('Warp_Face',) or d['id'].startswith(('Neutral', 'Exp')) else
                                    'PartHead' if 'Head' in d['id'] else 'PartBody'])
        D['parentDef'].append(didx[d['parent']] if d['parent'] else -1)
        cs = combos(d['params'])
        if d['type'] == 'warp':
            D['types'].append(0)
            D['spec'].append(len(W['kb']))
            W['kb'].append(k)
            W['kbeg'].append(len(WK['op']))
            W['kcnt'].append(len(cs))
            W['vc'].append((d['n'] + 1) ** 2)
            W['n'].append(d['n'])
            for c in cs:
                WK['op'].append(float(d['opf'](c)) if 'opf' in d else 1.0)
                WK['pos'].append(add_pos(to_parent_space(d['parent'], d['kf'](c))))
        else:
            D['types'].append(1)
            D['spec'].append(len(R['kb']))
            R['kb'].append(k)
            R['kbeg'].append(len(RK['op']))
            R['kcnt'].append(len(cs))
            for c in cs:
                r = d['kf'](c)
                RK['op'].append(1.0)
                RK['ang'].append(r['angle'])
                RK['ox'].append(float(r['origin'][0]))
                RK['oy'].append(float(r['origin'][1]))
                RK['sc'].append(r['scale'])
    AM = {k: [] for k in ('ids', 'kb', 'kbeg', 'kcnt', 'part', 'pdef', 'vc', 'uvb', 'pib', 'pic', 'mb', 'mc', 'tex')}
    AK = dict(op=[], do=[], pos=[])
    uvs, pidxs, masks = [], [], []
    mid = {n: i for i, n in enumerate(ORDER)}
    stats = dict(verts=0, tris=0)
    for i, name in enumerate(ORDER):
        P, uv, tris = make_mesh(name, imgs[name], place[name], grid_n(name))
        spec = MESH_SPECS.get(name, {})
        params = spec.get('params', [])
        fn = spec.get('fn', lambda c, P: P)
        cs = combos(params)
        par = parent_of(name)
        AM['ids'].append(name)
        AM['kb'].append(kb(params))
        AM['kbeg'].append(len(AK['op']))
        AM['kcnt'].append(len(cs))
        AM['part'].append(pidx[part_of(name)])
        AM['pdef'].append(didx[par] if par else -1)
        AM['vc'].append(len(P))
        AM['uvb'].append(len(uvs))
        uvs.extend(uv.ravel().tolist())
        AM['pib'].append(len(pidxs))
        pidxs.extend(tris.ravel().tolist())
        AM['pic'].append(tris.size)
        ms = spec.get('masks', [])
        AM['mb'].append(len(masks))
        AM['mc'].append(len(ms))
        masks.extend(mid[x] for x in ms)
        AM['tex'].append(place[name][0])
        for c in cs:
            AK['pos'].append(add_pos(to_parent_space(par, fn(c, P.copy()))))
            AK['op'].append(float(spec['opf'](c)) if 'opf' in spec else 1.0)
            AK['do'].append(float(200 + 10 * i))
        stats['verts'] += len(P)
        stats['tris'] += len(tris)
    kbi, kbb, kbc = [], [], []
    for t in kb_list:
        kbb.append(len(kbi))
        kbc.append(len(t))
        kbi.extend(t)
    np_, nm = len(PARAMS), len(ORDER)
    counts = dict(parts=len(PARTS), deformers=len(DEFORMERS), warpDeformers=len(W['kb']), rotationDeformers=len(R['kb']),
                  artMeshes=nm, parameters=np_, partKeyforms=len(PARTS), warpDeformerKeyforms=len(WK['op']),
                  rotationDeformerKeyforms=len(RK['op']), artMeshKeyforms=len(AK['op']), keyformPositions=len(kpos),
                  keyformBindingIndices=len(kbi), keyformBindings=len(kb_list), parameterBindings=np_, keys=len(keys),
                  uvs=len(uvs), positionIndices=len(pidxs), drawableMasks=len(masks), drawOrderGroups=1,
                  drawOrderGroupObjects=nm)
    assert len(pidxs) < 65536 * 3 and max(AM['vc']) < 65536
    m = {
        'version': 1, 'counts': counts,
        'canvas': dict(ppu=PPU, originX=ORIGIN[0], originY=ORIGIN[1], width=float(CW), height=float(CH), flags=0),
        'parts.ids': part_ids, 'parts.keyformBindingSourcesIndices': [0] * len(PARTS),
        'parts.keyformSourcesBeginIndices': list(range(len(PARTS))), 'parts.keyformSourcesCounts': [1] * len(PARTS),
        'parts.isVisible': [1] * len(PARTS), 'parts.isEnabled': [1] * len(PARTS),
        'parts.parentPartIndices': [pidx[p[1]] if p[1] else -1 for p in PARTS],
        'deformers.ids': D['ids'], 'deformers.keyformBindingSourcesIndices': D['kb'],
        'deformers.isVisible': [1] * len(DEFORMERS), 'deformers.isEnabled': [1] * len(DEFORMERS),
        'deformers.parentPartIndices': D['parentPart'], 'deformers.parentDeformerIndices': D['parentDef'],
        'deformers.types': D['types'], 'deformers.specificSourcesIndices': D['spec'],
        'warpDeformers.keyformBindingSourcesIndices': W['kb'], 'warpDeformers.keyformSourcesBeginIndices': W['kbeg'],
        'warpDeformers.keyformSourcesCounts': W['kcnt'], 'warpDeformers.vertexCounts': W['vc'],
        'warpDeformers.rows': W['n'], 'warpDeformers.columns': W['n'],
        'rotationDeformers.keyformBindingSourcesIndices': R['kb'], 'rotationDeformers.keyformSourcesBeginIndices': R['kbeg'],
        'rotationDeformers.keyformSourcesCounts': R['kcnt'], 'rotationDeformers.baseAngles': [0.0] * len(R['kb']),
        'artMeshes.ids': AM['ids'], 'artMeshes.keyformBindingSourcesIndices': AM['kb'],
        'artMeshes.keyformSourcesBeginIndices': AM['kbeg'], 'artMeshes.keyformSourcesCounts': AM['kcnt'],
        'artMeshes.isVisible': [1] * nm, 'artMeshes.isEnabled': [1] * nm,
        'artMeshes.parentPartIndices': AM['part'], 'artMeshes.parentDeformerIndices': AM['pdef'],
        'artMeshes.textureNos': AM['tex'], 'artMeshes.drawableFlags': [4] * nm,
        'artMeshes.vertexCounts': AM['vc'], 'artMeshes.uvSourcesBeginIndices': AM['uvb'],
        'artMeshes.positionIndexSourcesBeginIndices': AM['pib'], 'artMeshes.positionIndexSourcesCounts': AM['pic'],
        'artMeshes.drawableMaskSourcesBeginIndices': AM['mb'], 'artMeshes.drawableMaskSourcesCounts': AM['mc'],
        'parameters.ids': [p[0] for p in PARAMS], 'parameters.maxValues': [p[3] for p in PARAMS],
        'parameters.minValues': [p[1] for p in PARAMS], 'parameters.defaultValues': [p[2] for p in PARAMS],
        'parameters.isRepeat': [0] * np_, 'parameters.decimalPlaces': [1] * np_,
        'parameters.parameterBindingSourcesBeginIndices': list(range(np_)),
        'parameters.parameterBindingSourcesCounts': [1] * np_,
        'partKeyforms.drawOrders': [500.0] * len(PARTS),
        'warpDeformerKeyforms.opacities': WK['op'], 'warpDeformerKeyforms.keyformPositionSourcesBeginIndices': WK['pos'],
        'rotationDeformerKeyforms.opacities': RK['op'], 'rotationDeformerKeyforms.angles': RK['ang'],
        'rotationDeformerKeyforms.originX': RK['ox'], 'rotationDeformerKeyforms.originY': RK['oy'],
        'rotationDeformerKeyforms.scales': RK['sc'],
        'rotationDeformerKeyforms.isReflectX': [0] * len(RK['op']), 'rotationDeformerKeyforms.isReflectY': [0] * len(RK['op']),
        'artMeshKeyforms.opacities': AK['op'], 'artMeshKeyforms.drawOrders': AK['do'],
        'artMeshKeyforms.keyformPositionSourcesBeginIndices': AK['pos'],
        'keyformPositions.xys': kpos, 'keyformBindingIndices.indices': kbi,
        'keyformBindings.parameterBindingIndexSourcesBeginIndices': kbb,
        'keyformBindings.parameterBindingIndexSourcesCounts': kbc,
        'parameterBindings.keysSourcesBeginIndices': pb_begin, 'parameterBindings.keysSourcesCounts': pb_count,
        'keys.values': keys, 'uvs.xys': uvs, 'positionIndices.indices': pidxs,
        'drawableMasks.artMeshSourcesIndices': masks,
        'drawOrderGroups.objectSourcesBeginIndices': [0], 'drawOrderGroups.objectSourcesCounts': [nm],
        'drawOrderGroups.objectSourcesTotalCounts': [nm],
        'drawOrderGroups.maximumDrawOrders': [int(max(AK['do']))], 'drawOrderGroups.minimumDrawOrders': [int(min(AK['do']))],
        'drawOrderGroupObjects.types': [0] * nm, 'drawOrderGroupObjects.indices': list(range(nm)),
        'drawOrderGroupObjects.selfIndices': [-1] * nm,
    }
    return m, stats


def write_json(path, obj):
    with open(path, 'w') as f:
        json.dump(obj, f, indent='\t', ensure_ascii=False)


EXPRESSIONS = {
    'Angry': [('ParamExpAngry', 1, 'Overwrite'), ('ParamBrowLY', -1, 'Overwrite'), ('ParamBrowRY', -1, 'Overwrite'),
              ('ParamEyeLOpen', 0.8, 'Multiply'), ('ParamEyeROpen', 0.8, 'Multiply'), ('ParamMouthForm', -0.6, 'Overwrite')],
    'Shocked': [('ParamExpShock', 1, 'Overwrite'), ('ParamBrowLY', 1, 'Overwrite'), ('ParamBrowRY', 1, 'Overwrite'),
                ('ParamMouthOpenY', 0.5, 'Add')],
    'SmugWink': [('ParamEyeLOpen', 0, 'Multiply'), ('ParamMouthForm', 1, 'Overwrite'), ('ParamBrowRY', 0.6, 'Overwrite'),
                 ('ParamBrowLY', -0.5, 'Overwrite')],
}


def physics():
    """Arms hang like two-link pendulums: body sway swings the upper arm, the forearm lags behind."""
    def arm(i, side, reflect):
        return {
            'Id': 'PhysicsSetting%d' % i,
            'Input': [
                {'Source': {'Target': 'Parameter', 'Id': 'ParamBodyAngleX'}, 'Weight': 60, 'Type': 'X', 'Reflect': False},
                {'Source': {'Target': 'Parameter', 'Id': 'ParamBodyAngleZ'}, 'Weight': 40, 'Type': 'Angle', 'Reflect': False},
                {'Source': {'Target': 'Parameter', 'Id': 'ParamAngleX'}, 'Weight': 15, 'Type': 'X', 'Reflect': False},
            ],
            'Output': [
                {'Destination': {'Target': 'Parameter', 'Id': 'ParamArm%sA' % side}, 'VertexIndex': 1, 'Scale': 14 * 0.5 / 3.0, 'Weight': 100, 'Type': 'Angle', 'Reflect': reflect},
                {'Destination': {'Target': 'Parameter', 'Id': 'ParamArm%sB' % side}, 'VertexIndex': 2, 'Scale': 18 * 0.7 / 4.0, 'Weight': 100, 'Type': 'Angle', 'Reflect': reflect},
            ],
            'Vertices': [
                {'Position': {'X': 0, 'Y': 0}, 'Mobility': 1, 'Delay': 1, 'Acceleration': 1, 'Radius': 0},
                {'Position': {'X': 0, 'Y': 9}, 'Mobility': 0.93, 'Delay': 0.7, 'Acceleration': 1.2, 'Radius': 9},
                {'Position': {'X': 0, 'Y': 16}, 'Mobility': 0.9, 'Delay': 0.75, 'Acceleration': 1.4, 'Radius': 7},
            ],
            'Normalization': {'Position': {'Minimum': -10, 'Default': 0, 'Maximum': 10},
                              'Angle': {'Minimum': -10, 'Default': 0, 'Maximum': 10}},
        }
    settings = [arm(1, 'R', False), arm(2, 'L', True)]
    return {
        'Version': 3,
        'Meta': {'PhysicsSettingCount': len(settings),
                 'TotalInputCount': sum(len(x['Input']) for x in settings),
                 'TotalOutputCount': sum(len(x['Output']) for x in settings),
                 'VertexCount': sum(len(x['Vertices']) for x in settings),
                 'Fps': 60,
                 'EffectiveForces': {'Gravity': {'X': 0, 'Y': -1}, 'Wind': {'X': 0, 'Y': 0}},
                 'PhysicsDictionary': [{'Id': 'PhysicsSetting1', 'Name': 'Arm R'}, {'Id': 'PhysicsSetting2', 'Name': 'Arm L'}]},
        'PhysicsSettings': settings,
    }


def main():
    os.makedirs(OUT, exist_ok=True)
    imgs, place, atlases = build_atlases()
    texdir = os.path.join(OUT, NAME + '.4096')
    os.makedirs(texdir, exist_ok=True)
    texs = []
    for i, A in enumerate(atlases):
        A.save(os.path.join(texdir, 'texture_%02d.png' % i), optimize=True)
        texs.append(NAME + '.4096/texture_%02d.png' % i)
    moc, stats = assemble(imgs, place)
    size = M.write(moc, os.path.join(OUT, NAME + '.moc3'))
    write_json(os.path.join(OUT, NAME + '.model3.json'), {
        'Version': 3,
        'FileReferences': {'Moc': NAME + '.moc3', 'Textures': texs, 'DisplayInfo': NAME + '.cdi3.json',
                           'Physics': NAME + '.physics3.json',
                           'Expressions': [{'Name': n, 'File': 'expressions/%s.exp3.json' % n} for n in EXPRESSIONS]},
        'Groups': [{'Target': 'Parameter', 'Name': 'EyeBlink', 'Ids': ['ParamEyeLOpen', 'ParamEyeROpen']},
                   {'Target': 'Parameter', 'Name': 'LipSync', 'Ids': ['ParamMouthOpenY']}],
        'HitAreas': [{'Id': 'face', 'Name': 'Head'}, {'Id': 'chest', 'Name': 'Body'}],
    })
    write_json(os.path.join(OUT, NAME + '.cdi3.json'), {
        'Version': 3,
        'Parameters': [{'Id': p[0], 'GroupId': '', 'Name': p[4]} for p in PARAMS],
        'ParameterGroups': [], 'Parts': [{'Id': p[0], 'Name': p[2]} for p in PARTS],
    })
    write_json(os.path.join(OUT, NAME + '.physics3.json'), physics())
    os.makedirs(os.path.join(OUT, 'expressions'), exist_ok=True)
    for n, vals in EXPRESSIONS.items():
        write_json(os.path.join(OUT, 'expressions', n + '.exp3.json'), {
            'Type': 'Live2D Expression', 'FadeInTime': 0.25, 'FadeOutTime': 0.25,
            'Parameters': [{'Id': i, 'Value': v, 'Blend': b} for i, v, b in vals]})
    print(json.dumps(dict(file_size=size, textures=len(atlases), **stats, counts=moc['counts'])))


if __name__ == '__main__':
    main()
