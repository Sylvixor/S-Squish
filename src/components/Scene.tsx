import { useEffect, useRef } from 'react';
import { MB } from '../config';
import { reducedMotion } from '../motion';
import { sound } from '../sound';
import { Spring } from '../spring';
import type { Squish } from '../useSquish';
import { overall } from '../useSquish';
import Cassette, { FULL, HUB, packRadius, type CassetteParts } from './Cassette';
import Deck from './Deck';
import Interior from './Interior';

type Props = { sq: Squish; boot: boolean; hold: boolean; supported: boolean | null; soundOn: boolean; onSound: () => void };

// Where the cassette is in its journey. Recording: align (tip flat, settle at the slot mouth) → push
// (glide in) → in. Stopping: unthread → pop (spring back to the mouth) → rise (lift and stand up) → out.
type Mode = 'out' | 'align' | 'push' | 'in' | 'unthread' | 'pop' | 'rise';

// The whole journey is one number: 0 floating above the deck, MOUTH lying at the slot, 1 inside.
// Each move sends that number somewhere with its own spring: [target, stiffness, damping].
const MOUTH = 0.55;
const MOVE: Record<Mode, [number, number, number]> = {
  out: [0, 40, 12.6],
  align: [MOUTH, 30, 11],
  push: [1, 20, 9],
  in: [1, 80, 18],
  unthread: [1, 80, 18],
  pop: [MOUTH, 140, 15],
  rise: [0, 36, 9.6],
};

const BASE_TILT = -20; // the camera looks down on the deck by this much
const TILT: Partial<Record<Mode, number>> = {
  align: 0, // drops level, eye to eye with the slot, while the tape goes in or out
  push: 0,
  pop: 0,
  rise: -12,
  in: -27, // leans in to watch the mechanism through the glass
  unthread: 0, // and drops level before the tape comes back out
};

// Smooth curve through keyframes without overshoot (monotone cubic), so the path never bulges into the deck
function curve(xs: number[], ys: number[], x: number) {
  const n = xs.length;
  x = Math.min(xs[n - 1], Math.max(xs[0], x));
  const d = xs.slice(1).map((_, k) => (ys[k + 1] - ys[k]) / (xs[k + 1] - xs[k]));
  const m = ys.map((_, k) => (k === 0 ? d[0] : k === n - 1 ? d[n - 2] : d[k - 1] * d[k] <= 0 ? 0 : (d[k - 1] + d[k]) / 2));
  for (let k = 0; k < n - 1; k++) {
    if (d[k] === 0) m[k] = m[k + 1] = 0;
    else {
      const a = m[k] / d[k];
      const b = m[k + 1] / d[k];
      const h = a * a + b * b;
      if (h > 9) (m[k] *= 3 / Math.sqrt(h)), (m[k + 1] *= 3 / Math.sqrt(h));
    }
  }
  let k = 0;
  while (k < n - 2 && x > xs[k + 1]) k++;
  const w = xs[k + 1] - xs[k];
  const t = (x - xs[k]) / w;
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * ys[k] + (t3 - 2 * t2 + t) * w * m[k] + (-2 * t3 + 3 * t2) * ys[k + 1] + (t3 - t2) * w * m[k + 1];
}

