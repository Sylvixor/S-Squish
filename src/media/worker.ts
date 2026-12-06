// Compression worker: demux -> WebCodecs decode -> scale -> WebCodecs encode -> mux, all on the
// user's machine. Runs off the main thread so the page stays smooth.

import { blobSource, demux, presentation, rotation, DemuxError, type Movie, type Sample, type Source, type Track } from './demux.ts';
import { av1Config, stripTemporalDelimiters } from './av1.ts';
import { av01Entry, avc1Entry, decodeTiming, hvc1Entry, mp4aEntry, mux, opusEntry, rotationMatrix, type MuxSample, type MuxTrack } from './mux.ts';
import { containerBytes, MIN_VIDEO_BITRATE, planAudio, planVideo, videoCodecs, type VideoCodec, type VideoPlan } from './plan.ts';
import type { FromWorker, ProbeInfo, Stage, ToWorker } from './protocol.ts';

const post = (msg: FromWorker) => self.postMessage(msg);

let lastProgress = 0;
const progress = (stage: Stage, fraction: number) => {
  const now = performance.now();
  if (now - lastProgress < 80) return;
  lastProgress = now;
  post({ type: 'progress', stage, fraction: Math.min(Math.max(fraction, 0), 1) });
};

const LABELS: Record<string, string> = {
  avc1: 'h264', avc3: 'h264', hvc1: 'hevc', hev1: 'hevc', vp09: 'vp9', av01: 'av1',
  mp4a: 'aac', '.mp3': 'mp3', Opus: 'opus', 'ac-3': 'ac3', 'ec-3': 'eac3', lpcm: 'pcm', sowt: 'pcm', twos: 'pcm',
};
const label = (t: Track) => (t.codec === 'mp3' ? 'mp3' : LABELS[t.format] ?? t.format.trim());

const copyBytes = (src: AllowSharedBufferSource) =>
  src instanceof ArrayBuffer || src instanceof SharedArrayBuffer ? new Uint8Array(src).slice() : new Uint8Array(src.buffer, src.byteOffset, src.byteLength).slice();

const span = (t: Track) => t.samples.reduce((n, s) => n + s.duration, 0) / t.timescale;
const bitrateOf = (t: Track) => (t.samples.reduce((n, s) => n + s.size, 0) * 8) / span(t);
const fpsOf = (t: Track) => Math.round((t.samples.length / span(t)) * 1000) / 1000;
const videoOf = (m: Movie) => m.tracks.find(t => t.kind === 'video');
const audioOf = (m: Movie) => m.tracks.find(t => t.kind === 'audio') ?? null;

// One file read covers many consecutive samples (audio and video are interleaved in the file)
const WINDOW = 8 << 20;
function sampleReader(src: Source, samples: Sample[]) {
  let buf: Uint8Array = new Uint8Array(0);
  let start = 0;
  return async (i: number) => {
    const s = samples[i];
    if (s.offset < start || s.offset + s.size > start + buf.length) {
      let end = s.offset + s.size;
      for (let j = i + 1; j < samples.length; j++) {
        const n = samples[j];
        if (n.offset < s.offset || n.offset + n.size - s.offset > WINDOW) break;
        end = Math.max(end, n.offset + n.size);
      }
      start = s.offset;
      buf = await src.read(start, end - start);
      if (buf.length < end - start) throw new Error('the file ends early; it may be cut off');
    }
    return buf.subarray(s.offset - start, s.offset - start + s.size);
  };
}

