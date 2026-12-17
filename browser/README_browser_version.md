# DummyTuber

A small, self-contained VTuber app made for the CrashDummyVillain model. It runs in your web browser, works offline, and needs no install apart from Python (used only to run a tiny local web server).

## Start it

- **Windows:** double-click `start-windows.bat`
- **Mac / Linux:** run `start-mac-linux.sh`

Your browser opens http://localhost:8765 with the model loaded. Keep the terminal window open while you use it.

You can also open `index.html` directly and use **Open model folder** to pick a model folder, but the webcam tracker only works when the app is started with a start script.

## Using it

- **Face tracking:** click **Start camera**, look straight ahead, then click **Center**. Use **Mirror** if left and right feel swapped. **Head range**, **Smoothing** and **Mouth gain** adjust the feel.
- **Lip sync from your mic:** click **Mic lip sync**. It works with or without the camera.
- **Expressions:** buttons in the panel, or hotkeys **1** Angry, **2** Shocked, **3** SmugWink, **0** clear.
- **Idle motion, auto blink and breathing** run on their own when tracking isn't moving the model.
- **View:** Face / Upper / Full framing, drag to move, scroll to zoom.
- **Parameters:** every model control has a slider. Pin one to hold it while testing.
- **Test motions:** Tour, Sway, Look left / right and Talk play scripted movements so you can check the rig without a camera.
- **Record:** saves a .webm video of the canvas.

## Streaming with OBS

1. Choose the **Green** (or Magenta) background.
2. Press **H** to hide the panel.
3. In OBS add a **Window Capture** of the browser (or a Browser Source pointing at http://localhost:8765), then add a **Chroma Key** filter.

## Other models

Put any model folder (containing a `.model3.json`) inside `models/`, or open it with **Open model folder**. You can also load one with `?model=models/<Folder>/<Name>.model3.json`.

## Notes

- This app uses its own renderer and physics, written for this project, and not Live2D's official Cubism runtime. It's meant for testing and for streaming this model. VTube Studio is still the reference for how the model behaves there.
- Face tracking uses Google's MediaPipe (Apache-2.0, included in `vendor/mediapipe`). Video never leaves your computer.

## Rig editor (built in)

Click **Edit rig** at the top of the panel (or open http://localhost:8765/?edit=1). The model stays live while you edit:
every move, resize, rotation, attachment or pivot change rebuilds the rig instantly in the browser, so you can untick
**Hold still** and watch it with the webcam, mic, expressions and test motions without exporting anything.

- **Move / resize:** click a part on the model (or in the parts list on the left) and drag it. Square handles resize
  (Shift keeps the shape), the round handle rotates. Arrow keys nudge (Shift = 10 px). Ctrl+click selects several parts;
  Alt+click picks the part underneath. Right-drag or Space-drag pans, the wheel zooms, F shows the whole model, Z zooms
  to the selection. Exact X / Y / Width / Height / Scale / Rotation fields, Flip, Reset, Forward / Back (draw order),
  and **Mirror to other side** (copies a _R part's size and place to its _L partner, mirrored) are in the panel.
- **Attached to:** what the part moves with: Head, Face, Neck, Body, Upper arm R/L, Forearm/hand R/L, Hips or Legs (still).
  A hat goes on **Head**, so it turns and tilts with the head.
- **Import:** **Add image as new part…** (or drop image files on the model) adds your own pictures; dropped on the head
  they attach to the head, elsewhere to the body. **Replace part image…** swaps a part's picture and keeps its place;
  **Restore original image** undoes it; **Delete added part** removes one you added.
- **Reference:** your full-body reference is drawn behind the model (opacity slider, or On top). **Load reference image…**
  uses your own; Ref X / Y / Scale line it up.
- **Pivots** (pink): shoulders and elbows are where the arms swing from, EYE / MOUTH set the blink and lip lines;
  HIP_Y, SHOULDER_Y (where the body bends) and the FCX centre line are moved by the dot at their end.
- **Save** (Ctrl+S) keeps your edits in `rig_project/`; they load again next time. Undo / Redo: Ctrl+Z / Ctrl+Y.
- **Install in DummyTuber** makes the edited model the one DummyTuber opens (the old one goes to `models/_backups`) and
  saves `exports/CrashDummyVillain.zip`. **Download VTube Studio zip** gives you the zip directly. Unzip it into VTube
  Studio's `Live2DModels` folder.
- Everything is built in the browser; the start script only runs a small Python web server (no extra packages needed).

## Trackers (face and body)
Open the **Tracking** section of the side panel. Any number of trackers can run at once; **Face** and **Body** pick
which one drives what (Auto picks the best one that is sending data). Press **Center** while facing the screen with
your arms hanging down: it zeroes every running tracker.

| Tracker | Drives | How to connect |
|---|---|---|
| Webcam (built in) | face; body too with "Also track body" | Start webcam. Body tracking moves the lean and both arms (shoulder and elbow). |
| VTube Studio phone app (iPhone / Android) | face (ARKit, 52 shapes) | Same Wi-Fi as the PC. Type the IP shown in the phone app and press Connect. |
| iFacialMocap (iPhone) | face (ARKit) | Same Wi-Fi. Type the phone's IP and press Connect. |
| VMC protocol | face and body | Listen on port 39539, then point the sender's VMC output at this PC: XR Animator, Webcam Motion Capture, SlimeVR (via VMC), VSeeFace, Warudo, ThreeDPoseTracker... |
| OpenSeeFace | face | Run facetracker (VSeeFace's tracker) sending to 127.0.0.1:11573 and press Listen. |

- The phone and PC trackers need the desktop app (a browser can't open network ports); the browser version has the webcam.
- Arm range: arms now swing up to 30 degrees at the shoulder and 40 at the elbow. "Arm range" scales tracked arms.
  While a body tracker drives the arms, physics sway on the arms steps aside.
- If a tracker turns the head the wrong way, use Flip turn / nod / tilt. Windows may ask to allow DummyTuber through
  the firewall the first time a phone or PC tracker starts: allow it on private networks.

### Tracking accuracy (1.0.9)
Built from techniques in open-source trackers:
- **One Euro filter** (Casiez, Roussel & Vogel, CHI 2012) on every tracked value instead of plain smoothing: steadier
  when you hold still and quicker when you move. "Smoothing" sets how steady; blinks and speech stay snappy.
- **Auto-calibration**: each tracker learns your own fully-open and fully-closed eye and mouth readings while you use it
  (no setup; give it a few blinks).
- **Two signals per feature** (as in Kalidokit): eye openness from the blendshape and from the eyelid landmarks, mouth
  from the jaw blendshape and the lip gap, gaze from the blendshapes and the iris position in the eye.
- **Blink stabiliser** (Kalidokit): both eyes blink together unless it is clearly a wink; when your head is turned the
  visible eye drives both.
- **Body**: a hand that is off screen or barely visible is dropped, so that arm rests instead of flailing; the lean of
  your spine joins the shoulder tilt. Arm angles are measured as the camera sees them, which tested more accurate for
  a flat Live2D model than 3D landmarks.
