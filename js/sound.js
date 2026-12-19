// Tiny synth sound effects (no audio files). iPad needs a tap before sound can play.
let ctx = null, master = null;
export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC(); master = ctx.createGain(); master.gain.value = 0.8; master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
}
function tone({ f = 440, f2 = null, t = 0.2, type = 'sine', vol = 0.2, delay = 0 }) {
  if (!ctx) return;
  const t0 = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t0);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + t);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + t);
  o.connect(g).connect(master); o.start(t0); o.stop(t0 + t + 0.05);
}
function noise({ t = 0.3, vol = 0.25, freq = 800, q = 1, delay = 0 }) {
  if (!ctx) return;
  const t0 = ctx.currentTime + delay, len = Math.floor(ctx.sampleRate * t);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.value = vol;
  src.connect(f).connect(g).connect(master); src.start(t0);
}
const arp = (notes, step = 0.09, type = 'square', vol = 0.09) => notes.forEach((f, i) => tone({ f, t: 0.16, type, vol, delay: i * step }));
export const sfx = {
  ping() { tone({ f: 1500, f2: 650, t: 0.8, vol: 0.25 }); tone({ f: 1500, f2: 650, t: 0.7, vol: 0.08, delay: 0.38 }); },
  boop() { tone({ f: 480, f2: 1100, t: 0.18, type: 'triangle', vol: 0.32 }); tone({ f: 700, f2: 1500, t: 0.2, type: 'triangle', vol: 0.28, delay: 0.16 }); },
  eat() { tone({ f: 880, f2: 1500, t: 0.09, type: 'square', vol: 0.07 }); },
  zap() { tone({ f: 900, f2: 110, t: 0.45, type: 'sawtooth', vol: 0.1 }); noise({ t: 0.3, vol: 0.2, freq: 1200 }); },
  whoosh() { noise({ t: 0.4, vol: 0.35, freq: 500, q: 0.7 }); },
  slap() { noise({ t: 0.12, vol: 0.7, freq: 2500 }); tone({ f: 220, f2: 90, t: 0.16, type: 'square', vol: 0.15 }); },
  bomb() { tone({ f: 260, f2: 620, t: 0.16, vol: 0.18 }); noise({ t: 0.15, vol: 0.15, freq: 900 }); },
  mega() { arp([523, 659, 784, 1046, 1318]); },
  win() { arp([523, 659, 784, 1046, 784, 1046, 1318], 0.12, 'triangle', 0.16); },
  lose() { arp([523, 466, 415, 349], 0.18, 'triangle', 0.14); },
  bell() { tone({ f: 1046, t: 0.6, vol: 0.2 }); tone({ f: 1318, t: 0.8, vol: 0.2, delay: 0.18 }); },
  tick() { tone({ f: 660, t: 0.12, vol: 0.16 }); },
  go() { tone({ f: 990, t: 0.35, vol: 0.22, type: 'triangle' }); },
  air() { tone({ f: 400, f2: 900, t: 0.3, vol: 0.1 }); },
};
