// Preguntas del jugador sobre una jugada: «¿por qué Cxe5 ganaba 4 puntos?»,
// «¿qué pasa si juego Dh5?», «¿qué amenaza mi rival?».
// Todo se responde con hechos: jugadas legales (chess.js) y líneas de Stockfish.
// Cada respuesta trae una línea de jugadas paso a paso para reproducirla en el tablero.
import { Chess } from "../lib/chess.js/chess.js";
import { toEs, evalText } from "./format.js";
import { PIECE_VALUE } from "./material.js";
import { materialFor, playLine } from "./tactics.js";
import { person, evalState } from "./explain.js";
import { winPercent } from "./classify.js";

const VAL = { ...PIECE_VALUE, k: 100 };
const NAME = { p: "peón", n: "caballo", b: "alfil", r: "torre", q: "dama", k: "rey" };
const FEM = { r: true, q: true };
const ART = (t) => (FEM[t] ? "la" : "el");
const PIECE_WORDS = { caballo: "n", caballos: "n", alfil: "b", alfiles: "b", torre: "r", torres: "r",
  dama: "q", reina: "q", rey: "k", peon: "p", peones: "p" };
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const strip = (san) => san.replace(/[+#]/g, "");
const MAX_PLIES = 10;

// ---------- Personas y piezas ----------
/** «tu caballo», «el caballo de tu rival», «el caballo blanco». */
function owner(color, userSide, type) {
  const n = NAME[type];
  if (userSide === color) return `tu ${n}`;
  if (userSide) return `${ART(type)} ${n} de tu rival`;
  const c = color === "w" ? (FEM[type] ? "blanca" : "blanco") : (FEM[type] ? "negra" : "negro");
  return `${ART(type)} ${n} ${c}`;
}
const objPhrase = (list) => list.map((p) => `${ART(p.type) === "el" ? "al" : "a la"} ${NAME[p.type]} de ${p.square}`).join(" y ");

function materialWords(n) {
  return { 1: "un peón", 2: "2 puntos de material", 3: "una pieza (3 puntos)", 4: "una pieza y un peón (4 puntos)",
    5: "una torre (5 puntos)", 6: "6 puntos de material", 9: "la dama (9 puntos)" }[n] || `${n} puntos de material`;
}
const PLURAL = { p: "peones", n: "caballos", b: "alfiles", r: "torres", q: "damas", k: "reyes" };
const piecesList = (types) => {
  if (!types.length) return "nada";
  const count = {};
  types.forEach((t) => (count[t] = (count[t] || 0) + 1));
  return Object.entries(count).map(([t, n]) => (n > 1 ? `${n} ${PLURAL[t]}` : `un${FEM[t] ? "a" : ""} ${NAME[t]}`)).join(", ");
};

// ---------- Reconocer jugadas en el texto ----------
/**
 * Busca jugadas legales de la posición `fen` mencionadas en `text`.
 * Entiende SAN español e inglés (Cxe5, Nxe5, exd5, O-O), UCI (g1f3, g1-f3) y frases
 * («caballo a e5», «el alfil come en f7», «peón a d4», «enroque corto»).
 * Devuelve [{ uci, san, score }] ordenado por score.
 */
export function findMoves(text, fen) {
  const g = new Chess(fen);
  const legal = g.moves({ verbose: true });
  const n = norm(text);
  const found = new Map();
  const add = (m, score) => {
    const uci = m.from + m.to + (m.promotion || "");
    if (m.promotion && m.promotion !== "q" && score < 3) return; // sin pedirlo, solo dama
    if ((found.get(uci)?.score ?? 0) < score) found.set(uci, { uci, san: m.san, score });
  };
  const bounded = (hay, needle) => new RegExp(`(^|[^A-Za-z0-9])${needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9])`).test(hay);

  for (const m of legal) {
    const en = strip(m.san), es = toEs(en);
    // «el peón de e5» habla de una pieza, no de jugar e5.
    const pieceRef = en.length === 2 && new RegExp(`(^|[^a-z0-9])(de|del|desde) ${en}(?![a-z0-9])`).test(n);
    if (pieceRef) { /* nada */ }
    else if (bounded(text, es) || bounded(text, en)) add(m, 3);            // escrito tal cual
    else if (bounded(n, es.toLowerCase()) || bounded(n, en.toLowerCase())) add(m, 2);
    const uci = m.from + m.to;
    if ((bounded(n, uci) || bounded(n, `${m.from}-${m.to}`)) && (!m.promotion || m.promotion === "q")) add(m, 3);
  }
  // Enroques
  if (/(^|[^a-z0-9])(o-o-o|0-0-0)(?![a-z0-9-])|enroque largo|enrocar largo|enroca largo|enrocado largo/.test(n)) {
    legal.filter((m) => m.flags.includes("q")).forEach((m) => add(m, 3));
  } else if (/(^|[^a-z0-9])(o-o|0-0)(?![a-z0-9-])|enroque corto|enrocar corto|enroca corto|enrocado corto/.test(n)) {
    legal.filter((m) => m.flags.includes("k")).forEach((m) => add(m, 3));
  } else if (/enroc|enroque/.test(n)) {
    legal.filter((m) => /[kq]/.test(m.flags)).forEach((m) => add(m, 2));
  }
  // Frases: «caballo (de f3) a/en/por e5»
  const words = n.split(/[^a-z0-9]+/).filter(Boolean);
  words.forEach((w, k) => {
    if (!/^[a-h][1-8]$/.test(w)) return;
    const back = words.slice(Math.max(0, k - 5), k);
    let piece = null, from = null;
    for (let j = back.length - 1; j >= 0; j--) {
      if (!piece && PIECE_WORDS[back[j]]) piece = PIECE_WORDS[back[j]];
      if (!from && /^[a-h][1-8]$/.test(back[j]) && /^(de|desde)$/.test(back[j - 1] || "")) from = back[j];
    }
    if (!piece) return;
    // «el peón de e5» habla de una pieza, no de una jugada a e5.
    if (/^(de|desde)$/.test(words[k - 1] || "") && !from) return;
    legal.filter((m) => m.to === w && m.piece === piece && (!from || m.from === from)).forEach((m) => add(m, 2.5));
  });
  return [...found.values()].sort((a, b) => b.score - a.score);
}

// ---------- Intención de la pregunta ----------
function intentOf(n) {
  if (/amenaz|que quiere|que pretende|plan del rival|que busca|peligro/.test(n)) return "threat";
  if (/\bahora\b|a continuacion|siguiente jugada|que (hago|juego|muevo)\b/.test(n)) return "now";
  if (/punto|mejor|hubiera|habria|tenia que|deberia|ganab|ganar|gane|ganas|solucion|alternativa/.test(n)) return "best";
  if (/error|fallo|mal |mala|perd|por que no es|por que es|que hice/.test(n)) return "played";
  return null;
}

const GLOSSARY = [
  [/clavad/, "Clavada", "Una pieza no se puede mover (o no le conviene) porque detrás tiene otra más valiosa —a menudo el rey— que quedaría atacada."],
  [/horquill|doble ataque|tenedor/, "Doble ataque (horquilla)", "Una sola pieza ataca a la vez a dos piezas del rival. Solo puede salvar una, así que ganas la otra. Los caballos son especialistas."],
  [/enfilad|rayos x/, "Enfilada", "Como la clavada pero al revés: atacas una pieza valiosa y, cuando se aparta, capturas la que tenía detrás."],
  [/colgad|sin defensa|indefens/, "Pieza colgada", "Una pieza atacada que no está defendida (o está defendida peor de lo que está atacada). El rival la puede capturar gratis."],
  [/precision/, "Precisión", "Un porcentaje de lo cerca que estuvieron tus jugadas de las de Stockfish. 100% sería jugar siempre la mejor."],
  [/imprecision/, "Imprecisión", "Una jugada que empeora un poco tus opciones de ganar (entre 5 y 10 puntos de probabilidad), sin perder nada grave."],
  [/oportunidad perdida/, "Oportunidad perdida", "Tu rival acababa de equivocarse y no lo aprovechaste: le devuelves la ventaja que te había regalado."],
  [/brillante/, "Brillante", "Un sacrificio correcto: entregas material a propósito y la posición sigue siendo buena (o ganadora) para ti."],
  [/gran jugada/, "Gran jugada", "La única jugada buena de la posición: cualquier otra empeoraba mucho tus opciones."],
  [/desarroll/, "Desarrollo", "Sacar las piezas (caballos, alfiles) de su casilla inicial hacia el centro en la apertura, para que participen en el juego."],
  [/zugzwang/, "Zugzwang", "Una posición en la que cualquier jugada empeora tu situación: te gustaría pasar, pero estás obligado a mover."],
  [/descubiert/, "Ataque descubierto", "Mueves una pieza y, al apartarse, deja vía libre a otra tuya que estaba detrás para atacar."],
  [/al paso/, "Captura al paso", "Si un peón avanza dos casillas y queda al lado de un peón rival, este puede capturarlo como si solo hubiera avanzado una, pero solo en la jugada siguiente."],
];

// ---------- Narrar una línea ----------
function attackedTargets(g, sq, me) {
  const opp = me === "w" ? "b" : "w";
  const myVal = VAL[g.get(sq).type];
  const out = [];
  for (const row of g.board()) for (const p of row) {
    if (!p || p.color !== opp || p.type === "p") continue;
    if (!g.attackers(p.square, me).includes(sq)) continue;
    const defended = g.attackers(p.square, opp).length > 0;
    if (p.type === "k" || VAL[p.type] > myVal || !defended) out.push(p);
  }
  return out;
}

/** Línea de jugadas UCI desde `fen` → pasos narrados, con el balance de material para `pc`. */
export function narrateLine(fen, ucis, pc, userSide, maxPlies = MAX_PLIES) {
  const moves = playLine(fen, ucis, maxPlies);
  const start = materialFor(fen, pc);
  const viewer = userSide || pc;   // las fichas +/− se ven siempre desde tu lado
  const startV = materialFor(fen, viewer);
  let num = Number(fen.split(" ")[5]) || 1;
  const steps = [];
  const took = { w: [], b: [] };
  let mate = false;
  moves.forEach((m, k) => {
    const label = m.color === "w" ? `${num}. ${toEs(m.san)}` : `${num}… ${toEs(m.san)}`;
    if (m.color === "b") num++;
    const P = person(m.color, userSide);
    const g = new Chess(m.after);
    const before = new Chess(m.before);
    let t;
    if (m.flags.includes("k") || m.flags.includes("q")) {
      t = `${cap(P.act("enrocas", "enroca", "enrocan"))} ${m.flags.includes("k") ? "en corto" : "en largo"}`;
    } else if (m.captured) {
      const victimColor = m.color === "w" ? "b" : "w";
      const victimSq = m.flags.includes("e") ? m.to[0] + m.from[1] : m.to;
      const undefended = before.attackers(victimSq, victimColor).length === 0;
      const prev = moves[k - 1];
      const recapture = prev?.captured && prev.to === m.to;
      t = `${cap(owner(m.color, userSide, m.piece))} captura ${owner(victimColor, userSide, m.captured)} en ${victimSq}`;
      if (recapture) t += " (recupera)";
      else if (undefended && m.captured !== "p") t += `, que estaba <b>sin defender</b>`;
      else if (VAL[m.captured] > VAL[m.piece]) t += ` (vale más que ${ART(m.piece)} ${NAME[m.piece]} que la captura)`;
      took[m.color].push(m.captured);
    } else {
      t = `${cap(owner(m.color, userSide, m.piece))} ${m.piece === "p" ? "avanza" : "va"} a ${m.to}`;
    }
    if (m.promotion) { t += ` y corona en ${NAME[m.promotion]}`; }
    if (g.isCheckmate()) { t += ": <b>¡jaque mate!</b>"; mate = true; }
    else {
      const targets = attackedTargets(g, m.to, m.color);
      const check = g.inCheck();
      const others = targets.filter((p) => p.type !== "k");
      if (check && others.length) t += `, con <b>jaque</b> y atacando a la vez ${objPhrase(others)} (<b>doble ataque</b>)`;
      else if (check) t += ", con <b>jaque</b>";
      else if (others.length >= 2) t += `: <b>doble ataque</b> ${objPhrase(others)}`;
      else if (others.length === 1 && !m.captured) t += ` y amenaza ${objPhrase(others)}`;
    }
    const balPc = materialFor(m.after, pc) - start;
    const bal = materialFor(m.after, viewer) - startV;
    steps.push({ uci: m.from + m.to + (m.promotion || ""), san: m.san, label, text: t + ".", before: m.before, after: m.after, from: m.from, to: m.to, color: m.color, bal, balPc, capture: !!m.captured || !!m.promotion });
  });
  return { steps, took, mate, final: steps.length ? steps.at(-1).balPc : 0 };
}

/** Frases de resumen del material de una línea, para el bando `pc`. */
function materialSummary(line, pc, userSide) {
  const P = person(pc, userSide), O = person(pc === "w" ? "b" : "w", userSide);
  const opp = pc === "w" ? "b" : "w";
  const pts = (list) => list.reduce((s, t) => s + PIECE_VALUE[t], 0);
  const out = [];
  if (line.took[pc].length || line.took[opp].length) {
    out.push(`${cap(P.act("capturas", "captura", "capturan"))}: ${piecesList(line.took[pc])} (${pts(line.took[pc])} puntos). ` +
      `${cap(O.act("capturas", "captura", "capturan"))}: ${piecesList(line.took[opp])} (${pts(line.took[opp])} puntos).`);
  }
  if (line.mate) return out;
  const f = line.final;
  if (f >= 1) out.push(`<b>Balance: ${P.act("ganas", "gana", "ganan")} ${materialWords(f)}.</b>`);
  else if (f <= -1) out.push(`<b>Balance: ${P.act("pierdes", "pierde", "pierden")} ${materialWords(-f)}.</b>`);
  else if (line.took[pc].length) out.push("<b>Balance: el material queda igualado</b> (los cambios se compensan).");
  return out;
}

const winFor = (e, color) => (e.terminal === "mate"
  ? ((e.cp > 0) === (color === "w") ? 100 : 0)
  : winPercent((color === "w" ? 1 : -1) * e.cp));

/** Piezas de `color` atacadas y sin defensa suficiente en `fen`. */
function hangingPieces(fen, color) {
  const g = new Chess(fen);
  const opp = color === "w" ? "b" : "w";
  const out = [];
  for (const row of g.board()) for (const p of row) {
    if (!p || p.color !== color || p.type === "k" || p.type === "p") continue;
    const att = g.attackers(p.square, opp);
    if (!att.length) continue;
    const minAtt = Math.min(...att.map((sq) => VAL[g.get(sq).type]));
    if (minAtt < VAL[p.type] || g.attackers(p.square, color).length === 0) out.push(p);
  }
  return out.sort((a, b) => VAL[b.type] - VAL[a.type]);
}

/** Si la línea se corta antes de que se note todo, lo explica: «tu torre de a1 sigue atacada». */
function gapNote(out, line, e, pc, userSide) {
  const last = line.steps.at(-1);
  if (!last || !e || e.mate != null || e.terminal || line.mate) return;
  const sign = pc === "w" ? 1 : -1;
  const evalP = (sign * e.cp) / 100;
  const matEnd = materialFor(last.after, pc);
  const P = person(pc, userSide), O = person(pc === "w" ? "b" : "w", userSide);
  if (evalP <= matEnd - 2.5) {
    const h = hangingPieces(last.after, pc);
    out.paragraphs.push(`Ojo: la línea se corta aquí, pero Stockfish da ${evalText(e)} porque ${P.isMe ? "aún vas a perder más" : `${P.name} aún va a perder más`}` +
      (h.length ? `: ${owner(pc, userSide, h[0].type)} de ${h[0].square} sigue atacad${FEM[h[0].type] ? "a" : "o"} y no se puede salvar bien.` : " (las amenazas siguen ahí después de la última jugada)."));
  } else if (evalP >= matEnd + 2.5) {
    const h = hangingPieces(last.after, pc === "w" ? "b" : "w");
    out.paragraphs.push(`Ojo: la línea se corta aquí, pero Stockfish da ${evalText(e)} porque ${P.isMe ? "aún vas a ganar más" : `${P.name} aún va a ganar más`}` +
      (h.length ? `: ${owner(h[0].color, userSide, h[0].type)} de ${h[0].square} sigue atacad${FEM[h[0].type] ? "a" : "o"} y no se puede salvar bien.` : ` (${O.isMe ? "tu posición" : "la posición de " + O.name} no aguanta).`));
  }
}

// ---------- Responder ----------
/**
 * Responde a una pregunta sobre la jugada actual.
 * ctx = { game, evals, results, cur, userSide, evaluateFen(fen) → Promise<eval> }
 * Devuelve { title, paragraphs: [html], line: { startFen, steps } | null, notes: [html], facts: [texto], choices }
 */
export async function answerQuestion(question, ctx) {
  const { game, evals, results, cur, userSide } = ctx;
  const n = norm(question);
  const i = cur - 1;
  const m = game.moves[i];
  const fenNow = cur === 0 ? game.startFen : m.fenAfter;
  const out = { title: "", paragraphs: [], line: null, notes: [], facts: [], choices: null };

  // 1) ¿Menciona una jugada concreta?
  let pos = null, cands = [];
  if (m) { cands = findMoves(question, m.fenBefore); if (cands.length) pos = "instead"; }
  if (!cands.length) { cands = findMoves(question, fenNow); if (cands.length) pos = "now"; }
  if (cands.length) {
    const top = cands.filter((c) => c.score === cands[0].score);
    // «¿por qué Dh5 y no Cxe5?» → si una de ellas es la de la partida, habla de la otra.
    let pick = top.length > 1 && m && pos === "instead" ? top.filter((c) => c.uci !== m.uci) : top;
    if (pick.length > 1) {
      const fen = pos === "instead" ? m.fenBefore : fenNow;
      out.title = "¿A qué jugada te refieres?";
      out.paragraphs.push("He encontrado varias jugadas que encajan con lo que has escrito. Elige una:");
      out.choices = pick.slice(0, 6).map((c) => {
        const mv = new Chess(fen).move({ from: c.uci.slice(0, 2), to: c.uci.slice(2, 4), promotion: c.uci[4] || "q" });
        return { text: `${toEs(c.san)} (${NAME[mv.piece]} de ${mv.from})`, q: `¿Qué pasa si juego ${mv.from}${mv.to}?` };
      });
      return out;
    }
    const c = pick[0];
    if (pos === "instead" && c.uci === m.uci) return explainPlayed(ctx, out, n);
    if (pos === "instead" && c.uci === evals[i]?.best) return explainBest(ctx, out, n);
    return explainHypo(ctx, out, pos, c.uci, n);
  }

  // 2) Sin jugada: por la intención.
  const intent = intentOf(n);
  if (!intent) {
    const g = GLOSSARY.find(([re]) => re.test(n));
    if (g) {
      out.title = g[1];
      out.paragraphs.push(g[2]);
      return out;
    }
  }
  if (cur === 0 || intent === "now" || intent === "threat") return explainNow(ctx, out, intent);
  if (intent === "played") return explainPlayed(ctx, out, n);
  if (intent === "best") return explainBest(ctx, out, n);
  // Pregunta genérica: si fue un error, lo útil es ver la buena; si no, la propia jugada.
  const res = results[i];
  if (res && !res.isBest && ["inaccuracy", "mistake", "miss", "blunder", "good"].includes(res.category)) return explainBest(ctx, out, n);
  return explainPlayed(ctx, out, n);
}

function needEval(...es) {
  if (es.some((e) => !e)) throw new Error("Espera a que termine el análisis de esta jugada.");
}

function lineBlock(out, fen, ucis, pc, userSide) {
  const line = narrateLine(fen, ucis, pc, userSide);
  out.line = { startFen: fen, steps: line.steps };
  return line;
}

/** Nota sobre los «puntos» de la revisión, con la parte que es material y la que es posición. */
function pointsNote(ctx, out, bestLine, playedLine) {
  const { game, evals, results, cur } = ctx;
  const i = cur - 1, res = results[i], m = game.moves[i];
  if (!res || res.pointsLost < 0.3) return;
  const before = evals[i], after = evals[i + 1];
  if (before.mate != null || after.mate != null) {
    out.notes.push(`Los «puntos» miden la ventaja en peones según Stockfish. Aquí hay un <b>mate</b> en juego, así que la diferencia es enorme: no es cuestión de material.`);
    return;
  }
  const pts = res.pointsLost;
  const mat = bestLine && playedLine ? bestLine.final - playedLine.final : null;
  let s = `<b>¿Qué son los «puntos»?</b> Es la ventaja según Stockfish medida en peones (+1 ≈ un peón de más). Con <b>${toEs(before.bestSan)}</b> la valoración era <b>${evalText(before)}</b>; tras <b>${toEs(m.san)}</b> es <b>${evalText(after)}</b>: una diferencia de ${pts.toFixed(1).replace(".", ",")} puntos.`;
  if (mat != null && mat >= pts + 0.5) {
    s += ` En la línea de ${toEs(m.san)} se pierden <b>${mat} puntos de material</b> respecto a la mejor, pero a cambio queda algo de compensación (actividad, iniciativa…), por eso la diferencia final es menor.`;
  } else if (mat != null && mat >= 1) {
    const rest = Math.round((pts - mat) * 10) / 10;
    s += ` Unos <b>${mat}</b> de ellos son material (lo que se gana en una línea y no en la otra)`;
    s += rest >= 0.5 ? `, y el resto (${rest.toFixed(1).replace(".", ",")}) es ventaja de posición: piezas más activas, rey más seguro, mejores peones.` : ".";
  } else if (mat != null) {
    s += " Aquí la diferencia no es de material inmediato sino de <b>posición</b>: piezas más activas, rey más seguro, iniciativa o mejores peones.";
  }
  out.notes.push(s);
}

function explainBest(ctx, out, n) {
  const { game, evals, results, cur, userSide } = ctx;
  const i = cur - 1, m = game.moves[i], before = evals[i], after = evals[i + 1];
  needEval(before, after);
  const pc = m.color, P = person(pc, userSide), O = person(pc === "w" ? "b" : "w", userSide);
  if (!before.pv?.length) { out.title = "No hay línea"; out.paragraphs.push("Stockfish no ha dado una línea para esta posición."); return out; }
  const isBest = results[i]?.isBest;
  out.title = isBest ? `${toEs(m.san)} era la mejor jugada` : `Por qué era mejor ${toEs(before.bestSan)}`;
  const line = lineBlock(out, m.fenBefore, before.pv, pc, userSide);
  out.paragraphs.push(isBest
    ? `${cap(P.act("jugaste", "jugó", "jugaron"))} justo lo que recomienda Stockfish. Así sigue su línea principal:`
    : `En lugar de <b>${toEs(m.san)}</b>, Stockfish recomendaba <b>${toEs(before.bestSan)}</b>. Así sigue su línea principal, jugada a jugada:`);
  out.paragraphs.push(...materialSummary(line, pc, userSide));
  out.paragraphs.push(`Al final, según Stockfish, ${evalState(before, pc, P, O)} (${evalText(before)}).`);
  gapNote(out, line, before, pc, userSide);
  if (!isBest) {
    const played = narrateLine(m.fenBefore, [m.uci, ...(after.pv || [])], pc, userSide);
    const pm = materialSummary(played, pc, userSide).filter((s) => s.startsWith("<b>Balance"));
    out.paragraphs.push(`En cambio, con lo que se jugó (<b>${toEs(m.san)}</b>) ${evalState(after, pc, P, O)} (${evalText(after)})${pm.length ? `. ${pm[0].replace(/<\/?b>/g, "").replace("Balance:", "En esa línea")}` : "."}`);
    pointsNote(ctx, out, line, played);
  }
  return finish(out);
}

function explainPlayed(ctx, out, n) {
  const { game, evals, results, cur, userSide } = ctx;
  const i = cur - 1, m = game.moves[i], before = evals[i], after = evals[i + 1];
  needEval(before, after);
  const pc = m.color, P = person(pc, userSide), O = person(pc === "w" ? "b" : "w", userSide);
  const res = results[i];
  const bad = res && ["inaccuracy", "mistake", "miss", "blunder"].includes(res.category);
  out.title = bad ? `Qué pasa tras ${toEs(m.san)}` : `La idea de ${toEs(m.san)}`;
  const line = lineBlock(out, m.fenBefore, [m.uci, ...(after.pv || [])], pc, userSide);
  out.paragraphs.push(bad
    ? `Esto es lo que habría pasado con la mejor respuesta de ${O.isMe ? "ti" : O.name}, según Stockfish:`
    : `Así sigue la partida con las mejores jugadas de los dos, según Stockfish:`);
  out.paragraphs.push(...materialSummary(line, pc, userSide));
  out.paragraphs.push(`Al final, ${evalState(after, pc, P, O)} (${evalText(after)}).`);
  gapNote(out, line, after, pc, userSide);
  if (bad && before.bestSan) {
    out.paragraphs.push(`Lo mejor era <b>${toEs(before.bestSan)}</b>: ${evalState(before, pc, P, O, true)}. Pregunta «¿por qué era mejor ${toEs(before.bestSan)}?» para verlo.`);
    const best = narrateLine(m.fenBefore, before.pv || [], pc, userSide);
    pointsNote(ctx, out, best, line);
  }
  return finish(out);
}

function explainNow(ctx, out, intent) {
  const { game, evals, cur, userSide } = ctx;
  const e = evals[cur];
  needEval(e);
  const fen = cur === 0 ? game.startFen : game.moves[cur - 1].fenAfter;
  const pc = fen.split(" ")[1];
  const P = person(pc, userSide), O = person(pc === "w" ? "b" : "w", userSide);
  if (e.terminal) { out.title = "La partida ha terminado"; out.paragraphs.push(e.terminal === "mate" ? "Es jaque mate." : "Son tablas."); return out; }
  out.title = intent === "threat" && !P.isMe && userSide ? `Qué busca tu rival` : `Qué jugar ahora`;
  const line = lineBlock(out, fen, e.pv || [], pc, userSide);
  out.paragraphs.push(`Le toca a ${P.isMe ? "ti" : P.name}. La mejor jugada es <b>${toEs(e.bestSan)}</b>, y la línea de Stockfish sigue así:`);
  out.paragraphs.push(...materialSummary(line, pc, userSide));
  out.paragraphs.push(`Al final, ${evalState(e, pc, P, O)} (${evalText(e)}).`);
  gapNote(out, line, e, pc, userSide);
  return finish(out);
}

async function explainHypo(ctx, out, pos, uci, n) {
  const { game, evals, cur, userSide, evaluateFen } = ctx;
  const i = cur - 1, m = game.moves[i];
  const fen = pos === "instead" ? m.fenBefore : (cur === 0 ? game.startFen : m.fenAfter);
  const base = pos === "instead" ? evals[i] : evals[cur];
  needEval(base);
  const g = new Chess(fen);
  const mv = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || "q" });
  const pc = mv.color, P = person(pc, userSide), O = person(pc === "w" ? "b" : "w", userSide);
  const e = await evaluateFen(g.fen());
  out.title = `¿Y si ${P.isMe ? "juegas" : userSide ? "tu rival juega" : "se juega"} ${toEs(mv.san)}?`;
  const line = lineBlock(out, fen, [uci, ...(e.pv || [])], pc, userSide);
  out.paragraphs.push(pos === "instead"
    ? `Esto es lo que habría pasado con <b>${toEs(mv.san)}</b> en lugar de <b>${toEs(m.san)}</b>, con las mejores respuestas según Stockfish:`
    : `Esto es lo que pasaría con <b>${toEs(mv.san)}</b> en la posición actual, con las mejores respuestas según Stockfish:`);
  out.paragraphs.push(...materialSummary(line, pc, userSide));
  out.paragraphs.push(`Al final, ${evalState(e, pc, P, O)} (${evalText(e)}).`);
  gapNote(out, line, e, pc, userSide);

  // Comparación con la mejor y con la de la partida.
  const wHypo = winFor(e, pc), wBest = winFor(base, pc);
  const loss = wBest - wHypo;
  const isBest = uci === base.best;
  let verdict;
  if (isBest) verdict = `<b>${toEs(mv.san)}</b> es justo la mejor jugada según Stockfish.`;
  else if (loss < 2) verdict = `<b>${toEs(mv.san)}</b> es <b>tan buena como la mejor</b> (${toEs(base.bestSan)}).`;
  else if (loss < 5) verdict = `<b>${toEs(mv.san)}</b> es una buena jugada, aunque <b>${toEs(base.bestSan)}</b> era algo mejor (${evalText(base)}).`;
  else if (loss < 10) verdict = `<b>${toEs(mv.san)}</b> sería una <b>imprecisión</b>: era mejor <b>${toEs(base.bestSan)}</b> (${evalText(base)}).`;
  else if (loss < 20) verdict = `<b>${toEs(mv.san)}</b> sería un <b>error</b>: era mejor <b>${toEs(base.bestSan)}</b> (${evalText(base)}).`;
  else verdict = `<b>${toEs(mv.san)}</b> sería un <b>error grave</b>: era mucho mejor <b>${toEs(base.bestSan)}</b> (${evalText(base)}).`;
  out.paragraphs.unshift(verdict);
  if (pos === "instead") {
    const after = evals[i + 1];
    if (after) {
      const wPlayed = winFor(after, pc);
      const diff = wHypo - wPlayed;
      const cmp = Math.abs(diff) < 3 ? "más o menos igual que" : diff > 0 ? "<b>mejor</b> que" : "<b>peor</b> que";
      out.paragraphs.push(`Comparada con lo que se jugó (<b>${toEs(m.san)}</b>, ${evalText(after)}), ${toEs(mv.san)} era ${cmp} esa jugada.`);
    }
  }
  return finish(out);
}

