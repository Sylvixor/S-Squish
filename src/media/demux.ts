// MP4 / MOV demuxer. Reads the box tree and sample tables through a Source, so a large file is
// never loaded whole: only the header boxes and, later, the sample ranges that get decoded.
// Handles plain and fragmented MP4 and QuickTime MOV. Codec strings follow the WebCodecs registry.

export type Source = {
  size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
};

export const blobSource = (blob: Blob): Source => ({
  size: blob.size,
  read: async (offset, length) => new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer()),
});

export type Sample = {
  offset: number; // byte position in the file
  size: number;
  pts: number; // presentation time, track timescale
  duration: number; // track timescale
  key: boolean;
};

export type Track = {
  id: number;
  kind: 'video' | 'audio';
  format: string; // sample entry type, e.g. avc1, hvc1, mp4a
  codec: string | null; // WebCodecs codec string; null when this demuxer can't describe the codec
  description?: Uint8Array; // avcC / hvcC / av1C payload, or the AAC AudioSpecificConfig
  timescale: number;
  width: number; // video: sample entry size (coded orientation)
  height: number;
  matrix: Uint8Array; // video: 36-byte tkhd transform (rotation), copied to the output as-is
  sampleRate: number; // audio
  channels: number; // audio
  samples: Sample[]; // decode order
  // From the edit list: presentation seconds = (pts - mediaStart) / timescale + delay
  mediaStart: number;
  delay: number;
};

export type Movie = {
  duration: number; // seconds
  tracks: Track[];
};

export class DemuxError extends Error {}

const IDENTITY = new Uint8Array([0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 64, 0, 0, 0]);

type Box = { type: string; start: number; end: number }; // start: first payload byte

const fourcc = (d: DataView, p: number) =>
  String.fromCharCode(d.getUint8(p), d.getUint8(p + 1), d.getUint8(p + 2), d.getUint8(p + 3));

const u64 = (d: DataView, p: number) => d.getUint32(p) * 2 ** 32 + d.getUint32(p + 4);
const s64 = (d: DataView, p: number) => d.getInt32(p) * 2 ** 32 + d.getUint32(p + 4);

function* boxes(d: DataView, start: number, end: number): Generator<Box> {
  let p = start;
  while (p + 8 <= end) {
    let size = d.getUint32(p);
    let header = 8;
    if (size === 1) {
      size = u64(d, p + 8);
      header = 16;
    } else if (size === 0) {
      size = end - p;
    }
    if (size < header || p + size > end) return; // truncated or garbage: stop at what parsed
    yield { type: fourcc(d, p + 4), start: p + header, end: p + size };
    p += size;
  }
}

const child = (d: DataView, parent: Box, type: string) => {
  for (const b of boxes(d, parent.start, parent.end)) if (b.type === type) return b;
  return undefined;
};

const path = (d: DataView, parent: Box, ...types: string[]) => {
  let b: Box | undefined = parent;
  for (const t of types) b = b && child(d, b, t);
  return b;
};

const childrenOf = (d: DataView, parent: Box, type: string) =>
  [...boxes(d, parent.start, parent.end)].filter(b => b.type === type);

const hex2 = (n: number) => n.toString(16).padStart(2, '0');
const dec2 = (n: number) => String(n).padStart(2, '0');

// --- codec strings --------------------------------------------------------------------------

const avcCodec = (avcC: Uint8Array) => `avc1.${hex2(avcC[1])}${hex2(avcC[2])}${hex2(avcC[3])}`;

const hevcCodec = (format: string, c: Uint8Array) => {
  const space = c[1] >> 6;
  const tier = (c[1] >> 5) & 1;
  const profile = c[1] & 31;
  let compat = ((c[2] << 24) | (c[3] << 16) | (c[4] << 8) | c[5]) >>> 0;
  let reversed = 0;
  for (let i = 0; i < 32; i++, compat >>>= 1) reversed = ((reversed << 1) | (compat & 1)) >>> 0;
  const constraints = [...c.subarray(6, 12)];
  while (constraints.length && constraints[constraints.length - 1] === 0) constraints.pop();
  const parts = [format, `${['', 'A', 'B', 'C'][space]}${profile}`, reversed.toString(16), `${tier ? 'H' : 'L'}${c[12]}`];
  return [...parts, ...constraints.map(b => b.toString(16))].join('.');
};

const vp9Codec = (vpcC: Uint8Array) => `vp09.${dec2(vpcC[4])}.${dec2(vpcC[5])}.${dec2(vpcC[6] >> 4)}`;

