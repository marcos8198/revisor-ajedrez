import { Chessboard, BORDER_TYPE, COLOR, INPUT_EVENT_TYPE } from "../lib/cm-chessboard/src/Chessboard.js";
import { withMoveHints } from "../src/movehints.js";
import { moveSound, playSound, soundOn, setSound } from "../src/sounds.js";
import { Arrows } from "../lib/cm-chessboard/src/extensions/arrows/Arrows.js";
import { Markers } from "../lib/cm-chessboard/src/extensions/markers/Markers.js";
import { Chess } from "../lib/chess.js/chess.js";
import { Engine } from "../src/engine.js";
import { parseGame, analyzeGame, evaluate, fenAt, gameKey } from "../src/game.js";
import { classifyMoves, gameAccuracy, winPercent } from "../src/classify.js";
import { loadOpenings, isBookFen, openingName } from "../src/openings.js";
import { CONFIG, CATEGORIES, CATEGORY_ORDER, BAD, KEY } from "../src/config.js";
import { toEs, evalText, escapeHtml } from "../src/format.js";
import { getUser, setUser, saveGame, loadGame, loadAnalysis, saveAnalysis, isExtension } from "../src/store.js";
import { materialInfo } from "../src/material.js";
import { checkUser, renderGameList } from "../src/gamelist.js";
import { findGameById, gameLinkInfo } from "../src/chesscom.js";
import { explainMove, claudePrompt, person } from "../src/explain.js";
import { aiAvailability, explainWithAI, summarizeGameWithAI, answerWithAI } from "../src/ai.js";
import { answerQuestion, suggestions } from "../src/ask.js";
import { buildReport, reportText } from "../src/report.js";
import { get as dbGet } from "../src/db.js";
import { storeAnalysis } from "../src/batch.js";
import { SUMMARY_VERSION } from "../src/insights.js";
import { speak, stopSpeaking, speechSupported, spanishVoices, onVoicesReady, voiceSettings, setVoiceSettings } from "../src/speech.js";

const $ = (id) => document.getElementById(id);
const TOUCH = matchMedia("(pointer: coarse)").matches; // móvil o tableta

const EXAMPLE_PGN = `[Event "Partida de ejemplo"]
[White "Blancas"]
[Black "Negras"]
[Result "0-1"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3# 0-1`;

// ---------- Estado ----------
const state = {
  game: null,
  pgn: "",
  evals: [],
  results: [],
  accuracy: { w: null, b: null },
  cur: 0,            // número de jugadas mostradas (0 = posición inicial)
  orientation: "w",
  analyzing: false,
  token: 0,
  retry: null,       // modo «reintentar»: { i, fen, color, tries, solved, msg, busy }
  ai: new Map(),     // explicaciones de la IA ya generadas, por jugada
  aiStatus: "unavailable",
  userSide: null,    // color con el que juegas tú ("w", "b") o null si no lo sabemos
  report: null,      // informe de la partida (src/report.js)
  reportSide: "w",   // bando del informe si no sabemos quién eres
  reportAI: null,    // resumen redactado por la IA de Chrome
  ask: null,         // pregunta y respuesta de la jugada actual: { cur, q, answer, loading, error, ai, step }
  sim: null,         // simulación de una línea en el tablero: { startFen, steps, k, timer, title }
  trying: null,      // «probar una jugada»: { fen, color }
};
let engine = null;
let myUser = "";       // tu usuario de chess.com
let currentId = null;  // ID de chess.com de la partida abierta (para guardarla en tu historial)
let pendingPly = null; // jugada a mostrar al abrir (?ply=N, desde el panel)
const params = new URLSearchParams(location.search);
const FROM_PANEL = params.get("from") === "panel";
if (FROM_PANEL) $("btn-new").textContent = "← Mi panel";
let board = null;

aiAvailability().then((a) => { state.aiStatus = a; if (state.game) renderComment(); });

// Estilos de las casillas marcadas según la categoría.
const MK = {};
{
  const css = [];
  for (const [key, c] of Object.entries(CATEGORIES)) {
    MK[key] = { to: { class: `mk-last mk-${key}`, slice: "markerSquare" },
                from: { class: `mk-last-from mk-${key}`, slice: "markerSquare" } };
    css.push(`.cm-chessboard .markers .marker.mk-${key}{fill:${c.color}}`);
  }
  MK.pending = { to: { class: "mk-last mk-pending", slice: "markerSquare" },
                 from: { class: "mk-last-from mk-pending", slice: "markerSquare" } };
  const style = document.createElement("style");
  style.textContent = css.join("\n");
  document.head.append(style);
}
const ARROW_BEST = { class: "arrow-best" };
const ARROW_THREAT = { class: "arrow-threat" };

// ---------- Iconos ----------
const BOOK_SVG = `<svg viewBox="0 0 24 24"><path d="M5 4.5A2.5 2.5 0 0 1 7.5 2H19v16H7.5a1.5 1.5 0 0 0 0 3H19v1H7.5A2.5 2.5 0 0 1 5 19.5z"/></svg>`;
function icon(cat) {
  if (!cat) return `<span class="ico placeholder"></span>`;
  const c = CATEGORIES[cat];
  const inner = c.glyph === "book" ? BOOK_SVG : c.glyph;
  return `<span class="ico" style="background:${c.color}" title="${c.label}">${inner}</span>`;
}

// ---------- Voz ----------
function renderVoiceControls() {
  if (!speechSupported()) return;
  const voices = spanishVoices();
  $("voice-box").hidden = false;
  const on = voiceSettings.enabled;
  $("btn-voice").textContent = on ? "🔊 Voz" : "🔇 Voz";
  $("btn-voice").classList.toggle("on", on);
  $("voice-select").hidden = !on || voices.length < 2;
  $("voice-rate").hidden = !on;
  $("voice-select").innerHTML = voices.map((v) =>
    `<option value="${escapeHtml(v.name)}"${v.name === voiceSettings.voice ? " selected" : ""}>${escapeHtml(v.name.replace(/^(Microsoft|Google)\s+/, "").replace(/\s*-\s*Spanish.*$/i, ""))} (${v.lang})</option>`
  ).join("");
  $("voice-rate").value = String(voiceSettings.rate);
}
onVoicesReady(renderVoiceControls);
renderVoiceControls();

function toggleVoice() {
  if (!speechSupported()) return;
  if (!spanishVoices().length) { toast("No hay voces en español instaladas en este ordenador."); }
  setVoiceSettings({ enabled: !voiceSettings.enabled });
  renderVoiceControls();
  if (voiceSettings.enabled) speakCurrent(0);
}
$("btn-voice").onclick = toggleVoice;

function renderSoundButton() {
  const on = soundOn();
  $("btn-sound").textContent = on ? "🔊 Sonido" : "🔇 Sonido";
  $("btn-sound").classList.toggle("on", on);
  $("btn-sound").setAttribute("aria-pressed", String(on));
}
$("btn-sound").onclick = () => { setSound(!soundOn()); renderSoundButton(); playSound("move"); };
renderSoundButton();
$("voice-select").onchange = (e) => { setVoiceSettings({ voice: e.target.value }); speakCurrent(0); };
$("voice-rate").onchange = (e) => { setVoiceSettings({ rate: Number(e.target.value) }); speakCurrent(0); };

/** Texto hablado de la jugada actual: «Cxb5 es un error. Lo mejor era…». */
function currentSpeech() {
  if (!state.game || state.retry) return "";
  const i = state.cur - 1;
  if (i < 0) return "Posición inicial.";
  const res = state.results[i];
  if (!res) return "";
  const P = person(state.game.moves[i].color, state.userSide);
  const plays = P.act("juegas", "juega", "juegan");
  const title = `${plays[0].toUpperCase() + plays.slice(1)} ${toEs(state.game.moves[i].san)}: ${CATEGORIES[res.category].phrase}.`;
  const ai = state.ai.get(i);
  if (ai) return `${title} ${ai}`;
  const ex = currentExplanation();
  return [title, ...(ex?.sentences || [])].join(" ");
}

function speakCurrent(delay = 250, force = false) {
  const text = currentSpeech();
  if (text) speak(text, { delay, force });
}

