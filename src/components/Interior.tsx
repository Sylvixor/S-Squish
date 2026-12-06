import { useEffect, type CSSProperties, type ReactNode, type RefObject } from 'react';

// Parts standing on the floor, placed in em from the middle of the front edge: x to the right, z negative into the deck.
// The floor plate's own units are 10 per em, so a part at (x, z) sits over plate point (500 + 10x, 580 + 10z).
type Place = { x: number; z: number; className: string; children?: ReactNode };

const em = (n: number) => `${n}em`;
const face = (w: number, h: number, left: number, top: number, transform: string): CSSProperties => ({
  width: em(w),
  height: em(h),
  left: em(left),
  top: em(top),
  transform,
});

function Block({ x, z, w, d, h, className, children }: Place & { w: number; d: number; h: number }) {
  return (
    <div className={`part ${className}`} style={{ transform: `translate3d(${em(x)}, 0, ${em(z)})` }}>
      <div className="blk-top" style={face(w, d, -w / 2, -d / 2, `translateY(${em(-h)}) rotateX(90deg)`)}>
        {children}
      </div>
      <div className="blk-front" style={face(w, h, -w / 2, -h, `translateZ(${em(d / 2)})`)} />
      <div className="blk-side" style={face(d, h, -d / 2, -h, `translateX(${em(w / 2)}) rotateY(90deg)`)} />
      <div className="blk-side blk-l" style={face(d, h, -d / 2, -h, `translateX(${em(-w / 2)}) rotateY(-90deg)`)} />
    </div>
  );
}

// A cylinder as a stack of discs: seen from above, their front rims read as one solid side
function Cyl({ x, z, r, h, className, children }: Place & { r: number; h: number }) {
  const n = Math.max(1, Math.round(h / 0.3));
  const disc = (y: number) => face(2 * r, 2 * r, -r, -r, `translateY(${em(-y)}) rotateX(90deg)`);
  return (
    <div className={`part ${className}`} style={{ transform: `translate3d(${em(x)}, 0, ${em(z)})` }}>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="cyl-disc" style={{ ...disc((i / n) * h), '--lift': i / n } as CSSProperties} />
      ))}
      <div className="cyl-top" style={disc(h)}>
        {children}
      </div>
    </div>
  );
}

// Details printed on the tops of the parts are softened like the floor: an SVG blur, baked once (see bake)
const Soft = () => (
  <filter id="part-soft" x="-10%" y="-10%" width="120%" height="120%">
    <feGaussianBlur stdDeviation="2.2" />
  </filter>
);

const Spokes = ({ n, hub = 0.18 }: { n: number; hub?: number }) => (
  <svg viewBox="-50 -50 100 100" className="spokes part-spin" data-bake>
    <g filter="url(#part-soft)">
      <circle r="44" fill="none" stroke="rgba(0,0,0,.45)" strokeWidth="5" />
      {Array.from({ length: n }, (_, i) => (
        <rect key={i} x="-3.5" y="-41" width="7" height="30" rx="2" fill="rgba(0,0,0,.4)" transform={`rotate(${(i * 360) / n})`} />
      ))}
      <circle r={hub * 50} fill="#2a2d33" stroke="#c9ced6" strokeWidth="2" />
      <circle r="3" fill="#0b0c0e" />
    </g>
  </svg>
);

const Teeth = () => (
  <svg viewBox="-50 -50 100 100" className="spokes" data-bake>
    <g filter="url(#part-soft)">
      {[0, 60, 120, 180, 240, 300].map(a => (
        <rect key={a} x="-6" y="-46" width="12" height="20" rx="3" fill="#e6e2d8" transform={`rotate(${a})`} />
      ))}
      <circle r="12" fill="#0b0c0e" />
    </g>
  </svg>
);

// A capacitor's vent score on its can
const Score = () => (
  <svg viewBox="-50 -50 100 100" className="spokes" data-bake>
    <g filter="url(#part-soft)">
      <path d="M0 -30V30M0 0L-26 -15M0 0L26 -15" stroke="rgba(0,0,0,.4)" strokeWidth="4" strokeLinecap="round" />
    </g>
  </svg>
);

