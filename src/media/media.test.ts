// Self-checks for the container code and the planner. Run with `npm test` (Node's built-in runner).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demux, presentation, rotation, type Source } from './demux.ts';
import { avc1Entry, decodeTiming, mp4aEntry, mux, rotationMatrix, type MuxTrack } from './mux.ts';
import { av1Config, stripTemporalDelimiters } from './av1.ts';
import { avcCodecs, planAudio, planVideo, scaled, videoCodecs } from './plan.ts';

const memory = (parts: Uint8Array[]): Source => {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) all.set(p, o), (o += p.length);
  return { size: all.length, read: async (offset, length) => all.slice(offset, offset + length) };
};

const bytes = (n: number, fill: number) => new Uint8Array(n).fill(fill);

test('mux then demux gives back the same tracks, samples and timing', async () => {
  const avcC = new Uint8Array([1, 0x64, 0, 0x28, 0xff, 0xe1, 0, 0]);
  const pts = [0, 3000, 1000, 2000, 4000]; // decode order with a B-frame pattern, 90 kHz
  const timing = decodeTiming(pts, 1000);
  const video: MuxTrack = {
    kind: 'video',
    timescale: 90000,
    entry: avc1Entry(1280, 720, avcC),
    width: 1280,
    height: 720,
    matrix: rotationMatrix(90, 1280, 720),
    mediaTime: timing.delay,
    samples: pts.map((_, i) => ({ data: bytes(100 + i, i + 1), duration: timing.durations[i], cto: timing.ctos[i], key: i === 0 })),
  };
  const audio: MuxTrack = {
    kind: 'audio',
    timescale: 48000,
    entry: mp4aEntry(2, 48000, new Uint8Array([0x11, 0x90]), 96000),
    delay: 0.01,
    samples: Array.from({ length: 4 }, (_, i) => ({ data: bytes(20, 0xa0 + i), duration: 1024, cto: 0, key: true })),
  };

  const src = memory(mux([video, audio]));
  const movie = await demux(src);
  const v = movie.tracks.find(t => t.kind === 'video')!;
  const a = movie.tracks.find(t => t.kind === 'audio')!;

  assert.equal(v.codec, 'avc1.640028');
  assert.deepEqual([v.width, v.height, v.timescale], [1280, 720, 90000]);
  assert.equal(rotation(v.matrix), 90);
  assert.deepEqual(v.samples.map(s => s.key), [true, false, false, false, false]);
  // Edit list hides the reorder delay: presentation times come back exactly
  assert.deepEqual(v.samples.map(s => Math.round(presentation(v, s.pts) * 90000)), pts);
  for (const [i, s] of v.samples.entries()) {
    const data = await src.read(s.offset, s.size);
    assert.equal(data.length, 100 + i);
    assert.ok(data.every(b => b === i + 1), `video sample ${i} bytes`);
  }

  assert.equal(a.codec, 'mp4a.40.2');
  assert.deepEqual([a.sampleRate, a.channels, a.samples.length], [48000, 2, 4]);
  assert.deepEqual([...a.description!], [0x11, 0x90]);
  assert.ok(Math.abs(a.delay - 0.01) < 1e-9);
  for (const [i, s] of a.samples.entries()) assert.ok((await src.read(s.offset, s.size)).every(b => b === 0xa0 + i));
});

test('demux rejects files that are not MP4', async () => {
  await assert.rejects(demux(memory([new TextEncoder().encode('RIFF....WAVEfmt ')])), /not an MP4/);
});

test('decode timing: no reordering means no offsets', () => {
  const t = decodeTiming([0, 10, 20, 30], 10);
  assert.deepEqual(t, { durations: [10, 10, 10, 10], ctos: [0, 0, 0, 0], delay: 0 });
});

test('decode timing: offsets are never negative and decode times never pass presentation', () => {
  const pts = [0, 30, 10, 20, 60, 40, 50];
  const t = decodeTiming(pts, 10);
  let dts = 0;
  pts.forEach((p, i) => {
    assert.ok(t.ctos[i] >= 0);
    assert.equal(dts + t.ctos[i] - t.delay, p);
    dts += t.durations[i];
  });
});

