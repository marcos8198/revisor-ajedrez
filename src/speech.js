// Voz del entrenador: síntesis de voz integrada del navegador (Web Speech API).
// Gratis, sin clave. Convierte la notación (Cxe5+) en palabras («caballo captura en e5, jaque»).

const PIECE = { R: "rey", D: "dama", T: "torre", A: "alfil", C: "caballo" };
const FILE = { a: "a", b: "be", c: "ce", d: "de", e: "e", f: "efe", g: "ge", h: "hache" };
const sq = (s) => `${FILE[s[0]]} ${s[1]}`;

/** Una jugada en notación española → texto hablado. */
export function sanToWords(san) {
  if (/^O-O-O/.test(san)) return "enroque largo" + checkWords(san);
  if (/^O-O/.test(san)) return "enroque corto" + checkWords(san);
  const m = san.match(/^([RDTAC])?([a-h])?([1-8])?(x)?([a-h][1-8])(?:=([DTAC]))?([+#])?$/);
  if (!m) return san;
  const [, piece, fromFile, , capture, to, promo] = m;
  let words = piece ? PIECE[piece] : (capture && fromFile ? `peón de ${FILE[fromFile]}` : "peón");
  if (!piece && !capture) words = ""; // un avance de peón se dice solo con la casilla: «e 4»
  words += capture ? ` captura en ${sq(to)}` : `${words ? " " : ""}${sq(to)}`;
  if (promo) words += `, corona ${PIECE[promo]}`;
  return words.trim() + checkWords(san);
}
const checkWords = (san) => (san.endsWith("#") ? ", jaque mate" : san.endsWith("+") ? ", jaque" : "");

const SAN_RE = /(?<![\w])(O-O-O[+#]?|O-O[+#]?|[RDTAC][a-h]?[1-8]?x?[a-h][1-8][+#]?|[a-h]x[a-h][1-8](?:=[DTAC])?[+#]?|[a-h][1-8](?:=[DTAC])?[+#]?)(?![\w])/g;

/** Prepara un texto (puede llevar HTML) para leerlo en voz alta. */
export function toSpeech(text) {
  return String(text)
    .replace(/<[^>]+>/g, "")
    .replace(/\b\d+(\.|…)\s*/g, "")          // números de jugada: «10… »
    .replace(/\(([+−-]?\d+,\d|[+−-]?M\d+)\s*→\s*([+−-]?\d+,\d|[+−-]?M\d+)\)/g, "") // (+0,3 → −1,2)
    .replace(SAN_RE, (s) => `⟦${sanToWords(s)}⟧`)
    .replace(/⟧\s+⟦/g, ", ")                  // pausa entre jugadas seguidas de una línea
    .replace(/[⟦⟧]/g, "")
    .replace(/, jaque,? con jaque/g, ", con jaque")
    .replace(/\s+([.,;:])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

// ---------- Voces ----------
const LS = "revisor-voz";
const settings = { enabled: false, voice: "", rate: 1.05, ...JSON.parse(localStorage.getItem(LS) || "{}") };
const save = () => localStorage.setItem(LS, JSON.stringify(settings));
export const voiceSettings = settings;

export const speechSupported = () => "speechSynthesis" in self;

/** Voces en español, las de mejor calidad primero. */
export function spanishVoices() {
  if (!speechSupported()) return [];
  const score = (v) =>
    (/natural|online|neural/i.test(v.name) ? 4 : 0) + (/google/i.test(v.name) ? 3 : 0) +
    (v.lang === "es-ES" ? 2 : 0) + (v.localService ? 0 : 1);
  return speechSynthesis.getVoices().filter((v) => v.lang?.toLowerCase().startsWith("es"))
    .sort((a, b) => score(b) - score(a));
}

export function onVoicesReady(fn) {
  if (!speechSupported()) return;
  if (speechSynthesis.getVoices().length) fn();
  speechSynthesis.addEventListener("voiceschanged", fn);
}

export function setVoiceSettings(patch) {
  Object.assign(settings, patch);
  save();
  if (!settings.enabled) stopSpeaking();
}

function currentVoice() {
  const list = spanishVoices();
  return list.find((v) => v.name === settings.voice) || list[0] || null;
}

let timer = null;

/** Lee un texto. Corta lo que se estuviera diciendo. `delay` evita hablar al pasar jugadas rápido. */
export function speak(text, { delay = 250, force = false } = {}) {
  if (!speechSupported() || (!settings.enabled && !force)) return;
  clearTimeout(timer);
  speechSynthesis.cancel();
  const clean = toSpeech(text);
  if (!clean) return;
  timer = setTimeout(() => {
    const voice = currentVoice();
    // Frase a frase: algunas voces se cortan con textos largos.
    for (const part of clean.match(/[^.!?]+[.!?]?/g) || [clean]) {
      const u = new SpeechSynthesisUtterance(part.trim());
      if (voice) u.voice = voice;
      u.lang = voice?.lang || "es-ES";
      u.rate = settings.rate;
      speechSynthesis.speak(u);
    }
  }, delay);
}

export function stopSpeaking() {
  clearTimeout(timer);
  if (speechSupported()) speechSynthesis.cancel();
}
