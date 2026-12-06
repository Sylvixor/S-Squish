// MP4 muxer. Writes a non-fragmented, "fast start" file: ftyp, then moov (the index), then mdat,
// so players can start before the whole file has arrived. Samples of all tracks are interleaved
// by time in mdat, one sample per chunk.

export type MuxSample = {
  data: Uint8Array;
  duration: number; // track timescale
  cto: number; // composition offset (pts - dts), track timescale, >= 0
  key: boolean;
};

export type MuxTrack = {
  kind: 'video' | 'audio';
  timescale: number;
  entry: Uint8Array; // sample entry box (avc1Entry, hvc1Entry, av01Entry, mp4aEntry, opusEntry)
  samples: MuxSample[];
  width?: number;
  height?: number;
  matrix?: Uint8Array; // 36-byte tkhd transform, e.g. a phone's rotation
  mediaTime?: number; // edit list: media time shown first, track timescale (skips priming / reorder delay)
  delay?: number; // edit list: seconds of nothing before the track starts
};

const MOVIE_SCALE = 1000;
const ascii = new TextEncoder();

type Part = Uint8Array | number[];

const cat = (...parts: Part[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) out.set(p, o), (o += p.length);
  return out;
};

const u16 = (n: number) => [(n >> 8) & 255, n & 255];
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const zeros = (n: number) => new Array<number>(n).fill(0);

// One big-endian uint32 per value, for the per-sample tables
const u32s = (values: number[]) => {
  const out = new Uint8Array(values.length * 4);
  const d = new DataView(out.buffer);
  values.forEach((v, i) => d.setUint32(i * 4, v));
  return out;
};

const box = (type: string, ...parts: Part[]) => {
  const body = cat(...parts);
  return cat(u32(body.length + 8), ascii.encode(type), body);
};

const fullBox = (type: string, version: number, flags: number, ...parts: Part[]) =>
  box(type, [version, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255], ...parts);

const IDENTITY = cat(u32(0x10000), u32(0), u32(0), u32(0), u32(0x10000), u32(0), u32(0), u32(0), u32(0x40000000));

// tkhd transform for a clockwise rotation of a width x height picture, rebuilt rather than copied
// so its translation matches the new (scaled) size
export const rotationMatrix = (degrees: number, width: number, height: number) => {
  const one = 0x10000;
  const [a, b, c, d, x, y] =
    degrees === 90 ? [0, one, -one, 0, height * one, 0]
    : degrees === 180 ? [-one, 0, 0, -one, width * one, height * one]
    : degrees === 270 ? [0, -one, one, 0, 0, width * one]
    : [one, 0, 0, one, 0, 0];
  return cat(u32(a), u32(b), u32(0), u32(c), u32(d), u32(0), u32(x), u32(y), u32(0x40000000));
};

// --- sample entries --------------------------------------------------------------------------

const visualEntry = (type: string, width: number, height: number, config: Uint8Array) =>
  box(
    type,
    zeros(6), u16(1), // reserved, data reference index
    zeros(16), // pre_defined, reserved
    u16(width), u16(height),
    u32(0x480000), u32(0x480000), // 72 dpi
    u32(0), u16(1), // reserved, frame count
    zeros(32), // compressor name
    u16(0x18), u16(0xffff), // depth, pre_defined
    config,
  );

export const avc1Entry = (width: number, height: number, avcC: Uint8Array) => visualEntry('avc1', width, height, box('avcC', avcC));
export const hvc1Entry = (width: number, height: number, hvcC: Uint8Array) => visualEntry('hvc1', width, height, box('hvcC', hvcC));
export const av01Entry = (width: number, height: number, av1C: Uint8Array) => visualEntry('av01', width, height, box('av1C', av1C));

const audioEntry = (type: string, channels: number, sampleRate: number, ...config: Part[]) =>
  box(
    type,
    zeros(6), u16(1),
    zeros(8), // version, revision, vendor
    u16(channels), u16(16), u16(0), u16(0),
    u32(sampleRate * 65536),
    ...config,
  );