function toast(text) {
  const t = $("toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), 3500);
}

// ---------- Pantalla de entrada ----------
$("pgn").value = localStorage.getItem("ultimo-pgn") || "";

function showInputError(text) {
  $("input-error").textContent = text;
  $("input-error").hidden = false;
}

// Partida enviada desde el popup o el botón de chess.com (?id=...), o compartida
// con la app desde Android (?title=…&text=…&url=…, ver manifest.webmanifest).
(async () => {
  const q = params;
  const id = q.get("id");
  if (id) {
    const g = await loadGame(id);
    currentId = id;
    pendingPly = Number(q.get("ply")) || null;
    if (FROM_PANEL) history.replaceState({ review: true, fromPanel: true }, "", location.href);
    if (g) start(g.pgn, { user: g.user });
    else showInputError("No he encontrado esa partida. Elígela en «Tus partidas».");
    return;
  }
  const shared = ["url", "text", "title"].map((k) => q.get(k) || "").join("\n").trim();
  if (!shared) return;
  history.replaceState(null, "", location.pathname);
  await openShared(shared);
  if (FROM_PANEL) $("btn-new").hidden = true;
})();

/** Abre un enlace de chess.com o un PGN (compartido o pegado). */
async function openShared(text) {
  const link = gameLinkInfo(text);
  if (!link) {
    if (/\b1\.\s*\S/.test(text)) {
      history.pushState({ review: true }, "", location.pathname);
      return start(text, { user: myUser || (await getUser()) });
    }
    $("pgn").value = text;
    return showInputError("Eso no parece una partida. Comparte el enlace de una partida de chess.com o pega su PGN.");
  }
  const user = myUser || (await getUser());
  $("input-error").hidden = true;
  toast("Buscando la partida en chess.com…");
  try {
    const game = { ...(await findGameById(link.id, link.type, user)), user };
    await saveGame(game);
    openGame(game);
  } catch (e) {
    showInputError(e.message || "No he podido cargar esa partida.");
  }
}

/** Abre la revisión de una partida guardada, con entrada en el historial (botón «atrás»). */
function openGame(game) {
  currentId = game.id;
  history.pushState({ review: true }, "", `?id=${encodeURIComponent(game.id)}`);
  start(game.pgn, { user: game.user });
}

// ---------- Tus partidas ----------
async function initMine() {
  myUser = await getUser();
  myUser ? showMine() : showUserForm();
}
function showUserForm() {
  $("user-form").hidden = false;
  $("mine-list").hidden = true;
  $("btn-change-user").hidden = true;
  $("user-input").value = myUser;
}
function showMine() {
  $("user-form").hidden = true;
  $("mine-list").hidden = false;
  $("btn-change-user").hidden = false;
  $("btn-change-user").textContent = `${myUser} ✎`;
  renderGameList({
    user: myUser,
    listEl: $("mine-games"),
    statusEl: $("mine-status"),
    onPick: async (game) => {
      await saveGame(game);
      openGame(game);
    },
  });
}
$("btn-change-user").onclick = showUserForm;
$("user-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("user-error").hidden = true;
  const name = await checkUser($("user-input").value);
  if (!name) {
    $("user-error").textContent = "No encuentro ese usuario en chess.com.";
    $("user-error").hidden = false;
    return;
  }
  myUser = name;
  await setUser(name);
  showMine();
});
initMine();
$("btn-example").onclick = () => { $("pgn").value = EXAMPLE_PGN; };
$("btn-analyze").onclick = () => {
  const text = $("pgn").value;
  if (gameLinkInfo(text)) return openShared(text);
  history.pushState({ review: true }, "", location.pathname);
  start(text, { user: myUser });
};
function closeReview() {
  state.token++; // cancela el análisis en curso
  stopSpeaking();
  exitRetry(false);
  exitSim(false);
  exitTry(false);
  $("review-view").hidden = true;
  $("report").hidden = true;
  $("input-view").hidden = false;
  $("btn-new").hidden = true;
}
$("btn-new").onclick = () => {
  // Abierta desde el panel: «atrás» vuelve al panel.
  if (history.state?.fromPanel) return document.referrer.includes("/panel/") ? history.back() : location.assign("../panel/panel.html#partidas");
  if (history.state?.review) return history.back(); // el popstate cierra la revisión
  closeReview();
  history.replaceState(null, "", location.pathname);
};
// Botón «atrás» del móvil o del navegador: de la revisión vuelve a la lista.
addEventListener("popstate", () => {
  if (!history.state?.review && !$("review-view").hidden) closeReview();
});

async function start(pgn, { user = "" } = {}) {
  const err = $("input-error");
  err.hidden = true;
  let game;
  try {
    game = parseGame(pgn);
  } catch (e) {
    err.textContent = "No he podido leer la partida. Revisa que sea un PGN válido.";
    err.hidden = false;
    if (history.state?.review) history.back();
    return;
  }
  localStorage.setItem("ultimo-pgn", pgn);
  await loadOpenings();

  // Tus piezas siempre abajo. Si la partida no trae usuario, usamos el guardado.
  if (!user) user = myUser || (await getUser());
  const orientation = sideOf(game, user) || "w";
  state.userSide = sideOf(game, user);
  // Si aún no sabemos quién eres, lo preguntamos una vez (y se recuerda).
  $("who").hidden = !!user;
  if (!user) renderWhoBanner(game);
  exitRetry(false);
  exitSim(false);
  exitTry(false);
  $("ask-input").value = "";
  Object.assign(state, { ask: null, game, pgn, evals: [], results: [], accuracy: { w: null, b: null }, cur: 0, ai: new Map(), report: null, reportAI: null });
  const token = ++state.token;

  $("input-view").hidden = true;
  $("review-view").hidden = false;
  $("btn-new").hidden = false;

  if (!board) createBoard();
  if (orientation !== state.orientation) {
    state.orientation = orientation;
    await board.setOrientation(orientation === "w" ? COLOR.white : COLOR.black);
  }

  // ¿Ya la habíamos analizado? Entonces se abre al instante.
  const key = `${gameKey(game)}-d${CONFIG.depth}-v${CONFIG.cacheVersion}`;
  const cached = await loadAnalysis(key).catch(() => null);
  if (cached?.evals?.length === game.moves.length + 1) {
    state.evals = cached.evals;
    state.analyzing = false;
    recompute();
    renderAll();
    jumpToPending();
    recordHistory();
    return;
  }

  renderAll();
  jumpToPending();
  engine ??= new Engine();
  state.analyzing = true;
  renderProgress();
  const evals = await analyzeGame(game, engine, {
    depth: CONFIG.depth,
    multipv: CONFIG.multipv,
    isCancelled: () => token !== state.token,
    onEval: (i, e) => {
      if (token !== state.token) return;
      state.evals[i] = e;
      recompute();
      renderProgress();
      renderMoves();
      renderGraph();
      if (i === state.cur || i === state.cur - 1 || i === state.cur + 1) renderPosition(false);
    },
  });
  if (token !== state.token || !evals) return;
  state.analyzing = false;
  recompute();
  renderAll();
  saveAnalysis(key, evals).catch(() => {});
  recordHistory();
}

/** Abre la partida en la jugada pedida (?ply=N). */
function jumpToPending() {
  if (!pendingPly || !state.game) return;
  const n = Math.min(pendingPly, state.game.moves.length);
  pendingPly = null;
  goTo(n, false);
}

/** Si la partida está en tu historial (panel), guarda también su resumen para las estadísticas. */
async function recordHistory() {
  const id = currentId;
  if (!id || state.analyzing || !state.game) return;
  try {
    const rec = await dbGet("games", id);
    if (!rec || state.evals.length !== state.game.moves.length + 1) return;
    const old = await dbGet("analyses", id);
    if (old && !old.failed && old.v === SUMMARY_VERSION && (old.depth || 0) >= CONFIG.depth) return;
    await storeAnalysis(rec, state.game, state.evals, state.results, CONFIG.depth);
  } catch (err) {
    console.warn("No se pudo guardar el análisis en el historial", err);
  }
}

/** Color con el que juega `user` en la partida ("w", "b") o null si no juega. */
function sideOf(game, user) {
  if (!user) return null;
  const u = user.toLowerCase();
  if ((game.headers.White || "").toLowerCase() === u) return "w";
  if ((game.headers.Black || "").toLowerCase() === u) return "b";
  return null;
}

function renderWhoBanner(game) {
  const h = game.headers;
  const btn = (c, name) => name
    ? `<button data-side="${c}" data-name="${escapeHtml(name)}"><span class="swatch ${c}"></span>${escapeHtml(name)}</button>` : "";
  $("who").innerHTML = `<span class="q">¿Cuál eres tú?</span>${btn("w", h.White)}${btn("b", h.Black)}
    <button class="skip" data-side="none">Ninguno</button>`;
}

