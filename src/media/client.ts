// Main-thread side of the worker. One worker per job, terminated when it ends or is cancelled.

import { videoCodecs, type VideoCodec } from './plan.ts';
import type { EncodePlan, FromWorker, ProbeInfo, Result, Stage, ToWorker } from './protocol.ts';

type Handlers = {
  onPlan?: (plan: EncodePlan) => void;
  onProgress?: (stage: Stage, fraction: number) => void;
};

const SILENCE = 60_000;

function run<T>(msg: ToWorker, handlers: Handlers, pick: (m: FromWorker) => T | undefined) {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  let settle: { resolve: (v: T) => void; reject: (e: Error) => void };
  const promise = new Promise<T>((resolve, reject) => (settle = { resolve, reject }));
  // A worker that dies without a word (out of memory, killed by the browser) would leave the job hanging for good.
  // A live one is never quiet this long: it reports progress several times a second, and its own watchdog
  // fails a codec that stops responding after 20 seconds.
  let quiet = 0;
  const watch = () => {
    clearTimeout(quiet);
    quiet = setTimeout(() => (finish(), settle.reject(new Error('the compressor stopped responding. try again'))), SILENCE);
  };
  const finish = () => (clearTimeout(quiet), worker.terminate());

  worker.onmessage = (e: MessageEvent<FromWorker>) => {
    watch();
    const m = e.data;
    if (m.type === 'plan') handlers.onPlan?.(m.plan);
    else if (m.type === 'progress') handlers.onProgress?.(m.stage, m.fraction);
    else if (m.type === 'error') finish(), settle.reject(new Error(m.message));
    else {
      const value = pick(m);
      if (value !== undefined) finish(), settle.resolve(value);
    }
  };
  worker.onerror = e => {
    finish();
    settle.reject(new Error(e.message || 'the compressor crashed'));
  };
  worker.postMessage(msg);
  watch();

  return {
    promise,
    cancel: () => {
      finish();
      settle.reject(new DOMException('cancelled', 'AbortError'));
    },
  };
}

export const probe = (file: File) =>
  run<ProbeInfo>({ type: 'probe', file }, {}, m => (m.type === 'probe' ? m.info : undefined));

export const compress = (file: File, targetBytes: number, codec: VideoCodec, handlers: Handlers) =>
  run<{ blob: Blob; result: Result }>({ type: 'compress', file, targetBytes, codec }, handlers, m =>
    m.type === 'done' ? { blob: m.blob, result: m.result } : undefined,
  );

// What to suggest when this browser can't do something. Every browser on an iPhone or iPad is Safari underneath,
// so switching browsers there changes nothing, but a newer iOS brings newer WebCodecs (iPads report as Macs).
const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
export const advice = ios ? 'update iOS and try again' : 'try Chrome or Edge';

// Quick check run during boot: can this browser encode H.264 at all?
export async function canEncode() {
  if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined') return false;
  try {
    const { supported } = await VideoEncoder.isConfigSupported({ codec: 'avc1.42e01f', width: 1280, height: 720, bitrate: 2_000_000 });
    return !!supported;
  } catch {
    return false;
  }
}

// Which output codecs this browser can encode, checked once at 1080p30
export async function encodable(): Promise<Record<VideoCodec, boolean>> {
  const check = async (codec: VideoCodec) => {
    if (typeof VideoEncoder === 'undefined') return false;
    try {
      const config = { codec: videoCodecs(codec, 1920, 1080, 30)[0], width: 1920, height: 1080, bitrate: 4_000_000, framerate: 30 };
      return !!(await VideoEncoder.isConfigSupported(config)).supported;
    } catch {
      return false;
    }
  };
  const [h264, hevc, av1] = await Promise.all([check('h264'), check('hevc'), check('av1')]);
  return { h264, hevc, av1 };
}
