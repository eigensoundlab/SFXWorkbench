// SPDX-License-Identifier: Apache-2.0
/**
 * Video import dialog: pick the part of a video's sound you want.
 * The video plays with its picture (when the browser can show it) above the waveform of its decoded sound. Drag on the
 * waveform to select, or press I and O while it plays; add selections as takes; import the takes, the selection or the
 * whole sound. Opened by importFiles() in files.js for every video; resolves with the sounds it added ([] if cancelled).
 */
import * as D from '../dsp/index.js';
import { $, h, playIcon, toast } from './dom.js';
import { S, newSound } from './state.js';
import { fmtDur, khz, chLabel } from './format.js';
import { drawWave } from './draw.js';
import { play, stop } from './audio.js';

let V = null; // the open dialog's state
let pictureHandler = null; // set by the Picture module through the host: "Work to picture"

/** Show "Work to picture" in the dialog; fn(file, decoded) receives the video and its decoded sound. */
export function setPictureHandler(fn) { pictureHandler = fn; }

const base = name => name.replace(/\.[^.]+$/, '');
const secs = n => fmtDur(n / V.dec.sr);

function draw() {
  if (!V) return;
  const t = V.picture ? Math.round(V.video.currentTime * V.dec.sr) : null;
  drawWave($('#vid-wave'), { sr: V.dec.sr, ch: V.dec.ch }, {
    key: 'vid' + V.key, sel: V.sel, playhead: V.picture && (!V.video.paused || t > 0) ? t : null, waveOnly: true,
    regions: V.takes.length ? V.takes : null,
  });
}

function renderInfo() {
  const n = D.len(V.dec.ch), el = $('#vid-sel');
  el.textContent = V.sel ? `Selection ${secs(V.sel.a)}–${secs(V.sel.b)} s (${secs(V.sel.b - V.sel.a)} s)` : `Whole sound ${secs(n)} s. Drag on the waveform to select.`;
  $('#vid-import-sel').disabled = !V.sel;
  $('#vid-add-take').disabled = !V.sel;
  $('#vid-import-takes').disabled = !V.takes.length;
  $('#vid-import-takes').textContent = V.takes.length ? `Import ${V.takes.length} take${V.takes.length === 1 ? '' : 's'}` : 'Import takes';
  $('#vid-takes').replaceChildren(...V.takes.map((r, i) => h('li', {},
    h('button', { class: 'icon-btn play', type: 'button', title: `Play take ${i + 1}`, 'aria-label': `Play take ${i + 1}`, onclick: () => playRange(r) }, playIcon()),
    `${String(i + 1).padStart(2, '0')} · ${secs(r.a)} s, ${secs(r.b - r.a)} s`,
    h('button', { class: 'lib-del', type: 'button', title: 'Remove this take', 'aria-label': `Remove take ${i + 1}`, onclick: () => { V.takes.splice(i, 1); renderInfo(); draw(); } }, '×'))));
}

function playRange(r) {
  if (V.picture) {
    V.stopAt = r ? r.b / V.dec.sr : null;
    V.video.currentTime = (r ? r.a : 0) / V.dec.sr;
    V.video.play().catch(() => {});
  } else play({ sr: V.dec.sr, ch: V.dec.ch }, r ? r.a : 0, r ? r.b : null, 'vid');
}

function togglePlay() {
  if (V.picture) {
    if (!V.video.paused) { V.video.pause(); return; }
    V.stopAt = V.sel ? V.sel.b / V.dec.sr : null;
    const t = Math.round(V.video.currentTime * V.dec.sr);
    if (V.sel && (t < V.sel.a || t >= V.sel.b - 1)) V.video.currentTime = V.sel.a / V.dec.sr;
    V.video.play().catch(() => {});
  } else playRange(V.sel);
}

function mark(which) {
  const n = D.len(V.dec.ch), t = V.picture ? Math.round(V.video.currentTime * V.dec.sr) : (V.sel ? V.sel[which === 'in' ? 'a' : 'b'] : 0);
  const a = which === 'in' ? t : V.sel ? V.sel.a : 0, b = which === 'out' ? t : V.sel ? V.sel.b : n;
  V.sel = b - a > 1 ? { a: Math.min(a, b), b: Math.max(a, b) } : null;
  renderInfo(); draw();
}

function finish(sounds) {
  if (!V) return;
  const done = V.resolve;
  stop(false);
  V.video.pause(); V.video.removeAttribute('src'); V.video.load();
  URL.revokeObjectURL(V.url);
  cancelAnimationFrame(V.raf);
  V = null;
  const dlg = $('#vid-dlg');
  if (dlg.open) dlg.close();
  done(sounds);
}

function importRanges(ranges, label) {
  const b0 = base(V.name), sr = V.dec.sr, out = [];
  ranges.forEach((r, i) => {
    const ch = r ? D.extract(V.dec.ch, r.a, r.b, 5, sr) : V.dec.ch.map(c => c.slice());
    const name = ranges.length > 1 ? `${b0}_take${String(i + 1).padStart(2, '0')}` : r ? `${b0}_from_${fmtDur(r.a / sr).replace('.', 's')}` : `${b0} (video)`;
    const s = newSound(name, sr, ch, V.dec.bits, V.dec.isFloat, 'file');
    S.sounds.push(s); out.push(s);
  });
  toast(`Added ${label} from ${V.name} · ${khz(sr)} kHz${V.dec.codec ? ' · ' + V.dec.codec : ''}${V.dec.audioTracks > 1 ? ` · 1 of its ${V.dec.audioTracks} sound tracks` : ''}.`);
  finish(out);
}

