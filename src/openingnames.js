// Nombres de aperturas: agrupa las variantes por familia y traduce al español las más comunes.
// (Los nombres del libro vienen de lichess-org/chess-openings, en inglés.)

const ES = {
  "Sicilian Defense": "Defensa siciliana",
  "Ruy Lopez": "Apertura española",
  "French Defense": "Defensa francesa",
  "Queen's Gambit": "Gambito de dama",
  "Italian Game": "Apertura italiana",
  "English Opening": "Apertura inglesa",
  "King's Gambit": "Gambito de rey",
  "King's Indian Defense": "Defensa india de rey",
  "Caro-Kann Defense": "Defensa Caro-Kann",
  "Nimzo-Indian Defense": "Defensa nimzoindia",
  "Queen's Pawn Game": "Juego de peón de dama",
  "Semi-Slav Defense": "Defensa semieslava",
  "Dutch Defense": "Defensa holandesa",
  "Benoni Defense": "Defensa Benoni",
  "Grünfeld Defense": "Defensa Grünfeld",
  "Queen's Indian Defense": "Defensa india de dama",
  "Alekhine Defense": "Defensa Alekhine",
  "Indian Defense": "Defensa india",
  "Scotch Game": "Apertura escocesa",
  "Slav Defense": "Defensa eslava",
  "Petrov's Defense": "Defensa Petrov",
  "Four Knights Game": "Apertura de los cuatro caballos",
  "Three Knights Opening": "Apertura de los tres caballos",
  "Zukertort Opening": "Apertura Zukertort",
  "Scandinavian Defense": "Defensa escandinava",
  "Philidor Defense": "Defensa Philidor",
  "Réti Opening": "Apertura Réti",
  "Nimzowitsch Defense": "Defensa Nimzowitsch",
  "Bishop's Opening": "Apertura de alfil",
  "Vienna Game": "Partida vienesa",
  "Vienna Gambit": "Gambito vienés",
  "Modern Defense": "Defensa moderna",
  "King's Pawn Game": "Juego de peón de rey",
  "King's Pawn Opening": "Apertura de peón de rey",
  "King's Knight Opening": "Apertura de caballo de rey",
  "Catalan Opening": "Apertura catalana",
  "Bird Opening": "Apertura Bird",
  "Pirc Defense": "Defensa Pirc",
  "Tarrasch Defense": "Defensa Tarrasch",
  "Polish Opening": "Apertura polaca",
  "Bogo-Indian Defense": "Defensa bogoindia",
  "Grob Opening": "Apertura Grob",
  "Hungarian Opening": "Apertura húngara",
  "King's Indian Attack": "Ataque indio de rey",
  "Nimzo-Larsen Attack": "Ataque Nimzo-Larsen",
  "Center Game": "Apertura del centro",
  "Blackmar-Diemer Gambit": "Gambito Blackmar-Diemer",
  "Latvian Gambit": "Gambito letón",
  "Ponziani Opening": "Apertura Ponziani",
  "Old Indian Defense": "Defensa india antigua",
  "Trompowsky Attack": "Ataque Trompowsky",
  "Englund Gambit": "Gambito Englund",
  "Benko Gambit": "Gambito Benko",
  "Owen Defense": "Defensa Owen",
  "Torre Attack": "Ataque Torre",
  "Danish Gambit": "Gambito danés",
  "London System": "Sistema Londres",
  "Colle System": "Sistema Colle",
  "Elephant Gambit": "Gambito elefante",
  "Rapport-Jobava System": "Sistema Jobava",
  "Hippopotamus Defense": "Defensa hipopótamo",
  "Bongcloud Attack": "Ataque Bongcloud",
  "Portuguese Opening": "Apertura portuguesa",
  "Mieses Opening": "Apertura Mieses",
  "Van't Kruijs Opening": "Apertura Van't Kruijs",
  "Englund Gambit Complex": "Gambito Englund",
  "Rat Defense": "Defensa de la rata",
  "Borg Defense": "Defensa Borg",
  "St. George Defense": "Defensa San Jorge",
  "Richter-Veresov Attack": "Ataque Richter-Veresov",
};

/** Familia de una apertura a partir del nombre del libro: "C50 Italian Game: Giuoco Piano" → "Italian Game". */
export function openingFamily(name) {
  if (!name) return null;
  return name
    .replace(/^[A-E]\d\d\s+/, "")
    .split(":")[0]
    .replace(/,\s*with .*$/i, "")
    .replace(/\s+(Accepted|Declined|Refused)$/i, "")
    .replace(/\s+Complex$/i, "")
    .trim();
}

/** Nombre en español de una familia (o el original si no hay traducción). */
export const familyEs = (family) => (family ? ES[family] || family : "Sin nombre");

/** Variante (lo que va tras los dos puntos), sin el código ECO. */
export function openingVariation(name) {
  if (!name) return "";
  const parts = name.replace(/^[A-E]\d\d\s+/, "").split(":");
  return parts.slice(1).join(":").trim();
}

export const ecoOf = (name) => name?.match(/^([A-E]\d\d)\b/)?.[1] || null;
