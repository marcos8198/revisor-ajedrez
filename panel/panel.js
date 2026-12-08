// Panel «Mi ajedrez»: historial, estadísticas, diagnóstico y entrenamiento.
import { getUser, setUser, saveGame, isExtension } from "../src/store.js";
import { checkUser } from "../src/gamelist.js";
import { getAll, getMeta, setMeta, exportAll, importAll } from "../src/db.js";
import { syncGames } from "../src/sync.js";
import { BatchAnalyzer, QUALITY } from "../src/batch.js";
import { SUMMARY_VERSION } from "../src/insights.js";
import { diagnose, MIN_GAMES, SEVERITY_LABEL } from "../src/diagnosis.js";
import { computeStats } from "../src/stats.js";
import { TOPICS, trainingLog, streak, doneToday, allPuzzles, isDue } from "../src/training.js";
import { installTips, wdlBar, sparkline } from "../src/charts.js";
import { familyEs } from "../src/openingnames.js";
import { ico } from "./icons.js";
import { $, esc, nf, pc, plural, ago, duration, gameRow, toast, seg, tcLabel, emptyState } from "./ui.js";
import { renderStats } from "./view-stats.js";
import { renderDiagnosis } from "./view-diagnosis.js";
import { renderTraining, leaveTraining, renderSoundBtn } from "./view-train.js";
import { soundOn, setSound, playSound } from "../src/sounds.js";

const TABS = [
  { id: "inicio", label: "Inicio", icon: "home" },
  { id: "partidas", label: "Partidas", icon: "list" },
  { id: "estadisticas", label: "Estadísticas", icon: "chart" },
  { id: "diagnostico", label: "Diagnóstico", icon: "pulse" },
  { id: "entrenar", label: "Entrenar", icon: "dumbbell" },
];

const DEFAULT_SETTINGS = { limit: 100, quality: "normal", paused: false, difficulty: "auto" };

// ---------- Estado ----------
const S = {
  user: "",
  u: "",
  games: [],
  analyses: new Map(),
  diag: null,
  log: [],
  puzzles: [],
  lastSync: 0,
  settings: { ...DEFAULT_SETTINGS },
  sync: { running: false, done: 0, total: 0, added: 0, error: null },
  batch: { running: false, done: 0, total: 0, current: null, perGame: null },
  tab: "inicio",
  editingUser: false,
  batchWanted: false,   // el análisis debe seguir (no lo has pausado)
  pendingSession: null, // sesión de entrenamiento pedida desde otra pantalla
  statsFilters: { period: "all", timeClass: "all", color: "all" },
  gameFilters: { q: "", timeClass: "all", result: "all", color: "all", shown: 60 },
};

const batch = new BatchAnalyzer(onBatch);

/** Lo que comparten las vistas. */
const ctx = {
  S,
  openGame,
  go: (tab) => { location.hash = `#${tab}`; },
  reload,
  rerender: () => render(),
  saveSettings,
  currentRating,
};

// ---------- Arranque ----------
installTips();
renderTabs();
init();

async function init() {
  S.user = await getUser();
  S.u = S.user.toLowerCase();
  if (S.user) {
    await loadSettings();
    await reload();
  }
  route();
  if (S.user) autoStart();
}

async function loadSettings() {
  S.settings = { ...DEFAULT_SETTINGS, ...((await getMeta(`settings:${S.u}`)) || {}) };
  S.lastSync = (await getMeta(`lastSync:${S.u}`)) || 0;
}
async function saveSettings(patch) {
  Object.assign(S.settings, patch);
  await setMeta(`settings:${S.u}`, S.settings);
}

/** Vuelve a leer la base de datos y recalcula el diagnóstico. */
async function reload() {
  if (!S.u) return;
  const [games, analyses, log, puzzles] = await Promise.all([
    getAll("games", S.u), getAll("analyses", S.u), trainingLog(S.u), allPuzzles(S.u),
  ]);
  S.games = games.sort((a, b) => b.end - a.end);
  S.analyses = new Map(analyses.filter((a) => a.v === SUMMARY_VERSION || a.failed).map((a) => [a.id, a]));
  S.log = log;
  S.puzzles = puzzles;
  S.diag = diagnose(S.games, S.analyses);
}

