import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MB, presets } from '../config';
import type { Squish } from '../useSquish';
import { advice } from '../media/client';
import { clock, overall } from '../useSquish';
import DotMatrix, { CHARS, SWEEP } from '../vfd/DotMatrix';
import SevenSeg from '../vfd/SevenSeg';

type Props = { sq: Squish; boot: boolean; supported: boolean | null };

// m:ss as four seven-segment characters, the colon drawn separately
const counter = (s: number) => {
  const m = Math.min(99, Math.floor(s / 60));
  return `${String(m).padStart(2, ' ')}${String(Math.floor(s % 60)).padStart(2, '0')}`;
};

// A size in MB as three digits plus a decimal point: 7.42, 18.8, 470
const megabytes = (mb: number) => {
  const s = Number.isInteger(mb) && mb < 1000 ? String(mb) : mb >= 99.95 ? String(Math.min(999, Math.round(mb))) : mb >= 9.995 ? mb.toFixed(1) : mb.toFixed(2);
  const digits = s.replace('.', '').padStart(3, ' ');
  const point = s.indexOf('.');
  return { text: digits, dot: point < 0 ? -1 : point - 1 + (3 - (s.length - 1)) };
};

// Break a sentence into display-width pages
const paginate = (text: string) =>
  text
    .toUpperCase()
    .split(/\s+/)
    .reduce<string[]>((pages, word) => {
      const last = pages[pages.length - 1];
      if (last !== undefined && last.length + 1 + word.length <= CHARS) pages[pages.length - 1] = `${last} ${word}`;
      else pages.push(word);
      return pages;
    }, []);

const resolution = (w: number, h: number, fps: number) => `${w}X${h} ${Math.round(fps)}FPS`;
const bitrate = (bps: number) => (bps >= 1e6 ? `${(bps / 1e6).toFixed(1)}MBPS` : `${Math.round(bps / 1000)}KBPS`);

function read({ sq, boot, supported }: Props) {
  const { state, target, est, dragging } = sq;
  const preset = presets.find(p => p.mb === target);
  const name = preset ? `${preset.speed} ${target}MB` : `${target}MB`;
  const out = {
    clock: ' 000',
    blink: false,
    mb: megabytes(target),
    tag: 'target',
    pages: [] as string[],
    meter: 0,
    rec: false,
    spin: false,
    gpu: false,
    hifi: false,
  };
  const picked = sq.picked;
  if (picked) {
    out.clock = counter(picked.info.duration);
    out.hifi = !!picked.info.audio?.supported;
  }

  if (supported === false) {
    out.clock = '----';
    out.pages = ['NO VIDEO ENCODER', ...paginate(advice)];
  } else if (dragging && state.kind !== 'working') {
    out.pages = ['RELEASE TO LOAD'];
  } else
    switch (state.kind) {
      case 'idle':
        out.clock = '1200';
        out.blink = true;
        out.pages = ['INSERT TAPE', 'MP4 OR MOV', 'NOTHING IS UPLOADED'];
        break;
      case 'probing':
        out.clock = 'LOAd';
        out.pages = ['READING TAPE...'];
        break;
      case 'ready':
        if (!est) out.pages = [`TOO LONG FOR ${target}MB`, 'PICK A BIGGER SIZE'];
        else {
          out.pages = [`${name} > ${est.width}X${est.height}`, `${Math.round(est.fps)}FPS ${bitrate(est.bitrate)}`, 'PRESS REC'];
          if (picked && picked.file.size <= target * MB) out.pages.unshift(`ALREADY UNDER ${target}MB`);
        }
        break;
      case 'working': {
        const { plan, stage, fraction } = state;
        const done = overall(stage, fraction);
        const elapsed = (performance.now() - state.stageStarted) / 1000;
        const left = stage === 'video' && fraction > 0.04 ? (elapsed / fraction) * (1 - fraction) : null;
        out.clock = counter(done * state.picked.info.duration);
        out.meter = done;
        out.rec = true;
        out.spin = true;
        out.gpu = !!plan?.hardware;
        out.pages = [stage === 'audio' ? 'REC AUDIO' : stage === 'finish' ? 'REC FINISHING' : `REC ${Math.round(done * 100)}%${left === null ? '' : ` ${clock(left)} LEFT`}`];
        if (plan) out.pages.push(resolution(plan.width, plan.height, plan.fps));
        if (plan && plan.attempt > 1) out.pages.push(`PASS ${plan.attempt} · TOO BIG`);
        break;
      }
      case 'done': {
        const { result } = state;
        const saved = Math.round((1 - result.size / state.picked.file.size) * 100);
        out.mb = megabytes(result.size / MB);
        out.tag = 'out';
        out.meter = 1;
        out.pages = ['DONE', `${resolution(result.width, result.height, result.fps)}`, `${saved}% SMALLER`, 'CLICK TAPE TO SAVE', ...result.warnings.flatMap(paginate)];
        break;
      }
      case 'error':
        out.clock = 'Err ';
        out.pages = paginate(state.message);
        break;
    }
  return { ...out, preset, name };
}