// Waits until `busy` is false, waking on codec queue changes (with a timer as a safety net). A codec that takes
// no work for 20 seconds has hung, and the job fails instead of waiting forever.
const STALL = 20000;
const stalled = () => new Error('the encoder stopped responding. try again, or try Chrome');
const within = <T,>(work: Promise<T>) => Promise.race([work, new Promise<never>((_, no) => setTimeout(() => no(stalled()), STALL))]);
type Waker = { wait(busy: () => boolean): Promise<void>; poke(): void };
const waker = (): Waker => {
  let wake: (() => void) | null = null;
  let moved = performance.now();
  return {
    poke: () => (wake?.(), (wake = null), (moved = performance.now())),
    async wait(busy) {
      while (busy()) {
        if (performance.now() - moved > STALL) throw stalled();
        await new Promise<void>(r => ((wake = r), setTimeout(r, 50)));
      }
      moved = performance.now();
    },
  };
};

const videoDecoderConfig = (t: Track): VideoDecoderConfig => ({
  codec: t.codec ?? '',
  description: t.description,
  codedWidth: t.width,
  codedHeight: t.height,
});

const audioDecoderConfig = (t: Track): AudioDecoderConfig => ({
  codec: t.codec ?? '',
  sampleRate: t.sampleRate,
  numberOfChannels: t.channels,
  description: t.description,
});

async function videoSupported(t: Track) {
  if (!t.codec || typeof VideoDecoder === 'undefined') return false;
  try {
    return !!(await VideoDecoder.isConfigSupported(videoDecoderConfig(t))).supported;
  } catch {
    return false;
  }
}

async function audioDecodable(t: Track) {
  if (!t.codec || typeof AudioDecoder === 'undefined' || typeof AudioEncoder === 'undefined') return false;
  try {
    return !!(await AudioDecoder.isConfigSupported(audioDecoderConfig(t))).supported;
  } catch {
    return false;
  }
}

const aacCopyable = (t: Track) => !!t.codec?.startsWith('mp4a.40.') && t.sampleRate > 0 && t.sampleRate < 65536;

async function probe(movie: Movie): Promise<ProbeInfo> {
  const v = videoOf(movie);
  if (!v) throw new DemuxError('no video track found');
  const a = audioOf(movie);
  const swap = rotation(v.matrix) % 180 === 90;
  return {
    duration: movie.duration,
    video: { codec: label(v), width: swap ? v.height : v.width, height: swap ? v.width : v.height, fps: fpsOf(v), supported: await videoSupported(v) },
    audio: a && { codec: label(a), channels: a.channels, sampleRate: a.sampleRate, bitrate: bitrateOf(a), copyable: aacCopyable(a), supported: aacCopyable(a) || (await audioDecodable(a)) },
  };
}

// --- audio -----------------------------------------------------------------------------------

const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

// AAC-LC AudioSpecificConfig, for when the encoder doesn't hand one out
const ascFor = (rate: number, channels: number) => {
  const index = Math.max(0, AAC_RATES.indexOf(rate));
  return new Uint8Array([(2 << 3) | (index >> 1), ((index & 1) << 7) | (channels << 3)]);
};

async function copyAudio(src: Source, a: Track, t0: number): Promise<MuxTrack | null> {
  const k = a.samples.findIndex(s => presentation(a, s.pts + s.duration) > t0);
  if (k < 0) return null;
  const read = sampleReader(src, a.samples);
  const samples: MuxSample[] = [];
  for (let i = k; i < a.samples.length; i++) {
    const s = a.samples[i];
    samples.push({ data: (await read(i)).slice(), duration: s.duration, cto: 0, key: true });
    if (i % 200 === 0) progress('audio', (i - k) / (a.samples.length - k));
  }
  const first = presentation(a, a.samples[k].pts);
  const bitrate = Math.round((samples.reduce((n, s) => n + s.data.length, 0) * 8) / span(a));
  return {
    kind: 'audio',
    timescale: a.timescale,
    entry: mp4aEntry(a.channels || 2, a.sampleRate, a.description ?? ascFor(a.sampleRate, a.channels || 2), bitrate),
    samples,
    mediaTime: first < t0 ? Math.round((t0 - first) * a.timescale) : 0,
    delay: first > t0 ? first - t0 : 0,
  };
}

