# Xbox Kinect in DummyTuber

Kinect tracking uses a small Python helper that ships inside DummyTuber (`tools/`). You need Python 3 installed.
If DummyTuber can't find the right Python, type its full path into the **Python** field
(for example a virtual environment's `.../venv/bin/python`).

## Body tracking (Tracking > Xbox Kinect)

Pick a **Sensor** and press **Start**. **Demo skeleton** needs no Kinect and checks the whole connection.

A Kinect v1 (Xbox 360) or v2 (Xbox One) needs OpenNI2, NiTE2, the Kinect driver for OpenNI2 (libfreenect for v1,
libfreenect2 for v2), and `pip install primesense`. NiTE2 is no longer maintained, so it can take some work to install.

The simpler route is the Kinect's camera: a Kinect v1 shows up as a normal webcam on Linux, so the
webcam body tracking already works with it.

- Both Kinects need their own power adapter, and the Xbox One Kinect also needs a USB 3 port.
- If the arms come out mirrored, tick **Swap left/right** (some NiTE setups label sides the other way).
- Sit or stand 1.5 to 3 m from the sensor. Press **Center** once you're in your normal pose.
- Kinect gives the body (arms, lean, turn). The face still comes from the webcam or the phone app. Pick each under "Face" / "Body".
