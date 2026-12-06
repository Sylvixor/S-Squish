// The tool's state machine: load a file, probe it, pick a size, compress, save. The deck is only a skin over this.
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { MB, presets } from './config';
import { advice, compress, encodable, probe } from './media/client';
import { containerBytes, MIN_VIDEO_BITRATE, planAudio, planVideo, type VideoCodec } from './media/plan';
import type { EncodePlan, ProbeInfo, Result, Stage } from './media/protocol';
import { sound } from './sound';

export type Picked = { file: File; info: ProbeInfo };
export type State =
  | { kind: 'idle' }
  | { kind: 'probing'; file: File }
  | { kind: 'ready'; picked: Picked }
  // finished: the job is over, and its outcome waits for release() (the scene calls it once the tape is in)
  | { kind: 'working'; picked: Picked; plan: EncodePlan | null; stage: Stage; fraction: number; stageStarted: number; finished: boolean }
  | { kind: 'done'; picked: Picked; url: string; name: string; result: Result }
  | { kind: 'error'; file: File | null; picked: Picked | null; message: string };

const ACCEPT = 'video/mp4,video/quicktime,.mp4,.m4v,.mov';
const UNSUPPORTED = /\.(mkv|webm|avi|flv|wmv|ts|m2ts|3gp|gif)$/i;
const TARGET_KEY = 'squish.target';
const CODECS: VideoCodec[] = ['h264', 'hevc', 'av1'];

// --- formatting ------------------------------------------------------------------------------

export const size = (bytes: number) =>
  bytes >= MB ? `${(bytes / MB).toFixed(bytes >= 100 * MB ? 0 : 1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`;
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const rate = (bps: number) => (bps >= 1e6 ? `${(bps / 1e6).toFixed(1)} Mbit/s` : `${Math.round(bps / 1000)} kbit/s`);
const outName = (name: string, mb: number) => `${name.replace(/\.[^.]+$/, '') || 'video'}-${mb}mb.mp4`;

// What the worker will roughly pick, shown live while choosing a size; null when the size is too small
export function estimate(info: ProbeInfo, targetBytes: number) {
  const total = (targetBytes * 8) / info.duration;
  const audio = info.audio?.supported
    ? planAudio(total, { codec: info.audio.copyable ? 'mp4a.40.2' : info.audio.codec, bitrate: info.audio.bitrate, sampleRate: info.audio.sampleRate })
    : { mode: 'none' as const, bitrate: 0 };
  const frames = info.duration * info.video.fps;
  const audioBits = audio.mode === 'none' ? 0 : audio.bitrate * info.duration;
  const video = ((targetBytes - containerBytes(frames, info.duration * 47) - audioBits / 8) * 8 * 0.94) / info.duration;
  if (video < MIN_VIDEO_BITRATE) return null;
  return { ...planVideo(info.video.width, info.video.height, info.video.fps, video), bitrate: video };
}

// Overall progress: audio is quick, video is nearly all of the work
export const overall = (stage: Stage, fraction: number) => (stage === 'audio' ? fraction * 0.08 : stage === 'video' ? 0.08 + fraction * 0.92 : 1);

// --- hook ------------------------------------------------------------------------------------