// Streaming linear resampler; keeps its position between buffers so there are no clicks at the seams
function resampler(from: number, to: number, channels: number) {
  const step = from / to;
  let pos = 0; // input position of the next output sample, relative to the current buffer (-1 = last sample of the previous one)
  const last = new Float32Array(channels);
  return (planes: Float32Array[]) => {
    const n = planes[0].length;
    const count = pos > n - 1 ? 0 : Math.floor((n - 1 - pos) / step) + 1;
    const out = planes.map(() => new Float32Array(count));
    for (let k = 0; k < count; k++) {
      const x = pos + k * step;
      const i = Math.floor(x);
      const f = x - i;
      for (let c = 0; c < planes.length; c++) {
        const p = planes[c];
        const s0 = i < 0 ? last[c] : p[i];
        out[c][k] = s0 + ((p[i + 1] ?? s0) - s0) * f;
      }
    }
    pos += count * step - n;
    planes.forEach((p, c) => (last[c] = p[n - 1]));
    return out;
  };
}

// More than two channels: even channels average into left, odd into right.
// shortcut: ignores the real speaker layout (centre, LFE); fine for game and phone clips, upgrade for 5.1 films.
const downmix = (planes: Float32Array[], channels: number) => {
  if (planes.length <= channels) return planes;
  if (channels === 1) return [planes.reduce((acc, p) => acc.map((v, i) => v + p[i] / planes.length), new Float32Array(planes[0].length))];
  const out = [new Float32Array(planes[0].length), new Float32Array(planes[0].length)];
  planes.forEach((p, c) => {
    const target = out[c % 2];
    const share = Math.ceil((planes.length - (c % 2)) / 2);
    for (let i = 0; i < p.length; i++) target[i] += p[i] / share;
  });
  return out;
};

async function pickAudioEncoder(rate: number, channels: number, bitrate: number) {
  const candidates: AudioEncoderConfig[] = [
    { codec: 'mp4a.40.2', sampleRate: rate, numberOfChannels: channels, bitrate },
    { codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: channels, bitrate },
    { codec: 'opus', sampleRate: 48000, numberOfChannels: channels, bitrate },
  ];
  for (const config of candidates) {
    try {
      if ((await AudioEncoder.isConfigSupported(config)).supported) return config;
    } catch {
      // try the next one
    }
  }
  throw new Error('no audio encoder available');
}

// AAC encoders put silent "priming" samples in front (2112 on macOS) and WebCodecs doesn't say how
// many. Measure it: run a click through this exact encoder and a decoder, see where it comes out.
async function aacPriming(config: AudioEncoderConfig): Promise<number> {
  const rate = config.sampleRate;
  const channels = config.numberOfChannels;
  const at = 4096;
  const len = 16384;
  try {
    const chunks: EncodedAudioChunk[] = [];
    let description: Uint8Array | undefined;
    const encoder = new AudioEncoder({
      output: (chunk, meta) => {
        chunks.push(chunk);
        if (meta?.decoderConfig?.description) description ??= copyBytes(meta.decoderConfig.description);
      },
      error: () => {},
    });
    encoder.configure(config);
    const input = new Float32Array(len * channels);
    for (let c = 0; c < channels; c++) for (let i = 0; i < 32; i++) input[c * len + at + i] = 0.9 * Math.sin((i / 32) * Math.PI); // short smooth click
    const data = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: len, numberOfChannels: channels, timestamp: 0, data: input });
    encoder.encode(data);
    data.close();
    await within(encoder.flush());
    encoder.close();

    const decoded: Float32Array[] = [];
    const decoder = new AudioDecoder({
      output: d => {
        const p = new Float32Array(d.numberOfFrames);
        d.copyTo(p, { planeIndex: 0, format: 'f32-planar' });
        decoded.push(p);
        d.close();
      },
      error: () => {},
    });
    decoder.configure({ codec: config.codec, sampleRate: rate, numberOfChannels: channels, description });
    chunks.forEach(c => decoder.decode(c));
    await within(decoder.flush());
    decoder.close();

    let peak = 0;
    let where = at;
    let i = 0;
    for (const p of decoded) for (const v of p) (Math.abs(v) > peak && ((peak = Math.abs(v)), (where = i))), i++;
    const delay = where - (at + 16); // the click peaks 16 samples in
    return delay > 0 && delay < 8192 ? delay : 0;
  } catch {
    return 0;
  }
}

