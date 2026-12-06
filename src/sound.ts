// Synthesized deck sounds via Web Audio: key clicks, the cassette clunk, the motor, tape and marker.
// No audio files. Off until the SOUND switch is flipped (browsers only allow audio after a click).
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let enabled = false;
let motorWanted = false;
let motorNodes: { osc: OscillatorNode; gain: GainNode; hiss: AudioBufferSourceNode } | null = null;

const live = () => (enabled && ctx && master ? ctx : null);

// Filtered white noise with a decaying envelope: clicks, thumps, tape crackle
function burst(at: number, dur: number, vol: number, type: BiquadFilterType, freq: number, q = 0.8) {
  const ac = ctx!;
  const src = ac.createBufferSource();
  src.buffer = noise;
  const filter = ac.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = freq;
  filter.Q.value = q;
  const gain = ac.createGain();
  gain.gain.setValueAtTime(vol, at);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(filter).connect(gain).connect(master!);
  src.start(at, Math.random() * 0.8);
  src.stop(at + dur);
  return filter;
}

function tone(at: number, from: number, to: number, dur: number, vol: number, type: OscillatorType = 'sine') {
  const ac = ctx!;
  const osc = ac.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + dur);
  const gain = ac.createGain();
  gain.gain.setValueAtTime(vol, at);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(gain).connect(master!);
  osc.start(at);
  osc.stop(at + dur);
}

// Capstan motor: a low saw that spins up, with tape hiss on top
function motorOn() {
  const ac = live();
  if (!ac || motorNodes) return;
  const t = ac.currentTime;
  const osc = ac.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(12, t);
  osc.frequency.exponentialRampToValueAtTime(42, t + 0.6);
  const low = ac.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.value = 260;
  const hiss = ac.createBufferSource();
  hiss.buffer = noise;
  hiss.loop = true;
  const band = ac.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 5200;
  band.Q.value = 0.5;
  const hissGain = ac.createGain();
  hissGain.gain.value = 0.18;
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.07, t + 0.4);
  osc.connect(low).connect(gain);
  hiss.connect(band).connect(hissGain).connect(gain);
  gain.connect(master!);
  osc.start(t);
  hiss.start(t);
  motorNodes = { osc, gain, hiss };
}

function motorOff() {
  if (!motorNodes || !ctx) return;
  const { osc, gain, hiss } = motorNodes;
  const t = ctx.currentTime;
  osc.frequency.setTargetAtTime(8, t, 0.15);
  gain.gain.setTargetAtTime(0.0001, t, 0.12);
  osc.stop(t + 0.8);
  hiss.stop(t + 0.8);
  motorNodes = null;
}

export const sound = {
  get enabled() {
    return enabled;
  },

  // Must run inside a user gesture so the browser allows audio.
  toggle(): boolean {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    enabled = !enabled;
    if (enabled) ctx.resume();
    master!.gain.setTargetAtTime(enabled ? 1 : 0, ctx.currentTime, 0.05);
    if (enabled && motorWanted) motorOn();
    if (!enabled) motorOff();
    return enabled;
  },

  // A plastic key going down
  key() {
    const ac = live();
    if (!ac) return;
    const t = ac.currentTime;
    burst(t, 0.03, 0.3, 'highpass', 2600);
    tone(t, 1500, 700, 0.025, 0.05, 'triangle');
  },

  // The cassette seating in the mechanism
  clunk() {
    const ac = live();
    if (!ac) return;
    const t = ac.currentTime;
    tone(t, 120, 42, 0.25, 0.45);
    burst(t, 0.09, 0.35, 'lowpass', 900);
    burst(t + 0.07, 0.04, 0.18, 'bandpass', 2400, 2);
  },

  motor(on: boolean) {
    motorWanted = on;
    if (on) motorOn();
    else motorOff();
  },

  // A detent on the jog dial
  tick() {
    const ac = live();
    if (!ac) return;
    burst(ac.currentTime, 0.015, 0.22, 'highpass', 3800);
  },

  // Plastic sliding on plastic: the cassette going in or out
  slide(dur: number) {
    const ac = live();
    if (!ac) return;
    const t = ac.currentTime;
    const src = ac.createBufferSource();
    src.buffer = noise;
    const band = ac.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.setValueAtTime(700, t);
    band.frequency.linearRampToValueAtTime(1300, t + dur);
    band.Q.value = 0.9;
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.1, t + dur * 0.3);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(band).connect(gain).connect(master!);
    src.start(t, Math.random() * 0.2);
    src.stop(t + dur);
  },

  // The loading motor threading the tape round the drum
  whirr(dur: number) {
    const ac = live();
    if (!ac) return;
    const t = ac.currentTime;
    const osc = ac.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(30, t);
    osc.frequency.linearRampToValueAtTime(85, t + dur * 0.4);
    osc.frequency.linearRampToValueAtTime(55, t + dur);
    const low = ac.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 500;
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.06, t + 0.08);
    gain.gain.setValueAtTime(0.06, t + dur - 0.1);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(low).connect(gain).connect(master!);
    osc.start(t);
    osc.stop(t + dur);
  },

  // Masking tape torn off the roll and pressed down
  tape() {
    const ac = live();
    if (!ac) return;
    const t = ac.currentTime;
    for (let i = 0; i < 9; i++) burst(t + i * 0.012 + Math.random() * 0.006, 0.02, 0.06 + Math.random() * 0.06, 'highpass', 1800 + Math.random() * 2500);
    tone(t + 0.16, 90, 40, 0.09, 0.22);
    burst(t + 0.16, 0.06, 0.12, 'lowpass', 600);
  },

  // Felt tip on paper: a short wobbly squeak, one per letter
  squeak(dur: number) {
    const ac = live();
    if (!ac) return;
    const t = ac.currentTime;
    const src = ac.createBufferSource();
    src.buffer = noise;
    const band = ac.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 9;
    band.frequency.value = 2600 + Math.random() * 1400;
    const lfo = ac.createOscillator();
    lfo.frequency.value = 18 + Math.random() * 14;
    const depth = ac.createGain();
    depth.gain.value = 500;
    lfo.connect(depth).connect(band.frequency);
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.09, t + 0.015);
    gain.gain.setValueAtTime(0.09, t + Math.max(0.02, dur - 0.03));
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.02);
    src.connect(band).connect(gain).connect(master!);
    src.start(t, Math.random() * 0.5);
    lfo.start(t);
    src.stop(t + dur + 0.03);
    lfo.stop(t + dur + 0.03);
  },

  // Two short beeps, like a deck finishing a timer recording
  done() {
    const ac = live();
    if (!ac) return;
    [0, 0.14].forEach(d => tone(ac.currentTime + d, 2093, 2090, 0.08, 0.05, 'square'));
  },

  error() {
    const ac = live();
    if (!ac) return;
    [0, 0.2].forEach(d => tone(ac.currentTime + d, 330, 220, 0.18, 0.06, 'sawtooth'));
  },
};
