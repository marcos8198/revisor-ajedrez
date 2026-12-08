// Explicación breve de por qué la solución de un ejercicio es la mejor jugada.
// Igual que en la revisión, solo usa hechos comprobables: mates, material ganado
// en la línea, dobles ataques, capturas de piezas sin defensa, jaques, sacrificios
// y los temas que Lichess asigna a cada problema.
import { Chess } from "../lib/chess.js/chess.js";
import { toEs } from "./format.js";
import { PIECE_VALUE } from "./material.js";
import { playLine, materialSwing, forkTargets, isSacrifice } from "./tactics.js";
import { lineToText } from "./explain.js";

const VAL = { ...PIECE_VALUE, k: 100 };
const NAME = { p: "peón", n: "caballo", b: "alfil", r: "torre", q: "dama", k: "rey" };
const FEM = { r: true, q: true };
const the = (t) => (FEM[t] ? "la" : "el");
const toThe = (t) => (FEM[t] ? "a la" : "al");
const piece = (t, sq) => `${the(t)} ${NAME[t]} de ${sq}`;
const pieces = (list) => list.map((p) => `${toThe(p.type)} ${NAME[p.type]} de ${p.square}`).join(" y ");

function materialWords(n) {
  return { 1: "un peón", 2: "dos peones", 3: "una pieza", 4: "una pieza y un peón", 5: "una torre", 6: "una torre y un peón", 9: "la dama" }[n]
    || (n >= 10 ? `mucho material (${n} puntos)` : `${n} puntos de material`);
}

/** Idea táctica según los temas de Lichess (el primero que encaje, por prioridad). */
const LICHESS_IDEA = [
  ["smotheredMate", "Es un <b>mate de la coz</b>: el rey rival queda ahogado por sus propias piezas y el caballo lo remata."],
  ["backRankMate", "Es un <b>mate del pasillo</b>: el rey rival está encerrado en la última fila por sus propios peones."],
  ["pin", "Aprovecha una <b>clavada</b>: la pieza atacada no puede moverse sin dejar expuesta otra más valiosa detrás."],
  ["skewer", "Es una <b>enfilada</b>: atacas una pieza valiosa y, cuando se aparta, capturas la que tenía detrás."],
  ["discoveredAttack", "Es un <b>ataque descubierto</b>: al moverse la pieza, otra tuya que estaba detrás queda atacando."],
  ["doubleCheck", "Es un <b>jaque doble</b>: dos piezas dan jaque a la vez y el rey está obligado a moverse."],
  ["deflection", "Es una <b>desviación</b>: obligas a una pieza rival a abandonar la casilla que defendía."],
  ["attraction", "Es una <b>atracción</b>: obligas a una pieza rival (a menudo el rey) a ir a una casilla donde queda expuesta."],
  ["capturingDefender", "Eliminas al <b>defensor</b>: capturas la pieza que protegía a otra, que queda sin defensa."],
  ["trappedPiece", "Una pieza rival queda <b>atrapada</b>: no tiene ninguna casilla segura a la que huir."],
  ["interference", "Es una <b>interferencia</b>: colocas una pieza entre dos piezas rivales para cortar su defensa."],
  ["clearance", "Es un <b>despeje</b>: apartas una pieza tuya para abrir una línea o una casilla a otra."],
  ["xRayAttack", "Es un <b>ataque en rayos X</b>: tu pieza actúa a través de una pieza rival."],
  ["intermezzo", "Es una <b>jugada intermedia</b>: antes de lo que parecía obligado, metes una amenaza más fuerte."],
  ["zugzwang", "Es un <b>zugzwang</b>: tu rival está obligado a mover y cualquier jugada empeora su posición."],
  ["quietMove", "Es una <b>jugada tranquila</b>: no captura ni da jaque, pero crea una amenaza imparable."],
  ["defensiveMove", "Es una <b>jugada defensiva</b>: neutraliza la amenaza de tu rival sin perder material."],
  ["promotion", "La clave es la <b>coronación</b>: el peón llega a la última fila."],
  ["advancedPawn", "La clave es el <b>peón avanzado</b>: está tan cerca de coronar que tu rival no puede pararlo bien."],
  ["hangingPiece", "Tu rival había dejado una pieza <b>sin defensa</b>."],
  ["exposedKing", "El rey rival está <b>expuesto</b> y lo aprovechas con un ataque directo."],
];

/** Qué hacía mal la jugada que hiciste en la partida (temas de insights.js). */
const OWN_ERROR = {
  allowedMate: "permitía que tu rival te diera mate",
  missedMate: "dejaba escapar un mate",
  hanging: "dejaba material sin defensa",
  missedTactic: "dejaba pasar una táctica que ganaba material",
  missedPunish: "no aprovechaba el error de tu rival",
  positional: "empeoraba tu posición aunque no perdiera material enseguida",
};

function winWords(w) {
  if (w == null) return null;
  if (w >= 90) return "una ventaja decisiva";
  if (w >= 70) return "una clara ventaja";
  if (w >= 57) return "una ligera ventaja";
  if (w > 43) return "una posición igualada";
  if (w > 30) return "una ligera desventaja, pero es lo menos malo";
  return "una posición difícil, pero es la mejor defensa";
}

