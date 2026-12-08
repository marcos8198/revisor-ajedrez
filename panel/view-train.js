// Pestaña «Entrenar»: temas, sesión del día y el tablero de ejercicios.
import { Chessboard, BORDER_TYPE, COLOR, INPUT_EVENT_TYPE } from "../lib/cm-chessboard/src/Chessboard.js";
import { Arrows } from "../lib/cm-chessboard/src/extensions/arrows/Arrows.js";
import { Markers } from "../lib/cm-chessboard/src/extensions/markers/Markers.js";
import { Chess } from "../lib/chess.js/chess.js";
import { Engine } from "../src/engine.js";
import { evaluate } from "../src/game.js";
import { winPercent } from "../src/classify.js";
import { toEs } from "../src/format.js";
import { put } from "../src/db.js";
import {
  TOPICS, TOPIC_ORDER, DIFF_LABEL, difficultyFor, buildDailySet, buildTopicSet, grade, logAttempt,
  topicCounts, topicStats, streak, doneToday,
} from "../src/training.js";
import { withMoveHints } from "../src/movehints.js";
import { moveSound, playSound, soundOn, setSound } from "../src/sounds.js";
import { explainPuzzle } from "../src/puzzleexplain.js";
import { ico } from "./icons.js";
import { $, esc, nf, pct, plural, shortDate, toast } from "./ui.js";

const N = 10;              // ejercicios por sesión
const DAY = 86400000;
const MK = {
  ok: { class: "mk-ok", slice: "markerSquare" },
  bad: { class: "mk-bad", slice: "markerSquare" },
  hint: { class: "mk-hint", slice: "markerSquare" },
  last: { class: "mk-last", slice: "markerSquare" },
};
const ARROW = { class: "arrow-best" };

let T = null;        // sesión en curso
let board = null;
let engine = null;
let token = 0;       // invalida tareas pendientes al cambiar de ejercicio o de pantalla
let timers = [];
let ctxRef = null;

const later = (fn, ms) => { const id = setTimeout(fn, ms); timers.push(id); return id; };
const clearTimers = () => { timers.forEach(clearTimeout); timers = []; };
const turnOf = (fen) => fen.split(" ")[1];
const sideName = (c) => (c === "w" ? "blancas" : "negras");

/** Al salir de la pestaña: se para todo, pero la sesión se conserva. */
export function leaveTraining() {
  token++;
  clearTimers();
  board?.destroy();
  board = null;
}

export function renderTraining(v, ctx) {
  ctxRef = ctx;
  const ps = ctx.S.pendingSession;
  if (ps) {
    ctx.S.pendingSession = null;
    startSession(ctx, ps);
    return;
  }
  if (T?.loading) return renderLoading(v);
  if (T?.done) return renderDone(v, ctx);
  if (T) return renderSession(v, ctx);
  renderHub(v, ctx);
}

// ---------- Portada ----------
function difficulty(ctx) {
  const d = ctx.S.settings.difficulty;
  return d === "auto" ? difficultyFor(ctx.currentRating()) : d;
}

