// Estadísticas del historial: resultados, ELO, aperturas, rivales y, con las partidas
// analizadas, precisión, fases, tipos de error, tiempo y conversión de ventajas.
import { THEME_KEYS, PHASE_KEYS } from "./insights.js";

const DAY = 24 * 3600 * 1000;
export const PERIODS = { 30: "Últimos 30 días", 90: "Últimos 3 meses", 365: "Último año", all: "Todo" };
export const TIME_CLASSES = { bullet: "Bala", blitz: "Blitz", rapid: "Rápida", daily: "Diaria" };

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const score = (w, d, n) => (n ? (w + d / 2) / n : null);

function wdl(list) {
  const o = { n: list.length, w: 0, d: 0, l: 0 };
  for (const g of list) o[g.result === "win" ? "w" : g.result === "draw" ? "d" : "l"]++;
  o.score = score(o.w, o.d, o.n);
  return o;
}

/** Aplica los filtros: { period: 30|90|365|"all", timeClass: "all"|..., color: "all"|"w"|"b" }. */
export function filterGames(games, { period = "all", timeClass = "all", color = "all" } = {}, now = Date.now()) {
  const since = period === "all" ? 0 : now - Number(period) * DAY;
  return games.filter((g) => g.end >= since
    && (timeClass === "all" || g.timeClass === timeClass)
    && (color === "all" || g.color === color));
}

/** Clasifica el «cómo terminó» de chess.com en pocas categorías. */
export function howGroup(how) {
  if (how === "checkmated") return "mate";
  if (how === "resigned") return "resign";
  if (how === "timeout") return "time";
  if (how === "abandoned") return "abandon";
  if (["agreed"].includes(how)) return "agreed";
  if (["repetition"].includes(how)) return "repetition";
  if (["stalemate"].includes(how)) return "stalemate";
  if (["insufficient", "timevsinsufficient", "50move"].includes(how)) return "material";
  return "other";
}
export const HOW_LABEL = {
  mate: "Jaque mate", resign: "Abandono del rival", time: "Tiempo", abandon: "Desconexión",
  agreed: "Acuerdo", repetition: "Repetición", stalemate: "Ahogado", material: "Material insuficiente", other: "Otros",
};

/**
 * Calcula todas las estadísticas.
 * games: registros de la base de datos (ya filtrados). analyses: mapa id → resumen.
 */
