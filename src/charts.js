// Gráficos sencillos en SVG/HTML, sin librerías: líneas con cruceta y aviso flotante,
// barras y barras segmentadas. Los colores salen de variables CSS (panel.css).
import { escapeHtml } from "./format.js";

const NS = "http://www.w3.org/2000/svg";
const el = (tag, attrs = {}, parent = null) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  parent?.append(e);
  return e;
};

/** Marcas «redondas» para un eje: ~n divisiones limpias entre min y max. */
export function niceTicks(min, max, n = 4) {
  if (min === max) { min -= 1; max += 1; }
  const span = max - min;
  const raw = span / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => span / s <= n) || 10 * mag;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v * 1000) / 1000);
  return ticks;
}

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export const fmtDate = (t) => {
  const d = new Date(t);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

function timeTicks(t0, t1, n) {
  const span = t1 - t0;
  const DAY = 86400000;
  const out = [];
  if (span <= 0) return [t0];
  if (span < 75 * DAY) {
    const step = Math.max(1, Math.round(span / DAY / n)) * DAY;
    const s = new Date(t0); s.setHours(0, 0, 0, 0);
    for (let t = s.getTime() + DAY; t < t1; t += step) out.push({ t, label: `${new Date(t).getDate()} ${MONTHS[new Date(t).getMonth()]}` });
    return out;
  }
  const months = span / (30.4 * DAY);
  const every = [1, 2, 3, 6, 12, 24, 36].find((m) => months / m <= n) || 48;
  const d = new Date(t0); d.setDate(1); d.setHours(0, 0, 0, 0); d.setMonth(d.getMonth() + 1);
  while (d.getMonth() % every !== 0 && every <= 12) d.setMonth(d.getMonth() + 1);
  for (; d.getTime() < t1; d.setMonth(d.getMonth() + every)) {
    const m = d.getMonth();
    out.push({ t: d.getTime(), label: m === 0 || every >= 12 ? String(d.getFullYear()) : MONTHS[m] });
  }
  return out;
}

/**
 * Gráfico de líneas en el tiempo.
 * series: [{ name, color, points: [{ x, y, ...extra }], kind: "line" | "dots", width }]
 * opts: { height, yFmt, yDomain: [min,max], tip(x, rows) → html, onPick(point) }
 */
export function lineChart(container, series, opts = {}) {
  container.innerHTML = "";
  container.classList.add("chart");
  const all = series.flatMap((s) => s.points);
  if (!all.length) { container.innerHTML = `<p class="empty-chart">Sin datos en este periodo.</p>`; return; }
  const W = Math.max(260, container.clientWidth || 600);
  const H = opts.height || 220;
  const multi = series.filter((s) => s.kind !== "dots").length > 1;
  const yFmt = opts.yFmt || ((v) => String(Math.round(v)));
  let [y0, y1] = opts.yDomain || [Math.min(...all.map((p) => p.y)), Math.max(...all.map((p) => p.y))];
  if (!opts.yDomain) { const pad = (y1 - y0) * 0.08 || 10; y0 -= pad; y1 += pad; }
  const ticks = niceTicks(y0, y1, H < 180 ? 3 : 4);
  y0 = Math.min(y0, ticks[0]); y1 = Math.max(y1, ticks.at(-1));
  const longest = Math.max(...ticks.map((t) => yFmt(t).length));
  const M = { l: 10 + longest * 7, r: multi ? 64 : 22, t: 12, b: 26 };
  let x0 = Math.min(...all.map((p) => p.x)), x1 = Math.max(...all.map((p) => p.x));
  if (x0 === x1) { const pad = opts.indexX ? 1 : 86400000; x0 -= pad; x1 += pad; }
  const X = (x) => M.l + ((x - x0) / (x1 - x0)) * (W - M.l - M.r);
  const Y = (y) => M.t + (1 - (y - y0) / (y1 - y0)) * (H - M.t - M.b);

  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", "aria-label": opts.label || "Gráfico" }, container);
  const grid = el("g", { class: "grid" }, svg);
  for (const t of ticks) {
    el("line", { x1: M.l, x2: W - M.r, y1: Y(t), y2: Y(t) }, grid);
    const tx = el("text", { x: M.l - 8, y: Y(t) + 4, "text-anchor": "end", class: "tick" }, grid);
    tx.textContent = yFmt(t);
  }
  if (opts.indexX) {
    // Eje de partidas (una tras otra): solo se indica el sentido.
    const a = el("text", { x: M.l, y: H - 6, "text-anchor": "start", class: "tick" }, grid);
    a.textContent = opts.indexX[0];
    const b = el("text", { x: W - M.r, y: H - 6, "text-anchor": "end", class: "tick" }, grid);
    b.textContent = opts.indexX[1];
  } else {
    for (const t of timeTicks(x0, x1, Math.max(2, Math.floor((W - M.l - M.r) / 90)))) {
      const tx = el("text", { x: X(t.t), y: H - 6, "text-anchor": "middle", class: "tick" }, grid);
      tx.textContent = t.label;
    }
  }

  for (const s of series) {
    const pts = [...s.points].sort((a, b) => a.x - b.x);
    if (s.kind === "dots") {
      const g = el("g", { class: "dots" }, svg);
      for (const p of pts) el("circle", { cx: X(p.x), cy: Y(p.y), r: s.r || 3.5, fill: s.color, class: "dot" }, g);
      continue;
    }
    const d = pts.map((p, i) => `${i ? "L" : "M"}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join("");
    el("path", { d, fill: "none", stroke: s.color, "stroke-width": s.width || 2, "stroke-linejoin": "round", "stroke-linecap": "round" }, svg);
    const last = pts.at(-1);
    el("circle", { cx: X(last.x), cy: Y(last.y), r: 4.5, fill: s.color, class: "end-dot" }, svg);
    if (multi) {
      const tx = el("text", { x: X(last.x) + 9, y: Y(last.y) + 4, class: "end-label" }, svg);
      tx.textContent = yFmt(last.y);
    }
  }

  // Cruceta y aviso.
  const cross = el("line", { y1: M.t, y2: H - M.b, class: "crosshair", visibility: "hidden" }, svg);
  const marks = el("g", {}, svg);
  const tip = document.createElement("div");
  tip.className = "chart-tip";
  tip.hidden = true;
  container.append(tip);
  const xs = [...new Set(all.map((p) => p.x))].sort((a, b) => a - b);
  const hit = el("rect", { x: M.l, y: 0, width: Math.max(1, W - M.l - M.r), height: H, fill: "transparent", class: "hit" }, svg);
  let current = null;
  const show = (clientX) => {
    const r = svg.getBoundingClientRect();
    const px = ((clientX - r.left) / r.width) * W;
    const xv = x0 + ((px - M.l) / (W - M.l - M.r)) * (x1 - x0);
    let best = xs[0];
    for (const x of xs) if (Math.abs(x - xv) < Math.abs(best - xv)) best = x;
    const rows = series.map((s) => {
      let p = null;
      for (const q of s.points) if (!p || Math.abs(q.x - best) < Math.abs(p.x - best)) p = q;
      return p ? { s, p } : null;
    }).filter(Boolean);
    current = rows.find((r) => r.s.kind === "dots" && r.p.x === best)?.p || rows[0]?.p;
    cross.setAttribute("x1", X(best)); cross.setAttribute("x2", X(best));
    cross.setAttribute("visibility", "visible");
    marks.innerHTML = "";
    for (const { s, p } of rows) el("circle", { cx: X(p.x), cy: Y(p.y), r: 5, fill: s.color, class: "hover-dot" }, marks);
    tip.innerHTML = opts.tip ? opts.tip(best, rows) : `<div class="tip-date">${fmtDate(best)}</div>` + rows.map(({ s, p }) =>
      `<div class="tip-row"><span class="key" style="background:${s.color}"></span><b>${escapeHtml(yFmt(p.y))}</b> <span>${escapeHtml(s.name)}</span></div>`).join("");
    tip.hidden = false;
    const cx = (X(best) / W) * r.width;
    const tw = tip.offsetWidth;
    tip.style.left = `${Math.max(0, Math.min(r.width - tw, cx + 12 > r.width - tw ? cx - tw - 12 : cx + 12))}px`;
    tip.style.top = `${M.t}px`;
    hit.style.cursor = opts.onPick && current?.id ? "pointer" : "default";
  };
  const hide = () => { cross.setAttribute("visibility", "hidden"); marks.innerHTML = ""; tip.hidden = true; };
  hit.addEventListener("pointermove", (e) => show(e.clientX));
  hit.addEventListener("pointerleave", hide);
  if (opts.onPick) hit.addEventListener("click", (e) => { show(e.clientX); if (current) opts.onPick(current); });
}

/** Leyenda HTML (marca de línea o cuadrado + nombre). */
export const legend = (items, kind = "line") => `<div class="legend">${items.map((i) =>
  `<span class="lg"><span class="lg-key ${kind}" style="background:${i.color}"></span>${escapeHtml(i.name)}</span>`).join("")}</div>`;

/**
 * Barra segmentada de resultados (victorias / tablas / derrotas).
 * Muestra el porcentaje dentro del bloque solo si cabe.
 */
export function wdlBar({ w, d, l, n }, { tall = true } = {}) {
  if (!n) return `<div class="seg empty"></div>`;
  const parts = [["win", w, "Victorias"], ["draw", d, "Tablas"], ["loss", l, "Derrotas"]].filter((p) => p[1] > 0);
  return `<div class="seg ${tall ? "tall" : "thin"}" role="img" aria-label="${parts.map((p) => `${p[2]}: ${p[1]}`).join(", ")}">${parts.map(([k, v, name]) => {
    const share = v / n;
    const lbl = tall && share >= 0.12 ? `<span>${Math.round(share * 100)}%</span>` : "";
    return `<div class="seg-part ${k}" style="flex:${v}" data-tip="${name}: ${v} (${Math.round(share * 100)}%)" tabindex="0">${lbl}</div>`;
  }).join("")}</div>`;
}

/** Lista de barras horizontales. items: [{ label, value, text, tip, cls }] */
export function barList(items, { max = null, unit = "" } = {}) {
  const m = max ?? Math.max(...items.map((i) => i.value), 0.0001);
  return `<div class="bars">${items.map((i) => `
    <div class="bar-row" data-tip="${escapeHtml(i.tip || `${i.label}: ${i.text}`)}" tabindex="0">
      <div class="bar-label">${escapeHtml(i.label)}</div>
      <div class="bar-track"><div class="bar-fill ${i.cls || ""}" style="width:${Math.max(0, Math.min(100, (i.value / m) * 100))}%"></div></div>
      <div class="bar-val">${escapeHtml(i.text ?? `${i.value}${unit}`)}</div>
    </div>`).join("")}</div>`;
}

/** Mini gráfico de tendencia (sin ejes) para las tarjetas de cifras. */
export function sparkline(values, { w = 120, h = 32, color = "var(--accent)" } = {}) {
  if (values.length < 2) return "";
  const lo = Math.min(...values), hi = Math.max(...values);
  const span = hi - lo || 1;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * (w - 6) + 3).toFixed(1)},${(h - 3 - ((v - lo) / span) * (h - 6)).toFixed(1)}`);
  const [lx, ly] = pts.at(-1).split(",");
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">
    <polyline points="${pts.join(" ")}" fill="none" stroke="var(--spark)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${lx}" cy="${ly}" r="3.5" fill="${color}"/></svg>`;
}

/** Aviso flotante para cualquier elemento con data-tip (ratón y teclado). */
export function installTips(root = document) {
  const tip = document.createElement("div");
  tip.className = "float-tip";
  tip.hidden = true;
  document.body.append(tip);
  const show = (t) => {
    tip.textContent = t.dataset.tip;
    tip.hidden = false;
    const r = t.getBoundingClientRect();
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let x = r.left + r.width / 2 - tw / 2;
    x = Math.max(8, Math.min(innerWidth - tw - 8, x));
    let y = r.top - th - 8;
    if (y < 8) y = r.bottom + 8;
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  };
  const hide = () => { tip.hidden = true; };
  root.addEventListener("pointerover", (e) => { const t = e.target.closest?.("[data-tip]"); t ? show(t) : hide(); });
  document.documentElement.addEventListener("pointerleave", hide);
  root.addEventListener("focusin", (e) => { const t = e.target.closest?.("[data-tip]"); t ? show(t) : hide(); });
  root.addEventListener("focusout", hide);
  addEventListener("scroll", hide, { passive: true });
}
