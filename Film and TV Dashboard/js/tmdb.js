/* ==========================================================================
   CineVault — TMDB API v3 Client + Lazy Viewport / Batch Metadata Hydrator
   ========================================================================== */
(function (global) {
  "use strict";

  const TMDB_BASE = "https://api.themoviedb.org/3";
  const IMG_POSTER = "https://image.tmdb.org/t/p/w500";
  const IMG_BACKDROP = "https://image.tmdb.org/t/p/w1280";

  function getAuth(settings) {
    const s = settings || global.CineStorage.loadSettings();
    const token = (s.tmdbReadAccessToken || "").trim();
    const apiKey = (s.tmdbApiKey || "").trim();
    const validToken = token && token.indexOf("<YOUR_") === -1 ? token : "";
    const validKey = apiKey && apiKey.indexOf("<YOUR_") === -1 ? apiKey : "";
    return { token: validToken, apiKey: validKey, configured: Boolean(validToken || validKey) };
  }

  async function tmdbFetch(path, params, settings) {
    const auth = getAuth(settings);
    if (!auth.configured) {
      throw new Error("请先在右上角「设置」中配置 TMDB API Read Access Token 或 API Key。");
    }

    const url = new URL(TMDB_BASE + path);
    const q = params || {};
    Object.keys(q).forEach(function (k) {
      if (q[k] !== undefined && q[k] !== null && q[k] !== "") {
        url.searchParams.set(k, String(q[k]));
      }
    });

    const headers = { Accept: "application/json" };
    if (auth.token) {
      headers.Authorization = "Bearer " + auth.token;
    } else {
      url.searchParams.set("api_key", auth.apiKey);
    }

    const res = await fetch(url.toString(), { headers: headers });
    if (!res.ok) {
      let msg = "TMDB 请求失败 (" + res.status + ")";
      try {
        const errBody = await res.json();
        if (errBody && errBody.status_message) msg += ": " + errBody.status_message;
      } catch (_) {}
      throw new Error(msg);
    }
    return await res.json();
  }

  async function searchMovies(query, year, settings) {
    const clean = String(query || "").trim();
    if (!clean) return [];

    // Direct numeric TMDB ID lookup
    if (/^\d+$/.test(clean)) {
      try {
        const detail = await getMovieDetails(Number(clean), settings);
        return detail ? [detail] : [];
      } catch (_) {
        // Fallback to text search if numeric title like "1917" or "2046"
      }
    }

    const params = { query: clean, language: "zh-CN", include_adult: false };
    if (year) params.year = year;
    let data = await tmdbFetch("/search/movie", params, settings);
    let results = Array.isArray(data.results) ? data.results : [];

    // Retry without year filter if too strict
    if (!results.length && year) {
      delete params.year;
      data = await tmdbFetch("/search/movie", params, settings);
      results = Array.isArray(data.results) ? data.results : [];
    }

    // Retry in English/original if Chinese search returned nothing
    if (!results.length) {
      const enData = await tmdbFetch("/search/movie", { query: clean, include_adult: false }, settings);
      results = Array.isArray(enData.results) ? enData.results : [];
    }

    return results.slice(0, 12).map(function (m) {
      const yr = m.release_date ? parseInt(m.release_date.slice(0, 4), 10) : null;
      return {
        tmdb_id: m.id,
        title_zh: m.title || m.original_title || "",
        title_en: m.original_title || m.title || "",
        year: Number.isFinite(yr) ? yr : null,
        tmdb_rating: m.vote_average ? Math.round(m.vote_average * 10) / 10 : null,
        poster_url: m.poster_path ? IMG_POSTER + m.poster_path : "",
        backdrop_url: m.backdrop_path ? IMG_BACKDROP + m.backdrop_path : "",
        overview: m.overview || ""
      };
    });
  }

  async function getMovieDetails(tmdbId, settings) {
    const data = await tmdbFetch(
      "/movie/" + encodeURIComponent(tmdbId),
      { language: "zh-CN", append_to_response: "credits,external_ids" },
      settings
    );

    const crew = (data.credits && Array.isArray(data.credits.crew)) ? data.credits.crew : [];
    const directors = crew
      .filter(function (c) { return c.job === "Director"; })
      .map(function (c) { return c.name; });
    const dps = crew
      .filter(function (c) { return c.job === "Director of Photography" || c.job === "Cinematography"; })
      .map(function (c) { return c.name; });

    const countries = [];
    if (Array.isArray(data.production_countries) && data.production_countries.length) {
      data.production_countries.forEach(function (c) {
        const iso = global.CineSchema.normalizeCountryCode(c.iso_3166_1);
        if (iso && countries.indexOf(iso) === -1) countries.push(iso);
      });
    } else if (Array.isArray(data.origin_country)) {
      data.origin_country.forEach(function (c) {
        const iso = global.CineSchema.normalizeCountryCode(c);
        if (iso && countries.indexOf(iso) === -1) countries.push(iso);
      });
    }

    const genres = Array.isArray(data.genres)
      ? data.genres.map(function (g) { return g.name; }).filter(Boolean)
      : [];

    const yr = data.release_date ? parseInt(data.release_date.slice(0, 4), 10) : null;

    return {
      tmdb_id: data.id,
      imdb_id: (data.external_ids && data.external_ids.imdb_id) || data.imdb_id || "",
      title_zh: data.title || data.original_title || "",
      title_en: data.original_title || data.title || "",
      director: Array.from(new Set(directors)).join(", "),
      cinematographer: Array.from(new Set(dps)).join(", "),
      year: Number.isFinite(yr) ? yr : null,
      runtime: data.runtime || null,
      countries: countries,
      genres: genres,
      tmdb_rating: data.vote_average ? Math.round(data.vote_average * 10) / 10 : null,
      poster_url: data.poster_path ? IMG_POSTER + data.poster_path : "",
      backdrop_url: data.backdrop_path ? IMG_BACKDROP + data.backdrop_path : "",
      overview: data.overview || ""
    };
  }

  // Lookup TMDB movie ID directly via IMDb ID (/find/{imdb_id}) when available — 100% exact!
  async function findByImdbId(imdbId, settings) {
    if (!imdbId || !/^tt\d+$/.test(imdbId)) return null;
    try {
      const data = await tmdbFetch("/find/" + encodeURIComponent(imdbId), { external_source: "imdb_id", language: "zh-CN" }, settings);
      if (data && Array.isArray(data.movie_results) && data.movie_results.length > 0) {
        return data.movie_results[0].id;
      }
    } catch (_) {}
    return null;
  }

  // Enrich a single existing film object without overwriting user-modified fields
  async function enrichFilm(film, settings) {
    let tmdbId = film.tmdb_id;

    // 1. Exact lookup by IMDb ID first if present
    if (!tmdbId && film.imdb_id) {
      tmdbId = await findByImdbId(film.imdb_id, settings);
    }

    // 2. Search by original title (title_en) + year first (far more precise for Japanese/European/Korean films), then title_zh
    if (!tmdbId) {
      const queries = [];
      if (film.title_en && film.title_en.trim()) queries.push(film.title_en.trim());
      if (film.title_zh && film.title_zh.trim() && film.title_zh.trim() !== film.title_en) queries.push(film.title_zh.trim());

      let candidates = [];
      for (let i = 0; i < queries.length; i++) {
        const res = await searchMovies(queries[i], film.year, settings);
        if (res.length) {
          // Prefer candidates whose year matches closely if film.year is known
          const exactYear = film.year ? res.find(function (c) { return c.year === film.year; }) : null;
          if (exactYear) {
            candidates = res;
            break;
          }
          if (!candidates.length) candidates = res;
        }
      }
      if (!candidates.length) return null;

      let best = candidates[0];
      if (film.year) {
        const exact = candidates.find(function (c) { return c.year === film.year; });
        const near = candidates.find(function (c) { return c.year && Math.abs(c.year - film.year) <= 1; });
        best = exact || near || best;
      }
      tmdbId = best.tmdb_id;
    }

    const details = await getMovieDetails(tmdbId, settings);
    if (!details) return null;

    const modified = new Set(film.user_modified_fields || []);
    const patch = {
      tmdb_id: details.tmdb_id,
      imdb_id: film.imdb_id || details.imdb_id,
      tmdb_rating: details.tmdb_rating !== null ? details.tmdb_rating : film.tmdb_rating,
      poster_url: (!modified.has("poster_url") && details.poster_url) ? details.poster_url : film.poster_url,
      backdrop_url: (!modified.has("backdrop_url") && details.backdrop_url) ? details.backdrop_url : film.backdrop_url,
      cinematographer: (!modified.has("cinematographer") && !film.cinematographer && details.cinematographer) ? details.cinematographer : film.cinematographer,
      director: (!modified.has("director") && !film.director && details.director) ? details.director : film.director,
      runtime: (!modified.has("runtime") && !film.runtime && details.runtime) ? details.runtime : film.runtime,
      year: (!modified.has("year") && !film.year && details.year) ? details.year : film.year,
      countries: (!modified.has("countries") && (!film.countries || !film.countries.length) && details.countries.length) ? details.countries : film.countries,
      genres: (!modified.has("genres") && (!film.genres || !film.genres.length) && details.genres.length) ? details.genres : film.genres,
      overview: film.overview || details.overview
    };
    return patch;
  }

  async function testConnection(settings) {
    const data = await tmdbFetch("/configuration", {}, settings);
    return Boolean(data && data.images);
  }

  global.CineTMDB = {
    getAuth: getAuth,
    searchMovies: searchMovies,
    getMovieDetails: getMovieDetails,
    enrichFilm: enrichFilm,
    testConnection: testConnection,
    IMG_POSTER: IMG_POSTER,
    IMG_BACKDROP: IMG_BACKDROP
  };
})(window);