export function useSquish(supported: boolean | null) {
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [target, setTarget] = useState(() => Number(localStorage.getItem(TARGET_KEY)) || Math.min(...presets.map(p => p.mb)));
  // Output codecs this browser can encode; null until checked
  const [codecs, setCodecs] = useState<Record<VideoCodec, boolean> | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const job = useRef<{ cancel(): void } | null>(null);
  const probing = useRef<{ cancel(): void } | null>(null);
  // A finished job's outcome, held until release()
  const outcome = useRef<(() => void) | null>(null);

  const picked = 'picked' in state ? state.picked : null;
  const doneUrl = state.kind === 'done' ? state.url : null;
  const est = useMemo(() => (picked ? estimate(picked.info, Math.min(target * MB, picked.file.size)) : null), [picked, target]);

  useEffect(() => localStorage.setItem(TARGET_KEY, String(target)), [target]);
  useEffect(() => void encodable().then(setCodecs), []);
  // The output keeps the input's codec when this browser can encode it; anything else becomes H.264
  const source = picked?.info.video.codec as VideoCodec | undefined;
  const outCodec: VideoCodec = source && CODECS.includes(source) && codecs?.[source] ? source : 'h264';
  // The result's object URL lives exactly as long as the result
  useEffect(() => () => void (doneUrl && URL.revokeObjectURL(doneUrl)), [doneUrl]);
  useEffect(() => () => (job.current?.cancel(), probing.current?.cancel()), []);

  const load = (file: File) => {
    if (state.kind === 'working') return;
    if (UNSUPPORTED.test(file.name)) {
      sound.error();
      const ext = file.name.split('.').pop()?.toLowerCase();
      return setState({ kind: 'error', file, picked: null, message: `${ext} files aren't supported yet. squish reads MP4 and MOV.` });
    }
    probing.current?.cancel();
    setState({ kind: 'probing', file });
    const p = probe(file);
    probing.current = p;
    p.promise
      .then(info => {
        if (!info.video.supported) throw new Error(`this browser can't decode ${info.video.codec} video. ${advice}.`);
        setState({ kind: 'ready', picked: { file, info } });
      })
      .catch((e: Error) => {
        if (e.name === 'AbortError') return;
        sound.error();
        setState({ kind: 'error', file, picked: null, message: e.message });
      });
  };

  // Drop a file anywhere on the page
  useEffect(() => {
    let depth = 0;
    const has = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => has(e) && (e.preventDefault(), depth++, setDragging(true));
    const over = (e: DragEvent) => has(e) && e.preventDefault();
    const leave = (e: DragEvent) => has(e) && --depth <= 0 && ((depth = 0), setDragging(false));
    const drop = (e: DragEvent) => {
      if (!has(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const file = e.dataTransfer?.files[0];
      if (file && supported !== false) load(file);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  });

  const pickFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // picking the same file again still fires
    if (file) load(file);
  };

  const start = () => {
    if (!picked || !est || state.kind === 'working') return;
    const mb = target;
    outcome.current = null;
    setState({ kind: 'working', picked, plan: null, stage: 'audio', fraction: 0, stageStarted: performance.now(), finished: false });
    const j = compress(picked.file, mb * MB, outCodec, {
      onPlan: plan => setState(s => (s.kind === 'working' ? { ...s, plan, stage: 'video', fraction: 0, stageStarted: performance.now() } : s)),
      onProgress: (stage, fraction) =>
        setState(s => (s.kind === 'working' ? { ...s, stage, fraction, stageStarted: stage === s.stage ? s.stageStarted : performance.now() } : s)),
    });
    job.current = j;
    // The job runs at once, but its outcome shows only once the deck has the tape: a quick job doesn't
    // send the cassette back out before it is even in
    const settle = (show: () => void) => {
      if (job.current !== j) return;
      outcome.current = show;
      setState(s => (s.kind === 'working' ? { ...s, fraction: 1, finished: true } : s));
    };
    j.promise
      .then(({ blob, result }) => settle(() => setState({ kind: 'done', picked, url: URL.createObjectURL(blob), name: outName(picked.file.name, mb), result })))
      .catch((e: Error) => {
        if (e.name === 'AbortError') return;
        settle(() => {
          sound.error();
          setState({ kind: 'error', file: picked.file, picked, message: e.message });
        });
      })
      .finally(() => job.current === j && (job.current = null));
  };

  const release = () => {
    const show = outcome.current;
    outcome.current = null;
    show?.();
  };

  const cancel = () => {
    job.current?.cancel();
    job.current = null;
    outcome.current = null;
    if (picked) setState({ kind: 'ready', picked });
  };

  return {
    state,
    picked,
    target,
    setTarget,
    codec: outCodec,
    dragging,
    est,
    start,
    cancel,
    release,
    browse: () => input.current?.click(),
    input: { ref: input, accept: ACCEPT, onChange: pickFile },
  };
}

export type Squish = ReturnType<typeof useSquish>;
