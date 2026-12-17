# DummyTuber ↔ DummyDeck

DummyDeck (github.com/crashedpixels/DummyDeck, formerly "OpenDeck") is the phone-as-Stream-Deck app.
The two talk in both directions on the same PC.

## Add page (DummyTuber → DummyDeck)
- The **Add DummyTuber page to DummyDeck** button calls DummyDeck's REST API on `127.0.0.1:<port>`; the default port is **8790** (it was 8765 when the project was called OpenDeck).
- **PIN required:** every call sends `X-DummyDeck-Pin: <6-digit PIN>`. DummyDeck no longer lets localhost skip the PIN, because any website could otherwise use that to control the PC. The PIN field is saved (encrypted) after the first successful add.
- **Steps:**
  1. `GET /api/profiles`
  2. `PUT /api/integrations/dummytuber` with `{enabled: true, settings: {host: "127.0.0.1", port: <Control API port>, token?}}`. This turns on DummyDeck's built-in DummyTuber integration and points it at this Control API.
  3. `PUT /api/profiles` with the full list, replacing any earlier page whose `id` is `dummytuber`.
- **Buttons are native DummyDeck actions,** e.g. `{"type":"dummytuber","op":"expression","name":"happy","mode":"toggle"}`. DummyDeck polls `/api/state` and lights up the button of the expression that is on.
- **Fallback:** if the server has no integrations endpoint (an older version), the buttons fall back to plain `webhook` actions on `/api/action`, as before.
- **Errors:** HTTP 401 means a wrong or missing PIN; 429 means too many wrong PINs, so wait and retry.
- **Page layout:** 4 columns, rows = ceil(buttons / 4), at most 8.

## DummyDeck → DummyTuber
DummyDeck's DummyTuber integration (Config Studio > Integrations > DummyTuber) calls the Control API below. It has the same host, port and token settings as the Add page step fills in.

## DummyTuber control API (what DummyDeck calls)
- `GET  /api/state` → `{ok, expressions[], active[], reactions[], motions[], params[], backgrounds[]}`
- `POST /api/action` with a body of one of:
  - `{type:"expression", name, mode?: toggle|on|off, seconds?}`
  - `{type:"clear_expressions"}`
  - `{type:"reaction", name}`, where name is bonk, nod, shake, wave, laugh or spin_eyes
  - `{type:"motion", name}`, where name is tour, sway, look, talk or stop
  - `{type:"param", id, value, seconds?}` and `{type:"unpin"}`
  - `{type:"center"}`
  - `{type:"background", mode}`, where mode is color, green, magenta or checker
  - `{type:"toggle_ui"}`
  - `{type:"rule", name}`, which runs a DummyTuber rule by its name
  - `{type:"discord_post", text, snapshot?}`
  - `{type:"snapshot"}`, which returns `{png: base64}`
- **Reply format:** `{ok:true, message}` or `{ok:false, error}`; HTTP 401 means a bad token.
- **Access rules:**
  - Default port 18765, bound to 127.0.0.1 unless "Allow other devices" is ticked.
  - Requests that carry a browser `Origin` (or a cross-site `Sec-Fetch-Site` on GET) are refused unless a token is set. DummyDeck's server calls from Python, so it is not affected.

## Notes
- **Port clash solved:** DummyDeck now defaults to 8790, so it no longer collides with the DummyTuber browser version's 8765.
- **Not done yet (ideas):** use the `snapshot` action as a button thumbnail on the phone.
