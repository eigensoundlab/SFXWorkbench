// SPDX-License-Identifier: Apache-2.0
/**
 * Picture module: sound to picture. A video plays above a timeline whose first track is the video's own sound (the
 * guide: volume, mute, solo, and a listening switch between guide and design for comparison), then tracks of placed
 * sounds and markers. Sounds come from the library, or are generated into the picture with the Generate tab's current
 * engine: one per marker (hits, each a slightly different take) or filling the selected range (Texture, or Reaction
 * following the picture's motion or the guide's level). Saves and opens REAPER projects with the video and sounds.
 * Uses the app only through the host interface (src/app/host.js); the pure part is model.js.
 */
import * as D from '../../dsp/index.js';
import * as M from './model.js';

const ROW = { ruler: 24, guide: 56, track: 56 };
const MOTION_RATE = 15;
const ZIP_VIDEO_MAX = 1024 ** 3;

let H = null, P = M.newProject(), el = {}, root = null;
let video = null, videoUrl = null, videoFile = null, picOk = false;
let view = { t0: 0, t1: 10 }, play = null, drag = null, busy = false, gainEdit = false;
const undos = [];
const peakCache = new Map(), bufCache = new Map(), resCache = new Map();

const soundOf = id => (H ? H.sound(id) : null);
const sKey = s => (s ? `${s.id}:${s.ver}` : '');
const mixSr = () => (P.guide ? P.guide.sr : 48000);
const pad = (n, w = 2) => String(n).padStart(w, '0');
const stem = name => String(name).replace(/\.[^.]+$/, '');
const safe = s => String(s || 'sound').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'sound';
const groupName = () => `Picture: ${P.name}`;
function fmtT(t) { t = Math.max(0, t); const m = Math.floor(t / 60); return `${m}:${(t - m * 60).toFixed(3).padStart(6, '0')}`; }
const end = () => Math.max(M.projectEnd(P, soundOf), 1);

/* ---------- undo ---------- */

function pushUndo() { undos.push(M.snapshot(P)); if (undos.length > 60) undos.shift(); }
function undo() {
  if (!undos.length) { H.toast('Nothing to undo in Picture.'); return; }
  M.restore(P, undos.pop());
  changed();
}

/* ---------- playback: the guide and every track on its own gain, the picture following the audio clock ---------- */

function audioBuffer(key, ch, sr) {
  const hit = bufCache.get(key);
  if (hit) return hit;
  const ac = H.audioContext(), n = Math.max(1, D.len(ch));
  const buf = ac.createBuffer(ch.length, n, sr);
  ch.forEach((c, i) => buf.copyToChannel(c, i));
  if (bufCache.size > 24) bufCache.clear();
  bufCache.set(key, buf);
  return buf;
}
const resampled = (s, sr) => {
  const k = `${sKey(s)}@${sr}`;
  if (!resCache.has(k)) { if (resCache.size > 200) resCache.clear(); resCache.set(k, s.sr === sr ? s.ch : D.resample(s.ch, s.sr, sr)); }
  return resCache.get(k);
};
const trackKey = t => `t${t.id}|${mixSr()}|` + t.items.map(i => `${sKey(soundOf(i.snd))}@${i.pos.toFixed(5)}:${i.gain}`).join(',');

const pos = () => (play ? Math.max(play.from, play.from + play.ac.currentTime - play.at) : P.cursor);

function gainOf(part, on) { return on ? D.dbToLin(part.gain || 0) : 0; }
function applyGains() {
  if (!play) return;
  const a = M.audible(P), now = play.ac.currentTime;
  if (play.nodes.guide && P.guide) play.nodes.guide.g.gain.setTargetAtTime(gainOf(P.guide, a.guide), now, 0.012);
  for (const t of P.tracks) { const n = play.nodes[t.id]; if (n) n.g.gain.setTargetAtTime(gainOf(t, a.tracks[t.id]), now, 0.012); }
}

function startPlay(from = P.cursor) {
  stopPlay(false);
  H.stopPlayback();
  let ac;
  try { ac = H.audioContext(); } catch (e) { H.toast('Audio playback is not available in this browser.', 'err'); return; }
  const sr = mixSr(), total = end();
  if (from >= total - 0.01) from = 0;
  const at = ac.currentTime + 0.08, nodes = {}, a = M.audible(P);
  const bus = (key, buf, gain) => {
    const g = ac.createGain(); g.gain.value = gain; g.connect(ac.destination);
    if (from < buf.duration) { const src = ac.createBufferSource(); src.buffer = buf; src.connect(g); src.start(at, from); return { src, g }; }
    return { src: null, g };
  };
  if (P.guide) nodes.guide = bus('guide', audioBuffer(`guide:${P.guide.key}`, P.guide.ch, P.guide.sr), gainOf(P.guide, a.guide));
  for (const t of P.tracks) {
    if (!t.items.length) continue;
    const k = trackKey(t);
    const buf = bufCache.get(k) || audioBuffer(k, M.mixTrack(t, soundOf, sr, null, resampled), sr);
    nodes[t.id] = bus(k, buf, gainOf(t, a.tracks[t.id]));
  }
  play = { ac, at, from, nodes, total, raf: 0 };
  if (picOk) {
    video.currentTime = Math.min(from, video.duration || from);
    setTimeout(() => { if (play) video.play().catch(() => {}); }, 80);
  }
  el.play.textContent = '❚❚ Pause';
  el.play.setAttribute('aria-pressed', 'true');
  const tick = () => {
    if (!play) return;
    const t = pos();
    if (t >= play.total) { stopPlay(true, play.total); return; }
    if (picOk && !video.paused && Math.abs(video.currentTime - t) > 0.12) video.currentTime = t;
    if (t > view.t1 || t < view.t0) { const span = view.t1 - view.t0; view.t0 = Math.max(0, t - span * 0.1); view.t1 = view.t0 + span; }
    draw(); renderTime(t);
    play.raf = requestAnimationFrame(tick);
  };
  play.raf = requestAnimationFrame(tick);
}

function stopPlay(keep = true, at = null) {
  if (!play) return;
  const t = at ?? pos();
  for (const n of Object.values(play.nodes)) { try { if (n.src) n.src.stop(); } catch (e) { /* already stopped */ } n.g.disconnect(); }
  cancelAnimationFrame(play.raf);
  play = null;
  if (video && !video.paused) video.pause();
  if (keep) { P.cursor = t; seekPicture(t); }
  if (el.play) { el.play.textContent = '▶ Play'; el.play.setAttribute('aria-pressed', 'false'); }
  draw(); renderTime();
}
const togglePlay = () => (play ? stopPlay() : startPlay());

