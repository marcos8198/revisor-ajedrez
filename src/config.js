// Ajustes generales. Los umbrales están en puntos de "probabilidad de ganar" (0–100)
// que pierde quien mueve.
export const CONFIG = {
  depth: 16,
  multipv: 2,          // 2 líneas: permite detectar "gran jugada" (la única buena)
  cacheVersion: 3,     // cambiar para invalidar análisis guardados
  thresholds: {
    excellent: 2,   // pierde menos de 2 → excelente
    good: 5,        // menos de 5 → buena
    inaccuracy: 10, // menos de 10 → imprecisión
    mistake: 20,    // menos de 20 → error; 20 o más → error grave
  },
  great: { gap: 20, maxWin: 92, minWin: 8 },   // la 2.ª mejor pierde ≥20 puntos de probabilidad
  brilliant: { maxWinBefore: 90, minWinAfter: 45, minSacrifice: 2 },
};

// Categorías de jugada: etiqueta, color y símbolo del icono.
export const CATEGORIES = {
  brilliant:  { label: "Brillante",            plural: "Brillantes",             color: "#1aa89f", glyph: "!!", phrase: "es brillante" },
  great:      { label: "Gran jugada",          plural: "Grandes jugadas",        color: "#5a88d1", glyph: "!",  phrase: "es una gran jugada" },
  book:       { label: "Libro",                plural: "Libro",                  color: "#a58a6b", glyph: "book", phrase: "es una jugada de libro" },
  best:       { label: "Mejor",                plural: "Mejores",                color: "#6aa84f", glyph: "★",  phrase: "es la mejor jugada" },
  excellent:  { label: "Excelente",            plural: "Excelentes",             color: "#86b65b", glyph: "✓",  phrase: "es excelente" },
  good:       { label: "Buena",                plural: "Buenas",                 color: "#9bb58c", glyph: "✓",  phrase: "es una buena jugada" },
  forced:     { label: "Forzada",              plural: "Forzadas",               color: "#9e9b93", glyph: "□",  phrase: "es forzada" },
  inaccuracy: { label: "Imprecisión",          plural: "Imprecisiones",          color: "#e2b33c", glyph: "?!", phrase: "es una imprecisión" },
  mistake:    { label: "Error",                plural: "Errores",                color: "#e8883a", glyph: "?",  phrase: "es un error" },
  miss:       { label: "Oportunidad perdida",  plural: "Oportunidades perdidas", color: "#e0685c", glyph: "✕",  phrase: "es una oportunidad perdida" },
  blunder:    { label: "Error grave",          plural: "Errores graves",         color: "#d9493e", glyph: "??", phrase: "es un error grave" },
};
// Orden del resumen (las forzadas no se cuentan).
export const CATEGORY_ORDER = ["brilliant", "great", "book", "best", "excellent", "good", "inaccuracy", "mistake", "miss", "blunder"];
export const BAD = ["inaccuracy", "mistake", "miss", "blunder"];
export const KEY = ["brilliant", "great", "mistake", "miss", "blunder"];