/** Al abrir: actualiza las partidas si hace rato que no se hace y reanuda el análisis. */
async function autoStart() {
  S.batchWanted = !S.settings.paused;
  if (S.batchWanted) startBatch();
  const stale = Date.now() - S.lastSync > 30 * 60 * 1000;
  if (!S.games.length || stale) await runSync({ quiet: S.games.length > 0 });
  if (S.batchWanted) startBatch(); // si ya está en marcha, recogerá las nuevas al terminar
}

/** Tu ELO actual en el ritmo que más juegas. */
function currentRating() {
  const counts = {};
  for (const g of S.games.slice(0, 200)) if (g.myRating != null) counts[g.timeClass] = (counts[g.timeClass] || 0) + 1;
  const tc = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
  return S.games.find((g) => g.timeClass === tc)?.myRating ?? null;
}

// ---------- Navegación ----------
function renderTabs() {
  $("tabs").innerHTML = TABS.map((t) => `<a href="#${t.id}" data-tab="${t.id}">${ico(t.icon)}<span>${t.label}</span></a>`).join("");
}

function route() {
  const id = location.hash.slice(1) || "inicio";
  S.tab = TABS.some((t) => t.id === id) ? id : "inicio";
  for (const a of $("tabs").querySelectorAll("a")) {
    const on = a.dataset.tab === S.tab;
    a.classList.toggle("on", on);
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
  render();
  scrollTo(0, 0);
}
addEventListener("hashchange", () => {
  if (S.tab === "entrenar") leaveTraining();
  route();
});

function render() {
  renderHeader();
  const v = $("view");
  v.onclick = null;
  v.oninput = null;
  v.onchange = null;
  v.onsubmit = null;
  v.onkeydown = null;
  document.body.dataset.tab = S.tab;
  if (!S.user || S.editingUser) return renderWelcome(v);
  if (S.tab === "inicio") return renderHome(v);
  if (S.tab === "partidas") return renderGames(v);
  if (S.tab === "estadisticas") return renderStats(v, ctx);
  if (S.tab === "diagnostico") return renderDiagnosis(v, ctx);
  if (S.tab === "entrenar") return renderTraining(v, ctx);
}

// ---------- Cabecera ----------
function renderHeader() {
  const btn = $("btn-menu");
  btn.hidden = !S.user;
  btn.innerHTML = `${ico("user")}<span class="uc-name">${esc(S.user)}</span>`;
  renderActivity();
}

function renderActivity() {
  const a = $("activity");
  if (S.sync.running) {
    a.hidden = false;
    a.innerHTML = `<span class="spin">${ico("refresh")}</span><span class="act-text">Descargando partidas</span>`;
    a.title = "Descargando tus partidas de chess.com";
  } else if (S.batch.running) {
    a.hidden = false;
    a.innerHTML = `<span class="pulse-dot"></span><span class="act-text">Analizando</span><b>${nf(S.batch.done)}/${nf(S.batch.total)}</b>`;
    a.title = "Stockfish está analizando tus partidas";
  } else a.hidden = true;
}

$("btn-menu").onclick = (e) => {
  e.stopPropagation();
  const m = $("menu");
  const open = m.hidden;
  m.hidden = !open;
  $("btn-menu").setAttribute("aria-expanded", String(open));
  if (open) {
    m.innerHTML = `
      <div class="menu-head">${ico("user")}<div><b>${esc(S.user)}</b><div class="muted small">${plural(S.games.length, "partida", "partidas")} · actualizadas ${ago(S.lastSync)}</div></div></div>
      <button role="menuitem" data-m="sync">${ico("refresh")} Actualizar partidas</button>
      <a role="menuitem" href="../review/review.html?from=panel">${ico("board")} Revisar otra partida (PGN o enlace)</a>
      <button role="menuitem" data-m="user">${ico("user")} Cambiar de usuario</button>
      <button role="menuitem" data-m="sound">${ico(soundOn() ? "sound" : "mute")} Sonido al mover: ${soundOn() ? "activado" : "desactivado"}</button>
      <div class="menu-sep"></div>
      <button role="menuitem" data-m="export">${ico("download")} Guardar copia de seguridad</button>
      <button role="menuitem" data-m="import">${ico("upload")} Cargar copia de seguridad</button>`;
  }
};
document.addEventListener("click", (e) => {
  if (!$("menu").hidden && !e.target.closest(".menu-wrap")) { $("menu").hidden = true; $("btn-menu").setAttribute("aria-expanded", "false"); }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("menu").hidden) { $("menu").hidden = true; $("btn-menu").focus(); }
});
$("menu").onclick = async (e) => {
  const b = e.target.closest("[data-m]");
  if (!b) return;
  $("menu").hidden = true;
  const m = b.dataset.m;
  if (m === "sync") { location.hash = "#inicio"; runSync(); }
  if (m === "user") { S.editingUser = true; render(); }
  if (m === "export") exportBackup();
  if (m === "sound") { setSound(!soundOn()); if (soundOn()) playSound("move"); toast(soundOn() ? "Sonido activado." : "Sonido desactivado."); renderSoundBtn(); }
  if (m === "import") $("file-import").click();
};

