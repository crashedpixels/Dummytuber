#!/usr/bin/env python3
"""
DummyTuber Kinect body tracker (helper program started by the DummyTuber app).

Reads the body skeleton from an Xbox Kinect and prints one JSON line per frame on stdout:
    {"joints": {"head": [x, y, z, conf], "shoulderL": [...], ...}, "backend": "nite"}
Coordinates are the sensor's own, in metres, y up. conf is 1 (tracked), 0.5 (inferred) or 0.
Status and errors are JSON lines too: {"status": "..."} / {"error": "...", "hint": "..."}.

Backends (--backend auto is nite):
    nite  Kinect v1 or v2 through OpenNI2 + NiTE2: the `primesense` module
    demo  no Kinect: a moving test skeleton, to check the connection to DummyTuber

Standalone use:
    python3 kinect_tracker.py --backend demo
"""
from __future__ import annotations

import argparse
import json
import math
import os
import signal
import sys
import time

JOINTS = ('head', 'neck', 'spine', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'wristL', 'wristR', 'hipL', 'hipR')


def out(obj):
    sys.stdout.write(json.dumps(obj, separators=(',', ':')) + '\n')
    sys.stdout.flush()


class BackendUnavailable(Exception):
    def __init__(self, msg, hint=''):
        super().__init__(msg)
        self.hint = hint


def nearest(bodies):
    """bodies: list of joint dicts; the tracked person closest to the sensor wins"""
    best, bz = None, 1e9
    for j in bodies:
        s = j.get('spine') or j.get('neck')
        if s and s[3] > 0 and s[2] < bz:
            best, bz = j, s[2]
    return best


# ------------------------------------------------------------------ OpenNI2 + NiTE2 (Kinect v1 via libfreenect, v2 via libfreenect2)
def run_nite(args, stop):
    try:
        from primesense import openni2, nite2
    except ImportError:
        raise BackendUnavailable('The primesense Python module is not installed.',
                                 'pip install primesense, plus OpenNI2, NiTE2 and the Kinect driver for OpenNI2 '
                                 '(libfreenect built with OpenNI2 support for v1, libfreenect2 with OpenNI2 for v2).')
    onp = args.openni_path or os.environ.get('OPENNI2_REDIST64') or os.environ.get('OPENNI2_REDIST')
    nip = args.nite_path or os.environ.get('NITE2_REDIST64') or os.environ.get('NITE2_REDIST')
    try:
        openni2.initialize(onp) if onp else openni2.initialize()
        if nip:
            os.chdir(nip)        # NiTE2 looks for its NiTE.ini and data folder in the working directory
        nite2.initialize(nip) if nip else nite2.initialize()
    except Exception as e:
        raise BackendUnavailable('OpenNI2/NiTE2 could not start (%s).' % e,
                                 'Point DummyTuber at the folders holding the OpenNI2 and NiTE2 libraries '
                                 '(OPENNI2_REDIST / NITE2_REDIST, or --openni-path / --nite-path).')
    try:
        dev = openni2.Device.open_any()
    except Exception as e:
        raise BackendUnavailable('No depth camera found through OpenNI2 (%s).' % e,
                                 'Check the Kinect is powered and that the freenect OpenNI2 driver is in OpenNI2\'s Drivers folder.')
    tracker = nite2.UserTracker(dev)
    JT = nite2.JointType
    idx = dict(spine=JT.NITE_JOINT_TORSO, neck=JT.NITE_JOINT_NECK, head=JT.NITE_JOINT_HEAD,
               shoulderL=JT.NITE_JOINT_LEFT_SHOULDER, elbowL=JT.NITE_JOINT_LEFT_ELBOW, wristL=JT.NITE_JOINT_LEFT_HAND,
               shoulderR=JT.NITE_JOINT_RIGHT_SHOULDER, elbowR=JT.NITE_JOINT_RIGHT_ELBOW, wristR=JT.NITE_JOINT_RIGHT_HAND,
               hipL=JT.NITE_JOINT_LEFT_HIP, hipR=JT.NITE_JOINT_RIGHT_HIP)
    out({'status': 'OpenNI2/NiTE2 running (%s)' % dev.get_device_info().name.decode(errors='ignore'), 'backend': 'nite'})
    try:
        while not stop[0]:
            frame = tracker.read_frame()
            bodies = []
            for u in frame.users:
                if u.is_new():
                    tracker.start_skeleton_tracking(u.id)
                if u.skeleton.state != nite2.SkeletonState.NITE_SKELETON_TRACKED:
                    continue
                j = {}
                for name, t in idx.items():
                    jt = u.skeleton.joints[t]
                    p = jt.position
                    j[name] = [p.x / 1000.0, p.y / 1000.0, p.z / 1000.0, float(jt.positionConfidence)]
                bodies.append(j)
            b = nearest(bodies)
            out({'joints': b, 'backend': 'nite'})
    finally:
        nite2.unload()
        openni2.unload()