function renderHub(v, ctx) {
  const { S } = ctx;
  const counts = topicCounts(S.puzzles);
  const stats = topicStats(S.log, Date.now() - 30 * DAY);
  const rec = S.diag?.ready ? S.diag.topics.slice(0, 3) : [];
  const due = Object.values(counts).length ? S.puzzles.filter((p) => p.srs && p.srs.due <= Date.now()).length : 0;
  const st = streak(S.log), today = doneToday(S.log);
  const diff = difficulty(ctx);
  v.innerHTML = `<section class="train-view">
    <div class="page-head"><h1>Entrenar</h1>
      <p class="muted">Ejercicios hechos a tu medida: tus propios errores y problemas por tema. Los que falles volverán otro día para que los fijes.</p></div>

    <div class="card daily">
      <div class="daily-text">
        <div class="kicker">${ico("sparkle")} Recomendado</div>
        <h2>Entrenamiento de hoy</h2>
        <p>${N} ejercicios ${rec.length ? `centrados en <b>${rec.map((t) => esc(TOPICS[t].name.toLowerCase())).join("</b>, <b>")}</b>` : "variados de táctica"}${due ? `, más ${plural(Math.min(due, 4), "repaso pendiente", "repasos pendientes")}` : ""}.</p>
        <div class="train-stats">
          <div class="ts ${st ? "hot" : ""}">${ico("fire")}<b>${nf(st)}</b><span>${st === 1 ? "día seguido" : "días seguidos"}</span></div>
          <div class="ts">${ico("check")}<b>${nf(today)}</b><span>hechos hoy</span></div>
          <div class="ts">${ico("refresh")}<b>${nf(due)}</b><span>por repasar</span></div>
        </div>
      </div>
      <div class="daily-cta">
        <button class="btn primary big" data-act="daily">${ico("play")} Empezar</button>
        <label class="diff">Dificultad de los problemas
          <select id="diff">${["auto", "easiest", "easier", "normal", "harder", "hardest"].map((k) =>
            `<option value="${k}"${k === S.settings.difficulty ? " selected" : ""}>${k === "auto" ? `Automática (${DIFF_LABEL[diff].toLowerCase()})` : DIFF_LABEL[k]}</option>`).join("")}</select></label>
      </div>
    </div>

    <h2 class="section-title">Por temas</h2>
    <div class="topic-grid">${TOPIC_ORDER.map((key) => topicCard(key, counts[key], stats[key], rec.includes(key))).join("")}</div>
    <p class="muted small note">${ico("info")} Los problemas por tema vienen de la base de datos abierta de <b>Lichess</b> y se descargan cuando los practicas (después funcionan sin conexión). «Tus errores» y «Tus aperturas» salen de tus partidas analizadas.</p>
  </section>`;

  v.onclick = (e) => {
    const b = e.target.closest("[data-act]");
    if (!b || b.disabled) return;
    if (b.dataset.act === "daily") startSession(ctx, { kind: "daily" });
    if (b.dataset.act === "topic") startSession(ctx, { kind: "topic", topic: b.dataset.topic });
  };
  v.onchange = async (e) => {
    if (e.target.id === "diff") { await ctx.saveSettings({ difficulty: e.target.value }); renderHub(v, ctx); }
  };
}

function topicCard(key, c, s, recommended) {
  const t = TOPICS[key];
  const ownOnly = !t.lichess.length;
  const empty = ownOnly && !c.total;
  const meta = [];
  if (c.own) meta.push(`${plural(c.own, "posición tuya", "posiciones tuyas")}`);
  if (!ownOnly) meta.push("problemas de Lichess");
  if (c.due) meta.push(`<b>${nf(c.due)} por repasar</b>`);
  return `<article class="card topic ${recommended ? "rec" : ""}">
    ${recommended ? `<span class="rec-badge">${ico("star")} Para ti</span>` : ""}
    <div class="topic-ico">${ico(t.icon)}</div>
    <h3>${esc(t.name)}</h3>
    <p class="muted">${esc(t.desc)}</p>
    <div class="topic-meta small">${empty ? "Aún no hay ejercicios: se crean al analizar tus partidas." : meta.join(" · ")}</div>
    ${s?.n ? `<div class="topic-acc"><div class="pbar thin"><div style="width:${Math.round((s.ok / s.n) * 100)}%"></div></div><span class="small">${pct(s.ok / s.n)} a la primera (${nf(s.n)} en 30 días)</span></div>` : ""}
    <button class="btn ${recommended ? "primary" : "soft"}" data-act="topic" data-topic="${key}" ${empty ? "disabled" : ""}>${ico("play")} Practicar</button>
  </article>`;
}

// ---------- Sesión ----------
export async function startSession(ctx, { kind, topic }) {
  const my = ++token;
  clearTimers();
  T = { loading: true, kind, topic };
  renderLoading($("view"));
  const { S } = ctx;
  let r;
  try {
    r = kind === "daily"
      ? await buildDailySet(S.u, S.diag?.ready ? S.diag.topics : [], difficulty(ctx), N)
      : await buildTopicSet(S.u, topic, N, difficulty(ctx));
  } catch (err) {
    console.error(err);
    r = { set: [], offline: !navigator.onLine };
  }
  if (my !== token) return;
  if (!r.set.length) {
    T = null;
    toast(r.offline ? "Sin conexión: no puedo descargar problemas de Lichess. Prueba con «Tus errores»." : "No hay ejercicios disponibles para este tema todavía.", 4500);
    if (S.tab === "entrenar") renderHub($("view"), ctx);
    return;
  }
  if (r.offline && r.set.length < N) toast("Sin conexión: solo hay ejercicios guardados.", 3500);
  T = { kind, topic, set: r.set, k: 0, results: [] };
  if (S.tab === "entrenar") renderSession($("view"), ctx);
}

