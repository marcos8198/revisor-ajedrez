// Almacenamiento: chrome.storage.local en la extensión; IndexedDB en la app (PWA).

const MAX_GAMES = 40;
export const isExtension = !!globalThis.chrome?.storage?.local;

// ---------- Almacén clave-valor con la misma forma que chrome.storage.local ----------
const idb = (() => {
  let dbp = null;
  const db = () => (dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("revisor-ajedrez", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("kv");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
  const run = async (mode, fn) => {
    const tx = (await db()).transaction("kv", mode);
    const out = fn(tx.objectStore("kv"));
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error); });
    return out;
  };
  const req = (r) => new Promise((resolve) => { r.onsuccess = () => resolve(r.result); });
  return {
    /** get("k") → { k: valor } · get(null) → todo */
    async get(key) {
      if (key == null) {
        const out = {};
        await run("readonly", (s) => {
          s.openCursor().onsuccess = (e) => {
            const c = e.target.result;
            if (c) { out[c.key] = c.value; c.continue(); }
          };
        });
        return out;
      }
      let p;
      await run("readonly", (s) => { p = req(s.get(key)); });
      const v = await p;
      return v === undefined ? {} : { [key]: v };
    },
    set: (obj) => run("readwrite", (s) => { for (const [k, v] of Object.entries(obj)) s.put(v, k); }),
    remove: (keys) => run("readwrite", (s) => { for (const k of [].concat(keys)) s.delete(k); }),
  };
})();

const kv = isExtension ? chrome.storage.local : idb;

export async function getUser() {
  return (await kv.get("user")).user || "";
}

export async function setUser(user) {
  await kv.set({ user: user.trim() });
}

/** Guarda una partida para abrirla en la página de revisión. */
export async function saveGame(game) {
  const { games = {} } = await kv.get("games");
  games[game.id] = { ...game, savedAt: Date.now() };
  const ids = Object.keys(games).sort((a, b) => games[b].savedAt - games[a].savedAt);
  for (const id of ids.slice(MAX_GAMES)) delete games[id];
  await kv.set({ games });
}

export async function loadGame(id) {
  const { games = {} } = await kv.get("games");
  return games[id] || null;
}

// ---------- Caché de análisis ----------
const MAX_ANALYSES = 40;

export async function loadAnalysis(key) {
  const k = "analysis:" + key;
  return (await kv.get(k))[k] || null;
}

export async function saveAnalysis(key, evals) {
  await kv.set({ ["analysis:" + key]: { evals, savedAt: Date.now() } });
  // Borra los análisis más antiguos.
  const all = await kv.get(null);
  const keys = Object.keys(all).filter((k) => k.startsWith("analysis:"))
    .sort((a, b) => (all[b].savedAt || 0) - (all[a].savedAt || 0));
  if (keys.length > MAX_ANALYSES) await kv.remove(keys.slice(MAX_ANALYSES));
}

/** Guarda la partida y abre la página de revisión en una pestaña nueva (solo extensión). */
export async function openReview(game) {
  await saveGame(game);
  await chrome.tabs.create({ url: chrome.runtime.getURL(`review/review.html?id=${encodeURIComponent(game.id)}`) });
}
