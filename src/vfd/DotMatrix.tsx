import { useEffect, useRef } from 'react';
import { columns } from './font5x7';

export const CHARS = 22; // characters that fit on the display at once
const WIDTH = CHARS * 6 - 1; // in dots
const STEP = 45; // ms per column while scrolling
const PAGE = 2600; // ms each page stays up
export const SWEEP = 700; // ms for the self-test's lights to go out, left to right

type Props = { pages: string[]; test?: boolean };

// The scrolling text line of the display, drawn dot by dot on a canvas. Unlit dots stay faintly
// visible like a real vacuum-fluorescent display. Several pages take turns; a page that is too
// long scrolls through once before the next.
export default function DotMatrix({ pages, test }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef({ pages, test });
  latest.current = { pages, test };

  useEffect(() => {
    const el = canvas.current!;
    const g = el.getContext('2d')!;
    let raf = 0;
    let page = 0;
    let since = performance.now();
    let shown = '';
    let signature = '';
    let testing = false;
    let ended = -1e9; // when the self-test ended

    const fit = () => {
      const box = el.getBoundingClientRect();
      el.width = Math.round(box.width * devicePixelRatio);
      el.height = Math.round(box.height * devicePixelRatio);
      shown = '';
    };
    const resize = new ResizeObserver(fit);
    resize.observe(el);

    // Columns from `lit` (a fraction of the width) on stay fully lit: the end of the self-test sweeps across
    const draw = (bits: number[], offset: number, lit: number) => {
      const pitch = Math.min(el.width / WIDTH, el.height / 7);
      const x0 = (el.width - pitch * WIDTH) / 2 + pitch / 2;
      const y0 = (el.height - pitch * 7) / 2 + pitch / 2;
      const r = pitch * 0.34;
      g.clearRect(0, 0, el.width, el.height);
      const on: [number, number][] = [];
      g.fillStyle = 'rgba(255, 179, 77, 0.075)';
      g.beginPath();
      for (let col = 0; col < WIDTH; col++) {
        const byte = col >= lit * WIDTH ? 127 : (bits[col + offset] ?? 0);
        for (let row = 0; row < 7; row++) {
          const x = x0 + col * pitch;
          const y = y0 + row * pitch;
          if (byte & (1 << row)) on.push([x, y]);
          else g.moveTo(x + r, y), g.arc(x, y, r, 0, Math.PI * 2);
        }
      }
      g.fill();
      // Halo first, then the bright core of each lit dot
      for (const [fill, radius] of [['rgba(255, 160, 50, 0.2)', r * 2.2], ['#ffc46e', r * 1.05]] as const) {
        g.fillStyle = fill;
        g.beginPath();
        for (const [x, y] of on) g.moveTo(x + radius, y), g.arc(x, y, radius, 0, Math.PI * 2);
        g.fill();
      }
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const { pages: list, test: all } = latest.current;
      if (testing && !all) ended = now;
      testing = !!all;
      const lit = all ? 0 : Math.min(1, (now - ended) / SWEEP);
      // A new message starts again from its first page
      const sig = `${list.length}:${(list[0] ?? '').split(' ')[0]}`;
      if (sig !== signature) (signature = sig), (page = 0), (since = now);
      if (page >= list.length) page = 0;
      const text = list[page] ?? '';
      const bits = columns(text);
      const overflow = bits.length - WIDTH;
      const t = now - since;
      const hold = overflow > 0 ? 900 + overflow * STEP + 1400 : PAGE;
      if (t > hold && (list.length > 1 || overflow > 0)) {
        page = (page + 1) % list.length;
        since = now;
        return;
      }
      const offset = overflow > 0 ? Math.min(overflow, Math.max(0, Math.floor((t - 900) / STEP))) : 0;
      const key = `${lit}|${text}|${offset}|${el.width}`;
      if (key === shown) return;
      shown = key;
      draw(bits, offset, lit);
    };
    raf = requestAnimationFrame(frame);
    return () => (cancelAnimationFrame(raf), resize.disconnect());
  }, []);

  return <canvas ref={canvas} className="matrix" />;
}
