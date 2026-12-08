// Ejercicios: temas de entrenamiento, ejercicios sacados de tus partidas, problemas de Lichess
// por tema (base de datos abierta, CC0), repetición espaciada y sesión diaria personalizada.
import { Chess } from "../lib/chess.js/chess.js";
import { getAll, put, get, getMeta, setMeta } from "./db.js";
import { pgnSans } from "./openings.js";

// ---------- Temas ----------
// own: temas de error de tus partidas que alimentan este tema. lichess: "ángulos" de Lichess.
export const TOPICS = {
  mine:      { name: "Tus errores",            icon: "target",  desc: "Las posiciones de tus partidas donde te equivocaste. Encuentra lo que debiste jugar.", own: "*", lichess: [] },
  opening:   { name: "Tus aperturas",          icon: "book",    desc: "Los momentos en que te saliste mal de la teoría. Aprende la jugada buena.", own: ["opening"], lichess: [] },
  hanging:   { name: "Piezas indefensas",      icon: "shield",  desc: "Ver qué pieza queda sin defensa: la tuya o la de tu rival.", own: ["hanging", "missedPunish"], lichess: ["hangingPiece"] },
  tactics:   { name: "Dobles ataques y clavadas", icon: "fork", desc: "Las tácticas que más partidas deciden: dobles ataques, clavadas, enfiladas y ataques a la descubierta.", own: ["missedTactic"], lichess: ["fork", "pin", "skewer", "discoveredAttack"] },
  mate:      { name: "Dar jaque mate",         icon: "crown",   desc: "Mates en 1, 2 y 3 jugadas. Calcula todos los jaques.", own: ["missedMate"], lichess: ["mateIn1", "mateIn2", "mateIn3"] },
  defense:   { name: "Defensa y rey seguro",   icon: "castle",  desc: "Encontrar la única defensa y no dejar que te den mate.", own: ["allowedMate"], lichess: ["defensiveMove"] },
  endgame:   { name: "Finales",                icon: "flag",    desc: "Finales de peones y de torres: la técnica que convierte ventajas en victorias.", ownPhase: "endgame", lichess: ["endgame", "rookEndgame", "pawnEndgame"] },
  advantage: { name: "Rematar la ventaja",     icon: "bolt",    desc: "Posiciones ganadoras: encuentra la jugada que decide.", own: [], lichess: ["crushing"] },
  quiet:     { name: "Jugadas de plan",        icon: "compass", desc: "Jugadas tranquilas pero fuertes, sin capturas ni jaques.", own: ["positional"], lichess: ["quietMove"] },
};
export const TOPIC_ORDER = ["mine", "opening", "hanging", "tactics", "mate", "defense", "endgame", "advantage", "quiet"];

/** Temas de entrenamiento de un ejercicio sacado de tus partidas. */
export function topicsForCandidate(c) {
  const t = new Set(["mine"]);
  if (c.kind === "book") { t.add("opening"); return [...t]; }
  for (const [key, topic] of Object.entries(TOPICS)) {
    if (Array.isArray(topic.own) && topic.own.some((x) => c.themes.includes(x))) t.add(key);
    if (topic.ownPhase && c.phase === topic.ownPhase) t.add(key);
  }
  return [...t];
}

/** Registro de ejercicio a partir de una posición de tu partida (ver insights.js). */
export function puzzleFromCandidate(c, gameRec, unique) {
  return {
    id: `own:${gameRec.id}:${c.ply}`,
    user: gameRec.user,
    source: c.kind === "book" ? "book" : "own",
    topics: topicsForCandidate(c),
    fen: c.fen,
    solution: [c.best],
    accept: c.kind === "book" ? c.book : null, // jugadas que también valen (libro)
    unique: c.kind === "book" ? true : unique,
    pv: c.pv,
    gameId: gameRec.id,
    ply: c.ply,
    opp: gameRec.oppName,
    end: gameRec.end,
    playedSan: c.playedSan,
    bestSan: c.bestSan,
    loss: c.loss,
    winBefore: c.winBefore, // tu probabilidad de ganar con la mejor jugada (0–100)
    themes: c.themes,
    createdAt: Date.now(),
    srs: null,
  };
}

// ---------- Lichess ----------
const DIFFS = ["easiest", "easier", "normal", "harder", "hardest"];
export const DIFF_LABEL = { easiest: "Muy fácil", easier: "Fácil", normal: "Normal", harder: "Difícil", hardest: "Muy difícil" };

