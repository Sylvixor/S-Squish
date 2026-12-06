import { useEffect, useState } from 'react';
import { app } from '../config';
import { advice, canEncode } from '../media/client';
import { reducedMotion } from '../motion';
import { sound } from '../sound';
import { size, useSquish } from '../useSquish';
import Defs from './Defs';
import Post from './Post';
import Scene from './Scene';

// The intro (fade up, camera swing, display self-test, cassette drop) plays on every load
const intro = !reducedMotion;

export default function App() {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [boot, setBoot] = useState(intro);
  // Safari spends the first few hundred milliseconds painting the scene for the first time, so the intro waits
  // behind the black curtain, everything paused, until frames come steadily (or 2.5 s have passed)
  const [hold, setHold] = useState(intro);
  const [soundOn, setSoundOn] = useState(false);
  const sq = useSquish(supported);
  const { state } = sq;

  useEffect(() => void canEncode().then(setSupported), []);

  useEffect(() => {
    if (!hold) return;
    const start = performance.now();
    let raf = 0;
    let last = 0;
    let smooth = 0;
    const frame = (now: number) => {
      smooth = last && now - last < 40 ? smooth + 1 : 0;
      last = now;
      if (smooth >= 8 || now - start > 2500) return setHold(false);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [hold]);

  useEffect(() => {
    if (!boot || hold) return;
    const t = setTimeout(() => setBoot(false), 1800);
    return () => clearTimeout(t);
  }, [boot, hold]);

  let caption: string;
  if (boot) caption = 'powering up';
  else if (supported === false) caption = `this browser can't encode video. ${advice}.`;
  else if (sq.dragging && state.kind !== 'working') caption = 'let go to load it';
  else
    switch (state.kind) {
      case 'idle':
        caption = 'drop a video anywhere, or click the tape';
        break;
      case 'probing':
        caption = 'reading the tape';
        break;
      case 'ready':
        caption = !sq.est
          ? 'too long for that size. pick a bigger one.'
          : sq.codec === 'h264'
            ? 'pick a size, then press rec'
            : `pick a size, then press rec. ${sq.codec === 'av1' ? 'av1' : 'hevc'} may not preview on every device.`;
        break;
      case 'working':
        caption = 'recording. keep this tab open.';
        break;
      case 'done':
        caption = `${size(state.result.size)}. click the tape to save it.`;
        break;
      case 'error':
        caption = state.message;
        break;
    }

  return (
    <div className={hold ? 'room hold' : 'room'}>
      <Defs />
      <h1 className="sr-only">squish: shrink a video under Discord's upload limit</h1>
      <main className="rig">
        <p className={`caption ${state.kind}`}>{caption}</p>
        <Scene
          sq={sq}
          boot={boot}
          hold={hold}
          supported={supported}
          soundOn={soundOn}
          onSound={() => {
            setSoundOn(sound.toggle());
            sound.key();
          }}
        />
        <footer className="foot">
          <a href={app.home}>← sylvixor.xyz</a>
          <span className="foot-note">runs on your device · nothing is uploaded</span>
          <span>
            syl.os // {app.name} {app.version}
          </span>
        </footer>
      </main>
      <input type="file" hidden {...sq.input} />
      <p className="sr-only" aria-live="polite">
        {caption}
      </p>
      <Post kick={boot ? 'boot' : state.kind} />
    </div>
  );
}