// esds: ES descriptor > decoder config (AAC, audio stream) > AudioSpecificConfig, then SL config.
// Every descriptor here is under 128 bytes, so each length fits in one byte.
export const mp4aEntry = (channels: number, sampleRate: number, asc: Uint8Array, bitrate = 0) => {
  const dsi = cat([5, asc.length], asc);
  const dcd = cat([4, 13 + dsi.length, 0x40, 0x15], zeros(3), u32(bitrate), u32(bitrate), dsi);
  const es = cat([3, 3 + dcd.length + 3], u16(1), [0], dcd, [6, 1, 2]);
  return audioEntry('mp4a', channels, sampleRate, fullBox('esds', 0, 0, es));
};

export const opusEntry = (channels: number, preSkip: number, inputRate: number) =>
  audioEntry('Opus', channels, 48000, box('dOps', [0, channels], u16(preSkip), u32(inputRate), u16(0), [0]));

// --- timing helpers --------------------------------------------------------------------------

// Encoders hand out frames in decode order with presentation times. Decode times are the sorted
// presentation times; frames shown before they are decoded (B-frames) get shifted by `delay`, which
// the edit list then hides again. Returns per-frame durations and offsets in the same order.
export const decodeTiming = (pts: number[], lastDuration: number) => {
  const sorted = [...pts].sort((a, b) => a - b);
  const delay = pts.reduce((m, p, i) => Math.max(m, sorted[i] - p), 0); // reduce: spread overflows the stack on long clips
  return {
    durations: sorted.map((t, i) => (i + 1 < sorted.length ? sorted[i + 1] - t : lastDuration)),
    ctos: pts.map((p, i) => p + delay - sorted[i]),
    delay,
  };
};

// Run-length (count, value) pairs
const runs = (values: number[]) => {
  const out: number[] = [];
  for (let i = 0; i < values.length; ) {
    let j = i;
    while (j < values.length && values[j] === values[i]) j++;
    out.push(j - i, values[i]);
    i = j;
  }
  return out;
};

// --- boxes -----------------------------------------------------------------------------------

const toMovie = (t: number, scale: number) => Math.round((t * MOVIE_SCALE) / scale);

function trak(t: MuxTrack, id: number, offsets: number[], co64: boolean) {
  const duration = t.samples.reduce((n, s) => n + s.duration, 0);
  const mediaTime = t.mediaTime ?? 0;
  const delay = t.delay ?? 0;
  const shown = toMovie(duration - mediaTime, t.timescale);
  const delayMovie = Math.round(delay * MOVIE_SCALE);
  const video = t.kind === 'video';

  const edits: number[][] = [];
  if (delayMovie > 0) edits.push([...u32(delayMovie), ...u32(0xffffffff), ...u32(0x10000)]);
  if (mediaTime > 0 || delayMovie > 0) edits.push([...u32(shown), ...u32(mediaTime), ...u32(0x10000)]);

  const tkhd = fullBox(
    'tkhd', 0, 3, // enabled, in movie
    u32(0), u32(0), u32(id), u32(0),
    u32(shown + delayMovie),
    zeros(8), u16(0), u16(0),
    u16(video ? 0 : 0x100), u16(0),
    t.matrix ?? IDENTITY,
    u32((t.width ?? 0) * 65536), u32((t.height ?? 0) * 65536),
  );

  const stts = fullBox('stts', 0, 0, u32s([runs(t.samples.map(s => s.duration)).length / 2, ...runs(t.samples.map(s => s.duration))]));
  const ctoRuns = runs(t.samples.map(s => s.cto));
  const ctts = t.samples.some(s => s.cto) ? fullBox('ctts', 0, 0, u32s([ctoRuns.length / 2, ...ctoRuns])) : new Uint8Array();
  const keys = t.samples.flatMap((s, i) => (s.key ? [i + 1] : []));
  const stss = keys.length < t.samples.length ? fullBox('stss', 0, 0, u32s([keys.length, ...keys])) : new Uint8Array();
  const stsc = fullBox('stsc', 0, 0, u32s([1, 1, 1, 1]));
  const stsz = fullBox('stsz', 0, 0, u32s([0, t.samples.length, ...t.samples.map(s => s.data.length)]));
  const stco = co64
    ? fullBox('co64', 0, 0, u32s([offsets.length]), u32s(offsets.flatMap(o => [Math.floor(o / 2 ** 32), o >>> 0])))
    : fullBox('stco', 0, 0, u32s([offsets.length, ...offsets]));

  const stbl = box('stbl', fullBox('stsd', 0, 0, u32(1), t.entry), stts, ctts, stss, stsc, stsz, stco);
  const dinf = box('dinf', fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, 1)));
  const header = video ? fullBox('vmhd', 0, 1, zeros(8)) : fullBox('smhd', 0, 0, zeros(4));
  const mdia = box(
    'mdia',
    fullBox('mdhd', 0, 0, u32(0), u32(0), u32(t.timescale), u32(duration), u16(0x55c4), u16(0)), // language: und
    fullBox('hdlr', 0, 0, u32(0), ascii.encode(video ? 'vide' : 'soun'), zeros(12), ascii.encode(video ? 'VideoHandler' : 'SoundHandler'), [0]),
    box('minf', header, dinf, stbl),
  );
  const edts = edits.length ? box('edts', fullBox('elst', 0, 0, u32(edits.length), ...edits)) : new Uint8Array();
  return { box: box('trak', tkhd, edts, mdia), duration: shown + delayMovie };
}