async function encodeAudio(src: Source, a: Track, t0: number, bitrate: number, duration: number): Promise<MuxTrack | null> {
  if (!(await audioDecodable(a))) throw new Error('audio decoder not available');
  const channels = Math.min(a.channels || 2, 2);
  const config = await pickAudioEncoder(a.sampleRate, channels, bitrate);
  const rate = config.sampleRate;
  const resample = rate !== a.sampleRate ? resampler(a.sampleRate, rate, channels) : null;
  const opus = config.codec === 'opus';
  const priming = opus ? 0 : await aacPriming(config);

  const chunks: { data: Uint8Array; duration: number }[] = [];
  let description: Uint8Array | undefined;
  let failure: unknown = null;
  const w = waker();
  const fail = (e: unknown) => ((failure ??= e), w.poke());

  const encoder = new AudioEncoder({
    output: (chunk, meta) => {
      if (meta?.decoderConfig?.description && !description) description = copyBytes(meta.decoderConfig.description);
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      chunks.push({ data, duration: chunk.duration ?? 0 });
    },
    error: fail,
  });
  encoder.configure(config);
  encoder.ondequeue = w.poke;

  let written = 0; // output frames so far
  let startUs: number | null = null;
  const decoder = new AudioDecoder({
    output: data => {
      try {
        const n = data.numberOfFrames;
        const planes = Array.from({ length: data.numberOfChannels }, (_, c) => {
          const p = new Float32Array(n);
          data.copyTo(p, { planeIndex: c, format: 'f32-planar' });
          return p;
        });
        const start = data.timestamp / 1e6 - t0;
        data.close();
        const skip = start < 0 ? Math.min(n, Math.round(-start * a.sampleRate)) : 0;
        if (skip >= n) return;
        let mixed = downmix(planes, channels).map(p => p.subarray(skip));
        if (resample) mixed = resample(mixed);
        const len = mixed[0].length;
        if (!len) return;
        startUs ??= Math.max(0, start) * 1e6;
        const buf = new Float32Array(len * channels);
        mixed.forEach((p, c) => buf.set(p, c * len));
        const out = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: len, numberOfChannels: channels, timestamp: startUs + (written / rate) * 1e6, data: buf });
        encoder.encode(out);
        out.close();
        written += len;
        progress('audio', written / rate / duration);
      } catch (e) {
        fail(e);
      }
    },
    error: fail,
  });
  decoder.configure(audioDecoderConfig(a));
  decoder.ondequeue = w.poke;

  const read = sampleReader(src, a.samples);
  for (let i = 0; i < a.samples.length && !failure; i++) {
    const s = a.samples[i];
    if (presentation(a, s.pts + s.duration) <= t0) continue;
    decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round(presentation(a, s.pts) * 1e6), duration: Math.round((s.duration / a.timescale) * 1e6), data: await read(i) }));
    await w.wait(() => !failure && (decoder.decodeQueueSize > 16 || encoder.encodeQueueSize > 16));
  }
  try {
    if (!failure) await within(decoder.flush());
    if (!failure) await within(encoder.flush());
  } catch (e) {
    fail(e);
  }
  if (decoder.state !== 'closed') decoder.close();
  if (encoder.state !== 'closed') encoder.close();
  if (failure) throw failure;
  if (!chunks.length) return null;

  const frameSize = opus ? 960 : 1024;
  const samples = chunks.map(c => ({ data: c.data, duration: Math.round((c.duration * rate) / 1e6) || frameSize, cto: 0, key: true }));
  const delay = (startUs ?? 0) / 1e6;
  if (opus) {
    const head = description && description.length >= 12 && String.fromCharCode(...description.subarray(0, 8)) === 'OpusHead';
    const preSkip = head ? description![10] | (description![11] << 8) : 312;
    return { kind: 'audio', timescale: 48000, entry: opusEntry(channels, preSkip, a.sampleRate), samples, mediaTime: preSkip, delay };
  }
  return { kind: 'audio', timescale: rate, entry: mp4aEntry(channels, rate, description ?? ascFor(rate, channels), bitrate), samples, mediaTime: priming, delay };
}

