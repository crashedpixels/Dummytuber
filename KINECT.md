# Xbox Kinect in DummyTuber 1.0.13

Kinect tracking uses a small Python helper that ships inside DummyTuber (`tools/`). You need Python 3 installed.
If DummyTuber can't find the right Python, type its full path into the **Python** field
(for example a virtual environment's `.../venv/bin/python`).

## Xbox Kinect body tracking (Tracking panel > Xbox Kinect)

Pick a **Sensor** and press **Start**. **Auto** tries every option that fits your computer.
**Demo skeleton** needs no Kinect and checks the whole connection.

| Sensor | Computer | What to install |
|---|---|---|
| Kinect v2 (Xbox One) | Windows | Kinect for Windows SDK 2.0, then `pip install comtypes==1.1.7 numpy` and `pip install git+https://github.com/Kinect/PyKinect2` |
| Kinect v1 (Xbox 360) | Windows | Kinect for Windows SDK 1.8 (or Runtime 1.8). No Python modules needed. |
| Either, through OpenNI2 + NiTE2 | Linux (also Windows, macOS) | OpenNI2, NiTE2, the Kinect driver for OpenNI2 (libfreenect for v1, libfreenect2 for v2), and `pip install primesense` |

- Both Kinects need their own power adapter (the Xbox One Kinect also needs the Kinect Adapter for Windows and a USB 3 port).
- **Seated (v1)** tracks the upper body only, which works best at a desk.
- If the arms come out mirrored, tick **Swap left/right** (some NiTE setups label sides the other way).
- Sit or stand 1.5 to 3 m from the sensor. Press **Re-centre** once you're in your normal pose.
- Kinect gives the body (arms, lean, turn). The face still comes from the webcam or the phone app. Pick each under "Face from" / "Body from".

Skeleton tracking comes from Microsoft's SDKs, which are Windows-only. On Linux the only skeleton option is
OpenNI2 + NiTE2. NiTE2 is no longer maintained, so it can take some work to install.
The simpler Linux route is the Kinect's camera: a Kinect v1 shows up as a normal webcam on Linux, so the
webcam body tracking already works with it.
