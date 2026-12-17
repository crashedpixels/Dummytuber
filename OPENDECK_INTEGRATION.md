# DummyTuber ↔ OpenDeck: notes for future OpenDeck work

DummyTuber talks to OpenDeck only through what OpenDeck already offers; no OpenDeck code was changed.

## What DummyTuber does today
- **Add page:** the panel button calls OpenDeck's local REST API on `127.0.0.1:<port>` (default 8765). It sends `GET /api/profiles`, then `PUT /api/profiles` with the full list, replacing any earlier page whose `id` is `dummytuber`. This needs no PIN because the call comes from localhost.
- **Buttons:** each one is a standard `webhook` action:
  `{"type":"webhook","url":"http://127.0.0.1:18765/api/action","method":"POST","body":{"type":"reaction","name":"bonk"}}`
  If the user set a DummyTuber token, it is added to the URL as `?token=...`.
- **Page layout:** 4 columns, rows = ceil(buttons / 4), max 8.

## DummyTuber control API (what OpenDeck can call)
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
  - Requests that carry a browser `Origin` (or a cross-site `Sec-Fetch-Site` on GET) are refused unless a token is set. OpenDeck's server calls from Python, so it is not affected.

## Ideas for the OpenDeck chat
- **Native "DummyTuber" action type:** a dropdown filled from `/api/state` instead of hand-typed JSON bodies.
- **Button state:** read `active` from `/api/state` to light up the expression that is on.
- **Port clash:** OpenDeck's default port 8765 is the same as the DummyTuber *browser* version's default. The desktop app uses a random port, and the browser version moves to the next free one, so both still work. A different OpenDeck default would avoid confusion.
- **Thumbnails:** use the `snapshot` action as a button image.
