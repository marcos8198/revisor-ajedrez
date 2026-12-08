// Informe de la partida: conclusiones de entrenador construidas SOLO con el análisis de
// Stockfish (probabilidad de ganar, clasificación de jugadas, líneas del motor) y los relojes.
//
// Siempre se escribe para un bando (`side`), hablándole de tú: qué tal la apertura, cómo fue
// cada fase, qué hiciste bien, qué tienes que mejorar, si remontaste o se te escapó la
// partida (y cómo), las jugadas clave y la gestión del tiempo.
import { winPercent } from "./classify.js";
import { materialSwing } from "./tactics.js";
import { PIECE_VALUE } from "./material.js";
import { CATEGORIES, BAD } from "./config.js";
import { toEs } from "./format.js";
import { explainMove } from "./explain.js";

const other = (c) => (c === "w" ? "b" : "w");
const pct = (x) => `${Math.round(x)}%`;
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const strip = (html) => String(html).replace(/<[^>]+>/g, "");
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Probabilidad de ganar (0–100) del bando `c` en una evaluación. */
export function winFor(e, c) {
  if (!e) return null;
  const w = e.terminal === "mate" ? (e.cp > 0 ? 100 : 0) : winPercent(e.cp);
  return c === "w" ? w : 100 - w;
}

const moveNo = (game, i) => `${Math.floor(i / 2) + 1}${game.moves[i].color === "w" ? "." : "…"}`;
const label = (game, i) => `${moveNo(game, i)} ${toEs(game.moves[i].san)}`;
/** Referencia clicable a una jugada (lleva el tablero a esa posición). */
const ref = (game, i, results) => {
  const cat = results?.[i]?.category;
  const glyph = cat && ["brilliant", "great", ...BAD].includes(cat) ? CATEGORIES[cat].glyph : "";
  return `<a class="mref${cat ? ` c-${cat}` : ""}" data-i="${i + 1}" title="Ir a la jugada">${label(game, i)}${glyph}</a>`;
};
const refs = (game, list, results, max = 3) =>
  list.slice(0, max).map((i) => ref(game, i, results)).join(", ") + (list.length > max ? ` y ${list.length - max} más` : "");

// ---------- Fases ----------
function pieceCount(fen) {
  let n = 0;
  for (const ch of fen.split(" ")[0]) if ("nbrqNBRQ".includes(ch)) n++;
  return n;
}

/** Límites de las fases: apertura [0, openEnd), medio juego [openEnd, endStart), final [endStart, n). */
export function phaseBounds(game, results) {
  const n = game.moves.length;
  let lastBook = -1;
  results.forEach((r, i) => { if (r?.category === "book") lastBook = i; });
  let endStart = n;
  for (let i = 0; i < n; i++) {
    if (pieceCount(game.moves[i].fenBefore) <= 6) { endStart = i; break; }
  }
  const openEnd = Math.min(Math.max(lastBook + 1, 16), 30, endStart, n);
  return { openEnd, endStart, n };
}

const PHASES = [
  { key: "opening", name: "Apertura" },
  { key: "middlegame", name: "Medio juego" },
  { key: "endgame", name: "Final" },
];

function rating(acc) {
  if (acc == null) return null;
  if (acc >= 90) return { text: "Excelente", cls: "best" };
  if (acc >= 80) return { text: "Buena", cls: "good" };
  if (acc >= 65) return { text: "Mejorable", cls: "inaccuracy" };
  return { text: "Floja", cls: "mistake" };
}

// ---------- Tipos de error ----------
export const THEMES = {
  hanging: {
    title: "Piezas sin defensa y material regalado",
    tip: "Antes de soltar la pieza haz un «chequeo de seguridad»: ¿qué piezas mías quedan atacadas o sin defender después de esta jugada? ¿Puede mi rival capturar algo, dar jaque o hacer un doble ataque?",
  },
  missedTactic: {
    title: "Tácticas que se te escaparon",
    tip: "En cada jugada busca primero jaques, capturas y amenazas, en ese orden. Hacer 10–15 problemas de táctica al día (dobles ataques, clavadas, piezas sin defender) es lo que más rápido sube el nivel.",
  },
  missedMate: {
    title: "Mates que no viste",
    tip: "Cuando el rey rival está expuesto, calcula TODOS los jaques, aunque parezcan sacrificios. Practica problemas de mate en 2 y en 3.",
  },
  allowedMate: {
    title: "Seguridad de tu rey",
    tip: "Pregúntate en cada jugada qué quiere hacer tu rival, sobre todo cerca de tu rey: jaques, piezas que se acercan, casillas débiles. Enroca pronto y no adelantes los peones del enroque sin motivo.",
  },
  missedPunish: {
    title: "Errores del rival sin castigar",
    tip: "Cuando tu rival hace una jugada rara o pierde algo, detente y busca qué ha dejado sin defender. Las oportunidades hay que aprovecharlas en el momento: luego desaparecen.",
  },
  positional: {
    title: "Decisiones de plan",
    tip: "Estos errores no pierden material enseguida, pero empeoran tu posición. Compara tu jugada con la del motor: ¿activaba mejor una pieza, controlaba el centro o mejoraba la estructura? Antes de mover, busca tu pieza peor colocada.",
  },
};