function seekPicture(t) { if (picOk && video.readyState >= 1) video.currentTime = Math.min(t, video.duration || t); }
function setCursor(t) {
  P.cursor = D.clamp(t, 0, end());
  if (play) startPlay(P.cursor); else { seekPicture(P.cursor); draw(); renderTime(); }
}

/** Something that changes the mix or the timeline happened: redraw, and restart playback from where it is. */
function changed() {
  renderHeads(); renderMarkers(); renderInfo(); draw();
  if (play) startPlay(pos());
}

/* ---------- timeline drawing ---------- */

function rows() {
  const r = [{ kind: 'ruler', y: 0, h: ROW.ruler }];
  let y = ROW.ruler;
  r.push({ kind: 'guide', y, h: ROW.guide }); y += ROW.guide;
  for (const t of P.tracks) { r.push({ kind: 'track', track: t, y, h: ROW.track }); y += ROW.track; }
  return { list: r, height: y };
}

/** Peak envelope of a sound (max absolute value, all channels, per 64 samples), cached by sound version. */
function peaks(key, ch) {
  if (peakCache.has(key)) return peakCache.get(key);
  const n = D.len(ch), hop = 64, m = Math.ceil(n / hop), p = new Float32Array(m);
  for (const c of ch) for (let k = 0; k < m; k++) { let mx = p[k]; for (let i = k * hop, e = Math.min(n, i + hop); i < e; i++) { const v = c[i] < 0 ? -c[i] : c[i]; if (v > mx) mx = v; } p[k] = mx; }
  if (peakCache.size > 300) peakCache.clear();
  peakCache.set(key, p);
  return p;
}

function drawSound(g, key, ch, sr, at, x0, x1, y, h, W, color) {
  const p = peaks(key, ch), span = view.t1 - view.t0, mid = y + h / 2, amp = h / 2 - 3;
  g.fillStyle = color;
  for (let x = Math.max(0, Math.floor(x0)); x < Math.min(W, Math.ceil(x1)); x++) {
    const ta = view.t0 + x / W * span - at, tb = ta + span / W;
    const i0 = Math.max(0, Math.floor(ta * sr / 64)), i1 = Math.min(p.length, Math.ceil(tb * sr / 64));
    let mx = 0;
    for (let i = i0; i < i1; i++) if (p[i] > mx) mx = p[i];
    if (mx > 0) { const hh = Math.max(1, Math.min(1, mx) * amp); g.fillRect(x, mid - hh, 1, hh * 2); }
  }
}

function niceStep(span, W) {
  const want = span / Math.max(1, W / 80);
  for (const s of [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600]) if (s >= want) return s;
  return 1200;
}

function draw() {
  const cv = el.cv;
  if (!cv || !root || root.hidden) return;
  const { list, height } = rows();
  cv.style.height = height + 'px';
  const dpr = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth;
  if (!W) return;
  const pw = Math.round(W * dpr), ph = Math.round(height * dpr);
  if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
  const g = cv.getContext('2d'), T = H.tokens(), span = view.t1 - view.t0, X = t => (t - view.t0) / span * W;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = T.well; g.fillRect(0, 0, W, height);
  g.font = '10px "IBM Plex Mono", monospace';
  // ruler
  const step = niceStep(span, W);
  g.fillStyle = T.line; g.fillRect(0, ROW.ruler - 1, W, 1);
  for (let t = Math.ceil(view.t0 / step) * step; t <= view.t1 + 1e-9; t += step) {
    const x = Math.round(X(t));
    g.fillStyle = T.line; g.fillRect(x, ROW.ruler - 7, 1, 6);
    g.fillStyle = T.muted; g.fillText(step < 1 ? fmtT(t).replace(/0+$/, '').replace(/\.$/, '') : fmtT(t).slice(0, -4), x + 3, 11);
  }
  // rows
  for (const r of list) {
    if (r.kind === 'ruler') continue;
    g.fillStyle = T.line; g.fillRect(0, r.y + r.h - 1, W, 1);
    if (r.kind === 'guide') {
      if (P.guide) {
        const dim = !M.audible(P).guide;
        g.globalAlpha = dim ? 0.35 : 1;
        drawSound(g, `guide:${P.guide.key}`, P.guide.ch, P.guide.sr, 0, X(0), X(D.len(P.guide.ch) / P.guide.sr), r.y, r.h - 1, W, T.wave);
        g.globalAlpha = 1;
      } else { g.fillStyle = T.muted; g.fillText(P.video ? 'This video has no sound the browser can decode.' : 'The video\'s own sound goes here.', 8, r.y + r.h / 2 + 3); }
      continue;
    }
    const t = r.track, k = P.tracks.indexOf(t), color = T.layers[k % T.layers.length], dim = !M.audible(P).tracks[t.id];
    if (t.id === P.selTrack) { g.fillStyle = T.accent; g.globalAlpha = 0.06; g.fillRect(0, r.y, W, r.h - 1); g.globalAlpha = 1; }
    for (const it of t.items) {
      const s = soundOf(it.snd), dur = M.soundDur(s);
      const x0 = X(it.pos), x1 = X(it.pos + Math.max(dur, 0.001));
      if (x1 < 0 || x0 > W) continue;
      g.globalAlpha = dim ? 0.3 : 1;
      g.fillStyle = color; g.globalAlpha *= 0.16; g.fillRect(x0, r.y + 2, Math.max(2, x1 - x0), r.h - 5); g.globalAlpha = dim ? 0.3 : 1;
      if (s) drawSound(g, sKey(s), s.ch, s.sr, it.pos, x0, x1, r.y + 12, r.h - 15, W, color);
      g.strokeStyle = it.id === P.selItem ? T.accent : color; g.lineWidth = it.id === P.selItem ? 2 : 1;
      g.strokeRect(Math.round(x0) + 0.5, r.y + 2.5, Math.max(2, Math.round(x1 - x0) - 1), r.h - 6);
      g.save(); g.beginPath(); g.rect(x0, r.y, Math.max(0, x1 - x0 - 3), r.h); g.clip();
      g.fillStyle = T.ink; g.fillText(s ? s.name : '(removed from the library)', Math.max(x0, 0) + 4, r.y + 12);
      g.restore();
      g.globalAlpha = 1;
    }
  }
  // selection, markers, playhead
  if (P.sel) {
    const a = X(P.sel.a), b = X(P.sel.b);
    g.fillStyle = T.accent; g.globalAlpha = 0.16; g.fillRect(a, 0, b - a, height); g.globalAlpha = 1;
    g.fillRect(Math.round(a), 0, 1.5, height); g.fillRect(Math.round(b) - 1, 0, 1.5, height);
  }
  for (const m of P.markers) {
    const x = Math.round(X(m.t));
    if (x < -40 || x > W + 4) continue;
    g.fillStyle = T.muted;
    for (let y = ROW.ruler; y < height; y += 6) g.fillRect(x, y, 1, 3);
    g.fillStyle = T.ink; g.beginPath(); g.moveTo(x, ROW.ruler - 1); g.lineTo(x + 7, ROW.ruler - 8); g.lineTo(x, ROW.ruler - 15); g.closePath(); g.fill();
    if (m.name) { g.fillStyle = T.ink; g.fillText(m.name, x + 9, ROW.ruler - 4); }
  }
  const at = X(pos());
  g.fillStyle = T.accent; g.fillRect(Math.round(at) - 1, 0, 2, height);
}