$("who").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-side]");
  if (!b) return;
  $("who").hidden = true;
  if (b.dataset.side === "none") return;
  myUser = b.dataset.name;
  state.userSide = b.dataset.side;
  state.ai = new Map(); // las explicaciones de la IA cambian de persona
  state.reportAI = null;
  makeReport();
  renderReport();
  renderMoves();
  renderGraph();
  renderMoments();
  await setUser(myUser);
  if (!$("mine-card").hidden) showMine();
  const side = b.dataset.side;
  if (side !== state.orientation) {
    state.orientation = side;
    renderPlayers();
    renderEvalBar(state.evals[state.cur]);
    board.setOrientation(side === "w" ? COLOR.white : COLOR.black).then(() => {
      if (state.retry) enterRetry(state.retry.i); else renderPosition(false);
    });
  }
  toast(`Guardado: eres ${myUser}. Tus piezas saldrán siempre abajo.`);
});

function recompute() {
  state.results = classifyMoves(state.game, state.evals, isBookFen);
  state.accuracy = gameAccuracy(state.game, state.evals, state.results);
  if (!state.analyzing) makeReport();
}

function makeReport() {
  const { game, evals, results } = state;
  if (!game || state.analyzing || evals.length !== game.moves.length + 1 || results.some((r) => !r)) { state.report = null; return; }
  try {
    state.report = buildReport(game, evals, results, state.accuracy, state.userSide || state.reportSide, openingName(game));
  } catch (err) {
    console.error("No se pudo crear el informe", err);
    state.report = null;
  }
}

// ---------- Tablero ----------
function createBoard() {
  board = new Chessboard($("board"), {
    position: state.game.startFen,
    assetsUrl: "../lib/cm-chessboard/assets/",
    style: {
      cssClass: "revisor",
      borderType: BORDER_TYPE.none,
      showCoordinates: true,
      pieces: { file: "pieces/staunty.svg" },
      animationDuration: 220,
    },
    extensions: [{ class: Arrows }, { class: Markers, props: { autoMarkers: null } }],
  });
}

function goTo(i, animate = true) {
  if (state.retry) exitRetry(false);
  exitSim(false);
  exitTry(false);
  const n = state.game.moves.length;
  const prev = state.cur;
  state.cur = Math.max(0, Math.min(n, i));
  if (state.cur !== prev) { state.ask = null; $("ask-input").value = ""; }
  if (animate && Math.abs(state.cur - prev) === 1) moveSound(state.game.moves[Math.max(state.cur, prev) - 1]);
  renderPosition(animate);
  renderMoves();
  renderGraph();
  renderMoments();
  speakCurrent();
}

// ---------- Render ----------
function renderAll() {
  renderReport();
  renderPlayers();
  renderPosition(false);
  renderProgress();
  renderMoments();
  renderSummary();
  renderMoves();
  renderGraph();
}

const GLYPH = { q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };

function renderPlayers() {
  const h = state.game.headers;
  const mat = materialInfo(fenAt(state.game, state.cur));
  const player = (c) => {
    const name = c === "w" ? h.White : h.Black;
    const elo = c === "w" ? h.WhiteElo : h.BlackElo;
    const acc = state.accuracy[c];
    const adv = c === "w" ? mat.diff : -mat.diff;
    const groups = {};
    for (const t of mat[c].captured) groups[t] = (groups[t] || "") + GLYPH[t];
    const captured = Object.values(groups).map((g) => `<span class="cap-group">${g}</span>`).join("");
    return `<span class="swatch ${c}"></span>${escapeHtml(name || (c === "w" ? "Blancas" : "Negras"))}` +
      (elo ? ` <span class="elo">(${escapeHtml(elo)})</span>` : "") +
      `<span class="captured ${c === "w" ? "of-black" : "of-white"}" title="Piezas capturadas">${captured}</span>` +
      (adv > 0 ? `<span class="adv" title="Ventaja de material">+${adv}</span>` : "") +
      (acc != null && !state.analyzing ? `<span class="acc-pill" title="Precisión">${acc.toFixed(1)}%</span>` : "");
  };
  const top = state.orientation === "w" ? "b" : "w";
  $("player-top").innerHTML = player(top);
  $("player-bottom").innerHTML = player(state.orientation);
}

function currentExplanation() {
  const i = state.cur - 1;
  if (i < 0 || !state.results[i]) return null;
  return explainMove(state.game, i, state.evals, state.results, openingName(state.game), state.userSide);
}

function renderPosition(animate) {
  const { game, cur, evals, results } = state;
  const fen = fenAt(game, cur);
  board.setPosition(fen, animate);
  board.removeArrows();
  board.removeMarkers();
  $("badges").innerHTML = "";

  const move = game.moves[cur - 1];
  const res = results[cur - 1];
  if (move) {
    const mk = res ? MK[res.category] : MK.pending;
    board.addMarker(mk.from, move.from);
    board.addMarker(mk.to, move.to);
    if (res) placeBadge(move.to, res.category);
    const prev = evals[cur - 1];
    if (res && !res.isBest && !["book", "forced"].includes(res.category) && prev?.best) {
      board.addArrow(ARROW_BEST, prev.best.slice(0, 2), prev.best.slice(2, 4));
    }
    // Flecha roja: la respuesta del rival que castiga tu error.
    if (res && BAD.includes(res.category)) {
      const ex = currentExplanation();
      if (ex?.threat) board.addArrow(ARROW_THREAT, ex.threat.slice(0, 2), ex.threat.slice(2, 4));
    }
  }
  renderEvalBar(evals[cur]);
  renderComment();
  renderPlayers();
  renderAsk();
}

function placeBadge(square, cat) {
  let f = square.charCodeAt(0) - 97, r = Number(square[1]) - 1;
  if (state.orientation === "b") { f = 7 - f; r = 7 - r; }
  const el = document.createElement("div");
  el.className = "badge";
  el.style.left = `${(f + 1) * 12.5}%`;
  el.style.top = `${(7 - r) * 12.5}%`;
  el.innerHTML = icon(cat);
  $("badges").append(el);
}

function renderEvalBar(e) {
  const bar = $("evalbar");
  bar.classList.toggle("flipped", state.orientation === "b");
  const val = $("evalbar-val");
  if (!e) { $("evalbar-fill").style.height = "50%"; val.textContent = ""; return; }
  const w = e.terminal === "mate" ? (e.cp > 0 ? 100 : 0) : winPercent(e.cp);
  $("evalbar-fill").style.height = `${w}%`;
  val.textContent = evalText(e).replace(/^[+−]/, "");
  val.className = "evalbar-val " + (w >= 50 ? "bottom" : "top");
}

const moveLabel = (i) => {
  const m = state.game.moves[i];
  return `${Math.floor(i / 2) + 1}${m.color === "w" ? "." : "…"} ${toEs(m.san)}`;
};

function renderComment() {
  if (state.retry) return renderRetry();
  const { cur, evals, results } = state;
  const box = $("comment");
  if (cur === 0) {
    const rp = state.report;
    box.innerHTML = rp
      ? `<div class="head"><div class="text"><div class="title">${escapeHtml(rp.title)}</div>
        <div class="detail">${rp.story[0] || ""}</div></div></div>
        <div class="actions"><button class="chip-btn primary-chip" data-act="report">📋 Ver el informe completo</button>
        <button class="chip-btn" data-act="first-key">⭐ Ir a la primera jugada clave</button></div>`
      : `<div class="head"><div class="text"><div class="title">Posición inicial</div>
        <div class="detail">${TOUCH ? "Usa los botones ◀ ▶ o toca una jugada de la lista" : "Usa ← → del teclado o haz clic en las jugadas"} para recorrer la partida.</div></div></div>`;
    return;
  }
  const i = cur - 1;
  const res = results[i];
  if (!res) {
    box.innerHTML = `<div class="head">${icon(null)}<div class="text"><div class="title">${moveLabel(i)}</div>
      <div class="detail">Analizando esta jugada…</div></div></div>`;
    return;
  }
  const ex = currentExplanation();
  const P = person(state.game.moves[i].color, state.userSide);
  const lostTxt = (() => {
    const n = res.pointsLost >= 9.95 ? "más de 10" : res.pointsLost.toFixed(1).replace(".", ",");
    const verb = P.act("pierdes", "pierde", "pierden");
    return `${verb[0].toUpperCase() + verb.slice(1)} ${n} puntos (${evalText(evals[i])} → ${evalText(evals[cur])})`;
  })();
  const key = state.report?.keyMoves.find((k) => k.i === i);
  let html = `<div class="who-tag ${P.isMe ? "me" : "them"}">${P.label}</div>${key ? `<div class="key-tag k-${key.cls}">⭐ Jugada clave · ${key.tag}</div>` : ""}<div class="head">${icon(res.category)}
      <div class="text"><div class="title">${moveLabel(i)} ${CATEGORIES[res.category].phrase}</div>
      ${res.pointsLost >= 0.1 && !["book", "forced"].includes(res.category)
        ? `<div class="detail">${lostTxt}</div>` : ""}
      </div><span class="eval">${evalText(evals[cur])}</span></div>`;
  if (ex?.sentences.length) html += `<ul class="explain">${ex.sentences.map((s) => `<li>${s}</li>`).join("")}</ul>`;
  if (ex?.bestLine) html += `<div class="bestline">Mejor línea: <b>${ex.bestLine}</b></div>`;

  // Botones
  const actions = [];
  if (BAD.includes(res.category)) {
    actions.push(`<button class="chip-btn primary-chip" data-act="retry" ${state.analyzing ? "disabled title=\"Espera a que termine el análisis\"" : ""}>↺ Reintentar</button>`);
  }
  if (!["book", "forced"].includes(res.category) && state.aiStatus !== "unavailable" && !state.ai.has(i)) {
    actions.push(`<button class="chip-btn" data-act="ai" title="Redacta la explicación con la IA integrada de Chrome (gratis y local)">✨ Explicar con IA</button>`);
  }
  if (speechSupported()) actions.push(`<button class="chip-btn" data-act="listen" title="Leer esta jugada en voz alta">🔊 Escuchar</button>`);
  actions.push(`<button class="chip-btn" data-act="claude" title="Copia la jugada y la partida para preguntar en claude.ai">Preguntar a Claude</button>`);
  html += `<div class="actions">${actions.join("")}</div>`;
  const ai = state.ai.get(i);
  if (ai) html += `<div class="ai-text"><span class="ai-label">✨ IA DE CHROME</span>${escapeHtml(ai)}</div>`;
  box.innerHTML = html;
}