function renderLoading(v) {
  v.innerHTML = `<section class="train-view"><div class="card loading-card"><span class="spin big">${ico("refresh")}</span><h2>Preparando tus ejercicios…</h2>
    <p class="muted">Elijo las posiciones y, si hace falta, descargo problemas de Lichess.</p></div></section>`;
  v.onclick = null;
}

function renderSession(v, ctx) {
  leaveTraining();
  const my = ++token;
  v.innerHTML = `<section class="trainer">
    <div class="tr-top">
      <button class="btn ghost small" data-act="quit">${ico("back")} Salir</button>
      <div class="tr-dots" id="tr-dots" aria-label="Progreso"></div>
      <span class="muted small" id="tr-count"></span>
      <button class="btn ghost small icon-only" data-act="sound" id="tr-sound"></button>
    </div>
    <div class="tr-main">
      <div class="tr-board-col"><div class="tr-board-wrap"><div id="tr-board"></div></div></div>
      <aside class="card tr-panel" aria-live="polite">
        <div class="tr-topic" id="tr-topic"></div>
        <div class="tr-turn" id="tr-turn"></div>
        <h2 class="tr-prompt" id="tr-prompt"></h2>
        <p class="tr-context" id="tr-context"></p>
        <div class="tr-msg" id="tr-msg" hidden></div>
        <div class="tr-explain" id="tr-explain" hidden></div>
        <div class="tr-line" id="tr-line" hidden></div>
        <div class="tr-actions" id="tr-actions"></div>
      </aside>
    </div>
  </section>`;
  const p = T.set[T.k];
  board = new Chessboard($("tr-board"), {
    position: p.fen,
    orientation: turnOf(p.fen) === "w" ? COLOR.white : COLOR.black,
    assetsUrl: "../lib/cm-chessboard/assets/",
    style: { cssClass: "revisor", borderType: BORDER_TYPE.none, showCoordinates: true, pieces: { file: "pieces/staunty.svg" }, animationDuration: 260 },
    extensions: [{ class: Arrows }, { class: Markers, props: { autoMarkers: null } }],
  });
  v.onclick = (e) => {
    const b = e.target.closest("[data-act]");
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    if (act === "quit") return quit(ctx);
    if (act === "sound") { setSound(!soundOn()); renderSoundBtn(); return playSound("move"); }
    if (act === "hint") return hint();
    if (act === "solution") return showSolution();
    if (act === "next") return next(ctx);
    if (act === "idea") return playIdea();
    if (act === "open") return ctx.openGame(T.set[T.k].gameId, T.set[T.k].ply);
  };
  renderSoundBtn();
  if (my === token) loadPuzzle();
}

export function renderSoundBtn() {
  const b = $("tr-sound");
  if (!b) return;
  const on = soundOn();
  b.innerHTML = ico(on ? "sound" : "mute");
  b.title = on ? "Sonido activado (pulsa para silenciar)" : "Sonido desactivado (pulsa para activarlo)";
  b.setAttribute("aria-label", b.title);
  b.setAttribute("aria-pressed", String(on));
}

