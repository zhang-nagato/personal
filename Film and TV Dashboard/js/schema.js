/* ==========================================================================
   CineVault — Unified Schema, Country/ISO/Geo Mapping & CSV/JSON/XLSX Parsers
   ========================================================================== */
(function (global) {
  "use strict";

  // ISO2 -> { zh, en, num (ISO 3166-1 numeric for world-atlas), coord (optional for micro-territories) }
  const COUNTRY_META = {
    CN: { zh: "中国大陆", en: "China", num: "156" },
    HK: { zh: "中国香港", en: "Hong Kong", num: "344", coord: [114.17, 22.32] },
    TW: { zh: "中国台湾", en: "Taiwan", num: "158" },
    MO: { zh: "中国澳门", en: "Macao", num: "446", coord: [113.54, 22.19] },
    JP: { zh: "日本", en: "Japan", num: "392" },
    KR: { zh: "韩国", en: "South Korea", num: "410" },
    KP: { zh: "朝鲜", en: "North Korea", num: "408" },
    US: { zh: "美国", en: "United States", num: "840" },
    GB: { zh: "英国", en: "United Kingdom", num: "826" },
    FR: { zh: "法国", en: "France", num: "250" },
    DE: { zh: "德国", en: "Germany", num: "276" },
    IT: { zh: "意大利", en: "Italy", num: "380" },
    ES: { zh: "西班牙", en: "Spain", num: "724" },
    RU: { zh: "俄罗斯 / 苏联", en: "Russia", num: "643" },
    CA: { zh: "加拿大", en: "Canada", num: "124" },
    AU: { zh: "澳大利亚", en: "Australia", num: "036" },
    NZ: { zh: "新西兰", en: "New Zealand", num: "554" },
    SE: { zh: "瑞典", en: "Sweden", num: "752" },
    DK: { zh: "丹麦", en: "Denmark", num: "208" },
    NO: { zh: "挪威", en: "Norway", num: "578" },
    FI: { zh: "芬兰", en: "Finland", num: "246" },
    IS: { zh: "冰岛", en: "Iceland", num: "352" },
    CH: { zh: "瑞士", en: "Switzerland", num: "756" },
    AT: { zh: "奥地利", en: "Austria", num: "040" },
    BE: { zh: "比利时", en: "Belgium", num: "056" },
    NL: { zh: "荷兰", en: "Netherlands", num: "528" },
    LU: { zh: "卢森堡", en: "Luxembourg", num: "442", coord: [6.13, 49.61] },
    IE: { zh: "爱尔兰", en: "Ireland", num: "372" },
    PT: { zh: "葡萄牙", en: "Portugal", num: "620" },
    GR: { zh: "希腊", en: "Greece", num: "300" },
    PL: { zh: "波兰", en: "Poland", num: "616" },
    CZ: { zh: "捷克", en: "Czechia", num: "203" },
    SK: { zh: "斯洛伐克", en: "Slovakia", num: "703" },
    HU: { zh: "匈牙利", en: "Hungary", num: "348" },
    RO: { zh: "罗马尼亚", en: "Romania", num: "642" },
    BG: { zh: "保加利亚", en: "Bulgaria", num: "100" },
    UA: { zh: "乌克兰", en: "Ukraine", num: "804" },
    BY: { zh: "白俄罗斯", en: "Belarus", num: "112" },
    RS: { zh: "塞尔维亚", en: "Serbia", num: "688" },
    HR: { zh: "克罗地亚", en: "Croatia", num: "191" },
    BA: { zh: "波黑", en: "Bosnia and Herz.", num: "070" },
    SI: { zh: "斯洛文尼亚", en: "Slovenia", num: "705" },
    AL: { zh: "阿尔巴尼亚", en: "Albania", num: "008" },
    EE: { zh: "爱沙尼亚", en: "Estonia", num: "233" },
    LV: { zh: "拉脱维亚", en: "Latvia", num: "428" },
    LT: { zh: "立陶宛", en: "Lithuania", num: "440" },
    GE: { zh: "格鲁吉亚", en: "Georgia", num: "268" },
    AM: { zh: "亚美尼亚", en: "Armenia", num: "051" },
    AZ: { zh: "阿塞拜疆", en: "Azerbaijan", num: "031" },
    KZ: { zh: "哈萨克斯坦", en: "Kazakhstan", num: "398" },
    UZ: { zh: "乌兹别克斯坦", en: "Uzbekistan", num: "860" },
    IR: { zh: "伊朗", en: "Iran", num: "364" },
    IQ: { zh: "伊拉克", en: "Iraq", num: "368" },
    TR: { zh: "土耳其", en: "Turkey", num: "792" },
    IL: { zh: "以色列", en: "Israel", num: "376" },
    PS: { zh: "巴勒斯坦", en: "Palestine", num: "275" },
    LB: { zh: "黎巴嫩", en: "Lebanon", num: "422" },
    SY: { zh: "叙利亚", en: "Syria", num: "760" },
    JO: { zh: "约旦", en: "Jordan", num: "400" },
    SA: { zh: "沙特阿拉伯", en: "Saudi Arabia", num: "682" },
    AE: { zh: "阿联酋", en: "United Arab Emirates", num: "784" },
    QA: { zh: "卡塔尔", en: "Qatar", num: "634" },
    EG: { zh: "埃及", en: "Egypt", num: "818" },
    MA: { zh: "摩洛哥", en: "Morocco", num: "504" },
    TN: { zh: "突尼斯", en: "Tunisia", num: "788" },
    DZ: { zh: "阿尔及利亚", en: "Algeria", num: "012" },
    ZA: { zh: "南非", en: "South Africa", num: "710" },
    NG: { zh: "尼日利亚", en: "Nigeria", num: "566" },
    KE: { zh: "肯尼亚", en: "Kenya", num: "404" },
    ET: { zh: "埃塞俄比亚", en: "Ethiopia", num: "231" },
    SN: { zh: "塞内加尔", en: "Senegal", num: "686" },
    ML: { zh: "马里", en: "Mali", num: "466" },
    IN: { zh: "印度", en: "India", num: "356" },
    PK: { zh: "巴基斯坦", en: "Pakistan", num: "586" },
    BD: { zh: "孟加拉国", en: "Bangladesh", num: "050" },
    LK: { zh: "斯里兰卡", en: "Sri Lanka", num: "144" },
    NP: { zh: "尼泊尔", en: "Nepal", num: "524" },
    BT: { zh: "不丹", en: "Bhutan", num: "064" },
    TH: { zh: "泰国", en: "Thailand", num: "764" },
    VN: { zh: "越南", en: "Vietnam", num: "704" },
    SG: { zh: "新加坡", en: "Singapore", num: "702", coord: [103.82, 1.35] },
    MY: { zh: "马来西亚", en: "Malaysia", num: "458" },
    ID: { zh: "印度尼西亚", en: "Indonesia", num: "360" },
    PH: { zh: "菲律宾", en: "Philippines", num: "608" },
    MM: { zh: "缅甸", en: "Myanmar", num: "104" },
    KH: { zh: "柬埔寨", en: "Cambodia", num: "116" },
    LA: { zh: "老挝", en: "Laos", num: "418" },
    MN: { zh: "蒙古", en: "Mongolia", num: "496" },
    MX: { zh: "墨西哥", en: "Mexico", num: "484" },
    BR: { zh: "巴西", en: "Brazil", num: "076" },
    AR: { zh: "阿根廷", en: "Argentina", num: "032" },
    CL: { zh: "智利", en: "Chile", num: "152" },
    CO: { zh: "哥伦比亚", en: "Colombia", num: "170" },
    PE: { zh: "秘鲁", en: "Peru", num: "604" },
    VE: { zh: "委内瑞拉", en: "Venezuela", num: "862" },
    UY: { zh: "乌拉圭", en: "Uruguay", num: "858" },
    CU: { zh: "古巴", en: "Cuba", num: "192" },
    DO: { zh: "多米尼加", en: "Dominican Rep.", num: "214" },
    PA: { zh: "巴拿马", en: "Panama", num: "591" },
    CR: { zh: "哥斯达黎加", en: "Costa Rica", num: "188" },
    GT: { zh: "危地马拉", en: "Guatemala", num: "320" },
    EC: { zh: "厄瓜多尔", en: "Ecuador", num: "218" },
    BO: { zh: "玻利维亚", en: "Bolivia", num: "068" },
    PY: { zh: "巴拉圭", en: "Paraguay", num: "600" },
    JM: { zh: "牙买加", en: "Jamaica", num: "388" },
    HT: { zh: "海地", en: "Haiti", num: "332" },
    PR: { zh: "波多黎各", en: "Puerto Rico", num: "630" },
    MT: { zh: "马耳他", en: "Malta", num: "470", coord: [14.51, 35.90] },
    CY: { zh: "塞浦路斯", en: "Cyprus", num: "196" },
    MK: { zh: "北马其顿", en: "North Macedonia", num: "807" },
    ME: { zh: "黑山", en: "Montenegro", num: "499" },
    MD: { zh: "摩尔多瓦", en: "Moldova", num: "498" },
    AF: { zh: "阿富汗", en: "Afghanistan", num: "004" },
    SU: { zh: "俄罗斯 / 苏联", en: "Russia", num: "643" }
  };

  // Build reverse maps: numeric -> ISO2, Chinese name -> ISO2
  const NUM_TO_ISO = {};
  const NAME_TO_ISO = {
    "中国": "CN", "香港": "HK", "台湾": "TW", "澳门": "MO",
    "西德": "DE", "东德": "DE", "苏联": "RU", "俄罗斯": "RU",
    "捷克斯洛伐克": "CZ", "南斯拉夫": "RS", "印尼": "ID",
    "UK": "GB", "USA": "US", "SU": "RU"
  };

  Object.keys(COUNTRY_META).forEach(function (iso) {
    const meta = COUNTRY_META[iso];
    if (meta.num && !NUM_TO_ISO[meta.num]) NUM_TO_ISO[meta.num] = iso;
    if (meta.zh) NAME_TO_ISO[meta.zh] = iso;
    if (meta.en) NAME_TO_ISO[meta.en.toLowerCase()] = iso;
  });

  const DOUBAN_GENRES = new Set([
    "剧情", "喜剧", "动作", "爱情", "科幻", "动画", "悬疑", "惊悚", "恐怖",
    "犯罪", "同性", "音乐", "歌舞", "传记", "历史", "战争", "西部", "奇幻",
    "冒险", "灾难", "武侠", "古装", "运动", "戏曲", "情色", "纪录片", "短片",
    "儿童", "家庭", "脱口秀", "真人秀", "黑色电影", "荒诞", "鬼怪", "舞台艺术",
    "新闻", "成人", "实验"
  ]);

  const FILM_MOVEMENTS = [
    "意大利新现实主义",
    "意大利现代主义",
    "法国新浪潮",
    "法国左岸派",
    "法国黑色电影",
    "法国现代主义",
    "诗电影",
    "日本黄金时代·松竹家庭调",
    "日本黄金时代",
    "日本新浪潮",
    "实验·独立·朋克",
    "当代日本作者电影",
    "当代日本独立电影",
    "日本独立世代",
    "日本动画一脉",
    "J-Horror",
    "香港新浪潮",
    "台湾新电影",
    "中国第五代电影",
    "中国第六代电影",
    "伊朗新电影",
    "新德国电影",
    "北欧作者电影",
    "道格玛95",
    "波兰道德焦虑电影",
    "新好莱坞",
    "古典好莱坞",
    "美国独立电影",
    "黑色电影",
    "慢电影",
    "韩国新电影",
    "超现实作者电影"
  ];

  const STATUS_LABELS = {
    watched: "已看",
    watching: "在看",
    watchlist: "想看",
    rewatch: "重刷"
  };

  function normalizeCountryCode(token) {
    if (!token) return null;
    const t = String(token).trim();
    if (!t) return null;
    const upper = t.toUpperCase();
    if (upper === "SU") return "RU";
    if (upper === "UK") return "GB";
    if (COUNTRY_META[upper]) return upper;
    if (NAME_TO_ISO[t]) return NAME_TO_ISO[t];
    if (NAME_TO_ISO[t.toLowerCase()]) return NAME_TO_ISO[t.toLowerCase()];
    return null;
  }

  function getCountryLabel(iso) {
    const code = normalizeCountryCode(iso) || String(iso || "").toUpperCase();
    return COUNTRY_META[code] ? COUNTRY_META[code].zh : code;
  }

  function normalizeNameForMatch(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/塚/g, "冢")
      .replace(/澤/g, "泽")
      .replace(/島/g, "岛")
      .replace(/鈴/g, "铃")
      .replace(/岡/g, "冈")
      .replace(/瀧/g, "泷")
      .replace(/廣/g, "广")
      .replace(/濱/g, "滨")
      .replace(/宮/g, "宫")
      .replace(/黒/g, "黑")
      .replace(/櫻/g, "樱")
      .replace(/齋/g, "斋")
      .replace(/[《》「」『』""''·・\s\-:：!！?？,，.。()（）]/g, "");
  }

  function generateId(prefix) {
    return (prefix || "film") + "_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  }

  function normalizeStatus(val) {
    const v = String(val || "").trim().toLowerCase();
    if (v === "watched" || v === "看过" || v === "已看") return "watched";
    if (v === "watching" || v === "在看") return "watching";
    if (v === "rewatch" || v === "重刷") return "rewatch";
    if (v === "watchlist" || v === "想看" || v === "wish") return "watchlist";
    return "watchlist";
  }

  function isWatchedStatus(status) {
    return status === "watched" || status === "rewatch";
  }

  function normalizeList(val) {
    if (Array.isArray(val)) return val.map(function (x) { return String(x).trim(); }).filter(Boolean);
    if (!val) return [];
    return String(val).split(/[,，;|/]+/).map(function (x) { return x.trim(); }).filter(Boolean);
  }

  function normalizeNumber(val) {
    if (val === null || val === undefined || val === "") return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }

  function normalizeFilm(raw) {
    const status = normalizeStatus(raw.status);
    const countriesRaw = Array.isArray(raw.countries)
      ? raw.countries
      : normalizeList(raw.countries || raw.country_codes);
    const countries = [];
    countriesRaw.forEach(function (c) {
      const iso = normalizeCountryCode(c);
      if (iso && countries.indexOf(iso) === -1) countries.push(iso);
    });

    const rewatch = Math.max(0, parseInt(raw.rewatch_count, 10) || 0);
    const myRating = normalizeNumber(raw.my_rating);
    const tmdbRating = normalizeNumber(raw.tmdb_rating);

    return {
      id: raw.id || (raw.tmdb_id ? "tmdb_" + raw.tmdb_id : raw.imdb_id ? "imdb_" + raw.imdb_id : raw.douban_id ? "db_" + raw.douban_id : generateId("film")),
      media_type: raw.media_type || inferMediaType(raw),
      tmdb_id: raw.tmdb_id ? Number(raw.tmdb_id) : null,
      imdb_id: String(raw.imdb_id || "").trim(),
      douban_id: String(raw.douban_id || "").trim(),
      douban_url: String(raw.douban_url || "").trim(),
      letterboxd_url: String(raw.letterboxd_url || "").trim(),
      title_zh: String(raw.title_zh || raw.title_en || "").trim(),
      title_en: String(raw.title_en || "").trim(),
      director: String(raw.director || "").trim(),
      cinematographer: String(raw.cinematographer || "").trim(),
      year: normalizeNumber(raw.year) ? Math.round(Number(raw.year)) : null,
      runtime: normalizeNumber(raw.runtime) ? Math.round(Number(raw.runtime)) : null,
      countries: countries,
      genres: normalizeList(raw.genres),
      movement: String(raw.movement || "").trim(),
      tags: normalizeList(raw.tags),
      status: status,
      watch_date: String(raw.watch_date || "").trim(),
      rewatch_count: status === "rewatch" ? Math.max(1, rewatch) : rewatch,
      my_rating: myRating !== null ? Math.min(10, Math.max(0, Math.round(myRating * 10) / 10)) : null,
      tmdb_rating: tmdbRating !== null ? Math.min(10, Math.max(0, Math.round(tmdbRating * 10) / 10)) : null,
      poster_url: String(raw.poster_url || "").trim(),
      backdrop_url: String(raw.backdrop_url || "").trim(),
      review: String(raw.review || "").trim(),
      location: String(raw.location || "").trim(),
      overview: String(raw.overview || "").trim(),
      user_modified_fields: Array.isArray(raw.user_modified_fields) ? raw.user_modified_fields.slice() : []
    };
  }

  function inferMediaType(raw) {
    const title = String((raw.title_zh || "") + " " + (raw.title_en || "")).toLowerCase();
    const genres = Array.isArray(raw.genres) ? raw.genres.join(" ") : String(raw.genres || "");
    if (/第[一二三四五六七八九十\d]+季|season\s*\d+|series\s*\d+|s\d{1,2}\b|miniseries|tv\s*series|tv\s*mini/i.test(title)) {
      return "tv";
    }
    if (/短片|\bshort\b/i.test(genres) || (raw.runtime && Number(raw.runtime) > 0 && Number(raw.runtime) <= 40 && !/tv/.test(title))) {
      return "short";
    }
    if (/动画|anime|animation/i.test(genres)) {
      return "anime";
    }
    return "movie";
  }

  // RFC-4180 compliant CSV parser (handles quoted commas, escaped quotes, newlines inside quotes)
  function parseCSVText(text) {
    const clean = text.replace(/^\uFEFF/, "");
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (inQuotes) {
        if (ch === '"') {
          if (clean[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ",") {
          row.push(field);
          field = "";
        } else if (ch === "\r") {
          if (clean[i + 1] === "\n") i++;
          row.push(field);
          rows.push(row);
          row = [];
          field = "";
        } else if (ch === "\n") {
          row.push(field);
          rows.push(row);
          row = [];
          field = "";
        } else {
          field += ch;
        }
      }
    }
    if (field.length > 0 || row.length > 0) {
      row.push(field);
      rows.push(row);
    }
    if (rows.length < 2) return [];

    const headers = rows[0].map(function (h) { return h.trim(); });
    const objects = [];
    for (let r = 1; r < rows.length; r++) {
      if (rows[r].length === 1 && !rows[r][0].trim()) continue;
      const obj = {};
      for (let c = 0; c < headers.length; c++) {
        obj[headers[c]] = rows[r][c] !== undefined ? rows[r][c] : "";
      }
      objects.push(obj);
    }
    return objects;
  }

  function parseDoubanInfoString(info, titleZh) {
    const parts = String(info || "").split(" / ").map(function (p) { return p.trim(); }).filter(Boolean);
    let year = null;
    const countries = [];
    const countryIndices = [];
    let runtime = null;
    let runtimeIdx = -1;
    const genres = [];

    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (year === null) {
        const ym = p.match(/^(\d{4})(?:-\d{2}(?:-\d{2})?)?(?:\(.*\))?$/);
        if (ym) {
          const y = parseInt(ym[1], 10);
          if (y >= 1888 && y <= 2035) year = y;
        }
      }
      const iso = NAME_TO_ISO[p];
      if (iso) {
        if (countries.indexOf(iso) === -1) countries.push(iso);
        countryIndices.push(i);
      }
      if (runtime === null) {
        const rm = p.match(/^(?:约)?(\d+)(?:-\d+)?\s*(?:分钟|分|min)(?:\(.*\))?$/i);
        if (rm) {
          const rt = parseInt(rm[1], 10);
          if (rt >= 1 && rt <= 1200) {
            runtime = rt;
            runtimeIdx = i;
          }
        }
      }
      if (DOUBAN_GENRES.has(p) && genres.indexOf(p) === -1) {
        genres.push(p);
      }
    }

    const directors = [];
    if (countryIndices.length > 0) {
      const start = Math.max.apply(null, countryIndices) + 1;
      const end = runtimeIdx > start ? runtimeIdx : parts.length;
      for (let j = start; j < end; j++) {
        const tok = parts[j];
        if (/\.(com|jp|net|org|co|uk|fr|de|it|cn|tw|hk|io|tv|film|movie|info|edu|gov|kr|be|ch|es|ru|ca|au)(\/|$)/i.test(tok) || /^https?:|^www\./i.test(tok)) {
          continue;
        }
        if (/^\d{4}(-\d{2})?(-\d{2})?(\(.*\))?$/.test(tok)) continue;
        if (/^(?:约)?\d+(?:-\d+)?\s*(?:分钟|分|min)/i.test(tok)) break;
        if (tok === titleZh || (titleZh && titleZh.length >= 2 && tok === titleZh.split(" ")[0])) break;
        if (DOUBAN_GENRES.has(tok)) break;
        if (tok.endsWith("语") || tok === "粤语" || tok === "汉语普通话" || tok === "国语" || tok === "无对白") break;
        directors.push(tok);
      }
    }

    if (year === null) {
      const m = String(info || "").match(/\b(19\d{2}|20\d{2})\b/);
      if (m) year = parseInt(m[1], 10);
    }

    return { year: year, countries: countries, director: directors.slice(0, 3).join(", "), runtime: runtime, genres: genres };
  }

  function parseCSVToFilms(csvText, hintSource) {
    const rawRows = parseCSVText(csvText);
    if (!rawRows.length) return [];
    const sample = rawRows[0];
    const isDoubanFormat = ("片名" in sample && ("影片信息" in sample || "豆瓣条目ID" in sample));
    const isImdbFormat = ("Const" in sample && ("Title" in sample || "IMDb Rating" in sample));
    const isLetterboxdFormat = ("Letterboxd URI" in sample || ("Name" in sample && "Year" in sample && ("Watched Date" in sample || "Rating" in sample || "Date" in sample)));

    return rawRows.map(function (row) {
      if (isDoubanFormat) {
        const titleZh = (row["片名"] || "").trim();
        const parsed = parseDoubanInfoString(row["影片信息"] || "", titleZh);
        const doubanId = (row["豆瓣条目ID"] || "").trim();
        return normalizeFilm({
          id: doubanId ? "db_" + doubanId : generateId("db"),
          douban_id: doubanId,
          douban_url: (row["豆瓣链接"] || "").trim() || (doubanId ? "https://movie.douban.com/subject/" + doubanId + "/" : ""),
          title_zh: titleZh,
          title_en: (row["原名/别名"] || "").trim(),
          director: parsed.director,
          year: parsed.year,
          runtime: parsed.runtime,
          countries: parsed.countries,
          genres: parsed.genres,
          status: row["状态"] || "想看",
          my_rating: row["我的评分(10分)"],
          watch_date: (row["标记日期"] || "").trim(),
          tags: (row["标签"] || "").trim().split(/[\s,，;；]+/).filter(Boolean),
          review: (row["短评"] || "").trim(),
          poster_url: (row["封面链接"] || "").trim()
        });
      }

      // IMDb official CSV export (ratings.csv / watchlist.csv / lists)
      if (isImdbFormat) {
        const imdbId = (row["Const"] || "").trim();
        const myRatingRaw = (row["Your Rating"] || "").trim();
        const titleType = (row["Title Type"] || "").toLowerCase();
        let mediaType = "movie";
        if (titleType.indexOf("tv") !== -1 || titleType.indexOf("series") !== -1 || titleType.indexOf("episode") !== -1) mediaType = "tv";
        else if (titleType.indexOf("short") !== -1) mediaType = "short";
        const isWatchlistFile = hintSource === "imdb_watchlist" || (!myRatingRaw && !row["Date Rated"]);
        return normalizeFilm({
          id: imdbId ? "imdb_" + imdbId : generateId("imdb"),
          imdb_id: imdbId,
          media_type: mediaType,
          title_zh: (row["Title"] || row["Original Title"] || "").trim(),
          title_en: (row["Original Title"] || row["Title"] || "").trim(),
          director: (row["Directors"] || "").trim(),
          year: row["Year"],
          runtime: row["Runtime (mins)"],
          genres: (row["Genres"] || "").split(",").map(function (g) { return g.trim(); }).filter(Boolean),
          status: isWatchlistFile ? "watchlist" : "watched",
          watch_date: (row["Date Rated"] || row["Created"] || "").trim().slice(0, 10),
          my_rating: myRatingRaw || null,
          tmdb_rating: row["IMDb Rating"] || null
        });
      }

      // Letterboxd official CSV export (diary.csv / watched.csv / ratings.csv / watchlist.csv / reviews.csv)
      if (isLetterboxdFormat) {
        const lbRatingRaw = parseFloat(row["Rating"]);
        // Letterboxd uses 0.5–5 stars -> convert cleanly to 0–10 scale
        const scaledRating = Number.isFinite(lbRatingRaw) ? Math.min(10, Math.round(lbRatingRaw * 2 * 10) / 10) : null;
        const rewatchFlag = String(row["Rewatch"] || "").trim().toLowerCase() === "yes";
        const isWatchlistFile = hintSource === "letterboxd_watchlist" || (
          !("Rating" in row) && !("Watched Date" in row) && !("Rewatch" in row) && !("Review" in row)
          && String(hintSource || "").indexOf("watchlist") !== -1
        );
        const lbUri = (row["Letterboxd URI"] || "").trim();
        return normalizeFilm({
          id: lbUri ? "lb_" + lbUri.replace(/[^a-zA-Z0-9]/g, "").slice(-16) : generateId("lb"),
          letterboxd_url: lbUri,
          title_zh: (row["Name"] || "").trim(),
          title_en: (row["Name"] || "").trim(),
          year: row["Year"],
          status: isWatchlistFile ? "watchlist" : (rewatchFlag ? "rewatch" : "watched"),
          rewatch_count: rewatchFlag ? 1 : 0,
          watch_date: (row["Watched Date"] || row["Date"] || "").trim().slice(0, 10),
          my_rating: scaledRating,
          tags: (row["Tags"] || "").split(",").map(function (t) { return t.trim(); }).filter(Boolean),
          review: (row["Review"] || "").trim()
        });
      }

      // Standard CineVault CSV schema
      return normalizeFilm({
        id: row.id || "",
        media_type: row.media_type || "",
        tmdb_id: row.tmdb_id,
        imdb_id: row.imdb_id,
        douban_id: row.douban_id,
        douban_url: row.douban_url,
        letterboxd_url: row.letterboxd_url || "",
        title_zh: row.title_zh || row.title || row["片名"] || "",
        title_en: row.title_en || row.original_title || "",
        director: row.director || row["导演"] || "",
        cinematographer: row.cinematographer || row["摄影"] || "",
        year: row.year || row["年份"],
        runtime: row.runtime || row["片长"],
        countries: row.countries || row.country_codes || row["国家"],
        genres: row.genres || row["类型"],
        movement: row.movement || row["电影运动"] || "",
        tags: row.tags || row["标签"],
        status: row.status || row["状态"] || "watched",
        watch_date: row.watch_date || row["观影日期"] || "",
        rewatch_count: row.rewatch_count || 0,
        my_rating: row.my_rating || row["个人评分"],
        tmdb_rating: row.tmdb_rating || row["大众评分"],
        poster_url: row.poster_url || "",
        backdrop_url: row.backdrop_url || "",
        review: row.review || row["影评"] || "",
        location: row.location || row["观影地点"] || ""
      });
    }).filter(function (f) { return Boolean(f.title_zh || f.title_en); });
  }

  function escapeCSVCell(val) {
    const str = val === null || val === undefined ? "" : String(val);
    if (/[",\r\n]/.test(str)) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  const EXPORT_COLUMNS = [
    "id", "tmdb_id", "imdb_id", "douban_id", "douban_url",
    "title_zh", "title_en", "director", "cinematographer",
    "year", "runtime", "countries", "genres", "movement", "tags",
    "status", "watch_date", "rewatch_count", "my_rating", "tmdb_rating",
    "poster_url", "backdrop_url", "review", "location"
  ];

  function filmsToCSV(films) {
    const lines = [EXPORT_COLUMNS.join(",")];
    films.forEach(function (f) {
      const row = EXPORT_COLUMNS.map(function (col) {
        const val = f[col];
        if (Array.isArray(val)) return escapeCSVCell(val.join("|"));
        return escapeCSVCell(val);
      });
      lines.push(row.join(","));
    });
    return "\uFEFF" + lines.join("\n");
  }

  // Parse Japanese Cinema Excel workbook using SheetJS (XLSX global)
  function parseLineageWorkbook(workbook) {
    if (!global.XLSX) throw new Error("SheetJS (XLSX) 库未加载，请检查网络或刷新页面。");
    const sheetNames = workbook.SheetNames || [];
    const eras = [];
    const threads = [];
    const directors = [];

    // Sheet 1 (or any sheet named 总纲/代际)
    const overviewSheetName = sheetNames.find(function (n) { return /总纲|代际|脉络/.test(n); }) || sheetNames[0];
    if (overviewSheetName) {
      const rows = global.XLSX.utils.sheet_to_json(workbook.Sheets[overviewSheetName], { header: 1, defval: "" });
      let inThreads = false;
      rows.forEach(function (r, idx) {
        if (idx === 0) return;
        const a = String(r[0] || "").trim();
        const b = String(r[1] || "").trim();
        const c = String(r[2] || "").trim();
        if (!a && !b && !c) return;
        if (a.indexOf("传承主线") !== -1) {
          inThreads = true;
          return;
        }
        if (inThreads) {
          threads.push({
            name: a,
            chain_raw: b,
            chain: b.split(/[→\->]+/).map(function (x) { return x.trim(); }).filter(Boolean),
            theme: c
          });
        } else if (a && (b || c)) {
          eras.push({
            generation: a,
            years: b,
            representatives: c.split(/[、,，]/).map(function (x) { return x.trim(); }).filter(Boolean)
          });
        }
      });
    }

    // Sheet 2 (or any sheet containing 导演 entries)
    const dirSheetName = sheetNames.find(function (n) { return /导演|条目|列表/.test(n); }) || sheetNames[1] || sheetNames[0];
    if (dirSheetName) {
      const rows = global.XLSX.utils.sheet_to_json(workbook.Sheets[dirSheetName], { header: 1, defval: "" });
      if (rows.length > 1) {
        const header = rows[0].map(function (h) { return String(h || "").trim(); });
        const idxName = Math.max(0, header.findIndex(function (h) { return /导演|姓名/.test(h); }));
        const idxLife = header.findIndex(function (h) { return /生卒/.test(h); });
        const idxGen = header.findIndex(function (h) { return /代际|时代/.test(h); });
        const idxSchool = header.findIndex(function (h) { return /流派|厂牌/.test(h); });
        const idxLineage = header.findIndex(function (h) { return /传承|脉络|师承/.test(h); });
        const idxStyle = header.findIndex(function (h) { return /风格|特点/.test(h); });
        const idxMaster = header.findIndex(function (h) { return /代表作/.test(h); });
        const filmStartCol = idxMaster >= 0 ? idxMaster + 1 : 7;

        for (let i = 1; i < rows.length; i++) {
          const r = rows[i];
          const name = String(r[idxName] || "").trim();
          if (!name) continue;
          const masterRaw = idxMaster >= 0 ? String(r[idxMaster] || "").trim() : "";
          const masterpieces = [];
          const regex = /《([^》]+)》/g;
          let m;
          while ((m = regex.exec(masterRaw)) !== null) {
            masterpieces.push(m[1].trim());
          }
          if (!masterpieces.length && masterRaw) {
            masterRaw.split(/[、,，/]/).forEach(function (t) {
              if (t.trim()) masterpieces.push(t.trim());
            });
          }

          const filmography = [];
          for (let c = filmStartCol; c < r.length; c++) {
            const rawWork = String(r[c] || "").trim();
            if (!rawWork) continue;
            const wm = rawWork.match(/^(.*?)\s*\((\d{4}\??)\)$/);
            if (wm) {
              const yr = parseInt(wm[2].replace("?", ""), 10);
              filmography.push({ title: wm[1].trim(), year: Number.isFinite(yr) ? yr : null, raw: rawWork });
            } else {
              filmography.push({ title: rawWork, year: null, raw: rawWork });
            }
          }

          directors.push({
            id: "jp_dir_" + i,
            name: name,
            lifespan: idxLife >= 0 ? String(r[idxLife] || "").trim() : "",
            generation: idxGen >= 0 ? String(r[idxGen] || "").trim() : "其他",
            school: idxSchool >= 0 ? String(r[idxSchool] || "").trim() : "",
            lineage: idxLineage >= 0 ? String(r[idxLineage] || "").trim() : "",
            style: idxStyle >= 0 ? String(r[idxStyle] || "").trim() : "",
            masterpieces_raw: masterRaw,
            masterpieces: masterpieces,
            filmography: filmography
          });
        }
      }
    }

    return {
      source_file: "已导入谱系表 (" + new Date().toLocaleDateString("zh-CN") + ")",
      eras: eras,
      threads: threads,
      directors: directors
    };
  }

  function getDecade(year) {
    if (!year || !Number.isFinite(Number(year))) return null;
    const y = Number(year);
    if (y < 1950) return "pre50s";
    const d = Math.floor((y % 100) / 10) * 10;
    const map = { 50: "50s", 60: "60s", 70: "70s", 80: "80s", 90: "90s", 0: "00s", 10: "10s", 20: "20s" };
    return map[d] || "20s";
  }

  global.CineSchema = {
    COUNTRY_META: COUNTRY_META,
    NUM_TO_ISO: NUM_TO_ISO,
    NAME_TO_ISO: NAME_TO_ISO,
    FILM_MOVEMENTS: FILM_MOVEMENTS,
    STATUS_LABELS: STATUS_LABELS,
    EXPORT_COLUMNS: EXPORT_COLUMNS,
    normalizeCountryCode: normalizeCountryCode,
    getCountryLabel: getCountryLabel,
    normalizeNameForMatch: normalizeNameForMatch,
    generateId: generateId,
    normalizeStatus: normalizeStatus,
    isWatchedStatus: isWatchedStatus,
    normalizeFilm: normalizeFilm,
    parseCSVToFilms: parseCSVToFilms,
    filmsToCSV: filmsToCSV,
    parseLineageWorkbook: parseLineageWorkbook,
    getDecade: getDecade
  };
})(window);