$("comment").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-act]");
  if (!b || b.disabled) return;
  const act = b.dataset.act;
  if (act === "retry") enterRetry(state.cur - 1);
  if (act === "claude") copyForClaude(state.cur - 1);
  if (act === "listen") speakCurrent(0, true);
  if (act === "ai") runAI(state.cur - 1, b);
  if (act === "solution") showSolution();
  if (act === "exit-retry") exitRetry(true);
  if (act === "retry-again") enterRetry(state.retry.i);
  if (act === "next-error") nextKeyMoment(true);
  if (act === "report") showReport();
  if (act === "first-key") { const k = keyMoments()[0]; if (k != null) goTo(k + 1); }
});

// ---------- IA de Chrome ----------
async function runAI(i, btn) {
  const ex = explainMove(state.game, i, state.evals, state.results, openingName(state.game), state.userSide);
  btn.disabled = true;
  btn.textContent = state.aiStatus === "available" ? "✨ Pensando…" : "✨ Preparando la IA…";
  const box = $("comment");
  let out = box.querySelector(".ai-text");
  if (!out) {
    out = document.createElement("div");
    out.className = "ai-text";
    box.append(out);
  }
  out.innerHTML = `<span class="ai-label">✨ IA DE CHROME</span>…`;
  try {
    const text = await explainWithAI(
      { moveText: moveLabel(i), who: ex.who, label: CATEGORIES[state.results[i].category].label, facts: ex.facts, bestLine: ex.bestLine },
      (t) => { if (state.cur - 1 === i) out.innerHTML = `<span class="ai-label">✨ IA DE CHROME</span>${escapeHtml(t)}`; },
      (p) => { btn.textContent = `✨ Descargando la IA… ${Math.round(p * 100)}%`; },
    );
    state.aiStatus = "available";
    state.ai.set(i, text);
    if (state.cur - 1 === i) { renderComment(); speakCurrent(0); }
  } catch (err) {
    out.innerHTML = `<span class="ai-label">✨ IA DE CHROME</span>No se ha podido usar la IA de Chrome (${escapeHtml(err.message || err)}). Las explicaciones de arriba siguen siendo válidas.`;
    btn.disabled = false;
    btn.textContent = "✨ Explicar con IA";
  }
}

// ---------- Preguntar a Claude ----------
async function copyForClaude(i) {
  const text = claudePrompt(state.game, i, state.evals, state.results, state.pgn, state.userSide);
  try {
    await navigator.clipboard.writeText(text);
    toast("Copiado. Se abre claude.ai: pega el texto y envíalo.");
    setTimeout(() => window.open("https://claude.ai/new", "_blank"), 600);
  } catch {
    toast("No he podido copiar al portapapeles.");
  }
}

// ---------- Preguntas sobre la jugada ----------
const askCtx = () => ({
  game: state.game, evals: state.evals, results: state.results, cur: state.cur, userSide: state.userSide,
  evaluateFen: (fen) => evaluate(engine ??= new Engine(), fen, { depth: CONFIG.depth }),
});
const balChip = (b) => (b === 0 ? `<span class="bal zero">=</span>`
  : `<span class="bal ${b > 0 ? "plus" : "minus"}" title="Material respecto al principio de la línea">${b > 0 ? "+" : "−"}${Math.abs(b)}</span>`);

function renderAsk() {
  const box = $("ask");
  if (!state.game || $("review-view").hidden) { box.hidden = true; return; }
  box.hidden = false;
  const ready = !state.analyzing && !!state.evals[state.cur] && (state.cur === 0 || !!state.results[state.cur - 1]);
  $("ask-send").disabled = !ready || !!state.ask?.loading;
  $("ask-try").disabled = !ready || !!state.ask?.loading;
  $("ask-input").placeholder = ready
    ? "Ej.: ¿Por qué ganaba 4 puntos con Cxe5? · ¿Y si juego el caballo a g5? · ¿Qué amenaza mi rival?"
    : "Podrás preguntar cuando termine el análisis…";
  $("ask-try").textContent = state.trying ? "✕ Cancelar" : state.cur === 0 ? "♟ Probar una jugada en el tablero"
    : `♟ Probar otra jugada en lugar de ${toEs(state.game.moves[state.cur - 1].san)}`;
  if (state.trying) $("ask-try").disabled = false;
  $("ask-sugg").innerHTML = ready && !state.trying
    ? suggestions(askCtx()).map((q) => `<button class="chip-btn sugg" data-q="${escapeHtml(q)}">${escapeHtml(q)}</button>`).join("") : "";
  renderAskAnswer();
}

function renderAskAnswer() {
  const out = $("ask-answer");
  const a = state.ask;
  if (state.trying) {
    const who = state.trying.color === "w" ? "blancas" : "negras";
    out.innerHTML = `<div class="ask-box try-hint">♟ <b>Mueve una pieza en el tablero</b> (juegan las ${who}). Te enseño qué habría pasado después, según Stockfish.</div>`;
    return;
  }
  if (!a || a.cur !== state.cur) { out.innerHTML = ""; return; }
  if (a.loading) { out.innerHTML = `<div class="ask-box"><div class="ask-q">«${escapeHtml(a.q)}»</div><div class="muted">Calculando con Stockfish…</div></div>`; return; }
  if (a.error) { out.innerHTML = `<div class="ask-box"><div class="ask-q">«${escapeHtml(a.q)}»</div><div class="error">${escapeHtml(a.error)}</div></div>`; return; }
  const r = a.answer;
  const simK = state.sim?.source === a ? state.sim.k : -1;
  let html = `<div class="ask-box"><div class="ask-q">«${escapeHtml(a.q)}»</div>`;
  if (r.title) html += `<div class="ask-a-title">${escapeHtml(r.title)}</div>`;
  const [first, ...rest] = r.paragraphs;
  const intro = r.line?.steps.length ? r.paragraphs.filter((p) => !/^<b>Balance|^Al final|^Ojo|capturas?:|capturan:|^En cambio|^Comparada|^Lo mejor era/.test(p)) : r.paragraphs;
  const after = r.paragraphs.filter((p) => !intro.includes(p));
  html += intro.map((p) => `<p>${p}</p>`).join("");
  if (r.line?.steps.length) {
    html += `<ol class="ask-steps">${r.line.steps.map((s, k) => `
      <li><button class="ask-step${simK === k + 1 ? " current" : ""}" data-step="${k + 1}">
        <span class="lbl">${escapeHtml(s.label)}</span><span class="txt">${s.text}</span>${s.capture || k === r.line.steps.length - 1 ? balChip(s.bal) : "<span></span>"}</button></li>`).join("")}</ol>`;
  }
  html += after.map((p) => `<p>${p}</p>`).join("");
  if (r.choices) html += `<div class="actions">${r.choices.map((c) => `<button class="chip-btn" data-q="${escapeHtml(c.q)}">${escapeHtml(c.text)}</button>`).join("")}</div>`;
  if (r.notes.length) html += r.notes.map((n) => `<div class="ask-note">${n}</div>`).join("");
  const actions = [];
  if (r.line?.steps.length) actions.push(`<button class="chip-btn primary-chip" data-aact="sim">▶ Ver en el tablero</button>`);
  if (r.facts.length && state.aiStatus !== "unavailable" && !a.ai) actions.push(`<button class="chip-btn" data-aact="ai">✨ Redactar con IA</button>`);
  if (speechSupported() && r.facts.length) actions.push(`<button class="chip-btn" data-aact="listen">🔊 Escuchar</button>`);
  actions.push(`<button class="chip-btn" data-aact="claude" title="Copia tu pregunta, la jugada y la partida para preguntar en claude.ai">Preguntar a Claude</button>`);
  html += `<div class="actions">${actions.join("")}</div>`;
  if (a.ai) html += `<div class="ai-text"><span class="ai-label">✨ IA DE CHROME</span>${escapeHtml(a.ai)}</div>`;
  html += `</div>`;
  out.innerHTML = html;
}