function loadPuzzle() {
  clearTimers();
  const p = T.set[T.k];
  const color = turnOf(p.fen);
  T.cur = { p, fen: p.fen, step: 0, firstTry: true, hint: false, shown: false, solved: false, busy: false, color };
  board.removeArrows();
  board.removeMarkers();
  board.disableMoveInput();
  const orient = color === "w" ? COLOR.white : COLOR.black;
  const go = () => {
    if (!board || T?.cur?.p !== p) return;
    board.setPosition(p.fen, false);
    if (!T.cur.solved) board.enableMoveInput(inputHandler, orient);
  };
  if (board.getOrientation() !== orient) board.setOrientation(orient).then(go); else go();
  renderDots();
  $("tr-count").textContent = `${T.k + 1} de ${T.set.length}`;
  const topicKey = p._topic || T.topic || p.topics.find((t) => t !== "mine") || p.topics[0];
  const topic = TOPICS[topicKey] || TOPICS.mine;
  T.cur.topic = topicKey;
  const source = p.source === "lichess"
    ? `Problema de Lichess${p.rating ? ` · nivel ${p.rating}` : ""}`
    : `Tu partida contra ${esc(p.opp || "tu rival")}${p.end ? ` · ${shortDate(p.end)}` : ""}`;
  $("tr-topic").innerHTML = `<span class="chip">${ico(topic.icon)} ${esc(topic.name)}</span><span class="muted small">${source}</span>`;
  $("tr-turn").innerHTML = `<span class="swatch ${color}"></span> Juegan las ${sideName(color)}`;
  const { prompt, context } = describe(p);
  $("tr-prompt").textContent = prompt;
  $("tr-context").innerHTML = context;
  setMsg(null);
  $("tr-line").hidden = true;
  $("tr-explain").hidden = true;
  // Ejercicio ya respondido (al volver a la pestaña): no se puntúa dos veces.
  if (T.results[T.k]) {
    T.cur.solved = true;
    setMsg({ cls: T.results[T.k].ok ? "ok" : "", html: T.results[T.k].ok ? "Ya lo resolviste a la primera." : "Ya hiciste este ejercicio." });
    renderExplanation(T.cur.p);
  }
  renderActions();
}

function describe(p) {
  if (p.source === "book") {
    return {
      prompt: "¿Qué dice la teoría aquí?",
      context: `En la partida te saliste del libro con <b>${esc(toEs(p.playedSan))}</b>, que no era buena. Encuentra una jugada de libro.`,
    };
  }
  if (p.source === "own") {
    const th = p.themes || [];
    const clue = th.includes("missedMate") ? "Hay un jaque mate forzado."
      : th.includes("allowedMate") ? "Cuidado: tu rival amenaza mate."
      : th.includes("missedTactic") ? "Hay una jugada que gana material."
      : th.includes("hanging") ? "Hay material en juego: no lo regales."
      : th.includes("missedPunish") ? "Tu rival acaba de equivocarse. ¡Aprovéchalo!"
      : "Busca la jugada que mejora tu posición.";
    return {
      prompt: "Encuentra la mejor jugada",
      context: `En la partida jugaste <b>${esc(toEs(p.playedSan))}</b>, que fue un error. ${clue}`,
    };
  }
  const th = p.themes || [];
  const mate = th.find((t) => /^mateIn\d$/.test(t));
  const moves = Math.ceil(p.solution.length / 2);
  return {
    prompt: mate ? `Mate en ${mate.slice(-1)}` : th.includes("defensiveMove") ? "Encuentra la mejor defensa" : th.includes("crushing") ? "Encuentra la jugada ganadora" : "Encuentra la mejor jugada",
    context: moves > 1 ? `Son ${moves} jugadas tuyas: tu rival responderá después de cada una.` : "Solo hace falta una jugada.",
  };
}

function renderDots() {
  $("tr-dots").innerHTML = T.set.map((_, i) => {
    const r = T.results[i];
    const cls = r ? (r.ok ? "ok" : "bad") : i === T.k ? "cur" : "";
    return `<span class="dot ${cls}" title="Ejercicio ${i + 1}${r ? (r.ok ? ": a la primera" : ": con ayuda") : ""}"></span>`;
  }).join("");
}

function setMsg(m) {
  const el = $("tr-msg");
  if (!m) { el.hidden = true; return; }
  el.hidden = false;
  el.className = `tr-msg ${m.cls || ""}`;
  el.innerHTML = `${m.cls === "ok" ? ico("check") : m.cls === "bad" ? ico("x") : m.cls === "busy" ? `<span class="spin">${ico("refresh")}</span>` : ico("info")}<span>${m.html}</span>`;
}

