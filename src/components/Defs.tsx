// Gradients and filters shared by every SVG on the page: the cassette shell, tape and ink textures.
// Sized to nothing rather than display:none, which would switch the gradients off in some browsers.
export default function Defs() {
  return (
    <svg className="defs" width="0" height="0" aria-hidden="true">
      <defs>
        {/* --- cassette shell --- */}
        <linearGradient id="shell" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2e2f34" />
          <stop offset=".55" stopColor="#1d1e22" />
          <stop offset="1" stopColor="#141518" />
        </linearGradient>
        <linearGradient id="bevel" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".16" />
          <stop offset=".5" stopColor="#fff" stopOpacity=".03" />
          <stop offset="1" stopColor="#000" stopOpacity=".7" />
        </linearGradient>
        <linearGradient id="inset" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#000" stopOpacity=".8" />
          <stop offset=".6" stopColor="#000" stopOpacity=".15" />
          <stop offset="1" stopColor="#fff" stopOpacity=".12" />
        </linearGradient>
        <linearGradient id="recess" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#18191c" />
          <stop offset="1" stopColor="#222327" />
        </linearGradient>
        <linearGradient id="smoke" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0c0d10" stopOpacity=".55" />
          <stop offset="1" stopColor="#1a1c22" stopOpacity=".25" />
        </linearGradient>
        <radialGradient id="pack">
          <stop offset="0" stopColor="#5a4433" />
          <stop offset=".8" stopColor="#3d2d22" />
          <stop offset="1" stopColor="#1f1711" />
        </radialGradient>
        <radialGradient id="hub" cx=".4" cy=".35">
          <stop offset="0" stopColor="#f7f5f0" />
          <stop offset="1" stopColor="#c9c5bb" />
        </radialGradient>
        {/* Speckled plastic, masked to whatever it is applied to */}
        <filter id="grain" x="0" y="0" width="1" height="1">
          <feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="4" />
          <feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1.2 0 0 0 -.62" />
          <feComposite in2="SourceAlpha" operator="in" />
        </filter>

        {/* --- masking tape --- */}
        <linearGradient id="tape-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f1e8cf" stopOpacity=".95" />
          <stop offset=".5" stopColor="#ebdfc0" stopOpacity=".93" />
          <stop offset="1" stopColor="#e0d2b0" stopOpacity=".95" />
        </linearGradient>
        <linearGradient id="tape-sheen" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset=".5" stopColor="#fff" stopOpacity=".55" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        {/* Crepe paper: fine wrinkles across the strip, lit from the top left */}
        <filter id="tape-tex" x="-.02" y="-.05" width="1.04" height="1.1">
          <feTurbulence type="fractalNoise" baseFrequency=".45 .03" numOctaves="3" seed="7" result="crepe" />
          <feDiffuseLighting in="crepe" surfaceScale="1.4" diffuseConstant="1.18" lightingColor="#fff" result="light">
            <feDistantLight azimuth="235" elevation="58" />
          </feDiffuseLighting>
          <feComposite in="light" in2="SourceGraphic" operator="arithmetic" k1="1" />
        </filter>
        <filter id="tape-blur" x="-.1" y="-.3" width="1.2" height="1.6">
          <feGaussianBlur stdDeviation="3" />
        </filter>

        {/* --- marker ink: ragged edges and a little bleed into the paper --- */}
        <filter id="ink" x="-.05" y="-.2" width="1.1" height="1.4">
          <feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="2" seed="11" result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale="2.6" xChannelSelector="R" yChannelSelector="G" result="rough" />
          <feGaussianBlur in="rough" stdDeviation=".45" result="bleed" />
          <feMerge>
            <feMergeNode in="bleed" />
            <feMergeNode in="rough" />
          </feMerge>
        </filter>
      </defs>
    </svg>
  );
}