async function askQuestion(q) {
  q = q.trim();
  if (!q || !state.game) return;
  exitSim(false);
  exitTry(false);
  const a = { cur: state.cur, q, loading: true };
  state.ask = a;
  renderAsk();
  try {
    a.answer = await answerQuestion(q, askCtx());
  } catch (err) {
    a.error = err.message || String(err);
  }
  a.loading = false;
  if (state.ask !== a) return;
  renderAsk();
  if (a.answer) {
    if (voiceSettings.enabled) speak(a.answer.facts.slice(0, 3).join(" "), { delay: 0 });
  }
}

$("ask-form").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!$("ask-send").disabled) askQuestion($("ask-input").value);
});
$("ask-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("ask-form").requestSubmit(); }
});
$("ask").addEventListener("click", (e) => {
  const qb = e.target.closest("button[data-q]");
  if (qb && !qb.disabled) { $("ask-input").value = qb.dataset.q; askQuestion(qb.dataset.q); return; }
  const st = e.target.closest("button[data-step]");
  if (st) { startSim(state.ask, Number(st.dataset.step)); return; }
  const b = e.target.closest("button[data-aact]");
  if (!b || b.disabled) return;
  const act = b.dataset.aact;
  if (act === "sim") startSim(state.ask, 0, true);
  if (act === "listen") speak(state.ask.answer.facts.join(" "), { delay: 0, force: true });
  if (act === "ai") runAskAI(state.ask, b);
  if (act === "claude") copyQuestionForClaude(state.ask);
});
$("ask-try").onclick = () => (state.trying ? exitTry(true) : startTry());

async function runAskAI(a, btn) {
  btn.disabled = true;
  btn.textContent = state.aiStatus === "available" ? "✨ Pensando…" : "✨ Preparando la IA…";
  const box = $("ask-answer").querySelector(".ask-box");
  const out = document.createElement("div");
  out.className = "ai-text";
  out.innerHTML = `<span class="ai-label">✨ IA DE CHROME</span>…`;
  box?.append(out);
  try {
    const text = await answerWithAI(a.q, a.answer.facts,
      (t) => { out.innerHTML = `<span class="ai-label">✨ IA DE CHROME</span>${escapeHtml(t)}`; },
      (p) => { btn.textContent = `✨ Descargando la IA… ${Math.round(p * 100)}%`; });
    state.aiStatus = "available";
    a.ai = text;
    if (state.ask === a) renderAskAnswer();
  } catch (err) {
    out.innerHTML = `<span class="ai-label">✨ IA DE CHROME</span>No se ha podido usar la IA de Chrome (${escapeHtml(err.message || err)}).`;
    btn.disabled = false;
    btn.textContent = "✨ Redactar con IA";
  }
}

async function copyQuestionForClaude(a) {
  const i = state.cur > 0 ? state.cur - 1 : null;
  const base = claudePrompt(state.game, i, state.evals, state.results, state.pgn, state.userSide);
  const extra = a.answer?.facts.length ? `\nLo que me ha calculado Stockfish:\n${a.answer.facts.map((f) => "- " + f).join("\n")}\n` : "";
  const text = base.replace("\nPartida (PGN):", `\nMI PREGUNTA CONCRETA: ${a.q}\n${extra}\nPartida (PGN):`);
  try {
    await navigator.clipboard.writeText(text);
    toast("Copiado. Se abre claude.ai: pega el texto y envíalo.");
    setTimeout(() => window.open("https://claude.ai/new", "_blank"), 600);
  } catch {
    toast("No he podido copiar al portapapeles.");
  }
}

// ---------- Probar una jugada en el tablero ----------
function startTry() {
  if (state.retry) exitRetry(false);
  exitSim(false);
  const i = state.cur - 1;
  const fen = i >= 0 ? state.game.moves[i].fenBefore : state.game.startFen;
  const color = fen.split(" ")[1];
  state.trying = { fen, color };
  board.disableMoveInput();
  board.setPosition(fen, false);
  board.removeArrows();
  board.removeMarkers();
  $("badges").innerHTML = "";
  renderEvalBar(state.evals[Math.max(0, i)]);
  board.enableMoveInput(withMoveHints(onTryInput, () => state.trying?.fen), color === "w" ? COLOR.white : COLOR.black);
  renderAsk();
  scrollBoardIntoView();
}

function exitTry(rerender = true) {
  if (!state.trying) return;
  state.trying = null;
  board?.disableMoveInput();
  if (rerender) renderPosition(false);
}

function onTryInput(event) {
  const t = state.trying;
  if (!t) return false;
  if (event.type === INPUT_EVENT_TYPE.moveInputStarted) return true;
  if (event.type === INPUT_EVENT_TYPE.validateMoveInput) {
    const g = new Chess(t.fen);
    let mv;
    try { mv = g.move({ from: event.squareFrom, to: event.squareTo, promotion: "q" }); } catch { return false; }
    if (/[kqep]/.test(mv.flags)) event.fenAfter = g.fen();
    moveSound(mv);
    setTimeout(() => {
      const q = `¿Y si juego ${toEs(mv.san)}?`;
      $("ask-input").value = q;
      state.trying = null;
      board.disableMoveInput();
      askQuestion(q).then(() => {
        if (state.ask?.q === q && state.ask.answer?.line?.steps.length) startSim(state.ask, 1);
        else if (!state.sim && !state.trying) renderPosition(false);
      });
    }, 50);
    return true;
  }
  return true;
}

// ---------- Simulación de una línea ----------
function scrollBoardIntoView() {
  const el = document.querySelector(".board-col");
  const r = el.getBoundingClientRect();
  if (r.top < 0 || r.top > innerHeight * 0.5) el.scrollIntoView({ behavior: "smooth", block: "start" });
}

function startSim(a, k = 0, autoplay = false) {
  const line = a?.answer?.line;
  if (!line?.steps.length) return;
  if (state.retry) exitRetry(false);
  exitTry(false);
  exitSim(false);
  state.sim = { source: a, startFen: line.startFen, steps: line.steps, k: -1, timer: null, title: a.answer.title };
  board.disableMoveInput();
  $("sim-bar").hidden = false;
  document.querySelector(".controls").hidden = true;
  $("sim-title").textContent = a.answer.title || "";
  simShow(k, false);
  scrollBoardIntoView();
  if (autoplay) simPlay(true);
}

function exitSim(rerender = true) {
  if (!state.sim) return;
  clearInterval(state.sim.timer);
  state.sim = null;
  $("sim-bar").hidden = true;
  document.querySelector(".controls").hidden = false;
  if (rerender) { renderPosition(false); }
  else renderAskAnswer();
}

function simShow(k, animate = true) {
  const s = state.sim;
  if (!s) return;
  k = Math.max(0, Math.min(s.steps.length, k));
  const step = s.steps[k - 1];
  const fen = step ? step.after : s.startFen;
  board.setPosition(fen, animate && Math.abs(k - s.k) === 1);
  if (animate && Math.abs(k - s.k) === 1) moveSound(s.steps[Math.max(k, s.k) - 1]);
  s.k = k;
  board.removeArrows();
  board.removeMarkers();
  $("badges").innerHTML = "";
  if (step) {
    board.addMarker(MK.pending.from, step.from);
    board.addMarker(MK.pending.to, step.to);
    board.addArrow(step.color === s.steps[0].color ? ARROW_BEST : ARROW_THREAT, step.from, step.to);
  }
  $("sim-caption").innerHTML = step
    ? `<div class="sim-step"><b>${escapeHtml(step.label)}</b> <span class="muted">(${k}/${s.steps.length})</span> ${balChip(step.bal)}</div><div>${step.text}</div>`
    : `<div class="sim-step"><b>Posición de partida</b> <span class="muted">(0/${s.steps.length})</span></div><div>Pulsa <b>▶</b> para ver la primera jugada de la línea.</div>`;
  if (k === s.steps.length && step) {
    const last = s.steps.at(-1).bal;
    $("sim-caption").innerHTML += `<div class="sim-end">Fin de la línea · material ${last === 0 ? "igualado" : `${last > 0 ? "+" : "−"}${Math.abs(last)} para ${person(state.userSide || s.steps[0].color, state.userSide).obj}`}</div>`;
  }
  $("sim-play").textContent = s.timer ? "⏸ Pausa" : k >= s.steps.length ? "↺ Repetir" : "▶ Reproducir";
  if (step && voiceSettings.enabled) speak(`${step.label}. ${step.text}`, { delay: 0 });
  // Marca el paso en la lista de la respuesta.
  document.querySelectorAll("#ask-answer .ask-step").forEach((b) => b.classList.toggle("current", Number(b.dataset.step) === k));
}

