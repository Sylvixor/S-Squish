// Turns a target file size into encoder settings: audio first (it is small and fixed), then the
// largest resolution and frame rate the remaining video bitrate can carry without turning to mush.

export type AudioPlan = { mode: 'none' | 'copy' | 'encode'; bitrate: number };
export type VideoPlan = { width: number; height: number; fps: number };

// Bits per pixel per frame below which H.264 visibly breaks up (hardware encoders need more than x264)
const MIN_BPP = 0.075;
const SHORT_SIDES = [2160, 1440, 1080, 720, 540, 480, 360, 240];
export const MIN_VIDEO_BITRATE = 60_000;
// Room left for the container: a fixed header plus a few bytes of index per sample
export const containerBytes = (videoFrames: number, audioFrames: number) => 4096 + videoFrames * 13 + audioFrames * 9;

export function planAudio(totalBitrate: number, source: { codec: string | null; bitrate: number; sampleRate: number } | null): AudioPlan {
  if (!source) return { mode: 'none', bitrate: 0 };
  const wanted = totalBitrate >= 2_000_000 ? 128_000 : totalBitrate >= 800_000 ? 96_000 : totalBitrate >= 300_000 ? 64_000 : 48_000;
  // Already-small AAC is copied untouched: no quality loss and no audio encoder needed
  const copyable = !!source.codec?.startsWith('mp4a.40.') && source.sampleRate < 65536;
  if (copyable && source.bitrate > 0 && source.bitrate <= wanted * 1.25) return { mode: 'copy', bitrate: source.bitrate };
  return { mode: 'encode', bitrate: wanted };
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

// Scale so the short side becomes `short`, keeping the aspect ratio, never upscaling
export const scaled = (width: number, height: number, short: number) => {
  const s = Math.min(1, short / Math.min(width, height));
  return { width: even(width * s), height: even(height * s) };
};

// maxShort: the largest short side allowed (lowered when an encoder can't hold the bitrate at a size)
export function planVideo(width: number, height: number, fps: number, bitrate: number, maxShort = Infinity): VideoPlan {
  const srcShort = Math.min(width, height);
  const shorts = [srcShort, ...SHORT_SIDES.filter(s => s < srcShort)].filter(s => s <= maxShort);
  // Lower rates divide the source evenly (120 -> 60, 59.94 -> 29.97, 50 -> 25) so motion stays smooth
  const cappedFps = fps > 61 ? fps / Math.ceil(fps / 60) : fps;
  const lowFps = cappedFps > 31 ? cappedFps / Math.round(cappedFps / 30) : cappedFps;
  // High frame rates are worth keeping only at 720p or better; below that, ~30 fps looks sharper
  const rates = cappedFps > 31 ? [cappedFps, lowFps] : [cappedFps];
  for (const rate of rates) {
    for (const short of shorts) {
      if (rate > 31 && short < 720) break;
      const size = scaled(width, height, short);
      if (bitrate / (size.width * size.height * rate) >= MIN_BPP) return { ...size, fps: rate };
    }
  }
  return { ...scaled(width, height, Math.min(240, srcShort)), fps: lowFps };
}

// H.264 level limits: [level_idc, max macroblocks per second, max macroblocks per frame]
const LEVELS: [number, number, number][] = [
  [0x1e, 40500, 1620],
  [0x1f, 108000, 3600],
  [0x20, 216000, 5120],
  [0x28, 245760, 8192],
  [0x2a, 522240, 8704],
  [0x32, 589824, 22080],
  [0x33, 983040, 36864],
  [0x34, 2073600, 36864],
];

// Codec strings to try, best first: High, Main, Constrained Baseline at the lowest level that fits
export function avcCodecs(width: number, height: number, fps: number) {
  const mbs = Math.ceil(width / 16) * Math.ceil(height / 16);
  const level = (LEVELS.find(([, rate, frame]) => mbs <= frame && mbs * fps <= rate) ?? LEVELS[LEVELS.length - 1])[0];
  const l = level.toString(16).padStart(2, '0');
  return [`avc1.6400${l}`, `avc1.4d00${l}`, `avc1.42e0${l}`];
}

export type VideoCodec = 'h264' | 'hevc' | 'av1';

// HEVC Main levels: [general_level_idc (level x 30), max luma picture size, max luma samples per second]
const HEVC_LEVELS: [number, number, number][] = [
  [93, 983040, 33177600],
  [120, 2228224, 66846720],
  [123, 2228224, 133693440],
  [150, 8912896, 267386880],
  [153, 8912896, 534773760],
  [156, 8912896, 1069547520],
  [183, 35651584, 1069547520],
];

// AV1 levels: [seq_level_idx, max picture size, max display samples per second]
const AV1_LEVELS: [number, number, number][] = [
  [4, 665856, 19975680],
  [5, 1065024, 31950720],
  [8, 2359296, 70778880],
  [9, 2359296, 141557760],
  [12, 8912896, 267386880],
  [13, 8912896, 534773760],
  [14, 8912896, 1069547520],
  [16, 35651584, 1069547520],
];

const fit = (levels: [number, number, number][], width: number, height: number, fps: number) =>
  (levels.find(([, size, rate]) => width * height <= size && width * height * fps <= rate) ?? levels[levels.length - 1])[0];

// Codec strings to try for each output codec, best first, at the lowest level that fits
export function videoCodecs(codec: VideoCodec, width: number, height: number, fps: number) {
  if (codec === 'hevc') return [`hvc1.1.6.L${fit(HEVC_LEVELS, width, height, fps)}.B0`];
  if (codec === 'av1') return [`av01.0.${String(fit(AV1_LEVELS, width, height, fps)).padStart(2, '0')}M.08`];
  return avcCodecs(width, height, fps);
}
