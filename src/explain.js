// Explicaciones en español de cada jugada, construidas SOLO con hechos del motor:
// mates, material ganado o perdido en las líneas, dobles ataques y piezas colgadas.
//
// Las frases dependen de QUIÉN hizo la jugada:
//   - tu jugada            → «pierdes», «tu caballo», «tu rival tiene mate»
//   - jugada de tu rival   → «tu rival pierde», «su caballo», «tienes mate»
//   - no sabemos quién eres → «las blancas pierden», «las negras tienen mate»
import { toEs } from "./format.js";
import { materialSwing, forkTargets, playLine } from "./tactics.js";
import { winPercent } from "./classify.js";
import { PIECE_VALUE } from "./material.js";
import { BAD } from "./config.js";

const NAME = { p: "peón", n: "caballo", b: "alfil", r: "torre", q: "dama", k: "rey" };
const ART = { p: "el", n: "el", b: "el", r: "la", q: "la", k: "el" };
/** "al rey de e8 y a la dama de e6" */
const toPieces = (list) => list.map((p) => `${ART[p.type] === "el" ? "al" : "a la"} ${NAME[p.type]} de ${p.square}`).join(" y ");
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/**
 * Personas gramaticales del bando `color` según el usuario (`userSide`: "w", "b" o null).
 * act(tú, él, ellos) devuelve sujeto + verbo: «pierdes», «tu rival pierde», «las negras pierden».
 */
export function person(color, userSide) {
  if (userSide === color) {
    return { isMe: true, name: "tú", obj: "ti", pos: "tu", label: "Tu jugada",
      v: (a) => a, act: (a) => a };
  }
  if (userSide) {
    return { isMe: false, name: "tu rival", obj: "tu rival", pos: "su", label: "Jugada de tu rival",
      v: (a, b) => b, act: (a, b) => `tu rival ${b}` };
  }
  const n = color === "w" ? "las blancas" : "las negras";
  return { isMe: false, name: n, obj: n, pos: "su", label: color === "w" ? "Juegan las blancas" : "Juegan las negras",
    v: (a, b, c) => c, act: (a, b, c) => `${n} ${c}` };
}

/** Línea UCI → texto con números de jugada en notación española: "12. Cf3 Ae7 13. O-O" */
export function lineToText(fen, ucis, maxPlies = 6) {
  const moves = playLine(fen, ucis, maxPlies);
  if (!moves.length) return "";
  let n = Number(fen.split(" ")[5]) || 1;
  let out = moves[0].color === "b" ? `${n}… ` : "";
  moves.forEach((m) => {
    if (m.color === "w") out += `${n}. `;
    out += toEs(m.san) + " ";
    if (m.color === "b") n++;
  });
  return out.trim();
}

function materialWords(n) {
  return { 1: "un peón", 2: "material (2 puntos)", 3: "una pieza", 5: "una torre", 9: "la dama" }[n] ||
    `${n} puntos de material`;
}

/** Evaluación como sustantivo para el bando `color` (persona P): «una clara desventaja para tu rival». */
export function evalWords(e, color, P = person(color, color)) {
  if (!e) return "";
  const s = color === "w" ? 1 : -1;
  if (e.mate != null && e.mate !== 0) {
    const n = Math.abs(e.mate);
    if (s * e.mate > 0) return P.isMe ? `mate a tu favor en ${n}` : `mate en ${n} a favor de ${P.name}`;
    return P.isMe ? `mate en tu contra en ${n}` : `mate en ${n} en contra de ${P.name}`;
  }
  const w = winPercent(s * e.cp);
  const para = ` para ${P.obj}`;
  if (w >= 90) return "una ventaja decisiva" + para;
  if (w >= 70) return "una clara ventaja" + para;
  if (w >= 57) return "una ligera ventaja" + para;
  if (w > 43) return "una posición igualada";
  if (w > 30) return "una ligera desventaja" + para;
  if (w > 10) return "una clara desventaja" + para;
  return "una posición perdida" + para;
}

/**
 * Estado de la posición como frase, para el bando `color` (persona P, rival O):
 * «tienes una clara ventaja», «tu rival está en ligera desventaja», «las blancas tenían mate en 2».
 */