/* ---------- timeline interaction ---------- */

function rowAt(y) { return rows().list.find(r => y >= r.y && y < r.y + r.h) || null; }
function itemAt(track, t) {
  for (let i = track.items.length - 1; i >= 0; i--) { const it = track.items[i], d = M.soundDur(soundOf(it.snd)); if (t >= it.pos && t <= it.pos + Math.max(d, 0.02)) return it; }
  return null;
}
/** Snap a time to markers, the playhead, the selection and item starts within 6 px (Alt turns snapping off). */
function snap(t, W, alt, except = null) {
  if (alt) return t;
  const span = view.t1 - view.t0, tol = 6 / W * span;
  const cand = [P.cursor, ...P.markers.map(m => m.t), ...(P.sel ? [P.sel.a, P.sel.b] : [])];
  for (const tr of P.tracks) for (const it of tr.items) if (it !== except) cand.push(it.pos);
  let best = t, bd = tol;
  for (const c of cand) { const d = Math.abs(c - t); if (d < bd) { bd = d; best = c; } }
  return best;
}

function initTimeline() {
  const cv = el.cv;
  const tAt = e => { const r = cv.getBoundingClientRect(); return view.t0 + D.clamp((e.clientX - r.left) / r.width, 0, 1) * (view.t1 - view.t0); };
  cv.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    cv.setPointerCapture(e.pointerId);
    const r = cv.getBoundingClientRect(), row = rowAt(e.clientY - r.top), t = tAt(e);
    drag = { x0: e.clientX, t0: t, moved: false, row, W: r.width };
    if (row && row.kind === 'track') {
      P.selTrack = row.track.id;
      const it = itemAt(row.track, t);
      if (it) { drag.item = it; drag.pos0 = it.pos; drag.undo = M.snapshot(P); P.selItem = it.id; }
      else P.selItem = null;
      renderHeads(); renderInfo();
    }
    draw();
  });
  cv.addEventListener('pointermove', e => {
    if (!drag) return;
    if (Math.abs(e.clientX - drag.x0) > 3) drag.moved = true;
    if (!drag.moved) return;
    const t = tAt(e);
    if (drag.item) {
      const want = Math.max(0, drag.pos0 + (t - drag.t0));
      drag.item.pos = snap(want, drag.W, e.altKey, drag.item);
    } else if (!drag.row || drag.row.kind !== 'ruler') {
      const a = snap(drag.t0, drag.W, e.altKey), b = snap(t, drag.W, e.altKey);
      P.sel = Math.abs(b - a) > 0.005 ? { a: Math.min(a, b), b: Math.max(a, b) } : null;
      renderInfo();
    } else setCursor(t);
    draw();
  });
  const up = e => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.item && d.moved) {
      undos.push(d.undo); if (undos.length > 60) undos.shift();
      const tr = P.tracks.find(x => x.items.includes(d.item)); if (tr) tr.items.sort((a, b) => a.pos - b.pos);
      changed(); return;
    }
    if (!d.moved) {
      if (!d.item) P.sel = null;
      setCursor(snap(d.t0, d.W, e.altKey));
      renderInfo();
    }
    draw();
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', e => {
    const r = cv.getBoundingClientRect(), span = view.t1 - view.t0;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      zoom(e.deltaY > 0 ? 1.25 : 0.8, view.t0 + (e.clientX - r.left) / r.width * span);
    } else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      e.preventDefault();
      scroll(((e.shiftKey ? e.deltaY : 0) + e.deltaX) / r.width * span);
    }
  }, { passive: false });
  new ResizeObserver(() => draw()).observe(cv);
}

function zoom(f, around = (view.t0 + view.t1) / 2) {
  const span = D.clamp((view.t1 - view.t0) * f, 0.2, Math.max(end(), 10) * 1.2);
  view.t0 = Math.max(0, around - (around - view.t0) * span / (view.t1 - view.t0));
  view.t1 = view.t0 + span;
  draw();
}
function scroll(dt) { const span = view.t1 - view.t0; view.t0 = D.clamp(view.t0 + dt, 0, Math.max(0, end() - span * 0.5)); view.t1 = view.t0 + span; draw(); }
function fit() { view = { t0: 0, t1: Math.max(end(), 2) * 1.02 }; draw(); }

/* ---------- side panels: track heads, markers, info ---------- */

function volume(part, label, onInput) {
  return H.h('input', { type: 'range', min: -40, max: 12, step: 0.5, value: part.gain || 0, class: 'pic-vol', 'aria-label': label, title: `${(part.gain || 0).toFixed(1)} dB · double-click for 0 dB`,
    oninput: e => { part.gain = +e.target.value; e.target.title = `${part.gain.toFixed(1)} dB · double-click for 0 dB`; onInput(); },
    ondblclick: e => { part.gain = 0; e.target.value = 0; onInput(); } });
}
function toggle(text, pressed, label, onClick) {
  return H.h('button', { type: 'button', class: 'pic-ms', 'aria-pressed': pressed ? 'true' : 'false', 'aria-label': label, title: label, onclick: onClick }, text);
}