const av1Codec = (av1C: Uint8Array) => {
  const profile = av1C[1] >> 5;
  const level = av1C[1] & 31;
  const tier = av1C[2] >> 7;
  const depth = (av1C[2] >> 6) & 1 ? ((av1C[2] >> 5) & 1 ? 12 : 10) : 8;
  return `av01.${profile}.${dec2(level)}${tier ? 'H' : 'M'}.${dec2(depth)}`;
};

// MPEG-4 descriptor length: up to four 7-bit groups
const descriptor = (b: Uint8Array, p: number) => {
  const tag = b[p++];
  let len = 0;
  for (let i = 0; i < 4; i++) {
    const v = b[p++];
    len = (len << 7) | (v & 127);
    if (!(v & 128)) break;
  }
  return { tag, start: p, end: p + len };
};

// esds payload (after version/flags) -> object type and decoder specific info
const parseEsds = (b: Uint8Array) => {
  let es = descriptor(b, 0);
  if (es.tag !== 3) return null;
  let p = es.start + 2;
  const flags = b[p++];
  if (flags & 128) p += 2;
  if (flags & 64) p += 1 + b[p];
  if (flags & 32) p += 2;
  const dc = descriptor(b, p);
  if (dc.tag !== 4) return null;
  const objectType = b[dc.start];
  es = descriptor(b, dc.start + 13);
  const asc = es.tag === 5 && es.end <= b.length ? b.slice(es.start, es.end) : undefined;
  return { objectType, asc };
};

const aacCodec = (objectType: number, asc?: Uint8Array) => {
  if (objectType === 0x69 || objectType === 0x6b) return 'mp3';
  if (objectType !== 0x40 && objectType !== 0x66 && objectType !== 0x67 && objectType !== 0x68) return null;
  if (!asc?.length) return 'mp4a.40.2';
  let aot = asc[0] >> 3;
  if (aot === 31) aot = 32 + (((asc[0] & 7) << 3) | (asc[1] >> 5));
  return `mp4a.40.${aot}`;
};

// --- sample entries --------------------------------------------------------------------------

type Entry = Pick<Track, 'format' | 'codec' | 'description' | 'width' | 'height' | 'sampleRate' | 'channels'>;

const findDeep = (d: DataView, start: number, end: number, type: string): Box | undefined => {
  for (const b of boxes(d, start, end)) {
    if (b.type === type) return b;
    if (b.type === 'wave') {
      const inner = findDeep(d, b.start, b.end, type);
      if (inner) return inner;
    }
  }
  return undefined;
};

function parseEntry(d: DataView, stsd: Box, kind: Track['kind']): Entry | null {
  const entry = boxes(d, stsd.start + 8, stsd.end).next().value;
  if (!entry) return null;
  const bytes = (b: Box) => new Uint8Array(d.buffer, d.byteOffset + b.start, b.end - b.start).slice();
  const base: Entry = { format: entry.type, codec: null, width: 0, height: 0, sampleRate: 0, channels: 0 };

  if (kind === 'video') {
    base.width = d.getUint16(entry.start + 24);
    base.height = d.getUint16(entry.start + 26);
    const kids = entry.start + 78;
    const config = (t: string) => {
      for (const b of boxes(d, kids, entry.end)) if (b.type === t) return bytes(b);
      return undefined;
    };
    if (entry.type === 'avc1' || entry.type === 'avc3') {
      base.description = config('avcC');
      if (base.description) base.codec = avcCodec(base.description);
    } else if (entry.type === 'hvc1' || entry.type === 'hev1') {
      base.description = config('hvcC');
      if (base.description) base.codec = hevcCodec(entry.type, base.description);
    } else if (entry.type === 'vp09') {
      const vpcC = config('vpcC');
      if (vpcC) base.codec = vp9Codec(vpcC);
    } else if (entry.type === 'av01') {
      base.description = config('av1C');
      if (base.description) base.codec = av1Codec(base.description);
    }
    return base;
  }

  // Audio sample entry; QuickTime versions 1 and 2 add fields before the child boxes
  const version = d.getUint16(entry.start + 8);
  base.channels = d.getUint16(entry.start + 16);
  base.sampleRate = d.getUint32(entry.start + 24) >>> 16;
  let kids = entry.start + 28;
  if (version === 1) kids += 16;
  if (version === 2) {
    base.sampleRate = Math.round(d.getFloat64(entry.start + 32));
    base.channels = d.getUint32(entry.start + 40);
    kids += 36;
  }
  if (entry.type === 'mp4a' || entry.type === '.mp3') {
    const esds = findDeep(d, kids, entry.end, 'esds');
    const info = esds && parseEsds(new Uint8Array(d.buffer, d.byteOffset + esds.start + 4, esds.end - esds.start - 4));
    if (info) {
      base.codec = aacCodec(info.objectType, info.asc);
      if (base.codec?.startsWith('mp4a')) base.description = info.asc;
      // The AudioSpecificConfig holds the real rate and channel layout (QuickTime may store 0 here)
      if (info.asc && info.asc.length >= 2) {
        const rates = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
        const index = ((info.asc[0] & 7) << 1) | (info.asc[1] >> 7);
        const config = (info.asc[1] >> 3) & 15;
        if (rates[index] && !base.sampleRate) base.sampleRate = rates[index];
        if (config >= 1 && config <= 6 && !base.channels) base.channels = config;
      }
    } else if (entry.type === '.mp3') {
      base.codec = 'mp3';
    }
  } else if (entry.type === 'Opus') {
    // WebCodecs wants an Ogg OpusHead; MP4 stores the same fields big-endian in dOps
    const dOps = findDeep(d, kids, entry.end, 'dOps');
    if (dOps) {
      const p = dOps.start;
      const head = new Uint8Array(19 + Math.max(0, dOps.end - p - 11));
      const h = new DataView(head.buffer);
      head.set(new TextEncoder().encode('OpusHead'));
      head[8] = 1;
      head[9] = d.getUint8(p + 1);
      h.setUint16(10, d.getUint16(p + 2), true);
      h.setUint32(12, d.getUint32(p + 4), true);
      h.setInt16(16, d.getInt16(p + 8), true);
      head.set(new Uint8Array(d.buffer, d.byteOffset + p + 10, dOps.end - p - 10), 18);
      base.codec = 'opus';
      base.description = head;
      base.channels = head[9];
    }
  }
  return base;
}