/**
 * Open the dialog for a video file whose sound is already decoded (decodeFile() result).
 * @returns {Promise<object[]>} the sounds added to S.sounds (the caller selects and renders)
 */
export function openVideoImport(file, dec) {
  if (V) finish([]);
  const dlg = $('#vid-dlg'), video = $('#vid-el');
  return new Promise(resolve => {
    V = { file, dec, name: file.name, key: Math.random().toString(36).slice(2), sel: null, takes: [], video, picture: true, stopAt: null, url: URL.createObjectURL(file), resolve, raf: 0 };
    $('#vid-title').textContent = file.name;
    $('#vid-info').textContent = `${fmtDur(D.len(dec.ch) / dec.sr)} s · ${khz(dec.sr)} kHz · ${chLabel(dec.ch.length)}${dec.codec ? ' · ' + dec.codec : ''}`;
    $('#vid-nopic').hidden = true; video.hidden = false;
    $('#vid-picture').hidden = !pictureHandler;
    video.src = V.url;
    renderInfo();
    dlg.showModal();
    requestAnimationFrame(draw);
    const tick = () => { if (!V) return; if (V.picture && V.stopAt != null && V.video.currentTime >= V.stopAt) { V.video.pause(); V.stopAt = null; } draw(); V.raf = requestAnimationFrame(tick); };
    V.raf = requestAnimationFrame(tick);
  });
}

/** Wire the dialog once at start-up. */
export function initVideoImport() {
  const dlg = $('#vid-dlg'), video = $('#vid-el'), cv = $('#vid-wave');
  video.addEventListener('error', () => { if (!V) return; V.picture = false; video.hidden = true; $('#vid-nopic').hidden = false; });
  // Picture the browser cannot show (or a sound-only stream): hide the frame, keep the element for playback.
  video.addEventListener('loadedmetadata', () => { if (V && !video.videoWidth) { video.hidden = true; $('#vid-nopic').hidden = false; } });

  let drag = null;
  cv.addEventListener('pointerdown', e => {
    if (!V) return;
    cv.setPointerCapture(e.pointerId);
    const r = cv.getBoundingClientRect(), n = D.len(V.dec.ch), toS = x => Math.round(D.clamp((x - r.left) / r.width, 0, 1) * n);
    drag = { x0: e.clientX, s0: toS(e.clientX), toS, moved: false };
  });
  cv.addEventListener('pointermove', e => {
    if (!drag || !V) return;
    if (Math.abs(e.clientX - drag.x0) > 3) drag.moved = true;
    if (!drag.moved) return;
    const s1 = drag.toS(e.clientX);
    V.sel = Math.abs(s1 - drag.s0) > 1 ? { a: Math.min(drag.s0, s1), b: Math.max(drag.s0, s1) } : null;
    renderInfo(); draw();
  });
  const end = () => {
    if (!drag || !V) { drag = null; return; }
    if (!drag.moved) { V.sel = null; if (V.picture) video.currentTime = drag.s0 / V.dec.sr; renderInfo(); draw(); }
    drag = null;
  };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);

  $('#vid-play').onclick = () => V && togglePlay();
  $('#vid-in').onclick = () => V && mark('in');
  $('#vid-out').onclick = () => V && mark('out');
  $('#vid-add-take').onclick = () => { if (!V || !V.sel) return; V.takes.push(V.sel); V.takes.sort((x, y) => x.a - y.a); V.sel = null; renderInfo(); draw(); };
  $('#vid-import-takes').onclick = () => V && V.takes.length && importRanges(V.takes, `${V.takes.length} take${V.takes.length === 1 ? '' : 's'}`);
  $('#vid-import-sel').onclick = () => V && V.sel && importRanges([V.sel], 'the selection');
  $('#vid-import-all').onclick = () => V && importRanges([null], 'the whole sound');
  $('#vid-cancel').onclick = () => finish([]);
  $('#vid-picture').onclick = () => { if (!V || !pictureHandler) return; const { file, dec } = V; finish([]); pictureHandler(file, dec); };
  $('#vid-close').onclick = () => finish([]);
  dlg.addEventListener('cancel', e => { e.preventDefault(); finish([]); }); // Esc
  dlg.addEventListener('keydown', e => {
    if (!V || e.ctrlKey || e.metaKey || e.altKey || (e.target.matches && e.target.matches('input, select, textarea'))) return;
    const k = e.key.toLowerCase();
    if (e.code === 'Space') { e.preventDefault(); e.stopPropagation(); togglePlay(); }
    else if (k === 'i') { e.preventDefault(); mark('in'); }
    else if (k === 'o') { e.preventDefault(); mark('out'); }
    else if (k === 't' && V.sel) { e.preventDefault(); $('#vid-add-take').click(); }
  });
  new ResizeObserver(() => draw()).observe(cv);
}

/** True while the dialog is open (the page's own keyboard shortcuts stay quiet). */
export const videoImportOpen = () => !!V;
