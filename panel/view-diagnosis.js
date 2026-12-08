// Pestaña «Diagnóstico»: tus puntos débiles con pruebas, consejos y ejercicios.
import { SEVERITY_LABEL } from "../src/diagnosis.js";
import { toEs } from "../src/format.js";
import { TOPICS } from "../src/training.js";
import { barList } from "../src/charts.js";
import { ico } from "./icons.js";
import { esc, pc, plural, shortDate, emptyState } from "./ui.js";

const TREND = {
  better: { cls: "up", text: "Mejorando", tip: "En tus partidas más recientes te pasa menos que antes" },
  worse: { cls: "down", text: "Empeorando", tip: "En tus partidas más recientes te pasa más que antes" },
  same: { cls: "", text: "Estable", tip: "Te pasa más o menos igual que antes" },
};

const moveLabel = (ply, san) => `${Math.floor(ply / 2) + 1}${ply % 2 ? "…" : "."} ${toEs(san)}`;

export function renderDiagnosis(v, ctx) {
  const { S } = ctx;
  const d = S.diag;
  if (!d || !d.ready) {
    const n = d?.analyzed || 0, need = d?.needed || 10;
    v.innerHTML = `<section class="diag-view">
      <div class="page-head"><h1>Diagnóstico</h1></div>
      ${emptyState("pulse", "Necesito más partidas analizadas",
        `Para un diagnóstico fiable hacen falta al menos <b>${need}</b> partidas analizadas y llevas <b>${n}</b>. El análisis sigue en marcha desde el inicio.`,
        `<div class="pbar narrow"><div style="width:${Math.round((n / need) * 100)}%"></div></div><a class="btn primary" href="#inicio">${ico("board")} Ir al análisis</a>`)}
    </section>`;
    return;
  }
  const [top, rest] = [d.weaknesses.slice(0, 3), d.weaknesses.slice(3)];
  const headline = top.length
    ? `Lo que más te está costando ahora mismo es <b>${esc(top[0].title.toLowerCase())}</b>. Si lo corriges, ganarás más partidas.`
    : "No encuentro ningún punto débil claro. ¡Buen trabajo!";

  v.innerHTML = `<section class="diag-view">
    <div class="page-head"><h1>Diagnóstico</h1>
      <p class="muted">Basado en tus últimas ${plural(d.analyzed, "partida analizada", "partidas analizadas")}. Todo sale de lo que midió Stockfish: no hay suposiciones.</p></div>

    <div class="card diag-hero">
      <div class="dh-text"><div class="kicker">Resumen</div><p class="dh-headline">${headline}</p></div>
      <div class="dh-acc"><span>Precisión media</span><b>${pc(d.accuracy)}</b>${d.accTrend != null ? `<em class="${d.accTrend >= 1 ? "up" : d.accTrend <= -1 ? "down" : ""}">${d.accTrend >= 1 ? "▲" : d.accTrend <= -1 ? "▼" : "="} ${Math.abs(Math.round(d.accTrend))} pts frente a antes</em>` : ""}</div>
    </div>

    ${top.length ? `<h2 class="section-title">Tus prioridades</h2>
    <div class="weak-list">${top.map((w, k) => weakCard(w, k + 1)).join("")}</div>` : ""}

    ${rest.length ? `<h2 class="section-title">Otros aspectos a vigilar</h2>
    <div class="weak-list compact">${rest.map((w) => weakCard(w, null)).join("")}</div>` : ""}

    <div class="grid2">
      <div class="card">
        <div class="card-title">${ico("star")}<h2>Tus puntos fuertes</h2></div>
        ${d.strengths.length ? `<ul class="strengths">${d.strengths.map((s) => `<li><span class="st-ico">${ico(s.icon)}</span>${esc(s.text)}</li>`).join("")}</ul>`
          : `<p class="muted">Aún no destaca nada en especial. ¡Sigue jugando y entrenando!</p>`}
      </div>
      <div class="card">
        <div class="card-title">${ico("flag")}<h2>Tu precisión por fase</h2></div>
        ${barList([["opening", "Apertura"], ["middlegame", "Medio juego"], ["endgame", "Final"]].map(([k, l]) => ({
          label: l, value: d.phases[k]?.acc ?? 0, text: pc(d.phases[k]?.acc),
          tip: d.phases[k] ? `${l}: ${pc(d.phases[k].acc)} en ${plural(d.phases[k].games, "partida", "partidas")}` : `${l}: sin datos`,
        })), { max: 100 })}
      </div>
    </div>

    <div class="card how">
      <div class="card-title">${ico("info")}<h2>Cómo leer el diagnóstico</h2></div>
      <p>Stockfish calcula en cada jugada tu <b>probabilidad de ganar</b> (de 0 a 100). Cuando te equivocas, esa probabilidad baja: esos son los <b>puntos que pierdes</b>. Sumo lo que te cuesta cada tipo de error en tus partidas y los ordeno: el primero es el que más partidas te hace perder.</p>
    </div>
  </section>`;

  v.onclick = (e) => {
    const ex = e.target.closest("[data-game]");
    if (ex) return ctx.openGame(ex.dataset.game, ex.dataset.ply === "" ? null : Number(ex.dataset.ply));
    const t = e.target.closest("[data-topic]");
    if (t) { S.pendingSession = { kind: "topic", topic: t.dataset.topic }; ctx.go("entrenar"); }
  };
}

function weakCard(w, n) {
  const trend = w.trend && TREND[w.trend];
  return `<article class="card weak sev-${w.severity}">
    <header class="weak-head">
      ${n ? `<span class="prio-n">${n}</span>` : ""}
      <span class="prio-ico">${ico(w.icon)}</span>
      <div class="weak-title"><h3>${esc(w.title)}</h3>
        <div class="weak-chips"><span class="sev">${SEVERITY_LABEL[w.severity]}</span>${trend ? `<span class="trend ${trend.cls}" data-tip="${trend.tip}">${trend.text}</span>` : ""}</div></div>
    </header>
    <div class="weak-body">
      <p>${esc(w.what)}</p>
      <ul class="facts">${w.facts.map((f) => `<li>${f}</li>`).join("")}</ul>
      ${w.examples?.length ? `<div class="examples"><div class="ex-title">${ico("eye")} Mira ejemplos de tus partidas</div>
        <div class="ex-list">${w.examples.map((x) => `<button class="ex" data-game="${esc(x.gameId)}" data-ply="${x.ply ?? ""}">
          <b>${x.ply != null ? esc(moveLabel(x.ply, x.san)) : esc(x.result === "draw" ? "Tablas" : "Perdida")}</b>
          <span>contra ${esc(x.opp)} · ${shortDate(x.end)}</span></button>`).join("")}</div></div>` : ""}
      <div class="tips"><div class="ex-title">${ico("bulb")} Cómo mejorarlo</div>
        <ul>${w.tips.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></div>
      ${w.topics.length ? `<div class="weak-actions">${w.topics.map((t, k) =>
        `<button class="btn ${k ? "ghost" : "primary"}" data-topic="${t}">${ico("dumbbell")} Entrenar: ${esc(TOPICS[t].name.toLowerCase())}</button>`).join("")}</div>` : ""}
    </div>
  </article>`;
}
