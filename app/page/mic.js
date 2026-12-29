// Moves the mouth with your voice.
import { $, clamp, toast } from './page.js';

const mic = { on: false, an: null, buf: null, level: 0 };
$('#btnMic').onclick = async () => {
  if (mic.on) { mic.on = false; mic.stream.getTracks().forEach((t) => t.stop()); $('#btnMic').classList.remove('on'); return; }
  try {
    mic.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const ac = new AudioContext(); const src = ac.createMediaStreamSource(mic.stream);
    mic.an = ac.createAnalyser(); mic.an.fftSize = 1024; src.connect(mic.an); mic.buf = new Float32Array(mic.an.fftSize);
    mic.on = true; $('#btnMic').classList.add('on');
  } catch (e) { toast('Microphone unavailable: ' + e.message); }
};
export function micLevel() {
  if (!mic.on) return 0;
  mic.an.getFloatTimeDomainData(mic.buf);
  let s = 0; for (const v of mic.buf) s += v * v;
  const rms = Math.sqrt(s / mic.buf.length);
  const lv = clamp((rms - +$('#micGate').value) * +$('#micGain').value, 0, 1);
  mic.level = lv > mic.level ? lv : mic.level * 0.82 + lv * 0.18;
  $('#micLevel').style.width = (mic.level * 100).toFixed(0) + '%';
  return mic.level;
}
