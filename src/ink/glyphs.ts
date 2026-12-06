// A single-stroke, hand-printed capital alphabet for the marker, drawn on a unit grid: the cap
// height is 1 (y = 0 top, y = 1 baseline), each entry is [advance width, SVG path]. Every "M" is a
// pen lift. Labels on tapes were written in capitals, so lowercase maps to these too.

export const GLYPHS: Record<string, [number, string]> = {
  A: [0.6, 'M0,1 L0.3,0 L0.6,1 M0.12,0.62 L0.48,0.62'],
  B: [0.6, 'M0,1 L0,0 L0.32,0 Q0.55,0 0.55,0.24 Q0.55,0.48 0.3,0.48 L0,0.48 M0.3,0.48 Q0.6,0.48 0.6,0.74 Q0.6,1 0.32,1 L0,1'],
  C: [0.6, 'M0.58,0.18 Q0.5,0 0.3,0 Q0,0 0,0.5 Q0,1 0.3,1 Q0.5,1 0.58,0.82'],
  D: [0.6, 'M0,0 L0,1 L0.25,1 Q0.6,1 0.6,0.5 Q0.6,0 0.25,0 L0,0'],
  E: [0.55, 'M0.55,0 L0,0 L0,1 L0.55,1 M0,0.5 L0.42,0.5'],
  F: [0.55, 'M0.55,0 L0,0 L0,1 M0,0.5 L0.42,0.5'],
  G: [0.6, 'M0.58,0.18 Q0.5,0 0.3,0 Q0,0 0,0.5 Q0,1 0.3,1 Q0.6,1 0.6,0.6 L0.34,0.6'],
  H: [0.6, 'M0,0 L0,1 M0.6,0 L0.6,1 M0,0.5 L0.6,0.5'],
  I: [0.1, 'M0.05,0 L0.05,1'],
  J: [0.45, 'M0.45,0 L0.45,0.75 Q0.45,1 0.22,1 Q0,1 0,0.78'],
  K: [0.58, 'M0,0 L0,1 M0.55,0 L0,0.6 M0.18,0.42 L0.58,1'],
  L: [0.5, 'M0,0 L0,1 L0.5,1'],
  M: [0.7, 'M0,1 L0,0 L0.35,0.6 L0.7,0 L0.7,1'],
  N: [0.6, 'M0,1 L0,0 L0.6,1 L0.6,0'],
  O: [0.62, 'M0.3,0 Q0,0 0,0.5 Q0,1 0.3,1 Q0.62,1 0.62,0.5 Q0.62,0 0.3,0'],
  P: [0.56, 'M0,1 L0,0 L0.3,0 Q0.56,0 0.56,0.26 Q0.56,0.52 0.3,0.52 L0,0.52'],
  Q: [0.66, 'M0.3,0 Q0,0 0,0.5 Q0,1 0.3,1 Q0.62,1 0.62,0.5 Q0.62,0 0.3,0 M0.38,0.72 L0.66,1.04'],
  R: [0.58, 'M0,1 L0,0 L0.3,0 Q0.56,0 0.56,0.26 Q0.56,0.52 0.3,0.52 L0,0.52 M0.28,0.52 L0.58,1'],
  S: [0.58, 'M0.54,0.16 Q0.46,0 0.28,0 Q0.02,0 0.02,0.25 Q0.02,0.46 0.3,0.5 Q0.58,0.54 0.58,0.76 Q0.58,1 0.3,1 Q0.08,1 0,0.84'],
  T: [0.6, 'M0,0 L0.6,0 M0.3,0 L0.3,1'],
  U: [0.6, 'M0,0 L0,0.68 Q0,1 0.3,1 Q0.6,1 0.6,0.68 L0.6,0'],
  V: [0.6, 'M0,0 L0.3,1 L0.6,0'],
  W: [0.8, 'M0,0 L0.2,1 L0.4,0.35 L0.6,1 L0.8,0'],
  X: [0.58, 'M0,0 L0.58,1 M0.58,0 L0,1'],
  Y: [0.6, 'M0,0 L0.3,0.5 L0.6,0 M0.3,0.5 L0.3,1'],
  Z: [0.56, 'M0,0 L0.56,0 L0,1 L0.56,1'],
  0: [0.56, 'M0.28,0 Q0,0 0,0.5 Q0,1 0.28,1 Q0.56,1 0.56,0.5 Q0.56,0 0.28,0 M0.48,0.12 L0.08,0.88'],
  1: [0.3, 'M0.05,0.2 L0.25,0 L0.25,1'],
  2: [0.56, 'M0.02,0.2 Q0.08,0 0.28,0 Q0.54,0 0.54,0.26 Q0.54,0.45 0.3,0.65 L0,1 L0.56,1'],
  3: [0.56, 'M0.02,0.12 Q0.12,0 0.28,0 Q0.54,0 0.54,0.24 Q0.54,0.48 0.24,0.48 Q0.56,0.48 0.56,0.75 Q0.56,1 0.28,1 Q0.08,1 0,0.86'],
  4: [0.58, 'M0.42,1 L0.42,0 L0,0.68 L0.58,0.68'],
  5: [0.56, 'M0.52,0 L0.06,0 L0.02,0.45 Q0.12,0.38 0.28,0.38 Q0.56,0.38 0.56,0.68 Q0.56,1 0.28,1 Q0.08,1 0,0.86'],
  6: [0.56, 'M0.5,0.06 Q0.4,0 0.3,0 Q0,0 0,0.55 Q0,1 0.28,1 Q0.56,1 0.56,0.7 Q0.56,0.42 0.28,0.42 Q0.08,0.42 0.02,0.56'],
  7: [0.56, 'M0,0 L0.56,0 L0.2,1'],
  8: [0.56, 'M0.28,0.48 Q0.04,0.46 0.04,0.24 Q0.04,0 0.28,0 Q0.52,0 0.52,0.24 Q0.52,0.46 0.28,0.48 Q0,0.5 0,0.75 Q0,1 0.28,1 Q0.56,1 0.56,0.75 Q0.56,0.5 0.28,0.48'],
  9: [0.56, 'M0.54,0.4 Q0.46,0.58 0.27,0.58 Q0,0.58 0,0.29 Q0,0 0.28,0 Q0.56,0 0.56,0.42 Q0.56,1 0.2,1'],
  '.': [0.12, 'M0.05,0.95 L0.07,1'],
  ',': [0.12, 'M0.08,0.92 L0.02,1.12'],
  "'": [0.1, 'M0.06,0 L0.04,0.25'],
  '-': [0.35, 'M0,0.55 L0.35,0.55'],
  '+': [0.5, 'M0.25,0.3 L0.25,0.8 M0,0.55 L0.5,0.55'],
  '(': [0.2, 'M0.18,-0.05 Q0,0.25 0,0.5 Q0,0.75 0.18,1.05'],
  ')': [0.2, 'M0,-0.05 Q0.18,0.25 0.18,0.5 Q0.18,0.75 0,1.05'],
  '!': [0.12, 'M0.05,0 L0.05,0.7 M0.05,0.95 L0.06,1'],
  '?': [0.5, 'M0,0.2 Q0.05,0 0.26,0 Q0.5,0 0.5,0.24 Q0.5,0.44 0.26,0.52 L0.26,0.7 M0.26,0.95 L0.27,1'],
  '&': [0.62, 'M0.6,1 L0.12,0.42 Q0.02,0.28 0.1,0.12 Q0.18,0 0.3,0 Q0.46,0 0.46,0.18 Q0.46,0.34 0.2,0.52 Q0,0.66 0.04,0.84 Q0.1,1 0.3,1 Q0.48,1 0.6,0.62'],
  '#': [0.56, 'M0.2,0.15 L0.12,0.95 M0.44,0.15 L0.36,0.95 M0.02,0.38 L0.56,0.38 M0,0.7 L0.54,0.7'],
  '%': [0.6, 'M0.55,0.02 L0.05,0.98 M0.12,0.05 Q0,0.05 0,0.17 Q0,0.3 0.12,0.3 Q0.24,0.3 0.24,0.17 Q0.24,0.05 0.12,0.05 M0.48,0.7 Q0.36,0.7 0.36,0.83 Q0.36,0.95 0.48,0.95 Q0.6,0.95 0.6,0.83 Q0.6,0.7 0.48,0.7'],
  '/': [0.4, 'M0.4,0 L0,1'],
  ':': [0.12, 'M0.05,0.35 L0.06,0.4 M0.05,0.92 L0.06,0.97'],
  '=': [0.5, 'M0,0.4 L0.5,0.4 M0,0.68 L0.5,0.68'],
  '>': [0.45, 'M0,0.2 L0.45,0.55 L0,0.9'],
  '↓': [0.5, 'M0.24,-0.05 Q0.31,0.45 0.25,1 M0.02,0.72 L0.25,1 L0.5,0.7'],
  '→': [0.7, 'M0,0.56 Q0.35,0.5 0.7,0.55 M0.45,0.32 L0.7,0.55 L0.44,0.8'],
  ' ': [0.38, ''],
};

