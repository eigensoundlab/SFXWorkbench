// SPDX-License-Identifier: Apache-2.0
// The Picture module's pure part: tracks and items, what can be heard, the playback mix, the motion curve, undo, and
// REAPER export and import (a project written for REAPER reads back as the same picture project).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { D } from './helpers.js';
import * as M from '../src/modules/picture/model.js';
import { readRpp } from '../src/io/rpp.js';

const tone = (sec, sr = 48000, ch = 1, v = 0.5) => Array.from({ length: ch }, () => new Float32Array(Math.round(sec * sr)).fill(v));
const lib = new Map([[1, { name: 'hit', sr: 48000, ch: tone(0.5), bits: 24, isFloat: false }], [2, { name: 'whoosh', sr: 44100, ch: tone(1, 44100, 2, 0.25), bits: 16, isFloat: false }]]);
const soundOf = id => lib.get(id) || null;

function project() {
  const P = M.newProject('Scene 12');
  P.video = { name: 'scene 12.mp4', dur: 3 };
  P.guide = { sr: 48000, ch: tone(3), bits: 24, isFloat: false, gain: -6, mute: false, solo: false };
  const t = M.addTrack(P, 'Hits');
  M.addItem(t, { snd: 1, pos: 1.5 });
  M.addItem(t, { snd: 1, pos: 0.5, gain: -6 });
  const w = M.addTrack(P, 'Whoosh');
  M.addItem(w, { snd: 2, pos: 2 });
  M.addMarker(P, 1.5, 'Door'); M.addMarker(P, 0.5, 'Step'); M.addMarker(P, 1.502, 'again');
  return P;
}

test('items keep time order and markers are not doubled', () => {
  const P = project();
  assert.deepEqual(P.tracks[0].items.map(i => i.pos), [0.5, 1.5]);
  assert.deepEqual(P.markers.map(m => [m.t, m.name]), [[0.5, 'Step'], [1.5, 'Door']]);
  assert.equal(M.projectEnd(P, soundOf), 3);
  const id = P.tracks[0].items[0].id;
  assert.ok(M.removeItem(P, id));
  assert.equal(M.findItem(P, id), null);
});

test('mute, solo and the listening mode decide what is heard', () => {
  const P = project(), [a, b] = P.tracks;
  assert.deepEqual(M.audible(P), { guide: true, tracks: { [a.id]: true, [b.id]: true } });
  b.mute = true;
  assert.deepEqual(M.audible(P).tracks, { [a.id]: true, [b.id]: false });
  P.guide.solo = true;
  assert.deepEqual(M.audible(P), { guide: true, tracks: { [a.id]: false, [b.id]: false } }, 'a solo silences everything not soloed');
  P.guide.solo = false; b.mute = false;
  P.listen = 'guide';
  assert.deepEqual(M.audible(P), { guide: true, tracks: { [a.id]: false, [b.id]: false } });
  P.listen = 'design';
  assert.deepEqual(M.audible(P), { guide: false, tracks: { [a.id]: true, [b.id]: true } });
});