/** Describe la primera jugada de la solución: captura, doble ataque, jaque, coronación, sacrificio. */
function describeFirst(fen, first, rest, color) {
  const out = [];
  const before = new Chess(fen);
  const uci = first.from + first.to + (first.promotion || "");
  const opp = color === "w" ? "b" : "w";
  const after = new Chess(first.after);
  const san = `<b>${toEs(first.san)}</b>`;
  const fork = forkTargets(fen, uci);
  const sac = isSacrifice(fen, uci, rest, color);

  if (first.captured) {
    const victimSq = first.flags.includes("e") ? first.to[0] + first.from[1] : first.to;
    const undefended = before.attackers(victimSq, opp).length === 0;
    if (undefended && first.captured !== "p") out.push(`${san} captura ${piece(first.captured, victimSq)}, que estaba <b>sin defender</b>.`);
    else if (VAL[first.captured] > VAL[first.piece]) out.push(`${san} captura ${piece(first.captured, victimSq)} con una pieza de menos valor.`);
  }
  if (fork.length) {
    const check = fork.some((p) => p.type === "k");
    out.push(`${out.length ? "Además, hace" : `${san} hace`} un <b>doble ataque</b> ${pieces(fork)}${check ? ": como es jaque, tu rival no puede salvar la otra pieza" : ": tu rival no puede salvar las dos"}.`);
  } else if (after.inCheck() && !after.isCheckmate() && !out.length) {
    out.push(`${san} da <b>jaque</b>: tu rival está obligado a responder y no tiene tiempo para defenderse de lo demás.`);
  }
  if (first.promotion) out.push(`${out.length ? "Y corona" : `${san} corona`} el peón en ${NAME[first.promotion]}.`);
  if (sac && !first.captured) out.push(`Es un <b>sacrificio</b>: entregas material a propósito porque lo que viene después vale más.`);
  return out;
}

/**
 * Explicación del ejercicio. Devuelve { points: [html], line: texto | "" }.
 * p = registro del ejercicio (training.js).
 */
export function explainPuzzle(p) {
  const out = { points: [], line: "" };
  if (!p?.fen) return out;
  const fen = p.fen;
  const color = fen.split(" ")[1] === "b" ? "b" : "w";
  const lichess = p.source === "lichess";
  // Línea: en Lichess la solución entera (forzada); en tus partidas, la línea de Stockfish.
  const full = lichess ? p.solution || [] : (p.pv?.length ? p.pv : p.solution || []);
  if (!full.length) return out;
  const moves = playLine(fen, full, lichess ? 99 : 8);
  if (!moves.length) return out;
  const first = moves[0];
  const say = (h) => out.points.push(h);

  // ¿Termina en mate?
  const mateIdx = moves.findIndex((m) => new Chess(m.after).isCheckmate());
  const mateBy = mateIdx >= 0 && moves[mateIdx].color === color;
  const themes = lichess ? p.themes || [] : [];

  if (mateBy) {
    const n = Math.floor(mateIdx / 2) + 1;
    if (n === 1) say(`<b>${toEs(first.san)}</b> es <b>jaque mate</b> directamente.`);
    else {
      say(`Fuerza el <b>jaque mate en ${n}</b>: tu rival no tiene ninguna defensa.`);
      describeFirst(fen, first, full.slice(1), color).filter((s) => !/da <b>jaque<\/b>/.test(s)).slice(0, 1).forEach(say);
    }
  } else {
    describeFirst(fen, first, full.slice(1), color).forEach(say);
  }

  // Idea táctica de Lichess (si no la hemos contado ya).
  const idea = LICHESS_IDEA.find(([t]) => themes.includes(t));
  if (idea && !(idea[0] === "hangingPiece" && out.points.some((s) => s.includes("sin defender")))) say(idea[1]);

  // Balance de material al final de la línea.
  if (!mateBy) {
    let n = lichess ? moves.length : Math.min(moves.length, 6);
    if (!lichess && n > 1 && n % 2 === 1) n--; // que termine tras la respuesta del rival
    const swing = materialSwing(fen, full, color, n);
    if (swing.final >= 1) say(`Al final de la línea <b>ganas ${materialWords(swing.final)}</b>.`);
    else if (swing.final <= -1) say(`Aunque cedes ${materialWords(-swing.final)}, la posición que consigues vale más.`);
    else if (themes.includes("equality")) say("Es la jugada que <b>mantiene el equilibrio</b>: las demás pierden material o la partida.");
    else if (themes.includes("crushing")) say("Con ella consigues una <b>ventaja decisiva</b>.");
    else if (themes.includes("advantage")) say("Con ella consigues una <b>clara ventaja</b>.");
    else if (!lichess) {
      const w = winWords(p.winBefore);
      say(`No gana material enseguida, pero es la jugada más sólida${w ? `: con ella tienes ${w}` : ""}.`);
    }
  }

  // Comparación con lo que jugaste en la partida.
  if (p.source === "book") {
    const book = (p.accept || []).map((u) => playLine(fen, [u], 1)[0]).filter(Boolean).map((m) => toEs(m.san));
    say(`En tu partida jugaste <b>${toEs(p.playedSan || "?")}</b>, que se sale de la teoría${book.length ? `. Aquí las jugadas de libro son: <b>${book.slice(0, 4).join("</b>, <b>")}</b>` : ""}.`);
  } else if (p.source === "own" && p.playedSan) {
    const why = (p.themes || []).map((t) => OWN_ERROR[t]).find(Boolean);
    const loss = p.loss >= 1 ? ` (perdiste un ${Math.round(p.loss)}% de probabilidad de ganar)` : "";
    say(`En tu partida jugaste <b>${toEs(p.playedSan)}</b>${why ? `, que ${why}` : ""}${loss}.`);
  }

  if (!out.points.length) say("Es la jugada que elige Stockfish: las alternativas dejan tu posición peor.");
  if (moves.length >= 2) out.line = lineToText(fen, full, lichess ? 99 : 6);
  return out;
}