const traces = (x0: number, y0: number, rows: number, seed: number) =>
  Array.from({ length: rows }, (_, i) => {
    const y = y0 + i * 22;
    const bend = 40 + ((i * 37 + seed) % 90);
    return <path key={i} d={`M${x0} ${y}H${x0 + bend}l12 12H${x0 + 200}`} />;
  });

const screw = (x: number, y: number) => (
  <g key={`${x},${y}`} transform={`translate(${x} ${y})`}>
    <circle r="7" fill="url(#pole)" />
    <path d="M-4 -4L4 4" stroke="#2a2d33" strokeWidth="2" />
  </g>
);

// The head drum: a real cylinder of lit facets (the upper drum, the head gap, the lower drum with the tape lead
// climbing round it) under a chrome top. The light stays put while it spins, as on the real thing: the top's
// reflections are fixed and only its parts turn (hub screws, head windows, a balance mark), and two video heads
// orbit the side. The scene turns them, and smears the parts into rings at speed, where 30 frames a second would
// strobe.
const DRUM_R = 8;
const FACETS = 24;
// The drum's chrome at an angle round it (0 at the front), lit from the front left: a broad falloff, plus the
// sharp streak a polished cylinder shows
const metal = (deg: number) => {
  const rad = (deg * Math.PI) / 180;
  const lit = 0.16 + 0.34 * Math.max(0, Math.cos(rad + 0.35)) + 0.5 * Math.max(0, Math.cos(rad + 0.56)) ** 16;
  const c = (base: number) => Math.round(base + 190 * lit);
  return `rgb(${c(36)} ${c(39)} ${c(45)})`;
};
function Drum() {
  const w = 2 * DRUM_R * Math.tan(Math.PI / FACETS) + 0.04; // a hair wider, so no seam shows between facets
  const z = DRUM_R * Math.cos(Math.PI / FACETS);
  return (
    <div className="drum3d">
      {Array.from({ length: FACETS }, (_, i) => {
        const a = (i * 360) / FACETS - 180; // 0 faces the front
        const half = 180 / FACETS;
        const style = {
          width: em(w),
          left: em(-w / 2),
          transform: `rotateY(${a}deg) translateZ(${em(z)})`,
          // shaded from one edge's light to the other's, so the facets blend into one smooth cylinder
          backgroundColor: metal(a),
          '--shade': `linear-gradient(90deg, ${metal(a - half)}, ${metal(a + half)})`,
          '--lead': `${(70 + (18 * (a + 180)) / 360).toFixed(1)}%`,
        } as CSSProperties;
        return <div key={i} className="drum-face" style={style} />;
      })}
      <i className="drum-head" />
      <i className="drum-head" />
      <div className="drum-top">
        <div className="drum-spin">
          <svg viewBox="-100 -100 200 200" className="drum-art" data-bake>
            <g filter="url(#part-soft)">
              <circle r="34" fill="#4c5159" />
              <circle r="13" fill="#202328" />
              {[0, 120, 240].map(a => (
                <g key={a} transform={`rotate(${a}) translate(0 -22)`}>
                  <circle r="5" fill="#c3c8cf" stroke="#2c3036" strokeWidth="1.5" />
                  <path d="M-3.2 0H3.2" stroke="#2c3036" strokeWidth="1.6" />
                </g>
              ))}
              <circle cx="42" cy="-42" r="3.5" fill="#2c3036" />
              {/* the head windows, where the heads below look out (the front one at rest) */}
              {[0, 180].map(a => (
                <g key={a} transform={`rotate(${a})`}>
                  <rect x="-8" y="85" width="16" height="11" rx="2" fill="#141619" />
                  <rect x="-2.5" y="88" width="5" height="5" fill="#c28a4e" />
                </g>
              ))}
            </g>
          </svg>
        </div>
        <div className="drum-blur" />
        <div className="drum-gloss" />
      </div>
    </div>
  );
}

// Properties the stylesheet gives the drawings, copied inline: an SVG drawn as an image doesn't see the page's CSS
const INLINE = ['fill', 'fill-opacity', 'stroke', 'stroke-opacity', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'font-family', 'font-size', 'font-weight', 'letter-spacing', 'text-anchor'];

