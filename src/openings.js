// Libro de aperturas (datos de lichess-org/chess-openings, CC0).
import { epd } from "./game.js";

let data = null;

export async function loadOpenings() {
  if (data) return data;
  const res = await fetch(new URL("../data/openings.json", import.meta.url));
  const json = await res.json();
  data = { names: json.names, book: new Set(json.book) };
  return data;
}

export const isBookFen = (fen) => !!data && data.book.has(epd(fen));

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
