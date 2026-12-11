// SPDX-License-Identifier: Apache-2.0
/**
 * REAPER project files (.rpp): a reader and a writer for the parts SFX Workbench uses: tracks (name, volume, mute,
 * solo), items (position, length, start offset, volume, playback rate, fades, one audio or video source file) and
 * markers and regions. Pure: text in, text out.
 *
 * The format is plain text: chunks open with "<TAG args" and close with ">", one attribute per line, strings in double
 * quotes (single quotes or backticks when the string holds a double quote). Field meanings follow the ReaTeam
 * "State Chunk Definitions" (github.com/ReaTeam/Doc): track VOLPAN is volume, pan, pan law; MUTESOLO is mute, solo,
 * solo defeat; item VOLPAN is item volume, pan, take volume, pan law; SOFFS is the take's start offset in seconds;
 * MARKER is index, time, name, flags (1 = region; a region is two lines with the same index, the second at its end).
 */

/* ---------- Tokens and the chunk tree ---------- */

/** Quote a string the way REAPER does: "..." unless it holds ", then '...' or `...`. */
export function rppQuote(s) {
  s = String(s ?? '').replace(/[\r\n]+/g, ' ');
  if (!s.includes('"')) return `"${s}"`;
  if (!s.includes("'")) return `'${s}'`;
  return '`' + s.replace(/`/g, "'") + '`';
}

/** Split one line into tokens: whitespace separates, and "...", '...' or `...` hold one token with its spaces. */
export function rppTokens(line) {
  const out = [];
  let i = 0;
  const n = line.length;
  while (i < n) {
    while (i < n && (line[i] === ' ' || line[i] === '\t')) i++;
    if (i >= n) break;
    const q = line[i];
    if (q === '"' || q === "'" || q === '`') {
      const j = line.indexOf(q, i + 1);
      if (j < 0) { out.push(line.slice(i + 1)); break; }
      out.push(line.slice(i + 1, j)); i = j + 1;
    } else {
      let j = i;
      while (j < n && line[j] !== ' ' && line[j] !== '\t') j++;
      out.push(line.slice(i, j)); i = j;
    }
  }
  return out;
}

/**
 * Parse RPP text into a tree of chunks: { tag, args, lines: string[][] (attribute lines as tokens), kids: chunk[] }.
 * Lines that are not chunks keep their order in `lines`; data lines inside binary chunks are kept as single tokens.
 */
export function parseRppTree(text) {
  const lines = String(text).replace(/^﻿/, '').split(/\r?\n/);
  const root = { tag: '', args: [], lines: [], kids: [] }, stack = [root];
  for (const raw of lines) {
    const t = raw.trim();
    if (!t) continue;
    const top = stack[stack.length - 1];
    if (t[0] === '<') {
      const tok = rppTokens(t.slice(1));
      const node = { tag: (tok[0] || '').toUpperCase(), args: tok.slice(1), lines: [], kids: [] };
      top.kids.push(node); stack.push(node);
    } else if (t === '>') {
      if (stack.length > 1) stack.pop();
    } else top.lines.push(rppTokens(t));
  }
  const proj = root.kids.find(k => k.tag === 'REAPER_PROJECT');
  if (!proj) throw new Error('This is not a REAPER project: it has no <REAPER_PROJECT> chunk.');
  return proj;
}

const attr = (node, name) => node.lines.find(l => l[0] === name);
const num = (v, d = 0) => { const x = parseFloat(v); return Number.isFinite(x) ? x : d; };
const kid = (node, tag) => node.kids.find(k => k.tag === tag);

/* ---------- Reading a project ---------- */

/** The innermost source with a FILE (a SECTION wraps another source), its type, and any section settings. */
function readSource(src) {
  let section = null, s = src;
  while (s && s.args[0] && s.args[0].toUpperCase() === 'SECTION') {
    section = { start: num((attr(s, 'STARTPOS') || [])[1]), length: num((attr(s, 'LENGTH') || [])[1]), mode: num((attr(s, 'MODE') || [])[1]) };
    s = kid(s, 'SOURCE');
  }
  if (!s) return null;
  const f = attr(s, 'FILE');
  const type = (s.args[0] || '').toUpperCase();
  return { type, file: f ? f[1] || '' : '', video: type === 'VIDEO', audioOff: !!(attr(s, 'AUDIO') && attr(s, 'AUDIO')[1] === '0'), section };
}

/**
 * Read the tracks, items and markers of a project.
 * @returns {{ sr: number|null, tracks: object[], markers: {t,name}[], regions: {a,b,name}[], skipped: number }}
 *   track: { name, gain (linear), mute, solo, items }; item: { pos, len, soffs, gain (linear, item x take), pan, rate,
 *   preservePitch, mute, name, file, video, audioOff, reverse, fadeIn, fadeOut }. skipped counts items without a file
 *   source (MIDI, empty items, generators).
 */
export function readRpp(text) {
  const proj = parseRppTree(text);
  const srLine = attr(proj, 'SAMPLERATE');
  const out = { sr: srLine ? num(srLine[1]) || null : null, tracks: [], markers: [], regions: [], skipped: 0 };
  const open = new Map();
  for (const l of proj.lines.filter(x => x[0] === 'MARKER')) {
    const idx = l[1], t = num(l[2]), name = l[3] || '', flags = num(l[4]);
    if (flags & 1) {
      if (open.has(idx)) { const r = open.get(idx); open.delete(idx); out.regions.push({ a: r.t, b: t, name: r.name }); }
      else open.set(idx, { t, name });
    } else out.markers.push({ t, name });
  }
  for (const tr of proj.kids.filter(k => k.tag === 'TRACK')) {
    const vp = attr(tr, 'VOLPAN') || [], ms = attr(tr, 'MUTESOLO') || [], nm = attr(tr, 'NAME');
    const track = { name: nm ? nm[1] || '' : '', gain: num(vp[1], 1), mute: num(ms[1]) === 1, solo: num(ms[2]) > 0, items: [] };
    for (const it of tr.kids.filter(k => k.tag === 'ITEM')) {
      const src = kid(it, 'SOURCE');
      const s = src && readSource(src);
      if (!s || !s.file) { out.skipped++; continue; }
      const v = attr(it, 'VOLPAN') || [], pr = attr(it, 'PLAYRATE') || [], fi = attr(it, 'FADEIN') || [], fo = attr(it, 'FADEOUT') || [];
      const name = attr(it, 'NAME'), mute = attr(it, 'MUTE');
      const takeVol = Math.abs(num(v[3], 1));
      track.items.push({
        pos: num((attr(it, 'POSITION') || [])[1]), len: num((attr(it, 'LENGTH') || [])[1]),
        soffs: num((attr(it, 'SOFFS') || [])[1]) + (s.section ? s.section.start : 0),
        gain: num(v[1], 1) * takeVol, pan: num(v[2]), rate: num(pr[1], 1) || 1, preservePitch: num(pr[2]) === 1,
        mute: !!mute && num(mute[1]) === 1, name: name ? name[1] || '' : '', file: s.file, video: s.video, audioOff: s.audioOff,
        reverse: !!s.section && (s.section.mode === 2 || s.section.mode === 3), fadeIn: num(fi[2]), fadeOut: num(fo[2]),
      });
    }
    out.tracks.push(track);
  }
  return out;
}

/* ---------- Writing a project ---------- */

const f6 = x => { const v = Math.round(x * 1e6) / 1e6; return Object.is(v, -0) ? '0' : String(v); };
const guid = (seed) => {
  // Deterministic GUIDs from a counter keep exports reproducible (tests compare text); REAPER only needs them unique.
  const h = (n, w) => (n >>> 0).toString(16).toUpperCase().padStart(w, '0').slice(-w);
  return `{${h(0x5F3A0000 + seed, 8)}-${h(seed * 7, 4)}-${h(0x4000 + (seed & 0xfff), 4)}-${h(0x8000 + ((seed * 13) & 0x3fff), 4)}-${h(seed * 2654435761, 8)}${h(seed, 4)}}`;
};

/**
 * Write a project.
 * @param {object} p { sr, markers: [{t, name}], regions: [{a, b, name}], tracks: [{ name, gain, mute, solo,
 *   items: [{ pos, len, soffs, gain, name, file, video, audioOff, fadeIn, fadeOut }] }], version, time }
 *   Gains are linear (1 = 0 dB); times in seconds; files are paths as REAPER should read them (relative to the .rpp).
 * @returns {string} the .rpp text (LF line ends; REAPER reads them on every system)
 */
export function writeRpp(p) {
  let g = 0;
  const L = [], ind = n => '  '.repeat(n);
  L.push(`<REAPER_PROJECT 0.1 ${rppQuote(p.version || '7.0/SFX Workbench')} ${Math.floor(p.time ?? 0)}`);
  L.push(`${ind(1)}RIPPLE 0`);
  L.push(`${ind(1)}SAMPLERATE ${Math.round(p.sr || 48000)} 0 0`);
  let mi = 1;
  for (const m of [...(p.markers || [])].sort((a, b) => a.t - b.t)) L.push(`${ind(1)}MARKER ${mi++} ${f6(m.t)} ${rppQuote(m.name || '')} 0 0 1`);
  for (const r of [...(p.regions || [])].sort((a, b) => a.a - b.a)) {
    L.push(`${ind(1)}MARKER ${mi} ${f6(r.a)} ${rppQuote(r.name || '')} 1 0 1`);
    L.push(`${ind(1)}MARKER ${mi++} ${f6(r.b)} "" 1`);
  }
  for (const t of p.tracks || []) {
    L.push(`${ind(1)}<TRACK ${guid(++g)}`);
    L.push(`${ind(2)}NAME ${rppQuote(t.name || '')}`);
    L.push(`${ind(2)}VOLPAN ${f6(t.gain ?? 1)} 0 -1 -1 1`);
    L.push(`${ind(2)}MUTESOLO ${t.mute ? 1 : 0} ${t.solo ? 2 : 0} 0`);
    L.push(`${ind(2)}NCHAN 2`);
    L.push(`${ind(2)}TRACKID ${guid(g)}`);
    for (const it of t.items || []) {
      L.push(`${ind(2)}<ITEM`);
      L.push(`${ind(3)}POSITION ${f6(it.pos)}`);
      L.push(`${ind(3)}SNAPOFFS 0`);
      L.push(`${ind(3)}LENGTH ${f6(it.len)}`);
      L.push(`${ind(3)}LOOP 0`);
      L.push(`${ind(3)}ALLTAKES 0`);
      L.push(`${ind(3)}FADEIN 1 ${f6(it.fadeIn || 0)} 0 1 0 0 0`);
      L.push(`${ind(3)}FADEOUT 1 ${f6(it.fadeOut || 0)} 0 1 0 0 0`);
      L.push(`${ind(3)}MUTE ${it.mute ? 1 : 0} 0`);
      L.push(`${ind(3)}SEL 0`);
      L.push(`${ind(3)}IGUID ${guid(++g)}`);
      L.push(`${ind(3)}NAME ${rppQuote(it.name || '')}`);
      L.push(`${ind(3)}VOLPAN ${f6(it.gain ?? 1)} 0 1 -1`);
      L.push(`${ind(3)}SOFFS ${f6(it.soffs || 0)}`);
      L.push(`${ind(3)}PLAYRATE 1 1 0 -1 0 0.0025`);
      L.push(`${ind(3)}CHANMODE 0`);
      L.push(`${ind(3)}GUID ${guid(++g)}`);
      L.push(`${ind(3)}<SOURCE ${it.video ? 'VIDEO' : 'WAVE'}`);
      if (it.video && it.audioOff) L.push(`${ind(4)}AUDIO 0`);
      L.push(`${ind(4)}FILE ${rppQuote(it.file)}`);
      L.push(`${ind(3)}>`);
      L.push(`${ind(2)}>`);
    }
    L.push(`${ind(1)}>`);
  }
  L.push('>');
  return L.join('\n') + '\n';
}

/** The file name a path in an .rpp ends in, whichever separator the system that wrote it used. */
export const rppBaseName = path => String(path || '').split(/[\\/]/).pop();
