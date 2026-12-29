// The page itself: finding elements, short messages, and the pages of the panel on the right.
export const $ = (s) => document.querySelector(s);
export const OBS_PAGE = new URLSearchParams(location.search).get('obs') === '1';     // opened by OBS: shows what the DummyTuber window sends
if (OBS_PAGE) document.documentElement.classList.add('obs');
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const toast = (msg) => { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2200); };
// the pages on the right: the icon rail shows one at a time. Opening a section from code brings up its page.
const pageParts = [...document.querySelectorAll('#panel > details[data-page]')];
function showPage(name) {
  for (const d of pageParts) { d.open = d.dataset.page === name; d.classList.toggle('here', d.open); }
  document.querySelectorAll('#rail button').forEach((b) => { b.classList.toggle('on', b.dataset.go === name); b.setAttribute('aria-current', b.dataset.go === name ? 'page' : 'false'); });
  $('#panel').scrollTop = 0; try { localStorage.setItem('dt_page', name); } catch (e) { /* private window */ }
}
for (const d of pageParts) { d.firstElementChild.tabIndex = -1; d.addEventListener('toggle', () => { if (d.open && !d.classList.contains('here')) showPage(d.dataset.page); }); }
document.querySelectorAll('#rail button').forEach((b) => { b.onclick = () => showPage(b.dataset.go); });
{ let was = null; try { was = localStorage.getItem('dt_page'); } catch (e) { /* private window */ } showPage(pageParts.some((d) => d.dataset.page === was) && was !== 'rig' ? was : 'model'); }
export const status = (msg) => { $('#status').textContent = msg; };

// Names from model files, chat and rules, made safe to put in the page
export const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