function simPlay(on) {
  const s = state.sim;
  if (!s) return;
  clearInterval(s.timer);
  s.timer = null;
  if (on) {
    if (s.k >= s.steps.length) simShow(0, false);
    const tick = () => {
      if (state.sim !== s) return;
      if (s.k >= s.steps.length) { clearInterval(s.timer); s.timer = null; simShow(s.k, false); return; }
      simShow(s.k + 1);
    };
    s.timer = setInterval(tick, voiceSettings.enabled ? 4200 : 2200);
    tick();
  } else simShow(s.k, false);
}

function simAction(act) {
  const s = state.sim;
  if (!s) return;
  if (act === "close") return exitSim(true);
  if (act === "play") return simPlay(!s.timer);
  simPlay(false);
  if (act === "start") simShow(0, false);
  if (act === "prev") simShow(s.k - 1);
  if (act === "next") simShow(s.k + 1);
  if (act === "end") simShow(s.steps.length, false);
}
$("sim-bar").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-sim]");
  if (b) simAction(b.dataset.sim);
});

// ---------- Reintentar ----------
function enterRetry(i) {
  exitSim(false);
  exitTry(false);
  const m = state.game.moves[i];
  state.cur = i + 1;
  state.retry = { i, fen: m.fenBefore, color: m.color, tries: 0, solved: false, msg: null, busy: false };
  board.setPosition(m.fenBefore, false);
  board.removeArrows();
  board.removeMarkers();
  $("badges").innerHTML = "";
  renderEvalBar(state.evals[i]);
  board.disableMoveInput();
  board.enableMoveInput(withMoveHints(onRetryInput, () => state.retry?.fen), m.color === "w" ? COLOR.white : COLOR.black);
  renderRetry();
  renderMoves();
  renderMoments();
  const P = person(m.color, state.userSide);
  speak(P.isMe ? "Encuentra una jugada mejor que la tuya."
    : P.name === "tu rival" ? "Encuentra la jugada que debió hacer tu rival."
    : `Encuentra una jugada mejor para ${P.name}.`);
}

function exitRetry(rerender = true) {
  if (!state.retry) return;
  state.retry = null;
  board?.disableMoveInput();
  if (rerender) renderPosition(false);
}

function onRetryInput(event) {
  const r = state.retry;
  if (!r) return false;
  if (event.type === INPUT_EVENT_TYPE.moveInputStarted) return !r.busy && !r.solved;
  if (event.type === INPUT_EVENT_TYPE.validateMoveInput) {
    const g = new Chess(r.fen);
    let mv;
    try { mv = g.move({ from: event.squareFrom, to: event.squareTo, promotion: "q" }); } catch { return false; }
    if (/[kqep]/.test(mv.flags)) event.fenAfter = g.fen();
    moveSound(mv);
    checkRetry(mv, g.fen());
    return true;
  }
  return true;
}

async function checkRetry(mv, fenAfter) {
  const r = state.retry;
  r.busy = true;
  r.msg = { cls: "", text: "Comprobando…" };
  renderRetry();
  const uci = mv.from + mv.to + (mv.promotion || "");
  const before = state.evals[r.i];
  let ok = uci === before.best, loss = 0;
  if (!ok) {
    const e = await evaluate(engine ??= new Engine(), fenAfter, { depth: 14 });
    if (state.retry !== r) return;
    const sign = r.color === "w" ? 1 : -1;
    const winA = e.terminal === "mate" ? 100 : winPercent(sign * e.cp);
    loss = winPercent(sign * before.cp) - winA;
    ok = loss < CONFIG.thresholds.excellent + 1;
  }
  r.busy = false;
  r.tries++;
  if (ok) {
    r.solved = true;
    r.msg = { cls: "ok", text: uci === before.best
      ? `¡Correcto! ${toEs(mv.san)} es la mejor jugada.`
      : `¡Muy bien! ${toEs(mv.san)} también es una jugada excelente.` };
    board.disableMoveInput();
    setTimeout(() => playSound("correct"), 180);
    board.addMarker(MK.best.from, mv.from);
    board.addMarker(MK.best.to, mv.to);
  } else {
    r.msg = { cls: "bad", text: `${toEs(mv.san)} no es la mejor. Inténtalo otra vez.` };
    setTimeout(() => playSound("wrong"), 160);
    setTimeout(() => { if (state.retry === r && !r.solved) board.setPosition(r.fen, true); }, 700);
  }
  renderRetry();
  speak(r.msg.text, { delay: 0 });
}

function showSolution() {
  const r = state.retry;
  const best = state.evals[r.i]?.best;
  if (!best) return;
  board.removeArrows();
  board.addArrow(ARROW_BEST, best.slice(0, 2), best.slice(2, 4));
  r.msg = { cls: "", text: `La solución era ${toEs(state.evals[r.i].bestSan)}.` };
  r.solved = true;
  board.disableMoveInput();
  renderRetry();
  speak(r.msg.text, { delay: 0 });
}

function renderRetry() {
  const r = state.retry;
  const who = r.color === "w" ? "blancas" : "negras";
  const played = toEs(state.game.moves[r.i].san);
  const actions = [];
  if (!r.solved) actions.push(`<button class="chip-btn" data-act="solution">Ver solución</button>`);
  else {
    actions.push(`<button class="chip-btn" data-act="retry-again">↺ Otra vez</button>`);
    actions.push(`<button class="chip-btn primary-chip" data-act="next-error">Siguiente momento clave →</button>`);
  }
  actions.push(`<button class="chip-btn" data-act="exit-retry">Salir</button>`);
  $("comment").innerHTML = `<div class="head">${icon(state.results[r.i].category)}
    <div class="text"><div class="title">Encuentra una jugada mejor</div>
    <div class="detail">Juegan las ${who}. En la partida se jugó ${played}. Arrastra o haz clic en una pieza para mover.</div></div></div>
    ${r.msg ? `<div class="retry-msg ${r.msg.cls}">${escapeHtml(r.msg.text)}</div>` : ""}
    <div class="actions">${actions.join("")}</div>`;
}

// ---------- Momentos clave ----------
const keyMoments = () => {
  const set = new Set(state.report?.keyIndices || []);
  state.results.forEach((r, i) => { if (r && KEY.includes(r.category)) set.add(i); });
  return [...set].sort((a, b) => a - b);
};
const isKeyMove = (i) => !!state.report?.keyIndices.includes(i);

function nextKeyMoment(retryIfBad = false) {
  const list = keyMoments();
  const from = state.retry ? state.retry.i : state.cur - 1;
  const next = list.find((i) => i > from);
  if (next == null) { exitRetry(true); toast("No hay más momentos clave."); return; }
  if (retryIfBad && BAD.includes(state.results[next].category)) enterRetry(next);
  else goTo(next + 1);
}

function renderMoments() {
  const box = $("moments");
  if (state.analyzing || !state.game) { box.hidden = true; return; }
  const list = keyMoments();
  if (!list.length) { box.hidden = true; return; }
  box.hidden = false;
  const curI = state.retry ? state.retry.i : state.cur - 1;
  const tagOf = (i) => state.report?.keyMoves.find((k) => k.i === i)?.tag;
  box.innerHTML = `<div class="title">Momentos clave</div><div class="list">${list.map((i) =>
    `<button class="moment${i === curI ? " current" : ""}${isKeyMove(i) ? " star" : ""}" data-i="${i + 1}" title="${escapeHtml(tagOf(i) || CATEGORIES[state.results[i].category].label)}">${icon(state.results[i].category)}${moveLabel(i)}</button>`
  ).join("")}</div>`;
}
$("moments").addEventListener("click", (e) => {
  const b = e.target.closest(".moment");
  if (b) goTo(Number(b.dataset.i));
});

function renderProgress() {
  const total = state.game.moves.length + 1;
  const done = state.evals.filter(Boolean).length;
  $("progress").hidden = !state.analyzing;
  $("progress-num").textContent = `${done} / ${total}`;
  $("progress-fill").style.width = `${(done / total) * 100}%`;
}

