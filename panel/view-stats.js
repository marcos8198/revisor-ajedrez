// Pestaña «Estadísticas».
import { computeStats, filterGames, rolling, PERIODS, HOW_LABEL } from "../src/stats.js";
import { lineChart, legend, wdlBar, barList, fmtDate } from "../src/charts.js";
import { familyEs } from "../src/openingnames.js";
import { ico } from "./icons.js";
import { $, esc, nf, pct, pc, dec, plural, seg, tcLabel, emptyState, shortDate } from "./ui.js";

export const THEME_LABEL = {
  hanging: "Piezas sin defensa",
  missedTactic: "Tácticas que no viste",
  missedMate: "Mates que no viste",
  allowedMate: "Mates que permitiste",
  missedPunish: "Errores del rival sin castigar",
  positional: "Errores de plan",
};
const TC_COLOR = { blitz: "var(--series-1)", bullet: "var(--series-2)", rapid: "var(--series-3)", daily: "var(--series-4)" };
const PHASE_LABEL = { opening: "Apertura", middlegame: "Medio juego", endgame: "Final" };

let openingSide = "w";
let openingsAll = false;

export function renderStats(v, ctx) {
  const { S } = ctx;
  if (!S.games.length) {
    v.innerHTML = emptyState("chart", "Aún no hay partidas", "Cuando se descargue tu historial verás aquí tus estadísticas.");
    return;
  }
  const f = S.statsFilters;
  const tcs = ["bullet", "blitz", "rapid", "daily"].filter((tc) => S.games.some((g) => g.timeClass === tc));
  const games = filterGames(S.games, f);
  const st = computeStats(games, S.analyses);

  v.innerHTML = `
  <section class="stats-view">
    <div class="page-head"><h1>Estadísticas</h1><p class="muted">Todo tu historial de chess.com. Los datos de precisión y errores salen de las partidas analizadas.</p></div>
    <div class="filters sticky-filters">
      ${seg("period", Object.entries(PERIODS).map(([k, t]) => [k, t]), f.period)}
      ${seg("timeClass", [["all", "Todos los ritmos"], ...tcs.map((tc) => [tc, tcLabel(tc)])], f.timeClass)}
      ${seg("color", [["all", "Ambos colores"], ["w", "Blancas"], ["b", "Negras"]], f.color)}
    </div>
    ${games.length ? body(st, games, S) : emptyState("search", "No hay partidas con estos filtros", "Prueba con un periodo más largo u otro ritmo.")}
  </section>`;

  if (games.length) mountCharts(st, ctx);

  v.onclick = (e) => {
    const b = e.target.closest(".segctl button");
    if (b) {
      const name = b.closest(".segctl").dataset.name;
      if (name === "openingSide") { openingSide = b.dataset.v; return renderStats(v, ctx); }
      f[name] = b.dataset.v;
      return renderStats(v, ctx);
    }
    if (e.target.closest("[data-act=openings-all]")) { openingsAll = !openingsAll; return renderStats(v, ctx); }
    const tr = e.target.closest("[data-game]");
    if (tr) ctx.openGame(tr.dataset.game);
  };
}