// --- sample tables ---------------------------------------------------------------------------

function tableSamples(d: DataView, stbl: Box): Sample[] {
  const stsz = child(d, stbl, 'stsz');
  const stz2 = child(d, stbl, 'stz2');
  const sizes: number[] = [];
  if (stsz) {
    const fixed = d.getUint32(stsz.start + 4);
    const count = d.getUint32(stsz.start + 8);
    for (let i = 0; i < count; i++) sizes.push(fixed || d.getUint32(stsz.start + 12 + i * 4));
  } else if (stz2) {
    const field = d.getUint8(stz2.start + 7);
    const count = d.getUint32(stz2.start + 8);
    for (let i = 0; i < count; i++) {
      const p = stz2.start + 12;
      if (field === 16) sizes.push(d.getUint16(p + i * 2));
      else if (field === 8) sizes.push(d.getUint8(p + i));
      else sizes.push((d.getUint8(p + (i >> 1)) >> (i & 1 ? 0 : 4)) & 15);
    }
  }
  const n = sizes.length;
  if (!n) return [];

  const chunks: number[] = [];
  const stco = child(d, stbl, 'stco');
  const co64 = child(d, stbl, 'co64');
  if (stco) for (let i = 0, c = d.getUint32(stco.start + 4); i < c; i++) chunks.push(d.getUint32(stco.start + 8 + i * 4));
  if (co64) for (let i = 0, c = d.getUint32(co64.start + 4); i < c; i++) chunks.push(u64(d, co64.start + 8 + i * 8));

  const offsets = new Array<number>(n).fill(0);
  const stsc = child(d, stbl, 'stsc');
  if (stsc) {
    const entries = d.getUint32(stsc.start + 4);
    let s = 0;
    for (let e = 0; e < entries && s < n; e++) {
      const p = stsc.start + 8 + e * 12;
      const first = d.getUint32(p);
      const perChunk = d.getUint32(p + 4);
      const next = e + 1 < entries ? d.getUint32(p + 12) : chunks.length + 1;
      for (let c = first; c < next && s < n; c++) {
        let off = chunks[c - 1] ?? 0;
        for (let k = 0; k < perChunk && s < n; k++, s++) {
          offsets[s] = off;
          off += sizes[s];
        }
      }
    }
  }

  const durations = new Array<number>(n).fill(0);
  const stts = child(d, stbl, 'stts');
  if (stts) {
    let s = 0;
    for (let e = 0, c = d.getUint32(stts.start + 4); e < c; e++) {
      const count = d.getUint32(stts.start + 8 + e * 8);
      const delta = d.getUint32(stts.start + 12 + e * 8);
      for (let k = 0; k < count && s < n; k++) durations[s++] = delta;
    }
  }

  const ctts = child(d, stbl, 'ctts');
  const ct = new Array<number>(n).fill(0);
  if (ctts) {
    let s = 0;
    // Read as signed in both versions: some writers store negative offsets in version 0
    for (let e = 0, c = d.getUint32(ctts.start + 4); e < c; e++) {
      const count = d.getUint32(ctts.start + 8 + e * 8);
      const offset = d.getInt32(ctts.start + 12 + e * 8);
      for (let k = 0; k < count && s < n; k++) ct[s++] = offset;
    }
  }

  const stss = child(d, stbl, 'stss');
  let keys: Set<number> | null = null;
  if (stss) {
    keys = new Set();
    for (let e = 0, c = d.getUint32(stss.start + 4); e < c; e++) keys.add(d.getUint32(stss.start + 8 + e * 4) - 1);
  }

  const samples: Sample[] = [];
  let dts = 0;
  for (let i = 0; i < n; i++) {
    samples.push({ offset: offsets[i], size: sizes[i], pts: dts + ct[i], duration: durations[i], key: keys ? keys.has(i) : true });
    dts += durations[i];
  }
  return samples;
}

