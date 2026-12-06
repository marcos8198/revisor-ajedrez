// Acceso a partidas de chess.com.
// - API pública oficial (api.chess.com/pub): partidas terminadas con su PGN.
// - Endpoint de la web (www.chess.com/callback): solo para saber los jugadores,
//   la fecha y si una partida ya ha terminado a partir de su ID.

const API = "https://api.chess.com/pub/player";

async function getJson(url) {
  const res = await fetch(url);
  if (res.status === 404) throw new Error("not-found");
  if (!res.ok) throw new Error(`http-${res.status}`);
  return res.json();
}

const monthUrl = (user, y, m) => `${API}/${encodeURIComponent(user.toLowerCase())}/games/${y}/${String(m).padStart(2, "0")}`;

/** Últimas `n` partidas estándar de un usuario (más reciente primero). */
export async function recentGames(user, n = 20) {
  const { archives } = await getJson(`${API}/${encodeURIComponent(user.toLowerCase())}/games/archives`);
  const out = [];
  for (let i = archives.length - 1; i >= 0 && out.length < n; i--) {
    const { games } = await getJson(archives[i]);
    out.push(...games.filter((g) => g.rules === "chess").reverse());
  }
  return out.slice(0, n);
}

export const gameIdFromUrl = (url) => url.match(/(\d+)(?:[/?#]|$)/)?.[1] ?? null;

/** Resultado de la partida desde el punto de vista de `user`: "win" | "loss" | "draw". */
export function resultFor(game, user) {
  const me = game.white.username.toLowerCase() === user.toLowerCase() ? game.white : game.black;
  if (me.result === "win") return "win";
  const draws = ["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"];
  return draws.includes(me.result) ? "draw" : "loss";
}

/**
 * Busca el PGN de una partida a partir de su ID.
 * Devuelve { id, pgn, white, black } o lanza un error con un mensaje en español.
 */
export async function findGameById(id, type, user = "") {
  let info = null, blocked = true;
  for (const t of type ? [type] : ["live", "daily"]) {
    try {
      const res = await fetch(`https://www.chess.com/callback/${t}/game/${id}`);
      blocked = false;
      if (res.ok) { info = (await res.json()).game; type = t; break; }
    } catch { /* probamos el siguiente tipo */ }
  }
  // Fuera de la extensión (app) el navegador bloquea ese endpoint: buscamos en tus partidas.
  if (blocked) return findInUserGames(id, user);
  if (!info) throw new Error("No he encontrado esa partida en chess.com.");
  if (!info.isFinished) throw new Error("La partida aún no ha terminado. Solo se pueden revisar partidas acabadas.");

  const h = info.pgnHeaders;
  const end = new Date((info.endTime || Date.now() / 1000) * 1000);
  // Las partidas se archivan por mes de finalización; probamos ese mes y los vecinos.
  const months = [0, -1, 1].map((d) => {
    const dt = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + d, 1));
    return [dt.getUTCFullYear(), dt.getUTCMonth() + 1];
  });
  for (const user of [h.White, h.Black]) {
    for (const [y, m] of months) {
      try {
        const { games } = await getJson(monthUrl(user, y, m));
        const g = games.find((x) => gameIdFromUrl(x.url) === String(id));
        if (g) {
          if (g.rules !== "chess") throw new Error("Solo se pueden revisar partidas de ajedrez estándar.");
          return { id: String(id), pgn: g.pgn, white: h.White, black: h.Black };
        }
      } catch (e) {
        if (!/^(not-found|http-)/.test(e.message)) throw e;
      }
    }
  }
  throw new Error("La partida aún no aparece en la API de chess.com. Prueba de nuevo en un minuto.");
}

/** Busca la partida `id` entre las de los últimos meses de `user` (API pública). */
async function findInUserGames(id, user) {
  if (!user) throw new Error("Escribe primero tu usuario de chess.com para poder buscar tus partidas.");
  const { archives } = await getJson(`${API}/${encodeURIComponent(user.toLowerCase())}/games/archives`);
  for (const url of archives.slice(-3).reverse()) {
    const { games } = await getJson(url);
    const g = games.find((x) => gameIdFromUrl(x.url) === String(id));
    if (g) {
      if (g.rules !== "chess") throw new Error("Solo se pueden revisar partidas de ajedrez estándar.");
      return { id: String(id), pgn: g.pgn, white: g.white.username, black: g.black.username };
    }
  }
  throw new Error("No encuentro esa partida entre las tuyas. Si acaba de terminar, prueba de nuevo en un minuto; si no es tuya, pega su PGN.");
}

/** ID de partida en un enlace de chess.com (/game/123, /game/live/123, /game/daily/123), o null. */
export function gameLinkInfo(text) {
  const m = String(text || "").match(/chess\.com\/(?:[a-z]{2}\/)?game\/(?:(live|daily)\/)?(\d+)/i);
  return m ? { id: m[2], type: m[1] || null } : null;
}