function renderHeads() {
  const h = H.h, kids = [h('div', { class: 'pic-h pic-h-ruler', style: `height:${ROW.ruler}px` }, h('span', { class: 'hint', text: 'Markers · time' }))];
  const g = P.guide;
  kids.push(h('div', { class: 'pic-h', style: `height:${ROW.guide}px` },
    h('div', { class: 'pic-h-name' }, h('b', { text: 'Guide' }), h('span', { class: 'hint', text: ' video sound' })),
    g ? h('div', { class: 'pic-h-ctl' },
      volume(g, 'Guide volume', () => { applyGains(); }),
      toggle('M', g.mute, 'Mute the guide', () => { g.mute = !g.mute; applyGains(); renderHeads(); draw(); }),
      toggle('S', g.solo, 'Solo the guide', () => { g.solo = !g.solo; applyGains(); renderHeads(); draw(); })) : null));
  for (const t of P.tracks) {
    const sel = t.id === P.selTrack;
    kids.push(h('div', { class: 'pic-h' + (sel ? ' is-sel' : ''), style: `height:${ROW.track}px`, onpointerdown: e => { if (e.target.closest('input,button')) return; P.selTrack = t.id; renderHeads(); draw(); } },
      h('div', { class: 'pic-h-name' }, h('input', { type: 'text', value: t.name, 'aria-label': 'Track name', spellcheck: 'false', onchange: e => { t.name = e.target.value.trim() || t.name; } })),
      h('div', { class: 'pic-h-ctl' },
        volume(t, `Volume of ${t.name}`, () => { applyGains(); }),
        toggle('M', t.mute, `Mute ${t.name}`, () => { t.mute = !t.mute; applyGains(); renderHeads(); draw(); }),
        toggle('S', t.solo, `Solo ${t.name}`, () => { t.solo = !t.solo; applyGains(); renderHeads(); draw(); }),
        h('button', { type: 'button', class: 'pic-ms', 'aria-label': `Remove the track ${t.name}`, title: 'Remove this track (Ctrl+Z brings it back)', onclick: () => { pushUndo(); M.removeTrack(P, t.id); changed(); } }, '×'))));
  }
  el.heads.replaceChildren(...kids);
  for (const b of el.listen.querySelectorAll('button')) b.setAttribute('aria-pressed', b.dataset.v === P.listen ? 'true' : 'false');
}

function renderMarkers() {
  const h = H.h;
  el.markers.replaceChildren(...P.markers.map((m, i) => h('li', {},
    h('button', { type: 'button', class: 'pic-mtime', title: 'Go to this marker', 'aria-label': `Go to marker ${i + 1}`, onclick: () => setCursor(m.t) }, fmtT(m.t)),
    h('input', { type: 'text', value: m.name, placeholder: 'Name', 'aria-label': `Name of marker ${i + 1}`, spellcheck: 'false', onchange: e => { pushUndo(); m.name = e.target.value; draw(); } }),
    h('button', { type: 'button', class: 'lib-del', 'aria-label': `Remove marker ${i + 1}`, title: 'Remove this marker', onclick: () => { pushUndo(); P.markers.splice(P.markers.indexOf(m), 1); changed(); } }, '×'))));
  el.mcount.textContent = P.markers.length ? `${P.markers.length} marker${P.markers.length === 1 ? '' : 's'}` : 'none yet: press M while the picture plays';
}

function renderTime(t = pos()) { el.time.textContent = `${fmtT(t)} / ${fmtT(end())}`; }

function renderInfo() {
  const f = P.selItem ? M.findItem(P, P.selItem) : null;
  el.sel.textContent = P.sel ? `Selection ${fmtT(P.sel.a)}–${fmtT(P.sel.b)} (${(P.sel.b - P.sel.a).toFixed(3)} s)` : 'No selection: drag on the timeline, or press I and O';
  el.itemBox.hidden = !f;
  if (f) {
    const s = soundOf(f.item.snd);
    el.itemName.textContent = s ? `${s.name} at ${fmtT(f.item.pos)}` : 'A sound that was removed from the library';
    el.itemGain.value = f.item.gain || 0;
    el.itemGainOut.textContent = `${(f.item.gain || 0).toFixed(1)} dB`;
    el.newTake.disabled = !f.item.gen;
    el.newTake.title = f.item.gen ? 'Render this generated sound again with a new seed, in the same place' : 'Only sounds placed by Hits at markers or Fill selection can be made again';
  }
  const g = H.generator();
  el.genInfo.textContent = `Generate tab: ${g.engineName}${g.type ? ' · ' + g.type : ''}`;
  const fills = g.engine === 'texture' || g.engine === 'reaction';
  el.fill.disabled = !fills;
  el.fill.title = fills ? 'Generate one sound that fills the selected range' : 'Fill works with the Texture and Reaction engines; choose one in the Generate tab';
  el.driveRow.hidden = g.engine !== 'reaction';
  el.incVideo.parentElement.hidden = !videoFile;
  if (videoFile) el.incVideoText.textContent = `Include the video file (${(videoFile.size / 1024 ** 2).toFixed(videoFile.size < 1024 ** 2 * 10 ? 1 : 0)} MB)`;
}

/* ---------- opening a video ---------- */

function setVideo(file) {
  if (videoUrl) URL.revokeObjectURL(videoUrl);
  videoFile = file; picOk = false;
  videoUrl = file ? URL.createObjectURL(file) : null;
  el.empty.hidden = !!file; el.nopic.hidden = true;
  video.hidden = !file;
  if (file) video.src = videoUrl; else { video.removeAttribute('src'); video.load(); }
}

/** Open a video: its picture above the timeline, its sound as the guide. Tracks and markers stay (a new cut of the same scene). */
async function openVideo(file, dec = null) {
  if (busy) return;
  stopPlay();
  let why = '';
  if (!dec) {
    busy = true; H.toast(`Reading ${file.name}…`);
    try { dec = await H.decodeFile(file); } catch (e) { why = e.message; dec = null; } finally { busy = false; }
  }
  const kept = P.tracks.some(t => t.items.length) || P.markers.length;
  P.name = stem(file.name);
  P.video = { name: file.name, size: file.size, dur: dec ? D.len(dec.ch) / dec.sr : 0 };
  P.guide = dec ? { key: Math.random().toString(36).slice(2), sr: dec.sr, ch: dec.ch, bits: dec.bits || 24, isFloat: !!dec.isFloat, gain: 0, mute: false, solo: false } : null;
  setVideo(file);
  H.openTab('pic');
  fit(); changed();
  H.toast(`${file.name} is in Picture${dec ? ', its sound on the guide track' : ''}.${kept ? ' Your tracks and markers stay.' : ''}${why ? ' Its sound could not be read: ' + why + ' You can still place sounds to the picture.' : ''}`, why ? 'err' : undefined);
}

/* ---------- generating into the picture ---------- */

const frame = () => new Promise(r => requestAnimationFrame(() => r()));

function markersInScope() {
  const ms = P.sel ? P.markers.filter(m => m.t >= P.sel.a - 1e-6 && m.t <= P.sel.b + 1e-6) : P.markers;
  return ms;
}

