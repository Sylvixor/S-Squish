import { useEffect, useMemo, useRef } from 'react';
import { reducedMotion } from '../motion';
import { sound } from '../sound';
import { LINE_HEIGHT, write } from './glyphs';

type Props = {
  lines: string[];
  seed: string; // same seed, same handwriting
  cap: number; // cap height in the parent's units
  delay?: number; // seconds before the pen touches down
  strike?: boolean; // cross the writing out
  onEnd?: (at: number) => void; // told when the writing will be done (performance.now() time)
};

// Felt-tip handwriting: each letter draws itself stroke by stroke, then the pen moves on.
// Centered on (0, 0) of the parent.
export default function Marker({ lines, seed, cap, delay = 0, strike = false, onEnd }: Props) {
  const joined = lines.join('\n');
  const text = useMemo(() => write(joined.split('\n'), seed), [joined, seed]);
  const mounted = useRef(performance.now());

  useEffect(() => {
    if (reducedMotion) return;
    const timers = text.lines.flat().map(g => setTimeout(() => sound.squeak(g.dur), (delay + g.start) * 1000));
    return () => timers.forEach(clearTimeout);
  }, [text, delay]);
  const end = useRef(onEnd);
  end.current = onEnd;
  useEffect(() => void end.current?.(reducedMotion ? 0 : mounted.current + (delay + text.duration) * 1000), [text, delay]);

  const height = 1 + (text.lines.length - 1) * LINE_HEIGHT;
  // A strike added later (the file turned out unreadable) starts as soon as the writing is done
  const strikeDelay = Math.max(0.1, delay + text.duration - (performance.now() - mounted.current) / 1000);

  return (
    <g className={reducedMotion ? 'ink still' : 'ink'} filter="url(#ink)">
      <g transform={`scale(${cap}) translate(0 ${-height / 2})`} strokeWidth={0.13}>
        {text.lines.map((line, li) =>
          line.map((g, gi) => (
            <path
              key={`${li}.${gi}`}
              d={g.d}
              pathLength={1}
              transform={`translate(${g.x - text.widths[li] / 2} ${g.y + 1 - g.scale}) rotate(${g.rot} ${(g.w * g.scale) / 2} ${g.scale / 2}) scale(${g.scale})`}
              style={{ animationDelay: `${delay + g.start}s`, animationDuration: `${g.dur}s` }}
            />
          )),
        )}
        {strike &&
          text.widths.map((w, li) => {
            const y = li * LINE_HEIGHT;
            return (
              <path
                key={`strike${li}`}
                d={`M${-w / 2 - 0.3} ${y + 0.66} Q0 ${y + 0.5} ${w / 2 + 0.35} ${y + 0.42}`}
                pathLength={1}
                strokeWidth={0.16}
                style={{ animationDelay: `${strikeDelay + li * 0.3}s`, animationDuration: '0.28s' }}
              />
            );
          })}
      </g>
    </g>
  );
}