function body(st, games, S) {
  const t = st.total;
  const analyzedNote = st.analyzed < games.length
    ? `<p class="muted small note">${ico("info")} ${plural(st.analyzed, "partida analizada", "partidas analizadas")} de ${nf(games.length)}. Analiza más desde el inicio para afinar estos datos.</p>` : "";
  return `
    <div class="tiles">
      <div class="card tile"><div class="tile-label">Partidas</div><div class="tile-value">${nf(t.n)}</div>
        <div class="tile-delta">${nf(t.w)} ganadas · ${nf(t.d)} tablas · ${nf(t.l)} perdidas</div></div>
      <div class="card tile"><div class="tile-label">Puntuación</div><div class="tile-value">${pct(t.score)}</div>
        <div class="tile-delta">de los puntos posibles</div></div>
      <div class="card tile"><div class="tile-label">Precisión media</div><div class="tile-value">${st.accuracy == null ? "—" : pc(st.accuracy)}</div>
        <div class="tile-delta">${st.analyzed ? `en ${plural(st.analyzed, "partida analizada", "partidas analizadas")}` : "sin partidas analizadas"}</div></div>
      <div class="card tile"><div class="tile-label">Racha actual</div><div class="tile-value">${nf(st.streak.current)}</div>
        <div class="tile-delta">${st.streak.type === "win" ? "victorias seguidas" : st.streak.type === "loss" ? "derrotas seguidas" : "tablas seguidas"} · récord: ${nf(st.streak.bestWin)} victorias</div></div>
    </div>

    <div class="card chart-card">
      <div class="card-title">${ico("trend")}<h2>Evolución del ELO</h2></div>
      <div id="ch-legend"></div>
      <div id="ch-rating" class="chart-box"></div>
      ${st.bestVictory ? `<p class="muted small">Tu mejor victoria: contra <b>${esc(st.bestVictory.oppName)}</b> (${nf(st.bestVictory.oppRating)}) el ${shortDate(st.bestVictory.end)}.</p>` : ""}
    </div>

    <div class="grid2">
      <div class="card">
        <div class="card-title">${ico("trophy")}<h2>Resultados</h2></div>
        <div class="res-rows">
          ${resRow("Total", st.total)}
          ${resRow(`<span class="swatch w"></span>Con blancas`, st.byColor.w)}
          ${resRow(`<span class="swatch b"></span>Con negras`, st.byColor.b)}
        </div>
        ${legend([{ name: "Victorias", color: "var(--c-win)" }, { name: "Tablas", color: "var(--c-draw)" }, { name: "Derrotas", color: "var(--c-loss)" }], "box")}
      </div>
      <div class="card">
        <div class="card-title">${ico("user")}<h2>Según tu rival</h2></div>
        <div class="res-rows">
          ${resRow("Más fuerte <span class='muted small'>(+100)</span>", st.vsRival.stronger)}
          ${resRow("Similar", st.vsRival.similar)}
          ${resRow("Más débil <span class='muted small'>(−100)</span>", st.vsRival.weaker)}
        </div>
        <p class="muted small">El porcentaje es tu puntuación: una victoria vale 1 punto y unas tablas, medio.</p>
      </div>
    </div>

    <div class="card chart-card">
      <div class="card-title">${ico("target")}<h2>Precisión por partida</h2></div>
      ${st.accSeries.length ? `${legend([{ name: "Cada partida", color: "var(--spark)" }, { name: "Media de las últimas 10", color: "var(--accent)" }])}
        <div id="ch-acc" class="chart-box"></div><p class="muted small">Toca un punto para abrir esa partida.</p>`
        : `<p class="muted">Aún no hay partidas analizadas en este periodo.</p>`}
    </div>

    <div class="grid2">
      <div class="card">
        <div class="card-title">${ico("flag")}<h2>Precisión por fase</h2></div>
        ${st.analyzed ? barList(["opening", "middlegame", "endgame"].map((k) => ({
          label: PHASE_LABEL[k], value: st.phases[k].acc ?? 0, text: pc(st.phases[k].acc),
          tip: st.phases[k].acc == null ? `${PHASE_LABEL[k]}: sin datos` : `${PHASE_LABEL[k]}: ${pc(st.phases[k].acc)} de precisión en ${plural(st.phases[k].games, "partida", "partidas")} · ${dec(st.phases[k].errorsPerGame)} errores serios por partida`,
        })), { max: 100 }) : `<p class="muted">Sin partidas analizadas.</p>`}
        <p class="muted small">Cuanto más alta, mejor. La fase más baja es donde más puedes mejorar.</p>
      </div>
      <div class="card">
        <div class="card-title">${ico("pulse")}<h2>Tus errores, por tipo</h2></div>
        ${st.analyzed ? barList(Object.entries(st.themes).sort((a, b) => b[1].cost - a[1].cost).map(([k, x]) => ({
          label: THEME_LABEL[k], value: x.cost, text: `${dec(x.cost)} pts`, cls: "warn",
          tip: `${THEME_LABEL[k]}: ${plural(x.n, "vez", "veces")} en ${plural(st.analyzed, "partida", "partidas")} · te cuesta ${dec(x.cost)} puntos de probabilidad de ganar por partida`,
        }))) : `<p class="muted">Sin partidas analizadas.</p>`}
        <p class="muted small">Puntos de probabilidad de ganar que pierdes de media por partida con cada tipo de error.</p>
      </div>
    </div>

    <div class="card">
      <div class="card-head-row">
        <div class="card-title">${ico("book")}<h2>Aperturas</h2></div>
        ${seg("openingSide", [["w", "Con blancas"], ["b", "Con negras"]], openingSide)}
      </div>
      ${openingsTable(st.openings[openingSide])}
    </div>

    <div class="grid2">
      <div class="card">
        <div class="card-title">${ico("star")}<h2>Cómo ganas</h2></div>
        ${endsList(st.ends.win, t.w, "victorias")}
      </div>
      <div class="card">
        <div class="card-title">${ico("flag")}<h2>Cómo pierdes</h2></div>
        ${endsList(st.ends.loss, t.l, "derrotas", true)}
      </div>
    </div>

    <div class="card">
      <div class="card-title">${ico("clock")}<h2>Tiempo y ventajas</h2></div>
      <div class="mini-stats">
        <div><b>${st.time.losses ? pct(st.time.lossesOnTime / st.time.losses) : "—"}</b><span>de tus derrotas son por tiempo (${nf(st.time.lossesOnTime)} de ${nf(st.time.losses)})</span></div>
        <div><b>${st.time.lowClockPerGame == null ? "—" : dec(st.time.lowClockPerGame)}</b><span>errores serios por partida con poco tiempo en el reloj</span></div>
        <div><b>${st.conversion.rate == null ? "—" : pct(st.conversion.rate)}</b><span>de las partidas en las que tuviste ventaja clara acabaron en victoria (${nf(st.conversion.converted)} de ${nf(st.conversion.advantaged)})</span></div>
        <div><b>${nf(st.conversion.comebacks)}</b><span>partidas salvadas o ganadas desde una posición muy difícil</span></div>
      </div>
      ${st.conversion.thrown.length ? `<p class="small"><b>Ventajas que se escaparon:</b> ${st.conversion.thrown.slice(-5).reverse().map((g) =>
        `<a class="chip-link" data-game="${esc(g.id)}" tabindex="0">${esc(g.oppName)} · ${shortDate(g.end)}</a>`).join(" ")}</p>` : ""}
    </div>
    ${analyzedNote}`;
}