async function hitsAtMarkers() {
  if (busy) return;
  const ms = markersInScope();
  if (!ms.length) { H.toast(P.sel ? 'There are no markers in the selection. Press M while the picture plays to mark each hit.' : 'Add markers first: press M while the picture plays, at every hit.'); return; }
  const g = H.generator(), vary = el.vary.checked, label = g.type || g.engineName, base = g.params.seed || 1;
  busy = true; stopPlay();
  pushUndo();
  const track = M.addTrack(P, `${label} hits`);
  try {
    for (let k = 0; k < ms.length; k++) {
      let p = { ...g.params, seed: ((base - 1 + 97 * (k + 1)) % 999) + 1 };
      if (vary) p = H.vary(g.engine, p);
      const r = H.render(g.engine, p);
      const s = H.addSound({ name: `${safe(label)}_hit${pad(k + 1)}`, sr: r.sr, ch: r.ch, group: groupName() });
      M.addItem(track, { snd: s.id, pos: ms[k].t, gen: { engine: g.engine, type: g.type, params: p } });
      if (k % 4 === 3) { H.toast(`Generating ${k + 1} of ${ms.length}…`); draw(); await frame(); }
    }
    P.selTrack = track.id;
    H.toast(`Placed ${ms.length} ${label} hit${ms.length === 1 ? '' : 's'} at the markers${vary ? ', each a slightly different take' : ''}. They are in the library under ${groupName()}.`);
  } catch (e) {
    console.error(e); H.toast('Could not generate: ' + e.message, 'err');
  } finally { busy = false; changed(); }
}

/** How much the picture moves between a and b: small grey frames read from a second video element. */
async function pictureMotion(a, b) {
  if (!videoUrl || !picOk) throw new Error('This browser cannot read the picture of this video. Follow the guide sound\'s level instead.');
  const v = document.createElement('video');
  v.muted = true; v.preload = 'auto'; v.src = videoUrl;
  await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('The picture could not be read.')); });
  const cv = document.createElement('canvas'); cv.width = 32; cv.height = 18;
  const g = cv.getContext('2d', { willReadFrequently: true });
  const n = Math.max(2, Math.ceil((b - a) * MOTION_RATE) + 1), frames = [];
  for (let k = 0; k < n; k++) {
    const t = Math.min(a + k / MOTION_RATE, (v.duration || b) - 0.001);
    await new Promise(res => { const done = () => { clearTimeout(to); v.removeEventListener('seeked', done); res(); }, to = setTimeout(done, 1500); v.addEventListener('seeked', done); v.currentTime = t; });
    g.drawImage(v, 0, 0, 32, 18);
    frames.push(M.luma(g.getImageData(0, 0, 32, 18).data));
    if (k % 30 === 29) H.toast(`Reading the picture's motion: ${Math.round(k / n * 100)}%…`);
  }
  v.removeAttribute('src'); v.load();
  return M.motionCurve(frames, MOTION_RATE);
}

function guideLevel(a, b) {
  if (!P.guide) throw new Error('There is no guide sound to follow. Follow the picture\'s motion instead.');
  const sr = P.guide.sr, seg = P.guide.ch.map(c => c.subarray(Math.round(a * sr), Math.round(b * sr)));
  const l = D.levelCurve(seg, sr, 100);
  return { values: D.normalizeCurve(l.values), rate: l.rate };
}

async function fillSelection() {
  if (busy) return;
  if (!P.sel) { H.toast('Select a range on the timeline first: drag across it, or press I and O while the picture plays.'); return; }
  const g = H.generator();
  if (g.engine !== 'texture' && g.engine !== 'reaction') { H.toast('Fill works with the Texture and Reaction engines. Choose one in the Generate tab, or use Hits at markers for single sounds.'); return; }
  const { a, b } = P.sel, label = g.type || g.engineName;
  busy = true; stopPlay();
  try {
    let p = { ...g.params }, how = '';
    if (g.engine === 'texture') { p.dur = D.clamp(b - a, 0.2, 60); how = 'for the length of the selection'; }
    else {
      const motion = el.drive.value === 'motion';
      H.toast(motion ? 'Reading the picture\'s motion…' : 'Following the guide sound…');
      const c = motion ? await pictureMotion(a, b) : guideLevel(a, b);
      p = { ...p, driveCurve: c.values, driveRate: c.rate, actionCh: null, action: 0 };
      how = motion ? 'following the picture\'s motion' : 'following the guide sound\'s level';
    }
    const r = H.render(g.engine, p);
    pushUndo();
    const s = H.addSound({ name: `${safe(label)}_fill`, sr: r.sr, ch: r.ch, group: groupName() });
    const track = M.addTrack(P, `${label} fill`);
    const it = M.addItem(track, { snd: s.id, pos: a, gen: { engine: g.engine, type: g.type, params: p } });
    P.selTrack = track.id; P.selItem = it.id;
    H.toast(`Filled the selection with ${label}, ${how}.`);
  } catch (e) {
    console.error(e); H.toast(e.message, 'err');
  } finally { busy = false; changed(); }
}

function newTake() {
  const f = P.selItem ? M.findItem(P, P.selItem) : null;
  if (!f || !f.item.gen) { H.toast('Select a sound placed by Hits at markers or Fill selection to make a new take of it.'); return; }
  const gen = f.item.gen, old = soundOf(f.item.snd);
  let p = { ...gen.params, seed: 1 + Math.floor(Math.random() * 999) };
  if (el.vary.checked) p = H.vary(gen.engine, p);
  try {
    const r = H.render(gen.engine, p);
    pushUndo();
    const s = H.addSound({ name: `${old ? old.name : safe(gen.type)}_b`.replace(/(_b)+$/, '_b'), sr: r.sr, ch: r.ch, group: groupName() });
    f.item.snd = s.id; f.item.gen = { ...gen, params: p };
    changed();
    H.toast('New take in place. Ctrl+Z goes back to the one before.');
  } catch (e) { console.error(e); H.toast('Could not generate: ' + e.message, 'err'); }
}

function addSelectedSound() {
  const s = H.selected();
  if (!s) { H.toast('Select a sound in the library first.'); return; }
  pushUndo();
  let t = P.tracks.find(x => x.id === P.selTrack);
  if (!t) { t = M.addTrack(P, 'Sounds'); P.selTrack = t.id; }
  const it = M.addItem(t, { snd: s.id, pos: P.cursor });
  P.selItem = it.id;
  changed();
}

/* ---------- REAPER: save and open ---------- */

const canPickFolder = () => typeof window.showDirectoryPicker === 'function' && !H.inViewer();

async function fileBytes(f) {
  if (f.kind === 'guide') return D.encodeWav(P.guide.ch, P.guide.sr, P.guide.isFloat ? 32 : P.guide.bits, P.guide.isFloat);
  if (f.kind === 'sound') return H.wavBytes(soundOf(f.id));
  return new Uint8Array(await videoFile.arrayBuffer());
}