/** Dificultad recomendada según tu ELO (Lichess la ajusta sobre un jugador de 1500). */
export function difficultyFor(rating) {
  if (!rating) return "normal";
  if (rating < 800) return "easiest";
  if (rating < 1150) return "easier";
  if (rating < 1650) return "normal";
  if (rating < 2050) return "harder";
  return "hardest";
}

/** Posición inicial de un problema de Lichess: tras jugar todas las jugadas de su partida. */
function lichessFen(pgn) {
  const g = new Chess();
  for (const san of pgnSans(pgn)) g.move(san);
  return g.fen();
}

/** Descarga `nb` problemas de un ángulo de Lichess y los guarda. Devuelve los nuevos. */
export async function fetchLichess(angle, topic, difficulty = "normal", nb = 15) {
  const url = `https://lichess.org/api/puzzle/batch/${encodeURIComponent(angle)}?nb=${nb}&difficulty=${DIFFS.includes(difficulty) ? difficulty : "normal"}`;
  let res;
  try { res = await fetch(url, { headers: { Accept: "application/json" } }); }
  catch { throw new Error("offline"); }
  if (!res.ok) throw new Error(`lichess-${res.status}`);
  const { puzzles = [] } = await res.json();
  const out = [];
  for (const p of puzzles) {
    try {
      const id = `li:${p.puzzle.id}`;
      const old = await get("puzzles", id);
      if (old) {
        if (!old.topics.includes(topic)) { old.topics.push(topic); await put("puzzles", old); }
        continue;
      }
      out.push({
        id,
        user: "*",
        source: "lichess",
        topics: [topic],
        fen: p.puzzle.fen || lichessFen(p.game.pgn),
        solution: p.puzzle.solution,
        rating: p.puzzle.rating,
        themes: p.puzzle.themes,
        lichessId: p.puzzle.id,
        difficulty,
        createdAt: Date.now(),
        srs: null,
      });
    } catch { /* problema que no se puede leer: se ignora */ }
  }
  await put("puzzles", out);
  return out;
}

// ---------- Repetición espaciada ----------
const DAY = 24 * 3600 * 1000;

/** Actualiza el registro de repaso de un ejercicio. ok: resuelto a la primera. */
export function grade(p, ok, now = Date.now()) {
  const s = p.srs || { reps: 0, lapses: 0, ivl: 0, due: now, seen: 0 };
  s.seen = (s.seen || 0) + 1;
  s.last = now;
  s.lastOk = ok;
  if (ok) {
    s.reps++;
    s.ivl = s.ivl >= 1 ? Math.round(s.ivl * 2.5) : s.lapses ? 1 : 3;
    s.due = now + s.ivl * DAY;
  } else {
    s.lapses++;
    s.ivl = 0;
    s.due = now + DAY; // vuelve mañana
  }
  p.srs = s;
  return p;
}

export const isDue = (p, now = Date.now()) => !!p.srs && p.srs.due <= now;
export const isNew = (p) => !p.srs;

// ---------- Registro de entrenamiento ----------
const logKey = (user) => `trainLog:${user}`;

export async function logAttempt(user, entry) {
  const log = (await getMeta(logKey(user))) || [];
  log.push({ t: Date.now(), ...entry });
  await setMeta(logKey(user), log.slice(-5000));
}

export async function trainingLog(user) {
  return (await getMeta(logKey(user))) || [];
}

const dayKey = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

/** Racha de días seguidos entrenando (hoy o ayer cuentan para no romperla). */
export function streak(log, now = Date.now()) {
  const days = new Set(log.map((e) => dayKey(e.t)));
  let k = days.has(dayKey(now)) ? 0 : 1;
  if (!days.has(dayKey(now - k * DAY))) return 0;
  let s = 0;
  while (days.has(dayKey(now - (k + s) * DAY))) s++;
  return s;
}

/** Estadísticas por tema: intentos y aciertos a la primera. */
export function topicStats(log, since = 0) {
  const out = {};
  for (const e of log) {
    if (e.t < since) continue;
    const s = (out[e.topic] ||= { n: 0, ok: 0 });
    s.n++;
    if (e.ok) s.ok++;
  }
  return out;
}

export const doneToday = (log, now = Date.now()) => log.filter((e) => dayKey(e.t) === dayKey(now)).length;

