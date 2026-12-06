// Messages between the UI and the compression worker.

import type { VideoCodec } from './plan.ts';

export type ProbeInfo = {
  duration: number; // seconds
  video: { codec: string; width: number; height: number; fps: number; supported: boolean };
  audio: { codec: string; channels: number; sampleRate: number; bitrate: number; copyable: boolean; supported: boolean } | null;
};

export type Stage = 'audio' | 'video' | 'finish';

export type EncodePlan = {
  attempt: number;
  width: number;
  height: number;
  fps: number;
  videoBitrate: number;
  audio: 'none' | 'copy' | 'encode';
  audioBitrate: number;
  hardware: boolean;
  codec: VideoCodec;
};

export type Result = {
  size: number;
  width: number;
  height: number;
  fps: number;
  codec: VideoCodec;
  attempts: number;
  seconds: number; // wall time spent
  warnings: string[];
};

export type ToWorker = { type: 'probe'; file: File } | { type: 'compress'; file: File; targetBytes: number; codec: VideoCodec };

export type FromWorker =
  | { type: 'probe'; info: ProbeInfo }
  | { type: 'plan'; plan: EncodePlan }
  | { type: 'progress'; stage: Stage; fraction: number }
  | { type: 'done'; blob: Blob; result: Result }
  | { type: 'error'; message: string };
