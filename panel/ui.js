// Utilidades de presentación del panel.
import { escapeHtml } from "../src/format.js";
import { CATEGORIES } from "../src/config.js";
import { TIME_CLASSES } from "../src/stats.js";
import { familyEs } from "../src/openingnames.js";
import { ico } from "./icons.js";

export const $ = (id) => document.getElementById(id);
export const esc = escapeHtml;
export const nf = (n) => (n == null ? "—" : Number(n).toLocaleString("es-ES"));
/** Proporción (0–1) → "45%". */
export const pct = (x) => (x == null || Number.isNaN(x) ? "—" : `${Math.round(x * 100)}%`);
/** Valor 0–100 → "45%". */
export const pc = (v) => (v == null || Number.isNaN(v) ? "—" : `${Math.round(v)}%`);
export const dec = (x, d = 1) => (x == null ? "—" : x.toFixed(d).replace(".", ","));
export const plural = (n, one, many) => `${nf(n)} ${n === 1 ? one : many}`;
export const tcLabel = (tc) => TIME_CLASSES[tc] || (tc ? tc[0].toUpperCase() + tc.slice(1) : "—");

export function ago(t) {
  if (!t) return "nunca";
  const s = (Date.now() - t) / 1000;
  if (s < 60) return "hace un momento";
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
  const d = Math.round(s / 86400);
  return d === 1 ? "ayer" : `hace ${d} días`;
}

export function shortDate(t) {
  const d = new Date(t);
  const now = new Date();
  return d.toLocaleDateString("es-ES", d.getFullYear() === now.getFullYear()
    ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
}

export function duration(sec) {
  if (sec == null || !isFinite(sec)) return "";
  if (sec < 60) return "menos de un minuto";
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

/** Categoría de color para una precisión (0–100). */
export function accCat(acc) {
  if (acc == null) return null;
  if (acc >= 90) return "best";
  if (acc >= 80) return "good";
  if (acc >= 65) return "inaccuracy";
  return "mistake";
}
export function accChip(acc) {
  const c = accCat(acc);
  if (!c) return `<span class="acc-chip none" data-tip="Aún sin analizar">—</span>`;
  return `<span class="acc-chip" style="--c:${CATEGORIES[c].color}" data-tip="Tu precisión en esta partida">${Math.round(acc)}%</span>`;
}

export const RESULT = {
  win: { short: "G", label: "Ganada" },
  loss: { short: "P", label: "Perdida" },
  draw: { short: "T", label: "Tablas" },
};

/** Fila de partida. */
export function gameRow(g, a) {
  return `<li class="grow" data-id="${esc(g.id)}" tabindex="0" role="button" aria-label="Revisar la partida contra ${esc(g.oppName)}">
    <span class="res ${g.result}" title="${RESULT[g.result].label}">${RESULT[g.result].short}</span>
    <span class="swatch ${g.color}" title="Jugabas con ${g.color === "w" ? "blancas" : "negras"}"></span>
    <div class="grow-main">
      <div class="grow-opp">${esc(g.oppName)} <span class="muted">${g.oppRating ?? ""}</span></div>
      <div class="grow-meta">${esc(g.family ? familyEs(g.family) : "Apertura sin nombre")}</div>
    </div>
    <div class="grow-side">
      <div class="grow-tc">${esc(tcLabel(g.timeClass))}</div>
      <div class="grow-date">${shortDate(g.end)}</div>
    </div>
    ${accChip(a && !a.failed ? a.acc : null)}
    <span class="go">${ico("arrow")}</span>
  </li>`;
}

export function toast(text, ms = 3200) {
  const t = $("toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, ms);
}

/** Control segmentado. options: [[valor, texto]] */
export const seg = (name, options, value) => `<div class="segctl" role="radiogroup" data-name="${name}">${options.map(([v, t]) =>
  `<button type="button" role="radio" aria-checked="${String(v) === String(value)}" class="${String(v) === String(value) ? "on" : ""}" data-v="${esc(v)}">${esc(t)}</button>`).join("")}</div>`;

export const emptyState = (icon, title, text, action = "") => `<div class="empty">
  <div class="empty-ico">${ico(icon)}</div><h3>${title}</h3><p>${text}</p>${action}</div>`;