// Seeded pseudo-random numbers, so a file always gets the same handwriting and tape tears
export function rng(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Glyph = {
  d: string; // path in cap-height units, already wobbled
  x: number; // left edge, cap heights
  y: number; // baseline offset
  rot: number; // degrees
  scale: number;
  w: number;
  start: number; // seconds after writing begins
  dur: number;
};

export type Written = { lines: Glyph[][]; widths: number[]; width: number; duration: number };

const SPACING = 0.2; // gap between letters, cap heights
const LINE = 1.55; // line height, cap heights
const SPEED = 27; // pen speed, cap heights per second
const LIFT = 0.03; // pause between letters, seconds

// Rough stroke length from the path's points (control points included: close enough for timing)
const strokeLength = (d: string) => {
  let len = 0;
  for (const sub of d.split('M').filter(Boolean)) {
    const n = sub.match(/-?\d*\.?\d+/g)!.map(Number);
    for (let i = 2; i + 1 < n.length; i += 2) len += Math.hypot(n[i] - n[i - 2], n[i + 1] - n[i - 1]);
  }
  return len;
};

// Nudge every point a little: two copies of a letter are never identical
const wobble = (d: string, random: () => number, amount: number) =>
  d.replace(/-?\d*\.?\d+/g, v => (+v + (random() - 0.5) * amount).toFixed(3));

// Tidy a filename into what someone would write on a label
export const labelText = (name: string) =>
  name
    .replace(/\.[^.]+$/, '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[_\s]+/g, ' ')
    .replace(/./g, c => (c in GLYPHS ? c : '?'))
    .trim() || 'UNTITLED';

const advance = (c: string) => GLYPHS[c][0] + (c === ' ' ? 0 : SPACING);
const measure = (s: string) => [...s].reduce((n, c) => n + advance(c), 0) - SPACING;

// Word-wrap into at most `maxLines` lines of `maxWidth` cap heights, cutting the rest with "..."
export function wrap(text: string, maxWidth: number, maxLines: number) {
  const lines: string[] = [];
  let rest = text;
  while (rest && lines.length < maxLines) {
    if (measure(rest) <= maxWidth) {
      lines.push(rest);
      rest = '';
      break;
    }
    let cut = rest.length;
    while (cut > 1 && measure(rest.slice(0, cut)) > maxWidth) cut--;
    const space = rest.lastIndexOf(' ', cut);
    if (space > 0 && lines.length < maxLines - 1) cut = space;
    lines.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) {
    let last = lines[lines.length - 1];
    while (last.length > 1 && measure(last + '...') > maxWidth) last = last.slice(0, -1);
    lines[lines.length - 1] = last.trimEnd() + '...';
  }
  return lines;
}

// Lay out lines of handwriting: per-letter jitter, a slight slope, and stroke timing
export function write(lines: string[], seed: string): Written {
  const random = rng(seed);
  const slope = (random() - 0.5) * 0.06; // baseline drift per cap height
  let t = 0;
  const out: Glyph[][] = [];
  const widths: number[] = [];
  lines.forEach((line, li) => {
    const glyphs: Glyph[] = [];
    let x = (random() - 0.5) * 0.15;
    for (const c of line) {
      const [w, d] = GLYPHS[c];
      if (!d) {
        x += w + (random() - 0.3) * 0.1;
        t += 0.08;
        continue;
      }
      const scale = 0.94 + random() * 0.12;
      const len = strokeLength(d) * scale;
      const dur = Math.max(0.05, len / SPEED);
      glyphs.push({
        d: wobble(d, random, 0.06),
        x,
        y: li * LINE + x * slope + (random() - 0.5) * 0.06,
        rot: (random() - 0.5) * 7,
        scale,
        w,
        start: t,
        dur,
      });
      t += dur + LIFT;
      x += (w + SPACING) * scale + (random() - 0.5) * 0.05;
    }
    out.push(glyphs);
    widths.push(Math.max(0, x - SPACING));
    t += 0.16; // moving the pen down a line
  });
  return { lines: out, widths, width: Math.max(0, ...widths), duration: t };
}

export const LINE_HEIGHT = LINE;
export const measureText = measure;