const TapeIcon = () => (
  <svg viewBox="0 0 30 18" className="icon">
    <rect x="1" y="1" width="28" height="16" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
    <circle cx="10" cy="9" r="3" fill="currentColor" />
    <circle cx="20" cy="9" r="3" fill="currentColor" />
  </svg>
);

const ReelIcon = () => (
  <g>
    <circle r="7.5" fill="none" stroke="currentColor" strokeWidth="2" />
    {[0, 120, 240].map(a => (
      <path key={a} d="M0 0V-6" stroke="currentColor" strokeWidth="2.4" transform={`rotate(${a})`} />
    ))}
  </g>
);

// Stereo level meters: fast attack, slow fall, like the real thing. Driven per frame, outside React.
function Vu({ on }: { on: boolean }) {
  const bars = useRef<(HTMLDivElement | null)[]>([]);
  const live = useRef(on);
  live.current = on;
  useEffect(() => {
    const level = [0, 0];
    const shown = ['', ''];
    let raf = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      level.forEach((v, i) => {
        const want = live.current ? 0.5 + 0.3 * Math.sin(now / 160 + i * 1.7) * Math.sin(now / 610 + i) + Math.random() * 0.22 : 0;
        level[i] = want > v ? v + (want - v) * 0.55 : v * 0.92;
        // written only when it changes: at rest the meters cost nothing
        const clip = `inset(0 ${(100 - Math.min(1, level[i]) * 100).toFixed(1)}% 0 0)`;
        if (clip !== shown[i]) bars.current[i]?.style.setProperty('clip-path', (shown[i] = clip));
      });
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div className="vu">
      {['L', 'R'].map((ch, i) => (
        <div key={ch} className="vu-row">
          <span className={on ? 'lit' : ''}>{ch}</span>
          <div className="vu-bar">
            <div className="vu-lit" ref={el => void (bars.current[i] = el)} />
          </div>
        </div>
      ))}
    </div>
  );
}

// The amber vacuum-fluorescent display: status icons, the counter, the size, a progress meter and the text line
export default function Display(props: Props) {
  const d = read(props);
  const lit = (on: boolean) => (on ? 'lit' : '');
  // The self-test lights everything, then the lights go out in a sweep from left to right: each one waits by
  // how far across the display it sits. The delays are set while the test still shows, so the switch to
  // 'fade' starts every transition with its delay already in place.
  const glass = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<'test' | 'fade' | 'off'>(props.boot ? 'test' : 'off');
  useLayoutEffect(() => {
    if (props.boot || phase !== 'test') return;
    const box = glass.current!.getBoundingClientRect();
    for (const el of glass.current!.querySelectorAll<Element & ElementCSSInlineStyle>('.ind span, .tags span, .seg .off, .meter i, .vu-lit')) {
      const r = el.getBoundingClientRect();
      el.style.setProperty('--d', `${Math.round(((r.left + r.width / 2 - box.left) / box.width) * SWEEP)}ms`);
    }
    setPhase('fade');
  }, [props.boot, phase]);
  useEffect(() => {
    if (phase !== 'fade') return;
    const t = setTimeout(() => setPhase('off'), SWEEP + 400);
    return () => clearTimeout(t);
  }, [phase]);
  return (
    <div className="vfd" aria-hidden="true">
      <div className={phase === 'off' ? 'glass' : `glass ${phase}`} ref={glass}>
        <div className="ind">
          <span className={lit(!!props.sq.picked || props.sq.state.kind === 'probing')}>
            <TapeIcon />
          </span>
          <span className={`rec ${lit(d.rec)}`}>● REC</span>
          {presets.map(p => (
            <span key={p.mb} className={lit(d.preset === p)}>
              {p.speed}
            </span>
          ))}
          <span className={lit(!d.preset)}>MAN</span>
          <span className="gap" />
          <span className="lit">{{ h264: 'H.264', hevc: 'HEVC', av1: 'AV1' }[props.sq.codec]}</span>
          <span className={lit(d.hifi)}>HI-FI</span>
          <span className={lit(d.gpu)}>GPU</span>
          <span className={`reels ${lit(d.spin)}`}>
            <svg viewBox="-20 -10 40 20" className="icon">
              <g transform="translate(-10 0)">
                <g className="spin">
                  <ReelIcon />
                </g>
              </g>
              <g transform="translate(10 0)">
                <g className="spin">
                  <ReelIcon />
                </g>
              </g>
            </svg>
          </span>
        </div>
        <div className="vfd-main">
          <SevenSeg text={d.clock} colon={1} className={d.blink ? 'clock blink' : 'clock'} />
          <Vu on={d.rec} />
          <div className="mb">
            <div className="tags">
              <span className={lit(d.tag === 'target')}>TARGET</span>
              <span className={lit(d.tag === 'out')}>OUT</span>
            </div>
            <SevenSeg text={d.mb.text} dot={d.mb.dot} className="small" />
            <span className="lit unit">MB</span>
          </div>
        </div>
        <div className="meter">
          {Array.from({ length: 24 }, (_, i) => (
            <i key={i} className={i < Math.round(d.meter * 24) ? 'on' : ''} />
          ))}
        </div>
        <DotMatrix pages={d.pages} test={phase === 'test'} />
      </div>
    </div>
  );
}
