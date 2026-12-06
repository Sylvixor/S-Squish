// Seven-segment digits in SVG. Every segment is always drawn: unlit ones stay as faint ghosts,
// the way a real display looks up close.

const T = 9; // segment thickness
const G = 1.6; // gap at the joints
const horizontal = (y: number, x1 = 5 + G, x2 = 45 - G) =>
  `${x1},${y} ${x1 + T / 2},${y - T / 2} ${x2 - T / 2},${y - T / 2} ${x2},${y} ${x2 - T / 2},${y + T / 2} ${x1 + T / 2},${y + T / 2}`;
const vertical = (x: number, y1: number, y2: number) =>
  `${x},${y1} ${x + T / 2},${y1 + T / 2} ${x + T / 2},${y2 - T / 2} ${x},${y2} ${x - T / 2},${y2 - T / 2} ${x - T / 2},${y1 + T / 2}`;

const SEGMENTS: [string, string][] = [
  ['a', horizontal(5)],
  ['b', vertical(45, 5 + G, 45 - G)],
  ['c', vertical(45, 45 + G, 85 - G)],
  ['d', horizontal(85)],
  ['e', vertical(5, 45 + G, 85 - G)],
  ['f', vertical(5, 5 + G, 45 - G)],
  ['g', horizontal(45)],
];

const CHARS: Record<string, string> = {
  '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg',
  '9': 'abcdfg', A: 'abcefg', b: 'cdefg', C: 'adef', d: 'bcdeg', E: 'adefg', F: 'aefg', H: 'bcefg', L: 'def', n: 'ceg',
  o: 'cdeg', O: 'abcdef', P: 'abefg', r: 'eg', S: 'afgcd', t: 'defg', u: 'cde', U: 'bcdef', '-': 'g', _: 'd', ' ': '',
};

const ADVANCE = 62;
const COLON = 18;

type Props = {
  text: string;
  dot?: number; // index of the digit whose decimal point is lit
  colon?: number; // a colon goes after this digit
  className?: string;
};

export default function SevenSeg({ text, dot = -1, colon, className = '' }: Props) {
  let x = 0;
  const parts = [...text].map((c, i) => {
    const lit = CHARS[c] ?? '';
    const digit = (
      <g key={i} transform={`translate(${x} 0) skewX(-6)`}>
        {SEGMENTS.map(([name, points]) => (
          <polygon key={name} points={points} className={lit.includes(name) ? 'on' : 'off'} />
        ))}
        <circle cx={55} cy={85} r={4.5} className={dot === i ? 'on' : 'off'} />
      </g>
    );
    x += ADVANCE;
    if (colon !== i) return digit;
    const colonX = x - 3;
    x += COLON;
    return (
      <g key={i}>
        {digit}
        <g className="colon">
          <circle cx={colonX + 5} cy={28} r={4.5} className="on" />
          <circle cx={colonX + 1} cy={64} r={4.5} className="on" />
        </g>
      </g>
    );
  });
  return (
    <svg className={`seg ${className}`} viewBox={`-12 -2 ${x + 10} 94`} aria-hidden="true">
      {parts}
    </svg>
  );
}