// Safari drops SVG filters inside faces turned 90 degrees in 3D (the floor, the tops of the parts), or draws them
// only at some camera angles, so the softened drawings flicker. Each one is drawn once into a canvas instead,
// where its filter runs flat, and the canvas takes its place. If that fails the drawing stays, unfiltered.
function bake(svg: SVGSVGElement) {
  if (svg.dataset.baked) return; // effects run twice in development
  svg.dataset.baked = '1';
  const box = svg.viewBox.baseVal;
  // drawn at one pixel per CSS pixel, not the screen's two: the upscale softens it further, like smoked acrylic
  const scale = svg.clientWidth / box.width;
  const fail = () => svg.querySelectorAll('[filter]').forEach(g => g.removeAttribute('filter'));
  if (!scale) return fail();
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const from = [svg, ...svg.querySelectorAll('[class]')];
  [copy, ...copy.querySelectorAll('[class]')].forEach((el, i) => {
    const css = getComputedStyle(from[i]);
    for (const p of INLINE) {
      const v = css.getPropertyValue(p);
      if (!v.includes('url(')) (el as SVGElement).style.setProperty(p, v);
    }
  });
  // the gradients, patterns and filters it uses live in the other svg: bring copies along
  const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
  const ids = new Set([...copy.innerHTML.matchAll(/url\(#([\w-]+)\)/g)].map(m => m[1]));
  ids.forEach(id => {
    const def = document.getElementById(id);
    if (def) defs.appendChild(def.cloneNode(true));
  });
  copy.prepend(defs);
  const w = Math.min(4096, Math.round(box.width * scale));
  const h = Math.round((w * box.height) / box.width);
  copy.setAttribute('width', String(w));
  copy.setAttribute('height', String(h));
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d')!.drawImage(img, 0, 0, w, h);
    canvas.setAttribute('class', svg.getAttribute('class') ?? '');
    svg.after(canvas);
    svg.style.display = 'none'; // hidden, not removed: React still owns it
  };
  img.onerror = fail;
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy));
}

// Inside the deck, seen through the glass top: power supply, main board, the head drum and the tape path.
// The scene toggles `threaded` (guide poles pull the tape around the drum) and `running` (lamp on, motors turn).
export default function Interior({ innerRef }: { innerRef: RefObject<HTMLDivElement | null> }) {
  // shortcut: baked once at the size on load; a much bigger window later gets a softer (upscaled) drawing, which the blur hides
  useEffect(() => innerRef.current!.querySelectorAll<SVGSVGElement>('svg[data-bake]').forEach(bake), [innerRef]);
  return (
    <div className="interior" ref={innerRef} aria-hidden="true">
      <div className="inner-back" />
      <div className="inner-floor">
        {/* the plate and everything on it that never moves: drawn here, then baked into a canvas */}
        <svg className="mech" viewBox="0 0 1000 580" data-bake>
          {/* everything that never moves is softened in one group; the belt, tape and poles animate, so they are in the svg below */}
          <g filter="url(#haze)">
            <rect width="1000" height="580" fill="url(#plate)" />
            {/* power supply board, left */}
            <rect x="40" y="120" width="220" height="280" rx="6" fill="#2a2418" />
            <g className="trace psu">{traces(50, 140, 11, 11)}</g>
            {/* main board, right */}
            <rect x="740" y="120" width="220" height="280" rx="6" fill="#0f2a1c" />
            <g className="trace">{traces(750, 140, 11, 47)}</g>
            {[[40, 120], [260, 120], [40, 400], [260, 400], [740, 120], [960, 120], [740, 400], [960, 400]].map(([x, y]) => screw(x, y))}
            {/* vents in front of both boards */}
            <rect x="50" y="430" width="200" height="120" rx="8" fill="url(#perf)" />
            <rect x="750" y="430" width="200" height="120" rx="8" fill="url(#perf)" />
            <g transform="translate(58 362)">
              <rect width="196" height="28" rx="3" fill="#d9a934" />
              <rect x="3" y="3" width="190" height="22" rx="2" fill="none" stroke="#111" strokeWidth="1.2" />
              <path d="M12 21L21 7L30 21Z" fill="none" stroke="#111" strokeWidth="2.2" strokeLinejoin="round" />
              {/* textLength keeps the words on the sticker whatever font the system picks */}
              <text x="38" y="18.5" textLength="148" lengthAdjust="spacingAndGlyphs" className="mech-sticker">
                CAUTION · HIGH VOLTAGE
              </text>
            </g>
            <g transform="translate(790 362)">
              <circle r="17" fill="#e9e4d6" stroke="#3f8f5a" strokeWidth="3" />
              <text y="-1" className="mech-qc">
                QC
              </text>
              <text y="9" className="mech-qc small">
                PASSED
              </text>
            </g>
            <path d="M645 192H748" stroke="url(#ribbon)" strokeWidth="24" />
            {/* a second ribbon along the back, well behind the flywheel and the drum: up off the power supply,
                across, and down onto the main board, folded flat at the corners */}
            <path d="M150 50V128M850 50V128" stroke="url(#ribbon-v)" strokeWidth="20" />
            <path d="M140 60H860" stroke="url(#ribbon)" strokeWidth="20" />
            <rect x="136" y="118" width="28" height="16" rx="2" fill="#e6e2d8" />
            <rect x="836" y="118" width="28" height="16" rx="2" fill="#e6e2d8" />
            <rect x="738" y="178" width="18" height="28" rx="2" fill="#e6e2d8" />
            {/* cassette bay, under the cassette once it is in */}
            <rect x="290" y="323" width="420" height="231" rx="10" fill="#111317" stroke="#2a2e35" strokeWidth="2" />
            <text x="500" y="430" className="mech-print bay">
              ▲ INSERT
            </text>
          </g>
          <g transform="translate(200 0)">
            <g filter="url(#haze)">
              {/* rails the guide poles run along */}
              <path d="M190 336 C198 300 200 280 205 252" stroke="#07080a" strokeWidth="14" strokeLinecap="round" fill="none" />
              <path d="M410 336 C402 300 400 280 395 252" stroke="#07080a" strokeWidth="14" strokeLinecap="round" fill="none" />
              {/* drum base and its shadow */}
              <circle cx="300" cy="236" r="98" fill="#07080a" />
              <circle cx="300" cy="230" r="90" fill="#2a2e35" />
              {[0, 90, 180, 270].map(a => (
                <circle key={a} cx={300 + 94 * Math.cos((a * Math.PI) / 180 + 0.8)} cy={230 + 94 * Math.sin((a * Math.PI) / 180 + 0.8)} r="4" fill="#5a606a" />
              ))}
              {/* heads beside the drum */}
              <rect x="150" y="270" width="22" height="30" rx="3" fill="#3a3f47" />
              <rect x="440" y="276" width="20" height="26" rx="3" fill="#3a3f47" />
              <text x="40" y="560" className="mech-print">
                VR-20 · DIRECT DRIVE · 4 HEAD
              </text>
            </g>
          </g>
        </svg>
        {/* the moving parts, live; its defs serve the baked drawings too */}
        <svg className="mech" viewBox="0 0 1000 580">
          <defs>
            <Soft />
            {/* Seen through the smoked lid: soft and a little muted. An SVG filter, baked once with the plate,
                where a CSS filter on this 3D face would be redrawn every frame (and Safari can't keep up) */}
            <filter id="haze" x="-1%" y="-1%" width="102%" height="102%" colorInterpolationFilters="sRGB">
              <feGaussianBlur stdDeviation="2.6" />
              <feColorMatrix type="saturate" values="0.75" />
              <feComponentTransfer>
                <feFuncR type="linear" slope="0.95" />
                <feFuncG type="linear" slope="0.95" />
                <feFuncB type="linear" slope="0.95" />
              </feComponentTransfer>
            </filter>
            <linearGradient id="plate" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#15181d" />
              <stop offset="1" stopColor="#1f232a" />
            </linearGradient>
            <radialGradient id="pole" cx=".35" cy=".35">
              <stop offset="0" stopColor="#fff" />
              <stop offset=".5" stopColor="#a9afb8" />
              <stop offset="1" stopColor="#4a4f57" />
            </radialGradient>
            <pattern id="perf" width="12" height="12" patternUnits="userSpaceOnUse">
              <circle cx="6" cy="6" r="3" fill="#07080a" />
            </pattern>
            <pattern id="ribbon" width="10" height="3" patternUnits="userSpaceOnUse">
              <rect width="10" height="3" fill="#9a9ea6" />
              <rect width="10" height="1" fill="#6b6f77" />
            </pattern>
            <pattern id="ribbon-v" width="3" height="10" patternUnits="userSpaceOnUse">
              <rect width="3" height="10" fill="#9a9ea6" />
              <rect width="1" height="10" fill="#6b6f77" />
            </pattern>
          </defs>
          {/* belt from the motor pulley to the flywheel */}
          <path className="belt" pathLength={1} d="M268 180L299 290A11 11 0 0 0 321 290L352 180A42 42 0 0 0 268 180Z" />
          <g transform="translate(200 0)">
            {/* the tape, pulled out of the cassette and wrapped round the drum */}
            <path className="tape-path" pathLength={1} d="M150 330L205 255L224 222A80 80 0 0 1 376 222L395 255L470 300L452 330" />
            <circle cx="470" cy="300" r="7" fill="url(#pole)" />
            <g className="pinch">
              <circle cx="500" cy="318" r="14" fill="#0b0b0c" stroke="#2c2f35" strokeWidth="3" />
            </g>
            <g className="pole p1">
              <circle cx="190" cy="336" r="11" fill="url(#pole)" />
            </g>
            <g className="pole p2">
              <circle cx="410" cy="336" r="11" fill="url(#pole)" />
            </g>
          </g>
        </svg>
        <div className="inner-light" />
      </div>
      <div className="parts">
        {/* power supply: transformer, heatsink, smoothing capacitors */}
        <Block className="wide transformer" x={-39} z={-38} w={8} d={6.5} h={6} />
        <Block className="wide fin" x={-31.5} z={-38} w={0.9} d={8} h={4.6} />
        {[0, 1, 2, 3, 4].map(i => (
          <Block key={i} className="wide fin" x={-30.2 + i * 1.1} z={-38} w={0.3} d={7} h={4} />
        ))}
        <Cyl className="wide cap-big" x={-42} z={-26} r={2.1} h={5}>
          <Score />
        </Cyl>
        <Cyl className="wide cap-big" x={-36.6} z={-26} r={2.1} h={5}>
          <Score />
        </Cyl>
        <Cyl className="wide cap-sm" x={-31.4} z={-25.5} r={1} h={2.4} />
        {/* main board: processor, memory, crystal, caps and a status LED */}
        <Block className="wide chip" x={30} z={-40} w={6} d={6} h={0.6}>
          <span className="chip-print">SQ-20</span>
        </Block>
        <Block className="wide chip" x={39.5} z={-42} w={4.4} d={2.2} h={0.5} />
        <Block className="wide chip" x={39.5} z={-37.5} w={4.4} d={2.2} h={0.5} />
        <Block className="wide xtal" x={30} z={-33} w={2.4} d={0.9} h={0.8} />
        <Cyl className="wide cap-sm" x={42.5} z={-31} r={0.8} h={1.8} />
        <Cyl className="wide cap-sm" x={44.2} z={-34} r={0.8} h={1.8} />
        <Cyl className="wide cap-sm" x={36} z={-32} r={0.8} h={1.8} />
        <Cyl className="wide board-led" x={44} z={-22} r={0.45} h={0.7} />
        {/* capstan drive: flywheel and motor */}
        <Cyl className="fly" x={-19} z={-40} r={4.2} h={1.1}>
          <Spokes n={5} />
        </Cyl>
        <Cyl className="motor" x={-19} z={-29} r={1.1} h={2.2}>
          <Spokes n={3} hub={0.4} />
        </Cyl>
        {/* reel spindles and locating pins in the cassette bay, low enough to sit under the cassette */}
        <Cyl className="spindle" x={-7.1} z={-10.2} r={1.4} h={0.35}>
          <Teeth />
        </Cyl>
        <Cyl className="spindle" x={7.1} z={-10.2} r={1.4} h={0.35}>
          <Teeth />
        </Cyl>
        {[-18, 18].flatMap(x =>
          [-4, -22].map(z => <Cyl key={`${x},${z}`} className="pin" x={x} z={z} r={0.4} h={0.4} />),
        )}
      </div>
      <Drum />
    </div>
  );
}