async function saveReaper() {
  if (busy) return;
  if (!videoFile && !P.guide && !P.tracks.some(t => t.items.length)) { H.toast('Nothing to save yet: open a video or place some sounds first.'); return; }
  stopPlay();
  const asFolder = el.saveAs.value === 'folder' && canPickFolder();
  let withVideo = !!videoFile && el.incVideo.checked;
  if (withVideo && !asFolder && videoFile.size > ZIP_VIDEO_MAX) withVideo = false;
  const X = M.reaperExport(P, soundOf, { videoFile: videoFile ? videoFile.name : null, time: Date.now() / 1000 });
  const files = X.files.filter(f => f.kind !== 'video' || withVideo);
  const videoLeft = videoFile && !withVideo ? X.files.find(f => f.kind === 'video') : null;
  busy = true;
  try {
    if (asFolder) {
      let parent;
      try { parent = await window.showDirectoryPicker({ id: 'sfxw-reaper', mode: 'readwrite' }); }
      catch (e) { if (e && e.name === 'AbortError') return; throw e; }
      let name = X.name, k = 2;
      for (;;) { try { await parent.getDirectoryHandle(name); name = `${X.name} ${k++}`; } catch (e) { break; } }
      const dir = await parent.getDirectoryHandle(name, { create: true });
      const write = async (fname, data) => { const fh = await dir.getFileHandle(fname, { create: true }), w = await fh.createWritable(); if (data instanceof Blob) await data.stream().pipeTo(w); else { await w.write(data); await w.close(); } };
      H.toast(`Writing ${files.length + 1} files…`);
      await write(X.rppName, new TextEncoder().encode(X.rpp));
      for (const f of files) await write(f.name, f.kind === 'video' ? videoFile : await fileBytes(f));
      H.toast(`Saved the folder ${name}: open ${X.rppName} in REAPER.${videoLeft ? ` Copy ${videoLeft.name} into it, next to the .rpp.` : ''}`);
    } else {
      const entries = [{ name: `${X.name}/${X.rppName}`, data: new TextEncoder().encode(X.rpp) }];
      for (const f of files) entries.push({ name: `${X.name}/${f.name}`, data: await fileBytes(f) });
      await H.saveBytes(`${X.name}.zip`, D.zip(entries), 'application/zip');
      H.toast(`Saved ${X.name}.zip: unzip it and open ${X.rppName} in REAPER.${videoLeft ? ` Copy ${videoLeft.name} into the folder, next to the .rpp${videoFile.size > ZIP_VIDEO_MAX ? ' (it is too large to put in a zip here)' : ''}.` : ''}`);
    }
  } catch (e) {
    console.error(e); H.toast('Could not save the REAPER project: ' + (e.message || e), 'err');
  } finally { busy = false; }
}

/** Open a REAPER project from picked files: a folder (with its subfolders), the .rpp with its files, or a zip. */
async function openReaper(picked) {
  if (busy || !picked.length) return;
  busy = true; stopPlay();
  try {
    const entries = [];
    for (const f of picked) {
      if (/\.zip$/i.test(f.name)) { for (const z of await D.unzip(await f.arrayBuffer())) entries.push({ path: z.name, file: new File([z.data], z.name.split('/').pop()) }); }
      else entries.push({ path: f.webkitRelativePath || f.name, file: f });
    }
    const rpps = entries.filter(e => /\.rpp$/i.test(e.path)).sort((a, b) => a.path.split('/').length - b.path.split('/').length || a.path.localeCompare(b.path));
    if (!rpps.length) throw new Error('There is no .rpp file among the files picked. Pick the project\'s folder, its zip, or the .rpp together with its sounds and video.');
    const rp = rpps[0], dir = rp.path.includes('/') ? rp.path.slice(0, rp.path.lastIndexOf('/') + 1) : '';
    const rel = entries.map(e => (e.path.startsWith(dir) ? e.path.slice(dir.length) : e.path));
    const I = M.reaperImport(await rp.file.text(), M.fileFinder(rel), stem(rp.file.name));
    const Q = M.newProject(I.name), group = `REAPER: ${I.name}`, decoded = new Map();
    let failed = 0, placed = 0;
    const decode = async key => {
      if (!decoded.has(key)) { try { decoded.set(key, await H.decodeFile(entries[key].file)); } catch (e) { console.error(e); decoded.set(key, null); } }
      return decoded.get(key);
    };
    H.toast('Opening the REAPER project…');
    let vfile = null, vdec = null;
    if (I.video) { vfile = entries[I.video.key].file; Q.video = { name: vfile.name, size: vfile.size, dur: 0 }; }
    if (I.guide) {
      const g = await decode(I.guide.key);
      if (g) Q.guide = { key: Math.random().toString(36).slice(2), sr: g.sr, ch: g.ch, bits: g.bits || 24, isFloat: !!g.isFloat, gain: I.guide.gain, mute: I.guide.mute, solo: I.guide.solo };
      else failed++;
    } else if (vfile) {
      try { vdec = await H.decodeFile(vfile); Q.guide = { key: Math.random().toString(36).slice(2), sr: vdec.sr, ch: vdec.ch, bits: vdec.bits || 24, isFloat: !!vdec.isFloat, gain: 0, mute: false, solo: false }; } catch (e) { /* a video without sound we can read: no guide */ }
    }
    const whole = new Map();
    for (const t of I.tracks) {
      const tr = M.addTrack(Q, t.name);
      Object.assign(tr, { gain: t.gain, mute: t.mute, solo: t.solo });
      for (const it of t.items) {
        if (it.mute) continue;
        const dec = await decode(it.key);
        if (!dec) { failed++; continue; }
        const n = D.len(dec.ch), full = !it.reverse && !it.fadeIn && !it.fadeOut && it.soffs < 1e-4 && Math.abs(it.len * dec.sr - n) < dec.sr * 0.002;
        let s = full ? whole.get(it.key) : null;
        if (!s) {
          const ch = full ? dec.ch : M.itemAudio(dec.ch, dec.sr, it);
          s = H.addSound({ name: full ? stem(entries[it.key].file.name) : it.name, sr: dec.sr, ch, bits: dec.bits || 24, isFloat: !!dec.isFloat, origin: 'file', group, chunks: full ? dec.chunks : null });
          if (full) whole.set(it.key, s);
        }
        M.addItem(tr, { snd: s.id, pos: it.pos, gain: it.gain });
        placed++;
      }
    }
    for (const m of I.markers) M.addMarker(Q, m.t, m.name);
    Q.sel = I.sel;
    P = Q; undos.length = 0;
    setVideo(vfile);
    H.openTab('pic'); fit(); changed();
    const notes = [];
    if (I.missing.length) notes.push(`${I.missing.length} file${I.missing.length === 1 ? ' was' : 's were'} not found among the picked files (${I.missing.slice(0, 3).join(', ')}${I.missing.length > 3 ? '…' : ''})`);
    if (failed) notes.push(`${failed} could not be read`);
    if (I.notes.rate) notes.push(`${I.notes.rate} item${I.notes.rate === 1 ? ' has' : 's have'} a changed playback rate and play at normal rate here`);
    if (I.notes.muted) notes.push(`${I.notes.muted} muted item${I.notes.muted === 1 ? ' was' : 's were'} left out`);
    if (I.notes.offset) notes.push('the video does not start at 0 in REAPER; here it does');
    if (I.notes.skipped) notes.push(`${I.notes.skipped} item${I.notes.skipped === 1 ? '' : 's'} without a sound file (MIDI and the like) left out`);
    if (rpps.length > 1) notes.push(`opened ${rp.file.name}, the first of ${rpps.length} projects`);
    H.toast(`Opened ${I.name}: ${placed} sound${placed === 1 ? '' : 's'} on ${Q.tracks.length} track${Q.tracks.length === 1 ? '' : 's'}, ${Q.markers.length} marker${Q.markers.length === 1 ? '' : 's'}${vfile ? ', the video' : ''}.${notes.length ? ' Note: ' + notes.join('; ') + '.' : ''}`, notes.length ? 'err' : undefined);
  } catch (e) {
    console.error(e); H.toast(e.message || String(e), 'err');
  } finally { busy = false; }
}

