// Service worker de la app (PWA): guarda la app para que funcione sin conexión.
// Estrategia: responde desde la caché al instante y la actualiza en segundo plano,
// así que una versión nueva se ve la siguiente vez que abres la app.
// Las peticiones a chess.com no pasan por la caché.

const CACHE = "revisor-v6";
const CORE = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./review/review.html",
  "./review/review.css",
  "./review/review.js",
  "./panel/panel.html",
  "./panel/panel.css",
  "./panel/panel.js",
  "./panel/icons.js",
  "./panel/ui.js",
  "./panel/view-stats.js",
  "./panel/view-diagnosis.js",
  "./panel/view-train.js",
  "./src/ai.js",
  "./src/ask.js",
  "./src/batch.js",
  "./src/charts.js",
  "./src/db.js",
  "./src/diagnosis.js",
  "./src/insights.js",
  "./src/openingnames.js",
  "./src/movehints.js",
  "./src/sounds.js",
  "./src/puzzleexplain.js",
  "./src/stats.js",
  "./src/sync.js",
  "./src/training.js",
  "./src/chesscom.js",
  "./src/classify.js",
  "./src/config.js",
  "./src/engine.js",
  "./src/explain.js",
  "./src/format.js",
  "./src/game.js",
  "./src/gamelist.js",
  "./src/material.js",
  "./src/openings.js",
  "./src/report.js",
  "./src/speech.js",
  "./src/store.js",
  "./src/tactics.js",
  "./data/openings.json",
  "./lib/chess.js/chess.js",
  "./lib/stockfish/stockfish-19-lite-single.js",
  "./lib/stockfish/stockfish-19-lite-single.wasm",
  "./lib/cm-chessboard/assets/chessboard.css",
  "./lib/cm-chessboard/assets/extensions/arrows/arrows.css",
  "./lib/cm-chessboard/assets/extensions/arrows/arrows.svg",
  "./lib/cm-chessboard/assets/extensions/markers/markers.css",
  "./lib/cm-chessboard/assets/extensions/markers/markers.svg",
  "./lib/cm-chessboard/assets/pieces/staunty.svg",
  "./lib/cm-chessboard/src/Chessboard.js",
  "./lib/cm-chessboard/src/extensions/arrows/Arrows.js",
  "./lib/cm-chessboard/src/extensions/markers/Markers.js",
  "./lib/cm-chessboard/src/lib/Svg.js",
  "./lib/cm-chessboard/src/lib/Utils.js",
  "./lib/cm-chessboard/src/model/ChessboardState.js",
  "./lib/cm-chessboard/src/model/Extension.js",
  "./lib/cm-chessboard/src/model/Position.js",
  "./lib/cm-chessboard/src/view/ChessboardView.js",
  "./lib/cm-chessboard/src/view/PositionAnimationsQueue.js",
  "./lib/cm-chessboard/src/view/VisualMoveInput.js",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // Las páginas llevan parámetros (?id=…, enlaces compartidos): da igual para la caché.
    const cached = await cache.match(req, { ignoreSearch: req.mode === "navigate" });
    const fresh = fetch(req).then((res) => {
      if (res.ok) cache.put(req.mode === "navigate" ? url.pathname : req, res.clone());
      return res;
    }).catch(() => null);
    if (cached) { e.waitUntil(fresh); return cached; }
    return (await fresh) || new Response("Sin conexión", { status: 503 });
  })());
});