export function evalState(e, color, P, O, past = false) {
  if (!e) return "";
  const s = color === "w" ? 1 : -1;
  const T = past ? ["tenías", "tenía", "tenían"] : ["tienes", "tiene", "tienen"];
  const E = past ? ["estabas", "estaba", "estaban"] : ["estás", "está", "están"];
  if (e.mate != null && e.mate !== 0) {
    const n = Math.abs(e.mate);
    const X = s * e.mate > 0 ? P : O;
    return `${X.act(...T)} mate en ${n}`;
  }
  const w = winPercent(s * e.cp);
  if (w >= 90) return `${P.act(...T)} una ventaja decisiva`;
  if (w >= 70) return `${P.act(...T)} una clara ventaja`;
  if (w >= 57) return `${P.act(...T)} una ligera ventaja`;
  if (w > 43) return past ? "la posición estaba igualada" : "la posición está igualada";
  if (w > 30) return `${P.act(...E)} en ligera desventaja`;
  if (w > 10) return `${P.act(...E)} en clara desventaja`;
  const whose = P.isMe ? "tu posición" : `la posición de ${P.name}`;
  return `${whose} ${past ? "ya estaba" : "está"} perdida`;
}

const isCheckSan = (san) => /[+#]$/.test(san || "");

/**
 * Explica la jugada `i` de la partida. `userSide` = color del usuario ("w", "b") o null.
 * Devuelve { sentences: [html], bestLine, threat (uci), facts: [texto plano], who }.
 */
export function explainMove(game, i, evals, results, openingName, userSide = null) {
  const m = game.moves[i];
  const res = results[i];
  const before = evals[i], after = evals[i + 1];
  const color = m.color, sign = color === "w" ? 1 : -1;
  const P = person(color, userSide);                       // quien hace la jugada
  const O = person(color === "w" ? "b" : "w", userSide);   // su rival
  const out = { sentences: [], bestLine: "", threat: null, facts: [], who: P.label };
  if (!res || !before || !after) return out;
  const say = (html) => { html = cap(html); out.sentences.push(html); out.facts.push(html.replace(/<[^>]+>/g, "")); };
  const bestSan = toEs(before.bestSan);
  const state = (e, past) => evalState(e, color, P, O, past);

  if (after.terminal === "mate") { say(`¡Jaque mate! ${P.isMe ? "Ganas la partida." : `${cap(P.act("ganas", "gana", "ganan"))} la partida.`}`); return out; }
  if (after.terminal === "draw") { say("La partida termina en tablas."); return out; }
  if (res.category === "book") {
    say(`Jugada teórica${openingName ? ` de la apertura <b>${openingName.replace(/^[A-E]\d\d /, "")}</b>` : ""}: sigue el camino conocido de la teoría.`);
    return out;
  }
  if (res.category === "forced") { say("Era la única jugada legal."); return out; }

  const myMateBefore = before.mate != null && sign * before.mate > 0 ? Math.abs(before.mate) : 0;
  const myMateAfter = after.mate != null && sign * after.mate > 0 ? Math.abs(after.mate) : 0;
  const theirMateAfter = after.mate != null && sign * after.mate < 0 ? Math.abs(after.mate) : 0;
  const anyMate = myMateBefore || myMateAfter || theirMateAfter;

  // Material al final de las líneas (6 jugadas, terminando tras la respuesta del rival).
  const played = materialSwing(m.fenBefore, [m.uci, ...(after.pv || [])], color, 6);
  const best = before.pv ? materialSwing(m.fenBefore, before.pv, color, 6) : null;
  // Si el rival acaba de capturar, recuperar esa pieza no es "ganar" material.
  const prev = game.moves[i - 1];
  const owed = prev?.captured ? PIECE_VALUE[prev.captured] || 0 : 0;
  const netGain = (swing) => swing.final - owed;

  // ---------- Jugadas buenas ----------
  if (!BAD.includes(res.category)) {
    if (res.category === "brilliant") {
      const lost = -Math.min(played.min, played.final);
      const taken = played.moves[1]?.captured && played.moves[1].to === m.to;
      const what = taken || lost < 1 ? `${ART[m.piece]} ${NAME[m.piece]}` : materialWords(lost);
      const favor = P.isMe ? "a tu favor" : `a favor de ${P.name}`;
      say(`¡Sacrificio! ${cap(P.act("entregas", "entrega", "entregan"))} ${what}, pero ${myMateAfter ? `${P.v("fuerzas", "fuerza", "fuerzan")} el <b>mate</b>` : `la posición queda ${favor}`}.`);
    }
    if (res.category === "great" && before.second) {
      say(`Era la única buena jugada: la segunda opción (<b>${toEs(before.second.san)}</b>) llevaba a ${evalWords(before.second, color, P)}.`);
    }
    if (myMateAfter) {
      say(`Fuerza el <b>mate</b>: ${lineToText(m.fenAfter, after.pv, myMateAfter * 2)}.`);
    } else if (theirMateAfter) {
      say(`La posición ya estaba perdida: ${O.act("tienes", "tiene", "tienen")} <b>mate en ${theirMateAfter}</b>.`);
    } else if (!anyMate) {
      const fork = forkTargets(m.fenBefore, m.uci);
      const gain = netGain(played);
      if (fork.length && gain >= 2) say(`Hace un <b>doble ataque</b> ${toPieces(fork)}.`);
      else if (owed && played.final >= owed && m.captured) say("Recupera el material: el cambio queda igualado.");
      else if (gain >= 1 && res.category !== "brilliant") say(`Gana ${materialWords(gain)}.`);
    }
    if (!out.sentences.length) {
      if (res.isBest) say(`Es lo que habría jugado Stockfish: ${state(after)}.`);
      else say(`Casi tan buena como la mejor (<b>${bestSan}</b>): ${state(after)}.`);
    }
    if (!res.isBest && before.pv) out.bestLine = lineToText(m.fenBefore, before.pv, 6);
    return out;
  }

  // ---------- Errores ----------
  // 1) ¿Qué tenía quien movió?
  if (myMateBefore && !myMateAfter) {
    say(`${P.act("tenías", "tenía", "tenían")} <b>mate en ${myMateBefore}</b>: ${lineToText(m.fenBefore, before.pv, myMateBefore * 2 - 1)}.`);
  }
  // 2) ¿Qué permite?
  if (theirMateAfter) {
    const who = O.isMe ? "Te permite dar" : `Permite que ${O.name} ${O.v("des", "dé", "den")}`;
    say(`${who} <b>mate en ${theirMateAfter}</b>: ${lineToText(m.fenAfter, after.pv, theirMateAfter * 2 - 1)}.`);
    out.threat = after.pv?.[0] || null;
  } else if (!anyMate && played.final <= -1) {
    const reply = played.moves[1];
    const lost = materialWords(-played.final);
    const loses = P.act("pierdes", "pierde", "pierden");
    if (reply?.captured && reply.to === m.to) {
      const t = m.promotion || m.piece;
      const piece = P.isMe ? `Tu ${NAME[t]}` : `${cap(ART[t])} ${NAME[t]} de ${P.name}`;
      say(`${piece} en ${m.to} queda <b>sin defensa suficiente</b>: tras <b>${toEs(reply.san)}</b>, ${loses} ${lost}.`);
    } else if (reply?.captured) {
      say(`Tras <b>${toEs(reply.san)}</b>, ${O.act("capturas", "captura", "capturan")} ${ART[reply.captured]} ${NAME[reply.captured]} de ${reply.to}: ${loses} ${lost}.`);
    } else if (reply) {
      const fork = forkTargets(m.fenAfter, reply.from + reply.to + (reply.promotion || ""));
      say(fork.length
        ? `Permite <b>${toEs(reply.san)}</b>, un <b>doble ataque</b> ${toPieces(fork)}: ${loses} ${lost}.`
        : `Permite <b>${toEs(reply.san)}</b>, y en pocas jugadas ${loses} ${lost}.`);
    }
    out.threat = after.pv?.[0] || null;
  }
  if (res.category === "miss") {
    say(`${O.act("acababas de equivocarte", "acababa de equivocarse", "acababan de equivocarse")} y esta jugada <b>no lo aprovecha</b>.`);
  }

  // 3) ¿Qué era mejor?
  if (!myMateBefore && before.best) {
    const fork = forkTargets(m.fenBefore, before.best);
    if (!anyMate && fork.length && best?.final >= 2) {
      say(`Lo mejor era <b>${bestSan}</b>, con <b>doble ataque</b> ${toPieces(fork)}.`);
    } else if (!anyMate && best && netGain(best) >= 1 && best.final > played.final) {
      say(`Lo mejor era <b>${bestSan}</b>, que gana ${materialWords(netGain(best))}.`);
    } else if (!anyMate && best && owed && best.final >= owed && played.final < best.final) {
      say(`Lo mejor era <b>${bestSan}</b>, que recupera el material.`);
    } else if (!anyMate && best && played.final <= -1 && best.final >= played.final + 1) {
      say(`Con <b>${bestSan}</b>, ${P.act("no perdías", "no perdía", "no perdían")} material.`);
    } else if (isCheckSan(before.bestSan)) {
      say(`Lo mejor era <b>${bestSan}</b>, con jaque: ${state(before, true)}.`);
    } else {
      say(evalWords(before, color, P) === evalWords(after, color, P)
        ? `Lo mejor era <b>${bestSan}</b>; esta jugada empeora un poco la posición (${state(after)}).`
        : `Con <b>${bestSan}</b>, ${state(before, true)}; ahora ${state(after)}.`);
    }
  }
  // 4) En errores serios sin causa material clara, señala la respuesta del rival.
  if (!out.threat && ["mistake", "blunder", "miss"].includes(res.category) && after.pv?.[0]) {
    const reply = playLine(m.fenAfter, after.pv, 1)[0];
    if (reply) {
      const whose = O.isMe ? "Tu mejor respuesta" : `La mejor respuesta de ${O.name}`;
      say(`${whose} es <b>${toEs(reply.san)}</b>: ${state(after)}.`);
      out.threat = after.pv[0];
    }
  }
  if (before.pv) out.bestLine = lineToText(m.fenBefore, before.pv, 6);
  return out;
}

/** Texto para copiar y preguntar a Claude sobre una jugada o la partida entera. */
export function claudePrompt(game, i, evals, results, pgn, userSide = null) {
  const LABEL = { brilliant: "brillante", great: "gran jugada", best: "mejor", excellent: "excelente", good: "buena",
    book: "de libro", forced: "forzada", inaccuracy: "imprecisión", mistake: "error", miss: "oportunidad perdida", blunder: "error grave" };
  const num = (k) => `${Math.floor(k / 2) + 1}${game.moves[k].color === "w" ? "." : "…"}`;
  const lines = [];
  const me = userSide ? ` Yo juego con ${userSide === "w" ? "blancas" : "negras"}.` : "";
  lines.push(`Soy un jugador de ajedrez aficionado y estoy revisando una de mis partidas con Stockfish.${me} Explícame en español, de forma clara y didáctica:`);
  if (i != null && game.moves[i]) {
    const m = game.moves[i], r = results[i], e = evals[i];
    const whose = userSide ? (m.color === userSide ? "mía" : "de mi rival") : (m.color === "w" ? "de las blancas" : "de las negras");
    lines.push(`- Por qué la jugada ${num(i)} ${toEs(m.san)} (${whose}) es "${LABEL[r?.category] ?? "?"}" según Stockfish.`);
    if (e?.bestSan && !r?.isBest) lines.push(`- Qué idea tenía la mejor jugada, ${toEs(e.bestSan)} (línea de Stockfish: ${lineToText(m.fenBefore, e.pv, 8)}).`);
    lines.push(`- Posición antes de la jugada (FEN): ${m.fenBefore}`);
  }
  lines.push("- Qué debería aprender de esta partida (2 o 3 ideas concretas).");
  const errs = results.map((r, k) => (r && BAD.includes(r.category)
    ? `${num(k)} ${toEs(game.moves[k].san)} (${LABEL[r.category]}; mejor: ${toEs(evals[k]?.bestSan)})` : null)).filter(Boolean);
  if (errs.length) lines.push(`\nErrores detectados por Stockfish: ${errs.join("; ")}.`);
  lines.push("\nUsa notación española (C, A, T, D, R). Deja siempre claro si hablas de mis jugadas o de las de mi rival. No te inventes jugadas: básate en la partida y en las líneas de Stockfish.");
  lines.push(`\nPartida (PGN):\n${pgn}`);
  return lines.join("\n");
}