/* ---------- building the pane ---------- */

function build(pane) {
  const h = H.h;
  const fileIn = h('input', { type: 'file', accept: 'video/*,.mp4,.m4v,.mov,.webm,.mkv', hidden: true, onchange: e => { const f = e.target.files[0]; e.target.value = ''; if (f) openVideo(f); } });
  const rppIn = h('input', { type: 'file', accept: '.rpp,.zip,audio/*,video/*,.wav,.aif,.aiff,.flac,.mp4,.mov,.mkv', multiple: true, hidden: true, onchange: e => { const fs = [...e.target.files]; e.target.value = ''; openReaper(fs); } });
  const dirIn = h('input', { type: 'file', webkitdirectory: true, multiple: true, hidden: true, onchange: e => { const fs = [...e.target.files]; e.target.value = ''; openReaper(fs); } });
  video = h('video', { class: 'pic-video', playsinline: true, muted: true, preload: 'auto', 'aria-label': 'The picture', hidden: true });
  video.muted = true;
  video.addEventListener('loadeddata', () => { picOk = video.videoWidth > 0; el.nopic.hidden = picOk; video.hidden = !picOk; if (P.video && Number.isFinite(video.duration)) { P.video.dur = video.duration; renderTime(); } seekPicture(P.cursor); });
  video.addEventListener('error', () => { if (!videoFile) return; picOk = false; video.hidden = true; el.nopic.hidden = false; });
  el.empty = h('p', { class: 'pic-empty hint' }, 'Open a video to work to its picture: its own sound becomes the guide track, and the sounds you place or generate go on tracks below it. You can also drop a video on the page and choose Work to picture.');
  el.nopic = h('p', { class: 'hint', hidden: true }, 'This browser cannot show the picture of this video. Its sound and the timeline still work.');
  el.saveAs = h('select', { 'aria-label': 'Save as' }, h('option', { value: 'folder', text: 'Folder' }), h('option', { value: 'zip', text: 'Zip' }));
  el.incVideo = h('input', { type: 'checkbox', checked: true });
  el.incVideoText = h('span', { text: 'Include the video file' });
  el.genInfo = h('span', { class: 'hint' });
  el.vary = h('input', { type: 'checkbox', checked: true });
  el.drive = h('select', { 'aria-label': 'Reaction follows' }, h('option', { value: 'motion', text: 'The picture\'s motion' }), h('option', { value: 'guide', text: 'The guide sound\'s level' }));
  el.driveRow = h('label', { title: 'What the Reaction engine follows when it fills the selection' }, 'Follow ', el.drive);
  el.fill = h('button', { class: 'btn', type: 'button', onclick: fillSelection }, 'Fill selection');
  el.play = h('button', { class: 'btn primary', type: 'button', 'aria-pressed': 'false', title: 'Space', onclick: togglePlay }, '▶ Play');
  el.time = h('span', { class: 'sel-info pic-time', role: 'timer', 'aria-live': 'off' });
  el.listen = h('span', { class: 'seg', role: 'group', 'aria-label': 'Listen to', title: 'G switches. Compare the design with the guide at matching level.' },
    ...[['both', 'Both'], ['guide', 'Guide'], ['design', 'Design']].map(([v, t]) => h('button', { type: 'button', 'data-v': v, 'aria-pressed': v === 'both' ? 'true' : 'false', onclick: () => { P.listen = v; applyGains(); renderHeads(); draw(); } }, t)));
  el.heads = h('div', { class: 'pic-heads' });
  el.cv = h('canvas', { class: 'pic-cv', 'aria-label': 'Timeline: the guide sound, tracks of placed sounds and markers. Drag on empty space to select a range, drag a sound to move it, click to move the playhead. Ctrl+wheel zooms, Shift+wheel scrolls.' });
  el.sel = h('span', { class: 'sel-info pic-selinfo' });
  el.itemName = h('span', { class: 'hint' });
  el.itemGainOut = h('output', { class: 'val' });
  el.itemGain = h('input', { type: 'range', min: -40, max: 12, step: 0.5, 'aria-label': 'Level of the selected sound', oninput: e => {
    const f = M.findItem(P, P.selItem); if (!f) return;
    if (!gainEdit) { pushUndo(); gainEdit = true; }
    f.item.gain = +e.target.value; el.itemGainOut.textContent = `${f.item.gain.toFixed(1)} dB`; draw();
  }, onchange: () => { gainEdit = false; changed(); } });
  el.newTake = h('button', { class: 'btn', type: 'button', onclick: newTake }, 'New take');
  el.itemBox = h('div', { class: 'pane-bar pic-item', hidden: true }, el.itemName, h('label', {}, 'Level ', el.itemGain, el.itemGainOut), el.newTake,
    h('button', { class: 'btn', type: 'button', title: 'Delete', onclick: () => { pushUndo(); M.removeItem(P, P.selItem); changed(); } }, 'Remove'));
  el.markers = h('ul', { class: 'pic-markers', 'aria-label': 'Markers' });
  el.mcount = h('span', { class: 'hint' });

  pane.append(
    h('p', { class: 'mode-desc' }, 'Sound to picture. Play the video, press M at every hit and mark ranges with I and O, then place sounds from the library or generate them into the picture. Save the whole scene as a REAPER project, video included, or open one.'),
    h('div', { class: 'pic-top' },
      h('div', { class: 'pic-screen' }, video, el.empty, el.nopic),
      h('div', { class: 'pic-side' },
        h('div', { class: 'pane-bar' },
          h('button', { class: 'btn primary', type: 'button', onclick: () => fileIn.click() }, 'Open video'), fileIn,
          h('button', { class: 'btn', type: 'button', title: 'Pick the .rpp together with its sounds and video, or the zip saved from here', onclick: () => rppIn.click() }, 'Open REAPER project'), rppIn,
          h('button', { class: 'btn', type: 'button', title: 'Pick the folder that holds the .rpp', onclick: () => dirIn.click() }, 'Open project folder'), dirIn),
        h('div', { class: 'pane-bar' },
          h('button', { class: 'btn', type: 'button', onclick: saveReaper }, 'Save for REAPER'),
          canPickFolder() ? h('label', {}, 'As ', el.saveAs) : null,
          h('label', { class: 'chk' }, el.incVideo, el.incVideoText)),
        h('p', { class: 'hint' }, canPickFolder()
          ? 'A folder holds the .rpp, the video and every sound as WAV in its own format: open the .rpp in REAPER. A zip has the same folder inside: unzip it first.'
          : 'Saves a zip with one folder inside: the .rpp, the video and every sound as WAV in its own format. Unzip it and open the .rpp in REAPER.'),
        h('h2', { text: 'Generate into the picture' }),
        h('div', { class: 'pane-bar' }, el.genInfo, h('button', { class: 'btn small', type: 'button', onclick: () => H.openTab('gen') }, 'Change in Generate')),
        h('div', { class: 'pane-bar' },
          h('button', { class: 'btn', type: 'button', title: 'One sound at every marker (in the selection, or all of them), on a new track', onclick: hitsAtMarkers }, 'Hits at markers'),
          el.fill, el.driveRow,
          h('label', { class: 'chk', title: 'Each hit and each new take gets a new seed and slightly different settings' }, el.vary, h('span', { text: 'Vary each one' }))),
        h('p', { class: 'hint' }, 'Generated sounds go into the library under their own group, and onto a new track. Select one on the timeline for New take.'))),
    h('div', { class: 'pane-bar pic-transport' }, el.play, el.time, el.listen,
      h('button', { class: 'btn small', type: 'button', title: 'M: a marker at the playhead', onclick: () => { pushUndo(); M.addMarker(P, pos()); changed(); } }, 'Marker'),
      h('span', { class: 'seg', role: 'group', 'aria-label': 'Zoom' },
        h('button', { type: 'button', 'aria-label': 'Zoom out', title: 'Zoom out (Ctrl+wheel)', onclick: () => zoom(1.5) }, '−'),
        h('button', { type: 'button', title: 'Show everything', onclick: fit }, 'Fit'),
        h('button', { type: 'button', 'aria-label': 'Zoom in', title: 'Zoom in (Ctrl+wheel)', onclick: () => zoom(1 / 1.5) }, '+'))),
    h('div', { class: 'pic-tl' }, el.heads, el.cv),
    h('div', { class: 'pane-bar' }, el.sel,
      h('button', { class: 'btn', type: 'button', title: 'The sound selected in the library, at the playhead, on the selected track', onclick: addSelectedSound }, 'Add selected sound'),
      h('button', { class: 'btn', type: 'button', onclick: () => { pushUndo(); P.selTrack = M.addTrack(P).id; changed(); } }, 'Add track'),
      h('button', { class: 'btn', type: 'button', title: 'Ctrl+Z', onclick: undo }, 'Undo')),
    el.itemBox,
    h('p', { class: 'hint' }, 'Keys in this tab: Space play and pause · M marker · I and O selection in and out · G guide, design or both · arrows nudge the selected sound (Shift for more) · Delete removes it · Home goes to the start · Ctrl+Z undo. Alt while dragging turns snapping off.'),
    h('div', { class: 'pic-mhead' }, h('h2', { text: 'Markers' }), el.mcount),
    el.markers,
  );
}