async function exportBackup() {
  try {
    const data = await exportAll();
    const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `revisor-ajedrez-copia-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast("Copia de seguridad guardada en tus descargas.");
  } catch (err) {
    toast("No he podido crear la copia de seguridad.");
  }
}

$("file-import").onchange = async (e) => {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;
  try {
    const n = await importAll(JSON.parse(await file.text()));
    await reload();
    render();
    toast(`Copia cargada: ${nf(n)} registros.`);
  } catch (err) {
    toast(err.message?.startsWith("Ese archivo") ? err.message : "No he podido leer esa copia de seguridad.");
  }
};

// ---------- Bienvenida / usuario ----------
function renderWelcome(v) {
  const editing = S.editingUser && S.user;
  v.innerHTML = `
  <section class="welcome">
    <div class="welcome-hero">
      <div class="kicker">${editing ? "Cambiar de usuario" : "Tu entrenador de ajedrez personal"}</div>
      <h1>${editing ? "¿Qué usuario de chess.com quieres usar?" : "Descubre qué te hace perder partidas y entrénalo"}</h1>
      <p class="lead">Importo tus partidas de chess.com, Stockfish las analiza <b>en tu propio equipo</b> (gratis, sin enviar nada a ningún servidor) y te digo qué mejorar, con ejercicios hechos a tu medida.</p>
      <form id="user-form" class="user-form" autocomplete="off">
        <label class="sr" for="user-input">Usuario de chess.com</label>
        <input id="user-input" placeholder="Tu usuario de chess.com" value="${esc(editing ? S.user : "")}" required autofocus>
        <button class="btn primary">${editing ? "Cambiar" : "Empezar"} ${ico("arrow")}</button>
        ${editing ? `<button type="button" class="btn ghost" id="user-cancel">Cancelar</button>` : ""}
      </form>
      <p id="user-error" class="error" hidden></p>
    </div>
    <ol class="steps">
      <li class="step"><div class="step-ico">${ico("download")}</div><div><b>1. Importa</b><p>Descargo todo tu historial de chess.com. Solo hace falta tu nombre de usuario.</p></div></li>
      <li class="step"><div class="step-ico">${ico("board")}</div><div><b>2. Analiza</b><p>Stockfish revisa cada partida y mide tus errores: en qué fase, de qué tipo y cuánto te cuestan.</p></div></li>
      <li class="step"><div class="step-ico">${ico("dumbbell")}</div><div><b>3. Entrena</b><p>Te digo tus puntos débiles y te preparo ejercicios con tus propios errores y problemas por tema.</p></div></li>
    </ol>
  </section>`;
  v.onsubmit = async (e) => {
    e.preventDefault();
    const btn = v.querySelector("#user-form .primary");
    btn.disabled = true;
    $("user-error").hidden = true;
    let name = null;
    try { name = await checkUser($("user-input").value); } catch { /* sin conexión */ }
    btn.disabled = false;
    if (!name) {
      $("user-error").textContent = navigator.onLine ? "No encuentro ese usuario en chess.com. Revisa cómo se escribe." : "Sin conexión a internet.";
      $("user-error").hidden = false;
      return;
    }
    S.batchWanted = false;
    batch.pause();
    S.user = name;
    S.u = name.toLowerCase();
    S.editingUser = false;
    await setUser(name);
    await loadSettings();
    await reload();
    location.hash = "#inicio";
    route();
    autoStart();
  };
  v.onclick = (e) => { if (e.target.closest("#user-cancel")) { S.editingUser = false; render(); } };
}

// ---------- Importación y análisis ----------
async function runSync({ quiet = false } = {}) {
  if (S.sync.running) return;
  S.sync = { running: true, done: 0, total: 0, added: 0, error: null };
  refreshHome();
  try {
    let busy = false;
    const r = await syncGames(S.user, {
      onProgress: (p) => {
        Object.assign(S.sync, p);
        refreshHome(["sync"]);
        renderActivity();
        // Muestra las partidas según llegan y empieza a analizar sin esperar a todo el historial.
        if (!busy && (p.done === 1 || p.done % 4 === 0)) {
          busy = true;
          reload().then(() => {
            busy = false;
            refreshHome(["hello", "analysis", "recent"]);
            if (S.batchWanted && !batch.running) startBatch();
          });
        }
      },
    });
    S.lastSync = Date.now();
    await reload();
    if (!quiet || r.added) toast(r.added ? `${plural(r.added, "partida nueva", "partidas nuevas")} importada${r.added === 1 ? "" : "s"}.` : "Tus partidas ya estaban al día.");
  } catch (err) {
    S.sync.error = err.message === "not-found" ? "chess.com no encuentra ese usuario." : err.message || "No he podido descargar tus partidas.";
    if (!quiet) toast(S.sync.error);
  }
  S.sync.running = false;
  if (S.tab === "inicio" || S.tab === "partidas") render(); else renderActivity();
}

function startBatch() {
  if (!S.games.length || batch.running) return;
  S.batchWanted = true;
  if (S.settings.paused) saveSettings({ paused: false });
  batch.start(S.u, { limit: S.settings.limit, quality: S.settings.quality });
}

let lastDone = -1;
let reloadTimer = null;
function onBatch(st) {
  const finished = st.done !== lastDone;
  lastDone = st.done;
  S.batch = st;
  renderActivity();
  refreshHome(["analysis"]);
  if (finished || !st.running) {
    // Recarga en grupo para no recalcular con cada partida.
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(async () => {
      const wasReady = S.diag?.ready;
      await reload();
      if (S.tab === "inicio") refreshHome(wasReady === S.diag?.ready ? ["tiles", "priorities", "recent", "train"] : null);
      // Terminó su lista pero han llegado partidas nuevas: sigue con ellas.
      if (!batch.running && S.batchWanted && st.processed > 0) {
        const sc = analysisScope();
        if (sc.done < sc.total) startBatch();
      }
    }, st.running ? 1500 : 0);
  }
}

/** Partidas pendientes de analizar en el alcance elegido (sin contar la que está en curso). */
function analysisScope() {
  const lim = S.settings.limit === "all" ? S.games.length : Math.min(S.settings.limit, S.games.length);
  const recent = S.games.slice(0, lim);
  const done = recent.filter((g) => S.analyses.has(g.id)).length;
  return { total: recent.length, done };
}

// ---------- Inicio ----------
function renderHome(v) {
  v.innerHTML = `
    <section class="home">
      <div class="home-hello">
        <div>
          <h1>Hola, ${esc(S.user)}</h1>
          <p class="muted" id="h-hello"></p>
        </div>
        <button class="btn ghost" data-act="sync" ${S.sync.running ? "disabled" : ""}>${ico("refresh")} Actualizar partidas</button>
      </div>
      <div id="h-sync"></div>
      <div class="home-grid">
        <div id="h-analysis" class="card an-card"></div>
        <div id="h-train" class="card train-card"></div>
      </div>
      <div id="h-priorities"></div>
      <div id="h-tiles"></div>
      <div id="h-recent"></div>
    </section>`;
  refreshHome();
  v.onclick = (e) => {
    const b = e.target.closest("[data-act]");
    const row = e.target.closest(".grow");
    if (row) return openGame(row.dataset.id);
    if (!b) return;
    const act = b.dataset.act;
    if (act === "sync") runSync();
    if (act === "analyze") startBatch();
    if (act === "pause") { S.batchWanted = false; saveSettings({ paused: true }); batch.pause(); }
    if (act === "daily") { S.pendingSession = { kind: "daily" }; location.hash = "#entrenar"; }
    if (act === "topic") { S.pendingSession = { kind: "topic", topic: b.dataset.topic }; location.hash = "#entrenar"; }
  };
  v.onkeydown = (e) => { if (e.key === "Enter" && e.target.matches(".grow")) openGame(e.target.dataset.id); };
  v.onchange = async (e) => {
    if (e.target.id === "opt-limit") {
      const val = e.target.value === "all" ? "all" : Number(e.target.value);
      const was = batch.running;
      if (was) batch.pause();
      await saveSettings({ limit: val });
      if (was) startBatch(); else refreshHome(["analysis"]);
    }
    if (e.target.id === "opt-quality") {
      const was = batch.running;
      if (was) batch.pause();
      await saveSettings({ quality: e.target.value });
      if (was) startBatch(); else refreshHome(["analysis"]);
    }
  };
}

/** Repinta partes de la pantalla de inicio (si está visible). */
function refreshHome(parts = null) {
  if (S.tab !== "inicio" || !S.user || S.editingUser || !$("h-analysis")) return;
  const want = (p) => !parts || parts.includes(p);
  if (want("hello")) $("h-hello").textContent = S.sync.running && !S.games.length ? "Preparando tu historial…"
    : `${plural(S.games.length, "partida", "partidas")} en tu historial · ${S.sync.running ? "actualizando…" : `actualizado ${ago(S.lastSync)}`}`;
  if (want("sync")) $("h-sync").innerHTML = syncCard();
  if (want("analysis")) updateAnalysisCard();
  if (want("train")) $("h-train").innerHTML = trainCard();
  if (want("priorities")) $("h-priorities").innerHTML = prioritiesSection();
  if (want("tiles")) $("h-tiles").innerHTML = tilesSection();
  if (want("recent")) $("h-recent").innerHTML = recentSection();
}

function syncCard() {
  const s = S.sync;
  if (s.running) {
    const p = s.total ? s.done / s.total : 0;
    return `<div class="card notice">
      <div class="notice-row"><span class="spin">${ico("refresh")}</span><div><b>Descargando tus partidas de chess.com…</b>
      <div class="muted small">${s.total ? `Mes ${nf(Math.min(s.done + 1, s.total))} de ${nf(s.total)}` : "Buscando tu historial"} · ${plural(s.added, "partida nueva", "partidas nuevas")}</div></div></div>
      <div class="pbar"><div style="width:${Math.round(p * 100)}%"></div></div></div>`;
  }
  if (s.error) return `<div class="card notice bad"><div class="notice-row">${ico("info")}<div><b>No he podido actualizar tus partidas.</b><div class="muted small">${esc(s.error)}</div></div>
    <button class="btn ghost small" data-act="sync">Reintentar</button></div></div>`;
  return "";
}

function updateAnalysisCard() {
  const box = $("h-analysis");
  if (!box) return;
  const st = S.batch;
  const scope = analysisScope();
  const total = st.running ? st.total : scope.total;
  const done = st.running ? st.done : scope.done;
  const left = Math.max(0, total - done);
  const p = total ? done / total : 0;
  let status;
  if (!S.games.length) status = S.sync.running ? "Esperando a que terminen de descargarse tus partidas…" : "Aún no hay partidas que analizar.";
  else if (st.running && st.current) {
    const eta = st.perGame ? ` · quedan unos ${duration(st.perGame * left)}` : "";
    status = `Analizando la partida contra <b>${esc(st.current.opp)}</b>${eta}`;
  } else if (st.running) status = "Preparando Stockfish…";
  else if (left) status = S.settings.paused ? `En pausa. Quedan ${plural(left, "partida", "partidas")} por analizar.` : `Quedan ${plural(left, "partida", "partidas")} por analizar.`;
  else status = `${ico("check", "ok")} Tus ${plural(total, "partida más reciente está analizada", "partidas más recientes están analizadas")}.`;

  // Solo se rehace el contenido si cambia la estructura (para no cerrar los desplegables).
  const key = `${st.running}|${!!left}|${S.games.length > 0}`;
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    const limits = [[50, "Las últimas 50"], [100, "Las últimas 100"], [200, "Las últimas 200"], [500, "Las últimas 500"], ["all", "Todas"]];
    box.innerHTML = `
      <div class="an-head">
        <div class="card-title">${ico("board")}<h2>Análisis con Stockfish</h2></div>
        ${st.running ? `<button class="btn ghost" data-act="pause">${ico("pause")} Pausar</button>`
          : left && S.games.length ? `<button class="btn primary" data-act="analyze">${ico("play")} Analizar</button>` : ""}
      </div>
      <div class="an-count"><b id="an-done"></b> <span id="an-of"></span></div>
      <div class="pbar big ${st.running ? "running" : ""}"><div id="an-fill"></div></div>
      <p class="an-status" id="an-status"></p>
      <div class="an-opts">
        <label>Analizar <select id="opt-limit">${limits.map(([v, t]) => `<option value="${v}"${String(v) === String(S.settings.limit) ? " selected" : ""}>${t}</option>`).join("")}</select></label>
        <label>Calidad <select id="opt-quality">${Object.entries(QUALITY).map(([k, q]) => `<option value="${k}"${k === S.settings.quality ? " selected" : ""}>${q.label} (${q.hint})</option>`).join("")}</select></label>
      </div>
      <p class="muted small an-note">${ico("info")} Se analiza en tu equipo mientras esta página esté abierta. Si sales, continúa al volver.</p>`;
  }
  $("an-done").textContent = nf(done);
  $("an-of").textContent = `de ${plural(total, "partida analizada", "partidas analizadas")}`;
  $("an-fill").style.width = `${Math.round(p * 100)}%`;
  $("an-status").innerHTML = status;
}

function trainCard() {
  const now = Date.now();
  const due = S.puzzles.filter((p) => isDue(p, now)).length;
  const today = doneToday(S.log);
  const st = streak(S.log);
  const topics = (S.diag?.ready ? S.diag.topics : ["mine", "tactics", "hanging", "mate"]).slice(0, 3);
  return `
    <div class="card-title">${ico("dumbbell")}<h2>Entrenamiento de hoy</h2></div>
    <div class="train-stats">
      <div class="ts ${st ? "hot" : ""}">${ico("fire")}<b>${nf(st)}</b><span>${st === 1 ? "día seguido" : "días seguidos"}</span></div>
      <div class="ts">${ico("check")}<b>${nf(today)}</b><span>hechos hoy</span></div>
      <div class="ts">${ico("refresh")}<b>${nf(due)}</b><span>por repasar</span></div>
    </div>
    <p class="muted">10 ejercicios elegidos para ti${S.diag?.ready ? " según tu diagnóstico" : ""}: ${topics.map((t) => `<b>${esc(TOPICS[t].name.toLowerCase())}</b>`).join(", ")}${due ? " y tus repasos pendientes" : ""}.</p>
    <button class="btn primary wide" data-act="daily">${ico("play")} Empezar entrenamiento</button>`;
}

function prioritiesSection() {
  const d = S.diag;
  if (!d) return "";
  if (!d.ready) {
    const p = d.analyzed / d.needed;
    return `<div class="card soon">
      <div class="card-title">${ico("pulse")}<h2>Tu diagnóstico</h2></div>
      <p>Cuando haya <b>${d.needed} partidas analizadas</b> te diré cuáles son tus puntos débiles y qué entrenar. Llevas <b>${d.analyzed}</b>.</p>
      <div class="pbar"><div style="width:${Math.round(p * 100)}%"></div></div></div>`;
  }
  const top = d.weaknesses.slice(0, 3);
  if (!top.length) return `<div class="card soon"><div class="card-title">${ico("star")}<h2>Tus prioridades</h2></div>
    <p>¡No encuentro ningún punto débil claro en tus últimas ${d.analyzed} partidas! Sigue entrenando táctica para mantener el nivel.</p></div>`;
  return `<div class="section-head"><h2>Tus prioridades</h2><a href="#diagnostico" class="link">Ver el diagnóstico completo ${ico("arrow")}</a></div>
    <div class="prio-grid">${top.map((w, k) => `
      <article class="card prio sev-${w.severity}">
        <div class="prio-top"><span class="prio-n">${k + 1}</span><span class="prio-ico">${ico(w.icon)}</span><span class="sev">${SEVERITY_LABEL[w.severity]}</span></div>
        <h3>${esc(w.title)}</h3>
        <p class="muted">${w.facts[0]}</p>
        ${w.topics.length ? `<button class="btn soft" data-act="topic" data-topic="${w.topics[0]}">${ico("dumbbell")} Entrenar esto</button>` : `<a class="btn soft" href="#diagnostico">${ico("bulb")} Ver consejos</a>`}
      </article>`).join("")}</div>`;
}

function tilesSection() {
  if (!S.games.length) return "";
  const st = computeStats(S.games, S.analyses);
  const tcs = Object.entries(st.ratingNow).sort((a, b) => b[1].n - a[1].n).slice(0, 2);
  const tiles = tcs.map(([tc, r]) => {
    const pts = st.rating[tc].slice(-30).map((p) => p.r);
    const d = r.delta30;
    return `<div class="card tile">
      <div class="tile-label">ELO ${esc(tcLabel(tc).toLowerCase())}</div>
      <div class="tile-row"><div class="tile-value">${nf(r.r)}</div>${sparkline(pts)}</div>
      <div class="tile-delta ${d > 0 ? "up" : d < 0 ? "down" : ""}">${d == null ? `Máximo: ${nf(r.best)}` : `${d > 0 ? "▲ +" : d < 0 ? "▼ " : ""}${d === 0 ? "Igual" : nf(d)} en 30 días`}</div>
    </div>`;
  });
  const last = st.accSeries.slice(-20);
  const avg = last.length ? last.reduce((s, p) => s + p.y, 0) / last.length : null;
  tiles.push(`<div class="card tile">
    <div class="tile-label">Partidas</div>
    <div class="tile-value">${nf(st.total.n)}</div>
    ${wdlBar(st.total, { tall: false })}
    <div class="tile-delta">${pc(st.total.score * 100)} de los puntos</div></div>`);
  tiles.push(`<div class="card tile">
    <div class="tile-label">Precisión media</div>
    <div class="tile-row"><div class="tile-value">${avg == null ? "—" : pc(avg)}</div>${sparkline(last.map((p) => p.y))}</div>
    <div class="tile-delta">${last.length ? `en tus últimas ${last.length} partidas analizadas` : "aún sin partidas analizadas"}</div></div>`);
  return `<div class="tiles">${tiles.join("")}</div>`;
}

function recentSection() {
  if (!S.games.length) return "";
  return `<div class="section-head"><h2>Últimas partidas</h2><a href="#partidas" class="link">Ver todas ${ico("arrow")}</a></div>
    <ul class="card glist">${S.games.slice(0, 6).map((g) => gameRow(g, S.analyses.get(g.id))).join("")}</ul>`;
}

// ---------- Partidas ----------
function renderGames(v) {
  if (!S.games.length) {
    v.innerHTML = emptyState("list", "Aún no hay partidas", S.sync.running ? "Estoy descargando tu historial de chess.com…" : "Pulsa «Actualizar partidas» en el inicio para descargar tu historial.");
    return;
  }
  const f = S.gameFilters;
  const tcs = Object.keys({ bullet: 1, blitz: 1, rapid: 1, daily: 1 }).filter((tc) => S.games.some((g) => g.timeClass === tc));
  v.innerHTML = `
    <section class="games-view">
      <div class="page-head"><h1>Tus partidas</h1><p class="muted">Toca una partida para revisarla jugada a jugada.</p></div>
      <div class="filters">
        <label class="search">${ico("search")}<input id="g-q" type="search" placeholder="Rival o apertura" value="${esc(f.q)}" aria-label="Buscar por rival o apertura"></label>
        ${seg("timeClass", [["all", "Todos"], ...tcs.map((tc) => [tc, tcLabel(tc)])], f.timeClass)}
        ${seg("result", [["all", "Todas"], ["win", "Ganadas"], ["loss", "Perdidas"], ["draw", "Tablas"]], f.result)}
        ${seg("color", [["all", "Ambos"], ["w", "Blancas"], ["b", "Negras"]], f.color)}
      </div>
      <div id="g-list"></div>
    </section>`;
  const paint = () => {
    const q = f.q.trim().toLowerCase();
    const list = S.games.filter((g) => (f.timeClass === "all" || g.timeClass === f.timeClass)
      && (f.result === "all" || g.result === f.result)
      && (f.color === "all" || g.color === f.color)
      && (!q || g.oppName.toLowerCase().includes(q) || (g.family || "").toLowerCase().includes(q) || (g.opening || "").toLowerCase().includes(q)
        || familyEsLower(g.family).includes(q)));
    const shown = list.slice(0, f.shown);
    $("g-list").innerHTML = list.length
      ? `<p class="muted small count">${list.length === S.games.length ? plural(list.length, "partida", "partidas") : `${nf(list.length)} de ${plural(S.games.length, "partida", "partidas")}`}</p>
         <ul class="card glist">${shown.map((g) => gameRow(g, S.analyses.get(g.id))).join("")}</ul>
         ${list.length > shown.length ? `<button class="btn ghost wide more" data-act="more">Mostrar más (${nf(list.length - shown.length)} restantes)</button>` : ""}`
      : emptyState("search", "Ninguna partida coincide", "Prueba a quitar algún filtro.");
  };
  paint();
  v.oninput = (e) => { if (e.target.id === "g-q") { f.q = e.target.value; f.shown = 60; paint(); } };
  v.onclick = (e) => {
    const row = e.target.closest(".grow");
    if (row) return openGame(row.dataset.id);
    const b = e.target.closest(".segctl button");
    if (b) {
      const name = b.closest(".segctl").dataset.name;
      f[name] = b.dataset.v;
      f.shown = 60;
      for (const x of b.parentElement.children) { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", String(x === b)); }
      return paint();
    }
    if (e.target.closest("[data-act=more]")) { f.shown += 100; paint(); }
  };
  v.onkeydown = (e) => { if (e.key === "Enter" && e.target.matches(".grow")) openGame(e.target.dataset.id); };
}
const familyEsLower = (f) => (f ? familyEs(f).toLowerCase() : "");

// ---------- Abrir una partida en la revisión ----------
async function openGame(id, ply = null) {
  const g = S.games.find((x) => x.id === id);
  if (!g) return;
  await saveGame({ id: g.id, pgn: g.pgn, white: g.color === "w" ? S.user : g.oppName, black: g.color === "b" ? S.user : g.oppName, user: S.user });
  const q = new URLSearchParams({ id: g.id, from: "panel" });
  if (ply != null) q.set("ply", String(ply + 1));
  location.href = `../review/review.html?${q}`;
}

// ---------- App instalable ----------
// (En localhost no se registra, para ver siempre la última versión mientras se desarrolla.)
if (!isExtension && "serviceWorker" in navigator && location.protocol !== "file:" && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  navigator.serviceWorker.register("../sw.js").catch(() => {});
}
