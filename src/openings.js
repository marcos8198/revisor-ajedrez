// Libro de aperturas (datos de lichess-org/chess-openings, CC0).
import { epd } from "./game.js";
import { Chess } from "../lib/chess.js/chess.js";

let data = null;

export async function loadOpenings() {
  if (data) return data;
  const res = await fetch(new URL("../data/openings.json", import.meta.url));
  const json = await res.json();
  data = { names: json.names, book: new Set(json.book) };
  return data;
}

export const isBookFen = (fen) => !!data && data.book.has(epd(fen));

/** Jugadas (SAN) de un PGN, sin cabeceras, comentarios, variantes ni números. */
export function pgnSans(pgn, max = 999) {
  const body = String(pgn || "")
    .replace(/\{[^}]*\}/g, " ")      // comentarios (relojes de chess.com)
    .replace(/^\s*\[[^\]\n]*\]\s*$/gm, " ") // cabeceras
    .replace(/;[^\n]*/g, " ")
    .replace(/\$\d+/g, " ");
  // Variantes entre paréntesis (pueden anidarse).
  let s = body, prev;
  do { prev = s; s = s.replace(/\([^()]*\)/g, " "); } while (s !== prev);
  const out = [];
  for (let t of s.split(/\s+/)) {
    if (!t) continue;
    t = t.replace(/^\d+\.(\.\.)?/, "");
    if (!t || /^(1-0|0-1|1\/2-1\/2|\*)$/.test(t)) continue;
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Apertura de un PGN sin leer la partida entera (rápido para importar miles de partidas).
 * Devuelve el nombre del libro más profundo alcanzado o null. Requiere loadOpenings().
 */
export function openingFromPgn(pgn) {
  if (!data) return null;
  const g = new Chess();
  let name = null;
  for (const san of pgnSans(pgn, 36)) {
    try { g.move(san); } catch { break; }
    const k = epd(g.fen());
    const n = data.names[k];
    if (n) name = n;
    else if (!data.book.has(k)) break;
  }
  return name;
}

/** Jugadas de libro (UCI) desde una posición. */
export function bookMoves(fen) {
  if (!data) return [];
  const g = new Chess(fen);
  const out = [];
  for (const m of g.moves({ verbose: true })) {
    if (data.book.has(epd(m.after))) out.push(m.from + m.to + (m.promotion || ""));
  }
  return out;
}

/** Nombre de la apertura más profunda alcanzada por la partida. */
export function openingName(game) {
  if (!data) return null;
  let name = null;
  for (const m of game.moves) {
    const n = data.names[epd(m.fenAfter)];
    if (n) name = n;
    else if (!data.book.has(epd(m.fenAfter))) break;
  }
  return name;
}
