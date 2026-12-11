// SPDX-License-Identifier: Apache-2.0
// probeMedia on real files made with ffmpeg (tests/fixtures/media, 0.3 s each). Decoding itself is the browser's
// job and is checked in a browser; these tests pin down what the importer needs to know before decoding.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { D } from './helpers.js';

const load = name => { const b = readFileSync(new URL(`./fixtures/media/${name}`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const probe = name => D.probeMedia(load(name));

const EXPECT = {
  'h264_aac_44k1.mp4': { container: 'mp4', codec: 'aac', sampleRate: 44100, channels: 2, hasVideo: true },
  'aac_end_moov_44k1.mov': { container: 'mov', codec: 'aac', sampleRate: 44100, channels: 1, hasVideo: true },
  'pcm24_48k.mov': { container: 'mov', codec: 'pcm', sampleRate: 48000, hasVideo: true },
  'vp8_opus.webm': { container: 'webm', codec: 'opus', sampleRate: 48000, channels: 2, hasVideo: true },
  'vp8_vorbis_32k.webm': { container: 'webm', codec: 'vorbis', sampleRate: 32000, hasVideo: true },
  'recorder_live.webm': { container: 'webm', codec: 'opus', sampleRate: 48000, hasVideo: true },
  'h264_ac3.mkv': { container: 'mkv', codec: 'ac3', sampleRate: 48000, hasVideo: true, decodable: false },
  'tone_22k05.mp3': { container: 'mp3', codec: 'mp3', sampleRate: 22050, hasVideo: false },
  'tone_32k.aac': { container: 'aac', codec: 'aac', sampleRate: 32000, hasVideo: false },
  'tone_44k1.m4a': { container: 'mp4', codec: 'aac', sampleRate: 44100, hasVideo: false },
  'tone_44k1.ogg': { container: 'ogg', codec: 'vorbis', sampleRate: 44100, hasVideo: false },
  'tone_opus.ogg': { container: 'ogg', codec: 'opus', sampleRate: 48000, hasVideo: false },
  'tone_96k.flac': { container: 'flac', codec: 'flac', sampleRate: 96000, hasVideo: false },
};

for (const [name, want] of Object.entries(EXPECT)) {
  test(`probe ${name}`, () => {
    const p = probe(name);
    assert.ok(p, 'recognised');
    for (const [k, v] of Object.entries(want)) assert.equal(p[k], v, `${k}`);
    assert.equal(p.hasAudio, true);
    if (want.decodable === undefined) assert.equal(p.decodable, true);
  });
}

test('a video without sound, and a video with two sound tracks', () => {
  const none = probe('no_audio.mp4');
  assert.equal(none.hasVideo, true);
  assert.equal(none.hasAudio, false);
  const two = probe('two_audio_tracks.mp4');
  assert.equal(two.audioTracks, 2);
  assert.equal(two.sampleRate, 48000, 'the first sound track');
});

test('unknown, truncated and WAV data return null instead of throwing', () => {
  assert.equal(D.probeMedia(new Uint8Array(64).buffer), null);
  const mp4 = new Uint8Array(load('h264_aac_44k1.mp4')).slice(0, 40);
  const r = D.probeMedia(mp4.buffer);
  assert.ok(r === null || r.hasAudio === false);
  const wav = D.encodeWav([new Float32Array(100)], 48000, 16, false);
  assert.equal(D.probeMedia(wav.buffer), null);
});

test('every codec browsers cannot decode has a readable name', () => {
  for (const c of ['ac3', 'eac3', 'dts', 'truehd']) assert.ok(D.CODEC_NAMES[c]);
});
