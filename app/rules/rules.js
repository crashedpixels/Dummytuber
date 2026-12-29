// What a rule can react to and do, the example rules, and whether an event sets one off. The rules editor is in ../page/rules.js.

export const KINDS = {   // what can trigger a rule; `match` is what the text box compares against
  'twitch:redemption': ['Twitch channel-point redemption', 'Reward name'],
  'twitch:chat': ['Twitch chat command', 'Command, e.g. !wave'],
  'twitch:emote': ['Emotes in Twitch chat', 'Emote (empty: any)'],
  'twitch:follow': ['Twitch follow', ''],
  'twitch:sub': ['Twitch sub', ''],
  'twitch:giftsub': ['Twitch gift subs', ''],
  'twitch:cheer': ['Twitch cheer (bits)', ''],
  'twitch:raid': ['Twitch raid', ''],
  'twitch:hypetrain': ['Twitch Hype Train starts', ''],
  'twitch:hypelevel': ['Twitch Hype Train level up', ''],
  'twitch:hypeend': ['Twitch Hype Train ends', ''],
  'twitch:goal': ['Twitch goal reached', ''],
  'twitch:ad': ['Twitch ads start', ''],
  'twitch:adend': ['Twitch ads end', ''],
  'twitch:poll': ['Twitch poll starts', ''],
  'twitch:pollend': ['Twitch poll ends', ''],
  'twitch:prediction': ['Twitch prediction starts', ''],
  'twitch:predictionlock': ['Twitch prediction closes', ''],
  'twitch:predictionend': ['Twitch prediction result', ''],
  'youtube:superchat': ['YouTube Super Chat', ''],
  'youtube:member': ['YouTube new member', ''],
  'youtube:giftmember': ['YouTube gifted memberships', ''],
  'youtube:milestone': ['YouTube member milestone', ''],
  'streamlabs:tip': ['Streamlabs tip', ''],
  'streamelements:tip': ['StreamElements tip', ''],
  'discord:command': ['Discord command', 'Command, e.g. !bonk'],
  'cs2:kill': ['CS2 kill', ''], 'cs2:death': ['CS2 death', ''], 'cs2:lowhealth': ['CS2 low health', ''], 'cs2:mvp': ['CS2 round MVP', ''],
  'cs2:bomb_planted': ['CS2 bomb planted', ''], 'cs2:bomb_defused': ['CS2 bomb defused', ''], 'cs2:bomb_exploded': ['CS2 bomb explodes', ''],
  'cs2:roundwin': ['CS2 round won', ''], 'cs2:roundlose': ['CS2 round lost', ''], 'cs2:matchwin': ['CS2 match won', ''], 'cs2:matchlose': ['CS2 match lost', ''],
  'dota2:kill': ['Dota 2 kill', ''], 'dota2:death': ['Dota 2 death', ''], 'dota2:lowhealth': ['Dota 2 low health', ''], 'dota2:respawn': ['Dota 2 respawn', ''],
  'dota2:matchwin': ['Dota 2 match won', ''], 'dota2:matchlose': ['Dota 2 match lost', ''],
};
export const GROUPS = { twitch: 'Twitch', youtube: 'YouTube', streamlabs: 'Tips', streamelements: 'Tips', discord: 'Discord', cs2: 'Counter-Strike 2', dota2: 'Dota 2' };
export const AMOUNT = { 'twitch:cheer': 'Min bits', 'twitch:raid': 'Min raiders', 'twitch:giftsub': 'Min gifts', 'twitch:emote': 'Min emotes',
  'youtube:superchat': 'Min money', 'streamlabs:tip': 'Min money', 'streamelements:tip': 'Min money', 'twitch:hypelevel': 'Min level', 'cs2:kill': 'Kills this round', 'dota2:kill': 'Kill streak', 'youtube:giftmember': 'Min gifts', 'youtube:milestone': 'Min months' };
