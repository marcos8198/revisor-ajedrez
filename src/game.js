// Lectura de partidas (PGN) y análisis completo con el motor.
import { Chess } from "../lib/chess.js/chess.js";
import { scoreToCp } from "./classify.js";

export const epd = (fen) => fen.split(" ").slice(0, 4).join(" ");

/** PGN → { headers, startFen, moves: [{ san, uci, from, to, color, piece, captured, fenBefore, fenAfter }] } */
export function parseGame(pgn) {
  const g = new Chess();
  g.loadPgn(pgn.trim());
  const headers = g.getHeaders();
  const history = g.history({ verbose: true });
  if (!history.length) throw new Error("La partida no tiene jugadas.");
  // Relojes de chess.com: comentarios {[%clk 0:02:59.9]} tras cada jugada.
  let comments = new Map();
  try { comments = new Map(g.getComments().map((c) => [c.fen, c.comment])); } catch { /* sin comentarios */ }
  const clockAfter = (fen) => {
    const mm = comments.get(fen)?.match(/\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/);
    return mm ? Number(mm[1]) * 3600 + Number(mm[2]) * 60 + parseFloat(mm[3]) : null;
  };
  const tc = String(headers.TimeControl || "").match(/^(\d+)(?:\+(\d+(?:\.\d+)?))?$/);
  return {
    headers,
    timeControl: tc ? { base: Number(tc[1]), inc: Number(tc[2] || 0) } : null,
    startFen: history[0].before,
    moves: history.map((m) => ({
      san: m.san,
      uci: m.from + m.to + (m.promotion || ""),
      from: m.from,
      to: m.to,
      color: m.color,
      piece: m.piece,
      captured: m.captured || null,
      promotion: m.promotion || null,
      fenBefore: m.before,
      fenAfter: m.after,
      clock: clockAfter(m.after), // segundos que le quedan a quien movió (o null)
    })),
  };
}

export const fenAt = (game, i) => (i === 0 ? game.startFen : game.moves[i - 1].fenAfter);

/** Identificador estable de una partida (para la caché de análisis). */
export function gameKey(game) {
  const s = game.startFen + "|" + game.moves.map((m) => m.uci).join(" ");
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36) + "-" + game.moves.length;
}

/** Jugada UCI → SAN en una posición dada. */
export function uciToSan(fen, uci) {
  if (!uci) return null;
  try {
    const g = new Chess(fen);
    return g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
  } catch { return null; }
}

/**
 * Evalúa una posición. Puntuaciones desde las blancas:
 * { cp, mate, best, bestSan, pv, second: { move, san, cp, mate } | null, legal }
 */
export async function evaluate(engine, fen, { depth, multipv = 1 }) {
  const g = new Chess(fen);
  const sign = g.turn() === "w" ? 1 : -1;
  const legal = g.moves().length;
  if (g.isCheckmate()) return { cp: sign * scoreToCp({ mate: 0 }), mate: 0, best: null, terminal: "mate", legal };
  if (g.isDraw() || g.isStalemate()) return { cp: 0, mate: null, best: null, terminal: "draw", legal };
  const res = await engine.analyze(fen, { depth, multipv });
  const [top, second] = res.lines;
  if (!top) return { cp: 0, mate: null, best: res.best, legal };
  const best = top.move || res.best;
  return {
    cp: sign * scoreToCp(top),
    mate: top.mate == null ? null : sign * top.mate,
    best,
    bestSan: uciToSan(fen, best),
    pv: top.pv.slice(0, 12),
    second: second ? {
      move: second.move,
      san: uciToSan(fen, second.move),
      cp: sign * scoreToCp(second),
      mate: second.mate == null ? null : sign * second.mate,
    } : null,
    legal,
  };
}

/**
 * Analiza todas las posiciones en orden; llama a onEval(i, eval) con cada una.
 * La segunda línea (MultiPV 2) solo se calcula cuando la jugada de la partida
 * coincide con la mejor: es lo único que hace falta para detectar "gran jugada"
 * y así el análisis es casi el doble de rápido.
 */
export async function analyzeGame(game, engine, { depth, multipv = 1, onEval, isCancelled = () => false }) {
  engine.newGame();
  const evals = [];
  for (let i = 0; i <= game.moves.length; i++) {
    if (isCancelled()) return null;
    const fen = fenAt(game, i);
    let e = await evaluate(engine, fen, { depth, multipv: 1 });
    const played = game.moves[i];
    if (multipv > 1 && played && e.best === played.uci && e.legal > 1 && !isCancelled()) {
      const e2 = await evaluate(engine, fen, { depth: Math.max(10, depth - 4), multipv });
      e = { ...e, second: e2.second };
    }
    evals[i] = e;
    onEval?.(i, evals[i]);
  }
  return evals;
}
