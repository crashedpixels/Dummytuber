// Recording a video.
import { $ } from './page.js';
import { canvas } from './draw.js';

let rec = null;
$('#btnRec').onclick = () => {
  if (rec) { rec.stop(); return; }
  const chunks = []; const stream = canvas.captureStream(60);
  const type = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm';
  rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6 });
  rec.ondataavailable = (e) => chunks.push(e.data);
  rec.onstop = () => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(chunks, { type: 'video/webm' }));
    a.download = 'dummytuber-' + new Date().toISOString().replace(/[:.]/g, '-') + '.webm'; a.click();
    rec = null; $('#btnRec').classList.remove('on'); $('#btnRec').textContent = 'Record video'; $('#recInfo').textContent = '';
  };
  rec.start(); $('#btnRec').classList.add('on'); $('#btnRec').textContent = 'Stop recording'; $('#recInfo').textContent = 'recording...';
};