export const ACTS = {   // action type -> fields shown in the editor
  reaction: ['Reaction', 'name'], throw: ['Throw at the avatar', 'item', 'count', 'how'], frame: ['Camera', 'name'], expression: ['Expression', 'name', 'seconds'], clear_expressions: ['Clear expressions'],
  motion: ['Test motion', 'name'], param: ['Set parameter', 'id', 'value', 'seconds'], center: ['Center tracking'],
  background: ['Background', 'mode'], discord_post: ['Post to Discord', 'text', 'snapshot'],
  lighting: ['Lighting (3D)', 'preset'], deck_press: ['Press DummyDeck pad', 'pad'],
  hue_flash: ['Hue lights: flash', 'light', 'color', 'seconds'], hue_set: ['Hue lights: color', 'light', 'color', 'brightness', 'back'], hue_scene: ['Hue scene', 'scene', 'back'],
  controller_rumble: ['Controller: rumble', 'strength', 'seconds'], controller_flash: ['Controller: flash light', 'color', 'seconds'], controller: ['Avatar holds controller', 'hold'],
  look: ['Change the look', 'what', 'to', 'seconds'], look_reset: ['Look: back to normal'],
};
export const EXAMPLES = [
  { on: true, name: 'Bonk redemption', trig: 'twitch:redemption', match: 'Bonk', cooldown: 5, actions: [{ type: 'reaction', name: 'bonk' }] },
  { on: true, name: 'Throw redemption', trig: 'twitch:redemption', match: 'Throw something', cooldown: 0, actions: [{ type: 'throw', item: '{input}', count: 1 }] },
  { on: true, name: 'Wave in chat', trig: 'twitch:chat', match: '!wave', cooldown: 10, actions: [{ type: 'reaction', name: 'wave' }] },
  { on: true, name: 'Thank followers', trig: 'twitch:follow', cooldown: 3, actions: [{ type: 'reaction', name: 'nod' }] },
  { on: true, name: 'Sub hype', trig: 'twitch:sub', cooldown: 3, actions: [{ type: 'reaction', name: 'laugh' }] },
  { on: true, name: 'Big cheer', trig: 'twitch:cheer', min: 100, cooldown: 5, actions: [{ type: 'expression', name: 'Shocked', seconds: 4 }, { type: 'reaction', name: 'laugh' }] },
  { on: true, name: 'Raid!', trig: 'twitch:raid', cooldown: 10, actions: [{ type: 'expression', name: 'Shocked', seconds: 5 }, { type: 'reaction', name: 'shake' }] },
  { on: true, name: 'Super Chat', trig: 'youtube:superchat', cooldown: 3, actions: [{ type: 'throw', item: 'random', count: 5 }, { type: 'reaction', name: 'laugh' }] },
  { on: true, name: 'New YouTube member', trig: 'youtube:member', cooldown: 3, actions: [{ type: 'reaction', name: 'wave' }] },
  { on: false, name: 'Super Chat lights', trig: 'youtube:superchat', cooldown: 3, actions: [{ type: 'hue_flash', color: '#ff0033', seconds: 4 }] },
  { on: false, name: 'Twitch sub lights', trig: 'twitch:sub', cooldown: 3, actions: [{ type: 'hue_set', color: '#9146ff', seconds: 10 }] },
  { on: true, name: 'Hype Train!', trig: 'twitch:hypetrain', cooldown: 10, actions: [{ type: 'throw', item: '🚂 🎉', count: 10, how: 'drop' }, { type: 'reaction', name: 'laugh' }] },
  { on: false, name: 'Raid rumble', trig: 'twitch:raid', cooldown: 10, actions: [{ type: 'controller_rumble', strength: 60, seconds: 1 }, { type: 'controller_flash', color: '#9146ff', seconds: 4 }] },
  { on: false, name: 'Alien hands redemption', trig: 'twitch:redemption', match: 'Alien hands', cooldown: 0, actions: [{ type: 'look', what: 'skin', to: 'alien green', seconds: 60 }] },
  { on: false, name: 'Swap my controller redemption', trig: 'twitch:redemption', match: 'Swap my controller', cooldown: 0, actions: [{ type: 'look', what: 'controller', to: 'random', seconds: 120 }] },
  { on: false, name: 'Huge controller for a big tip', trig: 'streamlabs:tip', min: 10, cooldown: 0, actions: [{ type: 'look', what: 'size', to: 'huge', seconds: 60 }] },
  { on: true, name: 'CS2: three kills', trig: 'cs2:kill', min: 3, cooldown: 5, actions: [{ type: 'reaction', name: 'laugh' }] },
  { on: true, name: 'CS2: died', trig: 'cs2:death', cooldown: 5, actions: [{ type: 'reaction', name: 'shake' }] },
  { on: true, name: 'Discord bonk', trig: 'discord:command', match: '!bonk', cooldown: 5, actions: [{ type: 'reaction', name: 'bonk' }] },
  { on: false, name: 'Raid shout-out on Discord', trig: 'twitch:raid', cooldown: 60, actions: [{ type: 'discord_post', text: '{user} just raided with {amount} viewers!', snapshot: true }] },
];

// The text of an action, with {user}, {input}, {amount} and {reward} filled in
export const fill = (txt, ev) => String(txt || '').replace(/\{(user|input|amount|reward)\}/g, (_m, k) => (k === 'reward' ? ev.match : ev[k]) ?? '');

// Whether this event is one the rule waits for. The caller sees to the cooldown.
export function fits(rule, ev) {
  if (!rule.on || rule.trig !== ev.src + ':' + ev.kind) return false;
  if (rule.match && KINDS[rule.trig][1]) {
    const want = rule.match.trim().toLowerCase(), got = String(ev.match || '').trim().toLowerCase();
    if (ev.kind === 'emote' ? !got.split(' ').includes(want) : want !== got) return false;
  }
  return !rule.min || +ev.amount >= +rule.min;
}
