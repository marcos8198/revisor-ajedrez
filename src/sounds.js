// Sonidos del tablero, generados con Web Audio (sin archivos):
// jugada, captura, enroque, jaque y los avisos de acierto/fallo.
const KEY = "revisor-sound";
let ctx = null;
let noise = null;

export const soundOn = () => {
  try { return localStorage.getItem(KEY) !== "off"; } catch { return true; }
};
export function setSound(on) {
  try { localStorage.setItem(KEY, on ? "on" : "off"); } catch { /* sin almacenamiento */ }
  if (on) audio();
}

function audio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    // Impulso corto (ruido que se apaga en ~6 ms): es el "golpe" que excita la madera.
    const len = Math.floor(ctx.sampleRate * 0.02);
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    const tau = ctx.sampleRate * 0.0015;
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / tau);
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

/**
 * "Toc" de pieza de madera sobre el tablero: el impulso pasa por unos filtros
 * resonantes (los modos de vibración de la madera) y un golpe grave del tablero.
 * pitch sube o baja el tono; bright añade algo de chasquido (capturas).
 */
function tock(t, { pitch = 1, gain = 0.5, bright = 0 } = {}) {
  const out = ctx.createGain();
  out.gain.value = gain;
  const soften = ctx.createBiquadFilter();
  soften.type = "lowpass";
  soften.frequency.value = 3200 + bright * 2500;
  soften.Q.value = 0.5;
  out.connect(soften).connect(ctx.destination);

  const src = ctx.createBufferSource();
  src.buffer = noise;
  const modes = [[620, 9, 1], [1180, 11, 0.45 + bright * 0.3], [2050, 13, 0.18 + bright * 0.35]];
  for (const [f, q, a] of modes) {
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = f * pitch;
    bp.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = a * 3.2;
    src.connect(bp).connect(g).connect(out);
  }
  src.start(t);

  // Golpe grave y corto: el tablero.
  const o = ctx.createOscillator();
  o.type = "sine";
  o.frequency.setValueAtTime(210 * pitch, t);
  o.frequency.exponentialRampToValueAtTime(120 * pitch, t + 0.05);
  const og = ctx.createGain();
  og.gain.setValueAtTime(0.0001, t);
  og.gain.exponentialRampToValueAtTime(0.2, t + 0.003);
  og.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
  o.connect(og).connect(out);
  o.start(t);
  o.stop(t + 0.08);
}

function tone(t, freq, len, gain = 0.06) {
  const o = ctx.createOscillator();
  o.type = "sine";
  o.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + len + 0.02);
}

const SOUNDS = {
  move: (t) => tock(t),
  capture: (t) => { tock(t, { pitch: 1.12, gain: 0.55, bright: 1 }); tock(t + 0.028, { pitch: 0.92, gain: 0.3 }); },
  castle: (t) => { tock(t, { gain: 0.45 }); tock(t + 0.13, { pitch: 1.06, gain: 0.4 }); },
  check: (t) => { tock(t, { pitch: 1.05, gain: 0.5, bright: 0.5 }); tone(t + 0.02, 1046, 0.18, 0.035); },
  correct: (t) => { tone(t, 784, 0.18); tone(t + 0.12, 1175, 0.32); },
  wrong: (t) => { tone(t, 392, 0.16, 0.05); tone(t + 0.12, 311, 0.26, 0.05); },
};

export function playSound(name) {
  if (!soundOn() || !SOUNDS[name]) return;
  try {
    if (!audio()) return;
    SOUNDS[name](ctx.currentTime + 0.005);
  } catch { /* el audio nunca debe romper la app */ }
}

/** Sonido adecuado para una jugada (objeto de chess.js o con san/captured). */
export function moveSound(m) {
  if (!m) return;
  const san = m.san || "";
  if (/[+#]/.test(san)) return playSound("check");
  if (m.captured || san.includes("x")) return playSound("capture");
  if (/^O-O/.test(san)) return playSound("castle");
  playSound("move");
}
