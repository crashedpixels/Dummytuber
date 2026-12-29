// The buttons that save your settings and rules to a file, and load them again.
import { $, toast } from './page.js';
import { exportSettings, importSettings } from '../settings/backup.js';

$('#bkSave').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(exportSettings(localStorage), null, 1)], { type: 'application/json' }));
  a.download = `DummyTuber-settings-${new Date().toLocaleDateString('sv')}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
};
$('#bkLoad').onclick = () => $('#bkFile').click();
$('#bkFile').onchange = async (e) => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  let data; try { data = JSON.parse(await file.text()); } catch (err) { data = null; }
  if (!confirm('Replace your settings and rules with the ones in this file? DummyTuber reloads the page.')) return;
  try { importSettings(localStorage, data); } catch (err) { toast(err.message); return; }
  location.reload();
};
