import { useEffect, useRef, type PointerEvent } from 'react';
import { reducedMotion } from '../motion';
import { sound } from '../sound';
import { Spring } from '../spring';

const STEP = 45; // degrees of turn per size step: an eighth of a turn, easy to land on
const NOTCH = 100; // wheel distance per step: one mouse-wheel notch
const REST = 110; // ms between wheel steps, so trackpad momentum can't fling through every size

type Props = { index: number; count: number; valueText: string; disabled?: boolean; onStep: (dir: 1 | -1) => void };

// A knurled jog dial for custom sizes: drag it round, scroll on it, or use the arrow keys.
// It clicks into a detent on every step and springs to rest.
export default function JogDial({ index, count, valueText, disabled, onStep }: Props) {
  const dial = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const drag = useRef<{ last: number; acc: number } | null>(null);
  const latest = useRef({ index, disabled, onStep });
  latest.current = { index, disabled, onStep };

  // The knob follows its spring; while dragging it also follows the finger between detents
  useEffect(() => {
    const spin = new Spring(index * STEP, 260, 20);
    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      spin.target = latest.current.index * STEP + (drag.current?.acc ?? 0);
      if (reducedMotion) spin.snap();
      else spin.step(Math.min(0.05, (now - last) / 1000));
      last = now;
      knob.current!.style.transform = `rotate(${spin.x.toFixed(2)}deg)`;
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const step = (dir: 1 | -1) => {
    const { index: i, disabled: off, onStep: go } = latest.current;
    if (off || i + dir < 0 || i + dir >= count) return false;
    sound.tick();
    go(dir);
    return true;
  };

  useEffect(() => {
    const el = dial.current!;
    let wheel = 0;
    let lastStep = 0;
    let lastEvent = 0;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const now = performance.now();
      if (now - lastEvent > 250) wheel = 0; // a new gesture starts fresh
      lastEvent = now;
      wheel += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY; // lines to pixels (Firefox)
      if (Math.abs(wheel) < NOTCH || now - lastStep < REST) return;
      step(wheel < 0 ? 1 : -1);
      wheel = 0;
      lastStep = now;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const angleAt = (e: PointerEvent) => {
    const r = dial.current!.getBoundingClientRect();
    return (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
  };

  return (
    <div className="jog-wrap">
      <div
        ref={dial}
        className="jog"
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label="custom size"
        aria-valuemin={0}
        aria-valuemax={count - 1}
        aria-valuenow={index}
        aria-valuetext={valueText}
        aria-disabled={disabled}
        onKeyDown={e => {
          const dir = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -1 : 0;
          if (dir) e.preventDefault(), step(dir);
        }}
        onPointerDown={e => {
          if (disabled) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { last: angleAt(e), acc: 0 };
        }}
        onPointerMove={e => {
          const d = drag.current;
          if (!d) return;
          const a = angleAt(e);
          d.acc += ((a - d.last + 540) % 360) - 180;
          d.last = a;
          while (Math.abs(d.acc) >= STEP) {
            const dir = d.acc > 0 ? 1 : -1;
            if (!step(dir)) {
              d.acc = Math.sign(d.acc) * Math.min(Math.abs(d.acc), STEP * 0.4); // resist past the end
              break;
            }
            d.acc -= dir * STEP;
          }
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <div className="jog-ring" />
        {/* stacked discs give the knob a solid, raised side */}
        {[1, 2, 3, 4, 5, 6, 7].map(i => (
          <span key={i} className="jog-skirt" style={{ transform: `translateZ(${(i * 0.18).toFixed(2)}em)` }} />
        ))}
        <div className="jog-top">
          <div className="jog-knob" ref={knob}>
            <span className="jog-dimple" />
          </div>
          <span className="jog-gloss" />
        </div>
      </div>
      <span className="key-label">Size</span>
    </div>
  );
}
