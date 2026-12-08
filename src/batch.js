// Análisis por lotes del historial: Stockfish analiza en segundo plano las partidas que aún
// no tienen resumen, guarda el resumen (insights.js) y crea ejercicios con tus errores.
import { Engine } from "./engine.js";
import { parseGame, analyzeGame, evaluate } from "./game.js";
import { classifyMoves, winPercent } from "./classify.js";
import { loadOpenings, isBookFen } from "./openings.js";
import { summarizeGame, puzzleCandidates, SUMMARY_VERSION } from "./insights.js";
import { puzzleFromCandidate } from "./training.js";
import { getAll, put, get } from "./db.js";

export const QUALITY = {
  fast: { depth: 10, label: "Rápida", hint: "unos 3 s por partida" },
  normal: { depth: 12, label: "Normal", hint: "unos 6 s por partida" },
  precise: { depth: 14, label: "Precisa", hint: "unos 15 s por partida" },
};

/** Guarda el resumen y los ejercicios de una partida ya analizada (lo usa también la página de revisión). */
export async function storeAnalysis(rec, game, evals, results, depth, engine = null) {
  const summary = summarizeGame(game, evals, results, rec.color);
  await put("analyses", { id: rec.id, user: rec.user, v: SUMMARY_VERSION, depth, at: Date.now(), end: rec.end, ...summary });
  const cands = puzzleCandidates(game, evals, results, rec.color);
  const puzzles = [];
  for (const c of cands) {
    const id = `own:${rec.id}:${c.ply}`;
    const old = await get("puzzles", id);
    if (old) continue; // conserva el progreso de repaso
    let unique = true;
    if (engine && c.kind === "error") {
      // ¿Hay una sola jugada buena? Si la segunda es casi igual, se aceptarán ambas al resolver.
      try {
        const e = await evaluate(engine, c.fen, { depth: Math.min(depth, 12), multipv: 2 });
        if (e.second) {
          const sign = game.moves[c.ply].color === "w" ? 1 : -1;
          unique = winPercent(sign * e.cp) - winPercent(sign * e.second.cp) >= 10;
        }
      } catch { /* sin comprobación */ }
    }
    puzzles.push(puzzleFromCandidate(c, rec, unique));
  }
  await put("puzzles", puzzles);
  return summary;
}

export class BatchAnalyzer {
  constructor(onUpdate) {
    this.onUpdate = onUpdate;
    this.engine = null;
    this.running = false;
    this.token = 0;
    this.status = { running: false, done: 0, total: 0, current: null, perGame: null, error: null, processed: 0 };
  }

  #emit(patch) {
    Object.assign(this.status, patch);
    this.onUpdate?.({ ...this.status });
  }

  /** Partidas de `user` pendientes de analizar entre las `limit` más recientes. */
  static async pending(user, limit) {
    const [games, analyses] = await Promise.all([getAll("games", user), getAll("analyses", user)]);
    const ok = new Set(analyses.filter((a) => a.v === SUMMARY_VERSION || a.failed).map((a) => a.id));
    const recent = games.sort((a, b) => b.end - a.end).slice(0, limit === "all" ? games.length : limit);
    return { todo: recent.filter((g) => !ok.has(g.id)), scope: recent.length };
  }

  async start(user, { limit = 100, quality = "normal" } = {}) {
    if (this.running) return;
    const depth = (QUALITY[quality] || QUALITY.normal).depth;
    const token = ++this.token;
    this.running = true;
    await loadOpenings();
    const { todo, scope } = await BatchAnalyzer.pending(user, limit);
    this.#emit({ running: true, done: scope - todo.length, total: scope, current: null, error: null, processed: 0 });
    if (!todo.length) { this.running = false; this.#emit({ running: false }); return; }
    this.engine ??= new Engine();
    let times = [];
    for (const rec of todo) {
      if (token !== this.token) break;
      this.#emit({ current: { id: rec.id, opp: rec.oppName, end: rec.end } });
      const t0 = performance.now();
      try {
        const game = parseGame(rec.pgn);
        const evals = await analyzeGame(game, this.engine, { depth, multipv: 1, isCancelled: () => token !== this.token });
        if (!evals) break; // en pausa
        const results = classifyMoves(game, evals, isBookFen);
        await storeAnalysis(rec, game, evals, results, depth, this.engine);
      } catch (e) {
        console.warn("No se pudo analizar la partida", rec.id, e);
        await put("analyses", { id: rec.id, user: rec.user, v: SUMMARY_VERSION, failed: true, at: Date.now(), end: rec.end });
      }
      if (token !== this.token) break;
      times.push((performance.now() - t0) / 1000);
      times = times.slice(-8);
      this.#emit({ done: this.status.done + 1, processed: this.status.processed + 1, perGame: times.reduce((a, b) => a + b, 0) / times.length });
    }
    if (token === this.token) {
      this.running = false;
      this.#emit({ running: false, current: null });
    }
  }

  pause() {
    if (!this.running) return;
    this.token++;
    this.running = false;
    // El motor puede seguir con la posición en curso: lo cerramos para liberar el procesador.
    this.engine?.stop();
    this.engine = null;
    this.#emit({ running: false, current: null });
  }
}