// --- video -----------------------------------------------------------------------------------

const CODEC_NAMES: Record<VideoCodec, string> = { h264: 'H.264', hevc: 'HEVC', av1: 'AV1' };

// Some encoders accept a config and then never return a frame, without an error (Safari's H.264 High profile in
// 'quality' mode takes 4 frames, then stops for good): a frame must come back before a config is used. A slow
// encoder (software on a phone) still takes frames from its queue, so only 1.5 s without any progress fails it.
// One trial per config (the bitrate aside), since every attempt of a job asks again.
const TRIAL_FRAMES = 8;
const trials = new Map<string, Promise<boolean>>();
function encodes(config: VideoEncoderConfig) {
  const key = JSON.stringify({ ...config, bitrate: 0 });
  let works = trials.get(key);
  if (!works) trials.set(key, (works = trialEncode(config)));
  return works;
}
async function trialEncode(config: VideoEncoderConfig) {
  let got = 0;
  const encoder = new VideoEncoder({ output: () => got++, error: () => {} });
  try {
    encoder.configure(config);
    const canvas = new OffscreenCanvas(config.width, config.height);
    canvas.getContext('2d')!.fillRect(0, 0, config.width, config.height);
    const interval = 1e6 / (config.framerate ?? 30);
    for (let i = 0; i < TRIAL_FRAMES; i++) {
      const frame = new VideoFrame(canvas, { timestamp: Math.round(i * interval), duration: Math.round(interval) });
      encoder.encode(frame, { keyFrame: i === 0 });
      frame.close();
    }
    let flushed = false;
    encoder.flush().then(() => (flushed = true), () => (flushed = true));
    let queued = encoder.encodeQueueSize;
    let moved = performance.now();
    while (!got && !flushed && performance.now() - moved < 1500) {
      await new Promise(r => setTimeout(r, 20));
      if (encoder.encodeQueueSize !== queued) (queued = encoder.encodeQueueSize), (moved = performance.now());
    }
  } catch {
    // not usable
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
  return got > 0;
}

async function pickVideoEncoder(p: VideoPlan, bitrate: number, kind: VideoCodec): Promise<VideoEncoderConfig> {
  if (typeof VideoEncoder === 'undefined') throw new Error("this browser can't encode video (no WebCodecs). try Chrome, Edge or Safari");
  // 'quality' allows B-frames and a better rate control; 'realtime' is the fallback where it hangs
  const latencies = kind === 'av1' ? (['realtime'] as const) : (['quality', 'realtime'] as const);
  for (const codec of videoCodecs(kind, p.width, p.height, p.fps)) {
    for (const hardwareAcceleration of ['prefer-hardware', 'no-preference'] as const) {
      for (const latencyMode of latencies) {
        const config: VideoEncoderConfig = {
          codec,
          width: p.width,
          height: p.height,
          bitrate: Math.round(bitrate),
          framerate: p.fps,
          bitrateMode: 'variable',
          latencyMode,
          hardwareAcceleration,
          // Length-prefixed samples plus a decoder config record (avcC / hvcC), as MP4 wants
          ...(kind === 'h264' && { avc: { format: 'avc' } }),
          ...(kind === 'hevc' && { hevc: { format: 'hevc' } }),
        } as VideoEncoderConfig;
        try {
          if ((await VideoEncoder.isConfigSupported(config)).supported && (await encodes(config))) return config;
        } catch {
          // try the next one
        }
      }
    }
  }
  throw new Error(`this browser can't encode ${CODEC_NAMES[kind]} at ${p.width}x${p.height}`);
}

const KEYFRAME_EVERY = 5e6; // µs; lets Discord's player seek without costing many bits

async function encodeVideo(src: Source, v: Track, p: VideoPlan, config: VideoEncoderConfig, kind: VideoCodec, t0: number, duration: number): Promise<MuxTrack> {
  const t0us = t0 * 1e6;
  const interval = 1e6 / p.fps;
  const keepAll = p.fps >= fpsOf(v) - 0.01;
  const out: { data: Uint8Array; pts: number; key: boolean }[] = [];
  let record: Uint8Array | undefined; // avcC, hvcC or av1C
  let failure: unknown = null;
  const w = waker();
  const fail = (e: unknown) => ((failure ??= e), w.poke());

  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      if (meta?.decoderConfig?.description && !record) record = copyBytes(meta.decoderConfig.description);
      let data: Uint8Array = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      if (kind === 'av1') {
        data = stripTemporalDelimiters(data);
        // Use the browser's av1C only if it is one (marker bit and version 1); otherwise build it
        if (chunk.type === 'key' && record?.[0] !== 0x81) record = av1Config(data) ?? undefined;
      }
      out.push({ data, pts: chunk.timestamp, key: chunk.type === 'key' });
      progress('video', chunk.timestamp / 1e6 / duration);
    },
    error: fail,
  });
  encoder.configure(config);
  encoder.ondequeue = w.poke;

  const canvas = new OffscreenCanvas(p.width, p.height);
  const ctx = canvas.getContext('2d', { alpha: false })!;
  ctx.imageSmoothingQuality = 'high';
  let lastSlot = -Infinity;
  let lastKey = -Infinity;

  const decoder = new VideoDecoder({
    output: frame => {
      try {
        const t = frame.timestamp - t0us;
        // Dropping frames for a lower rate: keep one per 1/fps slot
        const slot = Math.floor(t / interval + 0.25);
        if (t < -1000 || (!keepAll && slot <= lastSlot) || failure) return;
        lastSlot = slot;
        const key = t - lastKey >= KEYFRAME_EVERY;
        if (key) lastKey = t;
        const init = { timestamp: Math.max(0, Math.round(t)), duration: Math.round(interval) };
        let next: VideoFrame;
        if (frame.displayWidth === p.width && frame.displayHeight === p.height) {
          next = new VideoFrame(frame, init);
        } else {
          ctx.drawImage(frame, 0, 0, p.width, p.height);
          next = new VideoFrame(canvas, init);
        }
        encoder.encode(next, { keyFrame: key });
        next.close();
      } catch (e) {
        fail(e);
      } finally {
        frame.close();
      }
    },
    error: fail,
  });
  decoder.configure(videoDecoderConfig(v));
  decoder.ondequeue = w.poke;

  const read = sampleReader(src, v.samples);
  const first = v.samples.findIndex(s => s.key);
  if (first < 0) throw new Error('the video has no keyframes');
  for (let i = first; i < v.samples.length && !failure; i++) {
    const s = v.samples[i];
    decoder.decode(new EncodedVideoChunk({ type: s.key ? 'key' : 'delta', timestamp: Math.round(presentation(v, s.pts) * 1e6), duration: Math.round((s.duration / v.timescale) * 1e6), data: await read(i) }));
    await w.wait(() => !failure && (decoder.decodeQueueSize > 6 || encoder.encodeQueueSize > 6));
  }
  try {
    if (!failure) await within(decoder.flush());
    if (!failure) await within(encoder.flush());
  } catch (e) {
    fail(e);
  }
  if (decoder.state !== 'closed') decoder.close();
  if (encoder.state !== 'closed') encoder.close();
  if (failure) throw failure;
  if (!out.length || !record) throw new Error('the encoder produced no video');

  const scale = 90000;
  const timing = decodeTiming(out.map(o => Math.round((o.pts * scale) / 1e6)), Math.round((interval * scale) / 1e6));
  return {
    kind: 'video',
    timescale: scale,
    entry: (kind === 'hevc' ? hvc1Entry : kind === 'av1' ? av01Entry : avc1Entry)(p.width, p.height, record),
    samples: out.map((o, i) => ({ data: o.data, duration: timing.durations[i], cto: timing.ctos[i], key: o.key })),
    width: p.width,
    height: p.height,
    matrix: rotationMatrix(rotation(v.matrix), p.width, p.height),
    mediaTime: timing.delay,
  };
}

