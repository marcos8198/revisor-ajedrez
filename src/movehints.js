// Puntos de jugadas posibles al coger una pieza (como en chess.com):
// un punto en las casillas vacías, un aro en las capturas y la casilla
// de la pieza resaltada.
import { INPUT_EVENT_TYPE } from "../lib/cm-chessboard/src/Chessboard.js";
import { Chess } from "../lib/chess.js/chess.js";

export const HINT_MARKERS = {
  sel: { class: "mk-sel", slice: "markerSquare" },
  dot: { class: "mk-dot", slice: "markerDot", position: "above" },
  cap: { class: "mk-cap", slice: "markerCircle", position: "above" },
};

export function clearMoveHints(board) {
  if (!board?.removeMarkers) return;
  for (const t of Object.values(HINT_MARKERS)) board.removeMarkers(t);
}

function showMoveHints(board, fen, square) {
  clearMoveHints(board);
  let moves = [];
  try { moves = new Chess(fen).moves({ square, verbose: true }); } catch { return; }
  if (!moves.length) return;
  board.addMarker(HINT_MARKERS.sel, square);
  const seen = new Set();
  for (const m of moves) {
    if (seen.has(m.to)) continue; // las coronaciones repiten casilla
    seen.add(m.to);
    board.addMarker(m.captured ? HINT_MARKERS.cap : HINT_MARKERS.dot, m.to);
  }
}

/**
 * Envuelve un manejador de enableMoveInput para que muestre los puntos.
 * getFen() devuelve la posición en la que se está moviendo.
 */
export function withMoveHints(handler, getFen) {
  return (event) => {
    const board = event.chessboard;
    if (event.type === INPUT_EVENT_TYPE.moveInputStarted) {
      const ok = handler(event);
      if (ok) showMoveHints(board, getFen(), event.squareFrom);
      else clearMoveHints(board);
      return ok;
    }
    if (event.type === INPUT_EVENT_TYPE.validateMoveInput
      || event.type === INPUT_EVENT_TYPE.moveInputCanceled
      || event.type === INPUT_EVENT_TYPE.moveInputFinished) {
      clearMoveHints(board);
    }
    return handler(event);
  };
}
