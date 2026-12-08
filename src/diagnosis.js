// Diagnóstico: a partir de tus partidas analizadas saca tus puntos débiles (ordenados por
// lo que te cuestan), tus puntos fuertes y qué entrenar. Son reglas sobre datos medidos por
// Stockfish: nada se inventa.
import { THEME_KEYS } from "./insights.js";
import { familyEs } from "./openingnames.js";

export const MIN_GAMES = 10;     // partidas analizadas necesarias para un diagnóstico
const WINDOW = 60;               // se usan tus últimas 60 partidas analizadas

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const pct = (x) => `${Math.round(x * 100)}%`;

// Textos de cada debilidad.
export const WEAKNESS = {
  hanging: {
    title: "Dejas piezas sin defensa",
    icon: "shield",
    what: "Haces jugadas que permiten a tu rival ganarte material: una pieza que queda atacada y sin defensa, o un cambio que te sale mal.",
    tips: [
      "Antes de soltar la pieza, haz el «chequeo de seguridad»: ¿qué piezas mías quedan atacadas o sin defender después de esta jugada?",
      "Mira también la jugada de tu rival: ¿qué ataca su última jugada? Muchas piezas se pierden por no verlo.",
      "Practica problemas de piezas indefensas hasta que verlas sea automático.",
    ],
    topics: ["hanging", "defense"],
  },
  missedTactic: {
    title: "No ves las tácticas a tu favor",
    icon: "fork",
    what: "Había una jugada que ganaba material (un doble ataque, una clavada, una pieza sin defensa del rival) y jugaste otra cosa.",
    tips: [
      "En cada jugada busca primero jaques, capturas y amenazas, en ese orden.",
      "Haz 10–15 problemas de táctica al día: es lo que más rápido sube el nivel.",
      "Fíjate en las piezas del rival sin defensa y en el rey y la dama alineados: ahí suelen estar las tácticas.",
    ],
    topics: ["tactics", "hanging"],
  },
  missedMate: {
    title: "Se te escapan mates",
    icon: "crown",
    what: "Tenías un jaque mate forzado y no lo encontraste.",
    tips: [
      "Cuando el rey rival está expuesto, calcula todos los jaques, aunque parezcan sacrificios.",
      "Practica mates en 1, 2 y 3: los patrones se aprenden repitiéndolos.",
    ],
    topics: ["mate"],
  },
  allowedMate: {
    title: "La seguridad de tu rey",
    icon: "castle",
    what: "Hiciste jugadas que permitían a tu rival darte jaque mate.",
    tips: [
      "Pregúntate en cada jugada qué quiere hacer tu rival, sobre todo cerca de tu rey.",
      "Enroca pronto y no adelantes los peones del enroque sin motivo.",
      "Cuidado con la última fila: deja una «ventana» (un peón adelantado) para tu rey.",
    ],
    topics: ["defense", "mate"],
  },
  missedPunish: {
    title: "No castigas los errores del rival",
    icon: "bolt",
    what: "Tu rival se equivocó y, en vez de aprovecharlo, le devolviste la ventaja con otra jugada mala.",
    tips: [
      "Cuando tu rival hace una jugada rara o pierde algo, detente: ¿qué ha dejado sin defender?",
      "Las oportunidades hay que aprovecharlas en el momento: una jugada después suelen desaparecer.",
    ],
    topics: ["hanging", "advantage"],
  },
  positional: {
    title: "Decisiones de plan",
    icon: "compass",
    what: "Errores que no pierden material enseguida pero empeoran tu posición: piezas mal colocadas, cambios que te perjudican o debilidades en tus peones.",
    tips: [
      "Antes de mover, busca tu pieza peor colocada y piensa cómo mejorarla.",
      "Compara 2 o 3 jugadas candidatas en las posiciones tranquilas en vez de jugar la primera que veas.",
      "Revisa en tus partidas qué proponía Stockfish en esas posiciones: suele activar una pieza o controlar el centro.",
    ],
    topics: ["quiet", "mine"],
  },
  opening: {
    title: "La apertura",
    icon: "book",
    what: "Sales de la apertura peor de lo que deberías: tu precisión en las primeras jugadas es más baja que en el resto de la partida.",
    tips: [
      "Desarrolla caballos y alfiles, controla el centro y enroca antes de atacar.",
      "No muevas la misma pieza dos veces ni saques la dama demasiado pronto sin motivo.",
      "Repasa las primeras 8–10 jugadas de tus aperturas más jugadas con los ejercicios de «Tus aperturas».",
    ],
    topics: ["opening"],
  },
  endgame: {
    title: "La técnica de finales",
    icon: "flag",
    what: "En los finales juegas con menos precisión que en el medio juego.",
    tips: [
      "En el final el rey es una pieza más: actívalo y llévalo al centro.",
      "Empuja los peones pasados y, si vas por delante, cambia piezas pero no peones.",
      "Estudia los finales básicos de peones y de torres.",
    ],
    topics: ["endgame"],
  },
  conversion: {
    title: "Rematar las partidas ganadas",
    icon: "trophy",
    what: "Llegas a posiciones claramente ganadoras pero no siempre consigues ganar la partida.",
    tips: [
      "Con ventaja, simplifica: cambia piezas, no peones, y no busques complicaciones innecesarias.",
      "Antes de cada jugada, comprueba qué puede hacer tu rival: con ventaja, lo único que puede salvarle es un descuido tuyo.",
      "No te relajes ni juegues rápido cuando vas ganando.",
    ],
    topics: ["advantage", "endgame"],
  },
  time: {
    title: "La gestión del tiempo",
    icon: "clock",
    what: "Pierdes partidas por tiempo o cometes errores graves cuando te queda poco en el reloj.",
    tips: [
      "Juega rápido las jugadas conocidas y las obvias; guarda minutos para las posiciones críticas.",
      "Intenta no bajar nunca del 10% del tiempo inicial.",
      "Si te pasa a menudo, prueba un ritmo con incremento (por ejemplo 10+5).",
    ],
    topics: [],
  },
  repertoire: {
    title: "Una apertura que no te funciona",
    icon: "book",
    what: "Hay una apertura con la que pierdes mucho más de lo normal.",
    tips: [
      "Repasa tus partidas con esta apertura: ¿te sales siempre en el mismo sitio?",
      "Aprende las ideas principales (los planes, no solo las jugadas) o cámbiala por otra más sencilla.",
    ],
    topics: ["opening"],
  },
};