function renderSummary() {
  const box = $("summary");
  const { game, results, accuracy } = state;
  const name = openingName(game);
  if (state.analyzing) {
    box.innerHTML = name ? `<div class="opening" style="margin:0">${escapeHtml(name)}</div>` : "";
    box.hidden = !name;
    return;
  }
  box.hidden = false;
  const h = game.headers;
  const count = (c, cat) => results.filter((r, i) => r && r.category === cat && game.moves[i].color === c).length;
  let rows = CATEGORY_ORDER.map((cat) =>
    `<tr><td class="n">${count("w", cat)}</td><td class="cat">${icon(cat)} ${CATEGORIES[cat].plural}</td><td class="n">${count("b", cat)}</td></tr>`
  ).join("");
  const fmt = (a) => (a == null ? "–" : a.toFixed(1));
  const lost = (c) => {
    const list = results.filter((r, i) => r && game.moves[i].color === c && !["book", "forced"].includes(r.category));
    const total = list.reduce((s, r) => s + r.pointsLost, 0);
    return { total, avg: list.length ? total / list.length : 0 };
  };
  const lw = lost("w"), lb = lost("b");
  const num = (x) => x.toFixed(2).replace(".", ",");
  rows += `<tr class="sep"><td class="n">${num(lw.avg)}</td><td class="cat" title="Media de puntos (peones) que se pierden por jugada respecto a la mejor. Cuanto más bajo, mejor.">Puntos perdidos por jugada</td><td class="n">${num(lb.avg)}</td></tr>`;
  box.innerHTML = `
    ${name ? `<div class="opening">${escapeHtml(name)}</div>` : ""}
    <div class="acc">
      <div><div class="who">⚪ ${escapeHtml(h.White || "Blancas")}</div><div class="num">${fmt(accuracy.w)}</div></div>
      <div><div class="who">⚫ ${escapeHtml(h.Black || "Negras")}</div><div class="num">${fmt(accuracy.b)}</div></div>
    </div>
    <table>${rows}</table>
    ${state.report ? `<button class="report-link" id="btn-report">📋 Ver el informe completo de la partida ↓</button>` : ""}`;
}
$("summary").addEventListener("click", (e) => { if (e.target.closest("#btn-report")) showReport(); });

function renderMoves() {
  const { game, results } = state;
  const cur = state.retry ? state.retry.i + 1 : state.cur;
  const box = $("moves");
  let html = "";
  game.moves.forEach((m, i) => {
    if (m.color === "w" || i === 0) {
      html += `<div class="num">${Math.floor(i / 2) + 1}.</div>`;
      if (m.color === "b") html += `<div></div>`;
    }
    const r = results[i];
    const key = isKeyMove(i);
    html += `<button class="mv${cur === i + 1 ? " current" : ""}${key ? " key" : ""}" data-i="${i + 1}"${key ? ` title="Jugada clave"` : ""}>${icon(r?.category)}${toEs(m.san)}${key ? `<span class="star">★</span>` : ""}</button>`;
  });
  box.innerHTML = html;
  // Desplaza solo la lista de jugadas (nunca la página entera).
  const el = box.querySelector(".mv.current");
  const scroller = box.closest(".moves-card");
  if (el && scroller) {
    const r = el.getBoundingClientRect(), s = scroller.getBoundingClientRect();
    if (r.top < s.top) scroller.scrollTop -= s.top - r.top + 8;
    else if (r.bottom > s.bottom) scroller.scrollTop += r.bottom - s.bottom + 8;
  }
}
$("moves").addEventListener("click", (e) => {
  const b = e.target.closest(".mv");
  if (b) goTo(Number(b.dataset.i));
});

