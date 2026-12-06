import { useMemo, type RefObject } from 'react';
import { labelText, measureText, wrap } from '../ink/glyphs';
import Marker from '../ink/Marker';
import type { Squish } from '../useSquish';
import { size } from '../useSquish';
import Tape from './Tape';

// Moving parts the scene animates every frame, without going through React
export type CassetteParts = {
  root: HTMLDivElement | null;
  hubs: (HTMLDivElement | null)[];
  packs: (HTMLDivElement | null)[];
  spec: HTMLDivElement | null;
  inked: number; // when the marker finishes the label (performance.now() time)
};

type Props = { sq: Squish; supported: boolean | null; boot: boolean; parts: RefObject<CassetteParts>; onHover: (on: boolean) => void };

// Reel geometry in the artwork's units (the face is 1000 x 550)
export const HUB = 42;
export const FULL = 136;
// Radius of a tape pack holding `amount` (0..1) of a full reel: the tape's area, not its radius, grows linearly
export const packRadius = (amount: number) => Math.sqrt(HUB * HUB + Math.max(0, Math.min(1, amount)) * (FULL * FULL - HUB * HUB));

// Fit the label: one big line if it fits, otherwise two balanced smaller ones. The strip is torn to length.
function layout(text: string) {
  let cap = 46;
  let lines = [text];
  if (measureText(text) * cap > 560) {
    cap = 34;
    lines = wrap(text, 590 / cap, 2);
    const spaces = [...text].flatMap((c, i) => (c === ' ' ? [i] : []));
    const splits = spaces.map(i => [text.slice(0, i), text.slice(i + 1)]).filter(pair => pair.every(l => measureText(l) * cap <= 590));
    if (splits.length) lines = splits.reduce((a, b) => (Math.max(...b.map(measureText)) < Math.max(...a.map(measureText)) ? b : a));
  }
  const width = Math.max(...lines.map(measureText)) * cap;
  return { cap, lines, w: Math.min(720, Math.max(280, width + 110)) };
}

function Emboss({ x, y, size: fontSize, text, anchor = 'start' }: { x: number; y: number; size: number; text: string; anchor?: 'start' | 'middle' | 'end' }) {
  return (
    <g className="emboss" fontSize={fontSize} textAnchor={anchor}>
      <text x={x} y={y + 1.6} fill="#fff" fillOpacity=".08">
        {text}
      </text>
      <text x={x} y={y} fill="#0e0f11">
        {text}
      </text>
    </g>
  );
}

const ribs = (x: number) =>
  Array.from({ length: 10 }, (_, i) => (
    <g key={i}>
      <rect x={x + i * 11} y="292" width="5" height="176" rx="2.5" fill="#0c0d0f" />
      <rect x={x + i * 11 + 5} y="292" width="1.5" height="176" fill="#fff" opacity=".06" />
    </g>
  ));

const Hub = () => (
  <svg viewBox="-50 -50 100 100" className="hub-art" aria-hidden="true">
    <circle r="47" fill="#000" opacity=".35" />
    <circle r="44" fill="url(#hub)" stroke="#a7a398" strokeWidth="1.5" />
    {[30, 90, 150, 210, 270, 330].map(a => (
      <line key={a} x1="0" y1="-30" x2="0" y2="-40" stroke="#aaa69c" strokeWidth="3.2" strokeLinecap="round" transform={`rotate(${a})`} />
    ))}
    <circle r="25" fill="#0c0c0e" />
    {[0, 60, 120, 180, 240, 300].map(a => (
      <rect key={a} x="-3.6" y="-27" width="7.2" height="9.5" rx="1.5" fill="#dedad2" transform={`rotate(${a})`} />
    ))}
    <circle r="43" fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth="1" />
  </svg>
);

// The rounded corners: each is three 30° facets, so the molded edge follows the face's border-radius
const CORNERS = [
  [1, 1, 0],
  [-1, 1, 90],
  [-1, -1, 180],
  [1, -1, 270],
].flatMap(([sx, sy, from]) =>
  [15, 45, 75].map(a => {
    const phi = from + a;
    return {
      key: `${phi}`,
      style: {
        transform: `translate(calc(${sx} * (var(--cw) / 2 - var(--r))), calc(${sy} * (var(--ch) / 2 - var(--r)))) rotateZ(${phi}deg) rotateY(90deg) translateZ(calc(var(--r) * 0.9659))`,
        // Lit from the right, like the flat sides
        filter: `brightness(${(0.75 + 0.125 * (1 + Math.cos((phi * Math.PI) / 180))).toFixed(3)})`,
      },
    };
  }),
);

