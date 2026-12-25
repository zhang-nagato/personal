/* ==========================================================================
   CineVault — Multi-Platform Import Engine (IMDb / Letterboxd / Douban / Anime & TV)
   Pure-frontend browser CORS-safe connectors:
   - IMDb: OMDb API + TVMaze (zero-key TV/Seasons) + Wikidata SPARQL (P345) + TMDB /find + IMDb CSV
   - Anime/Shorts: Jikan / MyAnimeList v4 API (zero-key full anime TV/OVA/short coverage)
   - Letterboxd: Film URL (Wikidata P6127 + TMDB/OMDb) + Username RSS Feed + Letterboxd CSV
   - Douban: Subject URL/ID (Wikidata P4529 + TMDB/TVMaze/Jikan) + Douban CSV + Zero-CORS Bookmarklet
   ========================================================================== */
(function (global) {
  "use strict";

  const WIKIDATA_SPARQL = "https://query.wikidata.org/sparql";
  const TVMAZE_BASE = "https://api.tvmaze.com";
  const JIKAN_BASE = "https://api.jikan.moe/v4";
  const OMDB_BASE = "https://www.omdbapi.com/";

  function stripHtml(html) {
    return String(html || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  }

  function mapGenreName(en) {
    const m = {
      "Drama": "剧情", "Comedy": "喜剧", "Action": "动作", "Romance": "爱情",
      "Science-Fiction": "科幻", "Sci-Fi": "科幻", "Science Fiction": "科幻",
      "Animation": "动画", "Anime": "动画", "Mystery": "悬疑", "Thriller": "惊悚",
      "Horror": "恐怖", "Crime": "犯罪", "Music": "音乐", "Musical": "歌舞",
      "Biography": "传记", "History": "历史", "War": "战争", "Western": "西部",
      "Fantasy": "奇幻", "Adventure": "冒险", "Family": "家庭", "Documentary": "纪录片",
      "Short": "短片", "Film-Noir": "黑色电影", "Espionage": "谍战", "Supernatural": "奇幻",
      "Slice of Life": "日常", "Avant Garde": "实验", "Psychological": "心理"
    };
    return m[en] || en;
  }

  // ==================== 1. Wikidata SPARQL (Zero-key, Full CORS) ====================
  // Maps IMDb ID (P345), Douban ID (P4529), or Letterboxd slug (P6127) -> structured metadata
  async function queryWikidataByExternalId(prop, value) {
    const safeVal = String(value || "").replace(/["\\]/g, "");
    if (!safeVal) return null;
    const sparql = [
      "SELECT ?item ?zhLabel ?enLabel ?imdb ?tmdbMovie ?tmdbTv ?douban ?lb ?year ?runtime ?countryCode",
      "  (GROUP_CONCAT(DISTINCT ?dirName; separator=', ') AS ?directors)",
      "  (GROUP_CONCAT(DISTINCT ?dpName; separator=', ') AS ?dps)",
      "WHERE {",
      "  ?item wdt:" + prop + " \"" + safeVal + "\" .",
      "  OPTIONAL { ?item rdfs:label ?zhLabel . FILTER(LANG(?zhLabel) = 'zh' || LANG(?zhLabel) = 'zh-hans' || LANG(?zhLabel) = 'zh-cn') }",
      "  OPTIONAL { ?item rdfs:label ?enLabel . FILTER(LANG(?enLabel) = 'en') }",
      "  OPTIONAL { ?item wdt:P345 ?imdb . }",
      "  OPTIONAL { ?item wdt:P4947 ?tmdbMovie . }",
      "  OPTIONAL { ?item wdt:P4983 ?tmdbTv . }",
      "  OPTIONAL { ?item wdt:P4529 ?douban . }",
      "  OPTIONAL { ?item wdt:P6127 ?lb . }",
      "  OPTIONAL { ?item wdt:P577 ?pubDate . BIND(YEAR(?pubDate) AS ?year) }",
      "  OPTIONAL { ?item wdt:P2047 ?runtime . }",
      "  OPTIONAL { ?item wdt:P495 ?country . ?country wdt:P297 ?countryCode . }",
      "  OPTIONAL { ?item wdt:P57 ?dir . ?dir rdfs:label ?dirName . FILTER(LANG(?dirName) = 'zh' || LANG(?dirName) = 'en') }",
      "  OPTIONAL { ?item wdt:P344 ?dp . ?dp rdfs:label ?dpName . FILTER(LANG(?dpName) = 'en') }",
      "}",
      "GROUP BY ?item ?zhLabel ?enLabel ?imdb ?tmdbMovie ?tmdbTv ?douban ?lb ?year ?runtime ?countryCode",
      "LIMIT 3"
    ].join("\n");

    try {
      const url = WIKIDATA_SPARQL + "?format=json&query=" + encodeURIComponent(sparql);
      const res = await fetch(url, { headers: { Accept: "application/sparql-results+json" } });
      if (!res.ok) return null;
      const json = await res.json();
      const rows = (json && json.results && json.results.bindings) || [];
      if (!rows.length) return null;

      const countries = [];
      rows.forEach(function (r) {
        if (r.countryCode && r.countryCode.value) {
          const iso = global.CineSchema.normalizeCountryCode(r.countryCode.value);
          if (iso && countries.indexOf(iso) === -1) countries.push(iso);
        }
      });

      const first = rows[0];
      const getV = function (k) { return (first[k] && first[k].value) ? first[k].value : ""; };
      const tmdbMovie = getV("tmdbMovie");
      const tmdbTv = getV("tmdbTv");

      return {
        source: "wikidata",
        media_type: tmdbTv && !tmdbMovie ? "tv" : "movie",
        title_zh: getV("zhLabel") || getV("enLabel"),
        title_en: getV("enLabel") || getV("zhLabel"),
        imdb_id: getV("imdb"),
        tmdb_id: tmdbMovie ? Number(tmdbMovie) : (tmdbTv ? Number(tmdbTv) : null),
        douban_id: getV("douban"),
        douban_url: getV("douban") ? ("https://movie.douban.com/subject/" + getV("douban") + "/") : "",
        letterboxd_url: getV("lb") ? ("https://letterboxd.com/film/" + getV("lb") + "/") : "",
        director: getV("directors").split(",").slice(0, 3).join(", "),
        cinematographer: getV("dps").split(",").slice(0, 2).join(", "),
        year: getV("year") ? parseInt(getV("year"), 10) : null,
        runtime: getV("runtime") ? Math.round(parseFloat(getV("runtime"))) : null,
        countries: countries
      };
    } catch (_) {
      return null;
    }
  }

  // ==================== 2. OMDb API (IMDb Movies, TV, Episodes, Shorts) ====================
  async function fetchOMDbByImdbId(imdbId, settings) {
    const key = settings && (settings.omdbApiKey || "").trim();
    if (!key) return null;
    try {
      const res = await fetch(OMDB_BASE + "?apikey=" + encodeURIComponent(key) + "&i=" + encodeURIComponent(imdbId) + "&plot=full");
      if (!res.ok) return null;
      const d = await res.json();
      if (!d || d.Response === "False") return null;
      return mapOMDbDetail(d);
    } catch (_) {
      return null;
    }
  }

  async function searchOMDb(query, settings) {
    const key = settings && (settings.omdbApiKey || "").trim();
    if (!key) return [];
    const parsed = global.CineTMDB.parseSeasonQuery(query);
    try {
      const res = await fetch(OMDB_BASE + "?apikey=" + encodeURIComponent(key) + "&s=" + encodeURIComponent(parsed.baseQuery));
      if (!res.ok) return [];
      const d = await res.json();
      if (!d || d.Response === "False" || !Array.isArray(d.Search)) return [];
      return d.Search.slice(0, 8).map(function (item) {
        const yr = parseInt(String(item.Year || "").slice(0, 4), 10);
        return {
          source: "omdb",
          media_type: item.Type === "series" ? "tv" : "movie",
          imdb_id: item.imdbID || "",
          title_zh: item.Title + (parsed.seasonNum ? (" Season " + parsed.seasonNum) : ""),
          title_en: item.Title + (parsed.seasonNum ? (" Season " + parsed.seasonNum) : ""),
          year: Number.isFinite(yr) ? yr : null,
          poster_url: (item.Poster && item.Poster !== "N/A") ? item.Poster : "",
          season_number: parsed.seasonNum
        };
      });
    } catch (_) {
      return [];
    }
  }

  function mapOMDbDetail(d) {
    const rtMatch = String(d.Runtime || "").match(/(\d+)/);
    const yrMatch = String(d.Year || "").match(/(\d{4})/);
    const countries = String(d.Country || "").split(",").map(function (c) {
      return global.CineSchema.normalizeCountryCode(c.trim());
    }).filter(Boolean);
    const genres = String(d.Genre || "").split(",").map(function (g) {
      return mapGenreName(g.trim());
    }).filter(Boolean);
    const ratingNum = parseFloat(d.imdbRating);

    return {
      source: "omdb",
      media_type: d.Type === "series" || d.Type === "episode" ? "tv" : (rtMatch && parseInt(rtMatch[1], 10) <= 40 ? "short" : "movie"),
      imdb_id: d.imdbID || "",
      title_zh: d.Title || "",
      title_en: d.Title || "",
      director: (d.Director && d.Director !== "N/A") ? d.Director : ((d.Writer && d.Writer !== "N/A") ? d.Writer.split(",")[0].trim() : ""),
      year: yrMatch ? parseInt(yrMatch[1], 10) : null,
      runtime: rtMatch ? parseInt(rtMatch[1], 10) : null,
      countries: Array.from(new Set(countries)),
      genres: genres,
      tmdb_rating: Number.isFinite(ratingNum) ? ratingNum : null,
      poster_url: (d.Poster && d.Poster !== "N/A") ? d.Poster : "",
      overview: (d.Plot && d.Plot !== "N/A") ? d.Plot : ""
    };
  }

  // ==================== 3. TVMaze API (Zero-key CORS TV Series & Seasons!) ====================
  async function searchTVMaze(query) {
    const parsed = global.CineTMDB.parseSeasonQuery(query);
    try {
      const res = await fetch(TVMAZE_BASE + "/search/shows?q=" + encodeURIComponent(parsed.baseQuery));
      if (!res.ok) return [];
      const arr = await res.json();
      if (!Array.isArray(arr)) return [];
      return arr.slice(0, 8).map(function (entry) {
        const s = entry.show || {};
        const yr = s.premiered ? parseInt(s.premiered.slice(0, 4), 10) : null;
        const countryCode = (s.network && s.network.country && s.network.country.code)
          || (s.webChannel && s.webChannel.country && s.webChannel.country.code) || "";
        const iso = global.CineSchema.normalizeCountryCode(countryCode);
        return {
          source: "tvmaze",
          tvmaze_id: s.id,
          season_number: parsed.seasonNum,
          media_type: "tv",
          imdb_id: (s.externals && s.externals.imdb) || "",
          title_zh: (s.name || "") + (parsed.seasonNum ? (" 第" + parsed.seasonNum + "季") : ""),
          title_en: (s.name || "") + (parsed.seasonNum ? (" Season " + parsed.seasonNum) : ""),
          year: Number.isFinite(yr) ? yr : null,
          runtime: s.averageRuntime || s.runtime || null,
          countries: iso ? [iso] : [],
          genres: (s.genres || []).map(mapGenreName),
          tmdb_rating: (s.rating && s.rating.average) ? s.rating.average : null,
          poster_url: (s.image && (s.image.original || s.image.medium)) || "",
          overview: stripHtml(s.summary || "")
        };
      });
    } catch (_) {
      return [];
    }
  }

  async function fetchTVMazeDetails(item) {
    if (!item.tvmaze_id) return item;
    const out = Object.assign({}, item);
    if (item.season_number) {
      try {
        const res = await fetch(TVMAZE_BASE + "/shows/" + item.tvmaze_id + "/seasons");
        if (res.ok) {
          const seasons = await res.json();
          const target = Array.isArray(seasons) && seasons.find(function (sn) { return sn.number === item.season_number; });
          if (target) {
            if (target.premiereDate) out.year = parseInt(target.premiereDate.slice(0, 4), 10);
            if (target.image && (target.image.original || target.image.medium)) {
              out.poster_url = target.image.original || target.image.medium;
            }
            if (target.summary) out.overview = stripHtml(target.summary);
          }
        }
      } catch (_) {}
    }
    return out;
  }

  async function lookupTVMazeByImdb(imdbId) {
    try {
      const res = await fetch(TVMAZE_BASE + "/lookup/shows?imdb=" + encodeURIComponent(imdbId));
      if (!res.ok) return null;
      const s = await res.json();
      if (!s || !s.id) return null;
      const yr = s.premiered ? parseInt(s.premiered.slice(0, 4), 10) : null;
      const countryCode = (s.network && s.network.country && s.network.country.code)
        || (s.webChannel && s.webChannel.country && s.webChannel.country.code) || "";
      const iso = global.CineSchema.normalizeCountryCode(countryCode);
      return {
        source: "tvmaze",
        tvmaze_id: s.id,
        media_type: "tv",
        imdb_id: imdbId,
        title_zh: s.name || "",
        title_en: s.name || "",
        year: Number.isFinite(yr) ? yr : null,
        runtime: s.averageRuntime || s.runtime || null,
        countries: iso ? [iso] : [],
        genres: (s.genres || []).map(mapGenreName),
        tmdb_rating: (s.rating && s.rating.average) ? s.rating.average : null,
        poster_url: (s.image && (s.image.original || s.image.medium)) || "",
        overview: stripHtml(s.summary || "")
      };
    } catch (_) {
      return null;
    }
  }

  // ==================== 4. Anime / Shorts (Bangumi + AniList + Jikan with timeout) ====================
  function fetchWithTimeout(url, options, ms) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(function () { ctrl.abort(); }, ms || 5000) : null;
    const opts = Object.assign({}, options || {}, ctrl ? { signal: ctrl.signal } : {});
    return fetch(url, opts).finally(function () {
      if (timer) clearTimeout(timer);
    });
  }

  async function searchAnimeAniList(query) {
    const gql = "query ($q: String) { Page(perPage: 10) { media(search: $q, type: ANIME) { id format title { native romaji english } startDate { year } duration averageScore genres studios(isMain: true) { nodes { name } } coverImage { large } bannerImage description(asHtml: false) } } }";
    try {
      const res = await fetchWithTimeout("https://graphql.anilist.co", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ query: gql, variables: { q: query } })
      }, 5000);
      if (!res.ok) return [];
      const json = await res.json();
      const list = (json && json.data && json.data.Page && json.data.Page.media) || [];
      return list.map(function (a) {
        const studios = (a.studios && a.studios.nodes || []).map(function (s) { return s.name; }).filter(Boolean);
        const genres = (a.genres || []).map(mapGenreName);
        if (genres.indexOf("动画") === -1) genres.unshift("动画");
        return {
          source: "anilist",
          media_type: a.format === "TV" ? "tv" : (a.format === "MOVIE" ? "anime" : "short"),
          title_zh: (a.title && (a.title.native || a.title.romaji || a.title.english)) || "",
          title_en: (a.title && (a.title.english || a.title.romaji || a.title.native)) || "",
          director: studios.join(", "),
          year: (a.startDate && a.startDate.year) || null,
          runtime: a.duration || null,
          countries: ["JP"],
          genres: genres,
          movement: "日本动画一脉",
          tags: [a.format || "Anime"].concat(studios).filter(Boolean),
          tmdb_rating: a.averageScore ? Math.round((a.averageScore / 10) * 10) / 10 : null,
          poster_url: (a.coverImage && a.coverImage.large) || "",
          backdrop_url: a.bannerImage || "",
          overview: stripHtml(a.description || "")
        };
      });
    } catch (_) {
      return [];
    }
  }

  async function searchAnimeBangumi(query) {
    try {
      const res = await fetchWithTimeout("https://api.bgm.tv/search/subject/" + encodeURIComponent(query) + "?type=2&responseGroup=large&max_results=8", {
        headers: { Accept: "application/json" }
      }, 4500);
      if (!res.ok) return [];
      const json = await res.json();
      const arr = (json && Array.isArray(json.list)) ? json.list : [];
      return arr.map(function (a) {
        const yr = a.air_date ? parseInt(String(a.air_date).slice(0, 4), 10) : null;
        return {
          source: "bangumi",
          media_type: "anime",
          title_zh: a.name_cn || a.name || "",
          title_en: a.name || a.name_cn || "",
          year: Number.isFinite(yr) ? yr : null,
          countries: ["JP"],
          genres: ["动画"],
          movement: "日本动画一脉",
          tmdb_rating: (a.rating && a.rating.score) ? Math.round(a.rating.score * 10) / 10 : null,
          poster_url: ((a.images && (a.images.large || a.images.common || a.images.medium)) || "").replace(/^http:\/\//i, "https://"),
          overview: a.summary || ""
        };
      });
    } catch (_) {
      return [];
    }
  }

  async function searchAnimeJikan(query) {
    const jikanTask = (async function () {
      try {
        const res = await fetchWithTimeout(JIKAN_BASE + "/anime?q=" + encodeURIComponent(query) + "&limit=8", {}, 4500);
        if (!res.ok) return [];
        const json = await res.json();
        const arr = (json && Array.isArray(json.data)) ? json.data : [];
        return arr.map(function (a) {
          let rt = null;
          const dur = String(a.duration || "");
          const hm = dur.match(/(\d+)\s*hr/i);
          const mm = dur.match(/(\d+)\s*min/i);
          if (hm || mm) rt = (hm ? parseInt(hm[1], 10) * 60 : 0) + (mm ? parseInt(mm[1], 10) : 0);

          const studios = (a.studios || []).map(function (s) { return s.name; }).filter(Boolean);
          const genres = (a.genres || []).map(function (g) { return mapGenreName(g.name); });
          if (genres.indexOf("动画") === -1) genres.unshift("动画");
          const yr = a.year || (a.aired && a.aired.from ? parseInt(a.aired.from.slice(0, 4), 10) : null);

          return {
            source: "jikan",
            mal_id: a.mal_id,
            media_type: a.type === "Movie" ? "anime" : (a.type === "TV" ? "tv" : "short"),
            title_zh: a.title_japanese || a.title || "",
            title_en: a.title_english || a.title || "",
            director: studios.join(", "),
            year: Number.isFinite(yr) ? yr : null,
            runtime: rt,
            countries: ["JP"],
            genres: genres,
            movement: "日本动画一脉",
            tags: [a.type || "Anime"].concat(studios).filter(Boolean),
            tmdb_rating: a.score ? Math.round(a.score * 10) / 10 : null,
            poster_url: (a.images && a.images.jpg && (a.images.jpg.large_image_url || a.images.jpg.image_url)) || "",
            overview: a.synopsis || ""
          };
        });
      } catch (_) {
        return [];
      }
    })();

    // Query Bangumi + AniList + Jikan in parallel so results arrive fast in any region
    const [bgm, anilist, jikan] = await Promise.all([
      searchAnimeBangumi(query),
      searchAnimeAniList(query),
      jikanTask
    ]);

    const merged = [];
    const seen = new Set();
    [bgm, anilist, jikan].forEach(function (list) {
      list.forEach(function (item) {
        const key = (item.title_zh || item.title_en).toLowerCase() + "|" + (item.year || "");
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(item);
        }
      });
    });
    return merged.slice(0, 12);
  }

  // ==================== 5. Unified Smart Resolvers (IMDb / Letterboxd / Douban) ====================
  function extractImdbId(input) {
    const m = String(input || "").match(/(tt\d{6,10})/i);
    return m ? m[1].toLowerCase() : null;
  }

  function extractDoubanId(input) {
    const m = String(input || "").match(/movie\.douban\.com\/subject\/(\d+)/i);
    if (m) return m[1];
    if (/^\d{6,10}$/.test(String(input || "").trim())) return String(input).trim();
    return null;
  }

  function extractLetterboxdSlug(input) {
    const m = String(input || "").match(/letterboxd\.com\/film\/([^\/\?#]+)/i);
    return m ? m[1].toLowerCase() : null;
  }

  // Resolve IMDb ID / URL or Title across OMDb + TMDB Multi + TVMaze + Wikidata
  async function searchImdbSource(input, settings) {
    const q = String(input || "").trim();
    if (!q) return [];
    const imdbId = extractImdbId(q);

    if (imdbId) {
      const merged = { source: "imdb", imdb_id: imdbId };
      const tasks = [
        fetchOMDbByImdbId(imdbId, settings),
        global.CineTMDB.getAuth(settings).configured
          ? global.CineTMDB.findByImdbId(imdbId, settings).then(function (found) {
              if (!found) return null;
              return global.CineTMDB.getDetails(found.tmdb_id, found.media_type, found.season_number, settings);
            })
          : Promise.resolve(null),
        lookupTVMazeByImdb(imdbId),
        queryWikidataByExternalId("P345", imdbId)
      ];
      const results = await Promise.all(tasks);
      const omdb = results[0];
      const tmdb = results[1];
      const tvmaze = results[2];
      const wd = results[3];

      // Combine best fields from all responding sources
      [wd, tvmaze, omdb, tmdb].forEach(function (src) {
        if (!src) return;
        Object.keys(src).forEach(function (k) {
          const val = src[k];
          if (val !== null && val !== undefined && val !== "" && (!Array.isArray(val) || val.length > 0)) {
            merged[k] = val;
          }
        });
      });
      if (!merged.title_zh && !merged.title_en) {
        throw new Error("未查到 IMDb 编号 " + imdbId + " 的公开数据。建议在「设置」中填入免费 OMDb API Key 或使用 TMDB 搜索。");
      }
      merged.source = "imdb";
      return [merged];
    }

    // Text query under IMDb/TV tab: run OMDb (if key) + TVMaze (TV/Seasons) + TMDB Multi in parallel
    const settled = await Promise.all([
      searchOMDb(q, settings),
      searchTVMaze(q),
      global.CineTMDB.getAuth(settings).configured ? global.CineTMDB.searchMovies(q, null, settings).catch(function () { return []; }) : Promise.resolve([])
    ]);
    const combined = [];
    const seen = new Set();
    settled.forEach(function (list) {
      list.forEach(function (item) {
        const key = (item.imdb_id || "") + "|" + (item.title_en || item.title_zh).toLowerCase() + "|" + (item.year || "");
        if (!seen.has(key)) {
          seen.add(key);
          combined.push(item);
        }
      });
    });
    return combined.slice(0, 12);
  }

  // Resolve Letterboxd film URL or search query
  async function searchLetterboxdSource(input, settings) {
    const q = String(input || "").trim();
    if (!q) return [];
    const slug = extractLetterboxdSlug(q);
    if (slug) {
      const wd = await queryWikidataByExternalId("P6127", slug);
      if (wd) {
        let enriched = Object.assign({ letterboxd_url: "https://letterboxd.com/film/" + slug + "/" }, wd);
        if (wd.tmdb_id && global.CineTMDB.getAuth(settings).configured) {
          try {
            const td = await global.CineTMDB.getDetails(wd.tmdb_id, wd.media_type, null, settings);
            enriched = Object.assign({}, enriched, td, { letterboxd_url: enriched.letterboxd_url });
          } catch (_) {}
        } else if (wd.imdb_id) {
          const im = await searchImdbSource(wd.imdb_id, settings).catch(function () { return []; });
          if (im.length) enriched = Object.assign({}, enriched, im[0], { letterboxd_url: enriched.letterboxd_url });
        }
        enriched.source = "letterboxd";
        return [enriched];
      }
      // Fallback: turn slug "in-the-mood-for-love" into search string
      const readable = slug.replace(/-(\d{4})$/, "").replace(/-/g, " ");
      const yearHint = (slug.match(/-(\d{4})$/) || [])[1];
      const hits = global.CineTMDB.getAuth(settings).configured
        ? await global.CineTMDB.searchMovies(readable, yearHint ? Number(yearHint) : null, settings)
        : await searchImdbSource(readable, settings);
      return hits.map(function (h) {
        return Object.assign({}, h, { letterboxd_url: "https://letterboxd.com/film/" + slug + "/", source: "letterboxd" });
      });
    }
    // Plain title search -> delegate to TMDB Multi + OMDb/TVMaze
    return await searchImdbSource(q, settings);
  }

  // Fetch Letterboxd user public RSS diary (recent 50 entries with ratings & TMDB IDs!)
  async function fetchLetterboxdUserRSS(username) {
    const cleanUser = String(username || "").trim().replace(/^@/, "").replace(/^https?:\/\/letterboxd\.com\//i, "").split("/")[0];
    if (!cleanUser) throw new Error("请输入有效的 Letterboxd 用户名。");
    const rssUrl = "https://letterboxd.com/" + encodeURIComponent(cleanUser) + "/rss/";

    const proxies = [
      "https://api.allorigins.win/raw?url=" + encodeURIComponent(rssUrl),
      "https://corsproxy.io/?" + encodeURIComponent(rssUrl)
    ];

    let xmlText = "";
    for (let i = 0; i < proxies.length; i++) {
      try {
        const res = await fetch(proxies[i]);
        if (res.ok) {
          const txt = await res.text();
          if (txt && txt.indexOf("<rss") !== -1) {
            xmlText = txt;
            break;
          }
        }
      } catch (_) {}
    }
    if (!xmlText) {
      throw new Error("无法通过公共代理直连 Letterboxd RSS（可能受网络限制）。您也可以在 Letterboxd 官网 Settings → Data 导出 CSV，或直接粘贴 RSS XML 内容导入。");
    }
    return parseLetterboxdRSSXml(xmlText);
  }

  function parseLetterboxdRSSXml(xmlText) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, "text/xml");
    const items = Array.from(doc.querySelectorAll("item"));
    if (!items.length) return [];

    function getTag(el, localName) {
      const nodes = el.getElementsByTagName("*");
      for (let i = 0; i < nodes.length; i++) {
        if (nodes[i].localName === localName || nodes[i].nodeName.endsWith(":" + localName)) {
          return (nodes[i].textContent || "").trim();
        }
      }
      return "";
    }

    return items.map(function (it) {
      const title = getTag(it, "filmTitle") || (it.querySelector("title") ? it.querySelector("title").textContent : "");
      const year = getTag(it, "filmYear");
      const memberRating = parseFloat(getTag(it, "memberRating"));
      const watchedDate = getTag(it, "watchedDate");
      const rewatch = getTag(it, "rewatch").toLowerCase() === "yes";
      const tmdbMovieId = getTag(it, "movieId");
      const link = it.querySelector("link") ? it.querySelector("link").textContent.trim() : "";
      const desc = it.querySelector("description") ? it.querySelector("description").textContent : "";
      const imgMatch = desc.match(/<img[^>]+src="([^"]+)"/i);
      const reviewText = stripHtml(desc.replace(/<p>\s*<img[^>]*>\s*<\/p>/i, ""));

      return global.CineSchema.normalizeFilm({
        tmdb_id: tmdbMovieId ? Number(tmdbMovieId) : null,
        letterboxd_url: link,
        title_zh: title,
        title_en: title,
        year: year ? parseInt(year, 10) : null,
        status: rewatch ? "rewatch" : "watched",
        rewatch_count: rewatch ? 1 : 0,
        watch_date: watchedDate || "",
        my_rating: Number.isFinite(memberRating) ? Math.min(10, Math.round(memberRating * 2 * 10) / 10) : null,
        poster_url: imgMatch ? imgMatch[1] : "",
        review: reviewText && reviewText.indexOf("Watched on ") !== 0 ? reviewText : ""
      });
    }).filter(function (f) { return Boolean(f.title_zh); });
  }

  // Resolve Douban subject URL / ID via Wikidata P4529 -> chain into TMDB Multi / TVMaze / Jikan
  async function searchDoubanSource(input, settings) {
    const q = String(input || "").trim();
    if (!q) return [];

    // Also allow directly pasting JSON copied from our Douban Bookmarklet!
    if (q.startsWith("{") && q.endsWith("}")) {
      try {
        const parsed = JSON.parse(q);
        return [Object.assign({ source: "douban" }, global.CineSchema.normalizeFilm(parsed))];
      } catch (_) {}
    }

    const doubanId = extractDoubanId(q);
    if (doubanId) {
      const wd = await queryWikidataByExternalId("P4529", doubanId);
      const base = Object.assign({
        source: "douban",
        douban_id: doubanId,
        douban_url: "https://movie.douban.com/subject/" + doubanId + "/"
      }, wd || {});

      // Chain enrich via TMDB / IMDb / TVMaze if Wikidata gave us an ID or title
      if (base.tmdb_id && global.CineTMDB.getAuth(settings).configured) {
        try {
          const td = await global.CineTMDB.getDetails(base.tmdb_id, base.media_type, null, settings);
          return [Object.assign({}, base, td, { douban_id: doubanId, douban_url: base.douban_url, source: "douban" })];
        } catch (_) {}
      }
      if (base.imdb_id) {
        const im = await searchImdbSource(base.imdb_id, settings).catch(function () { return []; });
        if (im.length) {
          return [Object.assign({}, base, im[0], {
            title_zh: base.title_zh || im[0].title_zh,
            douban_id: doubanId,
            douban_url: base.douban_url,
            source: "douban"
          })];
        }
      }
      if (base.title_zh || base.title_en) {
        return [base];
      }
      throw new Error("Wikidata 暂未收录豆瓣条目 " + doubanId + " 的跨站映射。推荐使用下方「豆瓣页面一键采集书签」在豆瓣页面上 1 秒无损抓取全部字段，或直接输入片名搜索！");
    }

    // Chinese title search -> run TMDB Multi + Jikan Anime + TVMaze together
    const [tmdbHits, animeHits, tvHits] = await Promise.all([
      global.CineTMDB.getAuth(settings).configured ? global.CineTMDB.searchMovies(q, null, settings).catch(function () { return []; }) : Promise.resolve([]),
      searchAnimeJikan(q),
      searchTVMaze(q)
    ]);
    return tmdbHits.concat(animeHits).concat(tvHits).slice(0, 12);
  }

  // Resolve full details for a clicked search candidate from any source
  async function resolveCandidateDetails(cand, settings) {
    if (!cand) return null;
    if (cand.source === "tmdb" && cand.tmdb_id) {
      return await global.CineTMDB.getDetails(cand.tmdb_id, cand.media_type, cand.season_number, settings);
    }
    if (cand.source === "omdb" && cand.imdb_id) {
      const full = await fetchOMDbByImdbId(cand.imdb_id, settings);
      return full || cand;
    }
    if (cand.source === "tvmaze") {
      const fullTv = await fetchTVMazeDetails(cand);
      // Optionally enhance Chinese title & backdrop via TMDB if IMDb ID exists
      if (fullTv.imdb_id && global.CineTMDB.getAuth(settings).configured) {
        try {
          const found = await global.CineTMDB.findByImdbId(fullTv.imdb_id, settings);
          if (found) {
            const td = await global.CineTMDB.getDetails(found.tmdb_id, found.media_type, fullTv.season_number, settings);
            return Object.assign({}, fullTv, td, {
              poster_url: td.poster_url || fullTv.poster_url,
              tmdb_rating: td.tmdb_rating || fullTv.tmdb_rating
            });
          }
        } catch (_) {}
      }
      return fullTv;
    }
    return cand;
  }

  // Generate Zero-CORS Bookmarklet that runs inside Douban / IMDb / Letterboxd pages
  function buildBookmarkletCode(appBaseUrl) {
    const target = (appBaseUrl || (global.location ? (global.location.origin + global.location.pathname) : "")).replace(/#.*$/, "");
    // Compact browser bookmarklet extracting Douban / IMDb / Letterboxd JSON-LD + DOM fields cleanly
    const fn = function (dest) {
      try {
        var host = location.hostname;
        var out = { status: "watched", watch_date: new Date().toISOString().slice(0, 10) };
        var ldNodes = document.querySelectorAll('script[type="application/ld+json"]');
        var ld = null;
        for (var i = 0; i < ldNodes.length; i++) {
          try {
            var j = JSON.parse(ldNodes[i].textContent);
            if (j && (j["@type"] === "Movie" || j["@type"] === "TVSeries" || j["@type"] === "TVSeason")) { ld = j; break; }
          } catch (e) {}
        }
        if (host.indexOf("douban.com") !== -1) {
          var dm = location.pathname.match(/\/subject\/(\d+)/);
          if (dm) { out.douban_id = dm[1]; out.douban_url = "https://movie.douban.com/subject/" + dm[1] + "/"; }
          var h1 = document.querySelector("h1 span[property='v:itemreviewed']");
          var yr = document.querySelector("h1 .year");
          var rawTitle = h1 ? h1.textContent.trim() : document.title.replace(/\s*\(豆瓣\)\s*$/, "");
          var parts = rawTitle.split(/\s+/);
          out.title_zh = parts[0] || rawTitle;
          if (parts.length > 1) out.title_en = parts.slice(1).join(" ");
          if (yr) { var ym = yr.textContent.match(/\d{4}/); if (ym) out.year = parseInt(ym[0], 10); }
          var infoEl = document.getElementById("info");
          var infoTxt = infoEl ? infoEl.innerText : "";
          var im = infoTxt.match(/IMDb:\s*(tt\d+)/i);
          if (im) out.imdb_id = im[1];
          var cm = infoTxt.match(/制片国家\/地区:\s*([^\n]+)/);
          if (cm) out.countries = cm[1].split("/").map(function (x) { return x.trim(); }).filter(Boolean);
          var rm = infoTxt.match(/(?:片长|单集片长):\s*(\d+)/);
          if (rm) out.runtime = parseInt(rm[1], 10);
          var dirs = Array.from(document.querySelectorAll("#info a[rel='v:directedBy']")).map(function (a) { return a.textContent.trim(); });
          if (dirs.length) out.director = dirs.join(", ");
          var gens = Array.from(document.querySelectorAll("#info span[property='v:genre']")).map(function (s) { return s.textContent.trim(); });
          if (gens.length) out.genres = gens;
          var scoreEl = document.querySelector("strong.rating_num");
          if (scoreEl && parseFloat(scoreEl.textContent)) out.tmdb_rating = parseFloat(scoreEl.textContent);
          var img = document.querySelector("#mainpic img");
          if (img && img.src) out.poster_url = img.src;
          if (/集数:|单集片长:|第.+季/.test(infoTxt) || (ld && ld["@type"] === "TVSeries")) out.media_type = "tv";
        } else if (host.indexOf("imdb.com") !== -1) {
          var im2 = location.pathname.match(/(tt\d+)/);
          if (im2) out.imdb_id = im2[1];
          if (ld) {
            out.title_zh = ld.name || "";
            out.title_en = ld.alternateName || ld.name || "";
            if (ld.datePublished) out.year = parseInt(String(ld.datePublished).slice(0, 4), 10);
            if (ld.image) out.poster_url = ld.image;
            if (ld.aggregateRating && ld.aggregateRating.ratingValue) out.tmdb_rating = parseFloat(ld.aggregateRating.ratingValue);
            if (ld.genre) out.genres = Array.isArray(ld.genre) ? ld.genre : [ld.genre];
            if (ld.director) out.director = (Array.isArray(ld.director) ? ld.director : [ld.director]).map(function (x) { return x.name; }).filter(Boolean).join(", ");
            if (ld["@type"] === "TVSeries" || ld["@type"] === "TVSeason") out.media_type = "tv";
            if (ld.duration) {
              var hm = ld.duration.match(/(\d+)H/); var mm = ld.duration.match(/(\d+)M/);
              out.runtime = (hm ? parseInt(hm[1], 10) * 60 : 0) + (mm ? parseInt(mm[1], 10) : 0);
            }
          }
        } else if (host.indexOf("letterboxd.com") !== -1) {
          out.letterboxd_url = location.href.split("?")[0];
          if (ld) {
            out.title_zh = ld.name || "";
            out.title_en = ld.name || "";
            if (ld.releasedEvent && ld.releasedEvent[0] && ld.releasedEvent[0].startDate) out.year = parseInt(String(ld.releasedEvent[0].startDate).slice(0, 4), 10);
            if (ld.image) out.poster_url = ld.image;
            if (ld.director) out.director = (Array.isArray(ld.director) ? ld.director : [ld.director]).map(function (x) { return x.name; }).filter(Boolean).join(", ");
            if (ld.countryOfOrigin) out.countries = (Array.isArray(ld.countryOfOrigin) ? ld.countryOfOrigin : [ld.countryOfOrigin]).map(function (x) { return x.name; }).filter(Boolean);
            if (ld.genre) out.genres = Array.isArray(ld.genre) ? ld.genre : [ld.genre];
            if (ld.aggregateRating && ld.aggregateRating.ratingValue) out.tmdb_rating = Math.round(parseFloat(ld.aggregateRating.ratingValue) * 2 * 10) / 10;
          }
        } else {
          alert("请在 豆瓣(movie.douban.com) / IMDb(imdb.com) / Letterboxd(letterboxd.com) 影片或剧集详情页点击此书签！");
          return;
        }
        var payload = encodeURIComponent(JSON.stringify(out));
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(JSON.stringify(out)).catch(function () {});
        }
        if (dest && /^https?:/.test(dest)) {
          window.open(dest + "#import_film=" + payload, "_blank");
        } else {
          prompt("已提取影片信息！复制以下 JSON 粘贴到 CineVault「多平台导入」即可：", JSON.stringify(out));
        }
      } catch (err) {
        alert("提取失败: " + err.message);
      }
    };
    return "javascript:(" + fn.toString() + ")(" + JSON.stringify(target) + ");";
  }

  global.CineImporters = {
    searchImdbSource: searchImdbSource,
    searchLetterboxdSource: searchLetterboxdSource,
    searchDoubanSource: searchDoubanSource,
    searchAnimeJikan: searchAnimeJikan,
    searchTVMaze: searchTVMaze,
    resolveCandidateDetails: resolveCandidateDetails,
    fetchLetterboxdUserRSS: fetchLetterboxdUserRSS,
    parseLetterboxdRSSXml: parseLetterboxdRSSXml,
    buildBookmarkletCode: buildBookmarkletCode,
    extractImdbId: extractImdbId,
    extractDoubanId: extractDoubanId,
    extractLetterboxdSlug: extractLetterboxdSlug
  };
})(window);
