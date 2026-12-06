// Lista de partidas recientes (compartida por el popup y la página de revisión).
import { recentGames, resultFor, gameIdFromUrl } from "./chesscom.js";
import { escapeHtml } from "./format.js";

const TIME_CLASS = { bullet: "Bala", blitz: "Blitz", rapid: "Rápida", daily: "Diaria", classical: "Clásica" };
const RES_LABEL = { win: "G", loss: "P", draw: "T" };
const RES_TITLE = { win: "Ganada", loss: "Perdida", draw: "Tablas" };

/** Comprueba el usuario en chess.com y devuelve su nombre con mayúsculas correctas. */
export async function checkUser(value) {
  const res = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(value.trim().toLowerCase())}`);
  if (!res.ok) return null;
  return (await res.json()).username || value.trim();
}

/**
 * Pinta las últimas partidas de `user` dentro de `listEl`, con un texto de estado en `statusEl`.
 * Al hacer clic en una llama a onPick({ id, pgn, white, black, user }).
 */
export async function renderGameList({ user, listEl, statusEl, onPick, n = 20 }) {
  statusEl.textContent = "Cargando tus partidas…";
  listEl.innerHTML = "";
  let games;
  try {
    games = await recentGames(user, n);
  } catch {
    statusEl.textContent = "No he podido cargar las partidas. Revisa tu conexión.";
    return;
  }
  if (!games.length) { statusEl.textContent = "No hay partidas todavía."; return; }
  statusEl.textContent = "Elige una partida para revisarla:";
  listEl.innerHTML = games.map((g, i) => {
    const meWhite = g.white.username.toLowerCase() === user.toLowerCase();
    const opp = meWhite ? g.black : g.white;
    const r = resultFor(g, user);
    const date = new Date(g.end_time * 1000).toLocaleDateString("es-ES", { day: "numeric", month: "short" });
    return `<li class="game" data-i="${i}" tabindex="0">
      <span class="res ${r}" title="${RES_TITLE[r]}">${RES_LABEL[r]}</span>
      <div class="main">
        <div class="opp">vs ${escapeHtml(opp.username)} <span class="elo">(${opp.rating})</span></div>
        <div class="meta">${TIME_CLASS[g.time_class] || escapeHtml(g.time_class)} · ${date}</div>
      </div>
      <span class="color ${meWhite ? "white" : "black"}" title="Jugabas con ${meWhite ? "blancas" : "negras"}"></span>
      <span class="go">›</span>
    </li>`;
  }).join("");
  const pick = (li) => {
    const g = games[Number(li.dataset.i)];
    onPick({ id: gameIdFromUrl(g.url), pgn: g.pgn, white: g.white.username, black: g.black.username, user });
  };
  listEl.onclick = (e) => { const li = e.target.closest(".game"); if (li) pick(li); };
  listEl.onkeydown = (e) => { if (e.key === "Enter" && e.target.matches(".game")) pick(e.target); };
}
