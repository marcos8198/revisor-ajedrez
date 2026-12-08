// Importa el historial completo de partidas de chess.com (API pública) a la base de datos.
// Los meses ya terminados se descargan una sola vez; el mes actual se vuelve a leer siempre.
import { gameIdFromUrl, resultFor } from "./chesscom.js";
import { loadOpenings, openingFromPgn } from "./openings.js";
import { openingFamily } from "./openingnames.js";
import { getMeta, setMeta, put, keys } from "./db.js";

const API = "https://api.chess.com/pub/player";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, tries = 3) {
  for (let k = 0; ; k++) {
    let res;
    try { res = await fetch(url); }
    catch (e) {
      if (k >= tries - 1) throw new Error("Sin conexión con chess.com.");
      await sleep(1500 * (k + 1));
      continue;
    }
    if (res.status === 404) throw new Error("not-found");
    if (res.status === 429 && k < tries - 1) { await sleep(3000 * (k + 1)); continue; }
    if (!res.ok) throw new Error(`chess.com respondió con un error (${res.status}).`);
    return res.json();
  }
}

/** "…/games/2024/03" → true si ese mes ya terminó (con un día de margen). */
function monthFinished(url) {
  const m = url.match(/\/(\d{4})\/(\d{2})$/);
  if (!m) return false;
  const end = Date.UTC(Number(m[1]), Number(m[2]), 1) + 24 * 3600 * 1000;
  return Date.now() > end;
}

/** Partida de la API → registro de la base de datos (null si no es de `user` o no es ajedrez estándar). */
export function toRecord(g, user) {
  if (g.rules !== "chess" || !g.pgn) return null;
  const u = user.toLowerCase();
  const meWhite = g.white?.username?.toLowerCase() === u;
  if (!meWhite && g.black?.username?.toLowerCase() !== u) return null;
  const me = meWhite ? g.white : g.black, opp = meWhite ? g.black : g.white;
  const id = gameIdFromUrl(g.url);
  if (!id) return null;
  const result = resultFor(g, user);
  const opening = openingFromPgn(g.pgn);
  return {
    id,
    user: u,
    url: g.url,
    pgn: g.pgn,
    end: (g.end_time || 0) * 1000,
    timeClass: g.time_class || "",
    timeControl: g.time_control || "",
    rated: !!g.rated,
    color: meWhite ? "w" : "b",
    result,
    // Cómo terminó: si ganaste, el código del rival (checkmated, resigned, timeout, abandoned…).
    how: result === "win" ? opp.result : me.result,
    myRating: me.rating ?? null,
    oppName: opp.username,
    oppRating: opp.rating ?? null,
    opening,
    family: openingFamily(opening),
  };
}

/**
 * Descarga las partidas nuevas de `user`.
 * onProgress({ done, total, added }) tras cada mes. Devuelve { added, total }.
 */
export async function syncGames(user, { onProgress, isCancelled = () => false } = {}) {
  const u = user.toLowerCase();
  await loadOpenings();
  const { archives = [] } = await getJson(`${API}/${encodeURIComponent(u)}/games/archives`);
  const doneKey = `archives:${u}`;
  const finished = (await getMeta(doneKey)) || {};
  const todo = archives.filter((url) => !finished[url]).reverse(); // los más recientes primero
  const known = new Set(await keys("games"));
  let added = 0;
  onProgress?.({ done: 0, total: todo.length, added });
  for (let k = 0; k < todo.length; k++) {
    if (isCancelled()) break;
    const url = todo[k];
    let games = [];
    try { ({ games = [] } = await getJson(url)); }
    catch (e) { if (e.message !== "not-found") throw e; }
    const recs = games.map((g) => toRecord(g, u)).filter(Boolean);
    for (const r of recs) if (!known.has(r.id)) { known.add(r.id); added++; }
    await put("games", recs);
    if (monthFinished(url)) {
      finished[url] = true;
      await setMeta(doneKey, finished);
    }
    onProgress?.({ done: k + 1, total: todo.length, added });
  }
  await setMeta(`lastSync:${u}`, Date.now());
  return { added, total: known.size };
}