type Trex = { duration: number; size: number; flags: number };

function fragmentSamples(moofs: { offset: number; data: Uint8Array }[], trackId: number, trex: Trex | undefined, startDts: number): Sample[] {
  const samples: Sample[] = [];
  let dts = startDts;
  for (const moof of moofs) {
    const d = new DataView(moof.data.buffer, moof.data.byteOffset, moof.data.byteLength);
    const root = boxes(d, 0, d.byteLength).next().value;
    if (!root) continue;
    for (const traf of childrenOf(d, root, 'traf')) {
      const tfhd = child(d, traf, 'tfhd');
      if (!tfhd || d.getUint32(tfhd.start + 4) !== trackId) continue;
      const tf = d.getUint32(tfhd.start) & 0xffffff;
      let p = tfhd.start + 8;
      let base = moof.offset;
      if (tf & 1) {
        base = u64(d, p);
        p += 8;
      }
      if (tf & 2) p += 4;
      let defDuration = trex?.duration ?? 0;
      let defSize = trex?.size ?? 0;
      let defFlags = trex?.flags ?? 0;
      if (tf & 8) (defDuration = d.getUint32(p)), (p += 4);
      if (tf & 16) (defSize = d.getUint32(p)), (p += 4);
      if (tf & 32) defFlags = d.getUint32(p);

      const tfdt = child(d, traf, 'tfdt');
      if (tfdt) dts = d.getUint8(tfdt.start) === 1 ? u64(d, tfdt.start + 4) : d.getUint32(tfdt.start + 4);

      let dataEnd = base;
      for (const trun of childrenOf(d, traf, 'trun')) {
        const version = d.getUint8(trun.start);
        const rf = d.getUint32(trun.start) & 0xffffff;
        const count = d.getUint32(trun.start + 4);
        let q = trun.start + 8;
        let offset = dataEnd;
        if (rf & 1) (offset = base + d.getInt32(q)), (q += 4);
        let firstFlags: number | null = null;
        if (rf & 4) (firstFlags = d.getUint32(q)), (q += 4);
        for (let i = 0; i < count; i++) {
          const duration = rf & 0x100 ? d.getUint32((q += 4) - 4) : defDuration;
          const size = rf & 0x200 ? d.getUint32((q += 4) - 4) : defSize;
          let flags = rf & 0x400 ? d.getUint32((q += 4) - 4) : defFlags;
          if (i === 0 && firstFlags !== null) flags = firstFlags;
          const cto = rf & 0x800 ? (version ? d.getInt32((q += 4) - 4) : d.getUint32((q += 4) - 4)) : 0;
          samples.push({ offset, size, pts: dts + cto, duration, key: !(flags & 0x10000) });
          offset += size;
          dts += duration;
        }
        dataEnd = offset;
      }
    }
  }
  return samples;
}

// --- top level -------------------------------------------------------------------------------