// ---------- Selección de ejercicios ----------
/** Ejercicios disponibles para `user`: los tuyos y los de Lichess. */
export async function allPuzzles(user) {
  const [mine, li] = await Promise.all([getAll("puzzles", user), getAll("puzzles", "*")]);
  return [...mine, ...li];
}

const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/**
 * Prepara una serie de `n` ejercicios de un tema: primero los repasos pendientes,
 * luego ejercicios nuevos (de tus partidas antes que de Lichess). Si faltan y hay
 * conexión, descarga problemas de Lichess.
 */
export async function buildTopicSet(user, topic, n, difficulty) {
  let pool = (await allPuzzles(user)).filter((p) => p.topics.includes(topic));
  const now = Date.now();
  const pick = () => {
    const due = shuffle(pool.filter((p) => isDue(p, now)));
    const fresh = pool.filter(isNew);
    const own = shuffle(fresh.filter((p) => p.source !== "lichess")).sort((a, b) => (b.loss || 0) - (a.loss || 0));
    const li = shuffle(fresh.filter((p) => p.source === "lichess" && (!difficulty || p.difficulty === difficulty)));
    return [...due, ...own, ...li].slice(0, n);
  };
  let set = pick();
  let offline = false;
  const angles = TOPICS[topic]?.lichess || [];
  if (set.length < n && angles.length) {
    for (const angle of shuffle([...angles])) {
      try {
        await fetchLichess(angle, topic, difficulty, 12);
      } catch (e) {
        if (e.message === "offline") { offline = true; break; }
      }
      pool = (await allPuzzles(user)).filter((p) => p.topics.includes(topic));
      set = pick();
      if (set.length >= n) break;
    }
  }
  if (set.length < n) {
    // Sin suficientes nuevos: repasa los ya vistos que menos dominas.
    const ids = new Set(set.map((p) => p.id));
    const seen = pool.filter((p) => !ids.has(p.id) && p.srs)
      .sort((a, b) => (b.srs.lapses - a.srs.lapses) || (a.srs.due - b.srs.due));
    set = [...set, ...seen.slice(0, n - set.length)];
  }
  return { set, offline };
}

/**
 * Sesión del día: repasos pendientes y ejercicios de tus temas prioritarios
 * (según el diagnóstico). `priorities`: lista de temas ordenada por importancia.
 */
export async function buildDailySet(user, priorities, difficulty, n = 10) {
  const all = await allPuzzles(user);
  const now = Date.now();
  const due = shuffle(all.filter((p) => isDue(p, now))).slice(0, Math.ceil(n * 0.4));
  const taken = new Set(due.map((p) => p.id));
  const topics = priorities.length ? priorities : ["mine", "tactics", "hanging", "mate"];
  const weights = topics.map((_, k) => Math.max(1, topics.length - k));
  const total = weights.reduce((a, b) => a + b, 0);
  const left = n - due.length;
  const want = topics.map((_, k) => Math.max(1, Math.round((left * weights[k]) / total)));
  const out = [...due];
  let offline = false;
  for (let k = 0; k < topics.length && out.length < n; k++) {
    const { set, offline: off } = await buildTopicSet(user, topics[k], want[k] + 2, difficulty);
    offline ||= off;
    let added = 0;
    for (const p of set) {
      if (out.length >= n || added >= want[k]) break;
      if (taken.has(p.id)) continue;
      taken.add(p.id);
      out.push({ ...p, _topic: topics[k] });
      added++;
    }
  }
  // Relleno con cualquier ejercicio nuevo si aún faltan.
  if (out.length < n) {
    for (const p of shuffle(all.filter((x) => !taken.has(x.id) && isNew(x)))) {
      if (out.length >= n) break;
      taken.add(p.id);
      out.push(p);
    }
  }
  return { set: shuffle(out), offline };
}

/** Cuántos ejercicios hay por tema (y cuántos tocan repasar). */
export function topicCounts(puzzles, now = Date.now()) {
  const out = {};
  for (const key of TOPIC_ORDER) out[key] = { total: 0, own: 0, due: 0, fresh: 0 };
  for (const p of puzzles) {
    for (const t of p.topics) {
      const c = out[t];
      if (!c) continue;
      c.total++;
      if (p.source !== "lichess") c.own++;
      if (isDue(p, now)) c.due++;
      if (isNew(p)) c.fresh++;
    }
  }
  return out;
}
