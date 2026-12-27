# DummyTuber ↔ DummyDeck

DummyDeck (github.com/crashedpixels/DummyDeck, formerly "OpenDeck") is the phone-as-Stream-Deck app.
The two talk in both directions on the same PC.

## Add page (DummyTuber → DummyDeck)
- The **Add a DummyTuber page to it** button (under Connections > DummyDeck) calls DummyDeck's REST API on `127.0.0.1:<port>`; the default port is **8790** (it was 8765 when the project was called OpenDeck).
- **PIN required:** every call sends `X-DummyDeck-Pin: <6-digit PIN>`. DummyDeck no longer lets localhost skip the PIN, because any website could otherwise use that to control the PC. The PIN field is saved (encrypted) after the first successful add.
- **Steps:**
  1. `GET /api/profiles`
  2. `PUT /api/integrations/dummytuber` with `{enabled: true, settings: {host: "127.0.0.1", port: <Control API port>, token?}}`. This turns on DummyDeck's built-in DummyTuber integration and points it at this Control API.
  3. `PUT /api/profiles` with the full list, replacing any earlier page whose `id` is `dummytuber`.
- **Buttons are native DummyDeck actions,** e.g. `{"type":"dummytuber","op":"expression","name":"happy","mode":"toggle"}`. DummyDeck listens to `/api/events` and lights up the button of the expression that is on.
- **Older DummyDeck versions** without integrations aren't supported: DummyTuber asks for an update.
- **Errors:** HTTP 401 means a wrong or missing PIN; 429 means too many wrong PINs, so wait and retry.
- **Control API must be running:** the button refuses to add a page while it is off, because the buttons would do nothing.
- **Page layout:** 4 columns, rows = ceil(buttons / 4), at most 8.

## DummyDeck → DummyTuber
DummyDeck's DummyTuber integration (Config Studio > Integrations > DummyTuber) calls the Control API below. It has the same host, port and token settings as the Add page step fills in.

## Rules press DummyDeck pads (DummyTuber → DummyDeck)
- A rule's **Press DummyDeck pad** action calls `POST /api/press` with `{profile_id, button_id}`. Through DummyDeck, a Twitch or Discord event can then reach OBS, GoXLR, DummyController, DummyLauncher and anything else a pad controls.
- **Connect to DummyDeck** saves the PIN and fills the pad list.
- Only rules can do this. The Control API refuses `deck_press`, since it may have no token and would otherwise be a way around DummyDeck's PIN.
- DummyDeck refuses to press pads that run a DummyTuber rule, because the two could trigger each other without end.

## DummyTuber control API (what DummyDeck calls)
- `GET  /api/state` → `{ok, expressions[], active[], reactions[], motions[], params[], backgrounds[], rules[], lighting[]}` (`lighting` is empty unless a 3D model is open)
- `GET  /api/events` → the same as server-sent events: once at the start, then after every change
- `POST /api/action` with a body of one of:
  - `{type:"expression", name, mode?: toggle|on|off, seconds?}`
  - `{type:"clear_expressions"}`
  - `{type:"reaction", name}`, where name is bonk, nod, shake, wave, laugh or spin_eyes
  - `{type:"throw", item?, count?, how?}`, which throws things at the avatar, or drops them on it with `how:"drop"`: one or more emoji or chat emote names to choose from (anything else, such as `random`, picks from a list), up to 30 at once
  - `{type:"frame", name}`, where name is face, upper or full
  - `{type:"controller", mode?}`, which shows or hides the controller in the avatar's hands (`_state` and `/api/state` tell which, as `controller`), `{type:"controller_rumble", strength?, seconds?}` and `{type:"controller_flash", color, seconds?}`. All three need DummyController
  - `{type:"hue_flash", light?, color?, seconds?}`, `{type:"hue_set", light?, color?, brightness?, seconds?}` and `{type:"hue_scene", scene, seconds?}`, once a Hue Bridge is paired. DummyDeck has its own Philips Hue integration, so its pads don't use these
  - `{type:"motion", name}`, where name is tour, sway, look, talk or stop
  - `{type:"param", id, value, seconds?}` and `{type:"unpin"}`
  - `{type:"center"}`
  - `{type:"background", mode}`, where mode is color, green, magenta or checker
  - `{type:"lighting", preset}` or `{type:"lighting", <light setting>: value, ...}` (3D models only)
  - `{type:"toggle_ui"}`
  - `{type:"rule", name}`, which runs a DummyTuber rule by its name
  - `{type:"discord_post", text, snapshot?}`
  - `{type:"snapshot", size?}`, which returns `{png: base64}`. With `size` it is a square of that many pixels with just the avatar, on a transparent background
- **Reply format:** `{ok:true, message}` or `{ok:false, error}`; HTTP 401 means a bad token.
- **Access rules:**
  - Default port 18765, bound to 127.0.0.1 unless "Allow other devices" is ticked.
  - Requests from web pages (a site's `Origin`, or any `Sec-Fetch-Site` other than `none` when there is no `Origin`) are refused unless a token is set. DummyDeck's server calls from Python, so it is not affected.

## Keeping the two in step
- Names are matched without regard to case on both sides. The bundled model's expressions are `Angry`, `Shocked` and `SmugWink`; DummyDeck's sample page uses them.
- DummyDeck's action list is `ops` in `desktop/integrations/dummytuber.py`. It leaves out the separate light settings (it has the presets). `snapshot` puts the avatar's picture on the pad that runs it.
- After **Add a DummyTuber page to it** has worked once, changing the Control API's port or token also updates DummyDeck. If DummyDeck isn't running at that moment, DummyTuber says so; press the button again later.

## Notes
- **Port clash solved:** DummyDeck now defaults to 8790, so it no longer collides with the DummyTuber browser version's 8765.
