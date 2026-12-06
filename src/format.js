// Utilidades de presentación en español.

const PIECES_ES = { K: "R", Q: "D", R: "T", B: "A", N: "C" };

/** SAN inglés → notación española (C, A, T, D, R). */
export const toEs = (san) => (san ? san.replace(/[KQRBN]/g, (p) => PIECES_ES[p]) : "");

/** Evaluación (desde las blancas) → texto corto: +1.2, −0.4, M3, −M2. */
export function evalText(e) {
  if (!e) return "";
  if (e.terminal === "mate") return e.cp > 0 ? "1-0" : "0-1";
  if (e.terminal === "draw") return "½-½";
  if (e.mate != null) return (e.mate > 0 ? "M" : "−M") + Math.abs(e.mate);
  const v = e.cp / 100;
  return (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(1).replace(".", ",");
}

export const escapeHtml = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
