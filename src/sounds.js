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
    // Ruido blanco reutilizable para el "toc" de madera.
    noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.12), ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

/** Golpe de pieza: ruido filtrado + un tono grave corto. */
function knock(t, { freq = 1800, body = 190, gain = 0.5, len = 0.07 } = {}) {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = freq;
  bp.Q.value = 1.4;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + len);
  src.connect(bp).connect(g).connect(ctx.destination);
  src.start(t);
  src.stop(t + len + 0.02);

  const o = ctx.createOscillator();
  o.type = "sine";
  o.frequency.setValueAtTime(body, t);
  o.frequency.exponentialRampToValueAtTime(body * 0.6, t + len);
  const og = ctx.createGain();
  og.gain.setValueAtTime(gain * 0.9, t);
  og.gain.exponentialRampToValueAtTime(0.001, t + len + 0.03);
  o.connect(og).connect(ctx.destination);
  o.start(t);
  o.stop(t + len + 0.05);
}

function tone(t, freq, len, gain = 0.12, type = "sine") {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + len + 0.02);
}

const SOUNDS = {
  move: (t) => knock(t),
  capture: (t) => { knock(t, { freq: 1200, body: 150, gain: 0.7, len: 0.09 }); knock(t + 0.045, { freq: 2200, body: 230, gain: 0.35, len: 0.05 }); },
  castle: (t) => { knock(t); knock(t + 0.11, { freq: 2000, body: 210, gain: 0.4 }); },
  check: (t) => { knock(t, { gain: 0.55 }); tone(t + 0.03, 988, 0.22, 0.09, "triangle"); },
  correct: (t) => { tone(t, 784, 0.16, 0.1); tone(t + 0.11, 1175, 0.3, 0.1); },
  wrong: (t) => { tone(t, 330, 0.14, 0.1, "triangle"); tone(t + 0.1, 247, 0.24, 0.1, "triangle"); },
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
