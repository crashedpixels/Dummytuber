# DummyTuber: source code

DummyTuber is a VTuber app with a built-in Live2D rig editor, made for the CrashDummyVillain model. It also runs 3D models in VRM format (Model > Open 3D model, or drop a .vrm on the window). It runs the model straight from its `.moc3` file, with its own renderer and no Live2D SDK, and it exports VTube Studio-ready zips.

## Layout
| Path | What it is |
|---|---|
| `app/index.html` | The whole app page: moc3 reader and WebGL renderer, physics, expressions, tracking hub, rig editor UI, rules engine, connections |
| `app/three/vrm_model.js` | 3D models (VRM 0.x and 1.0) through three.js and three-vrm. It takes the same standard parameters as a Live2D model and turns them into head, body and arm bones, blinks, gaze, mouth shapes and expressions, so every tracker, motion and Control API action works on 3D too. Also finger curls (webcam hand tracking, VMC finger bones, Kinect v2 open/closed hands) and the 3D lighting presets and controls |
| `app/vendor/three/` | three.js and @pixiv/three-vrm (MIT) |
| `app/rig_builder/rig_builder.js` | Builds the rigged `.moc3` and model files from the layer PNGs and `edits.json` (the editor's live rebuild and export use this) |
| `app/rig_editor/` | Rig editor helpers |
| `app/tracking/accuracy.js` | Tracking math: One Euro filter, auto-calibration, face geometry, blink stabilizer, body pose |
| `app/vendor/mediapipe/` | Google MediaPipe face and pose models (Apache-2.0) |
| `app/defaults/` | The CrashDummyVillain model and its rig project (layers and edits), copied into the user's data folder on first start |
| `main.js` | Electron main process: window, local server, menus, data folder, IPC |
| `preload.js` | The only bridge from the page to Node (`trackerBridge`, `integBridge`) |
| `trackers_main.js` | Network trackers: VTube Studio phone app, iFacialMocap, VMC (OSC), OpenSeeFace, plus the Kinect |
| `kinect_main.js`, `tools/kinect_tracker.py` | Xbox Kinect v1 / v2 body tracking: the Python helper reads the skeleton (Windows SDKs, OpenNI2 + NiTE2, or a demo) and the manager turns it into body data. Setup: `KINECT.md` |
| `sidecar.js` | Starts DummyTuber's Python helpers and reads their JSON-line output |
| `obs_output.js` | The OBS browser source: passes each finished pose from the window to the page OBS opens (`?obs=1`) |
| `obs_plugin/` | The OBS plugin (C++): the avatar as a source, and the Dummy panel. `build.sh` builds it, `check.sh` tries it in a real OBS |
| `obs_plugin_main.js` | Installs that plugin, draws the avatar for it out of sight, and fills its panel |
| `emotes_main.js` | Twitch, 7TV, BetterTTV and FrankerFaceZ emotes: finds them in chat and fetches their pictures |
| `hue_main.js` | Philips Hue lights for rules |
| `streamlabs_main.js` | YouTube Super Chats and members, and tips, through Streamlabs |
| `streamelements_main.js` | StreamElements tips |
| `app/held_pad.js`, `app/held_pad/` | The controller the avatar holds, four kinds of it, with robot and human hands: painted pictures, bent as they move |
| `tools/build_pad_art.py`, `tools/pad_art/` | Cuts those pictures out of their green-screen drawings |
| `psc_main.js` | DummyController: live controller input for the avatar's hands, rumble and lightbar flashes |
| `games_main.js` | Counter-Strike 2 and Dota 2 events, through Valve's Game State Integration |
| `integrations_main.js` | Control API, Twitch (device sign-in plus EventSub), Discord (gateway bot plus webhook), DummyDeck page setup |
| `streamdeck/com.dummytuber.control.sdPlugin/` | Elgato Stream Deck plugin source (`.streamDeckPlugin` is the same folder zipped) |
| `build/`, `afterPack.js` | App icons; sets the Windows exe icon and version without Wine |
| `browser/` | Python server and start scripts for the no-install browser version |
| `tools/model_pipeline/` | Python reference versions of the moc3 writer (`moc3lib.py`) and the rig builder (`build13.py`). `rig_builder.js` started as a port of them. Its head has since become a rounded solid that turns, so the head differs |
| `tools/model_art/head_parts.py` | Cuts his face art into the parts his head is made of, and draws the ones that show when he turns or nods: crown light, temple plates, ears, jaw underside, nose. Nothing fades: `rig_builder.js` wraps and folds every part |
| `tools/model_art/neck_part.py` | Closes the open top of his neck art with a plated throat, so no hole shows under his chin |
| `DUMMYDECK_INTEGRATION.md` | How DummyTuber and DummyDeck (formerly OpenDeck) talk to each other |

## Run from source
Needs Node.js 20 or newer.
```bash
npm install
```
```bash
npm start
```

## Throwing things
**Expressions > Throw something** throws an emoji that hits the avatar's head; the OBS browser source shows it too. In a rule, choose **Throw at the avatar**. Its first box takes one or more emoji to pick from, `random`, or `{input}` for what the viewer typed with a channel-point reward. The second is how many, up to 30; `{amount}` throws as many as the raiders or bits.

## YouTube, through Streamlabs
Rules can react to Super Chats, new members, gifted memberships, member milestones and Streamlabs tips, the moment Streamlabs reports them. It needs a Streamlabs account with your YouTube channel connected.
1. In the Streamlabs dashboard, open **Settings > API Settings > API Tokens** and copy **Your Socket API Token**. Keep it private.
2. Paste it under **Connections > YouTube** and press **Connect**.

- Test alerts from the Streamlabs dashboard trigger rules too.
- **Min money** in a rule is in the viewer's own currency.
- YouTube chat commands and emotes aren't available, because Streamlabs doesn't pass on chat.

## StreamElements tips
In StreamElements, open your account's **Channels** page (https://streamelements.com/dashboard/account/channels), show the secrets and copy the **JWT token**. Paste it under **Connections > StreamElements** and press **Connect**. The token gives full access to your StreamElements account, so treat it like a password.

Ko-fi can't be connected: it only sends tips to a public web address, which an app on your PC doesn't have.

## Twitch: Hype Trains, ads, goals, polls and predictions
These are rule triggers too. If you signed in to Twitch before they were added, press **Sign in** once more; the status line says when that's needed. Polls, predictions, ads and Hype Trains need an Affiliate or Partner channel.

In a rule's text, `{input}` is the goal's description, the poll's or prediction's title, or the winning answer when it ends. Twitch doesn't say when an ad break is over, so **Twitch ads end** goes by its announced length.

## A controller in the avatar's hands
With [DummyController](https://github.com/crashedpixels/DummyPSC) running, open **Connections > Your controller** and tick **Show it in the avatar's hands**. It moves with the sticks, buttons and triggers of your real controller, in the window and in OBS. The controller is tipped toward the viewer, so the face buttons, D-pad, sticks, touchpad, shoulder buttons and triggers all show. They're upside down, with left and right swapped, as they are for someone facing you. The thumbs follow the sticks and go to the buttons you press. The index fingers (shoulder buttons) and middle fingers (triggers) are whole. They rest just off their buttons and close onto them in three frames: idle, pressing and holding. The thumbs also reach over to Share and Options. The thumbs swing from their base, and their tips always point toward the middle of the controller. The other two fingers stay around the grip. A rule can show or hide it with **Avatar holds controller**.

- **Hands:** a robot's, in CrashDummyVillain's style, or a human's. **Match the model** gives CrashDummyVillain robot hands and other models human ones.
- **Controller:** a PlayStation 4, PlayStation 5, Xbox or Switch Pro one, each with its own buttons and thumb positions. **Match mine** shows the one you're using: a PlayStation 5 one needs DummyController 0.6.0, and Xbox and Switch Pro ones need 0.7.0.
- **Skin:** the color of the human hands and arms. Press one of the four skin tones, or pick any other color in the box beside them, for an alien say.
- **Light bar:** on the PlayStation controllers it has the color you set in DummyController, or the game's if you set none, and flashes when yours does. This needs a DummyController newer than 0.7.0. It's shown at full brightness, however dim yours is.
- **Size** makes the controller and hands bigger or smaller.

It works with any model. CrashDummyVillain's own arms swing out and bend at the elbow to reach the controller. They're held stiffly, so they sway only a little with the body. A 2D model of yours gets the same if its forearms and hands are art meshes called `forearm_L`, `forearm_R`, `hand_L` and `hand_R`, and its arms hang down when it's at rest. Other models get a separate pair of arms in front.

### Let viewers change the look
A rule with **Change the look** changes something for a number of seconds, then puts your own setting back. Leave the seconds empty to keep it until **Look: back to normal** or a restart.

| What | To |
|---|---|
| controller | PlayStation 4, PlayStation 5, Xbox, Switch |
| hands | robot, human |
| skin | alien green, alien blue, purple, grey, a skin tone, any color name or `#rrggbb`. Robot hands become human ones meanwhile |
| size | tiny, big, huge, or 40 to 250 percent |

`random` picks another one each time, and `{input}` uses what the viewer typed with a channel-point redemption or a tip. If that isn't something it knows, nothing changes. Different looks add up, and a new one of the same kind starts the time again. **Restore examples** includes three, switched off, but it replaces all your rules. They show on the controller the avatar holds, so it has to be holding one. DummyDeck pads can do the same.

For developers: every look is one entry in `LOOKS` in `app/index.html`.

Rules can also use **Controller: rumble** and **Controller: flash light**. DummyController puts your lightbar color back afterwards. If rumble is switched off there, it stays off.

## Counter-Strike 2 and Dota 2
Press **Connections > Counter-Strike 2 and Dota 2 > Set up**, then restart the game. Rules can react to your kills, deaths, low health (25 or less), round and match results, and the bomb. This uses Valve's own Game State Integration: a small settings file in each game's `cfg` folder, which **Remove** deletes. Nothing reads the game's memory.

- If Dota 2 stays silent, add `-gamestateintegration` to its launch options in Steam.
- Events are about your own match, not one you're watching.
- The games send to port 18767 on this PC. `DT_GAMES_PORT` picks another; press **Set up** again after changing it.

## Chat emotes
Press **Add chat emotes** under **Rules**, and the emotes and emoji people post in Twitch chat fall onto your avatar, in the window and in OBS. Moving emotes move.

- **Twitch chat:** Twitch's own emotes plus the global and channel emotes from 7TV, BetterTTV and FrankerFaceZ. They load when Twitch connects, need no extra sign-in, and new ones are picked up within 10 minutes.
- **The rule** can be limited to one emote, or to messages with a minimum number of them. Add a cooldown if a busy chat is too much; at most 30 things are in the air at once.
- **Throw at the avatar** also takes emote names, such as `catJAM`, and can **throw** (the head reacts) or **drop**. `{emotes}` means the ones in the message.

## Philips Hue
**Connections > Philips Hue** lets rules change your lights on any event. Press **Pair**, then the round button on your Hue Bridge within a minute. No online account is involved. Then add one of these to a rule:
- **Hue lights: flash** blinks in a color for some seconds; the bridge then puts the lights back.
- **Hue lights: color** and **Hue scene** stay, or go back to how the lights were after the seconds you enter.

## OBS plugin
On Linux, press **Install OBS plugin** in the **OBS** section of the side panel (or in the **File** menu), then restart OBS. It works with the normal OBS and with the Flatpak (as on SteamOS), version 30 or newer; if you have both, it goes into both. Nothing else needs downloading, and DummyTuber keeps the plugin up to date when it starts.
- **Avatar:** in OBS, press **+** under Sources and choose **DummyTuber avatar**. It has a transparent background and follows the size and frame rate of your OBS canvas. If your PC struggles, open its properties and choose 1280 x 720 or 30 frames per second.
- **Panel:** turn on **Docks > Dummy**. It has buttons for reactions, expressions, camera, controller, Hue scenes, your rules, and DummyDeck's pads once DummyTuber is connected to DummyDeck.

DummyTuber must stay open: it does the tracking and draws the avatar.

Running from source, build the plugin first with `obs_plugin/build.sh`.

## OBS browser source
Use this if you can't use the plugin.

**OBS > Browser source** in the side panel shows an address (normally `http://127.0.0.1:18766/?obs=1`). Add it in OBS as a Browser source to get the avatar on a transparent background. DummyTuber must stay open: it does the tracking, and OBS only draws the result. Edits in the rig editor show in OBS once you press **Install in DummyTuber**.

The app always uses port 18766 for its own page, because saved settings and rules belong to that address. If another program has the port, DummyTuber uses a random one for that run, and your saved settings are missing until the port is free again. `DT_APP_PORT` picks another port.

## Releases
GitHub builds the Linux AppImage and the Windows exe and attaches them to a release (`.github/workflows/release.yml`):
1. Set `"version"` in `package.json` (for example `1.0.14`) and commit.
2. On GitHub, open **Releases**, **Draft a new release**, create the tag `v1.0.14` and press **Publish release**. Or tag and push from a terminal:
```bash
git tag v1.0.14
```
```bash
git push origin main v1.0.14
```
Release notes come from `release-notes/<tag>.md`, such as `release-notes/v1.1.0.md`. Commit the file before publishing and leave the release's description empty; the build fills it in. A description you write yourself is kept.

The release appears under **Releases** a few minutes later. To test a build without releasing, run the workflow from the **Actions** tab; the files are attached to the run.

## Build the desktop apps
```bash
npm run dist:linux
```
```bash
npm run dist:win
```
```bash
npm run dist:mac
```
- **Output:** the builds land in `dist/`.
- **Windows:** builds fine on Linux or Mac; no Wine is needed.
- **Mac:** the zips are unsigned. Without a paid Apple certificate, users see the "unidentified developer" warning, which the main README explains how to get past. To build on Linux, sign with `rcodesign sign dist/mac/DummyTuber.app` (ad-hoc), then zip the `.app`.

## Browser version
```bash
python3 browser/make_browser_build.py
```
```bash
python3 build/browser/editor_server.py
```

## Rebuilding the Stream Deck plugin after editing it
```bash
cd streamdeck && rm -f com.dummytuber.control.streamDeckPlugin && python3 -m zipfile -c com.dummytuber.control.streamDeckPlugin com.dummytuber.control.sdPlugin
```

## Notes
- Live2D, Cubism and VTube Studio belong to their owners. DummyTuber reads and writes the `.moc3` format itself and does not include Live2D's Cubism Core.
- Logins and tokens are saved in the user's data folder (`integrations.json`), encrypted with the operating system's keychain where available. None are in this source.