const severity = (impact) => (impact >= 10 ? "high" : impact >= 5 ? "medium" : "low");
export const SEVERITY_LABEL = { high: "Prioridad alta", medium: "Prioridad media", low: "Prioridad baja" };

/**
 * games: todas tus partidas; analyses: mapa id → resumen.
 * Devuelve { ready, analyzed, needed, weaknesses[], strengths[], topics[], headline }.
 */
export function diagnose(games, analysesById) {
  const rows = games
    .map((g) => ({ g, a: analysesById.get(g.id) }))
    .filter((x) => x.a && !x.a.failed)
    .sort((a, b) => b.g.end - a.g.end)
    .slice(0, WINDOW);
  const G = rows.length;
  if (G < MIN_GAMES) return { ready: false, analyzed: G, needed: MIN_GAMES };

  const chrono = [...rows].reverse();
  const half = Math.floor(G / 2);
  const older = chrono.slice(0, half), recent = chrono.slice(G - half);
  const trendOf = (fn) => {
    if (half < 8) return null;
    const o = mean(older.map(fn)), r = mean(recent.map(fn));
    if (o == null || r == null) return null;
    if (o < 1 && r < 1) return null;
    if (r <= o * 0.75) return "better";
    if (r >= o * 1.25) return "worse";
    return "same";
  };
  const examplesOf = (t) => rows
    .flatMap((x) => (x.a.themes?.[t]?.ex || []).map((e) => ({ ...e, gameId: x.g.id, opp: x.g.oppName, end: x.g.end })))
    .sort((a, b) => b.loss - a.loss)
    .slice(0, 4);

  const out = [];
  const add = (key, impact, facts, extra = {}) => out.push({
    key, ...WEAKNESS[key], impact, severity: severity(impact), facts, ...extra,
  });

  // Tipos de error.
  for (const t of THEME_KEYS) {
    const cost = rows.reduce((s, x) => s + (x.a.themes?.[t]?.cost || 0), 0) / G;
    const n = rows.reduce((s, x) => s + (x.a.themes?.[t]?.n || 0), 0);
    const inGames = rows.filter((x) => x.a.themes?.[t]?.n).length;
    if (cost < 2 || inGames < 2) continue;
    add(t, cost, [
      `Te ha pasado <b>${n} ${n === 1 ? "vez" : "veces"}</b> en ${inGames} de tus últimas ${G} partidas.`,
      `Te cuesta de media <b>${Math.round(cost)} puntos</b> de probabilidad de ganar por partida.`,
    ], { trend: trendOf((x) => x.a.themes?.[t]?.cost || 0), examples: examplesOf(t) });
  }

  // Fases: apertura y final frente al medio juego.
  const phaseAcc = (k, list = rows) => {
    const ps = list.map((x) => x.a.phases?.[k]).filter((p) => p && p.acc != null);
    const moves = ps.reduce((s, p) => s + p.n, 0);
    return moves ? { acc: ps.reduce((s, p) => s + p.acc * p.n, 0) / moves, games: ps.length, loss: ps.reduce((s, p) => s + p.loss, 0) } : null;
  };
  const op = phaseAcc("opening"), mid = phaseAcc("middlegame"), end = phaseAcc("endgame");
  const wAfter = mean(rows.map((x) => x.a.wAfterOpening).filter((x) => x != null));
  if (op && mid && (op.acc < mid.acc - 4 || (wAfter != null && wAfter < 45))) {
    const impact = op.loss / G;
    if (impact >= 2) {
      const facts = [`Tu precisión en la apertura es del <b>${Math.round(op.acc)}%</b>, frente al ${Math.round(mid.acc)}% en el medio juego.`];
      if (wAfter != null) facts.push(`Sales de la apertura con un <b>${Math.round(wAfter)}%</b> de probabilidad de ganar de media (lo normal es estar cerca del 50%).`);
      add("opening", impact, facts, { trend: trendOf((x) => x.a.phases?.opening?.loss || 0) });
    }
  }
  if (end && mid && end.games >= 5 && end.acc < mid.acc - 4) {
    const impact = end.loss / G;
    if (impact >= 2) {
      add("endgame", impact, [
        `Tu precisión en los finales es del <b>${Math.round(end.acc)}%</b>, frente al ${Math.round(mid.acc)}% en el medio juego.`,
        `Llegaste al final en ${end.games} de tus últimas ${G} partidas.`,
      ], { trend: trendOf((x) => x.a.phases?.endgame?.loss || 0) });
    }
  }

  // Conversión de ventajas.
  const adv = rows.filter((x) => x.a.maxW >= 80);
  const thrown = adv.filter((x) => x.g.result !== "win");
  if (adv.length >= 4 && thrown.length >= 2 && thrown.length / adv.length > 0.25) {
    const impact = (thrown.length / G) * 40;
    add("conversion", impact, [
      `Tuviste una posición ganadora (80% o más) en <b>${adv.length}</b> partidas y no ganaste <b>${thrown.length}</b> de ellas (${pct(thrown.length / adv.length)}).`,
    ], {
      examples: thrown.slice(0, 4).map((x) => ({ gameId: x.g.id, opp: x.g.oppName, end: x.g.end, ply: null, result: x.g.result })),
    });
  }

  // Tiempo.
  const losses = rows.filter((x) => x.g.result === "loss");
  const onTime = losses.filter((x) => x.g.how === "timeout");
  const withTime = rows.filter((x) => x.a.time);
  const lowCost = withTime.length ? withTime.reduce((s, x) => s + x.a.time.lowClock.cost, 0) / withTime.length : 0;
  const lowN = withTime.reduce((s, x) => s + x.a.time.lowClock.n, 0);
  const timeShare = losses.length ? onTime.length / losses.length : 0;
  if ((losses.length >= 4 && timeShare >= 0.2 && onTime.length >= 2) || (lowCost >= 3 && lowN >= 3)) {
    const impact = lowCost + (onTime.length / G) * 30;
    const facts = [];
    if (onTime.length) facts.push(`Perdiste <b>${onTime.length}</b> de tus ${losses.length} derrotas por tiempo (${pct(timeShare)}).`);
    if (lowN) facts.push(`Cometiste <b>${lowN}</b> errores serios con poco tiempo en el reloj.`);
    add("time", impact, facts);
  }

  // Aperturas concretas con malos resultados (en todas tus partidas recientes, no solo las analizadas).
  const recentGames = [...games].sort((a, b) => b.end - a.end).slice(0, 200);
  for (const c of ["w", "b"]) {
    const groups = new Map();
    for (const g of recentGames) {
      if (g.color !== c || !g.family) continue;
      if (!groups.has(g.family)) groups.set(g.family, []);
      groups.get(g.family).push(g);
    }
    for (const [family, list] of groups) {
      if (list.length < 6) continue;
      const s = list.reduce((a, g) => a + (g.result === "win" ? 1 : g.result === "draw" ? 0.5 : 0), 0) / list.length;
      if (s > 0.35) continue;
      add("repertoire", (0.5 - s) * 25, [
        `Con <b>${c === "w" ? "blancas" : "negras"}</b> en la <b>${familyEs(family)}</b> has puntuado un <b>${pct(s)}</b> en ${list.length} partidas.`,
      ], { title: `${familyEs(family)} con ${c === "w" ? "blancas" : "negras"}`, family, color: c });
    }
  }

  out.sort((a, b) => b.impact - a.impact);
  const weaknesses = out.filter((w) => w.impact >= 2);

  // ----- Puntos fuertes -----
  const strengths = [];
  const themeCost = (t) => rows.reduce((s, x) => s + (x.a.themes?.[t]?.cost || 0), 0) / G;
  if (themeCost("hanging") < 2) strengths.push({ icon: "shield", text: "Cuidas bien tus piezas: casi nunca dejas material sin defensa." });
  if (themeCost("allowedMate") < 1) strengths.push({ icon: "castle", text: "Tu rey está seguro: rara vez permites un mate." });
  if (themeCost("missedPunish") < 1.5) strengths.push({ icon: "bolt", text: "Aprovechas los errores de tus rivales." });
  if (themeCost("missedTactic") < 2) strengths.push({ icon: "fork", text: "Ves las tácticas que ganan material." });
  const phases = [["opening", op, "la apertura"], ["middlegame", mid, "el medio juego"], ["endgame", end, "los finales"]].filter((p) => p[1] && p[1].games >= 5);
  const bestPhase = phases.sort((a, b) => b[1].acc - a[1].acc)[0];
  if (bestPhase && bestPhase[1].acc >= 75) strengths.push({ icon: "star", text: `Tu mejor fase es ${bestPhase[2]}, con un ${Math.round(bestPhase[1].acc)}% de precisión.` });
  if (adv.length >= 5 && thrown.length / adv.length <= 0.15) strengths.push({ icon: "trophy", text: `Rematas bien: ganaste ${adv.length - thrown.length} de las ${adv.length} partidas en las que tuviste ventaja clara.` });
  const worse = rows.filter((x) => x.a.minW <= 25 && x.g.result !== "loss");
  if (worse.length >= 3) strengths.push({ icon: "heart", text: `No te rindes: salvaste o ganaste ${worse.length} partidas que estaban muy difíciles.` });
  if (losses.length >= 8 && onTime.length === 0) strengths.push({ icon: "clock", text: "Gestionas bien el reloj: no has perdido ninguna partida por tiempo." });
  const accTrend = (() => {
    if (half < 8) return null;
    const o = mean(older.map((x) => x.a.acc).filter((x) => x != null)), r = mean(recent.map((x) => x.a.acc).filter((x) => x != null));
    return o != null && r != null ? r - o : null;
  })();
  if (accTrend != null && accTrend >= 3) strengths.push({ icon: "trend", text: `Estás mejorando: tu precisión ha subido ${Math.round(accTrend)} puntos en tus partidas más recientes.` });
  for (const c of ["w", "b"]) {
    const groups = new Map();
    for (const g of recentGames) if (g.color === c && g.family) groups.set(g.family, [...(groups.get(g.family) || []), g]);
    const good = [...groups].filter(([, l]) => l.length >= 6).map(([f, l]) => [f, l.reduce((a, g) => a + (g.result === "win" ? 1 : g.result === "draw" ? 0.5 : 0), 0) / l.length, l.length])
      .filter((x) => x[1] >= 0.6).sort((a, b) => b[1] - a[1])[0];
    if (good) strengths.push({ icon: "book", text: `Con ${c === "w" ? "blancas" : "negras"}, la ${familyEs(good[0])} te funciona: ${pct(good[1])} de puntos en ${good[2]} partidas.` });
  }

  // Temas para entrenar, en orden de prioridad.
  const topics = [];
  for (const w of weaknesses.slice(0, 4)) for (const t of w.topics) if (!topics.includes(t)) topics.push(t);
  if (!topics.includes("mine")) topics.push("mine");

  const accs = rows.map((x) => x.a.acc).filter((x) => x != null);
  return {
    ready: true,
    analyzed: G,
    accuracy: mean(accs),
    accTrend,
    weaknesses,
    strengths: strengths.slice(0, 6),
    topics,
    phases: { opening: op, middlegame: mid, endgame: end },
  };
}