function renderActions() {
  const c = T.cur;
  const last = T.k === T.set.length - 1;
  const p = c.p;
  let html = "";
  if (!c.solved) {
    html = `<button class="btn ghost" data-act="hint" ${c.hint || c.busy ? "disabled" : ""}>${ico("bulb")} Pista</button>
      <button class="btn ghost" data-act="solution" ${c.busy ? "disabled" : ""}>${ico("eye")} Ver solución</button>`;
  } else {
    if (p.source !== "lichess" && (p.pv?.length || 0) >= 2) html += `<button class="btn ghost" data-act="idea">${ico("play")} Ver la idea</button>`;
    if (p.gameId) html += `<button class="btn ghost" data-act="open">${ico("board")} Ver en tu partida</button>`;
    html += `<button class="btn primary" data-act="next">${last ? "Ver resultados" : "Siguiente"} ${ico("arrow")}</button>`;
  }
  $("tr-actions").innerHTML = html;
}

const inputHandler = withMoveHints((e) => onInput(e), () => T?.cur?.fen);

/** Jugada esperada en el paso actual. */
const expected = () => T.cur.p.solution[T.cur.step];

function onInput(event) {
  const c = T?.cur;
  if (!c) return false;
  if (event.type === INPUT_EVENT_TYPE.moveInputStarted) return !c.busy && !c.solved;
  if (event.type === INPUT_EVENT_TYPE.validateMoveInput) {
    const g = new Chess(c.fen);
    const exp = expected() || "";
    const promo = exp.slice(0, 4) === event.squareFrom + event.squareTo && exp[4] ? exp[4] : "q";
    let mv;
    try { mv = g.move({ from: event.squareFrom, to: event.squareTo, promotion: promo }); } catch { return false; }
    if (/[kqep]/.test(mv.flags)) event.fenAfter = g.fen();
    attempt(mv, g);
    return true;
  }
  return true;
}

async function attempt(mv, g) {
  const c = T.cur;
  const my = token;
  const uci = mv.from + mv.to + (mv.promotion || "");
  const p = c.p;
  const exp = expected();
  const mate = g.isCheckmate();
  moveSound(mv);
  let ok = uci === exp || (p.accept || []).includes(uci) || mate;
  let alt = ok && uci !== exp && !mate;
  if (!ok && p.source === "own" && c.step === 0) {
    // ¿Es otra jugada igual de buena? Lo comprueba Stockfish.
    c.busy = true;
    board.disableMoveInput();
    setMsg({ cls: "busy", html: "Comprobando tu jugada con Stockfish…" });
    renderActions();
    try {
      engine ??= new Engine();
      const e = await evaluate(engine, g.fen(), { depth: 12 });
      if (my !== token) return;
      const sign = c.color === "w" ? 1 : -1;
      const winAfter = e.terminal === "mate" ? 100 : winPercent(sign * e.cp);
      const loss = (p.winBefore ?? 50) - winAfter;
      ok = loss <= (p.unique ? 3 : 6);
      alt = ok;
    } catch { ok = false; }
    c.busy = false;
    board.enableMoveInput(inputHandler, c.color === "w" ? COLOR.white : COLOR.black);
  }
  if (my !== token) return;
  const san = toEs(mv.san);
  if (!ok) {
    c.firstTry = false;
    board.removeMarkers();
    board.addMarker(MK.bad, mv.to);
    later(() => { if (my === token) playSound("wrong"); }, 160);
    setMsg({ cls: "bad", html: p.source === "book" ? `<b>${esc(san)}</b> no es una jugada de libro. Prueba otra.` : `<b>${esc(san)}</b> no es la mejor. Inténtalo otra vez.` });
    renderActions();
    later(() => { if (my === token && !c.solved) { board.removeMarkers(); board.setPosition(c.fen, true); } }, 650);
    return;
  }
  // Correcta.
  c.fen = g.fen();
  board.removeMarkers();
  board.removeArrows();
  board.addMarker(MK.ok, mv.from);
  board.addMarker(MK.ok, mv.to);
  const finished = mate || c.step + 1 >= p.solution.length;
  if (finished) {
    const best = p.bestSan ? toEs(p.bestSan) : null;
    const text = alt && best && p.source !== "book"
      ? `¡Muy bien! <b>${esc(san)}</b> también es una jugada excelente. Stockfish prefería <b>${esc(best)}</b>.`
      : alt && p.source === "book" ? `¡Correcto! <b>${esc(san)}</b> es una jugada de libro.`
      : mate ? `¡Jaque mate! <b>${esc(san)}</b>.`
      : `¡Correcto! <b>${esc(san)}</b> es la mejor jugada.`;
    later(() => { if (my === token) playSound("correct"); }, 180);
    return complete(text);
  }
  // Problema de varias jugadas: responde el rival.
  setMsg({ cls: "ok", html: `¡Bien! <b>${esc(san)}</b>. Sigue…` });
  c.busy = true;
  renderActions();
  later(() => {
    if (my !== token) return;
    const reply = p.solution[c.step + 1];
    const g2 = new Chess(c.fen);
    let r;
    try { r = g2.move({ from: reply.slice(0, 2), to: reply.slice(2, 4), promotion: reply[4] || "q" }); } catch { return complete("¡Correcto!"); }
    c.fen = g2.fen();
    c.step += 2;
    c.busy = false;
    board.setPosition(c.fen, true);
    moveSound(r);
    board.removeMarkers();
    board.addMarker(MK.last, r.from);
    board.addMarker(MK.last, r.to);
    setMsg({ cls: "", html: `Tu rival responde <b>${esc(toEs(r.san))}</b>. ¿Y ahora?` });
    renderActions();
  }, 550);
}

