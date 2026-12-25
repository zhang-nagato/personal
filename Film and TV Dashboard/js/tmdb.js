/* ==========================================================================
   CineVault — TMDB API v3 Client (Movies + TV Series + Season Detection)
   Supports /search/multi, /movie/{id}, /tv/{id}, /tv/{id}/season/{n}, /find/{imdb}
   ========================================================================== */
(function (global) {
  "use strict";

  const TMDB_BASE = "https://api.themoviedb.org/3";
  const IMG_POSTER = "https://image.tmdb.org/t/p/w500";
  const IMG_BACKDROP = "https://image.tmdb.org/t/p/w1280";

  const CN_NUM = { "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "十": 10 };

  function parseSeasonQuery(query) {
    const raw = String(query || "").trim();
    if (!raw) return { baseQuery: "", seasonNum: null };

    // Match "Andor Season 2", "Andor S2", "Andor Series 2", "安多 第二季", "安多 第2季", "安多 2"
    let seasonNum = null;
    let base = raw;

    let m = base.match(/\s*(?:season|series|part|cour|s)\s*0?(\d{1,2})\s*$/i);
    if (m) {
      seasonNum = parseInt(m[1], 10);
      base = base.slice(0, m.index).trim();
    } else {
      m = base.match(/\s*第\s*([一二三四五六七八九十\d]{1,2})\s*[季部]\s*$/);
      if (m) {
        const tok = m[1];
        seasonNum = /^\d+$/.test(tok) ? parseInt(tok, 10) : (CN_NUM[tok] || null);
        base = base.slice(0, m.index).trim();
      }
    }

    return { baseQuery: base || raw, seasonNum: seasonNum };
  }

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

  function normalizeSearchHit(m, fallbackSeasonNum) {
    const mediaType = m.media_type === "tv" ? "tv" : "movie";
    const dateStr = m.release_date || m.first_air_date || "";
    const yr = dateStr ? parseInt(dateStr.slice(0, 4), 10) : null;
    const baseZh = m.title || m.name || m.original_title || m.original_name || "";
    const baseEn = m.original_title || m.original_name || baseZh;
    const suffixZh = (mediaType === "tv" && fallbackSeasonNum) ? (" 第" + fallbackSeasonNum + "季") : "";
    const suffixEn = (mediaType === "tv" && fallbackSeasonNum) ? (" Season " + fallbackSeasonNum) : "";

    return {
      source: "tmdb",
      media_type: mediaType,
      tmdb_id: m.id,
      season_number: mediaType === "tv" ? fallbackSeasonNum : null,
      title_zh: baseZh + suffixZh,
      title_en: baseEn + suffixEn,
      year: Number.isFinite(yr) ? yr : null,
      tmdb_rating: m.vote_average ? Math.round(m.vote_average * 10) / 10 : null,
      poster_url: m.poster_path ? IMG_POSTER + m.poster_path : "",
      backdrop_url: m.backdrop_path ? IMG_BACKDROP + m.backdrop_path : "",
      overview: m.overview || ""
    };
  }

  // Unified search: searches BOTH movies AND TV shows (with automatic Season N detection!)
  async function searchMovies(query, year, settings) {
    const clean = String(query || "").trim();
    if (!clean) return [];

    // Direct tv:12345 or numeric TMDB ID lookup
    const tvIdMatch = clean.match(/^tv[:\/](\d+)$/i);
    if (tvIdMatch) {
      try {
        const d = await getTVDetails(Number(tvIdMatch[1]), null, settings);
        return d ? [d] : [];
      } catch (_) {}
    }

    if (/^\d+$/.test(clean)) {
      try {
        const detail = await getMovieDetails(Number(clean), settings);
        if (detail) return [detail];
      } catch (_) {
        try {
          const tvDetail = await getTVDetails(Number(clean), null, settings);
          if (tvDetail) return [tvDetail];
        } catch (_) {}
      }
    }

    const parsed = parseSeasonQuery(clean);
    const searchTerm = parsed.baseQuery;
    const seasonNum = parsed.seasonNum;

    let rawResults = [];

    if (seasonNum) {
      // Explicit Season N detected (e.g. "Andor Season 2", "安多 第二季") -> prioritize /search/tv
      const tvData = await tmdbFetch("/search/tv", { query: searchTerm, language: "zh-CN", include_adult: false }, settings);
      rawResults = (tvData.results || []).map(function (r) { return Object.assign({}, r, { media_type: "tv" }); });
      if (!rawResults.length) {
        const tvEn = await tmdbFetch("/search/tv", { query: searchTerm, include_adult: false }, settings);
        rawResults = (tvEn.results || []).map(function (r) { return Object.assign({}, r, { media_type: "tv" }); });
      }
    } else {
      const multi = await tmdbFetch("/search/multi", { query: searchTerm, language: "zh-CN", include_adult: false }, settings);
      rawResults = (multi.results || []).filter(function (r) { return r.media_type === "movie" || r.media_type === "tv"; });

      if (!rawResults.length) {
        const multiEn = await tmdbFetch("/search/multi", { query: searchTerm, include_adult: false }, settings);
        rawResults = (multiEn.results || []).filter(function (r) { return r.media_type === "movie" || r.media_type === "tv"; });
      }
    }

    // If year hint given, gently boost exact-year matches without discarding TV seasons
    const mapped = rawResults.slice(0, 14).map(function (r) { return normalizeSearchHit(r, seasonNum); });
    if (year) {
      mapped.sort(function (a, b) {
        const da = a.year ? Math.abs(a.year - year) : 99;
        const db = b.year ? Math.abs(b.year - year) : 99;
        return da - db;
      });
    }
    return mapped.slice(0, 12);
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
      source: "tmdb",
      media_type: (data.runtime && data.runtime <= 40) ? "short" : "movie",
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

  async function getTVDetails(tmdbId, seasonNumber, settings) {
    const data = await tmdbFetch(
      "/tv/" + encodeURIComponent(tmdbId),
      { language: "zh-CN", append_to_response: "aggregate_credits,external_ids" },
      settings
    );

    let seasonData = null;
    if (seasonNumber) {
      try {
        seasonData = await tmdbFetch(
          "/tv/" + encodeURIComponent(tmdbId) + "/season/" + encodeURIComponent(seasonNumber),
          { language: "zh-CN" },
          settings
        );
      } catch (_) {}
    }

    const creators = Array.isArray(data.created_by) ? data.created_by.map(function (c) { return c.name; }) : [];
    const aggCrew = (data.aggregate_credits && Array.isArray(data.aggregate_credits.crew)) ? data.aggregate_credits.crew : [];
    const directors = creators.slice();
    const dps = [];

    aggCrew.forEach(function (member) {
      const jobs = Array.isArray(member.jobs) ? member.jobs : [];
      jobs.forEach(function (j) {
        if (j.job === "Director" && directors.indexOf(member.name) === -1 && directors.length < 4) {
          directors.push(member.name);
        }
        if ((j.job === "Director of Photography" || j.job === "Cinematography") && dps.indexOf(member.name) === -1 && dps.length < 3) {
          dps.push(member.name);
        }
      });
    });

    const countries = [];
    if (Array.isArray(data.production_countries) && data.production_countries.length) {
      data.production_countries.forEach(function (c) {
        const iso = global.CineSchema.normalizeCountryCode(c.iso_3166_1);
        if (iso && countries.indexOf(iso) === -1) countries.push(iso);
      });
    }
    if (!countries.length && Array.isArray(data.origin_country)) {
      data.origin_country.forEach(function (c) {
        const iso = global.CineSchema.normalizeCountryCode(c);
        if (iso && countries.indexOf(iso) === -1) countries.push(iso);
      });
    }

    const genres = Array.isArray(data.genres)
      ? data.genres.map(function (g) { return g.name; }).filter(Boolean)
      : [];

    const airDate = (seasonData && seasonData.air_date) || data.first_air_date || "";
    const yr = airDate ? parseInt(airDate.slice(0, 4), 10) : null;

    let runtime = null;
    if (seasonData && Array.isArray(seasonData.episodes) && seasonData.episodes.length) {
      const epsWithRt = seasonData.episodes.filter(function (e) { return e.runtime > 0; });
      if (epsWithRt.length) {
        runtime = Math.round(epsWithRt.reduce(function (s, e) { return s + e.runtime; }, 0) / epsWithRt.length);
      }
    }
    if (!runtime && Array.isArray(data.episode_run_time) && data.episode_run_time.length) {
      runtime = data.episode_run_time[0];
    }

    const baseZh = data.name || data.original_name || "";
    const baseEn = data.original_name || data.name || "";
    const titleZh = seasonNumber ? (baseZh + " 第" + seasonNumber + "季") : baseZh;
    const titleEn = seasonNumber ? (baseEn + " Season " + seasonNumber) : baseEn;
    const ratingVal = (seasonData && seasonData.vote_average > 0) ? seasonData.vote_average : data.vote_average;
    const posterPath = (seasonData && seasonData.poster_path) || data.poster_path || "";

    return {
      source: "tmdb",
      media_type: "tv",
      tmdb_id: data.id,
      imdb_id: (data.external_ids && data.external_ids.imdb_id) || "",
      title_zh: titleZh,
      title_en: titleEn,
      director: Array.from(new Set(directors)).slice(0, 3).join(", "),
      cinematographer: Array.from(new Set(dps)).slice(0, 2).join(", "),
      year: Number.isFinite(yr) ? yr : null,
      runtime: runtime,
      countries: countries,
      genres: genres,
      tmdb_rating: ratingVal ? Math.round(ratingVal * 10) / 10 : null,
      poster_url: posterPath ? IMG_POSTER + posterPath : "",
      backdrop_url: data.backdrop_path ? IMG_BACKDROP + data.backdrop_path : "",
      overview: (seasonData && seasonData.overview) || data.overview || ""
    };
  }

  async function getDetails(tmdbId, mediaType, seasonNumber, settings) {
    if (mediaType === "tv") {
      return await getTVDetails(tmdbId, seasonNumber, settings);
    }
    return await getMovieDetails(tmdbId, settings);
  }

  // Lookup TMDB movie OR tv ID directly via IMDb ID (/find/{imdb_id})
  async function findByImdbId(imdbId, settings) {
    if (!imdbId || !/^tt\d+$/.test(imdbId)) return null;
    try {
      const data = await tmdbFetch("/find/" + encodeURIComponent(imdbId), { external_source: "imdb_id", language: "zh-CN" }, settings);
      if (data && Array.isArray(data.movie_results) && data.movie_results.length > 0) {
        return { tmdb_id: data.movie_results[0].id, media_type: "movie" };
      }
      if (data && Array.isArray(data.tv_results) && data.tv_results.length > 0) {
        return { tmdb_id: data.tv_results[0].id, media_type: "tv" };
      }
      if (data && Array.isArray(data.tv_episode_results) && data.tv_episode_results.length > 0) {
        return { tmdb_id: data.tv_episode_results[0].show_id, media_type: "tv", season_number: data.tv_episode_results[0].season_number };
      }
    } catch (_) {}
    return null;
  }

  // Enrich a single existing film/TV object without overwriting user-modified fields
  async function enrichFilm(film, settings) {
    let tmdbId = film.tmdb_id;
    let mediaType = film.media_type === "tv" ? "tv" : "movie";
    const seasonInfo = parseSeasonQuery(film.title_en || film.title_zh);
    let seasonNum = seasonInfo.seasonNum;

    if (!tmdbId && film.imdb_id) {
      const found = await findByImdbId(film.imdb_id, settings);
      if (found) {
        tmdbId = found.tmdb_id;
        mediaType = found.media_type;
        if (!seasonNum && found.season_number) seasonNum = found.season_number;
      }
    }

    if (!tmdbId) {
      const queries = [];
      if (film.title_en && film.title_en.trim()) queries.push(film.title_en.trim());
      if (film.title_zh && film.title_zh.trim() && film.title_zh.trim() !== film.title_en) queries.push(film.title_zh.trim());

      let candidates = [];
      for (let i = 0; i < queries.length; i++) {
        const res = await searchMovies(queries[i], film.year, settings);
        if (res.length) {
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
      mediaType = best.media_type || mediaType;
      if (!seasonNum && best.season_number) seasonNum = best.season_number;
    }

    const details = await getDetails(tmdbId, mediaType, seasonNum, settings);
    if (!details) return null;

    const modified = new Set(film.user_modified_fields || []);
    return {
      media_type: film.media_type || details.media_type,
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
  }

  async function testConnection(settings) {
    const data = await tmdbFetch("/configuration", {}, settings);
    return Boolean(data && data.images);
  }

  global.CineTMDB = {
    getAuth: getAuth,
    parseSeasonQuery: parseSeasonQuery,
    searchMovies: searchMovies,
    getMovieDetails: getMovieDetails,
    getTVDetails: getTVDetails,
    getDetails: getDetails,
    findByImdbId: findByImdbId,
    enrichFilm: enrichFilm,
    testConnection: testConnection,
    IMG_POSTER: IMG_POSTER,
    IMG_BACKDROP: IMG_BACKDROP
  };
})(window);