// The cassette as a solid box: the artwork on top, molded edges and a spine around it. The scene
// moves the whole box; the reels and the gloss are separate layers so they can turn cheaply.
export default function Cassette({ sq, supported, boot, parts, onHover }: Props) {
  const { state } = sq;
  const file = state.kind === 'probing' || state.kind === 'error' ? state.file : 'picked' in state ? state.picked.file : null;
  const unreadable = state.kind === 'error' && !state.picked;
  const done = state.kind === 'done' ? state : null;

  const label = useMemo(() => {
    if (!file) {
      const text = supported === false ? "WON'T RECORD IN THIS BROWSER" : 'DROP A VIDEO ↓';
      return { key: `hint:${text}`, seed: 'hint', ...layout(text) };
    }
    const id = `${file.name}:${file.size}:${file.lastModified}`;
    return { key: id, seed: id, ...layout(labelText(file.name)) };
  }, [file, supported]);
  const rot = ((label.seed.length * 37) % 50) / 10 - 2.5; // the same tilt for the same file
  const tapeDelay = boot ? 2.3 : 0.15;

  const resultText = done ? size(done.result.size).toUpperCase() : '';
  const resultW = measureText(resultText) * 32 + 80;
  const busy = state.kind === 'working' || state.kind === 'probing' || supported === false;
  const set = parts.current;

  return (
    <div className="cas" ref={el => void (set.root = el)}>
      <div className="cf cf-top" onPointerEnter={() => onHover(true)} onPointerLeave={() => onHover(false)}>
        <svg viewBox="0 0 1000 550" className="cas-art" aria-hidden="true">
          <rect width="1000" height="550" rx="26" fill="url(#shell)" />
          <rect width="1000" height="550" rx="26" fill="#fff" filter="url(#grain)" opacity=".06" />
          <rect x="2.5" y="2.5" width="995" height="545" rx="24" fill="none" stroke="url(#bevel)" strokeWidth="5" />
          <path d="M26 498H974" stroke="#000" strokeOpacity=".6" strokeWidth="2.5" />
          <path d="M26 501H974" stroke="#fff" strokeOpacity=".06" strokeWidth="1.5" />
          {ribs(52)}
          {ribs(844)}
          <rect x="116" y="32" width="768" height="208" rx="14" fill="url(#recess)" />
          <rect x="116" y="32" width="768" height="208" rx="14" fill="none" stroke="url(#inset)" strokeWidth="4" />
          <rect x="196" y="266" width="608" height="208" rx="14" fill="#060607" />
        </svg>

        {/* the window: tape packs and hubs, each its own layer */}
        <div className="win">
          {[0, 1].map(i => (
            <div key={i} className={`reel reel-${i}`}>
              <div className="pack" ref={el => void (set.packs[i] = el)} />
              <div className="hub" ref={el => void (set.hubs[i] = el)}>
                <Hub />
              </div>
            </div>
          ))}
        </div>

        <svg viewBox="0 0 1000 550" className="cas-art" aria-hidden="true">
          <rect x="196" y="266" width="608" height="208" fill="url(#smoke)" clipPath="url(#cassette-window)" />
          <clipPath id="cassette-window">
            <rect x="196" y="266" width="608" height="208" rx="14" />
          </clipPath>
          <g clipPath="url(#cassette-window)">
            <path d="M196 266H430L318 474H196Z" fill="#fff" opacity=".05" />
            <path d="M470 266H500L388 474H358Z" fill="#fff" opacity=".035" />
          </g>
          <rect x="196" y="266" width="608" height="208" rx="14" fill="none" stroke="url(#inset)" strokeWidth="4" />
          <Emboss x={60} y={534} size={26} text="squish" />
          <Emboss x={500} y={533} size={20} text="HQ · HIGH GRADE" anchor="middle" />
          <Emboss x={940} y={534} size={26} text={`T-${sq.target}`} anchor="end" />
          <Tape key={label.key} x={500} y={136} w={label.w} h={132} rot={rot} seed={label.seed} delay={tapeDelay}>
            <Marker lines={label.lines} seed={label.seed} cap={label.cap} delay={tapeDelay + 0.55} strike={unreadable} onEnd={at => (set.inked = at)} />
          </Tape>
          {done && (
            <Tape key={done.url} x={748} y={250} w={resultW} h={78} rot={-4 + rot / 2} seed={done.url} delay={1.9}>
              <Marker lines={[resultText]} seed={done.url} cap={32} delay={2.45} />
            </Tape>
          )}
        </svg>

        <div className="cas-spec" ref={el => void (set.spec = el)} />
        {done ? (
          <a className="tape-hit" href={done.url} download={done.name} aria-label={`save ${done.name}`} title={`save ${done.name}`} />
        ) : (
          <button type="button" className="tape-hit" onClick={sq.browse} disabled={busy} aria-label={file ? 'load another video' : 'load a video'} />
        )}
      </div>
      <div className="cf cf-bottom" />
      <div className="cf cf-lid" />
      <div className="cf cf-spine">
        <span>squish</span>
        <i />
        <span>T-{sq.target}</span>
      </div>
      <div className="cf cf-left" />
      <div className="cf cf-right" />
      {CORNERS.map(c => (
        <div key={c.key} className="cf cf-corner" style={c.style} />
      ))}
    </div>
  );
}
