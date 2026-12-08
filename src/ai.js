// IA integrada de Chrome (Gemini Nano, Prompt API). Gratis, local y sin clave.
// Solo se usa para REDACTAR con naturalidad los hechos que ya ha calculado el motor.

const LANG = {
  expectedInputs: [{ type: "text", languages: ["es"] }],
  expectedOutputs: [{ type: "text", languages: ["es"] }],
};

const SYSTEM = `Eres un entrenador de ajedrez amable y claro. Escribes en español para un jugador aficionado.
Reglas:
- Responde en 2 o 3 frases cortas, sin listas ni títulos.
- Usa SOLO los hechos que te doy. No inventes jugadas, piezas, casillas ni variantes.
- Usa la notación española tal como aparece en los hechos (C, A, T, D, R).
- Explica la idea (por qué es buena o mala y qué había que hacer), no repitas números de evaluación.
- Háblale al jugador de tú. Respeta SIEMPRE quién hizo la jugada: si es "Tu jugada", habla de lo que él hizo;
  si es "Jugada de tu rival", habla de "tu rival" en tercera persona. No mezcles las dos personas.`;

export async function aiAvailability() {
  if (!("LanguageModel" in self)) return "unavailable";
  try { return await LanguageModel.availability(LANG); }
  catch {
    try { return await LanguageModel.availability(); } catch { return "unavailable"; }
  }
}

let base = null;

async function getSession(onProgress) {
  if (base) return base;
  const opts = {
    ...LANG,
    initialPrompts: [{ role: "system", content: SYSTEM }],
    monitor(m) { m.addEventListener("downloadprogress", (e) => onProgress?.(e.loaded)); },
  };
  try { base = await LanguageModel.create(opts); }
  catch {
    // Versiones antiguas sin opciones de idioma.
    const { expectedInputs, expectedOutputs, ...rest } = opts;
    base = await LanguageModel.create(rest);
  }
  return base;
}

/**
 * Redacta el resumen de entrenador de toda la partida a partir de los hechos del informe.
 */
export async function summarizeGameWithAI(facts, onText, onProgress) {
  const s = await getSession(onProgress);
  let session = s;
  try { session = await s.clone(); } catch { /* sin clone */ }
  const prompt = `Hechos de la partida calculados por Stockfish (el jugador es "tú"):
${facts.map((f) => "- " + f).join("\n")}
Escribe un resumen de entrenador en 4 o 5 frases: cómo fue la partida, lo mejor que hizo,
su principal fallo y el consejo más importante para la próxima. Sin listas ni títulos.`;
  let text = "";
  try {
    for await (const chunk of session.promptStreaming(prompt)) {
      text = chunk.startsWith(text) ? chunk : text + chunk;
      onText(text);
    }
  } finally {
    if (session !== s) session.destroy?.();
  }
  return text;
}

/**
 * Redacta una explicación. `onText` recibe el texto acumulado mientras se genera.
 * `onProgress` recibe el progreso (0–1) si hay que descargar el modelo.
 */
export async function explainWithAI({ moveText, who, label, facts, bestLine }, onText, onProgress) {
  const s = await getSession(onProgress);
  let session = s;
  try { session = await s.clone(); } catch { /* sin clone: usamos la sesión base */ }
  const prompt = `${who ? `Quién la hizo: ${who}.\n` : ""}Jugada: ${moveText} (${label}).
Hechos calculados por Stockfish:
${facts.map((f) => "- " + f).join("\n")}
${bestLine ? `Mejor línea según Stockfish: ${bestLine}` : ""}
Explícale al jugador esta jugada.`;
  let text = "";
  try {
    for await (const chunk of session.promptStreaming(prompt)) {
      // Algunas versiones envían el texto completo y otras solo lo nuevo.
      text = chunk.startsWith(text) ? chunk : text + chunk;
      onText(text);
    }
  } finally {
    if (session !== s) session.destroy?.();
  }
  return text;
}

/**
 * Responde a una pregunta del jugador usando SOLO los hechos ya calculados (líneas de Stockfish).
 */
export async function answerWithAI(question, facts, onText, onProgress) {
  const s = await getSession(onProgress);
  let session = s;
  try { session = await s.clone(); } catch { /* sin clone */ }
  const prompt = `Pregunta del jugador: «${question}»
Hechos calculados por Stockfish (líneas de jugadas y material):
${facts.map((f) => "- " + f).join("\n")}
Responde a su pregunta en 3 o 4 frases claras, explicando la idea de la línea (por qué se gana o se pierde material).`;
  let text = "";
  try {
    for await (const chunk of session.promptStreaming(prompt)) {
      text = chunk.startsWith(text) ? chunk : text + chunk;
      onText(text);
    }
  } finally {
    if (session !== s) session.destroy?.();
  }
  return text;
}
