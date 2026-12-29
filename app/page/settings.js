// Remembers the settings.
import { $ } from './page.js';

$('#bgMode').onchange = () => {
  $('#stage').style.background = $('#bgMode').value === 'checker' ? 'repeating-conic-gradient(#555 0 25%, #777 0 50%) 0 0 / 24px 24px' : '';
  save();
};

export const SAVE_IDS = ['sensHead', 'sensBody', 'smooth', 'sensMouth', 'micGain', 'micGate', 'sensArm', 'camBody', 'camHands', 'faceFrom', 'bodyFrom', 'mirror', 'flipX', 'flipY', 'flipZ', 'autoBlink', 'idle', 'breath', 'physics', 'bgMode', 'bgColor'];
function save() { try { const o = {}; SAVE_IDS.forEach((id) => { const el = $('#' + id); o[id] = el.type === 'checkbox' ? el.checked : el.value; }); localStorage.setItem('dummytuber', JSON.stringify(o)); } catch (e) {} }
try { const o = JSON.parse(localStorage.getItem('dummytuber') || '{}'); SAVE_IDS.forEach((id) => { if (id in o) { const el = $('#' + id); if (el.type === 'checkbox') el.checked = o[id]; else el.value = o[id]; } }); } catch (e) {}
SAVE_IDS.forEach((id) => $('#' + id).addEventListener('change', save));
$('#bgMode').onchange();