test('a track mixes its items in place, at their gain, resampled to the mix rate', () => {
  const P = project(), sr = 48000;
  const hits = M.mixTrack(P.tracks[0], soundOf, sr);
  assert.equal(hits.length, 2);
  assert.equal(D.len(hits), 2 * sr, 'ends where the last item ends');
  near(hits[0][Math.round(0.6 * sr)], 0.5 * D.dbToLin(-6));
  near(hits[1][Math.round(1.6 * sr)], 0.5);
  assert.equal(hits[0][Math.round(1.2 * sr)], 0, 'silence between the items');
  const w = M.mixTrack(P.tracks[1], soundOf, sr);
  assert.equal(D.len(w), 3 * sr, 'a 44.1 kHz second lasts a 48 kHz second');
  near(w[0][Math.round(2.5 * sr)], 0.25, 1e-3);
});
function near(a, b, eps = 1e-6) { assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`); }

test('motion: a still picture is calm, a cut and a moving block are not', () => {
  const W = 16 * 9, still = new Uint8Array(W).fill(100), frames = [];
  for (let k = 0; k < 40; k++) {
    if (k < 10) frames.push(still);
    else if (k === 10) frames.push(new Uint8Array(W).fill(220));      // a cut
    else if (k < 25) frames.push(new Uint8Array(W).fill(220));        // still again
    else { const f = new Uint8Array(W).fill(220); for (let i = 0; i < 20; i++) f[(k * 5 + i) % W] = 0; frames.push(f); } // a moving block
  }
  const m = M.motionCurve(frames, 25);
  assert.equal(m.rate, 25);
  assert.equal(m.values.length, 40);
  for (const v of m.values) assert.ok(v >= 0 && v <= 1);
  assert.ok(m.values[10] > 0.9, 'the cut is the biggest change');
  assert.ok(m.values[5] < 0.05 && m.values[18] < 0.05, 'still stretches are calm');
  assert.ok(m.values[32] > m.values[18], 'movement is above stillness');
  assert.deepEqual([...M.luma(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]))], [255, 0]);
});

test('undo restores tracks, items, markers and the guide level', () => {
  const P = project(), snap = M.snapshot(P);
  M.removeItem(P, P.tracks[0].items[0].id); M.addMarker(P, 2.5); P.guide.gain = 0; M.removeTrack(P, P.tracks[1].id);
  M.restore(P, snap);
  assert.equal(P.tracks.length, 2);
  assert.equal(P.tracks[0].items.length, 2);
  assert.equal(P.markers.length, 2);
  assert.equal(P.guide.gain, -6);
});

test('REAPER export: one folder, picture without its audio, the guide, every sound once, markers and the selection', () => {
  const P = project();
  P.sel = { a: 1, b: 2.5 };
  const X = M.reaperExport(P, soundOf, { videoFile: 'scene 12.mp4', time: 0 });
  assert.equal(X.rppName, 'Scene 12.rpp');
  assert.deepEqual(X.files.map(f => [f.name, f.kind]), [['scene 12.mp4', 'video'], ['Scene 12 guide.wav', 'guide'], ['hit.wav', 'sound'], ['whoosh.wav', 'sound']]);
  const R = readRpp(X.rpp);
  assert.equal(R.sr, 48000);
  assert.deepEqual(R.tracks.map(t => t.name), ['Picture', 'Guide', 'Hits', 'Whoosh']);
  assert.equal(R.tracks[0].items[0].audioOff, true);
  near(R.tracks[1].gain, D.dbToLin(-6));
  assert.deepEqual(R.tracks[2].items.map(i => [i.pos, i.file, +i.gain.toFixed(4)]), [[0.5, 'hit.wav', +D.dbToLin(-6).toFixed(4)], [1.5, 'hit.wav', 1]]);
  near(R.tracks[3].items[0].len, 1);
  assert.deepEqual(R.regions, [{ a: 1, b: 2.5, name: 'Selection' }]);
  const noVideo = M.reaperExport(P, soundOf, {});
  assert.deepEqual(readRpp(noVideo.rpp).tracks.map(t => t.name), ['Guide', 'Hits', 'Whoosh']);
});

test('file names are safe and never collide', () => {
  assert.equal(M.fileSafe('a/b:c*?.wav'), 'a_b_c_.wav');
  const P = M.newProject('x'), t = M.addTrack(P, 'T');
  lib.set(3, { name: 'hit', sr: 48000, ch: tone(0.1), bits: 24, isFloat: false });
  M.addItem(t, { snd: 1, pos: 0 }); M.addItem(t, { snd: 3, pos: 1 });
  assert.deepEqual(M.reaperExport(P, soundOf).files.map(f => f.name), ['hit.wav', 'hit 2.wav']);
});

test('REAPER import: an exported project comes back as the same picture project', () => {
  const P = project();
  P.sel = { a: 1, b: 2.5 };
  const X = M.reaperExport(P, soundOf, { videoFile: 'scene 12.mp4' });
  const I = M.reaperImport(X.rpp, M.fileFinder(X.files.map(f => f.name)), 'Scene 12');
  assert.deepEqual(I.missing, []);
  assert.equal(X.files[I.video.key].kind, 'video');
  assert.equal(X.files[I.guide.key].kind, 'guide');
  near(I.guide.gain, -6, 1e-4);
  assert.deepEqual(I.tracks.map(t => t.name), ['Hits', 'Whoosh'], 'the guide track becomes the guide again');
  assert.deepEqual(I.tracks[0].items.map(i => [i.pos, X.files[i.key].name]), [[0.5, 'hit.wav'], [1.5, 'hit.wav']]);
  assert.deepEqual(I.markers, [{ t: 0.5, name: 'Step' }, { t: 1.5, name: 'Door' }]);
  assert.deepEqual(I.sel, { a: 1, b: 2.5 }, 'the selection comes back as the selection, not as a marker');
});

test('REAPER import of a project saved by REAPER: paths by name, what was missing, what was approximated', () => {
  const text = readFileSync(new URL('./fixtures/reaper_saved.rpp', import.meta.url), 'utf8');
  const I = M.reaperImport(text, M.fileFinder(['Scene 12/scene 12.mp4', 'Scene 12/Media/door slam 01.wav']), 'Scene 12');
  assert.equal(I.video.key, 0, 'the video is found by name although its path was absolute');
  assert.equal(I.guide, null);
  assert.deepEqual(I.missing, ['creak.wav']);
  assert.deepEqual(I.tracks.map(t => [t.name, t.items.length]), [['Doors', 1]], 'the MIDI track has nothing to load; the missing creak is left out');
  const slam = I.tracks[0].items[0];
  assert.equal(slam.key, 1);
  near(slam.gain, D.linToDb(0.707946), 1e-4);
  near(I.tracks[0].gain, D.linToDb(0.501187), 1e-4);
  assert.deepEqual(I.markers.map(m => m.name), ['Door slam', '', 'Footsteps'], 'other regions become markers at their start');
  assert.equal(I.sel, null);
  assert.equal(I.notes.skipped, 1);
});

test('an item plays its part of the file: offset, length, reverse and fades', () => {
  const sr = 1000, ch = [Float32Array.from({ length: 1000 }, (_, i) => i)];
  const a = M.itemAudio(ch, sr, { soffs: 0.1, len: 0.2 });
  assert.equal(a[0].length, 200);
  assert.equal(a[0][0], 100); assert.equal(a[0][199], 299);
  const r = M.itemAudio(ch, sr, { soffs: 0.1, len: 0.2, reverse: true });
  assert.equal(r[0][0], 299);
  const f = M.itemAudio(ch, sr, { soffs: 0, len: 0.1, fadeIn: 0.05, fadeOut: 0.05 });
  assert.equal(f[0][0], 0); assert.ok(f[0][99] === 0, 'faded to silence at the end');
  assert.equal(ch[0][150], 150, 'the source is not changed');
  assert.equal(M.itemAudio(ch, sr, { soffs: 0.9, len: 5 })[0].length, 100, 'never reads past the file');
});
