// SPDX-License-Identifier: Apache-2.0
// REAPER project files: the reader on a project shaped like REAPER's own output (plug-in data, MIDI, a section,
// Windows paths, a region), the writer, and the round trip between them. Plus the zip reader.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { D } from './helpers.js';
import { rppTokens, rppQuote, parseRppTree, readRpp, writeRpp, rppBaseName } from '../src/io/rpp.js';

const saved = readFileSync(new URL('./fixtures/reaper_saved.rpp', import.meta.url), 'utf8');
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

test('tokens: quotes of every kind keep their spaces', () => {
  assert.deepEqual(rppTokens('NAME "door slam 01.wav"'), ['NAME', 'door slam 01.wav']);
  assert.deepEqual(rppTokens(`NAME 'a "quoted" word'`), ['NAME', 'a "quoted" word']);
  assert.deepEqual(rppTokens('MARKER 2 4.5 "" 0 0 1'), ['MARKER', '2', '4.5', '', '0', '0', '1']);
  assert.deepEqual(rppTokens('NAME `it\'s "this"`'), ['NAME', 'it\'s "this"']);
  for (const s of ['plain', 'with "double"', 'it\'s']) assert.equal(rppTokens('X ' + rppQuote(s))[1], s);
  assert.equal(rppTokens('X ' + rppQuote(`both ' and "`))[1], `both ' and "`);
});

test('a file that is not a REAPER project is refused with a reason', () => {
  assert.throws(() => parseRppTree('hello'), /not a REAPER project/);
});

test('reads a project as REAPER saves it', () => {
  const R = readRpp(saved);
  assert.equal(R.sr, 44100);
  assert.deepEqual(R.markers, [{ t: 2.25, name: 'Door slam' }, { t: 4.5, name: '' }]);
  assert.deepEqual(R.regions, [{ a: 6, b: 9.75, name: 'Footsteps' }]);
  assert.equal(R.tracks.length, 3);
  const [video, doors, midi] = R.tracks;
  assert.equal(video.name, 'Video');
  assert.equal(video.items[0].video, true);
  assert.equal(rppBaseName(video.items[0].file), 'scene 12.mp4');
  assert.equal(doors.name, 'Doors');
  near(doors.gain, 0.501187);
  const [slam, creak] = doors.items;
  assert.equal(slam.file, 'Media\\door slam 01.wav');
  near(slam.pos, 2.25); near(slam.len, 1.2); near(slam.soffs, 0.15); near(slam.gain, 0.707946);
  near(slam.fadeIn, 0.01); near(slam.fadeOut, 0.25);
  // a section: its start adds to the slip offset, mode 3 is reversed; take volume multiplies item volume
  assert.equal(creak.file, 'Media/creak.wav');
  near(creak.soffs, 0.5); assert.equal(creak.reverse, true); near(creak.gain, 0.5); near(creak.rate, 1.5); assert.equal(creak.mute, true);
  assert.equal(midi.mute, true);
  assert.equal(midi.items.length, 0);
  assert.equal(R.skipped, 1, 'the MIDI item has no file');
});

test('writes a project that reads back the same', () => {
  const p = {
    sr: 48000, time: 1765400000,
    markers: [{ t: 3.5, name: 'Hit "big"' }, { t: 1.25, name: 'Start' }],
    regions: [{ a: 2, b: 4, name: 'Selection' }],
    tracks: [
      { name: 'Picture', gain: 1, items: [{ pos: 0, len: 10, name: 'clip.mp4', file: 'clip.mp4', video: true, audioOff: true }] },
      { name: 'Guide', gain: 0.5, mute: true, items: [{ pos: 0, len: 10, file: 'clip guide.wav' }] },
      { name: 'Hits', gain: 1, solo: true, items: [{ pos: 1.25, len: 0.8, gain: 0.25, name: 'hit_01', file: 'hit_01.wav' }, { pos: 3.5, len: 0.7, file: 'hit_02.wav' }] },
    ],
  };
  const text = writeRpp(p);
  assert.match(text, /^<REAPER_PROJECT 0\.1 "7\.0\/SFX Workbench" 1765400000\n/);
  assert.match(text, /<SOURCE VIDEO\n\s+AUDIO 0\n\s+FILE "clip\.mp4"/);
  assert.ok(!/[\\]/.test(text), 'no backslashes: every path is a bare file name');
  const R = readRpp(text);
  assert.equal(R.sr, 48000);
  assert.deepEqual(R.markers, [{ t: 1.25, name: 'Start' }, { t: 3.5, name: 'Hit "big"' }]);
  assert.deepEqual(R.regions, [{ a: 2, b: 4, name: 'Selection' }]);
  assert.deepEqual(R.tracks.map(t => [t.name, t.gain, t.mute, t.solo]), [['Picture', 1, false, false], ['Guide', 0.5, true, false], ['Hits', 1, false, true]]);
  assert.equal(R.tracks[0].items[0].audioOff, true);
  const h = R.tracks[2].items;
  assert.deepEqual(h.map(i => [i.pos, i.len, i.gain, i.file]), [[1.25, 0.8, 0.25, 'hit_01.wav'], [3.5, 0.7, 1, 'hit_02.wav']]);
  assert.equal(writeRpp(p), text, 'the same project writes the same text');
});

test('every chunk the writer opens is closed', () => {
  const text = writeRpp({ tracks: [{ name: 'A', items: [{ pos: 0, len: 1, file: 'a.wav' }] }] });
  const opens = text.split('\n').filter(l => l.trim().startsWith('<')).length, closes = text.split('\n').filter(l => l.trim() === '>').length;
  assert.equal(opens, closes);
});

test('unzip reads stored zips the app writes and deflated ones from elsewhere', async () => {
  const files = [{ name: 'a/one.txt', data: new TextEncoder().encode('one') }, { name: 'a/two.bin', data: new Uint8Array([0, 1, 2, 255]) }];
  const back = await D.unzip(D.zip(files));
  assert.deepEqual(back.map(f => f.name), ['a/one.txt', 'a/two.bin']);
  assert.deepEqual([...back[1].data], [0, 1, 2, 255]);
  const z = readFileSync(new URL('./fixtures/deflated.zip', import.meta.url));
  const got = await D.unzip(new Uint8Array(z));
  assert.deepEqual(got.map(f => f.name).sort(), ['Project/Project.rpp', 'Project/notes.txt']);
  assert.equal(new TextDecoder().decode(got.find(f => f.name.endsWith('.txt')).data), 'hello hello hello hello hello hello\n'.repeat(20));
  assert.equal(readRpp(new TextDecoder().decode(got.find(f => f.name.endsWith('.rpp')).data)).tracks[0].name, 'Hits');
  await assert.rejects(D.unzip(new Uint8Array(40)), /not a zip/);
});
