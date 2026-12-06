// Envoltorio de Stockfish (UCI sobre Web Worker) con cola de peticiones.

const ENGINE_URL = new URL("../lib/stockfish/stockfish-19-lite-single.js", import.meta.url);

export class Engine {
  constructor() {
    this.worker = new Worker(ENGINE_URL);
    this.listeners = new Set();
    this.queue = Promise.resolve();
    this.worker.onmessage = ({ data }) => {
      for (const fn of [...this.listeners]) fn(String(data));
    };
    this.ready = this.#waitFor("uci", "uciok")
      .then(() => this.#waitFor("isready", "readyok"));
  }

  #waitFor(cmd, token) {
    return new Promise((resolve) => {
      const fn = (line) => {
        if (line.startsWith(token)) { this.listeners.delete(fn); resolve(); }
      };
      this.listeners.add(fn);
      this.worker.postMessage(cmd);
    });
  }

  /**
   * Analiza una posición.
   * Devuelve { lines: [{ move, cp, mate, pv }], best } con la puntuación
   * desde el punto de vista del bando que mueve.
   */
  analyze(fen, { depth = 16, multipv = 1 } = {}) {
    const job = this.queue.then(() => this.ready).then(() => new Promise((resolve) => {
      const lines = [];
      const fn = (line) => {
        if (line.startsWith("info") && line.includes(" pv ") && line.includes(" score ")
            && !line.includes("bound")) {
          const idx = Number(line.match(/ multipv (\d+)/)?.[1] ?? 1) - 1;
          const s = line.match(/ score (cp|mate) (-?\d+)/);
          lines[idx] = {
            cp: s[1] === "cp" ? Number(s[2]) : null,
            mate: s[1] === "mate" ? Number(s[2]) : null,
            pv: line.split(" pv ")[1].trim().split(" "),
          };
          lines[idx].move = lines[idx].pv[0];
        } else if (line.startsWith("bestmove")) {
          this.listeners.delete(fn);
          const best = line.split(" ")[1];
          resolve({ lines: lines.filter(Boolean), best: best === "(none)" ? null : best });
        }
      };
      this.listeners.add(fn);
      this.worker.postMessage(`setoption name MultiPV value ${multipv}`);
      this.worker.postMessage(`position fen ${fen}`);
      this.worker.postMessage(`go depth ${depth}`);
    }));
    this.queue = job.catch(() => {});
    return job;
  }

  newGame() {
    this.worker.postMessage("ucinewgame");
  }

  stop() {
    this.worker.terminate();
  }
}