// Where the grain tile sits on each of its jumps (12 a second), so it moves without being redrawn
const GRAIN = [[0, 0], [-61, 37], [43, -88], [-97, -23], [78, 64], [-29, 101]];

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// The 3D room: the deck as a solid box with a glass top, the cassette, and the shelf they stand on.
// One animation loop moves everything with springs; React only renders the parts.
export default function Scene({ sq, boot, hold, supported, soundOn, onSound }: Props) {
  const scene = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const deck = useRef<HTMLDivElement>(null);
  const underWorld = useRef<HTMLDivElement>(null);
  const underDeck = useRef<HTMLDivElement>(null);
  const interior = useRef<HTMLDivElement>(null);
  const parts = useRef<CassetteParts>({ root: null, hubs: [], packs: [], spec: null, inked: 0 });
  const hover = useRef({ tape: false, slot: false });
  const latest = useRef({ sq, boot, hold });
  latest.current = { sq, boot, hold };

  useEffect(() => {
    const box = deck.current!;
    const under = underDeck.current!;
    const inside = interior.current!;
    const flap = box.querySelector<HTMLElement>('.flap3d')!;
    const drum = inside.querySelector<HTMLElement>('.drum-spin')!;
    const drumBlur = inside.querySelector<HTMLElement>('.drum-blur')!;
    const heads = [...inside.querySelectorAll<HTMLElement>('.drum-head')];
    const shadow = under.querySelector<HTMLElement>('.cas-shadow')!;
    const sheens = [...box.querySelectorAll<HTMLElement>('[data-sheen]')];
    const spine = box.querySelector<HTMLElement>('.cf-spine')!;
    // the screen finish (Post) moves in the scene's own frames: on a clock of their own the band and grain
    // made the browser composite twice as many frames as the scene draws
    const band = document.querySelector<HTMLElement>('.post-band');
    const grain = document.querySelector<HTMLElement>('.post-grain');

    // Geometry in em, read from the stylesheet so desktop and phone layouts both work
    const geo = { front: 28, depth: 56, cw: 42, ch: 23.1, ct: 4.4, slotY: 3.2, slotH: 6, eye: 52 };
    const measure = () => {
      const css = getComputedStyle(box);
      const em = parseFloat(css.fontSize);
      const num = (name: string) => parseFloat(css.getPropertyValue(name));
      Object.assign(geo, {
        front: box.offsetHeight / em,
        depth: num('--depth'),
        cw: num('--cw'),
        ch: num('--ch'),
        ct: num('--ct'),
        slotY: num('--slot-y'),
        slotH: num('--slot-h'),
      });
      // the scene underneath holds only absolutely placed faces, so it takes its height from the deck
      under.style.height = `${box.offsetHeight}px`;
      // the slot's height in the scene, as a percentage: where the eye goes for the transfer
      geo.eye = ((box.offsetTop + (geo.slotY + geo.slotH / 2) * em) / scene.current!.offsetHeight) * 100;
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(box);

    // The path, as keyframes along the journey: floating upright → flat, hovering in front of the slot →
    // lowered to the slot mouth → inside. Built so no edge of the cassette ever crosses the front panel.
    const STOPS = [0, 0.4, MOUTH, 1];
    const path = (s: number) => {
      const rest = geo.slotY + geo.slotH / 2 + 0.3; // centred in the slot, clear of its floor
      const half = geo.ch / 2;
      return {
        y: curve(STOPS, [-half - 9, rest - 8, rest, rest], s),
        z: curve(STOPS, [7, half + 3, half + 0.8, -half - 2.6], s),
        rx: curve(STOPS, [14, 90, 90, 90], s),
      };
    };

    const intro = latest.current.boot;
    const wx = new Spring(intro ? -42 : BASE_TILT, 22, 9.4);
    const wy = new Spring(intro ? -34 : 0, 12, 7);
    const journey = new Spring(0);
    // The eye drops to the height of the slot while the tape goes in or out, so the tape's near edge lines
    // up with the opening instead of looking like it passes below the lip (perspective pushes near things down)
    const eye = new Spring(0, 22, 9.4);
    // Extra motion on top of the path while floating: the drop-in on load and the toss for a new tape
    const drop = new Spring(intro ? -75 : 0, 38, 8.5);
    const kick = { z: new Spring(0, 60, 9), rx: new Spring(0, 60, 9), ry: new Spring(0, 60, 9), rz: new Spring(intro ? 14 : 0, 30, 6) };
    kick.rz.target = 0;
    const sway = { rx: new Spring(0, 30, 9), ry: new Spring(0, 30, 9), z: new Spring(0, 60, 12), y: new Spring(0, 60, 12) };
    const flapAngle = new Spring(0, 240, 15);
    const jolt = new Spring(0, 400, 14);
    const packs = [new Spring(1, 14, 7.5), new Spring(0, 14, 7.5)];
    const reelSpeed = [new Spring(0, 5, 4.5), new Spring(0, 5, 4.5)];
    const reelAngle = [0, 0];
    const drumSpeed = new Spring(0, 1.2, 2.2);
    let drumAngle = 35; // at rest a head sits a little left of the front

    let mode: Mode = 'out';
    let since = performance.now();
    let threaded = false;
    let motor = false;
    let fileKey = '';
    // Where the cursor is, and the lean it asks for. The lean holds still while the cursor is over the
    // controls, so keys never slide out from under it.
    const pointer = { x: 0, y: 0, at: -1e9 };

    const setMode = (next: Mode, now: number) => {
      const was = mode;
      mode = next;
      since = now;
      [journey.target, journey.k, journey.c] = MOVE[next];
      if (next === 'push') sound.slide(1.1);
      if (next === 'in' && was === 'push') {
        sound.clunk();
        jolt.v += 9;
      }
      if (next === 'unthread') {
        inside.classList.remove('threaded', 'running');
        if (threaded) sound.whirr(0.7);
        if (motor) sound.motor(false);
        threaded = motor = false;
      }
      if (next === 'pop') {
        sound.clunk();
        sound.slide(0.45);
        jolt.v -= 6;
        reelSpeed.forEach(s => (s.v += 1400));
      }
      if (next === 'rise' && was === 'pop' && latest.current.sq.state.kind === 'done') setTimeout(sound.done, 650);
    };

    const onPointer = (e: PointerEvent) => {
      pointer.at = performance.now();
      if (e.target instanceof Element && e.target.closest('.front-bottom, .power')) return;
      pointer.x = (e.clientX / innerWidth - 0.5) * 2;
      pointer.y = (e.clientY / innerHeight - 0.5) * 2;
    };
    window.addEventListener('pointermove', onPointer);

    // Style writes go through here and are skipped when the value hasn't changed: a resting part (the drum,
    // the reels, the flap, the shadow) then costs no style or compositing work at all
    const written = new Map<HTMLElement, Partial<Record<'transform' | 'opacity' | 'perspectiveOrigin', string>>>();
    const put = (el: HTMLElement, prop: 'transform' | 'opacity' | 'perspectiveOrigin', value: string) => {
      const was = written.get(el) ?? {};
      if (was[prop] === value) return;
      was[prop] = value;
      written.set(el, was);
      el.style[prop] = value;
    };
    // Touch screens have no cursor to lean with, so the view always drifts on its own there
    const touch = matchMedia('(hover: none)');

    let raf = 0;
    let last = performance.now();
    let fast = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const gap = now - last;
      if (latest.current.boot) fast = now + 1200;
      // A steady, cinematic 30 frames a second: every frame redraws the whole 3D scene, and half as many
      // keeps a laptop GPU free, so clicks and hovers still answer at once (the 3ms slack absorbs vsync jitter).
      // The intro and the cassette's drop after it run at the full rate: they are the fastest moves, and 30 frames
      // judder there.
      if (gap < 1000 / 30 - 3 && now > fast) return;
      // held: the intro's first pose is drawn but nothing moves yet
      const dt = latest.current.hold ? 0 : Math.min(0.05, gap / 1000);
      last = now;
      const t = now / 1000;
      const { sq: squish, boot: booting } = latest.current;
      const { state } = squish;
      const recording = state.kind === 'working';
      const still = reducedMotion;
      const idle = now - pointer.at > 5000 || touch.matches;
      const step = (s: Spring) => (still ? s.snap() : s.step(dt));

      // --- screen finish: the tracking band rolls down the picture every 9 seconds, the grain jumps
      if (band && grain && !still && !latest.current.hold) {
        put(band, 'transform', `translateY(${(((t / 9) % 1) * 720).toFixed(1)}%)`);
        const [gx, gy] = GRAIN[Math.floor(t * 12) % 6];
        put(grain, 'transform', `translate(${gx}px, ${gy}px)`);
      }

      // --- camera: leans with the cursor, drifts on its own when nobody is moving it, and follows the tape
      wx.target = TILT[mode] ?? BASE_TILT + (idle ? Math.sin(t * 0.21) * 1.5 : pointer.y * -3);
      const transit = mode === 'align' || mode === 'push' || mode === 'pop' || mode === 'unthread';
      wy.target = transit ? 0 : idle ? Math.sin(t * 0.29) * (innerWidth < 768 ? 4 : 8) : pointer.x * 7;
      step(wx);
      step(wy);
      const view = `rotateX(${wx.x.toFixed(3)}deg) rotateY(${wy.x.toFixed(3)}deg)`;
      put(world.current!, 'transform', view);
      put(underWorld.current!, 'transform', view);
      eye.target = transit ? 1 : 0;
      step(eye);
      put(scene.current!, 'perspectiveOrigin', `50% ${(30 + eye.x * (geo.eye - 30)).toFixed(2)}%`);

      // --- a new tape: a little toss as the label goes on
      const file = state.kind === 'probing' || state.kind === 'error' ? state.file : 'picked' in state ? state.picked.file : null;
      const key = file ? `${file.name}:${file.size}:${file.lastModified}` : '';
      if (key !== fileKey) {
        if (key && (mode === 'out' || mode === 'rise') && !still) {
          kick.ry.v += 380;
          kick.rx.v -= 90;
          kick.z.v += 26;
        }
        fileKey = key;
      }

      // --- the cassette's journey
      const s = journey.x;
      const settled = (to: number, eps: number) => Math.abs(s - to) < eps && Math.abs(journey.v) < 0.15;
      switch (mode) {
        case 'out':
          // the job is already running; the tape waits for the marker to finish its label
          if (recording && now >= parts.current.inked) setMode('align', now);
          break;
        case 'align':
          if (!recording) setMode('rise', now);
          // no stop at the mouth: it flows straight on into the slot, carrying its speed
          else if (s > MOUTH - 0.03 || now - since > 1800) setMode('push', now);
          break;
        case 'push':
          if (!recording) setMode('pop', now);
          else if (s > 0.985 || now - since > 2600) setMode('in', now);
          break;
        case 'in':
          if (!recording) setMode('unthread', now);
          else {
            if (!threaded && now - since > 300) {
              threaded = true;
              inside.classList.add('threaded');
              sound.whirr(0.9);
            }
            if (!motor && now - since > 1300) {
              motor = true;
              inside.classList.add('running');
              sound.motor(true);
            }
            // A job that finished early shows its outcome once the flap has shut behind the tape and the
            // mechanism has run for a moment, so the tape never turns back halfway or bounces straight out
            if (state.kind === 'working' && state.finished && (still || (now - since > 2000 && flapAngle.x < 1))) squish.release();
          }
          break;
        case 'unthread':
          if (recording) setMode('in', now);
          // the flap swings open first; the cassette only leaves once it is out of the way
          else if (now - since > 900 && flapAngle.x > 70) setMode('pop', now);
          break;
        case 'pop':
          if (recording) setMode('align', now);
          else if (now - since > 380) setMode('rise', now);
          break;
        case 'rise':
          if (recording) setMode('align', now);
          else if (settled(0, 0.03)) setMode('out', now);
          break;
      }
      step(journey);

      // --- pose: the point on the path, plus floating motion that fades out as the tape leaves the air
      const p = { x: 0, ry: 0, rz: 0, ...path(journey.x) };
      const air = still ? 1 : 1 - smooth(0, 0.3, journey.x);
      const busy = state.kind === 'working';
      drop.target = booting ? -75 : 0; // waits up out of sight until the deck has powered up
      if (booting) (kick.rz.x = 14), (kick.rz.v = 0); // starts tilted, rights itself as it drops in
      sway.ry.target = idle ? 0 : pointer.x * 9;
      sway.rx.target = (idle ? 0 : pointer.y * 5) - (hover.current.tape && !busy ? 5 : 0) - (squish.dragging ? 8 : 0);
      sway.z.target = (hover.current.tape && !busy ? 2.6 : 0) + (squish.dragging ? 3 : 0);
      sway.y.target = hover.current.tape && !busy ? -0.6 : 0;
      [drop, kick.z, kick.rx, kick.ry, kick.rz, sway.rx, sway.ry, sway.z, sway.y].forEach(step);
      const bob = still ? 0 : 1;
      p.y += air * (drop.x + sway.y.x + bob * Math.sin(t * 1.25) * 0.4);
      p.z += air * (kick.z.x + sway.z.x);
      p.rx += air * (kick.rx.x + sway.rx.x);
      p.ry += air * (kick.ry.x + sway.ry.x + bob * Math.sin(t * 0.57) * 3);
      p.rz += air * (kick.rz.x + bob * Math.sin(t * 0.83) * 0.9);

      step(jolt);
      jolt.target = 0;
      const shake = `translateY(${(jolt.x * 0.02).toFixed(4)}em)`;
      put(box, 'transform', shake);
      put(under, 'transform', shake);
      put(parts.current.root!, 'transform', `translate3d(${p.x.toFixed(3)}em, ${p.y.toFixed(3)}em, ${p.z.toFixed(3)}em) rotateX(${p.rx.toFixed(2)}deg) rotateY(${p.ry.toFixed(2)}deg) rotateZ(${p.rz.toFixed(2)}deg)`);

      // The spine only shows once it turns toward the camera: seen edge-on it would flicker as a bright line
      put(spine, 'opacity', smooth(45, 75, p.rx).toFixed(3));

      // --- the flap: pushed open by the cassette, peeks open on hover, snaps shut behind it
      const tip = Math.sin((p.rx * Math.PI) / 180);
      const lead = p.z - (geo.ch / 2) * tip;
      const tail = p.z + (geo.ch / 2) * tip;
      const passing = lead < 1.2 && tail > -0.8 && journey.x > 0.45;
      // On the way out the deck opens the flap ahead of the cassette, as the tape finishes unthreading
      const opening = (mode === 'unthread' && now - since > 450) || mode === 'pop';
      flapAngle.target = passing || opening ? 86 : mode === 'out' && (hover.current.slot || squish.dragging) ? 26 : 0;
      step(flapAngle);
      // The flap can't swing out through the panel: it slaps shut against its stop and bounces back a little
      if (flapAngle.x < 0) (flapAngle.x = 0), (flapAngle.v *= -0.3);
      put(flap, 'transform', `translateZ(-0.7em) rotateX(${(-flapAngle.x).toFixed(2)}deg)`);

      // --- tape packs: tape moves from left to right while recording, squeezed by the compression
      const picked = squish.picked;
      const ratio = picked ? Math.min(squish.target * MB, picked.file.size) / picked.file.size : 1;
      let left = 1;
      let right = 0;
      if (state.kind === 'working') {
        const f = overall(state.stage, state.fraction);
        left = 1 - f;
        right = f * ratio;
      } else if (state.kind === 'done') {
        left = 0;
        right = state.result.size / state.picked.file.size;
      }
      const before = packs[0].x;
      packs[0].target = left;
      packs[1].target = right;
      packs.forEach(step);
      const flow = dt > 0 ? (before - packs[0].x) / dt : 0; // tape leaving the left reel, per second
      packs.forEach((pack, i) => {
        const r = packRadius(pack.x);
        const play = motor ? 260 * (HUB / r) : hover.current.tape && mode === 'out' ? 30 : 0;
        reelSpeed[i].target = play;
        step(reelSpeed[i]);
        reelAngle[i] = (reelAngle[i] + (reelSpeed[i].x + flow * 900 * (HUB / r)) * dt) % 360;
        put(parts.current.packs[i]!, 'transform', `translate(-50%, -50%) scale(${(r / FULL).toFixed(4)})`);
        put(parts.current.hubs[i]!, 'transform', `translate(-50%, -50%) rotate(${reelAngle[i].toFixed(2)}deg)`);
      });

      // --- head drum spins up slowly and coasts down
      drumSpeed.target = motor ? 1500 : 0;
      step(drumSpeed);
      drumAngle = (drumAngle + drumSpeed.x * dt) % 360;
      put(drum, 'transform', `rotate(${drumAngle.toFixed(2)}deg)`);
      // Past a turn or so a second the parts smear into rings, as they would to the eye: drawn sharp at 30 frames
      // a second they would strobe. The heads go round the side the same way the top turns.
      const blur = smooth(200, 520, Math.abs(drumSpeed.x));
      put(drum, 'opacity', (1 - 0.8 * blur).toFixed(3));
      put(drumBlur, 'opacity', blur.toFixed(3));
      heads.forEach((head, i) => {
        put(head, 'transform', `rotateY(${(-drumAngle - i * 180).toFixed(2)}deg) translateZ(8.06em)`);
        put(head, 'opacity', (1 - blur).toFixed(3));
      });

      // --- reflections slide across the gloss as the view turns
      for (const el of sheens) put(el, 'transform', `translateX(${(-wy.x * 2.2).toFixed(2)}%) translateY(${((wx.x - BASE_TILT) * 3).toFixed(2)}%)`);
      put(parts.current.spec!, 'transform', `translateX(${(-(p.ry + wy.x) * 1.6).toFixed(2)}%)`);

      // --- the cassette's shadow on the shelf, softer and wider the higher it is
      const lowest = p.y + (geo.ch / 2) * Math.abs(Math.cos((p.rx * Math.PI) / 180)) + (geo.ct / 2) * Math.abs(tip);
      const height = Math.max(0, geo.front - lowest);
      const spread = 1 + height * 0.012;
      put(shadow, 'transform', `translate(${p.x.toFixed(2)}em, ${(p.z + geo.depth / 2).toFixed(2)}em) scale(${spread.toFixed(3)}, ${((0.25 + 0.75 * Math.abs(tip)) * spread).toFixed(3)})`);
      put(shadow, 'opacity', (p.z > 1 ? Math.max(0, 0.8 - height * 0.011) : 0).toFixed(3));
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      resize.disconnect();
      window.removeEventListener('pointermove', onPointer);
      sound.motor(false);
    };
  }, []);

  const working = sq.state.kind === 'working';
  return (
    <div className="scene" ref={scene}>
      {/* Everything inside the box (and the shelf, side walls and slot tunnel) is a 3D scene of its own, seen by the same camera
          and drawn first; the glass, front panel and cassette are drawn over it. Safari sorts the faces of one 3D
          scene by their centres rather than by what is really in front, so with the insides in the same scene as
          the glass, parts popped out in front of it at some angles. Nothing inside can ever be in front of the
          glass or the panel, so drawing it underneath is always right. */}
      <div className="world" ref={underWorld}>
        <div className="deck3d" ref={underDeck}>
          <div className="floor" aria-hidden="true">
            <div className="deck-shadow" />
            <div className="cas-shadow" />
          </div>
          <div className="box-face box-left" aria-hidden="true" />
          <div className="box-face box-right" aria-hidden="true" />
          {/* the slot's tunnel walls: the flap swings between them, so the insides never show past its ends. They sit
              behind the panel, so they belong down here too: in the panel's scene, Chrome without a GPU split the
              panel along their planes and lost half of it at most camera angles */}
          <i className="throat left" aria-hidden="true" />
          <i className="throat right" aria-hidden="true" />
          <Interior innerRef={interior} />
        </div>
      </div>
      <div className="world" ref={world}>
        <div className="deck3d" ref={deck}>
          <div className="box-face box-top" aria-hidden="true">
            <div className="lid-glass">
              <div className="sheen" data-sheen="glass" />
            </div>
          </div>
          <button
            type="button"
            className="flap3d"
            onClick={sq.browse}
            disabled={working || supported === false}
            aria-label="load a video"
            onPointerEnter={() => (hover.current.slot = true)}
            onPointerLeave={() => (hover.current.slot = false)}
          >
            {/* the flap is a slab: its lower edge and ends show as it swings in */}
            <i className="flap-edge bottom" />
            <i className="flap-edge left" />
            <i className="flap-edge right" />
            <span>squish · HQ</span>
          </button>
          <Deck sq={sq} boot={boot} supported={supported} soundOn={soundOn} onSound={onSound} />
          <Cassette sq={sq} supported={supported} boot={boot} parts={parts} onHover={on => (hover.current.tape = on)} />
        </div>
      </div>
    </div>
  );
}