test('plan: short clip at 20 MB keeps 1080p, long clip drops resolution and frame rate', () => {
  // 15 s at 20 MB: ~10 Mbit/s
  assert.deepEqual(planVideo(1920, 1080, 60, 10_000_000), { width: 1920, height: 1080, fps: 60 });
  // 3 min at 20 MB: ~0.8 Mbit/s
  const long = planVideo(1920, 1080, 60, 800_000);
  assert.ok(long.height < 720 && long.fps === 30, JSON.stringify(long));
  // 59.94 halves to 29.97, never upscales, keeps even sizes
  assert.equal(planVideo(1280, 720, 59.94, 300_000).fps, 29.97);
  assert.deepEqual(scaled(1080, 1920, 720), { width: 720, height: 1280 });
  assert.deepEqual(scaled(640, 360, 720), { width: 640, height: 360 });
  assert.deepEqual(scaled(1001, 563, 480), { width: 854, height: 480 });
  // A size cap (set after an encoder overshoots) moves to the next size down at the same bitrate
  assert.deepEqual(planVideo(1920, 1080, 60, 10_000_000, 1079), { width: 1280, height: 720, fps: 60 });
});

test('plan: small AAC is copied, big or foreign audio is re-encoded', () => {
  assert.deepEqual(planAudio(5_000_000, { codec: 'mp4a.40.2', bitrate: 128_000, sampleRate: 48000 }), { mode: 'copy', bitrate: 128_000 });
  assert.deepEqual(planAudio(500_000, { codec: 'mp4a.40.2', bitrate: 320_000, sampleRate: 48000 }), { mode: 'encode', bitrate: 64_000 });
  assert.deepEqual(planAudio(5_000_000, { codec: 'opus', bitrate: 96_000, sampleRate: 48000 }), { mode: 'encode', bitrate: 128_000 });
  assert.deepEqual(planAudio(5_000_000, null), { mode: 'none', bitrate: 0 });
});

test('H.264 level fits the size and frame rate', () => {
  assert.equal(avcCodecs(1280, 720, 30)[0], 'avc1.64001f'); // 3.1
  assert.equal(avcCodecs(1920, 1080, 30)[0], 'avc1.640028'); // 4.0
  assert.equal(avcCodecs(1920, 1080, 60)[0], 'avc1.64002a'); // 4.2
  assert.equal(avcCodecs(3840, 2160, 30)[0], 'avc1.640033'); // 5.1
});

test('hevc and av1 codec strings pick the lowest level that fits', () => {
  assert.equal(videoCodecs('hevc', 1280, 720, 30)[0], 'hvc1.1.6.L93.B0'); // 3.1
  assert.equal(videoCodecs('hevc', 1920, 1080, 60)[0], 'hvc1.1.6.L123.B0'); // 4.1
  assert.equal(videoCodecs('hevc', 3840, 2160, 60)[0], 'hvc1.1.6.L153.B0'); // 5.1
  assert.equal(videoCodecs('av1', 1920, 1080, 30)[0], 'av01.0.08M.08'); // 4.0
  assert.equal(videoCodecs('av1', 1920, 1080, 60)[0], 'av01.0.09M.08'); // 4.1
  assert.equal(videoCodecs('av1', 3840, 2160, 60)[0], 'av01.0.13M.08'); // 5.1
  assert.equal(videoCodecs('h264', 1920, 1080, 60)[0], 'avc1.64002a');
});

test('av1: temporal delimiters are dropped and av1C is built from the sequence header', () => {
  // Sequence header payload: profile 0, no timing info, one operating point at level 9 (4.1), main tier
  // bits: 000 0 0 0 0 00000 000000000000 01001 0 + padding
  const payload = [0b00000000, 0b00000000, 0b00000000, 0b01001000];
  const td = [0x12, 0x00]; // temporal delimiter OBU, with size field, empty
  const seq = [0x0a, payload.length, ...payload]; // sequence header OBU, with size field
  const frame = [0x32, 0x02, 0xaa, 0xbb]; // frame OBU, two payload bytes
  const unit = new Uint8Array([...td, ...seq, ...frame]);
  const stripped = stripTemporalDelimiters(unit);
  assert.deepEqual([...stripped], [...seq, ...frame]);
  const c = av1Config(stripped)!;
  assert.deepEqual([...c.subarray(0, 4)], [0x81, 9, 0b00001100, 0]);
  assert.deepEqual([...c.subarray(4)], seq);
  // Without a size field the stored copy gets one
  const bare = av1Config(new Uint8Array([0x08, ...payload]))!;
  assert.deepEqual([...bare.subarray(4)], seq);
});