function hint() {
  const c = T.cur;
  const exp = expected();
  if (!exp || c.solved) return;
  c.hint = true;
  c.firstTry = false;
  board.removeMarkers();
  board.addMarker(MK.hint, exp.slice(0, 2));
  setMsg({ cls: "", html: "Pista: mueve la pieza marcada." });
  renderActions();
}

function showSolution() {
  const c = T.cur;
  if (c.solved) return;
  c.shown = true;
  c.firstTry = false;
  c.busy = true;
  board.disableMoveInput();
  const my = token;
  const p = c.p;
  const moves = p.solution.slice(c.step);
  const sans = [];
  let k = 0;
  const g = new Chess(c.fen);
  const stepFn = () => {
    if (my !== token) return;
    if (k >= moves.length) {
      c.busy = false;
      complete(`La solución era <b>${esc(sans.join(" "))}</b>.`, false);
      return;
    }
    const u = moves[k];
    let m;
    try { m = g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || "q" }); } catch { k = moves.length; return stepFn(); }
    sans.push(toEs(m.san));
    board.removeArrows();
    if (k === 0) board.addArrow(ARROW, m.from, m.to);
    board.setPosition(g.fen(), true);
    moveSound(m);
    board.removeMarkers();
    board.addMarker(MK.last, m.from);
    board.addMarker(MK.last, m.to);
    k++;
    later(stepFn, 800);
  };
  setMsg({ cls: "", html: "Mira la solución…" });
  renderActions();
  later(stepFn, 300);
}

async function complete(html, solvedByUser = true) {
  const c = T.cur;
  c.solved = true;
  board.disableMoveInput();
  const ok = solvedByUser && c.firstTry && !c.hint && !c.shown;
  setMsg({ cls: solvedByUser ? "ok" : "", html: html + (solvedByUser && !ok ? " <span class='muted'>(con ayuda: volverá a salir mañana)</span>" : !solvedByUser ? " <span class='muted'>Volverá a salir mañana para que lo fijes.</span>" : "") });
  T.results[T.k] = { ok, topic: c.topic, id: c.p.id };
  renderDots();
  renderActions();
  renderExplanation(c.p);
  // Guarda el progreso de repaso.
  const { _topic, ...clean } = c.p;
  grade(clean, ok);
  T.set[T.k] = { ...clean, _topic };
  try {
    await put("puzzles", clean);
    await logAttempt(ctxRef.S.u, { topic: c.topic, ok, id: clean.id });
  } catch (err) { console.warn(err); }
}