export function computeStats(games, analysesById, now = Date.now()) {
  const sorted = [...games].sort((a, b) => a.end - b.end);
  const total = wdl(sorted);
  const byColor = { w: wdl(sorted.filter((g) => g.color === "w")), b: wdl(sorted.filter((g) => g.color === "b")) };

  // ELO por ritmo (solo partidas puntuables).
  const rating = {};
  for (const g of sorted) {
    if (!g.rated || g.myRating == null || !TIME_CLASSES[g.timeClass]) continue;
    (rating[g.timeClass] ||= []).push({ t: g.end, r: g.myRating });
  }
  const ratingNow = {};
  for (const [tc, pts] of Object.entries(rating)) {
    const last = pts.at(-1);
    const monthAgo = [...pts].reverse().find((p) => p.t <= now - 30 * DAY);
    const best = pts.reduce((a, p) => (p.r > a.r ? p : a), pts[0]);
    ratingNow[tc] = { r: last.r, delta30: monthAgo ? last.r - monthAgo.r : null, best: best.r, n: pts.length };
  }

  // Ritmos.
  const byTime = {};
  for (const tc of Object.keys(TIME_CLASSES)) {
    const l = sorted.filter((g) => g.timeClass === tc);
    if (l.length) byTime[tc] = wdl(l);
  }

  // Aperturas por color.
  const openings = { w: [], b: [] };
  for (const c of ["w", "b"]) {
    const groups = new Map();
    for (const g of sorted) {
      if (g.color !== c) continue;
      const k = g.family || "—";
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(g);
    }
    for (const [family, list] of groups) {
      const accs = list.map((g) => analysesById.get(g.id)?.acc).filter((x) => x != null);
      const after = list.map((g) => analysesById.get(g.id)?.wAfterOpening).filter((x) => x != null);
      openings[c].push({ family, ...wdl(list), acc: mean(accs), nAcc: accs.length, wAfter: mean(after), last: list.at(-1).end });
    }
    openings[c].sort((a, b) => b.n - a.n);
  }

  // Cómo terminan.
  const ends = { win: {}, loss: {}, draw: {} };
  for (const g of sorted) {
    const k = howGroup(g.how);
    ends[g.result][k] = (ends[g.result][k] || 0) + 1;
  }

  // Según el rival.
  const vs = { stronger: [], similar: [], weaker: [] };
  for (const g of sorted) {
    if (g.myRating == null || g.oppRating == null) continue;
    const d = g.oppRating - g.myRating;
    vs[d > 100 ? "stronger" : d < -100 ? "weaker" : "similar"].push(g);
  }
  const vsRival = Object.fromEntries(Object.entries(vs).map(([k, l]) => [k, wdl(l)]));

  // Rachas.
  let cur = 0, curType = null, bestWin = 0, run = 0;
  for (const g of sorted) {
    run = g.result === "win" ? run + 1 : 0;
    bestWin = Math.max(bestWin, run);
  }
  for (let i = sorted.length - 1; i >= 0; i--) {
    const r = sorted[i].result;
    if (curType == null) curType = r;
    if (r !== curType) break;
    cur++;
  }
  const bestVictory = sorted.filter((g) => g.result === "win" && g.oppRating != null && g.rated)
    .reduce((a, g) => (!a || g.oppRating > a.oppRating ? g : a), null);

  // ----- Con análisis -----
  const an = sorted.map((g) => ({ g, a: analysesById.get(g.id) })).filter((x) => x.a && !x.a.failed);
  const A = an.map((x) => x.a);
  const accSeries = an.filter((x) => x.a.acc != null).map((x) => ({ t: x.g.end, y: x.a.acc, id: x.g.id, result: x.g.result, opp: x.g.oppName }));
  const phases = {};
  for (const k of PHASE_KEYS) {
    const list = A.map((a) => a.phases?.[k]).filter((p) => p && p.acc != null);
    const moves = list.reduce((s, p) => s + p.n, 0);
    phases[k] = {
      acc: moves ? list.reduce((s, p) => s + p.acc * p.n, 0) / moves : null,
      games: list.length,
      errorsPerGame: list.length ? list.reduce((s, p) => s + p.errors, 0) / list.length : null,
    };
  }
  const themes = {};
  for (const t of THEME_KEYS) {
    const n = A.reduce((s, a) => s + (a.themes?.[t]?.n || 0), 0);
    const cost = A.reduce((s, a) => s + (a.themes?.[t]?.cost || 0), 0);
    const games = A.filter((a) => a.themes?.[t]?.n).length;
    themes[t] = { n, perGame: A.length ? n / A.length : 0, cost: A.length ? cost / A.length : 0, games };
  }
  const catsPerGame = {};
  for (const a of A) for (const [k, v] of Object.entries(a.cats || {})) catsPerGame[k] = (catsPerGame[k] || 0) + v;
  for (const k of Object.keys(catsPerGame)) catsPerGame[k] /= A.length || 1;

  // Tiempo.
  const withTime = A.filter((a) => a.time);
  const losses = sorted.filter((g) => g.result === "loss");
  const time = {
    games: withTime.length,
    lossesOnTime: losses.filter((g) => g.how === "timeout").length,
    losses: losses.length,
    lowClockPerGame: withTime.length ? withTime.reduce((s, a) => s + a.time.lowClock.n, 0) / withTime.length : null,
    lowClockCost: withTime.length ? withTime.reduce((s, a) => s + a.time.lowClock.cost, 0) / withTime.length : null,
    fastPerGame: withTime.length ? withTime.reduce((s, a) => s + a.time.fast.n, 0) / withTime.length : null,
    winsOnTime: sorted.filter((g) => g.result === "win" && g.how === "timeout").length,
  };

  // Ventajas: ¿conviertes las partidas ganadas? ¿remontas?
  const advantaged = an.filter((x) => x.a.maxW >= 80);
  const converted = advantaged.filter((x) => x.g.result === "win");
  const thrown = advantaged.filter((x) => x.g.result !== "win");
  const worse = an.filter((x) => x.a.minW <= 25);
  const comebacks = worse.filter((x) => x.g.result !== "loss");
  const conversion = {
    advantaged: advantaged.length,
    converted: converted.length,
    rate: advantaged.length ? converted.length / advantaged.length : null,
    thrown: thrown.map((x) => x.g),
    worse: worse.length,
    comebacks: comebacks.length,
  };

  return {
    total, byColor, byTime, rating, ratingNow, openings, ends, vsRival,
    streak: { current: cur, type: curType, bestWin }, bestVictory,
    analyzed: A.length,
    accuracy: mean(A.map((a) => a.acc).filter((x) => x != null)),
    accSeries, phases, themes, catsPerGame, time, conversion,
  };
}

/** Media móvil de `k` puntos (para la línea de tendencia). */
export function rolling(series, k = 10) {
  return series.map((p, i) => {
    const w = series.slice(Math.max(0, i - k + 1), i + 1);
    return { ...p, y: mean(w.map((x) => x.y)) };
  });
}
