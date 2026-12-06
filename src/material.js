// Recuento de material a partir de una posición (FEN).

export const PIECE_VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const START = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const ORDER = ["q", "r", "b", "n", "p"];

/**
 * Devuelve, para cada bando, las piezas que ha capturado al rival y sus puntos de material.
 * { w: { captured: ["q","p",...], points }, b: {...}, diff } — diff > 0: ventaja blanca.
 */
export function materialInfo(fen) {
  const board = fen.split(" ")[0];
  const count = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
  for (const ch of board) {
    const t = ch.toLowerCase();
    if (!(t in PIECE_VALUE)) continue;
    count[ch === t ? "b" : "w"][t]++;
  }
  const points = (c) => Object.entries(count[c]).reduce((s, [t, n]) => s + n * PIECE_VALUE[t], 0);
  // Piezas que faltan del rival = capturadas por este bando. Las coronaciones pueden
  // hacer que "falten" menos de cero; en ese caso no se muestran.
  const captured = (opp) => ORDER.flatMap((t) => Array(Math.max(0, START[t] - count[opp][t])).fill(t));
  const w = points("w"), b = points("b");
  return {
    w: { captured: captured("b"), points: w },
    b: { captured: captured("w"), points: b },
    diff: w - b,
  };
}