// --- compress --------------------------------------------------------------------------------

const MAX_ATTEMPTS = 4;
const bytesOf = (t: MuxTrack | null) => (t ? t.samples.reduce((n, s) => n + s.data.length, 0) : 0);
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

async function compress(file: File, limitBytes: number, codec: VideoCodec) {
  const started = performance.now();
  // Never spend more than the original took: re-encoding at a higher bitrate only makes it bigger
  const targetBytes = Math.min(limitBytes, file.size);
  const src = blobSource(file);
  const movie = await demux(src);
  const v = videoOf(movie);
  if (!v) throw new DemuxError('no video track found');
  if (!(await videoSupported(v))) throw new Error(`this browser can't decode ${label(v)} video. try Chrome or Edge`);
  const a = audioOf(movie);
  const warnings: string[] = [];

  // The output timeline starts at the first video frame shown (edit lists may trim the start)
  let t0 = Infinity;
  let end = 0;
  for (const s of v.samples) {
    const t = presentation(v, s.pts);
    if (t >= -0.001) t0 = Math.min(t0, t);
    end = Math.max(end, t + s.duration / v.timescale);
  }
  if (!Number.isFinite(t0)) t0 = 0;
  const duration = end - t0;
  if (duration <= 0) throw new Error('the video has no frames');

  // Audio first: its size is then exact, and the video gets everything that is left
  let audio: MuxTrack | null = null;
  let audioMode: 'none' | 'copy' | 'encode' = 'none';
  if (a) {
    const sourceBitrate = bitrateOf(a);
    const plan = planAudio((targetBytes * 8) / duration, { codec: a.codec, bitrate: sourceBitrate, sampleRate: a.sampleRate });
    let copy = plan.mode === 'copy';
    if (plan.mode === 'encode') {
      try {
        audio = await encodeAudio(src, a, t0, plan.bitrate, duration);
        if (audio) audioMode = 'encode';
      } catch {
        if (aacCopyable(a)) {
          copy = true;
          warnings.push(`couldn't re-encode the audio in this browser, kept the original (${Math.round(sourceBitrate / 1000)} kbit/s)`);
        } else {
          warnings.push(`this browser can't process ${label(a)} audio, so the result has no sound`);
        }
      }
    }
    if (copy) {
      audio = await copyAudio(src, a, t0);
      if (audio) audioMode = 'copy';
    }
  }

  const audioBytes = bytesOf(audio);
  const overhead = containerBytes(v.samples.length, audio?.samples.length ?? 0);
  // Hardware encoders overshoot a little; the first try aims 6% low and later tries correct from the real size
  let bitrate = (((targetBytes - audioBytes - overhead) * 8) / duration) * 0.94;

  // Encoders hit a bitrate only roughly, so each pass that misses narrows things down. The best
  // result that fits is kept. A pass far over the bitrate means the encoder can't hold it at that
  // size, so the size is capped; otherwise the next bitrate is interpolated between the closest
  // passes under and over at the same size, or scaled from the last one.
  type Pass = { bitrate: number; size: number; key: string; parts: Uint8Array[]; width: number; height: number; fps: number };
  let under: Pass | null = null;
  let over: { bitrate: number; size: number; key: string } | null = null;
  let maxShort = Infinity;
  const goal = targetBytes * 0.96;
  let passes = 0;
  let retried = false;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    if (bitrate < MIN_VIDEO_BITRATE) {
      if (under) break;
      const maxSeconds = (targetBytes * 8 * 0.9) / (MIN_VIDEO_BITRATE + (audio ? 48_000 : 0));
      throw new Error(`this clip is too long for ${Math.round(targetBytes / 1e6)} MB. pick a bigger size or trim it to about ${clock(maxSeconds)}`);
    }
    const plan = planVideo(v.width, v.height, fpsOf(v), bitrate, maxShort);
    const key = `${plan.width}x${plan.height}@${plan.fps}`;
    const config = await pickVideoEncoder(plan, bitrate, codec);
    const swap = rotation(v.matrix) % 180 === 90;
    const shown = { width: swap ? plan.height : plan.width, height: swap ? plan.width : plan.height };
    post({
      type: 'plan',
      plan: { attempt, ...shown, fps: plan.fps, videoBitrate: Math.round(bitrate), audio: audioMode, audioBitrate: Math.round((audioBytes * 8) / duration), hardware: config.hardwareAcceleration === 'prefer-hardware', codec },
    });

    const video = await encodeVideo(src, v, plan, config, codec, t0, duration);
    progress('finish', 1);
    passes = attempt;
    const parts = mux(audio ? [video, audio] : [video]);
    const size = parts.reduce((n, part) => n + part.length, 0);
    const videoBytes = bytesOf(video);

    if (size <= targetBytes) {
      if (!under || size > under.size) under = { bitrate, size, key, parts, ...shown, fps: plan.fps };
      // Close enough, or nothing above it to aim between (an undershoot on easy footage is fine). Realtime
      // mode (Safari's H.264, AV1 everywhere) falls well short of its bitrate on busy footage too, so a big
      // undershoot there gets one more pass with the bitrate scaled up.
      if (size >= targetBytes * 0.88) break;
      if (!over) {
        if (retried || config.latencyMode !== 'realtime' || size >= targetBytes * 0.8) break;
        retried = true;
      }
    } else {
      if (videoBytes > ((bitrate * duration) / 8) * 1.25 && Math.min(plan.width, plan.height) > 240) {
        maxShort = Math.min(plan.width, plan.height) - 1;
        continue; // same bitrate, smaller picture
      }
      if (!over || over.key !== key || bitrate < over.bitrate) over = { bitrate, size, key };
    }

    if (under && over && under.key === over.key) {
      const t = over.size === under.size ? 0.5 : (goal - under.size) / (over.size - under.size);
      bitrate = Math.min(Math.max(under.bitrate + (over.bitrate - under.bitrate) * t, under.bitrate * 1.01), over.bitrate * 0.99);
    } else {
      // at most doubled: easy footage that came out tiny would otherwise ask for an absurd bitrate
      bitrate *= Math.min(2, (goal - (size - videoBytes)) / videoBytes);
    }
  }

  if (!under) throw new Error("couldn't get under the target size. try a bigger size");
  const { parts, size, width, height, fps } = under;
  post({ type: 'done', blob: new Blob(parts as BlobPart[], { type: 'video/mp4' }), result: { size, width, height, fps, codec, attempts: passes, seconds: (performance.now() - started) / 1000, warnings } });
}

const errorText = (e: unknown) => {
  if (e instanceof DemuxError) return e.message;
  if (e instanceof DOMException) return `the browser's codec failed (${e.name}): ${e.message}`;
  if (e instanceof Error) return e.message;
  return String(e);
};

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  try {
    const msg = e.data;
    if (msg.type === 'probe') post({ type: 'probe', info: await probe(await demux(blobSource(msg.file))) });
    else await compress(msg.file, msg.targetBytes, msg.codec);
  } catch (err) {
    post({ type: 'error', message: errorText(err) });
  }
};
