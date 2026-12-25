/* ==========================================================================
   CineVault — Persistence Layer (localStorage + IndexedDB overflow shield)
   + Smart Non-Destructive Merge Engine
   ========================================================================== */
(function (global) {
  "use strict";

  const LS_KEYS = {
    FILMS: "cinevault_films_v2",
    LINEAGE: "cinevault_jp_lineage_v1",
    SETTINGS: "cinevault_settings_v1",
    SYNC_META: "cinevault_sync_meta_v1",
    STORAGE_MODE: "cinevault_storage_mode_v2"
  };

  const IDB_NAME = "CineVaultDB";
  const IDB_STORE = "kv";
  const IDB_VERSION = 1;

  // Protected personal fields that imports should NOT blindly overwrite
  const USER_PROTECTED_FIELDS = [
    "my_rating", "review", "tags", "movement", "watch_date",
    "location", "rewatch_count", "status"
  ];

  function detectDefaultGitHubConfig() {
    let owner = "zhang-nagato";
    let repo = "personal";
    let subDir = "Film and TV Dashboard";

    try {
      const host = (global.location && global.location.hostname) || "";
      const path = (global.location && global.location.pathname) || "";
      if (host.endsWith(".github.io")) {
        const hostOwner = host.slice(0, -".github.io".length);
        if (hostOwner) owner = hostOwner;
        const parts = path.split("/").filter(Boolean).map(function (seg) {
          try { return decodeURIComponent(seg); } catch (_) { return seg; }
        });
        if (parts.length >= 1) repo = parts[0];
        if (parts.length >= 2) {
          const rest = parts.slice(1);
          if (rest.length && rest[rest.length - 1].endsWith(".html")) rest.pop();
          subDir = rest.join("/");
        } else {
          subDir = "";
        }
      }
    } catch (_) {}

    const prefix = subDir ? (subDir + "/") : "";
    return {
      token: "",
      owner: owner,
      repo: repo,
      branch: "main",
      filmsPath: prefix + "data/films.json",
      lineagePath: prefix + "data/japanese_lineage.json",
      autoSync: true
    };
  }

  function getDefaultSettings() {
    const localSec = global.__LOCAL_SECRETS__ || {};
    return {
      tmdbReadAccessToken: localSec.tmdbReadAccessToken || "",
      tmdbApiKey: localSec.tmdbApiKey || "",
      omdbApiKey: localSec.omdbApiKey || "",
      annualGoal: 120,
      autoHydrateVisible: true,
      github: detectDefaultGitHubConfig()
    };
  }

  function openIDB() {
    return new Promise(function (resolve, reject) {
      if (!global.indexedDB) return reject(new Error("IndexedDB unavailable"));
      const req = global.indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = function () {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  async function idbGet(key) {
    try {
      const db = await openIDB();
      return await new Promise(function (resolve, reject) {
        const tx = db.transaction(IDB_STORE, "readonly");
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      });
    } catch (e) {
      return null;
    }
  }

  async function idbSet(key, value) {
    try {
      const db = await openIDB();
      return await new Promise(function (resolve, reject) {
        const tx = db.transaction(IDB_STORE, "readwrite");
        const req = tx.objectStore(IDB_STORE).put(value, key);
        req.onsuccess = function () { resolve(true); };
        req.onerror = function () { reject(req.error); };
      });
    } catch (e) {
      return false;
    }
  }

  function loadSettings() {
    const defaults = getDefaultSettings();
    try {
      const raw = localStorage.getItem(LS_KEYS.SETTINGS);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      const gh = Object.assign({}, defaults.github, parsed.github || {});
      if (!gh.owner) gh.owner = defaults.github.owner;
      if (!gh.repo) gh.repo = defaults.github.repo;
      if (!gh.branch) gh.branch = defaults.github.branch;
      if (!gh.filmsPath) gh.filmsPath = defaults.github.filmsPath;
      if (!gh.lineagePath) gh.lineagePath = defaults.github.lineagePath;
      return {
        tmdbReadAccessToken: parsed.tmdbReadAccessToken || defaults.tmdbReadAccessToken,
        tmdbApiKey: parsed.tmdbApiKey || defaults.tmdbApiKey,
        omdbApiKey: parsed.omdbApiKey || defaults.omdbApiKey,
        annualGoal: Number(parsed.annualGoal) > 0 ? Number(parsed.annualGoal) : defaults.annualGoal,
        autoHydrateVisible: parsed.autoHydrateVisible !== false,
        github: gh
      };
    } catch (e) {
      return defaults;
    }
  }

  function saveSettings(settings) {
    try {
      localStorage.setItem(LS_KEYS.SETTINGS, JSON.stringify(settings));
    } catch (e) {
      console.warn("Failed to persist settings:", e);
    }
  }

  function loadSyncMeta() {
    try {
      const raw = localStorage.getItem(LS_KEYS.SYNC_META);
      return raw ? JSON.parse(raw) : { dirtyCount: 0, lastSyncedAt: null, lastCommitUrl: "", filmsSha: "", lineageSha: "" };
    } catch (e) {
      return { dirtyCount: 0, lastSyncedAt: null, lastCommitUrl: "", filmsSha: "", lineageSha: "" };
    }
  }

  function saveSyncMeta(meta) {
    try {
      localStorage.setItem(LS_KEYS.SYNC_META, JSON.stringify(meta));
    } catch (e) {
      console.warn("Failed to persist sync meta:", e);
    }
  }

  async function loadFilms() {
    // 1. Check IndexedDB first if storage previously overflowed localStorage
    const mode = localStorage.getItem(LS_KEYS.STORAGE_MODE);
    if (mode === "idb") {
      const idbData = await idbGet(LS_KEYS.FILMS);
      if (Array.isArray(idbData) && idbData.length > 0) {
        return idbData.map(global.CineSchema.normalizeFilm);
      }
    }

    // 2. Check localStorage
    try {
      const raw = localStorage.getItem(LS_KEYS.FILMS);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          return arr.map(global.CineSchema.normalizeFilm);
        }
      }
    } catch (e) {
      console.warn("Failed reading films from localStorage:", e);
    }

    // 3. Fallback to IndexedDB even if mode wasn't set
    const idbFallback = await idbGet(LS_KEYS.FILMS);
    if (Array.isArray(idbFallback) && idbFallback.length > 0) {
      return idbFallback.map(global.CineSchema.normalizeFilm);
    }

    // 4. First launch: try fetching data/films.json (if over HTTP/GitHub Pages) or seed bundle
    if (global.location && /^https?:/.test(global.location.protocol)) {
      try {
        const res = await fetch("data/films.json?v=2", { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data) && data.length > 0) {
            const normalized = data.map(global.CineSchema.normalizeFilm);
            await saveFilms(normalized);
            return normalized;
          }
        }
      } catch (e) {
        // Fall through to seed bundle
      }
    }

    const seed = Array.isArray(global.__CINEVAULT_USER_ARCHIVE__) && global.__CINEVAULT_USER_ARCHIVE__.length > 0
      ? global.__CINEVAULT_USER_ARCHIVE__
      : (global.__CINEVAULT_CLASSIC_SHOWCASE__ || []);

    const normalizedSeed = seed.map(global.CineSchema.normalizeFilm);
    await saveFilms(normalizedSeed);
    return normalizedSeed;
  }

  async function saveFilms(films) {
    // Always write to IndexedDB (unlimited capacity) AND mirror to localStorage when within quota
    await idbSet(LS_KEYS.FILMS, films);
    try {
      const serialized = JSON.stringify(films);
      localStorage.setItem(LS_KEYS.FILMS, serialized);
      localStorage.setItem(LS_KEYS.STORAGE_MODE, "ls");
      return { backend: "localStorage", bytes: serialized.length };
    } catch (err) {
      // QuotaExceededError on large libraries -> gracefully keep authoritative copy in IndexedDB
      try { localStorage.removeItem(LS_KEYS.FILMS); } catch (_) {}
      localStorage.setItem(LS_KEYS.STORAGE_MODE, "idb");
      return { backend: "indexedDB", bytes: 0 };
    }
  }

  async function loadLineage() {
    try {
      const raw = localStorage.getItem(LS_KEYS.LINEAGE);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.directors)) return parsed;
      }
    } catch (e) {
      console.warn("Failed reading lineage from localStorage:", e);
    }

    const idbData = await idbGet(LS_KEYS.LINEAGE);
    if (idbData && Array.isArray(idbData.directors)) return idbData;

    if (global.location && /^https?:/.test(global.location.protocol)) {
      try {
        const res = await fetch("data/japanese_lineage.json", { cache: "no-cache" });
        if (res.ok) {
          const data = await res.json();
          if (data && Array.isArray(data.directors)) {
            await saveLineage(data);
            return data;
          }
        }
      } catch (_) {}
    }

    if (global.__CINEVAULT_JP_LINEAGE__) {
      await saveLineage(global.__CINEVAULT_JP_LINEAGE__);
      return global.__CINEVAULT_JP_LINEAGE__;
    }

    return { source_file: "", eras: [], threads: [], directors: [] };
  }

  async function saveLineage(lineage) {
    await idbSet(LS_KEYS.LINEAGE, lineage);
    try {
      localStorage.setItem(LS_KEYS.LINEAGE, JSON.stringify(lineage));
    } catch (e) {
      console.warn("Lineage stored in IndexedDB (localStorage full)");
    }
  }

  // Smart anti-overwrite merge: match by tmdb_id -> douban_id -> normalized(title)+year
  function getFilmMatchKeys(film) {
    const keys = [];
    if (film.tmdb_id) keys.push("tmdb:" + (film.media_type === "tv" ? "tv:" : "") + film.tmdb_id);
    if (film.imdb_id) keys.push("imdb:" + film.imdb_id.toLowerCase());
    if (film.douban_id) keys.push("db:" + film.douban_id);
    const yr = film.year || "";
    const zh = global.CineSchema.normalizeNameForMatch(film.title_zh);
    const en = global.CineSchema.normalizeNameForMatch(film.title_en);
    if (zh) keys.push("ty:" + zh + ":" + yr);
    if (en) keys.push("ty:" + en + ":" + yr);
    return keys;
  }

  function hasNonEmptyValue(val) {
    if (val === null || val === undefined || val === "") return false;
    if (Array.isArray(val)) return val.length > 0;
    return true;
  }

  function mergeFilms(existingFilms, incomingFilms) {
    const result = existingFilms.map(function (f) { return Object.assign({}, f); });
    const keyIndex = new Map();

    result.forEach(function (film, idx) {
      getFilmMatchKeys(film).forEach(function (k) {
        if (!keyIndex.has(k)) keyIndex.set(k, idx);
      });
    });

    let added = 0;
    let updated = 0;
    let preserved = 0;

    incomingFilms.forEach(function (rawIncoming) {
      const inc = global.CineSchema.normalizeFilm(rawIncoming);
      const keys = getFilmMatchKeys(inc);
      let matchIdx = -1;
      for (let i = 0; i < keys.length; i++) {
        if (keyIndex.has(keys[i])) {
          matchIdx = keyIndex.get(keys[i]);
          break;
        }
      }

      if (matchIdx === -1) {
        const newIdx = result.length;
        result.push(inc);
        keys.forEach(function (k) { keyIndex.set(k, newIdx); });
        added++;
      } else {
        const cur = result[matchIdx];
        const modifiedSet = new Set(cur.user_modified_fields || []);
        let changed = false;

        Object.keys(inc).forEach(function (field) {
          if (field === "id" || field === "user_modified_fields") return;
          const incVal = inc[field];
          const curVal = cur[field];
          if (!hasNonEmptyValue(incVal)) return;

          const isProtected = USER_PROTECTED_FIELDS.indexOf(field) !== -1 || modifiedSet.has(field);
          if (isProtected && hasNonEmptyValue(curVal)) {
            // Preserve user's existing personal rating/review/tags/movement/watch_date!
            preserved++;
            return;
          }
          if (!hasNonEmptyValue(curVal)) {
            cur[field] = Array.isArray(incVal) ? incVal.slice() : incVal;
            changed = true;
          } else if (!isProtected && (field === "poster_url" || field === "backdrop_url" || field === "tmdb_id" || field === "imdb_id" || field === "tmdb_rating" || field === "cinematographer")) {
            cur[field] = incVal;
            changed = true;
          }
        });

        // Merge tags union without wiping existing ones
        if (inc.tags && inc.tags.length > 0) {
          const union = Array.from(new Set((cur.tags || []).concat(inc.tags)));
          if (union.length !== (cur.tags || []).length) {
            cur.tags = union;
            changed = true;
          }
        }

        // Update index with any newly discovered keys (e.g., tmdb_id)
        getFilmMatchKeys(cur).forEach(function (k) {
          if (!keyIndex.has(k)) keyIndex.set(k, matchIdx);
        });
        if (changed) updated++;
      }
    });

    return {
      films: result,
      stats: { added: added, updated: updated, preserved: preserved }
    };
  }

  global.CineStorage = {
    LS_KEYS: LS_KEYS,
    USER_PROTECTED_FIELDS: USER_PROTECTED_FIELDS,
    loadSettings: loadSettings,
    saveSettings: saveSettings,
    loadSyncMeta: loadSyncMeta,
    saveSyncMeta: saveSyncMeta,
    loadFilms: loadFilms,
    saveFilms: saveFilms,
    loadLineage: loadLineage,
    saveLineage: saveLineage,
    mergeFilms: mergeFilms
  };
})(window);