function finish(out) {
  if (out.line?.steps.length) out.notes.push("Pulsa <b>▶ Ver en el tablero</b> para ver la línea paso a paso, o toca cualquier jugada de la lista.");
  out.facts = [...out.paragraphs, ...out.line?.steps.map((s) => `${s.label}: ${s.text}`) || [], ...out.notes]
    .map((s) => s.replace(/<[^>]+>/g, ""));
  return out;
}

/** Preguntas sugeridas para la jugada actual. */
export function suggestions(ctx) {
  const { game, evals, results, cur, userSide } = ctx;
  if (cur === 0) return ["¿Qué jugada es la mejor ahora?"];
  const i = cur - 1, m = game.moves[i], res = results[i], before = evals[i];
  const P = person(m.color, userSide);
  const out = [];
  if (res && !res.isBest && before?.bestSan && !["book", "forced"].includes(res.category)) {
    out.push(`¿Por qué era mejor ${toEs(before.bestSan)}?`);
  }
  if (res && ["inaccuracy", "mistake", "miss", "blunder"].includes(res.category)) out.push(`¿Qué pasa tras ${toEs(m.san)}?`);
  else if (res) out.push(`¿Cuál es la idea de ${toEs(m.san)}?`);
  if (res && res.pointsLost >= 0.5) out.push("¿De dónde salen esos puntos?");
  out.push(P.isMe || !userSide ? "¿Qué amenaza ahora el rival?" : "¿Qué debería jugar yo ahora?");
  return out;
}