function resRow(label, x) {
  return `<div class="res-row"><div class="res-label"><span>${label}</span><span class="muted small">${plural(x.n, "partida", "partidas")}</span></div>
    ${wdlBar(x)}<div class="res-score" data-tip="Puntuación">${pct(x.score)}</div></div>`;
}

function openingsTable(list) {
  if (!list.length) return `<p class="muted">Sin partidas con este color.</p>`;
  const rows = openingsAll ? list : list.slice(0, 10);
  return `<div class="table-wrap"><table class="otable">
    <thead><tr><th>Apertura</th><th class="n">Partidas</th><th class="wdl-col">Resultados</th><th class="n">Puntos</th><th class="n">Precisión</th></tr></thead>
    <tbody>${rows.map((o) => `<tr>
      <td><b>${esc(o.family === "—" ? "Sin nombre" : familyEs(o.family))}</b>${o.family !== "—" && familyEs(o.family) !== o.family ? `<div class="muted small">${esc(o.family)}</div>` : ""}</td>
      <td class="n">${nf(o.n)}</td>
      <td class="wdl-col">${wdlBar(o, { tall: false })}</td>
      <td class="n"><span class="score ${o.score >= 0.55 ? "good" : o.score <= 0.4 ? "bad" : ""}">${pct(o.score)}</span></td>
      <td class="n">${o.acc == null ? "—" : pc(o.acc)}</td></tr>`).join("")}</tbody></table></div>
    ${list.length > 10 ? `<button class="btn ghost small" data-act="openings-all">${openingsAll ? "Ver menos" : `Ver las ${list.length} aperturas`}</button>` : ""}`;
}

