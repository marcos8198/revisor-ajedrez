// Matemáticas de la revisión: probabilidad de ganar, clasificación y precisión.
// Basado en el modelo público de Lichess, con categorías extra (brillante, gran jugada,
// oportunidad perdida, forzada).
import { CONFIG } from "./config.js";
import { isSacrifice } from "./tactics.js";

const MATE_CP = 10000;

/** Puntuación del motor (cp o mate) → centipeones. */
export function scoreToCp({ cp, mate }) {
  if (mate == null) return cp;
  if (mate > 0) return MATE_CP - mate * 10;
  if (mate < 0) return -MATE_CP - mate * 10;
  return -MATE_CP; // mate 0: el bando que mueve está mateado
}

/** Centipeones (punto de vista de las blancas) → probabilidad de ganar de las blancas (0–100). */
export function winPercent(cp) {
  const c = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
}

/** Pérdida de probabilidad de ganar → precisión de la jugada (0–100). */
export function moveAccuracy(loss) {
  const a = 103.1668 * Math.exp(-0.04354 * loss) - 3.1669;
  return Math.max(0, Math.min(100, a));
}

/**
 * Clasifica todas las jugadas que ya tienen evaluación antes y después.
 * evals[i] = { cp, mate, best, pv, second, legal } con cp desde las blancas.
 */
export function classifyMoves(game, evals, isBook) {
  const t = CONFIG.thresholds;
  let stillBook = true;
  const results = [];
  game.moves.forEach((m, i) => {
    const before = evals[i], after = evals[i + 1];
    const inBook = stillBook && isBook(m.fenAfter);
    if (!inBook) stillBook = false;
    if (!before || !after) { results.push(null); return; }

    const sign = m.color === "w" ? 1 : -1;
    const winBefore = winPercent(sign * before.cp);
    const winAfter = after.terminal === "mate" ? 100 : winPercent(sign * after.cp);
    const isBest = before.best === m.uci;
    const loss = isBest ? 0 : Math.max(0, winBefore - winAfter);

    let category;
    if (inBook) category = "book";
    else if (before.legal === 1) category = "forced";
    else if (isBest || loss < t.excellent) {
      category = isBest ? "best" : "excellent";
      if (isBrilliant(m, before, after, winBefore, winAfter)) category = "brilliant";
      else if (isBest && isGreat(game, i, before, winBefore, sign)) category = "great";
    }
    else if (loss < t.good) category = "good";
    else if (loss < t.inaccuracy) category = "inaccuracy";
    else if (loss < t.mistake) category = "mistake";
    else category = "blunder";

    // Oportunidad perdida: el rival acababa de fallar y no lo aprovechas
    // (devuelves la ventaja que te había regalado).
    if (category === "mistake" || category === "blunder") {
      const prev = results[i - 1];
      if (prev && ["mistake", "blunder", "miss"].includes(prev.category)) {
        const myWinBeforeTheirError = 100 - prev.winBefore;
        if (winAfter >= myWinBeforeTheirError - 5) category = "miss";
      }
    }

    // Puntos perdidos (en peones) respecto a la mejor jugada; máximo 10 por jugada.
    const cpLoss = isBest || category === "forced" ? 0 : Math.max(0, Math.min(1000, sign * before.cp - sign * after.cp));
    results.push({
      category, loss: category === "forced" ? 0 : loss, accuracy: moveAccuracy(category === "forced" ? 0 : loss),
      winBefore, winAfter, isBest, pointsLost: cpLoss / 100,
    });
  });
  return results;
}

// El cálculo de sacrificios es costoso; se guarda para no repetirlo en cada actualización.
const sacrificeCache = new Map();

/** Brillante: sacrificio correcto en una posición que aún no estaba ganada. */
function isBrilliant(m, before, after, winBefore, winAfter) {
  const b = CONFIG.brilliant;
  if (m.promotion) return false;
  if (winBefore > b.maxWinBefore || winAfter < b.minWinAfter) return false;
  const key = `${m.fenBefore}|${m.uci}|${(after.pv || []).slice(0, 5).join(" ")}`;
  if (!sacrificeCache.has(key)) {
    if (sacrificeCache.size > 5000) sacrificeCache.clear();
    sacrificeCache.set(key, isSacrifice(m.fenBefore, m.uci, after.pv, m.color, b.minSacrifice));
  }
  return sacrificeCache.get(key);
}

/** Gran jugada: la única buena; la segunda mejor empeora mucho la posición. */
function isGreat(game, i, before, winBefore, sign) {
  const g = CONFIG.great;
  if (!before.second || winBefore > g.maxWin || winBefore < g.minWin) return false;
  const m = game.moves[i];
  // Las recapturas obvias no cuentan.
  const prev = game.moves[i - 1];
  if (m.captured && prev && prev.to === m.to && prev.captured) return false;
  const winSecond = winPercent(sign * before.second.cp);
  return winBefore - winSecond >= g.gap;
}

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const stdev = (xs) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };

/**
 * Precisión de la partida por jugador (método de Lichess: media ponderada por
 * la volatilidad de la posición combinada con la media armónica).
 */
export function gameAccuracy(game, evals, results) {
  const wins = evals.map((e) => (e ? winPercent(e.cp) : null));
  const n = game.moves.length;
  const ws = Math.max(2, Math.min(8, Math.floor(n / 10)));
  const acc = { w: [], b: [] };
  game.moves.forEach((m, i) => {
    const r = results[i];
    if (!r) return;
    const from = Math.max(0, Math.min(i + 2 - ws, n + 1 - ws));
    const win = wins.slice(from, from + ws).filter((x) => x != null);
    const weight = Math.max(0.5, Math.min(12, win.length > 1 ? stdev(win) : 0.5));
    acc[m.color].push({ a: r.accuracy, w: weight });
  });
  const total = (list) => {
    if (!list.length) return null;
    const weighted = list.reduce((s, x) => s + x.a * x.w, 0) / list.reduce((s, x) => s + x.w, 0);
    const harmonic = list.length / list.reduce((s, x) => s + 1 / Math.max(x.a, 1), 0);
    return (weighted + harmonic) / 2;
  };
  return { w: total(acc.w), b: total(acc.b) };
}