# ------------------------------------------------------------------ demo
def run_demo(args, stop):
    """A seated person facing the sensor (SDK convention: +x is the sensor's left, i.e. the person's right),
    waving one arm and swaying a little."""
    out({'status': 'Demo skeleton running (no Kinect)', 'backend': 'demo'})
    t0 = time.time()
    while not stop[0]:
        t = time.time() - t0
        sway = 0.04 * math.sin(t * 0.7)
        z = 1.8
        sh = 0.19
        j = {'spine': [sway * 0.5, 0.05, z, 1], 'neck': [sway, 0.35, z, 1], 'head': [sway, 0.55, z - 0.02, 1],
             'shoulderR': [sway + sh, 0.30, z, 1], 'shoulderL': [sway - sh, 0.30, z, 1],
             'hipR': [0.10, -0.25, z, 1], 'hipL': [-0.10, -0.25, z, 1]}
        # person's right arm hangs, left arm waves within the model's arm range: upper arm out 5..35 deg, forearm 15..55 deg
        j['elbowR'] = [sway + sh + 0.03, 0.02, z, 1]
        j['wristR'] = [sway + sh + 0.05, -0.22, z - 0.05, 1]
        a = math.radians(20 + 15 * math.sin(t * 1.6))
        ex, ey = sway - sh - 0.28 * math.sin(a), 0.30 - 0.28 * math.cos(a)
        b = a + math.radians(35 + 20 * math.sin(t * 3.2))
        j['elbowL'] = [ex, ey, z, 1]
        j['wristL'] = [ex - 0.25 * math.sin(b), ey - 0.25 * math.cos(b), z, 1]
        out({'joints': j, 'hands': {'L': 'closed' if math.sin(t * 1.1) > 0 else 'open', 'R': 'open'}, 'backend': 'demo'})
        time.sleep(1.0 / args.fps)


BACKENDS = {'nite': run_nite, 'demo': run_demo}


def main():
    ap = argparse.ArgumentParser(description='Kinect body tracking for DummyTuber')
    ap.add_argument('--backend', default='auto', choices=['auto'] + list(BACKENDS))
    ap.add_argument('--openni-path', default='', help='folder with the OpenNI2 library (nite backend)')
    ap.add_argument('--nite-path', default='', help='folder with the NiTE2 library and its data folder (nite backend)')
    ap.add_argument('--fps', type=float, default=30.0, help='demo frame rate')
    args = ap.parse_args()

    stop = [False]

    def _stop(*_):
        stop[0] = True
    signal.signal(signal.SIGTERM, _stop)
    signal.signal(signal.SIGINT, _stop)

    name = 'nite' if args.backend == 'auto' else args.backend
    try:
        BACKENDS[name](args, stop)
        return 0
    except BackendUnavailable as e:
        out({'error': str(e), 'hint': e.hint})
    except (BrokenPipeError, KeyboardInterrupt):
        return 0
    except Exception as e:  # a backend that started and then failed
        out({'error': '%s stopped: %s' % (name, e), 'backend': name})
        return 1
    return 2


if __name__ == '__main__':
    sys.exit(main())