/** Tipos de error de una jugada mala (puede tener varios). */
export function badMoveThemes(game, i, evals, results) {
  const m = game.moves[i], before = evals[i], after = evals[i + 1];
  const sign = m.color === "w" ? 1 : -1;
  const myMateBefore = before.mate != null && sign * before.mate > 0;
  const myMateAfter = after.mate != null && sign * after.mate > 0;
  const theirMateAfter = after.mate != null && sign * after.mate < 0;
  const themes = [];
  if (myMateBefore && !myMateAfter) themes.push("missedMate");
  if (theirMateAfter) themes.push("allowedMate");
  if (!myMateBefore && !theirMateAfter && !after.terminal) {
    const played = materialSwing(m.fenBefore, [m.uci, ...(after.pv || [])], m.color, 6);
    const best = before.pv ? materialSwing(m.fenBefore, before.pv, m.color, 6) : null;
    const prev = game.moves[i - 1];
    const owed = prev?.captured ? PIECE_VALUE[prev.captured] || 0 : 0;
    if (played.final <= -2) themes.push("hanging");
    else if (best && best.final - owed >= 2 && best.final - played.final >= 2) themes.push("missedTactic");
  }
  if (results[i].category === "miss") themes.push("missedPunish");
  if (!themes.length) themes.push("positional");
  return themes;
}

/** ¿Gana material (o fuerza mate) la jugada i? Sirve para «encontraste la táctica». */
function winsMaterial(game, i, evals) {
  const m = game.moves[i], after = evals[i + 1];
  if (!after || after.terminal) return false;
  const sign = m.color === "w" ? 1 : -1;
  if (after.mate != null && sign * after.mate > 0) return "mate";
  const played = materialSwing(m.fenBefore, [m.uci, ...(after.pv || [])], m.color, 6);
  const prev = game.moves[i - 1];
  const owed = prev?.captured ? PIECE_VALUE[prev.captured] || 0 : 0;
  return played.final - owed >= 2 ? "material" : false;
}

// ---------- Resultado ----------
export function outcomeFor(headers, c) {
  const r = headers.Result;
  if (r === "1-0") return c === "w" ? "win" : "loss";
  if (r === "0-1") return c === "b" ? "win" : "loss";
  if (r === "1/2-1/2") return "draw";
  return null;
}

function howItEnded(game, headers) {
  const t = String(headers.Termination || "");
  const last = game.moves.at(-1);
  if (/checkmate|jaque mate/i.test(t) || last?.san.endsWith("#")) return "mate";
  if (/abandon/i.test(t)) return "abandon";
  if (/time|tiempo/i.test(t)) return "time";
  if (/resign|abandon/i.test(t)) return "resign";
  if (/repetition|repetici/i.test(t)) return "repetition";
  if (/stalemate|ahogado/i.test(t)) return "stalemate";
  if (/agree|acuerdo/i.test(t)) return "agreed";
  if (/insufficient|insuficiente/i.test(t)) return "insufficient";
  return null;
}

// ---------- Relojes ----------
function fmtTime(s) {
  if (s == null) return "";
  if (s < 60) return `${s < 10 ? s.toFixed(1).replace(".", ",") : Math.round(s)} s`;
  const m = Math.floor(s / 60), r = Math.round(s % 60);
  return r ? `${m} min ${r} s` : `${m} min`;
}

/** Segundos que gastó quien movió en cada jugada (o null si no hay relojes). */
export function timeSpent(game) {
  const tc = game.timeControl;
  if (!tc || game.moves.some((m) => m.clock == null)) return null;
  const last = { w: tc.base, b: tc.base };
  return game.moves.map((m) => {
    const spent = Math.max(0, last[m.color] - m.clock + (tc.inc || 0));
    const before = last[m.color];
    last[m.color] = m.clock;
    return { spent, before };
  });
}

// ---------- Informe ----------
/**
 * Construye el informe para el bando `side` ("w" | "b").
 * Devuelve { side, outcome, title, mood, story[], opening, phases[], good[], bad[],
 *            keyMoves[], time, tips[], facts[] } (los textos son HTML salvo `facts`).
 */
