import { useEffect, useMemo, useRef } from 'react';
import { reducedMotion } from '../motion';

// A noise tile drawn once at startup, no image files: each pixel lightens (white) or darkens (black)
// by a random amount, so it can sit over the page with plain alpha instead of a blend mode
function grainTile(size = 192) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const d = Math.random() - 0.5;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = d > 0 ? 255 : 0;
    img.data[i + 3] = Math.abs(d) * 510;
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL();
}

// Screen-space finish over the whole page, in the spirit of the landing page's CRT pass, done with
// plain layers instead of a shader: grain, a vignette with scanlines, a VHS tracking band that rolls
// down the picture, and a black curtain that lifts on load. `kick` (a changing value) flares the band and
// the grain for a moment. The band and the grain are moved by the scene's loop (Scene.tsx), in its frames.
export default function Post({ kick }: { kick: string }) {
  const tile = useMemo(grainTile, []);
  const root = useRef<HTMLDivElement>(null);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) return void (first.current = false);
    if (reducedMotion) return;
    const el = root.current!;
    el.classList.remove('kick');
    void el.offsetWidth; // restart the animation
    el.classList.add('kick');
  }, [kick]);

  return (
    <div className="post" ref={root} aria-hidden="true">
      <div className="post-grain" style={{ backgroundImage: `url(${tile})` }} />
      <div className="post-band" />
      <div className="post-vignette" />
      <div className="post-curtain" />
    </div>
  );
}
