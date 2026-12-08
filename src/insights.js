// Resumen de una partida analizada para las estadísticas del historial, y posiciones
// de la partida que sirven como ejercicios. Todo sale del análisis de Stockfish.
import { gameAccuracy } from "./classify.js";
import { phaseBounds, badMoveThemes, timeSpent, winFor, outcomeFor } from "./report.js";
import { BAD } from "./config.js";
import { bookMoves } from "./openings.js";

/** Cambia este número si cambia el formato del resumen: se volverán a analizar las partidas. */
export const SUMMARY_VERSION = 1;

export const THEME_KEYS = ["hanging", "missedTactic", "missedMate", "allowedMate", "missedPunish", "positional"];
export const PHASE_KEYS = ["opening", "middlegame", "endgame"];
const SERIOUS = ["mistake", "blunder", "miss"];
const r1 = (x) => Math.round(x * 10) / 10;

/**
 * Resumen de la partida desde el punto de vista de `side` ("w" | "b").
 * evals/results: análisis completo (game.moves.length + 1 evaluaciones).
 */
export function summarizeGame(game, evals, results, side) {
  const n = game.moves.length;
  const c = side;
  const mine = (i) => game.moves[i].color === c;
  const W = evals.map((e) => winFor(e, c));
  const acc = gameAccuracy(game, evals, results);
  const { openEnd, endStart } = phaseBounds(game, results);
  const phaseOf = (i) => (i < openEnd ? "opening" : i < endStart ? "middlegame" : "endgame");

  const ph = Object.fromEntries(PHASE_KEYS.map((k) => [k, { n: 0, sum: 0, loss: 0, errors: 0 }]));
  const cats = {};
  const themes = {};
  let myMoves = 0;
  for (let i = 0; i < n; i++) {
    const r = results[i];
    if (!mine(i) || !r) continue;
    cats[r.category] = (cats[r.category] || 0) + 1;
    if (r.category === "forced") continue;
    if (r.category !== "book") myMoves++;
    const p = ph[phaseOf(i)];
    p.n++;
    p.sum += r.accuracy;
    if (BAD.includes(r.category)) {
      p.loss += r.loss;
      if (SERIOUS.includes(r.category)) p.errors++;
      if (r.category === "inaccuracy" && r.loss < 7) continue; // las pequeñas imprecisiones no cuentan como error
      for (const t of badMoveThemes(game, i, evals, results)) {
        const th = (themes[t] ||= { n: 0, cost: 0, ex: [] });
        th.n++;
        th.cost += r.loss;
        th.ex.push({ ply: i, san: game.moves[i].san, loss: r1(r.loss) });
      }
    }
  }
  for (const th of Object.values(themes)) {
    th.cost = r1(th.cost);
    th.ex = th.ex.sort((a, b) => b.loss - a.loss).slice(0, 2);
  }
  const phases = {};
  for (const k of PHASE_KEYS) {
    const p = ph[k];
    phases[k] = { acc: p.n >= 2 ? r1(p.sum / p.n) : null, n: p.n, loss: r1(p.loss), errors: p.errors };
  }

  // Trayectoria de tu probabilidad de ganar.
  let maxW = 0, minW = 100;
  for (let k = 1; k <= n; k++) {
    if (W[k] == null) continue;
    maxW = Math.max(maxW, W[k]);
    minW = Math.min(minW, W[k]);
  }
  const outcome = outcomeFor(game.headers, c);

  // Tiempo.
  let time = null;
  const spent = timeSpent(game);
  if (spent && game.timeControl) {
    const tc = game.timeControl;
    const pressure = Math.max(20, tc.base * 0.1);
    const lowClock = { n: 0, cost: 0 }, fast = { n: 0, cost: 0 };
    let total = 0, count = 0, openingSpent = 0;
    for (let i = 0; i < n; i++) {
      const r = results[i];
      if (!mine(i) || !r) continue;
      total += spent[i].spent;
      count++;
      if (i < openEnd) openingSpent += spent[i].spent;
      if (spent[i].before < pressure && SERIOUS.includes(r.category)) { lowClock.n++; lowClock.cost += r.loss; }
      if (tc.base >= 180 && i >= openEnd && spent[i].spent < 3 && spent[i].before >= pressure && ["mistake", "blunder"].includes(r.category)) {
        fast.n++; fast.cost += r.loss;
      }
    }
    lowClock.cost = r1(lowClock.cost);
    fast.cost = r1(fast.cost);
    time = { base: tc.base, avg: count ? r1(total / count) : null, openingShare: tc.base ? r1(openingSpent / tc.base) : null, lowClock, fast };
  }

  // Apertura: dónde se salió del libro y quién.
  const dev = results.findIndex((r) => r && r.category !== "book");
  const openingDev = dev >= 0 ? {
    ply: dev,
    byMe: mine(dev),
    bad: BAD.includes(results[dev].category),
    loss: r1(results[dev].loss || 0),
  } : null;

  return {
    acc: acc[c] == null ? null : r1(acc[c]),
    oppAcc: acc[c === "w" ? "b" : "w"] == null ? null : r1(acc[c === "w" ? "b" : "w"]),
    plies: n,
    myMoves,
    cats,
    themes,
    phases,
    time,
    outcome,
    maxW: r1(maxW),
    minW: r1(minW),
    wAfterOpening: W[Math.min(openEnd, n)] == null ? null : r1(W[Math.min(openEnd, n)]),
    reachedEndgame: endStart < n,
    openingDev,
  };
}

/**
 * Posiciones de la partida que sirven de ejercicio: tus errores serios (la mejor jugada
 * era clara) y el momento en que te saliste mal del libro de aperturas.
 * Requiere loadOpenings() para los ejercicios de apertura.
 */
export function puzzleCandidates(game, evals, results, side, max = 4) {
  const n = game.moves.length;
  const { openEnd, endStart } = phaseBounds(game, results);
  const phaseOf = (i) => (i < openEnd ? "opening" : i < endStart ? "middlegame" : "endgame");
  const out = [];
  for (let i = 0; i < n; i++) {
    const m = game.moves[i], r = results[i], before = evals[i];
    if (m.color !== side || !r || !SERIOUS.includes(r.category) || r.loss < 12) continue;
    if (!before?.best || before.terminal || before.best === m.uci || before.legal < 2) continue;
    out.push({
      kind: "error",
      ply: i,
      fen: m.fenBefore,
      best: before.best,
      bestSan: before.bestSan,
      pv: (before.pv || []).slice(0, 8),
      playedSan: m.san,
      loss: r1(r.loss),
      themes: badMoveThemes(game, i, evals, results),
      phase: phaseOf(i),
      winBefore: r1(r.winBefore),
    });
  }
  out.sort((a, b) => b.loss - a.loss);
  const list = out.slice(0, max);

  // Apertura: te saliste del libro con una jugada floja.
  const dev = results.findIndex((r) => r && r.category !== "book");
  if (dev > 0 && game.moves[dev].color === side && BAD.includes(results[dev].category) && !list.some((p) => p.ply === dev)) {
    const book = bookMoves(game.moves[dev].fenBefore);
    if (book.length) {
      list.push({
        kind: "book",
        ply: dev,
        fen: game.moves[dev].fenBefore,
        best: evals[dev]?.best || book[0],
        bestSan: evals[dev]?.bestSan || null,
        book,
        pv: (evals[dev]?.pv || []).slice(0, 8),
        playedSan: game.moves[dev].san,
        loss: r1(results[dev].loss),
        themes: ["opening"],
        phase: "opening",
        winBefore: r1(results[dev].winBefore),
      });
    }
  }
  return list;
}
