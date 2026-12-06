// Herramientas tácticas: reproducir líneas, contar material, detectar dobles ataques
// y piezas colgadas. Todo se basa en las líneas que calcula Stockfish.
import { Chess } from "../lib/chess.js/chess.js";
import { materialInfo, PIECE_VALUE } from "./material.js";

const VAL = { ...PIECE_VALUE, k: 100 };

/** Material desde el punto de vista de `color` (positivo = vas por delante). */
export const materialFor = (fen, color) => (color === "w" ? 1 : -1) * materialInfo(fen).diff;

/** Reproduce una lista de jugadas UCI. Devuelve las jugadas (verbose) que se pudieron hacer. */
export function playLine(fen, ucis = [], maxPlies = 99) {
  const g = new Chess(fen);
  const out = [];
  for (const u of ucis.slice(0, maxPlies)) {
    try {
      out.push(g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || "q" }));
    } catch { break; }
  }
  return out;
}

/**
 * Cambio de material para `color` al final de una línea (máximo `maxPlies` jugadas).
 * Conviene que la línea termine tras una jugada del rival, para no contar una
 * captura propia que luego se recupera.
 * Devuelve { final, min, moves }.
 */
export function materialSwing(fen, ucis, color, maxPlies = 6) {
  const start = materialFor(fen, color);
  const moves = playLine(fen, ucis, maxPlies);
  let min = 0;
  for (const m of moves) min = Math.min(min, materialFor(m.after, color) - start);
  const final = moves.length ? materialFor(moves.at(-1).after, color) - start : 0;
  return { final, min, moves };
}

/** Piezas valiosas del rival (o su rey) atacadas por la pieza que acaba de moverse. */
export function forkTargets(fen, uci) {
  const g = new Chess(fen);
  let m;
  try { m = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || "q" }); } catch { return []; }
  const me = m.color, opp = me === "w" ? "b" : "w";
  const myValue = VAL[m.promotion || m.piece];
  const targets = [];
  for (const row of g.board()) for (const sq of row) {
    if (!sq || sq.color !== opp || sq.type === "p") continue;
    if (!g.attackers(sq.square, me).includes(m.to)) continue;
    // Cuenta si es el rey, una pieza más valiosa que la atacante o una pieza sin defensa.
    const defended = g.attackers(sq.square, opp).length > 0;
    if (sq.type === "k" || VAL[sq.type] > myValue || !defended) targets.push(sq);
  }
  return targets.length >= 2 ? targets : [];
}

/**
 * ¿Queda la pieza movida "colgada"? (atacada por una pieza de menos valor, o atacada y sin defensa)
 */
export function isHanging(fen, uci) {
  const g = new Chess(fen);
  let m;
  try { m = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || "q" }); } catch { return false; }
  const piece = m.promotion || m.piece;
  if (piece === "p" || piece === "k") return false;
  const opp = m.color === "w" ? "b" : "w";
  const attackers = g.attackers(m.to, opp).map((s) => VAL[g.get(s).type]);
  if (!attackers.length) return false;
  const defenders = g.attackers(m.to, m.color).length;
  return Math.min(...attackers) < VAL[piece] || defenders === 0;
}

/** ¿Es un sacrificio? Entregas material que no recuperas enseguida. */
export function isSacrifice(fenBefore, uci, replyPv, color, minLoss = 2) {
  const line = [uci, ...(replyPv || [])];
  const { final, moves } = materialSwing(fenBefore, line, color, 5);
  if (final <= -minLoss) return true;
  // La pieza queda ofrecida aunque la mejor respuesta del rival no la tome.
  if (isHanging(fenBefore, uci) && moves.length >= 2 && !moves[1].captured) return true;
  return false;
}
