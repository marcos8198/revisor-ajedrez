// Base de datos del historial (IndexedDB): partidas importadas, resúmenes de análisis,
// ejercicios y datos sueltos (meta). Funciona igual en la app (PWA) y en la extensión.
//
// Almacenes:
//   games     { id, user, url, pgn, end, timeClass, color, result, how, myRating, oppName, oppRating, opening, ... }
//   analyses  { id, user, v, depth, at, acc, phases, cats, themes, time, ... }   (ver insights.js)
//   puzzles   { id, user, source, topics, fen, solution, ... , srs }              (ver training.js)
//   meta      clave → valor (ajustes, sincronización, registro de entrenamiento)

const DB_NAME = "revisor-historial";
const VERSION = 1;
const STORES = ["games", "analyses", "puzzles", "meta"];

let dbp = null;
function db() {
  return (dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains("games")) d.createObjectStore("games", { keyPath: "id" }).createIndex("user", "user");
      if (!d.objectStoreNames.contains("analyses")) d.createObjectStore("analyses", { keyPath: "id" }).createIndex("user", "user");
      if (!d.objectStoreNames.contains("puzzles")) d.createObjectStore("puzzles", { keyPath: "id" }).createIndex("user", "user");
      if (!d.objectStoreNames.contains("meta")) d.createObjectStore("meta");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("La base de datos está bloqueada por otra pestaña."));
  }));
}

const done = (r) => new Promise((resolve, reject) => {
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});

async function tx(stores, mode, fn) {
  const t = (await db()).transaction(stores, mode);
  const out = fn(t);
  await new Promise((resolve, reject) => {
    t.oncomplete = resolve;
    t.onerror = t.onabort = () => reject(t.error || new Error("Error de la base de datos"));
  });
  return out;
}

/** Todos los registros de un almacén (opcionalmente solo los de un usuario). */
export async function getAll(store, user = null) {
  let p;
  await tx([store], "readonly", (t) => {
    const s = t.objectStore(store);
    p = done(user == null ? s.getAll() : s.index("user").getAll(user));
  });
  return p;
}

export async function get(store, key) {
  let p;
  await tx([store], "readonly", (t) => { p = done(t.objectStore(store).get(key)); });
  return (await p) ?? null;
}

/** Guarda uno o varios registros en una sola transacción. */
export async function put(store, values) {
  const list = [].concat(values);
  if (!list.length) return;
  await tx([store], "readwrite", (t) => {
    const s = t.objectStore(store);
    for (const v of list) s.put(v);
  });
}

export async function del(store, keys) {
  await tx([store], "readwrite", (t) => {
    const s = t.objectStore(store);
    for (const k of [].concat(keys)) s.delete(k);
  });
}

/** Claves de un almacén (sin cargar los registros). */
export async function keys(store) {
  let p;
  await tx([store], "readonly", (t) => { p = done(t.objectStore(store).getAllKeys()); });
  return p;
}

// ---------- meta ----------
export async function getMeta(key, fallback = null) {
  let p;
  await tx(["meta"], "readonly", (t) => { p = done(t.objectStore("meta").get(key)); });
  const v = await p;
  return v === undefined ? fallback : v;
}

export async function setMeta(key, value) {
  await tx(["meta"], "readwrite", (t) => { t.objectStore("meta").put(value, key); });
}

// ---------- Copia de seguridad ----------
/** Exporta toda la base de datos a un objeto JSON. */
export async function exportAll() {
  const out = { app: "revisor-ajedrez", version: VERSION, exportedAt: new Date().toISOString(), stores: {} };
  for (const s of ["games", "analyses", "puzzles"]) out.stores[s] = await getAll(s);
  const meta = {};
  await tx(["meta"], "readonly", (t) => {
    t.objectStore("meta").openCursor().onsuccess = (e) => {
      const c = e.target.result;
      if (c) { meta[c.key] = c.value; c.continue(); }
    };
  });
  out.stores.meta = meta;
  return out;
}

/** Importa una copia hecha con exportAll() (se combina con lo que ya hay). */
export async function importAll(data) {
  if (data?.app !== "revisor-ajedrez" || !data.stores) throw new Error("Ese archivo no es una copia del Revisor de ajedrez.");
  let n = 0;
  for (const s of ["games", "analyses", "puzzles"]) {
    const list = Array.isArray(data.stores[s]) ? data.stores[s].filter((x) => x && x.id != null) : [];
    await put(s, list);
    n += list.length;
  }
  for (const [k, v] of Object.entries(data.stores.meta || {})) await setMeta(k, v);
  return n;
}

/** Borra todos los datos de un usuario (partidas, análisis y ejercicios propios). */
export async function clearUser(user) {
  for (const s of ["games", "analyses", "puzzles"]) {
    const list = await getAll(s, user);
    if (list.length) await del(s, list.map((x) => x.id));
  }
}

export { STORES };