function moov(tracks: MuxTracks, offsets: number[][], co64: boolean) {
  const traks = tracks.map((t, i) => trak(t, i + 1, offsets[i], co64));
  const duration = Math.max(0, ...traks.map(t => t.duration));
  const mvhd = fullBox(
    'mvhd', 0, 0,
    u32(0), u32(0), u32(MOVIE_SCALE), u32(duration),
    u32(0x10000), u16(0x100), zeros(10), // rate 1.0, volume 1.0
    IDENTITY, zeros(24),
    u32(tracks.length + 1),
  );
  return box('moov', mvhd, ...traks.map(t => t.box));
}

type MuxTracks = MuxTrack[];

// Returns the file as parts, ready for new Blob(parts): sample data is never copied into one buffer.
export function mux(tracks: MuxTracks): Uint8Array[] {
  // Interleave by decode time
  const order: { track: number; index: number; time: number }[] = [];
  tracks.forEach((t, track) => {
    let dts = 0;
    t.samples.forEach((s, index) => {
      order.push({ track, index, time: dts / t.timescale + (t.delay ?? 0) });
      dts += s.duration;
    });
  });
  order.sort((a, b) => a.time - b.time || a.track - b.track);

  const payload = order.reduce((n, o) => n + tracks[o.track].samples[o.index].data.length, 0);
  // AV1-ISOBMFF asks for the av01 brand when an AV1 track is present
  const av1 = tracks.some(t => String.fromCharCode(...t.entry.subarray(4, 8)) === 'av01');
  const ftyp = box('ftyp', ascii.encode('isom'), u32(0x200), ascii.encode(`isomiso2avc1mp41${av1 ? 'av01' : ''}`));
  const mdatHeader = payload + 8 > 0xffffffff ? cat(u32(1), ascii.encode('mdat'), u32(Math.floor((payload + 16) / 2 ** 32)), u32((payload + 16) >>> 0)) : cat(u32(payload + 8), ascii.encode('mdat'));

  const place = (base: number) => {
    const offsets = tracks.map(t => new Array<number>(t.samples.length));
    let o = base;
    for (const { track, index } of order) {
      offsets[track][index] = o;
      o += tracks[track].samples[index].data.length;
    }
    return offsets;
  };

  // The index's size doesn't depend on the offset values, so size it once with placeholders
  const co64 = ftyp.length + payload + 1024 * 1024 + order.length * 32 > 0xffffffff;
  const size = moov(tracks, place(0), co64).length;
  const header = moov(tracks, place(ftyp.length + size + mdatHeader.length), co64);

  return [ftyp, header, mdatHeader, ...order.map(o => tracks[o.track].samples[o.index].data)];
}