/** Explicación breve de por qué la solución es la mejor jugada. */
function renderExplanation(p) {
  const el = $("tr-explain");
  if (!el) return;
  let ex;
  try { ex = explainPuzzle(p); } catch (err) { console.warn(err); ex = null; }
  if (!ex?.points.length) { el.hidden = true; return; }
  const first = new Chess(p.fen);
  let best = "";
  try { const u = p.solution[0]; best = toEs(first.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || "q" }).san); } catch { /* sin jugada */ }
  const move = best ? `<b>${esc(best)}</b>` : "esta jugada";
  const title = p.source === "book" ? `¿Por qué jugar ${move}?` : `¿Por qué ${move} es la mejor?`;
  el.innerHTML = `<h3>${ico("bulb")} <span>${title}</span></h3>
    <ul>${ex.points.map((t) => `<li>${t}</li>`).join("")}</ul>
    ${ex.line ? `<p class="tr-explain-line"><span class="muted">Línea:</span> ${esc(ex.line)}</p>` : ""}`;
  el.hidden = false;
}

function playIdea() {
  const c = T.cur;
  const p = c.p;
  const my = ++token;
  clearTimers();
  const g = new Chess(p.fen);
  const sans = [];
  const line = $("tr-line");
  line.hidden = false;
  board.setPosition(p.fen, false);
  board.removeMarkers();
  board.removeArrows();
  const pv = p.pv.slice(0, 6);
  let k = 0;
  const num = (ply, white) => (white ? `${ply}. ` : "");
  let moveNo = Number(p.fen.split(" ")[5]) || 1;
  const stepFn = () => {
    if (my !== token) return;
    if (k >= pv.length) { line.innerHTML = `<b>La idea:</b> ${sans.join(" ")}`; return; }
    const u = pv[k];
    let m;
    try { m = g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || "q" }); } catch { k = pv.length; return stepFn(); }
    const white = m.color === "w";
    sans.push(`${k === 0 && !white ? `${moveNo}… ` : num(moveNo, white)}${toEs(m.san)}`);
    if (!white) moveNo++;
    board.setPosition(g.fen(), true);
    moveSound(m);
    board.removeMarkers();
    board.addMarker(MK.last, m.from);
    board.addMarker(MK.last, m.to);
    line.innerHTML = `<b>La idea:</b> ${sans.join(" ")}`;
    k++;
    later(stepFn, 1000);
  };
  later(stepFn, 300);
}

function next(ctx) {
  if (T.k >= T.set.length - 1) {
    T.done = true;
    leaveTraining();
    ctx.reload().then(() => { if (ctx.S.tab === "entrenar") renderDone($("view"), ctx); });
    return;
  }
  T.k++;
  token++;
  loadPuzzle();
}

function quit(ctx) {
  const answered = T.results.filter(Boolean).length;
  T = null;
  leaveTraining();
  if (answered) ctx.reload().then(() => renderHub($("view"), ctx));
  else renderHub($("view"), ctx);
}

function renderDone(v, ctx) {
  const res = T.results.filter(Boolean);
  const ok = res.filter((r) => r.ok).length;
  const ratio = res.length ? ok / res.length : 0;
  const msg = ratio >= 0.8 ? "¡Excelente sesión!" : ratio >= 0.5 ? "¡Buen trabajo!" : "Sesión completada";
  const byTopic = {};
  for (const r of res) (byTopic[r.topic] ||= { n: 0, ok: 0 }), byTopic[r.topic].n++, r.ok && byTopic[r.topic].ok++;
  const prev = { kind: T.kind, topic: T.topic };
  v.innerHTML = `<section class="train-view">
    <div class="card done-card">
      <div class="done-ring" style="--p:${Math.round(ratio * 100)}"><b>${ok}/${res.length}</b><span>a la primera</span></div>
      <h1>${msg}</h1>
      <p class="muted">Los ejercicios que fallaste o en los que pediste ayuda volverán mañana. Los que acertaste, dentro de unos días: así se fijan los patrones.</p>
      <ul class="done-topics">${Object.entries(byTopic).map(([t, s]) =>
        `<li>${ico(TOPICS[t]?.icon || "target")}<span>${esc(TOPICS[t]?.name || t)}</span><b>${s.ok}/${s.n}</b></li>`).join("")}</ul>
      <div class="done-actions">
        <button class="btn primary" data-act="again">${ico("refresh")} Otra sesión</button>
        <button class="btn ghost" data-act="hub">Volver a los temas</button>
      </div>
    </div></section>`;
  v.onclick = (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    T = null;
    if (b.dataset.act === "again") startSession(ctx, prev);
    else renderHub(v, ctx);
  };
}