/* ---------- the module ---------- */

function keydown(e) {
  const t = e.target, typing = t.matches && t.matches('input[type="text"], textarea, select');
  if (typing) return false;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return true; }
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  const k = e.key.toLowerCase();
  if (e.code === 'Space') { if (t.matches && t.matches('button, input[type="checkbox"], input[type="range"]')) return false; e.preventDefault(); togglePlay(); return true; }
  if (k === 'm') { pushUndo(); const m = M.addMarker(P, pos()); changed(); H.toast(`Marker at ${fmtT(m.t)}`); return true; }
  if (k === 'i' || k === 'o') {
    const at = pos(), a = k === 'i' ? at : P.sel ? P.sel.a : 0, b = k === 'o' ? at : P.sel ? P.sel.b : end();
    P.sel = Math.abs(b - a) > 0.005 ? { a: Math.min(a, b), b: Math.max(a, b) } : null;
    renderInfo(); draw(); return true;
  }
  if (k === 'g') { P.listen = { both: 'guide', guide: 'design', design: 'both' }[P.listen]; applyGains(); renderHeads(); draw(); H.toast({ both: 'Listening to both', guide: 'Listening to the guide', design: 'Listening to the design' }[P.listen]); return true; }
  if (k === 'home') { setCursor(0); return true; }
  if (k === 'escape') { if (play) stopPlay(); P.sel = null; renderInfo(); draw(); return true; }
  const f = P.selItem ? M.findItem(P, P.selItem) : null;
  if ((k === 'delete' || k === 'backspace') && f) { e.preventDefault(); pushUndo(); M.removeItem(P, f.item.id); changed(); return true; }
  if ((k === 'arrowleft' || k === 'arrowright') && f) {
    e.preventDefault(); pushUndo();
    f.item.pos = Math.max(0, f.item.pos + (k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 0.1 : 0.01));
    f.track.items.sort((a, b) => a.pos - b.pos);
    changed(); return true;
  }
  return false;
}

export default {
  id: 'pic',
  name: 'Picture',
  title: 'Sound to picture: video, guide track, markers, generate into the picture, REAPER projects',
  init(host, pane) {
    H = host; root = pane;
    build(pane);
    initTimeline();
    H.onVideo((file, dec) => openVideo(file, dec));
    renderHeads(); renderMarkers(); renderInfo(); renderTime();
  },
  show() { renderHeads(); renderMarkers(); renderInfo(); renderTime(); requestAnimationFrame(draw); },
  hide() { stopPlay(); },
  keydown,
  redraw() { draw(); },
};

