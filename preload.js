// Exposes the desktop tracker sources to the DummyTuber page (nothing else from Node is reachable from the page).
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('trackerBridge', {
  start: (id, kind, opts) => ipcRenderer.invoke('tracker:start', id, kind, opts),
  stop: (id) => ipcRenderer.invoke('tracker:stop', id),
  status: () => ipcRenderer.invoke('tracker:status'),
  addresses: () => ipcRenderer.invoke('tracker:addresses'),
  onFrame: (cb) => ipcRenderer.on('tracker:frame', (_e, id, frame) => cb(id, frame)),
});
contextBridge.exposeInMainWorld('liveBridge', {
  info: () => ipcRenderer.invoke('live:info'),
  send: (kind, data) => ipcRenderer.send('live:send', kind, data),
  onViewers: (cb) => ipcRenderer.on('live:viewers', (_e, n) => cb(n)),
});
contextBridge.exposeInMainWorld('integBridge', {
  get: () => ipcRenderer.invoke('integ:get'),
  control: (on, port, token, lan) => ipcRenderer.invoke('integ:control', on, port, token, lan),
  twitchSignIn: (clientId) => ipcRenderer.invoke('integ:twitchSignIn', clientId),
  twitchConnect: () => ipcRenderer.invoke('integ:twitchConnect'),
  twitchStop: (signOut) => ipcRenderer.invoke('integ:twitchStop', signOut),
  twitchRewards: () => ipcRenderer.invoke('integ:twitchRewards'),
  youtubeSignIn: (clientId, clientSecret) => ipcRenderer.invoke('integ:youtubeSignIn', clientId, clientSecret),
  youtubeConnect: () => ipcRenderer.invoke('integ:youtubeConnect'),
  youtubeStop: (signOut) => ipcRenderer.invoke('integ:youtubeStop', signOut),
  emoteFind: (text) => ipcRenderer.invoke('integ:emoteFind', text),
  huePair: (address) => ipcRenderer.invoke('integ:huePair', address),
  hueLoad: () => ipcRenderer.invoke('integ:hueLoad'),
  hueForget: () => ipcRenderer.invoke('integ:hueForget'),
  hueRun: (action) => ipcRenderer.invoke('integ:hueRun', action),
  discordConnect: (token, prefix, channel) => ipcRenderer.invoke('integ:discordConnect', token, prefix, channel),
  discordStop: () => ipcRenderer.invoke('integ:discordStop'),
  discordWebhook: (url) => ipcRenderer.invoke('integ:discordWebhook', url),
  discordPost: (text, png) => ipcRenderer.invoke('integ:discordPost', text, png),
  deckAdd: (port, pin, buttons) => ipcRenderer.invoke('integ:deckAdd', port, pin, buttons),
  deckPads: (port, pin) => ipcRenderer.invoke('integ:deckPads', port, pin),
  deckPress: (pad) => ipcRenderer.invoke('integ:deckPress', pad),
  installStreamDeck: () => ipcRenderer.invoke('integ:installStreamDeck'),
  auto: (k, v) => ipcRenderer.invoke('integ:auto', k, v),
  onStatus: (cb) => ipcRenderer.on('integ:status', (_e, s) => cb(s)),
  onEvent: (cb) => ipcRenderer.on('integ:event', (_e, ev) => cb(ev)),
  onTwitchCode: (cb) => ipcRenderer.on('integ:twitchCode', (_e, c) => cb(c)),
  onYoutubeCode: (cb) => ipcRenderer.on('integ:youtubeCode', (_e, c) => cb(c)),
  onRun: (cb) => ipcRenderer.on('control:run', async (_e, id, action) => { let r; try { r = await cb(action); } catch (e) { r = { ok: false, error: e.message }; } ipcRenderer.send('control:result', id, r); }),
});