function renderGraph() {
  const { game, evals, results, cur } = state;
  const box = $("graph");
  const W = Math.max(200, box.clientWidth), H = 110;
  const n = game.moves.length;
  const x = (i) => (i / n) * W;
  const y = (w) => H - (w / 100) * H;
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const e = evals[i];
    if (!e) break;
    const w = e.terminal === "mate" ? (e.cp > 0 ? 100 : 0) : winPercent(e.cp);
    pts.push([x(i), y(w)]);
  }
  let area = "";
  if (pts.length) {
    area = `M0,${H} ` + pts.map(([a, b]) => `L${a.toFixed(1)},${b.toFixed(1)}`).join(" ") +
      ` L${pts.at(-1)[0].toFixed(1)},${H} Z`;
  }
  const dots = results.map((r, i) => {
    if (!r || ![...BAD, "brilliant", "great"].includes(r.category)) return "";
    const p = pts[i + 1];
    if (!p) return "";
    return `<circle cx="${p[0]}" cy="${p[1]}" r="3.5" fill="${CATEGORIES[r.category].color}" stroke="#fff" stroke-width="1.2"/>`;
  }).join("");
  const rings = (state.report?.keyIndices || []).map((i) => {
    const p = pts[i + 1];
    return p ? `<circle cx="${p[0]}" cy="${p[1]}" r="7" fill="none" stroke="#f2c94c" stroke-width="2"/>` : "";
  }).join("");
  const b = state.report?.bounds;
  const phaseLines = b ? [[b.openEnd, "Medio juego"], [b.endStart, "Final"]].filter(([k]) => k > 0 && k < n).map(([k, t]) =>
    `<line x1="${x(k)}" x2="${x(k)}" y1="0" y2="${H}" stroke="#888" stroke-opacity=".5" stroke-dasharray="2 3"/>
     <text x="${x(k) + 4}" y="11" font-size="9.5" fill="#999">${t}</text>`).join("") : "";
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
    <rect width="${W}" height="${H}" fill="var(--graph-bg)"/>
    <path d="${area}" fill="var(--graph-fill)"/>
    <line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="#888" stroke-opacity=".35" stroke-dasharray="3 3"/>
    ${phaseLines}${rings}
    <line x1="${x(cur)}" x2="${x(cur)}" y1="0" y2="${H}" stroke="var(--accent)" stroke-width="2"/>
    ${dots}
  </svg>`;
}
$("graph").addEventListener("click", (e) => {
  const rect = $("graph").getBoundingClientRect();
  const i = Math.round(((e.clientX - rect.left) / rect.width) * state.game.moves.length);
  goTo(i, false);
});
window.addEventListener("resize", () => state.game && renderGraph());

// ---------- Navegación ----------
function nav(action) {
  if (!state.game || $("review-view").hidden) return;
  if (action === "start") goTo(0, false);
  if (action === "prev") goTo(state.cur - 1);
  if (action === "next") goTo(state.cur + 1);
  if (action === "end") goTo(state.game.moves.length, false);
  if (action === "flip") {
    state.orientation = state.orientation === "w" ? "b" : "w";
    board.setOrientation(state.orientation === "w" ? COLOR.white : COLOR.black).then(() => {
      if (state.retry) enterRetry(state.retry.i);
      else if (state.sim) simShow(state.sim.k, false);
      else if (state.trying) startTry();
      else renderPosition(false);
    });
    renderPlayers();
  }
}
document.querySelector(".controls").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-nav]");
  if (b) nav(b.dataset.nav);
});
document.addEventListener("keydown", (e) => {
  if (["TEXTAREA", "INPUT"].includes(e.target.tagName)) return;
  if (e.key === "v" || e.key === "V") { e.preventDefault(); toggleVoice(); return; }
  if (state.sim) {
    const sm = { ArrowLeft: "prev", ArrowRight: "next", Home: "start", End: "end", " ": "play", Escape: "close" };
    if (sm[e.key]) { e.preventDefault(); simAction(sm[e.key]); }
    if (e.key === "f" || e.key === "F") nav("flip");
    return;
  }
  if (state.trying && e.key === "Escape") { exitTry(true); return; }
  const map = { ArrowLeft: "prev", ArrowRight: "next", Home: "start", End: "end", f: "flip", F: "flip" };
  if (map[e.key]) { e.preventDefault(); nav(map[e.key]); }
});

// ---------- Informe de la partida ----------
function showReport() {
  if (!state.report) return;
  $("report").scrollIntoView({ behavior: "smooth", block: "start" });
}

const chip = (r) => (r ? `<span class="r-chip" style="background:${CATEGORIES[r.cls].color}">${r.text}</span>` : `<span class="r-chip none">—</span>`);

function renderReport() {
  const box = $("report");
  const rp = state.report;
  if (!rp || state.analyzing || $("review-view").hidden) { box.hidden = true; box.innerHTML = ""; return; }
  box.hidden = false;
  const h = state.game.headers;
  const name = (c) => escapeHtml((c === "w" ? h.White : h.Black) || (c === "w" ? "Blancas" : "Negras"));
  const me = rp.side, opp = me === "w" ? "b" : "w";
  const fmt = (a) => (a == null ? "–" : `${a.toFixed(1)}%`);
  const RES = { win: "Victoria", loss: "Derrota", draw: "Tablas" };

  const sidePicker = state.userSide ? "" : `<div class="r-side">Informe para:
      <button data-side="w" class="${me === "w" ? "on" : ""}"><span class="swatch w"></span>${name("w")}</button>
      <button data-side="b" class="${me === "b" ? "on" : ""}"><span class="swatch b"></span>${name("b")}</button></div>`;

  const aiBtn = state.aiStatus !== "unavailable" && !state.reportAI
    ? `<button class="chip-btn" data-ract="ai">✨ Resumen del entrenador (IA de Chrome)</button>` : "";

  const head = `<div class="card r-head mood-${rp.mood}">
      ${sidePicker}
      <div class="r-head-row">
        <div>
          <div class="r-kicker">Informe de la partida${rp.outcome ? ` · ${RES[rp.outcome]}` : ""}</div>
          <h2 class="r-title">${escapeHtml(rp.title)}</h2>
          ${rp.opening.name ? `<div class="muted">${escapeHtml(rp.opening.name)}</div>` : ""}
        </div>
        <div class="r-acc">
          <div><span>Tú</span><b>${fmt(state.accuracy[me])}</b></div>
          <div><span>Rival</span><b>${fmt(state.accuracy[opp])}</b></div>
        </div>
      </div>
      <div class="actions">
        ${aiBtn}
        <button class="chip-btn" data-ract="claude" title="Copia el informe y la partida para pedir a Claude un análisis más profundo">Preguntar a Claude sobre la partida</button>
        <button class="chip-btn" data-ract="top">↑ Volver al tablero</button>
      </div>
      ${state.reportAI ? `<div class="ai-text"><span class="ai-label">✨ IA DE CHROME · RESUMEN DEL ENTRENADOR</span>${escapeHtml(state.reportAI)}</div>` : ""}
      <div class="ai-slot"></div>
    </div>`;

  const story = `<div class="card r-card r-story"><h3>📖 Cómo fue la partida</h3>${rp.story.map((p) => `<div class="r-p">${p}</div>`).join("")}</div>`;

  const opening = `<div class="card r-card"><h3>♟ La apertura ${chip(rp.opening.verdict)}</h3>
      ${rp.opening.lines.map((l) => `<p>${l}</p>`).join("")}
      ${rp.opening.advice.length ? `<ul class="r-list warn">${rp.opening.advice.map((a) => `<li>${a}</li>`).join("")}</ul>` : ""}
    </div>`;

  const phases = `<div class="card r-card"><h3>📊 Fase a fase</h3>
      <table class="r-phases"><thead><tr><th></th><th>Tú</th><th>Rival</th><th></th></tr></thead><tbody>
      ${rp.phases.map((p) => `<tr>
        <td><b>${p.name}</b><div class="muted small">${p.range}</div></td>
        <td class="num">${p.acc == null ? "–" : Math.round(p.acc) + "%"}</td>
        <td class="num muted">${p.oppAcc == null ? "–" : Math.round(p.oppAcc) + "%"}</td>
        <td>${chip(p.rating)}</td></tr>
        ${p.note ? `<tr class="note"><td colspan="4">${p.note}</td></tr>` : ""}`).join("")}
      </tbody></table></div>`;

  const good = `<div class="card r-card"><h3>✅ Lo que hiciste bien</h3>
      ${rp.good.length ? `<ul class="r-list good">${rp.good.map((g) => `<li>${g}</li>`).join("")}</ul>`
        : `<p class="muted">En esta partida no hay jugadas especialmente destacadas. Fíjate en los consejos de abajo.</p>`}
    </div>`;

  const bad = `<div class="card r-card"><h3>🎯 Lo que tienes que mejorar</h3>
      ${rp.bad.length ? rp.bad.map((b) => `<div class="r-issue">
          <div class="r-issue-title">${b.title}</div>
          <div class="r-issue-ex">${b.examples}</div>
          <div class="r-issue-tip">💡 ${b.tip}</div></div>`).join("")
        : `<p class="muted">¡Ningún error importante! Partida muy limpia.</p>`}
    </div>`;

  const keys = `<div class="card r-card r-wide"><h3>⭐ Jugadas clave</h3>
      ${rp.keyMoves.length ? `<div class="r-keys">${rp.keyMoves.map((k) => `
        <button class="r-key k-${k.cls}" data-i="${k.i + 1}">
          <div class="r-key-top">${icon(state.results[k.i].category)}<b>${escapeHtml(k.label)}</b>
            <span class="r-key-tag">${k.tag}</span></div>
          <div class="r-key-who">${k.mine ? "Tu jugada" : "Jugada de tu rival"}${k.swing ? ` · tus opciones: ${k.swing}` : ""}</div>
          <div class="r-key-text">${k.text}</div>
        </button>`).join("")}</div>` : `<p class="muted">Una partida sin grandes giros.</p>`}
    </div>`;

  const time = rp.time ? `<div class="card r-card"><h3>⏱ Gestión del tiempo</h3>
      <ul class="r-list">${rp.time.lines.map((l) => `<li>${l}</li>`).join("")}</ul></div>` : "";

  const plan = `<div class="card r-card"><h3>📚 Tu plan de entrenamiento</h3>
      <ol class="r-plan">${rp.tips.map((t) => `<li><b>${t.title}.</b> ${t.tip}</li>`).join("")}</ol></div>`;

  box.innerHTML = head + `<div class="r-grid">${story}${keys}${opening}${phases}${good}${bad}${time}${plan}</div>`;
}

$("report").addEventListener("click", async (e) => {
  const mref = e.target.closest("[data-i]");
  if (mref) {
    e.preventDefault();
    goTo(Number(mref.dataset.i));
    document.querySelector(".board-col").scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  const side = e.target.closest(".r-side button[data-side]");
  if (side) {
    state.reportSide = side.dataset.side;
    state.reportAI = null;
    makeReport();
    renderReport(); renderMoves(); renderGraph(); renderMoments(); renderComment();
    return;
  }
  const b = e.target.closest("button[data-ract]");
  if (!b || b.disabled) return;
  if (b.dataset.ract === "top") window.scrollTo({ top: 0, behavior: "smooth" });
  if (b.dataset.ract === "claude") copyReportForClaude();
  if (b.dataset.ract === "ai") runReportAI(b);
});

async function runReportAI(btn) {
  const rp = state.report;
  btn.disabled = true;
  btn.textContent = state.aiStatus === "available" ? "✨ Pensando…" : "✨ Preparando la IA…";
  const out = $("report").querySelector(".ai-slot");
  out.className = "ai-text";
  out.innerHTML = `<span class="ai-label">✨ IA DE CHROME · RESUMEN DEL ENTRENADOR</span>…`;
  try {
    const text = await summarizeGameWithAI(rp.facts,
      (t) => { out.innerHTML = `<span class="ai-label">✨ IA DE CHROME · RESUMEN DEL ENTRENADOR</span>${escapeHtml(t)}`; },
      (p) => { btn.textContent = `✨ Descargando la IA… ${Math.round(p * 100)}%`; });
    if (state.report !== rp) return;
    state.aiStatus = "available";
    state.reportAI = text;
    renderReport();
  } catch (err) {
    out.innerHTML = `<span class="ai-label">✨ IA DE CHROME</span>No se ha podido usar la IA de Chrome (${escapeHtml(err.message || err)}).`;
    btn.disabled = false;
    btn.textContent = "✨ Resumen del entrenador (IA de Chrome)";
  }
}

async function copyReportForClaude() {
  const rp = state.report;
  const base = claudePrompt(state.game, null, state.evals, state.results, state.pgn, rp.side);
  const text = base.replace("\nPartida (PGN):",
    `\nInforme automático de la revisión (desde mi punto de vista):\n${reportText(rp)}\n\nCon todo esto, hazme un análisis de entrenador: cómo fue la partida, qué hice bien, en qué tengo que mejorar y qué debería estudiar.\n\nPartida (PGN):`);
  try {
    await navigator.clipboard.writeText(text);
    toast("Copiado. Se abre claude.ai: pega el texto y envíalo.");
    setTimeout(() => window.open("https://claude.ai/new", "_blank"), 600);
  } catch {
    toast("No he podido copiar al portapapeles.");
  }
}

// App instalable (PWA): funciona sin conexión gracias al service worker.
// (En localhost no se registra, para ver siempre la última versión mientras se desarrolla.)
if (!isExtension && "serviceWorker" in navigator && location.protocol !== "file:" && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  navigator.serviceWorker.register("../sw.js").catch(() => {});
}
