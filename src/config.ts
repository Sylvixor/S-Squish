export const app = {
  name: 'squish',
  version: 'v1.0',
  home: 'https://sylvixor.xyz',
};

// The size keys, left to right. Discord's per-file upload limits (Aug 2026): free 20 MB, Nitro Basic 50 MB.
// `speed` is the tape-speed key on the deck: the smallest file is the longest-playing (lowest quality) speed.
export const presets: { mb: number; note?: string; speed: string }[] = [
  { mb: 100, speed: 'SP' },
  { mb: 50, note: 'Discord nitro basic', speed: 'LP' },
  { mb: 20, note: 'Discord free', speed: 'EP' },
];

// Sizes the CH keys step through for a custom target
export const steps = [1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 999];

// Sizes count in decimal megabytes: if a site means MiB instead, the result just lands a bit under
export const MB = 1_000_000;
