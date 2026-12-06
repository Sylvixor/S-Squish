import type { ReactNode } from 'react';
import { presets, steps } from '../config';
import { sound } from '../sound';
import type { Squish } from '../useSquish';
import Display from './Display';
import JogDial from './JogDial';

type Props = { sq: Squish; boot: boolean; supported: boolean | null; soundOn: boolean; onSound: () => void };

type KeyProps = {
  label: string; // printed on the panel under the key
  children: ReactNode; // what is on the key itself
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  led?: boolean | 'red';
  kind?: string;
  name?: string; // accessible name, when the panel label isn't enough
};

function Key({ label, children, onClick, pressed, disabled, led, kind = '', name }: KeyProps) {
  return (
    <div className="key-wrap">
      {led !== undefined && <span className={`led ${led === 'red' ? 'red on' : led ? 'on' : ''}`} />}
      <button
        type="button"
        className={`key ${kind}`}
        aria-pressed={pressed}
        aria-label={name ?? label}
        disabled={disabled}
        onClick={() => (sound.key(), onClick())}
      >
        {/* a real keycap: the face stands off the panel on four sides, and sinks when pressed */}
        <span className="key-side t" />
        <span className="key-side l" />
        <span className="key-side r" />
        <span className="key-side b" />
        <span className="key-cap">{children}</span>
      </button>
      <span className="key-label">{label}</span>
    </div>
  );
}

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 20 20" className="glyph" aria-hidden="true">
    <path d={d} fill="currentColor" />
  </svg>
);

// The front panel: black acrylic with the slot on top, a brushed-metal control strip below.
// The slot is a real hole in the panel (cut out with a mask); the flap behind it belongs to the scene.
export default function Deck({ sq, boot, supported, soundOn, onSound }: Props) {
  const { state, target, setTarget, est } = sq;
  const working = state.kind === 'working';
  const canRec = !!sq.picked && !!est && !working && supported !== false;
  const index = Math.max(0, steps.findIndex(s => s >= target));

  return (
    <section className="front" aria-label="tape deck">
      <div className="front-top">
        <div className="front-face">
          <div className="sheen" data-sheen="front" />
        </div>
        <div className="brand">
          <span className="logo">
            squish
            <span className="stripes" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          </span>
          <span className="model">Video cassette recorder</span>
        </div>
        <div className={`slot-hole ${sq.dragging && !working ? 'drag' : ''}`} />
        <p className="print">VR-20 · direct drive · 4 head hi-fi stereo</p>
        <div className="power">
          <button type="button" role="switch" aria-checked={soundOn} aria-label="sound effects" className="switch" onClick={onSound}>
            <span className="track">
              {/* a cap like the keys': a face standing off the panel on four sides */}
              <span className="knob">
                <span className="key-side t" />
                <span className="key-side l" />
                <span className="key-side r" />
                <span className="key-side b" />
                <span className="knob-cap" />
              </span>
            </span>
            <span className="switch-label">FX</span>
          </button>
          <div className="power-led">
            <span className={boot ? 'led green' : 'led green on'} />
            <span>Power</span>
          </div>
        </div>
      </div>

      <div className="trim" />

      <div className="front-bottom">
        <Display sq={sq} boot={boot} supported={supported} />

        <div className="group speeds" role="group" aria-label="target size">
          {presets.map(p => (
            <Key
              key={p.mb}
              label={`${p.mb} MB`}
              name={p.note ? `${p.mb} MB, ${p.note}` : `${p.mb} MB`}
              pressed={target === p.mb}
              led={target === p.mb}
              disabled={working}
              onClick={() => setTarget(p.mb)}
            >
              {p.speed}
            </Key>
          ))}
        </div>

        <JogDial
          index={index}
          count={steps.length}
          valueText={`${target} MB`}
          disabled={working}
          onStep={dir => setTarget(steps[Math.max(0, Math.min(steps.length - 1, index + dir))])}
        />

        <div className="group transport">
          <Key label="Stop" name="stop recording" disabled={!working} onClick={sq.cancel} kind="silver">
            <Icon d="M4.5 4.5h11v11h-11z" />
          </Key>
          <Key label="Rec" name="record: compress the video" disabled={!canRec} onClick={sq.start} kind="rec" led={working ? 'red' : false}>
            <Icon d="M10 3.5a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13z" />
          </Key>
        </div>
      </div>
    </section>
  );
}
