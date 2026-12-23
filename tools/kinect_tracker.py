#!/usr/bin/env python3
"""
DummyTuber Kinect body tracker (helper program started by the DummyTuber app).

Reads the body skeleton from an Xbox Kinect and prints one JSON line per frame on stdout:
    {"joints": {"head": [x, y, z, conf], "shoulderL": [...], ...}, "backend": "k1"}
Coordinates are the sensor's own, in metres, y up. conf is 1 (tracked), 0.5 (inferred) or 0.
Status and errors are JSON lines too: {"status": "..."} / {"error": "...", "hint": "..."}.

Backends (--backend auto tries them in this order):
    k2    Kinect v2 (Xbox One) on Windows: Kinect for Windows SDK 2.0 + the PyKinect2 module
    k1    Kinect v1 (Xbox 360) on Windows: Kinect for Windows SDK 1.8 (Kinect10.dll), no Python modules needed
    nite  Kinect v1 or v2 through OpenNI2 + NiTE2 (Linux, Windows, macOS): the `primesense` module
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


# ------------------------------------------------------------------ Kinect v1, Windows (SDK 1.8, Kinect10.dll via ctypes)
def run_k1(args, stop):
    if os.name != 'nt':
        raise BackendUnavailable('The Kinect v1 SDK is Windows-only.')
    import ctypes
    from ctypes import Structure, c_float, c_int, c_int64, c_uint32, byref
    try:
        dll = ctypes.WinDLL('Kinect10.dll')
    except OSError:
        raise BackendUnavailable('Kinect10.dll not found.',
                                 'Install the Kinect for Windows SDK 1.8 (or Runtime 1.8) from Microsoft, plug in the Kinect v1 '
                                 'with its power adapter, then try again.')

    class Vector4(Structure):
        _fields_ = [('x', c_float), ('y', c_float), ('z', c_float), ('w', c_float)]

    class SkeletonData(Structure):
        _fields_ = [('eTrackingState', c_int), ('dwTrackingID', c_uint32), ('dwEnrollmentIndex', c_uint32),
                    ('dwUserIndex', c_uint32), ('Position', Vector4), ('SkeletonPositions', Vector4 * 20),
                    ('eSkeletonPositionTrackingState', c_int * 20), ('dwQualityFlags', c_uint32)]

    class SkeletonFrame(Structure):
        _fields_ = [('liTimeStamp', c_int64), ('dwFrameNumber', c_uint32), ('dwFlags', c_uint32),
                    ('vFloorClipPlane', Vector4), ('vNormalToGravity', Vector4), ('SkeletonData', SkeletonData * 6)]

    NUI_INITIALIZE_FLAG_USES_SKELETON = 0x00000008
    NUI_SKELETON_TRACKING_FLAG_ENABLE_SEATED_SUPPORT = 0x00000004
    NUI_SKELETON_TRACKED = 2
    dll.NuiInitialize.restype = c_int
    dll.NuiSkeletonTrackingEnable.restype = c_int
    dll.NuiSkeletonGetNextFrame.restype = c_int
    dll.NuiTransformSmooth.restype = c_int
    hr = dll.NuiInitialize(NUI_INITIALIZE_FLAG_USES_SKELETON)
    if hr != 0:
        raise BackendUnavailable('No Kinect v1 found (NuiInitialize failed, 0x%08x).' % (hr & 0xffffffff),
                                 'Check the Kinect has its power adapter plugged in and shows up in Device Manager as "Kinect for Windows".')
    try:
        flags = NUI_SKELETON_TRACKING_FLAG_ENABLE_SEATED_SUPPORT if args.seated else 0
        dll.NuiSkeletonTrackingEnable(None, flags)
        out({'status': 'Kinect v1 running (%s mode)' % ('seated' if args.seated else 'standing'), 'backend': 'k1'})
        # SDK 1.x joint order
        idx = dict(spine=1, neck=2, head=3, shoulderL=4, elbowL=5, wristL=6, shoulderR=8, elbowR=9, wristR=10, hipL=12, hipR=16)
        frame = SkeletonFrame()
        while not stop[0]:
            if dll.NuiSkeletonGetNextFrame(100, byref(frame)) != 0:
                continue
            dll.NuiTransformSmooth(byref(frame), None)
            bodies = []
            for sd in frame.SkeletonData:
                if sd.eTrackingState != NUI_SKELETON_TRACKED:
                    continue
                j = {}
                for name, i in idx.items():
                    p, st = sd.SkeletonPositions[i], sd.eSkeletonPositionTrackingState[i]
                    j[name] = [p.x, p.y, p.z, 1.0 if st == 2 else 0.5 if st == 1 else 0.0]
                bodies.append(j)
            b = nearest(bodies)
            out({'joints': b, 'backend': 'k1'} if b else {'joints': None, 'backend': 'k1'})
    finally:
        dll.NuiShutdown()


# ------------------------------------------------------------------ Kinect v2, Windows (SDK 2.0 + PyKinect2)
def run_k2(args, stop):
    if os.name != 'nt':
        raise BackendUnavailable('The Kinect v2 SDK is Windows-only.')
    try:
        from pykinect2 import PyKinectV2, PyKinectRuntime
    except Exception as e:  # ImportError, or PyKinect2's own errors on mismatched comtypes
        raise BackendUnavailable('PyKinect2 is not usable (%s).' % e,
                                 'Install the Kinect for Windows SDK 2.0, then in a terminal: '
                                 'pip install comtypes==1.1.7 numpy  and  pip install git+https://github.com/Kinect/PyKinect2')
    try:
        k = PyKinectRuntime.PyKinectRuntime(PyKinectV2.FrameSourceTypes_Body)
    except Exception as e:
        raise BackendUnavailable('Could not open the Kinect v2 (%s).' % e,
                                 'Check the Kinect v2 adapter is powered and plugged into a USB 3 port, and that the '
                                 '"Kinect Configuration Verifier" from the SDK passes.')
    J = PyKinectV2
    idx = dict(spine=J.JointType_SpineMid, neck=J.JointType_SpineShoulder, head=J.JointType_Head,
               shoulderL=J.JointType_ShoulderLeft, elbowL=J.JointType_ElbowLeft, wristL=J.JointType_WristLeft,
               shoulderR=J.JointType_ShoulderRight, elbowR=J.JointType_ElbowRight, wristR=J.JointType_WristRight,
               hipL=J.JointType_HipLeft, hipR=J.JointType_HipRight)
    out({'status': 'Kinect v2 running', 'backend': 'k2'})
    try:
        last = time.time()
        while not stop[0]:
            if not k.has_new_body_frame():
                time.sleep(0.005)
                if time.time() - last > 3:
                    out({'status': 'Kinect v2 open, waiting for frames (is the sensor light on?)', 'backend': 'k2'})
                    last = time.time()
                continue
            last = time.time()
            frame = k.get_last_body_frame()
            bodies = []
            if frame is not None:
                for i in range(k.max_body_count):
                    body = frame.bodies[i]
                    if not body.is_tracked:
                        continue
                    j = {}
                    for name, t in idx.items():
                        jt = body.joints[t]
                        st = jt.TrackingState
                        j[name] = [jt.Position.x, jt.Position.y, jt.Position.z, 1.0 if st == 2 else 0.5 if st == 1 else 0.0]
                    # hand state: 2 open, 3 closed, 4 lasso (anything else: unknown)
                    j['_hands'] = {'L': {2: 'open', 3: 'closed', 4: 'lasso'}.get(body.hand_left_state),
                                   'R': {2: 'open', 3: 'closed', 4: 'lasso'}.get(body.hand_right_state)}
                    bodies.append(j)
            b = nearest(bodies)
            hands = b.pop('_hands', None) if b else None
            out({'joints': b, 'hands': hands, 'backend': 'k2'} if hands else {'joints': b, 'backend': 'k2'})
    finally:
        k.close()


# ------------------------------------------------------------------ OpenNI2 + NiTE2 (any OS; Kinect v1 via libfreenect, v2 via libfreenect2)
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


BACKENDS = {'k2': run_k2, 'k1': run_k1, 'nite': run_nite, 'demo': run_demo}


def main():
    ap = argparse.ArgumentParser(description='Kinect body tracking for DummyTuber')
    ap.add_argument('--backend', default='auto', choices=['auto'] + list(BACKENDS))
    ap.add_argument('--seated', action='store_true', help='Kinect v1: seated mode (upper body only, best at a desk)')
    ap.add_argument('--openni-path', default='', help='folder with the OpenNI2 library (nite backend)')
    ap.add_argument('--nite-path', default='', help='folder with the NiTE2 library and its data folder (nite backend)')
    ap.add_argument('--fps', type=float, default=30.0, help='demo frame rate')
    args = ap.parse_args()

    stop = [False]

    def _stop(*_):
        stop[0] = True
    signal.signal(signal.SIGTERM, _stop)
    signal.signal(signal.SIGINT, _stop)

    order = [args.backend] if args.backend != 'auto' else (['k2', 'k1', 'nite'] if os.name == 'nt' else ['nite'])
    failures = []
    for name in order:
        try:
            BACKENDS[name](args, stop)
            return 0
        except BackendUnavailable as e:
            failures.append({'backend': name, 'error': str(e), 'hint': e.hint})
        except (BrokenPipeError, KeyboardInterrupt):
            return 0
        except Exception as e:  # a backend that started and then failed
            out({'error': '%s stopped: %s' % (name, e), 'backend': name})
            return 1
    out({'error': ' / '.join(f['error'] for f in failures), 'hint': ' '.join(f['hint'] for f in failures if f['hint']),
         'tried': failures})
    return 2


if __name__ == '__main__':
    sys.exit(main())