function endsList(map, total, noun, bad = false) {
  const items = Object.entries(map).sort((a, b) => b[1] - a[1]);
  if (!items.length) return `<p class="muted">Sin ${noun} en este periodo.</p>`;
  const lbl = (k) => (bad && k === "resign" ? "Abandonaste" : bad && k === "mate" ? "Te dieron mate" : bad && k === "time" ? "Se te acabó el tiempo"
    : bad && k === "abandon" ? "Desconexión" : !bad && k === "time" ? "Al rival se le acabó el tiempo" : !bad && k === "mate" ? "Diste jaque mate" : HOW_LABEL[k]);
  return barList(items.map(([k, n]) => ({ label: lbl(k), value: n, text: n / total < 0.005 ? "<1%" : pct(n / total), cls: bad ? "bad" : "good", tip: `${lbl(k)}: ${nf(n)} de ${nf(total)} ${noun}` })));
}

function mountCharts(st, ctx) {
  const box = $("ch-rating");
  if (box) {
    const series = Object.entries(st.rating).filter(([, p]) => p.length >= 2).sort((a, b) => b[1].length - a[1].length)
      .map(([tc, pts]) => ({ name: tcLabel(tc), color: TC_COLOR[tc] || "var(--series-1)", points: thin(pts).map((p) => ({ x: p.t, y: p.r })) }));
    $("ch-legend").innerHTML = series.length > 1 ? legend(series) : "";
    if (series.length) lineChart(box, series, { height: 240, label: "Evolución del ELO" });
    else box.innerHTML = `<p class="muted">Hacen falta al menos 2 partidas puntuables para ver la evolución.</p>`;
  }
  const acc = $("ch-acc");
  if (acc) {
    // Una partida tras otra (en el eje X el orden, no la fecha): se lee mejor aunque haya días sin jugar.
    const pts = st.accSeries.map((p, i) => ({ x: i, y: p.y, t: p.t, id: p.id, opp: p.opp, result: p.result }));
    const roll = rolling(st.accSeries, 10).map((p, i) => ({ x: i, y: p.y }));
    lineChart(acc, [
      { name: "Partida", color: "var(--spark)", kind: "dots", points: pts },
      { name: "Media", color: "var(--accent)", points: roll },
    ], {
      height: 220, yDomain: [Math.min(40, ...pts.map((p) => p.y)), 100], yFmt: (v) => `${Math.round(v)}%`, label: "Precisión por partida",
      indexX: ["← Más antiguas", "Más recientes →"],
      tip: (x, rows) => {
        const dot = rows.find((r) => r.s.kind === "dots")?.p;
        const avg = rows.find((r) => r.s.kind !== "dots")?.p;
        return `<div class="tip-date">${dot ? fmtDate(dot.t) : ""}</div>
          ${dot ? `<div class="tip-row"><span class="key" style="background:var(--spark)"></span><b>${Math.round(dot.y)}%</b> <span>contra ${esc(dot.opp)} (${dot.result === "win" ? "ganada" : dot.result === "loss" ? "perdida" : "tablas"})</span></div>` : ""}
          ${avg ? `<div class="tip-row"><span class="key" style="background:var(--accent)"></span><b>${Math.round(avg.y)}%</b> <span>media de las últimas 10</span></div>` : ""}`;
      },
      onPick: (p) => { if (p.id) ctx.openGame(p.id); },
    });
  }
}

/** Reduce una serie larga a un punto por día (el último), para que la línea sea legible. */
function thin(pts) {
  if (pts.length < 400) return pts;
  const byDay = new Map();
  for (const p of pts) byDay.set(Math.floor(p.t / 86400000), p);
  return [...byDay.values()];
}