export function buildReport(game, evals, results, accuracy, side, openingName = null) {
  const c = side, o = other(c);
  const n = game.moves.length;
  const H = game.headers;
  const W = evals.map((e) => winFor(e, c));                 // tu probabilidad de ganar en cada posición
  const R = (i) => ref(game, i, results);
  const mine = (i) => game.moves[i].color === c;
  const cat = (i) => results[i]?.category;
  const outcome = outcomeFor(H, c);
  const ended = howItEnded(game, H);
  const { openEnd, endStart } = phaseBounds(game, results);
  const phaseOf = (i) => (i < openEnd ? "opening" : i < endStart ? "middlegame" : "endgame");
  const facts = [];

  // ----- Trayectoria -----
  let minW = 101, minK = 0, maxW = -1, maxK = 0;
  for (let k = 1; k <= n; k++) {
    if (W[k] == null) continue;
    if (W[k] < minW) { minW = W[k]; minK = k; }
    if (W[k] > maxW) { maxW = W[k]; maxK = k; }
  }
  const finalW = W[n];
  const comeback = (outcome === "win" && minW <= 30) || (outcome === "draw" && minW <= 15);
  const thrown = (outcome === "loss" && maxW >= 75) || (outcome === "draw" && maxW >= 85);
  const timeWin = outcome === "win" && ended === "time" && finalW < 40;
  const timeLoss = outcome === "loss" && ended === "time" && finalW > 55;

  // ----- Titular -----
  let title, mood;
  if (timeWin) { title = "Ganaste por tiempo una posición difícil"; mood = "warn"; }
  else if (timeLoss) { title = "Perdiste por tiempo con una buena posición"; mood = "bad"; }
  else if (comeback && outcome === "win") { title = "¡Gran remontada!"; mood = "good"; }
  else if (comeback) { title = "Salvaste una partida perdida"; mood = "good"; }
  else if (thrown && outcome === "loss") { title = "Se te escapó una partida ganada"; mood = "bad"; }
  else if (thrown) { title = "Una victoria que se quedó en tablas"; mood = "warn"; }
  else if (outcome === "win") { title = minW >= 40 ? "Victoria sólida, de principio a fin" : "Victoria trabajada"; mood = "good"; }
  else if (outcome === "loss") { title = maxW <= 60 ? "Derrota: tu rival llevó la iniciativa" : "Derrota en una partida disputada"; mood = "bad"; }
  else if (outcome === "draw") { title = "Tablas"; mood = "warn"; }
  else { title = "Resumen de la partida"; mood = "warn"; }
  facts.push(`Resultado: ${title}.`);

  // ----- Fases -----
  const phaseStats = (color, key) => {
    const idx = [];
    for (let i = 0; i < n; i++) if (game.moves[i].color === color && phaseOf(i) === key && results[i] && cat(i) !== "forced") idx.push(i);
    const acc = idx.length >= 2 ? mean(idx.map((i) => results[i].accuracy)) : null;
    const errs = idx.filter((i) => BAD.includes(cat(i)));
    return { idx, acc, errs };
  };
  const phases = PHASES.map((p) => {
    const me = phaseStats(c, p.key), opp = phaseStats(o, p.key);
    if (!me.idx.length && !opp.idx.length) return null;
    const range = p.key === "opening" ? [0, openEnd] : p.key === "middlegame" ? [openEnd, endStart] : [endStart, n];
    const num = (k) => `${Math.floor(k / 2) + 1}${k % 2 ? "…" : ""}`;
    const rng = `jugadas ${num(range[0])}–${Math.floor((range[1] - 1) / 2) + 1}`;
    const serious = me.errs.filter((i) => ["mistake", "blunder", "miss"].includes(cat(i)));
    let note = "";
    if (serious.length) note = `Errores: ${refs(game, serious, results)}`;
    else if (me.errs.length) note = `Imprecisiones: ${refs(game, me.errs, results)}`;
    else if (me.idx.length) note = "Sin errores";
    if (me.acc != null) facts.push(`${p.name}: tu precisión ${pct(me.acc)}${opp.acc != null ? ` (rival ${pct(opp.acc)})` : ""}${serious.length ? `, errores en ${serious.map((i) => label(game, i)).join(", ")}` : ""}.`);
    return { ...p, range: rng, acc: me.acc, oppAcc: opp.acc, rating: rating(me.acc), note, start: range[0] };
  }).filter(Boolean);

  // ----- Apertura -----
  const opening = (() => {
    const deviate = results.findIndex((r) => r && r.category !== "book");
    const name = openingName ? openingName.replace(/^[A-E]\d\d /, "") : null;
    const lines = [];
    if (name) lines.push(`Jugasteis la <b>${name}</b>.`);
    if (deviate > 0) {
      lines.push(`Seguisteis la teoría durante ${Math.ceil(deviate / 2)} jugada${deviate > 2 ? "s" : ""}.`);
    }
    if (deviate >= 0) {
      const dc = cat(deviate);
      if (mine(deviate)) {
        if (BAD.includes(dc)) lines.push(`Te saliste del libro con ${R(deviate)}, que fue ${CATEGORIES[dc].label.toLowerCase()}: lo mejor era <b>${toEs(evals[deviate]?.bestSan)}</b>.`);
        else lines.push(`Te saliste del libro con ${R(deviate)}, una buena alternativa.`);
      } else {
        lines.push(`Tu rival se salió del libro con ${R(deviate)}${BAD.includes(dc) ? `, que fue ${CATEGORIES[dc].label.toLowerCase()}` : ""}.`);
        const reply = deviate + 1;
        if (reply < n && results[reply] && BAD.includes(dc) && !BAD.includes(cat(reply))) lines.push(`Respondiste bien con ${R(reply)}.`);
      }
    }
    const myErrs = [];
    for (let i = 0; i < openEnd; i++) if (mine(i) && BAD.includes(cat(i))) myErrs.push(i);
    if (myErrs.length) lines.push(`En la apertura cometiste ${myErrs.length === 1 ? "una imprecisión o error" : `${myErrs.length} imprecisiones o errores`}: ${refs(game, myErrs, results)}.`);

    // Principios: desarrollo, enroque y dama.
    const advice = [];
    const castle = game.moves.findIndex((m, i) => m.color === c && /^O-O/.test(m.san));
    if (n >= openEnd + 6 && (castle < 0 || castle >= openEnd + 10)) {
      advice.push(castle < 0 ? "No llegaste a enrocar en toda la partida." : `Enrocaste tarde (${R(castle)}).`);
    }
    const endFen = game.moves[Math.min(openEnd, n - 1)].fenBefore;
    const undeveloped = countUndeveloped(endFen, c);
    const longGame = n >= openEnd + 6;
    if (longGame && openEnd >= 14 && undeveloped >= 2) advice.push(`Al terminar la apertura aún tenías ${undeveloped} piezas menores sin desarrollar.`);
    const earlyQueen = game.moves.slice(0, Math.min(16, openEnd)).filter((m) => m.color === c && m.piece === "q").length;
    if (longGame && earlyQueen >= 3) advice.push(`Moviste la dama ${earlyQueen} veces en las primeras jugadas: sacarla pronto la expone a ataques y retrasa el desarrollo.`);

    const w = W[openEnd] ?? W[n];
    const serious = myErrs.filter((i) => ["mistake", "blunder", "miss"].includes(cat(i)));
    let verdict;
    if (openEnd >= n) {
      // La partida terminó sin salir de la apertura.
      if (serious.length) verdict = { text: "Mala", cls: "mistake", sum: `la partida se decidió en la apertura, por ${serious.length > 1 ? "errores" : "un error"} tuyo${serious.length > 1 ? "s" : ""} (${refs(game, serious, results)})` };
      else if (outcome === "win") verdict = { text: "Muy buena", cls: "best", sum: "ganaste la partida sin salir de la apertura" };
      else verdict = { text: "Correcta", cls: "good", sum: "la partida terminó en plena apertura" };
    } else if (w >= 65) verdict = { text: "Muy buena", cls: "best", sum: `saliste de la apertura con ventaja (${pct(w)} de probabilidad de ganar)` };
    else if (w >= 45 && !serious.length) verdict = { text: "Correcta", cls: "good", sum: "saliste de la apertura con una posición equilibrada" };
    else if (w >= 45) verdict = { text: "Irregular", cls: "inaccuracy", sum: "cometiste algún error, pero saliste de la apertura con una posición jugable" };
    else if (w >= 30) verdict = { text: "Mejorable", cls: "inaccuracy", sum: `saliste de la apertura algo peor (${pct(w)} de probabilidad de ganar)` };
    else verdict = { text: "Mala", cls: "mistake", sum: `la apertura te dejó en clara desventaja (${pct(w)} de probabilidad de ganar)` };
    facts.push(`Apertura${name ? ` (${name})` : ""}: ${verdict.text.toLowerCase()}; ${strip(verdict.sum)}.`);
    advice.forEach((a) => facts.push(strip(a)));
    return { name, verdict, lines, advice, errs: myErrs };
  })();

  // ----- Tiempo -----
  const spent = timeSpent(game);
  const time = (() => {
    if (!spent) return null;
    const tc = game.timeControl;
    const myIdx = game.moves.map((m, i) => i).filter((i) => mine(i));
    if (!myIdx.length) return null;
    const lines = [];
    const avg = mean(myIdx.map((i) => spent[i].spent));
    const oppIdx = game.moves.map((m, i) => i).filter((i) => !mine(i));
    const oppAvg = mean(oppIdx.map((i) => spent[i].spent));
    lines.push(`Tardaste de media <b>${fmtTime(avg)}</b> por jugada${oppAvg != null ? ` (tu rival, ${fmtTime(oppAvg)})` : ""}.`);
    const longest = myIdx.reduce((a, i) => (spent[i].spent > spent[a].spent ? i : a), myIdx[0]);
    if (spent[longest].spent >= Math.max(10, tc.base * 0.08)) {
      const lc = cat(longest);
      const how = BAD.includes(lc) ? `y aun así fue ${CATEGORIES[lc].label.toLowerCase()}` : "y fue una buena jugada";
      lines.push(`Tu jugada más pensada fue ${R(longest)}: ${fmtTime(spent[longest].spent)}, ${how}.`);
    }
    const pressure = Math.max(20, tc.base * 0.1);
    const lowClockErrs = myIdx.filter((i) => spent[i].before < pressure && ["mistake", "blunder", "miss"].includes(cat(i)));
    const fastErrs = myIdx.filter((i) => tc.base >= 180 && spent[i].spent < 3 && spent[i].before >= pressure && ["mistake", "blunder"].includes(cat(i)) && i >= openEnd);
    const openingTime = myIdx.filter((i) => i < openEnd).reduce((s, i) => s + spent[i].spent, 0);
    if (lowClockErrs.length) lines.push(`Con poco tiempo en el reloj (menos de ${fmtTime(pressure)}) cometiste ${lowClockErrs.length} error${lowClockErrs.length > 1 ? "es" : ""}: ${refs(game, lowClockErrs, results)}.`);
    if (fastErrs.length) lines.push(`Jugaste demasiado rápido (menos de 3 s) en ${refs(game, fastErrs, results)}, con tiempo de sobra: ahí merecía la pena pensar.`);
    if (openingTime > tc.base * 0.4 && openEnd >= 10) lines.push(`Gastaste ${fmtTime(openingTime)} en la apertura (más del 40% de tu tiempo).`);
    const lastMine = myIdx.at(-1);
    if (game.moves[lastMine].clock != null) lines.push(`Terminaste con <b>${fmtTime(game.moves[lastMine].clock)}</b> en el reloj.`);
    const problem = (ended === "time" && outcome === "loss") || lowClockErrs.length >= 2 || fastErrs.length >= 2 || openingTime > tc.base * 0.4;
    lines.forEach((l) => facts.push("Tiempo: " + strip(l)));
    return { lines, problem, lowClockErrs, fastErrs };
  })();

  // ----- Qué hiciste bien -----
  const good = [];
  const special = results.map((r, i) => (r && mine(i) && ["brilliant", "great"].includes(r.category) ? i : -1)).filter((i) => i >= 0);
  const brill = special.filter((i) => cat(i) === "brilliant"), great = special.filter((i) => cat(i) === "great");
  if (brill.length) good.push(`Encontraste ${brill.length > 1 ? `${brill.length} jugadas brillantes` : "una jugada <b>brillante</b>"} (un sacrificio correcto): ${refs(game, brill, results)}.`);
  if (great.length) good.push(`${great.length > 1 ? `${great.length} grandes jugadas` : "Una <b>gran jugada</b>"}, la única buena en su posición: ${refs(game, great, results)}.`);
  const punished = [];
  for (let i = 1; i < n; i++) {
    if (!mine(i) || !results[i] || BAD.includes(cat(i))) continue;
    const pc = cat(i - 1);
    if (["mistake", "blunder", "miss"].includes(pc) && W[i + 1] - W[i - 1] >= 12) punished.push(i);
  }
  if (punished.length) good.push(`Castigaste los errores de tu rival: ${punished.slice(0, 3).map((i) => `${R(i - 1)} → ${R(i)}`).join("; ")}.`);
  const tactics = [];
  for (let i = 0; i < n; i++) {
    if (!mine(i) || !results[i] || punished.includes(i) || special.includes(i)) continue;
    if (!["best", "excellent"].includes(cat(i))) continue;
    const w = winsMaterial(game, i, evals);
    if (w && W[i] < 90) tactics.push(i);
  }
  if (tactics.length) good.push(`Viste ${tactics.length > 1 ? "jugadas" : "una jugada"} que ganaba${tactics.length > 1 ? "n" : ""} material o llevaba${tactics.length > 1 ? "n" : ""} al mate: ${refs(game, tactics, results)}.`);
  const myMoves = results.filter((r, i) => r && mine(i) && !["book", "forced"].includes(r.category));
  const blunders = myMoves.filter((r) => r.category === "blunder").length;
  if (myMoves.length >= 8 && blunders === 0) good.push("No cometiste ningún <b>error grave</b> en toda la partida.");
  const bestPhase = phases.filter((p) => p.acc != null && p.acc >= 80).sort((a, b) => b.acc - a.acc)[0];
  if (bestPhase) good.push(`Tu mejor fase fue ${bestPhase.key === "endgame" ? "el final" : bestPhase.key === "opening" ? "la apertura" : "el medio juego"}, con un ${pct(bestPhase.acc)} de precisión.`);
  if (outcome === "win" && maxW >= 85 && !comeback) {
    const afterPeak = W.slice(game.moves.findIndex((m, i) => W[i + 1] >= 85) + 1).filter((x) => x != null);
    if (afterPeak.length && Math.min(...afterPeak) >= 60) good.push("Una vez conseguiste la ventaja, la <b>convertiste</b> sin dar opciones a tu rival.");
  }
  if (comeback) good.push("No te rendiste en una posición muy difícil y seguiste buscando oportunidades.");
  if (ended === "mate" && outcome === "win") good.push(`Terminaste la partida con <b>jaque mate</b> (${R(n - 1)}).`);
  if (accuracy?.[c] != null && accuracy?.[o] != null && accuracy[c] - accuracy[o] >= 8) good.push(`Jugaste con más precisión que tu rival (${pct(accuracy[c])} frente a ${pct(accuracy[o])}).`);
  good.forEach((g) => facts.push("Bien: " + strip(g)));

  // ----- Qué mejorar -----
  const themeCost = {};
  const themeMoves = {};
  for (let i = 0; i < n; i++) {
    if (!mine(i) || !results[i] || !BAD.includes(cat(i))) continue;
    if (cat(i) === "inaccuracy" && results[i].loss < 7) continue; // pequeñas imprecisiones aparte
    for (const t of badMoveThemes(game, i, evals, results)) {
      themeCost[t] = (themeCost[t] || 0) + results[i].loss;
      (themeMoves[t] ||= []).push(i);
    }
  }
  const bad = Object.keys(themeCost)
    .sort((a, b) => themeCost[b] - themeCost[a])
    .map((t) => ({ key: t, title: THEMES[t].title, tip: THEMES[t].tip, moves: themeMoves[t],
      examples: refs(game, themeMoves[t], results), cost: themeCost[t] }));
  const smallInacc = results.filter((r, i) => r && mine(i) && r.category === "inaccuracy" && r.loss < 7).length;
  if (smallInacc >= 4) {
    bad.push({ key: "inaccuracies", title: "Muchas pequeñas imprecisiones", moves: [],
      examples: `${smallInacc} jugadas un poco peores que la mejor`, cost: 0,
      tip: "Ninguna pierde la partida por sí sola, pero juntas regalan ventaja. En posiciones tranquilas, compara 2 o 3 candidatas antes de mover en lugar de jugar la primera que se te ocurra." });
  }
  // Fase floja
  const weak = phases.filter((p) => p.acc != null && p.acc < 70 && p.key !== "middlegame");
  for (const p of weak) {
    bad.push({ key: `phase-${p.key}`, title: p.key === "opening" ? "La apertura" : "La técnica de finales",
      moves: [], examples: `precisión del ${pct(p.acc)} en esta fase`, cost: 0,
      tip: p.key === "opening"
        ? "Desarrolla caballos y alfiles, controla el centro y enroca antes de atacar. No muevas la misma pieza dos veces sin motivo. Repasa las primeras 8–10 jugadas de esta apertura."
        : "En el final: activa el rey (¡ya no corre peligro!), empuja los peones pasados y, si vas por delante, cambia piezas pero no peones. Estudia los finales básicos de torre y de peones." });
  }
  if (time?.problem) {
    bad.push({ key: "time", title: "Gestión del tiempo", moves: [...time.lowClockErrs, ...time.fastErrs],
      examples: time.lowClockErrs.length || time.fastErrs.length ? refs(game, [...time.lowClockErrs, ...time.fastErrs].sort((a, b) => a - b), results) : (ended === "time" ? "perdiste por tiempo" : "mucho tiempo en la apertura"),
      cost: 0,
      tip: "Reparte el tiempo: juega rápido las jugadas conocidas y las obvias, y guarda minutos para las posiciones críticas (cuando hay capturas, jaques o el rival amenaza algo). Intenta no bajar nunca del 10% del tiempo inicial." });
  }
  if (opening.advice.length && !bad.some((b) => b.key === "phase-opening")) {
    bad.push({ key: "principles", title: "Principios de la apertura", moves: [], examples: opening.advice.map(strip).join(" "), cost: 0,
      tip: "Desarrolla las piezas menores antes de mover la dama, y enroca pronto para poner el rey a salvo y conectar las torres." });
  }
  bad.forEach((b) => facts.push(`A mejorar: ${b.title} (${strip(b.examples)}).`));

  // ----- La historia de la partida -----
  const story = [];
  const turning = [];
  for (let i = 0; i < n; i++) {
    if (W[i] == null || W[i + 1] == null || cat(i) === "book") continue;
    const d = W[i + 1] - W[i];
    if (Math.abs(d) >= 20) turning.push({ i, d });
  }
  turning.sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
  const ow = W[openEnd] ?? W[n];
  story.push(`${cap(opening.verdict.sum)}.`);

  if (comeback) {
    const causer = minK - 1;
    const after = [];
    for (let i = minK; i < n; i++) if (results[i]) after.push(i);
    const myAcc = mean(after.filter(mine).map((i) => results[i].accuracy));
    const oppErrs = after.filter((i) => !mine(i) && ["mistake", "blunder", "miss"].includes(cat(i)));
    const flip = (() => { for (let k = minK + 1; k <= n; k++) if (W[k] >= 50) return k - 1; return -1; })();
    let s = `Tras ${R(causer)} llegaste a estar muy mal: tu probabilidad de ganar bajó al <b>${pct(minW)}</b>. `;
    s += `<b>Cómo remontaste:</b> `;
    const parts = [];
    if (myAcc != null) parts.push(`desde ahí jugaste con un ${pct(myAcc)} de precisión`);
    if (oppErrs.length) {
      const answered = oppErrs.filter((i) => i + 1 < n && mine(i + 1) && !BAD.includes(cat(i + 1)));
      parts.push(`tu rival cometió ${oppErrs.length === 1 ? "un error" : `${oppErrs.length} errores`} (${refs(game, oppErrs, results)})${answered.length ? ` y lo${oppErrs.length > 1 ? "s" : ""} aprovechaste con ${refs(game, answered.map((i) => i + 1), results)}` : ""}`);
    } else parts.push("fuiste mejorando tu posición poco a poco, sin regalar nada");
    s += parts.join(", ") + ".";
    if (flip >= 0) s += ` La partida se dio la vuelta con ${R(flip)}.`;
    story.push(s);
    facts.push("Remontada: " + strip(s));
  } else if (thrown) {
    const causer = maxK - 1;
    const after = [];
    for (let i = maxK; i < n; i++) if (mine(i) && ["mistake", "blunder", "miss", "inaccuracy"].includes(cat(i))) after.push(i);
    after.sort((a, b) => results[b].loss - results[a].loss);
    let s = `Tras ${R(causer)} llegaste a tener una ventaja muy grande (<b>${pct(maxW)}</b> de probabilidad de ganar). `;
    if (after.length) {
      s += `Pero se escapó: el golpe más duro fue ${R(after[0])}${after.length > 1 ? `, y también ${refs(game, after.slice(1).sort((a, b) => a - b), results, 2)}` : ""}. `;
    } else if (timeLoss) s += "Pero el reloj decidió la partida. ";
    s += "Cuando vas ganando: simplifica cambiando piezas, vigila la seguridad de tu rey y comprueba qué amenaza cada jugada de tu rival antes de relajarte.";
    story.push(s);
    facts.push("Ventaja perdida: " + strip(s));
  }
  // Puntos de inflexión principales, en orden cronológico (los que no se han contado ya).
  const told = new Set([...story.join(" ").matchAll(/data-i="(\d+)"/g)].map((mm) => Number(mm[1]) - 1));
  const top = turning.filter((t) => !told.has(t.i)).slice(0, 3).sort((a, b) => a.i - b.i);
  if (top.length) {
    const items = top.map((t) => {
      const who = mine(t.i) ? (t.d < 0 ? "fallaste con" : "mejoraste mucho tu posición con") : (t.d > 0 ? "tu rival falló con" : "tu rival encontró");
      return `<li>${cap(who)} ${R(t.i)}: tus opciones pasaron del ${pct(W[t.i])} al <b>${pct(W[t.i + 1])}</b>.</li>`;
    });
    story.push(`${comeback || thrown ? "Otros momentos que cambiaron la partida" : "Los momentos que cambiaron la partida"}:<ul class="r-list">${items.join("")}</ul>`);
  } else if (!comeback && !thrown && outcome && !turning.length) {
    story.push(ow >= 40 && ow <= 60
      ? "Fue una partida sin grandes giros: nadie regaló nada importante."
      : "La evaluación no cambió de forma brusca en ningún momento: la partida se decidió poco a poco.");
  }

  // Cómo terminó
  const END = {
    mate: outcome === "win" ? "Ganaste por jaque mate." : outcome === "loss" ? "Perdiste por jaque mate." : "",
    resign: outcome === "win" ? "Tu rival abandonó." : "Abandonaste la partida.",
    abandon: outcome === "win" ? "Tu rival abandonó la partida." : "Abandonaste la partida.",
    time: outcome === "win"
      ? `Tu rival se quedó sin tiempo${finalW < 40 ? `, aunque la posición era mejor para él (${pct(finalW)} para ti)` : ""}.`
      : `Te quedaste sin tiempo${finalW > 55 ? ` con una posición buena (${pct(finalW)} de probabilidad de ganar)` : ""}.`,
    repetition: "Tablas por repetición de la posición.",
    stalemate: "Tablas por rey ahogado.",
    agreed: "Tablas de mutuo acuerdo.",
    insufficient: "Tablas por material insuficiente.",
  };
  if (ended && END[ended]) {
    let s = END[ended];
    if (ended === "resign" && outcome === "loss" && finalW > 25) s += ` Ojo: según Stockfish aún tenías opciones (${pct(finalW)}).`;
    if (ended === "stalemate" && outcome === "draw" && maxW >= 85) s += " ¡Cuidado con el ahogado cuando vas ganando!";
    story.push(s);
  }

  // ----- Jugadas clave -----
  const keyMap = new Map();
  const addKey = (i, tag, cls, prio) => {
    if (i < 0 || i >= n || !results[i]) return;
    const prev = keyMap.get(i);
    if (!prev || prev.prio < prio) keyMap.set(i, { i, tag, cls, prio });
  };
  // Momento decisivo: tras esta jugada la partida ya no volvió.
  if (outcome === "win" && finalW >= 60 && !timeWin) {
    let k = n; while (k > 0 && W[k] >= 60) k--;
    if (k < n && cat(k) !== "book") addKey(k, "Momento decisivo", "decisive", 100);
  } else if (outcome === "loss" && finalW <= 40 && !timeLoss) {
    let k = n; while (k > 0 && W[k] <= 40) k--;
    if (k < n && cat(k) !== "book") addKey(k, "Momento decisivo", "decisive", 100);
  }
  if (comeback) {
    addKey(minK - 1, "Lo peor de la partida", "low", 80);
    for (let k = minK + 1; k <= n; k++) if (W[k] >= 50) { addKey(k - 1, "Se da la vuelta", "turn", 90); break; }
  }
  if (thrown) {
    addKey(maxK - 1, "Tu mejor momento", "high", 80);
    let worst = -1;
    for (let i = maxK; i < n; i++) if (mine(i) && results[i] && (worst < 0 || results[i].loss > results[worst].loss)) worst = i;
    if (worst >= 0 && BAD.includes(cat(worst))) addKey(worst, "Aquí se escapó", "lost", 95);
  }
  for (const i of brill) addKey(i, "Brillante", "brilliant", 70);
  for (const i of great) addKey(i, "Gran jugada", "great", 60);
  for (const t of turning.slice(0, 5)) {
    const tag = mine(t.i) ? (t.d < 0 ? "Tu error" : "Gran mejora") : (t.d > 0 ? "Error de tu rival" : "Acierto de tu rival");
    addKey(t.i, tag, t.d < 0 ? "bad" : "good", 40 + Math.abs(t.d) / 5);
  }
  if (opening.errs.length) {
    const worstOpening = opening.errs.reduce((a, i) => (results[i].loss > results[a].loss ? i : a), opening.errs[0]);
    if (results[worstOpening].loss >= 10) addKey(worstOpening, "Error de apertura", "bad", 35);
  }
  const keyMoves = [...keyMap.values()]
    .sort((a, b) => b.prio - a.prio).slice(0, 8)
    .sort((a, b) => a.i - b.i)
    .map((k) => {
      const ex = explainMove(game, k.i, evals, results, openingName, c);
      return { ...k, ref: R(k.i), label: label(game, k.i), mine: mine(k.i),
        swing: W[k.i] != null && W[k.i + 1] != null ? `${pct(W[k.i])} → ${pct(W[k.i + 1])}` : "",
        text: ex.sentences.slice(0, 2).join(" ") };
    });
  keyMoves.forEach((k) => facts.push(`Jugada clave ${k.label} (${k.tag}, ${k.swing}): ${strip(k.text)}`));

  // ----- Plan de entrenamiento -----
  const tips = bad.slice(0, 3).map((b) => ({ title: b.title, tip: b.tip }));
  if (!tips.length) tips.push({ title: "Sigue así", tip: "Ha sido una partida muy limpia. Para seguir mejorando, repasa las jugadas en las que Stockfish prefería otra cosa y entiende por qué." });

  return { side: c, outcome, ended, title, mood, story, opening, phases, good, bad, keyMoves, time, tips, facts,
    keyIndices: keyMoves.map((k) => k.i), bounds: { openEnd, endStart } };
}

/** Piezas menores de `c` que siguen en su casilla inicial. */
function countUndeveloped(fen, c) {
  const rows = fen.split(" ")[0].split("/");
  const rank = c === "w" ? rows[7] : rows[0];
  const files = [];
  for (const ch of rank) {
    if (/\d/.test(ch)) for (let k = 0; k < Number(ch); k++) files.push(null);
    else files.push(ch);
  }
  const want = c === "w" ? { 1: "N", 2: "B", 5: "B", 6: "N" } : { 1: "n", 2: "b", 5: "b", 6: "n" };
  return Object.entries(want).filter(([f, p]) => files[f] === p).length;
}

/** Texto del informe para pegar en Claude o dárselo a la IA de Chrome. */
export function reportText(report) {
  return report.facts.join("\n");
}