export async function demux(src: Source): Promise<Movie> {
  let moov: Uint8Array | null = null;
  const moofs: { offset: number; data: Uint8Array }[] = [];
  let first = true;
  for (let p = 0; p + 8 <= src.size; ) {
    const h = await src.read(p, 16);
    const d = new DataView(h.buffer, h.byteOffset, h.byteLength);
    let size = d.getUint32(0);
    const type = fourcc(d, 4);
    let header = 8;
    if (size === 1 && h.length >= 16) (size = u64(d, 8)), (header = 16);
    else if (size === 0) size = src.size - p;
    if (first && !['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip', 'pnot', 'uuid', 'styp'].includes(type)) {
      throw new DemuxError('not an MP4 or MOV file');
    }
    first = false;
    if (size < header) break;
    if (type === 'moov') moov = await src.read(p + header, Math.min(size, src.size - p) - header);
    else if (type === 'moof') moofs.push({ offset: p, data: await src.read(p, Math.min(size, src.size - p)) });
    p += size;
  }
  if (!moov) throw new DemuxError('file has no movie header (moov); it may be cut off or still recording');

  const d = new DataView(moov.buffer, moov.byteOffset, moov.byteLength);
  const root: Box = { type: 'moov', start: 0, end: d.byteLength };
  if (child(d, root, 'cmov')) throw new DemuxError('compressed QuickTime headers are not supported');

  const mvhd = child(d, root, 'mvhd');
  const movieScale = mvhd ? d.getUint32(mvhd.start + (d.getUint8(mvhd.start) === 1 ? 20 : 12)) || 1000 : 1000;

  const trexById = new Map<number, Trex>();
  const mvex = child(d, root, 'mvex');
  if (mvex) {
    for (const t of childrenOf(d, mvex, 'trex')) {
      trexById.set(d.getUint32(t.start + 4), { duration: d.getUint32(t.start + 12), size: d.getUint32(t.start + 16), flags: d.getUint32(t.start + 20) });
    }
  }

  const tracks: Track[] = [];
  for (const trak of childrenOf(d, root, 'trak')) {
    const tkhd = child(d, trak, 'tkhd');
    const mdhd = path(d, trak, 'mdia', 'mdhd');
    const hdlr = path(d, trak, 'mdia', 'hdlr');
    const stbl = path(d, trak, 'mdia', 'minf', 'stbl');
    if (!tkhd || !mdhd || !hdlr || !stbl) continue;
    const handler = fourcc(d, hdlr.start + 8);
    const kind = handler === 'vide' ? 'video' : handler === 'soun' ? 'audio' : null;
    if (!kind) continue;
    const stsd = child(d, stbl, 'stsd');
    const entry = stsd && parseEntry(d, stsd, kind);
    if (!entry) continue;

    const v1 = d.getUint8(tkhd.start) === 1;
    const id = d.getUint32(tkhd.start + (v1 ? 20 : 12));
    const matrixAt = tkhd.start + (v1 ? 52 : 40);
    const matrix = new Uint8Array(d.buffer, d.byteOffset + matrixAt, 36).slice();
    const timescale = d.getUint32(mdhd.start + (d.getUint8(mdhd.start) === 1 ? 20 : 12)) || 1;

    let samples = tableSamples(d, stbl);
    if (moofs.length) {
      const end = samples.length ? samples[samples.length - 1].pts + samples[samples.length - 1].duration : 0;
      samples = samples.concat(fragmentSamples(moofs, id, trexById.get(id), end));
    }
    if (!samples.length) continue;

    // Edit list: leading empty edits delay the track, the first real edit says where media starts
    let mediaStart = 0;
    let delay = 0;
    const elst = path(d, trak, 'edts', 'elst');
    if (elst) {
      const ev1 = d.getUint8(elst.start) === 1;
      const count = d.getUint32(elst.start + 4);
      for (let e = 0, p = elst.start + 8; e < count; e++, p += ev1 ? 20 : 12) {
        const segment = ev1 ? u64(d, p) : d.getUint32(p);
        const time = ev1 ? s64(d, p + 8) : d.getInt32(p + 4);
        if (time === -1) {
          delay += segment / movieScale;
          continue;
        }
        mediaStart = time;
        break;
      }
    }

    tracks.push({ id, kind, ...entry, timescale, matrix: kind === 'video' ? matrix : IDENTITY, samples, mediaStart, delay });
  }

  if (!tracks.length) throw new DemuxError('no audio or video tracks found');
  const duration = Math.max(
    ...tracks.map(t => {
      const last = t.samples.reduce((m, s) => Math.max(m, s.pts + s.duration), 0);
      return (last - t.mediaStart) / t.timescale + t.delay;
    }),
  );
  return { duration, tracks };
}

// Presentation time of a sample in seconds, after the edit list
export const presentation = (t: Track, pts: number) => (pts - t.mediaStart) / t.timescale + t.delay;

// Clockwise rotation in degrees from a tkhd matrix (a b u / c d v / x y w, 16.16 fixed point)
export const rotation = (matrix: Uint8Array) => {
  const d = new DataView(matrix.buffer, matrix.byteOffset, 36);
  const a = d.getInt32(0) / 65536;
  const b = d.getInt32(4) / 65536;
  return ((Math.round((Math.atan2(b, a) * 180) / Math.PI / 90) * 90) % 360 + 360) % 360;
};
