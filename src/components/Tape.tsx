import { useEffect, useId, useMemo, type ReactNode } from 'react';
import { rng } from '../ink/glyphs';
import { reducedMotion } from '../motion';
import { sound } from '../sound';

type Props = { x: number; y: number; w: number; h: number; rot: number; seed: string; delay?: number; children?: ReactNode };

// Outline of a strip torn off a roll: long edges almost straight, the ends ragged along a slanted tear
function torn(w: number, h: number, random: () => number) {
  const x0 = -w / 2;
  const y0 = -h / 2;
  const tear = () => {
    const slant = (random() - 0.5) * 18;
    const steps = Math.round(h / 6);
    return Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps;
      return [slant * (t - 0.5) + (random() - 0.5) * 6 + (i % 2 ? 2.5 : -2.5) * random(), y0 + h * t] as const;
    });
  };
  const right = tear();
  const left = tear();
  const pts: (readonly [number, number])[] = [];
  pts.push([x0 + left[0][0], y0]);
  for (let i = 1; i < 10; i++) pts.push([x0 + (w * i) / 10, y0 + (random() - 0.5) * 1.4]);
  for (const [dx, y] of right) pts.push([x0 + w + dx, y]);
  for (let i = 9; i > 0; i--) pts.push([x0 + (w * i) / 10, y0 + h + (random() - 0.5) * 1.4]);
  for (const [dx, y] of [...left].reverse()) pts.push([x0 + dx, y]);
  return `M${pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L')}Z`;
}

// A strip of masking tape that drops onto the cassette, gets pressed flat and catches the light.
// Children (the handwriting) are drawn on it, centered.
export default function Tape({ x, y, w, h, rot, seed, delay = 0, children }: Props) {
  const clip = `tape${useId().replace(/[^\w-]/g, '')}`;
  const shape = useMemo(() => torn(w, h, rng(`${seed}/tape`)), [w, h, seed]);

  useEffect(() => {
    if (reducedMotion) return;
    const t = setTimeout(() => sound.tape(), (delay + 0.28) * 1000);
    return () => clearTimeout(t);
  }, [delay]);

  return (
    <g transform={`translate(${x} ${y}) rotate(${rot})`}>
      <clipPath id={clip}>
        <path d={shape} />
      </clipPath>
      <g transform="translate(2.5 4)">
        <path className="tape-shadow" d={shape} filter="url(#tape-blur)" style={{ animationDelay: `${delay}s` }} />
      </g>
      <g className="tape-body" style={{ animationDelay: `${delay}s` }}>
        <path d={shape} fill="url(#tape-fill)" filter="url(#tape-tex)" />
        <path d={shape} fill="none" stroke="#8a7a58" strokeOpacity=".35" strokeWidth="1" />
        <g clipPath={`url(#${clip})`}>
          <rect className="tape-sheen" x={-w / 2} y={-h / 2} width={w * 0.45} height={h} fill="url(#tape-sheen)" style={{ animationDelay: `${delay + 0.45}s` }} />
        </g>
        {children}
      </g>
    </g>
  );
}
