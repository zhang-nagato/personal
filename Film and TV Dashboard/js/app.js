/* ==========================================================================
   CineVault — Main SPA Controller
   Orchestrates KPI Row, Gallery, Detail Drawer, CRUD Modals, Settings,
   TMDB Live Hydration, CSV/JSON Import-Export, and Two-Way GitHub Sync.
   ========================================================================== */
(function (global) {
  "use strict";

  const CURRENT_YEAR = new Date().getFullYear();

  const appState = {
    films: [],
    lineage: { source_file: "", eras: [], threads: [], directors: [] },
    settings: null,
    syncMeta: null,
    activeTab: "gallery", // gallery | analytics | watchlist | jphub
    kpiScope: "all",      // all | year
    // Gallery filters
    filters: {
      search: "",
      status: "watched", // default to watched so gallery showcases rated films; user can switch to all/watchlist
      decade: "all",
      director: "all",
      country: "all",
      movement: "all",
      cinematographer: "all",
      sort: "watch_date_desc"
    },
    galleryPage: 1,
    galleryPageSize: 36,
    // Analytics sub-controls
    analytics: {
      yearMode: "decade", // decade | year
      creatorRole: "director", // director | cinematographer
      creatorSort: "count" // count | rating
    },
    activeFilmId: null,
    editingFilmId: null,
    modalSearchSource: "tmdb", // tmdb | imdb | anime | letterboxd | douban
    modalDraftExtra: {},       // preserves letterboxd_url / douban_id / douban_url / overview from multi-source autofill
    tmdbModalResults: [],
    hydratingIds: new Set(),
    batchAbort: false,
    batchRunning: false,
    autoSyncTimer: null,
    pendingSyncScope: { films: false, lineage: false }
  };

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(message, type) {
    const stack = document.getElementById("toast-stack");
    if (!stack) return;
    const el = document.createElement("div");
    el.className = "toast-item " + (type || "info");
    el.textContent = message;
    stack.appendChild(el);
    setTimeout(function () {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s ease";
      setTimeout(function () { el.remove(); }, 260);
    }, 3600);
  }

  // ==================== Persistence + GitHub Sync Trigger ====================
  async function persistFilms(reason, markDirty) {
    await global.CineStorage.saveFilms(appState.films);
    if (markDirty !== false) {
      appState.syncMeta.dirtyCount = (appState.syncMeta.dirtyCount || 0) + 1;
      appState.pendingSyncScope.films = true;
      global.CineStorage.saveSyncMeta(appState.syncMeta);
      updateSyncPill();
      scheduleAutoGitHubSync(reason);
    }
  }

  async function persistLineage(reason) {
    await global.CineStorage.saveLineage(appState.lineage);
    appState.syncMeta.dirtyCount = (appState.syncMeta.dirtyCount || 0) + 1;
    appState.pendingSyncScope.lineage = true;
    global.CineStorage.saveSyncMeta(appState.syncMeta);
    updateSyncPill();
    scheduleAutoGitHubSync(reason);
  }

  function scheduleAutoGitHubSync(reason) {
    const gh = appState.settings && appState.settings.github;
    if (!gh || !gh.autoSync || !global.CineGitHubSync.isConfigured(gh)) return;
    if (appState.autoSyncTimer) clearTimeout(appState.autoSyncTimer);
    appState.autoSyncTimer = setTimeout(function () {
      const scope = {
        syncFilms: appState.pendingSyncScope.films || !appState.pendingSyncScope.lineage,
        syncLineage: appState.pendingSyncScope.lineage
      };
      runGitHubPush(reason || "auto sync web edits", true, scope);
    }, 1500);
  }

  function updateSyncPill(overrideState, customLabel) {
    const pill = document.getElementById("btn-sync-pill");
    if (!pill) return;
    const configured = global.CineGitHubSync.isConfigured(appState.settings.github);
    pill.classList.remove("synced", "dirty", "syncing", "error");

    if (overrideState === "syncing") {
      pill.classList.add("syncing");
      pill.innerHTML = '<span class="sync-dot"></span> 同步中...';
      return;
    }
    if (overrideState === "error") {
      pill.classList.add("error");
      pill.innerHTML = '<span class="sync-dot"></span> ' + escapeHtml(customLabel || "同步失败");
      return;
    }
    if (!configured) {
      pill.innerHTML = '<span class="sync-dot"></span> GitHub 未配置';
      return;
    }
    const dirty = appState.syncMeta.dirtyCount || 0;
    if (dirty > 0) {
      pill.classList.add("dirty");
      pill.innerHTML = '<span class="sync-dot"></span> 推送到 GitHub (' + dirty + ')';
    } else {
      pill.classList.add("synced");
      pill.innerHTML = '<span class="sync-dot"></span> GitHub 已同步';
    }
  }

  async function runGitHubPush(reason, silent, scopeOptions) {
    if (!global.CineGitHubSync.isConfigured(appState.settings.github)) {
      openSettingsModal("github");
      showToast("请先填写 GitHub 仓库信息与 PAT Token", "info");
      return;
    }
    updateSyncPill("syncing");
    try {
      const meta = await global.CineGitHubSync.pushAll(appState.settings, appState.films, appState.lineage, reason, scopeOptions);
      appState.syncMeta = meta;
      appState.pendingSyncScope.films = false;
      appState.pendingSyncScope.lineage = false;
      updateSyncPill();
      renderGitHubStatusInSettings();
      showToast(silent ? "改动已自动同步到 GitHub 仓库" : "已成功同步最新观影数据到 GitHub 仓库！", "success");
    } catch (err) {
      updateSyncPill("error", "推送失败");
      showToast(err.message, "error");
    }
  }

  async function runGitHubPull() {
    if (!global.CineGitHubSync.isConfigured(appState.settings.github)) {
      showToast("请先配置 GitHub 仓库信息与 PAT Token", "error");
      return;
    }
    updateSyncPill("syncing");
    try {
      const res = await global.CineGitHubSync.pullAll(appState.settings);
      let summary = [];
      if (res.films) {
        const merged = global.CineStorage.mergeFilms(appState.films, res.films);
        appState.films = merged.films;
        await global.CineStorage.saveFilms(appState.films);
        summary.push("新增 " + merged.stats.added + " / 更新 " + merged.stats.updated + " 部");
      }
      if (res.lineage) {
        appState.lineage = res.lineage;
        await global.CineStorage.saveLineage(appState.lineage);
        summary.push("已更新日影谱系 (" + res.lineage.directors.length + " 位)");
      }
      appState.syncMeta.dirtyCount = 0;
      appState.syncMeta.lastSyncedAt = new Date().toISOString();
      global.CineStorage.saveSyncMeta(appState.syncMeta);
      updateSyncPill();
      renderAll();
      renderGitHubStatusInSettings();
      showToast("已从 GitHub 拉取并智能合并：" + (summary.join("，") || "无新变更"), "success");
    } catch (err) {
      updateSyncPill("error", "拉取失败");
      showToast(err.message, "error");
    }
  }

  // ==================== Module A: KPI Row ====================
  function renderKPIs() {
    const scopeYear = appState.kpiScope === "year" ? CURRENT_YEAR : null;
    const allWatched = appState.films.filter(function (f) { return global.CineSchema.isWatchedStatus(f.status); });
    const scopedWatched = scopeYear
      ? allWatched.filter(function (f) { return f.watch_date && f.watch_date.startsWith(String(scopeYear)); })
      : allWatched;
    const thisYearWatched = allWatched.filter(function (f) {
      return f.watch_date && f.watch_date.startsWith(String(CURRENT_YEAR));
    });

    const totalRewatches = scopedWatched.reduce(function (sum, f) { return sum + (f.rewatch_count || 0); }, 0);
    const totalMinutes = scopedWatched.reduce(function (sum, f) { return sum + (f.runtime || 0); }, 0);
    const totalHours = (totalMinutes / 60).toFixed(1);
    const totalDays = (totalMinutes / 1440).toFixed(1);
    const avgRuntime = scopedWatched.length ? Math.round(totalMinutes / scopedWatched.length) : 0;

    // Ratings comparison
    const myRated = scopedWatched.filter(function (f) { return f.my_rating !== null && f.my_rating !== undefined; });
    const myAvg = myRated.length
      ? myRated.reduce(function (s, f) { return s + f.my_rating; }, 0) / myRated.length
      : null;

    const paired = myRated.filter(function (f) { return f.tmdb_rating !== null && f.tmdb_rating !== undefined && f.tmdb_rating > 0; });
    const pairedMyAvg = paired.length
      ? paired.reduce(function (s, f) { return s + f.my_rating; }, 0) / paired.length
      : null;
    const pubAvg = paired.length
      ? paired.reduce(function (s, f) { return s + f.tmdb_rating; }, 0) / paired.length
      : null;
    const diff = (pairedMyAvg !== null && pubAvg !== null) ? (pairedMyAvg - pubAvg) : null;

    const goal = appState.settings.annualGoal || 120;
    const goalPct = Math.min(100, Math.round((thisYearWatched.length / goal) * 100));
    const watchlistCount = appState.films.filter(function (f) { return f.status === "watchlist"; }).length;

    // 1. Cumulative watched
    document.getElementById("kpi-watched-val").textContent = scopedWatched.length.toLocaleString();
    document.getElementById("kpi-watched-sub").innerHTML =
      '<span>重刷 <strong>' + totalRewatches + '</strong> 次</span>'
      + '<span>想看 <strong>' + watchlistCount.toLocaleString() + '</strong> 部</span>';

    // 2. Annual goal progress
    document.getElementById("kpi-year-val").textContent = thisYearWatched.length;
    document.getElementById("kpi-year-goal-btn").innerHTML = '/ ' + goal + ' 部 <i data-lucide="pencil" style="width:11px;height:11px"></i>';
    document.getElementById("kpi-year-bar").style.width = goalPct + "%";
    document.getElementById("kpi-year-sub").innerHTML =
      '<span>' + CURRENT_YEAR + ' 年度进度</span><strong class="tabular-nums">' + goalPct + '%</strong>';

    // 3. Total runtime
    document.getElementById("kpi-hours-val").textContent = Number(totalHours).toLocaleString();
    document.getElementById("kpi-hours-sub").innerHTML =
      '<span>等效 <strong>' + totalDays + '</strong> 天</span>'
      + '<span>均片长 <strong>' + avgRuntime + '</strong> 分钟</span>';

    // 4. Personal vs Public rating harshness
    document.getElementById("kpi-rating-val").textContent = myAvg !== null ? myAvg.toFixed(2) : "—";
    let badgeHtml = '<span class="harshness-badge neutral">待补全大众分</span>';
    if (diff !== null) {
      const sign = diff > 0 ? "+" : "";
      if (diff <= -0.15) {
        badgeHtml = '<span class="harshness-badge strict tabular-nums">' + sign + diff.toFixed(2) + ' 严苛</span>';
      } else if (diff >= 0.15) {
        badgeHtml = '<span class="harshness-badge generous tabular-nums">' + sign + diff.toFixed(2) + ' 宽容</span>';
      } else {
        badgeHtml = '<span class="harshness-badge neutral tabular-nums">' + sign + diff.toFixed(2) + ' 客观</span>';
      }
    }
    document.getElementById("kpi-rating-sub").innerHTML =
      '<span>大众均分 <strong class="tabular-nums">' + (pubAvg !== null ? pubAvg.toFixed(2) : "—") + '</strong> (' + paired.length + '部)</span>'
      + badgeHtml;
  }

  // ==================== Module B: Poster Gallery ====================
  function populateGalleryFilterDropdowns() {
    const dirCounts = {};
    const countryCounts = {};
    const movementCounts = {};

    appState.films.forEach(function (f) {
      if (f.director) {
        f.director.split(/[,，/]+/).map(function (x) { return x.trim(); }).filter(Boolean).forEach(function (d) {
          dirCounts[d] = (dirCounts[d] || 0) + 1;
        });
      }
      (f.countries || []).forEach(function (c) {
        countryCounts[c] = (countryCounts[c] || 0) + 1;
      });
      if (f.movement) {
        movementCounts[f.movement] = (movementCounts[f.movement] || 0) + 1;
      }
    });

    const dirSel = document.getElementById("filter-director");
    if (dirSel) {
      const topDirs = Object.entries(dirCounts).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 80);
      if (appState.filters.director !== "all" && !topDirs.some(function (x) { return x[0] === appState.filters.director; })) {
        topDirs.unshift([appState.filters.director, dirCounts[appState.filters.director] || 1]);
      }
      dirSel.innerHTML = '<option value="all">全部导演</option>' + topDirs.map(function (entry) {
        return '<option value="' + escapeHtml(entry[0]) + '"' + (appState.filters.director === entry[0] ? " selected" : "") + '>'
          + escapeHtml(entry[0]) + ' (' + entry[1] + ')</option>';
      }).join("");
    }

    const countrySel = document.getElementById("filter-country");
    if (countrySel) {
      const topC = Object.entries(countryCounts).sort(function (a, b) { return b[1] - a[1]; });
      countrySel.innerHTML = '<option value="all">全部国家/地区</option>' + topC.map(function (entry) {
        return '<option value="' + escapeHtml(entry[0]) + '"' + (appState.filters.country === entry[0] ? " selected" : "") + '>'
          + escapeHtml(global.CineSchema.getCountryLabel(entry[0])) + ' (' + entry[1] + ')</option>';
      }).join("");
    }

    const movSel = document.getElementById("filter-movement");
    if (movSel) {
      const topM = Object.entries(movementCounts).sort(function (a, b) { return b[1] - a[1]; });
      movSel.innerHTML = '<option value="all">全部流派/电影运动</option>' + topM.map(function (entry) {
        return '<option value="' + escapeHtml(entry[0]) + '"' + (appState.filters.movement === entry[0] ? " selected" : "") + '>'
          + escapeHtml(entry[0]) + ' (' + entry[1] + ')</option>';
      }).join("");
    }

    // Sync simple selects
    const statusSel = document.getElementById("filter-status");
    const decSel = document.getElementById("filter-decade");
    const sortSel = document.getElementById("filter-sort");
    if (statusSel) statusSel.value = appState.filters.status;
    if (decSel) decSel.value = appState.filters.decade;
    if (sortSel) sortSel.value = appState.filters.sort;
  }

  function getFilteredGalleryFilms() {
    const flt = appState.filters;
    const q = flt.search.trim().toLowerCase();

    const list = appState.films.filter(function (f) {
      if (flt.status !== "all") {
        if (flt.status === "watched" && !global.CineSchema.isWatchedStatus(f.status)) return false;
        else if (flt.status === "rewatch" && f.status !== "rewatch" && !(f.rewatch_count > 0)) return false;
        else if (flt.status !== "watched" && flt.status !== "rewatch" && f.status !== flt.status) return false;
      }
      if (flt.decade !== "all" && global.CineSchema.getDecade(f.year) !== flt.decade) return false;
      if (flt.country !== "all" && (!f.countries || f.countries.indexOf(flt.country) === -1)) return false;
      if (flt.movement !== "all" && f.movement !== flt.movement) return false;
      if (flt.director !== "all") {
        const targetNorm = global.CineSchema.normalizeNameForMatch(flt.director);
        const dirNorm = global.CineSchema.normalizeNameForMatch(f.director);
        if (!dirNorm || dirNorm.indexOf(targetNorm) === -1) return false;
      }
      if (flt.cinematographer !== "all") {
        const dpNorm = (f.cinematographer || "").toLowerCase();
        if (dpNorm.indexOf(flt.cinematographer.toLowerCase()) === -1) return false;
      }
      if (q) {
        const hay = [
          f.title_zh, f.title_en, f.director, f.cinematographer,
          f.review, f.movement, f.location,
          (f.tags || []).join(" "), (f.genres || []).join(" ")
        ].join(" ").toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    list.sort(function (a, b) {
      switch (flt.sort) {
        case "watch_date_asc":
          return (a.watch_date || "9999-99-99").localeCompare(b.watch_date || "9999-99-99") || (b.my_rating || 0) - (a.my_rating || 0);
        case "rating_desc":
          return (b.my_rating || -1) - (a.my_rating || -1) || (b.watch_date || "").localeCompare(a.watch_date || "");
        case "year_desc":
          return (b.year || 0) - (a.year || 0);
        case "year_asc":
          return (a.year || 9999) - (b.year || 9999);
        case "runtime_desc":
          return (b.runtime || 0) - (a.runtime || 0);
        case "watch_date_desc":
        default:
          return (b.watch_date || "").localeCompare(a.watch_date || "") || (b.my_rating || 0) - (a.my_rating || 0);
      }
    });

    return list;
  }

  function renderActiveFilterChips() {
    const container = document.getElementById("active-filter-chips");
    if (!container) return;
    const chips = [];
    const flt = appState.filters;

    if (flt.search.trim()) chips.push({ key: "search", label: "关键词: " + flt.search.trim() });
    if (flt.decade !== "all") chips.push({ key: "decade", label: "年代: " + (flt.decade === "pre50s" ? "50s 以前" : flt.decade) });
    if (flt.director !== "all") chips.push({ key: "director", label: "导演: " + flt.director });
    if (flt.cinematographer !== "all") chips.push({ key: "cinematographer", label: "摄影师: " + flt.cinematographer });
    if (flt.country !== "all") chips.push({ key: "country", label: "国家: " + global.CineSchema.getCountryLabel(flt.country) });
    if (flt.movement !== "all") chips.push({ key: "movement", label: "流派: " + flt.movement });

    if (!chips.length) {
      container.innerHTML = "";
      return;
    }

    container.innerHTML = chips.map(function (c) {
      return '<span class="filter-chip">' + escapeHtml(c.label)
        + '<button data-clear-filter="' + c.key + '" title="清除"><i data-lucide="x" style="width:12px;height:12px"></i></button>'
        + '</span>';
    }).join("") + '<button class="btn btn-sm btn-ghost" id="btn-reset-all-filters">重置全部筛选</button>';

    container.querySelectorAll("[data-clear-filter]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const k = btn.getAttribute("data-clear-filter");
        appState.filters[k] = k === "search" ? "" : "all";
        if (k === "search") {
          const inp = document.getElementById("gallery-search");
          if (inp) inp.value = "";
        }
        appState.galleryPage = 1;
        renderGallery();
      });
    });

    const resetBtn = document.getElementById("btn-reset-all-filters");
    if (resetBtn) {
      resetBtn.addEventListener("click", function () {
        appState.filters = {
          search: "", status: "all", decade: "all", director: "all",
          country: "all", movement: "all", cinematographer: "all", sort: "watch_date_desc"
        };
        const inp = document.getElementById("gallery-search");
        if (inp) inp.value = "";
        appState.galleryPage = 1;
        renderGallery();
      });
    }
  }

  function renderGallery() {
    populateGalleryFilterDropdowns();
    renderActiveFilterChips();

    const filtered = getFilteredGalleryFilms();
    const totalPages = Math.max(1, Math.ceil(filtered.length / appState.galleryPageSize));
    if (appState.galleryPage > totalPages) appState.galleryPage = totalPages;
    const start = (appState.galleryPage - 1) * appState.galleryPageSize;
    const pageSlice = filtered.slice(start, start + appState.galleryPageSize);

    const countEl = document.getElementById("gallery-result-count");
    if (countEl) {
      countEl.innerHTML = '共匹配 <strong class="tabular-nums">' + filtered.length.toLocaleString() + '</strong> 部影片';
    }

    const grid = document.getElementById("poster-grid");
    if (grid) {
      if (!pageSlice.length) {
        grid.innerHTML = '<div class="bento-card empty-state span-12" style="grid-column:1/-1">没有符合当前筛选条件的影片。可切换状态为「全部」或点击「+ 添加影片」。</div>';
      } else {
        grid.innerHTML = pageSlice.map(function (f, idx) {
          const tone = "tone-" + ((idx + (f.year || 0)) % 4);
          const ratingCls = f.my_rating >= 9 ? "high" : f.my_rating >= 7 ? "mid" : "low";
          const countryTag = (f.countries && f.countries[0]) ? f.countries[0] : "";

          return '<article class="poster-card" data-film-id="' + escapeHtml(f.id) + '">'
            + '<div class="poster-media">'
            +   (f.poster_url
                  ? '<img src="' + escapeHtml(f.poster_url) + '" loading="lazy" alt="' + escapeHtml(f.title_zh) + '" />'
                  : '<div class="typographic-poster ' + tone + '">'
                    + '<div class="tp-top"><span class="tabular-nums">' + escapeHtml(f.year || "ARCHIVE") + '</span><span>' + escapeHtml(countryTag) + '</span></div>'
                    + '<div class="tp-center"><div class="tp-title">' + escapeHtml(f.title_zh || f.title_en) + '</div>'
                    +   (f.title_en && f.title_en !== f.title_zh ? '<div class="tp-orig">' + escapeHtml(f.title_en) + '</div>' : '')
                    + '</div>'
                    + '<div class="tp-bottom">' + escapeHtml(f.director || (f.genres || []).slice(0, 2).join(" / ") || "Cinema") + '</div>'
                    + '</div>')
            +   '<div class="badge-left-stack">'
            +     (f.rewatch_count > 0 ? '<span class="badge-rewatch tabular-nums">↻ ×' + f.rewatch_count + '</span>' : '')
            +     (f.status === "watchlist" ? '<span class="badge-status-chip">想看</span>' : '')
            +     (f.status === "watching" ? '<span class="badge-status-chip">在看</span>' : '')
            +   '</div>'
            +   (f.my_rating !== null && f.my_rating !== undefined
                  ? '<span class="badge-rating ' + ratingCls + ' tabular-nums">' + f.my_rating.toFixed(1) + '</span>'
                  : '')
            + '</div>'
            + '<div class="poster-body">'
            +   '<div class="poster-title" title="' + escapeHtml(f.title_zh || f.title_en) + '">' + escapeHtml(f.title_zh || f.title_en) + '</div>'
            +   '<div class="poster-meta">'
            +     '<span class="poster-dir" title="' + escapeHtml(f.director) + '">' + escapeHtml(f.director || "未知导演") + '</span>'
            +     '<span class="tabular-nums">' + escapeHtml(f.year || "—") + '</span>'
            +   '</div>'
            + '</div>'
            + '</article>';
        }).join("");

        grid.querySelectorAll(".poster-card").forEach(function (card) {
          card.addEventListener("click", function () {
            openMovieDrawer(card.getAttribute("data-film-id"));
          });
        });
      }
    }

    // Pagination bar
    const pagBar = document.getElementById("gallery-pagination");
    if (pagBar) {
      pagBar.innerHTML = ''
        + '<button class="btn btn-sm btn-secondary" id="gal-prev"' + (appState.galleryPage <= 1 ? " disabled" : "") + '><i data-lucide="chevron-left"></i> 上一页</button>'
        + '<span class="tabular-nums" style="color:var(--text-secondary);font-size:12.5px">第 ' + appState.galleryPage + ' / ' + totalPages + ' 页</span>'
        + '<button class="btn btn-sm btn-secondary" id="gal-next"' + (appState.galleryPage >= totalPages ? " disabled" : "") + '>下一页 <i data-lucide="chevron-right"></i></button>';

      const prev = document.getElementById("gal-prev");
      const next = document.getElementById("gal-next");
      if (prev) prev.addEventListener("click", function () { if (appState.galleryPage > 1) { appState.galleryPage--; renderGallery(); window.scrollTo({ top: 0, behavior: "smooth" }); } });
      if (next) next.addEventListener("click", function () { if (appState.galleryPage < totalPages) { appState.galleryPage++; renderGallery(); window.scrollTo({ top: 0, behavior: "smooth" }); } });
    }

    if (global.lucide) global.lucide.createIcons();

    // Gently auto-hydrate visible posters on current page if enabled and TMDB token configured
    if (appState.settings.autoHydrateVisible && global.CineTMDB.getAuth(appState.settings).configured) {
      hydrateSliceInBackground(pageSlice.slice(0, 12));
    }
  }

  // ==================== Background & Batch TMDB Hydration ====================
  async function hydrateSingleFilm(filmId, notify) {
    const idx = appState.films.findIndex(function (f) { return f.id === filmId; });
    if (idx === -1) return false;
    if (appState.hydratingIds.has(filmId)) return false;
    if (!global.CineTMDB.getAuth(appState.settings).configured) return false;

    appState.hydratingIds.add(filmId);
    try {
      const patch = await global.CineTMDB.enrichFilm(appState.films[idx], appState.settings);
      if (patch) {
        appState.films[idx] = Object.assign({}, appState.films[idx], patch);
        await persistFilms("hydrate metadata for " + (appState.films[idx].title_zh || appState.films[idx].title_en), false);
        // Update matching card image in DOM without jarring full re-render
        const card = document.querySelector('.poster-card[data-film-id="' + CSS.escape(filmId) + '"] .poster-media');
        if (card && patch.poster_url) {
          const existingImg = card.querySelector("img");
          if (!existingImg) {
            const tp = card.querySelector(".typographic-poster");
            if (tp) {
              const img = document.createElement("img");
              img.src = patch.poster_url;
              img.alt = appState.films[idx].title_zh || "";
              tp.replaceWith(img);
            }
          }
        }
        if (appState.activeFilmId === filmId) renderMovieDrawerContent(appState.films[idx]);
        if (appState.activeTab === "watchlist") renderWatchlistView();
        renderKPIs();
        if (notify) showToast("已从 TMDB 补全《" + appState.films[idx].title_zh + "》海报与主创评分", "success");
        return true;
      }
    } catch (e) {
      if (notify) showToast("TMDB 补全失败：" + e.message, "error");
    } finally {
      appState.hydratingIds.delete(filmId);
    }
    return false;
  }

  async function hydrateSliceInBackground(filmsSlice) {
    if (appState.batchRunning) return;
    const targets = filmsSlice.filter(function (f) {
      return !f.poster_url && !appState.hydratingIds.has(f.id);
    });
    if (!targets.length) return;

    // Sequential gentle pacing (2 concurrent max) so UI stays silky smooth
    for (let i = 0; i < targets.length; i += 2) {
      const chunk = targets.slice(i, i + 2);
      await Promise.all(chunk.map(function (f) { return hydrateSingleFilm(f.id, false); }));
      await new Promise(function (r) { setTimeout(r, 220); });
    }
  }

  async function runBatchEnrich(limitCount) {
    if (!global.CineTMDB.getAuth(appState.settings).configured) {
      openSettingsModal("tmdb");
      showToast("请先配置 TMDB API Token", "error");
      return;
    }
    if (appState.batchRunning) {
      showToast("批量补全任务正在进行中...", "info");
      return;
    }

    // Prioritize watched films missing poster, tmdb_rating, or cinematographer
    const allCandidates = appState.films
      .filter(function (f) {
        return global.CineSchema.isWatchedStatus(f.status) && (!f.poster_url || !f.tmdb_rating || !f.cinematographer);
      })
      .sort(function (a, b) { return (b.watch_date || "").localeCompare(a.watch_date || ""); });
    const candidates = (limitCount === Infinity || limitCount === "all")
      ? allCandidates
      : allCandidates.slice(0, limitCount || 30);

    if (!candidates.length) {
      showToast("所有已看影片的 TMDB 元数据已完整！", "success");
      return;
    }

    appState.batchRunning = true;
    appState.batchAbort = false;
    const bar = document.getElementById("enrich-floating-bar");
    const labelEl = document.getElementById("enrich-progress-text");
    const fillEl = document.getElementById("enrich-progress-fill");
    if (bar) bar.classList.add("open");

    let done = 0;
    let updated = 0;

    for (let i = 0; i < candidates.length; i++) {
      if (appState.batchAbort) break;
      const f = candidates[i];
      if (labelEl) labelEl.textContent = "TMDB 补全中 (" + (i + 1) + "/" + candidates.length + ")：《" + (f.title_zh || f.title_en) + "》";
      if (fillEl) fillEl.style.width = Math.round(((i + 1) / candidates.length) * 100) + "%";
      const ok = await hydrateSingleFilm(f.id, false);
      if (ok) updated++;
      done++;
      await new Promise(function (r) { setTimeout(r, 160); });
    }

    appState.batchRunning = false;
    if (bar) bar.classList.remove("open");
    if (updated > 0) {
      appState.syncMeta.dirtyCount = (appState.syncMeta.dirtyCount || 0) + 1;
      global.CineStorage.saveSyncMeta(appState.syncMeta);
      updateSyncPill();
    }
    renderAll();
    showToast("TMDB 批量补全完成：处理 " + done + " 部，成功更新 " + updated + " 部影片！", "success");
  }

  // ==================== Movie Detail Drawer ====================
  function openMovieDrawer(filmId) {
    const film = appState.films.find(function (f) { return f.id === filmId; });
    if (!film) return;
    appState.activeFilmId = filmId;
    renderMovieDrawerContent(film);
    document.getElementById("movie-drawer-backdrop").classList.add("open");
    document.getElementById("movie-detail-drawer").classList.add("open");

    // Auto-enrich when user opens a film missing backdrop/cinematographer/tmdb_rating
    if ((!film.backdrop_url || !film.cinematographer || !film.tmdb_rating) && global.CineTMDB.getAuth(appState.settings).configured) {
      hydrateSingleFilm(film.id, false);
    }
  }

  function closeMovieDrawer() {
    appState.activeFilmId = null;
    document.getElementById("movie-drawer-backdrop").classList.remove("open");
    document.getElementById("movie-detail-drawer").classList.remove("open");
  }

  function renderMovieDrawerContent(f) {
    const drawer = document.getElementById("movie-detail-drawer");
    if (!drawer) return;

    const heroBg = f.backdrop_url ? ' style="background-image:url(\'' + escapeHtml(f.backdrop_url) + '\')"' : "";
    const countriesText = (f.countries || []).map(global.CineSchema.getCountryLabel).join(" / ") || "未知";
    const statusLabel = global.CineSchema.STATUS_LABELS[f.status] || f.status;

    let diffHtml = '<span class="harshness-badge neutral">暂无差值</span>';
    if (f.my_rating !== null && f.tmdb_rating !== null && f.tmdb_rating > 0) {
      const diff = f.my_rating - f.tmdb_rating;
      const sign = diff > 0 ? "+" : "";
      const cls = diff >= 0.4 ? "generous" : diff <= -0.4 ? "strict" : "neutral";
      diffHtml = '<span class="harshness-badge ' + cls + ' tabular-nums">' + sign + diff.toFixed(1) + '</span>';
    }

    const qEnc = encodeURIComponent(f.title_en || f.title_zh);
    const zhEnc = encodeURIComponent(f.title_zh || f.title_en);
    const lbUrl = f.letterboxd_url || ("https://letterboxd.com/search/" + qEnc + "/");
    const imdbUrl = f.imdb_id ? ("https://www.imdb.com/title/" + encodeURIComponent(f.imdb_id) + "/") : ("https://www.imdb.com/find/?q=" + qEnc);
    const doubanUrl = f.douban_url || ("https://search.douban.com/movie/subject_search?search_text=" + zhEnc);
    const tmdbPath = f.media_type === "tv" ? "tv" : "movie";
    const tmdbUrl = f.tmdb_id ? ("https://www.themoviedb.org/" + tmdbPath + "/" + f.tmdb_id) : ("https://www.themoviedb.org/search?query=" + zhEnc);

    drawer.innerHTML = ''
      + '<div class="movie-hero"' + heroBg + '>'
      +   '<div class="movie-hero-top">'
      +     '<span class="pill-badge">' + escapeHtml(statusLabel) + (f.rewatch_count > 0 ? ' · 重刷 ×' + f.rewatch_count : '') + '</span>'
      +     '<div style="display:flex;gap:8px">'
      +       '<button class="btn btn-sm btn-secondary" id="drawer-tmdb-refresh" title="从 TMDB 补全此片"><i data-lucide="sparkles"></i> TMDB 补全</button>'
      +       '<button class="btn-icon" id="close-movie-drawer"><i data-lucide="x"></i></button>'
      +     '</div>'
      +   '</div>'
      +   '<div class="movie-hero-content">'
      +     '<div class="movie-hero-poster">'
      +       (f.poster_url
                ? '<img src="' + escapeHtml(f.poster_url) + '" alt="' + escapeHtml(f.title_zh) + '" />'
                : '<div class="typographic-poster mini"><span>' + escapeHtml(f.year || "") + '</span><strong>' + escapeHtml(f.title_zh || f.title_en) + '</strong></div>')
      +     '</div>'
      +     '<div class="movie-hero-titles">'
      +       '<h2>' + escapeHtml(f.title_zh || f.title_en) + '</h2>'
      +       (f.title_en && f.title_en !== f.title_zh ? '<div class="movie-hero-orig">' + escapeHtml(f.title_en) + '</div>' : '')
      +       '<div class="movie-hero-pills">'
      +         (f.year ? '<span class="pill-badge tabular-nums">' + f.year + '</span>' : '')
      +         (f.runtime ? '<span class="pill-badge tabular-nums">' + f.runtime + ' 分钟</span>' : '')
      +         '<span class="pill-badge">' + escapeHtml(countriesText) + '</span>'
      +       '</div>'
      +     '</div>'
      +   '</div>'
      + '</div>'

      + '<div class="drawer-body">'
      +   '<div class="rating-compare-box">'
      +     '<div class="rc-col"><span>个人评分</span><strong class="accent tabular-nums">' + (f.my_rating !== null ? f.my_rating.toFixed(1) : "—") + '</strong></div>'
      +     '<div class="rc-col"><span>TMDB 大众评分</span><strong class="tabular-nums">' + (f.tmdb_rating !== null ? f.tmdb_rating.toFixed(1) : "—") + '</strong></div>'
      +     '<div>' + diffHtml + '</div>'
      +   '</div>'

      +   '<div class="credits-grid">'
      +     '<div class="credit-item"><label>导演 Director</label>'
      +       (f.director ? '<button class="credit-link" data-jump-dir="' + escapeHtml(f.director.split(",")[0].trim()) + '">' + escapeHtml(f.director) + '</button>' : '<div class="credit-val">—</div>')
      +     '</div>'
      +     '<div class="credit-item"><label>摄影指导 Cinematographer</label>'
      +       (f.cinematographer ? '<button class="credit-link" data-jump-dp="' + escapeHtml(f.cinematographer.split(",")[0].trim()) + '">' + escapeHtml(f.cinematographer) + '</button>' : '<div class="credit-val" style="color:var(--text-muted)">待补全</div>')
      +     '</div>'
      +     '<div class="credit-item"><label>观影日期</label><div class="credit-val tabular-nums">' + escapeHtml(f.watch_date || "未记录") + '</div></div>'
      +     '<div class="credit-item"><label>观影地点 / 媒介</label><div class="credit-val">' + escapeHtml(f.location || "未填写") + '</div></div>'
      +   '</div>'

      +   '<div class="tags-row">'
      +     (f.movement ? '<span class="tag-chip movement">' + escapeHtml(f.movement) + '</span>' : '')
      +     (f.genres || []).map(function (g) { return '<span class="tag-chip">' + escapeHtml(g) + '</span>'; }).join("")
      +     (f.tags || []).map(function (t) { return '<span class="tag-chip">#' + escapeHtml(t) + '</span>'; }).join("")
      +   '</div>'

      +   (f.overview ? '<div><div class="eyebrow">SYNOPSIS · 简介</div><div class="review-box" style="color:var(--text-secondary)">' + escapeHtml(f.overview) + '</div></div>' : '')

      +   '<div><div class="eyebrow">PERSONAL NOTES · 影评与观影笔记</div>'
      +     '<div class="review-box">' + escapeHtml(f.review || "暂无个人影评，点击底部「编辑影片」写下此刻观影感受。") + '</div>'
      +   '</div>'

      +   '<div><div class="eyebrow">EXTERNAL ARCHIVES · 外部站直达</div>'
      +     '<div class="external-links-grid">'
      +       '<a class="ext-btn" href="' + lbUrl + '" target="_blank" rel="noopener"><i data-lucide="external-link"></i> Letterboxd</a>'
      +       '<a class="ext-btn" href="' + imdbUrl + '" target="_blank" rel="noopener"><i data-lucide="external-link"></i> IMDb</a>'
      +       '<a class="ext-btn" href="' + doubanUrl + '" target="_blank" rel="noopener"><i data-lucide="external-link"></i> 豆瓣</a>'
      +       '<a class="ext-btn" href="' + tmdbUrl + '" target="_blank" rel="noopener"><i data-lucide="external-link"></i> TMDB</a>'
      +     '</div>'
      +   '</div>'
      + '</div>'

      + '<div class="drawer-footer-bar">'
      +   '<div style="display:flex;gap:8px;flex-wrap:wrap">'
      +     '<button class="btn btn-primary" id="drawer-edit-btn"><i data-lucide="edit-3"></i> 编辑影片</button>'
      +     '<button class="btn btn-secondary" id="drawer-rewatch-btn"><i data-lucide="repeat"></i> ' + (global.CineSchema.isWatchedStatus(f.status) ? '+1 重刷' : '标为已看') + '</button>'
      +   '</div>'
      +   '<button class="btn btn-danger" id="drawer-delete-btn"><i data-lucide="trash-2"></i> 删除</button>'
      + '</div>';

    // Bind drawer controls
    drawer.querySelector("#close-movie-drawer").addEventListener("click", closeMovieDrawer);
    drawer.querySelector("#drawer-tmdb-refresh").addEventListener("click", function () { hydrateSingleFilm(f.id, true); });
    drawer.querySelector("#drawer-edit-btn").addEventListener("click", function () { openFilmModal(f.id); });

    drawer.querySelector("#drawer-rewatch-btn").addEventListener("click", async function () {
      const idx = appState.films.findIndex(function (x) { return x.id === f.id; });
      if (idx === -1) return;
      const cur = appState.films[idx];
      const today = new Date().toISOString().slice(0, 10);
      if (global.CineSchema.isWatchedStatus(cur.status)) {
        cur.rewatch_count = (cur.rewatch_count || 0) + 1;
        cur.status = "rewatch";
        cur.watch_date = today;
        showToast("《" + cur.title_zh + "》已记录重刷第 " + cur.rewatch_count + " 次！", "success");
      } else {
        cur.status = "watched";
        cur.watch_date = today;
        showToast("已将《" + cur.title_zh + "》标记为已看！", "success");
      }
      await persistFilms("update watch status: " + cur.title_zh);
      renderMovieDrawerContent(cur);
      renderAll();
    });

    drawer.querySelector("#drawer-delete-btn").addEventListener("click", async function () {
      if (!confirm("确定要删除《" + (f.title_zh || f.title_en) + "》的观影记录吗？")) return;
      appState.films = appState.films.filter(function (x) { return x.id !== f.id; });
      closeMovieDrawer();
      await persistFilms("delete film: " + (f.title_zh || f.title_en));
      renderAll();
      showToast("已删除《" + (f.title_zh || f.title_en) + "》", "info");
    });

    const dirLink = drawer.querySelector("[data-jump-dir]");
    if (dirLink) {
      dirLink.addEventListener("click", function () {
        closeMovieDrawer();
        jumpToGalleryFilter({ director: dirLink.getAttribute("data-jump-dir"), status: "all" });
      });
    }
    const dpLink = drawer.querySelector("[data-jump-dp]");
    if (dpLink) {
      dpLink.addEventListener("click", function () {
        closeMovieDrawer();
        jumpToGalleryFilter({ cinematographer: dpLink.getAttribute("data-jump-dp"), status: "all" });
      });
    }

    if (global.lucide) global.lucide.createIcons();
  }

  // ==================== Add / Edit Film Modal ====================
  function openFilmModal(filmId, prefillData) {
    appState.editingFilmId = filmId || null;
    appState.tmdbModalResults = [];
    appState.modalDraftExtra = {};
    const modal = document.getElementById("film-modal-overlay");
    const titleEl = document.getElementById("film-modal-title");
    const resStrip = document.getElementById("modal-tmdb-results");
    const searchInp = document.getElementById("modal-tmdb-query");
    if (resStrip) resStrip.innerHTML = "";
    if (searchInp) searchInp.value = "";

    const f = filmId
      ? appState.films.find(function (x) { return x.id === filmId; })
      : (prefillData ? global.CineSchema.normalizeFilm(prefillData) : null);

    if (prefillData && !filmId) {
      appState.modalDraftExtra = {
        douban_id: f.douban_id || "",
        douban_url: f.douban_url || "",
        letterboxd_url: f.letterboxd_url || "",
        overview: f.overview || ""
      };
    }

    if (titleEl) {
      titleEl.innerHTML = filmId && f
        ? '<i data-lucide="edit-3"></i> 编辑影片 · 《' + escapeHtml(f.title_zh || f.title_en) + '》'
        : '<i data-lucide="plus-circle"></i> 添加新影片（支持 TMDB / IMDb / 剧集 / 动画 / 豆瓣 / Letterboxd）';
    }

    setVal("fm-title-zh", f ? f.title_zh : "");
    setVal("fm-title-en", f ? f.title_en : "");
    setVal("fm-status", f ? f.status : "watched");
    setVal("fm-media-type", f ? (f.media_type || "movie") : "movie");
    setVal("fm-watch-date", f ? (f.watch_date || new Date().toISOString().slice(0, 10)) : new Date().toISOString().slice(0, 10));
    setVal("fm-my-rating", f && f.my_rating !== null ? f.my_rating : "");
    setVal("fm-my-rating-range", f && f.my_rating !== null ? f.my_rating : 8);
    setVal("fm-tmdb-rating", f && f.tmdb_rating !== null ? f.tmdb_rating : "");
    setVal("fm-rewatch", f ? (f.rewatch_count || 0) : 0);
    setVal("fm-director", f ? f.director : "");
    setVal("fm-cinematographer", f ? f.cinematographer : "");
    setVal("fm-year", f && f.year ? f.year : "");
    setVal("fm-runtime", f && f.runtime ? f.runtime : "");
    setVal("fm-countries", f ? (f.countries || []).join(", ") : "");
    setVal("fm-genres", f ? (f.genres || []).join(", ") : "");
    setVal("fm-movement", f ? f.movement : "");
    setVal("fm-tags", f ? (f.tags || []).join(", ") : "");
    setVal("fm-location", f ? f.location : "");
    setVal("fm-tmdb-id", f && f.tmdb_id ? f.tmdb_id : "");
    setVal("fm-imdb-id", f ? f.imdb_id : "");
    setVal("fm-poster-url", f ? f.poster_url : "");
    setVal("fm-backdrop-url", f ? f.backdrop_url : "");
    setVal("fm-review", f ? f.review : "");

    modal.classList.add("open");
    if (global.lucide) global.lucide.createIcons();
  }

  function applyAutofillToModal(d) {
    if (!d) return;
    if (d.title_zh) setVal("fm-title-zh", d.title_zh);
    if (d.title_en) setVal("fm-title-en", d.title_en);
    if (d.media_type) setVal("fm-media-type", d.media_type);
    if (d.director) setVal("fm-director", d.director);
    if (d.cinematographer) setVal("fm-cinematographer", d.cinematographer);
    if (d.year) setVal("fm-year", d.year);
    if (d.runtime) setVal("fm-runtime", d.runtime);
    if (d.countries && d.countries.length) setVal("fm-countries", d.countries.join(", "));
    if (d.genres && d.genres.length) setVal("fm-genres", d.genres.join(", "));
    if (d.movement) setVal("fm-movement", d.movement);
    if (d.tags && d.tags.length && !getVal("fm-tags")) setVal("fm-tags", d.tags.join(", "));
    if (d.tmdb_rating !== null && d.tmdb_rating !== undefined) setVal("fm-tmdb-rating", d.tmdb_rating);
    if (d.tmdb_id) setVal("fm-tmdb-id", d.tmdb_id);
    if (d.imdb_id) setVal("fm-imdb-id", d.imdb_id);
    if (d.poster_url) setVal("fm-poster-url", d.poster_url);
    if (d.backdrop_url) setVal("fm-backdrop-url", d.backdrop_url);
    if (d.douban_id) appState.modalDraftExtra.douban_id = d.douban_id;
    if (d.douban_url) appState.modalDraftExtra.douban_url = d.douban_url;
    if (d.letterboxd_url) appState.modalDraftExtra.letterboxd_url = d.letterboxd_url;
    if (d.overview) appState.modalDraftExtra.overview = d.overview;
  }

  function renderSourceBadge(item) {
    const mt = item.media_type === "tv" ? "TV" : (item.media_type === "anime" ? "ANIME" : (item.media_type === "short" ? "SHORT" : "FILM"));
    const cls = item.media_type === "tv" ? " tv" : (item.media_type === "anime" ? " anime" : "");
    const srcMap = { tmdb: "TMDB", imdb: "IMDb", omdb: "OMDb", tvmaze: "TVMaze", jikan: "MAL", anilist: "AniList", bangumi: "Bangumi", letterboxd: "LB", douban: "豆瓣", wikidata: "Wiki" };
    const srcLbl = srcMap[item.source] || "";
    return '<span class="source-mini-tag' + cls + '">' + mt + (srcLbl ? " · " + srcLbl : "") + '</span> ';
  }

  function closeFilmModal() {
    document.getElementById("film-modal-overlay").classList.remove("open");
    appState.editingFilmId = null;
  }

  function setVal(id, v) {
    const el = document.getElementById(id);
    if (el) el.value = v === null || v === undefined ? "" : v;
  }
  function getVal(id) {
    const el = document.getElementById(id);
    return el ? el.value.trim() : "";
  }

  async function runMultiSourceSearch(source, query, targetStripId, onPick) {
    const q = String(query || "").trim();
    const strip = document.getElementById(targetStripId);
    if (!q) {
      showToast("请输入片名/剧名，或粘贴 IMDb / Letterboxd / 豆瓣链接", "info");
      return;
    }

    // Auto-detect pasted URLs even if user is on another tab!
    let effectiveSource = source;
    if (/imdb\.com\/title\/tt\d+|^tt\d{6,10}$/i.test(q)) effectiveSource = "imdb";
    else if (/letterboxd\.com\/film\//i.test(q)) effectiveSource = "letterboxd";
    else if (/movie\.douban\.com\/subject\/\d+/i.test(q) || (q.startsWith("{") && q.endsWith("}"))) effectiveSource = "douban";

    if (strip) strip.innerHTML = '<div class="muted-desc">正在从多平台检索中...</div>';
    try {
      let results = [];
      if (effectiveSource === "imdb") {
        results = await global.CineImporters.searchImdbSource(q, appState.settings);
      } else if (effectiveSource === "anime") {
        results = await global.CineImporters.searchAnimeJikan(q);
      } else if (effectiveSource === "letterboxd") {
        results = await global.CineImporters.searchLetterboxdSource(q, appState.settings);
      } else if (effectiveSource === "douban") {
        results = await global.CineImporters.searchDoubanSource(q, appState.settings);
      } else {
        // Default TMDB Multi (Movies + TV + Seasons), with auto-fallback to TVMaze + Jikan if TMDB returns empty!
        results = await global.CineTMDB.searchMovies(q, null, appState.settings);
        if (!results.length) {
          const [tvRes, aniRes] = await Promise.all([
            global.CineImporters.searchTVMaze(q),
            global.CineImporters.searchAnimeJikan(q)
          ]);
          results = tvRes.concat(aniRes);
        }
      }

      if (!results.length) {
        if (strip) strip.innerHTML = '<div class="muted-desc">未找到匹配结果，可切换上方来源（如 IMDb/剧集 或 动画/短片 MAL），或粘贴链接/使用豆瓣采集书签。</div>';
        return;
      }

      if (strip) {
        strip.innerHTML = results.map(function (r, idx) {
          return '<button type="button" class="tmdb-cand" data-cand-idx="' + idx + '">'
            + (r.poster_url ? '<img src="' + escapeHtml(r.poster_url) + '" alt="" />' : '<div class="tmdb-cand-ph">🎬</div>')
            + '<div style="min-width:0">'
            +   '<div style="font-size:12.5px;font-weight:600;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + escapeHtml(r.title_zh || r.title_en) + '</div>'
            +   '<div style="font-size:11px;color:#9CA3AF" class="tabular-nums">' + renderSourceBadge(r) + (r.year || "—") + (r.tmdb_rating ? ' · ★ ' + Number(r.tmdb_rating).toFixed(1) : '') + '</div>'
            + '</div>'
            + '</button>';
        }).join("");

        strip.querySelectorAll("[data-cand-idx]").forEach(function (btn) {
          btn.addEventListener("click", async function () {
            const cand = results[parseInt(btn.getAttribute("data-cand-idx"), 10)];
            if (!cand) return;
            btn.style.opacity = "0.5";
            try {
              const d = await global.CineImporters.resolveCandidateDetails(cand, appState.settings);
              onPick(d, strip);
            } catch (err) {
              btn.style.opacity = "1";
              showToast(err.message, "error");
            }
          });
        });
      }
    } catch (err) {
      if (strip) strip.innerHTML = '<div class="status-banner error">' + escapeHtml(err.message) + '</div>';
    }
  }

  async function runModalTMDBSearch() {
    const q = getVal("modal-tmdb-query") || getVal("fm-title-zh");
    await runMultiSourceSearch(appState.modalSearchSource, q, "modal-tmdb-results", function (d, strip) {
      applyAutofillToModal(d);
      strip.innerHTML = '<div class="status-banner success">已一键填入《' + escapeHtml(d.title_zh || d.title_en) + '》完整元数据（含类型、剧集季数、海报、评分与外部 ID），您可继续手动微调任意字段。</div>';
    });
  }

  async function saveFilmForm(e) {
    e.preventDefault();
    const titleZh = getVal("fm-title-zh");
    const titleEn = getVal("fm-title-en");
    if (!titleZh && !titleEn) {
      showToast("请至少填写中文片名或外文原名", "error");
      return;
    }

    const existing = appState.editingFilmId
      ? appState.films.find(function (x) { return x.id === appState.editingFilmId; })
      : null;

    const payload = global.CineSchema.normalizeFilm({
      id: existing ? existing.id : undefined,
      media_type: getVal("fm-media-type") || (existing ? existing.media_type : "movie"),
      douban_id: (existing && existing.douban_id) || appState.modalDraftExtra.douban_id || "",
      douban_url: (existing && existing.douban_url) || appState.modalDraftExtra.douban_url || "",
      letterboxd_url: (existing && existing.letterboxd_url) || appState.modalDraftExtra.letterboxd_url || "",
      overview: (existing && existing.overview) || appState.modalDraftExtra.overview || "",
      title_zh: titleZh,
      title_en: titleEn,
      status: getVal("fm-status"),
      watch_date: getVal("fm-watch-date"),
      my_rating: getVal("fm-my-rating"),
      tmdb_rating: getVal("fm-tmdb-rating"),
      rewatch_count: getVal("fm-rewatch"),
      director: getVal("fm-director"),
      cinematographer: getVal("fm-cinematographer"),
      year: getVal("fm-year"),
      runtime: getVal("fm-runtime"),
      countries: getVal("fm-countries"),
      genres: getVal("fm-genres"),
      movement: getVal("fm-movement"),
      tags: getVal("fm-tags"),
      location: getVal("fm-location"),
      tmdb_id: getVal("fm-tmdb-id"),
      imdb_id: getVal("fm-imdb-id"),
      poster_url: getVal("fm-poster-url"),
      backdrop_url: getVal("fm-backdrop-url"),
      review: getVal("fm-review"),
      user_modified_fields: Array.from(new Set(
        (existing && existing.user_modified_fields ? existing.user_modified_fields : []).concat(
          ["my_rating", "review", "tags", "movement", "watch_date", "location", "director", "cinematographer", "status"]
        )
      ))
    });

    if (existing) {
      const idx = appState.films.findIndex(function (x) { return x.id === existing.id; });
      appState.films[idx] = payload;
      showToast("已更新《" + payload.title_zh + "》", "success");
    } else {
      appState.films.unshift(payload);
      showToast("已添加《" + payload.title_zh + "》到观影库", "success");
    }

    closeFilmModal();
    await persistFilms((existing ? "edit " : "add ") + payload.title_zh);
    renderAll();
    if (appState.activeFilmId === payload.id) renderMovieDrawerContent(payload);
  }

  // ==================== Settings Modal (TMDB + GitHub Sync + Presets) ====================
  function openSettingsModal(initialPane) {
    const s = appState.settings;
    setVal("set-tmdb-token", s.tmdbReadAccessToken || "");
    setVal("set-tmdb-key", s.tmdbApiKey || "");
    setVal("set-omdb-key", s.omdbApiKey || "");
    const autoHyd = document.getElementById("set-auto-hydrate");
    if (autoHyd) autoHyd.checked = s.autoHydrateVisible !== false;

    const gh = s.github || {};
    setVal("set-gh-token", gh.token || "");
    setVal("set-gh-owner", gh.owner || "");
    setVal("set-gh-repo", gh.repo || "");
    setVal("set-gh-branch", gh.branch || "main");
    setVal("set-gh-films-path", gh.filmsPath || "data/films.json");
    setVal("set-gh-lineage-path", gh.lineagePath || "data/japanese_lineage.json");
    const autoSync = document.getElementById("set-gh-autosync");
    if (autoSync) autoSync.checked = Boolean(gh.autoSync);

    switchSettingsPane(initialPane || "tmdb");
    renderGitHubStatusInSettings();
    document.getElementById("settings-modal-overlay").classList.add("open");
    if (global.lucide) global.lucide.createIcons();
  }

  function closeSettingsModal() {
    document.getElementById("settings-modal-overlay").classList.remove("open");
  }

  function switchSettingsPane(paneName) {
    document.querySelectorAll("[data-settings-tab]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-settings-tab") === paneName);
    });
    document.querySelectorAll(".settings-pane").forEach(function (p) {
      p.classList.toggle("active", p.id === "settings-pane-" + paneName);
    });
  }

  function renderGitHubStatusInSettings() {
    const box = document.getElementById("gh-sync-status-box");
    if (!box) return;
    const m = appState.syncMeta || {};
    if (!global.CineGitHubSync.isConfigured(appState.settings.github)) {
      box.className = "status-banner";
      box.innerHTML = "填写具备 <code>Contents: Read & Write</code> 权限的 GitHub Fine-grained PAT 与仓库路径后，网页端的任意增删改查均可直接提交同步到 GitHub。所有密钥仅保存在当前浏览器 <code>localStorage</code>，绝不写入仓库文件。";
      return;
    }
    const lastStr = m.lastSyncedAt ? new Date(m.lastSyncedAt).toLocaleString("zh-CN") : "尚未推送";
    const commitLink = m.lastCommitUrl ? ' · <a href="' + escapeHtml(m.lastCommitUrl) + '" target="_blank" rel="noopener">查看最新 Commit ↗</a>' : "";
    box.className = "status-banner " + (m.dirtyCount > 0 ? "" : "success");
    box.innerHTML = "目标仓库：<strong>" + escapeHtml(appState.settings.github.owner + "/" + appState.settings.github.repo)
      + "</strong> (" + escapeHtml(appState.settings.github.branch || "main") + ") · 待推送更改：<strong class='tabular-nums'>" + (m.dirtyCount || 0)
      + "</strong> · 上次同步：" + escapeHtml(lastStr) + commitLink;
  }

  function saveSettingsFromUI() {
    appState.settings = {
      tmdbReadAccessToken: getVal("set-tmdb-token"),
      tmdbApiKey: getVal("set-tmdb-key"),
      omdbApiKey: getVal("set-omdb-key"),
      annualGoal: appState.settings.annualGoal || 120,
      autoHydrateVisible: document.getElementById("set-auto-hydrate").checked,
      github: {
        token: getVal("set-gh-token"),
        owner: getVal("set-gh-owner"),
        repo: getVal("set-gh-repo"),
        branch: getVal("set-gh-branch") || "main",
        filmsPath: getVal("set-gh-films-path") || "data/films.json",
        lineagePath: getVal("set-gh-lineage-path") || "data/japanese_lineage.json",
        autoSync: document.getElementById("set-gh-autosync").checked
      }
    };
    global.CineStorage.saveSettings(appState.settings);
    updateSyncPill();
    renderGitHubStatusInSettings();
    showToast("配置已保存到浏览器 localStorage", "success");
  }

  // ==================== Multi-Platform Import Hub & CSV/JSON ====================
  function openImportHubModal(initialTab) {
    const overlay = document.getElementById("import-hub-overlay");
    if (!overlay) return;
    switchImportHubTab(initialTab || "imdb");
    const bmLink = document.getElementById("cinevault-bookmarklet-link");
    if (bmLink && global.CineImporters) {
      bmLink.setAttribute("href", global.CineImporters.buildBookmarkletCode());
    }
    overlay.classList.add("open");
    if (global.lucide) global.lucide.createIcons();
  }

  function closeImportHubModal() {
    const overlay = document.getElementById("import-hub-overlay");
    if (overlay) overlay.classList.remove("open");
  }

  function switchImportHubTab(tabName) {
    document.querySelectorAll("[data-import-tab]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-import-tab") === tabName);
    });
    document.querySelectorAll("#import-hub-overlay .settings-pane").forEach(function (p) {
      p.classList.toggle("active", p.id === "import-pane-" + tabName);
    });
  }

  function handleImportFile(file, hintSource) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async function (ev) {
      try {
        const text = String(ev.target.result || "");
        let incoming = [];
        if (file.name.toLowerCase().endsWith(".json")) {
          const parsed = JSON.parse(text);
          incoming = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.films) ? parsed.films : [parsed]);
        } else {
          incoming = global.CineSchema.parseCSVToFilms(text, hintSource || file.name.toLowerCase());
        }
        if (!incoming.length) {
          showToast("文件中未识别到有效影片数据", "error");
          return;
        }
        const merged = global.CineStorage.mergeFilms(appState.films, incoming);
        appState.films = merged.films;
        await persistFilms("import " + file.name + " (+" + merged.stats.added + ")");
        closeImportHubModal();
        renderAll();
        showToast(
          "导入完成：新增 " + merged.stats.added + " 部，补全 " + merged.stats.updated + " 部，保护已手动修改字段 " + merged.stats.preserved + " 项",
          "success"
        );
      } catch (err) {
        showToast("导入解析失败：" + err.message, "error");
      }
    };
    reader.readAsText(file, "utf-8");
  }

  function checkBookmarkletHashImport() {
    try {
      const hash = global.location && global.location.hash || "";
      const m = hash.match(/#import_film=([^&]+)/);
      if (!m) return;
      const decoded = JSON.parse(decodeURIComponent(m[1]));
      if (history && history.replaceState) {
        history.replaceState(null, "", global.location.pathname + global.location.search);
      }
      openFilmModal(null, decoded);
      showToast("已从外部页面一键采集《" + (decoded.title_zh || decoded.title_en || "新条目") + "》，确认评分后保存即可！", "success");
    } catch (_) {}
  }

  function downloadFile(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  // ==================== Cross-View Navigation & Rendering ====================
  function switchTab(tabName) {
    appState.activeTab = tabName;
    document.querySelectorAll(".nav-tab").forEach(function (t) {
      t.classList.toggle("active", t.getAttribute("data-tab") === tabName);
    });
    document.querySelectorAll(".view-panel").forEach(function (p) {
      p.classList.toggle("active", p.id === "view-" + tabName);
    });

    if (tabName === "gallery") renderGallery();
    else if (tabName === "analytics") {
      renderAnalyticsView();
      setTimeout(function () { global.CineAnalytics.resizeAll(); }, 60);
    }
    else if (tabName === "watchlist") renderWatchlistView();
    else if (tabName === "jphub") renderJapaneseHubView();
  }

  function jumpToGalleryFilter(patch) {
    appState.filters = Object.assign({
      search: "", status: "watched", decade: "all", director: "all",
      country: "all", movement: "all", cinematographer: "all", sort: "watch_date_desc"
    }, patch);
    appState.galleryPage = 1;
    const inp = document.getElementById("gallery-search");
    if (inp) inp.value = appState.filters.search || "";
    switchTab("gallery");
  }

  function renderAnalyticsView() {
    const scopeYear = appState.kpiScope === "year" ? CURRENT_YEAR : null;
    const cbs = {
      onFilterCountry: function (iso) {
        jumpToGalleryFilter({ country: iso, status: "watched" });
        showToast("已按国家筛选：" + global.CineSchema.getCountryLabel(iso), "info");
      },
      onFilterDecade: function (decade) {
        if (!decade) return;
        jumpToGalleryFilter({ decade: decade, status: "watched" });
        showToast("已按年代筛选：" + (decade === "pre50s" ? "50s 以前" : decade), "info");
      },
      onFilterCreator: function (name, role) {
        if (role === "cinematographer") {
          jumpToGalleryFilter({ cinematographer: name, status: "watched" });
          showToast("已按摄影指导筛选：" + name, "info");
        } else {
          jumpToGalleryFilter({ director: name, status: "watched" });
          showToast("已按导演筛选：" + name, "info");
        }
      },
      onOpenFilm: openMovieDrawer,
      onRequestEnrich: function (n) { runBatchEnrich(n); }
    };

    global.CineAnalytics.renderWorldMap(appState.films, scopeYear, cbs);
    global.CineAnalytics.renderYearDistribution(appState.films, scopeYear, appState.analytics.yearMode, cbs);
    global.CineAnalytics.renderCreatorLeaderboard(appState.films, scopeYear, appState.analytics.creatorRole, appState.analytics.creatorSort, cbs);
    global.CineAnalytics.renderRatingScatter(appState.films, scopeYear, cbs);
  }

  function renderWatchlistView() {
    global.CineWatchlist.render(appState.films, {
      getSettings: function () { return appState.settings; },
      onOpenFilm: openMovieDrawer,
      onHydrateSingle: function (id) { hydrateSingleFilm(id, false); },
      onToast: showToast,
      onMarkWatched: async function (filmId) {
        const idx = appState.films.findIndex(function (x) { return x.id === filmId; });
        if (idx === -1) return;
        const cur = appState.films[idx];
        cur.status = "watched";
        cur.watch_date = new Date().toISOString().slice(0, 10);
        await persistFilms("mark watched: " + cur.title_zh);
        renderAll();
        showToast("已将《" + cur.title_zh + "》移入已看！可在详情抽屉打分写影评。", "success");
        openMovieDrawer(cur.id);
      },
      onQuickAddWatchlist: async function (detail) {
        const incoming = global.CineSchema.normalizeFilm(Object.assign({}, detail, {
          status: "watchlist",
          watch_date: new Date().toISOString().slice(0, 10)
        }));
        const merged = global.CineStorage.mergeFilms(appState.films, [incoming]);
        appState.films = merged.films;
        await persistFilms("add watchlist: " + incoming.title_zh);
        renderAll();
        showToast("已将《" + incoming.title_zh + "》加入想看队列！", "success");
      }
    });
  }

  function renderJapaneseHubView() {
    global.CineJapaneseHub.render(appState.lineage, appState.films, {
      onImportLineage: async function (parsed) {
        appState.lineage = parsed;
        await persistLineage("import Japanese lineage excel: " + parsed.source_file);
        renderJapaneseHubView();
        showToast("已解析并持久化 " + parsed.directors.length + " 位日本导演谱系数据！", "success");
      },
      onFilterDirectorInGallery: function (dirName) {
        jumpToGalleryFilter({ director: dirName, status: "all" });
      },
      onOpenFilm: openMovieDrawer,
      onToast: showToast,
      onSearchAndAddWatchlist: async function (title, year, dirName, btnEl) {
        if (!global.CineTMDB.getAuth(appState.settings).configured) {
          openSettingsModal("tmdb");
          showToast("请先配置 TMDB API Token", "error");
          return;
        }
        const origHtml = btnEl.innerHTML;
        btnEl.disabled = true;
        btnEl.textContent = "搜索中...";
        try {
          const results = await global.CineTMDB.searchMovies(title, year, appState.settings);
          let newFilm;
          if (results.length) {
            const detail = await global.CineTMDB.getDetails(results[0].tmdb_id, results[0].media_type, results[0].season_number, appState.settings);
            newFilm = global.CineSchema.normalizeFilm(Object.assign({}, detail, {
              director: detail.director || dirName,
              countries: detail.countries.length ? detail.countries : ["JP"],
              status: "watchlist",
              watch_date: new Date().toISOString().slice(0, 10)
            }));
          } else {
            newFilm = global.CineSchema.normalizeFilm({
              title_zh: title,
              director: dirName,
              year: year,
              countries: ["JP"],
              status: "watchlist",
              watch_date: new Date().toISOString().slice(0, 10)
            });
          }
          const merged = global.CineStorage.mergeFilms(appState.films, [newFilm]);
          appState.films = merged.films;
          await persistFilms("add JP watchlist: " + newFilm.title_zh);
          renderAll();
          showToast("已将《" + newFilm.title_zh + "》加入想看片单！", "success");
        } catch (err) {
          btnEl.disabled = false;
          btnEl.innerHTML = origHtml;
          showToast(err.message, "error");
        }
      }
    });
  }

  function renderAll() {
    renderKPIs();
    updateSyncPill();
    if (appState.activeTab === "gallery") renderGallery();
    else if (appState.activeTab === "analytics") renderAnalyticsView();
    else if (appState.activeTab === "watchlist") renderWatchlistView();
    else if (appState.activeTab === "jphub") renderJapaneseHubView();
    if (global.lucide) global.lucide.createIcons();
  }

  // ==================== Event Wiring & Initialization ====================
  function bindGlobalEvents() {
    // Nav tabs
    document.querySelectorAll(".nav-tab").forEach(function (tab) {
      tab.addEventListener("click", function () { switchTab(tab.getAttribute("data-tab")); });
    });

    // KPI Scope (All vs This Year)
    document.querySelectorAll("[data-kpi-scope]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        appState.kpiScope = btn.getAttribute("data-kpi-scope");
        document.querySelectorAll("[data-kpi-scope]").forEach(function (b) {
          b.classList.toggle("active", b === btn);
        });
        renderKPIs();
        if (appState.activeTab === "analytics") renderAnalyticsView();
      });
    });

    // Editable Annual Goal
    document.getElementById("kpi-year-goal-btn").addEventListener("click", function () {
      const next = prompt("请输入 " + CURRENT_YEAR + " 年度观影目标（部）：", String(appState.settings.annualGoal || 120));
      if (next === null) return;
      const num = parseInt(next, 10);
      if (Number.isFinite(num) && num > 0 && num <= 5000) {
        appState.settings.annualGoal = num;
        global.CineStorage.saveSettings(appState.settings);
        renderKPIs();
        showToast("已更新年度目标为 " + num + " 部", "success");
      }
    });

    // Top bar actions
    document.getElementById("btn-add-film").addEventListener("click", function () { openFilmModal(null); });
    document.getElementById("btn-open-settings").addEventListener("click", function () { openSettingsModal("tmdb"); });
    document.getElementById("btn-sync-pill").addEventListener("click", function () {
      if (global.CineGitHubSync.isConfigured(appState.settings.github)) {
        runGitHubPush("manual sync from web dashboard");
      } else {
        openSettingsModal("github");
      }
    });

    // Top bar Multi-Platform Import Hub
    const importInp = document.getElementById("import-file-input");
    document.getElementById("btn-import-data").addEventListener("click", function () { openImportHubModal("imdb"); });
    importInp.addEventListener("change", function () {
      if (importInp.files && importInp.files[0]) {
        handleImportFile(importInp.files[0]);
        importInp.value = "";
      }
    });

    // Multi-Platform Import Hub modal wiring
    document.getElementById("close-import-hub").addEventListener("click", closeImportHubModal);
    document.querySelectorAll("[data-import-tab]").forEach(function (btn) {
      btn.addEventListener("click", function () { switchImportHubTab(btn.getAttribute("data-import-tab")); });
    });
    document.getElementById("btn-imp-generic-file").addEventListener("click", function () { importInp.click(); });

    function bindCsvInput(btnId, inpId, hint) {
      const b = document.getElementById(btnId);
      const inp = document.getElementById(inpId);
      if (b && inp) {
        b.addEventListener("click", function () { inp.click(); });
        inp.addEventListener("change", function () {
          if (inp.files && inp.files[0]) {
            handleImportFile(inp.files[0], hint);
            inp.value = "";
          }
        });
      }
    }
    bindCsvInput("btn-imp-imdb-csv", "imp-imdb-csv-input", "imdb_ratings");
    bindCsvInput("btn-imp-imdb-wl", "imp-imdb-wl-input", "imdb_watchlist");
    bindCsvInput("btn-imp-lb-csv", "imp-lb-csv-input", "letterboxd_diary");
    bindCsvInput("btn-imp-lb-wl", "imp-lb-wl-input", "letterboxd_watchlist");
    bindCsvInput("btn-imp-db-csv", "imp-db-csv-input", "douban_csv");

    function openPickedFromHub(d) {
      closeImportHubModal();
      openFilmModal(null, d);
      showToast("已识别《" + (d.title_zh || d.title_en) + "》，请确认或补充个人评分后保存！", "success");
    }

    document.getElementById("btn-imp-imdb-fetch").addEventListener("click", function () {
      runMultiSourceSearch("imdb", getVal("imp-imdb-query"), "imp-imdb-results", openPickedFromHub);
    });
    document.getElementById("imp-imdb-query").addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); runMultiSourceSearch("imdb", getVal("imp-imdb-query"), "imp-imdb-results", openPickedFromHub); }
    });

    document.getElementById("btn-imp-lb-fetch").addEventListener("click", function () {
      runMultiSourceSearch("letterboxd", getVal("imp-lb-url"), "imp-lb-results", openPickedFromHub);
    });
    document.getElementById("imp-lb-url").addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); runMultiSourceSearch("letterboxd", getVal("imp-lb-url"), "imp-lb-results", openPickedFromHub); }
    });

    document.getElementById("btn-imp-lb-rss").addEventListener("click", async function () {
      const user = getVal("imp-lb-user");
      if (!user) { showToast("请输入 Letterboxd 用户名", "info"); return; }
      const btn = document.getElementById("btn-imp-lb-rss");
      btn.disabled = true;
      btn.textContent = "拉取中...";
      try {
        const incoming = await global.CineImporters.fetchLetterboxdUserRSS(user);
        if (!incoming.length) throw new Error("未找到公开日记条目。");
        const merged = global.CineStorage.mergeFilms(appState.films, incoming);
        appState.films = merged.films;
        await persistFilms("import Letterboxd RSS @" + user + " (+" + merged.stats.added + ")");
        closeImportHubModal();
        renderAll();
        showToast("已从 Letterboxd @" + user + " 拉取并合并：新增 " + merged.stats.added + " 部，更新 " + merged.stats.updated + " 部！", "success");
      } catch (err) {
        showToast(err.message, "error");
      } finally {
        btn.disabled = false;
        btn.innerHTML = '<i data-lucide="download"></i> 拉取近期日记';
        if (global.lucide) global.lucide.createIcons();
      }
    });

    document.getElementById("btn-imp-db-fetch").addEventListener("click", function () {
      runMultiSourceSearch("douban", getVal("imp-db-query"), "imp-db-results", openPickedFromHub);
    });
    document.getElementById("imp-db-query").addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); runMultiSourceSearch("douban", getVal("imp-db-query"), "imp-db-results", openPickedFromHub); }
    });

    document.getElementById("btn-copy-bookmarklet").addEventListener("click", function () {
      const code = global.CineImporters.buildBookmarkletCode();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(function () {
          showToast("已复制书签代码！在浏览器新建书签并将网址替换为刚才复制的内容即可使用。", "success");
        });
      } else {
        prompt("请复制以下书签代码：", code);
      }
    });

    // Multi-source search tabs inside Add/Edit Film modal
    document.querySelectorAll("[data-search-source]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        appState.modalSearchSource = btn.getAttribute("data-search-source");
        document.querySelectorAll("[data-search-source]").forEach(function (b) {
          b.classList.toggle("active", b === btn);
        });
        const inp = document.getElementById("modal-tmdb-query");
        const placeholders = {
          tmdb: "输入电影或剧集名（如 Andor Season 2、安多 第二季、镜子）或 TMDB ID",
          imdb: "粘贴 IMDb 链接 / tt 编号（如 tt9253284）或输入剧集/影片名（联合 TVMaze + OMDb）",
          anime: "输入动画/OVA/短片名（如 Clannad、Violet Evergarden、中二病）",
          letterboxd: "粘贴 Letterboxd 影片链接（letterboxd.com/film/...）或片名",
          douban: "粘贴豆瓣链接（movie.douban.com/subject/...）、条目 ID 或一键采集 JSON"
        };
        if (inp) inp.placeholder = placeholders[appState.modalSearchSource] || placeholders.tmdb;
      });
    });

    // Export Dropdown
    const exportBtn = document.getElementById("btn-export-menu");
    const exportMenu = document.getElementById("export-dropdown");
    exportBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      exportMenu.classList.toggle("open");
    });
    document.addEventListener("click", function () { exportMenu.classList.remove("open"); });

    document.getElementById("btn-export-json").addEventListener("click", function () {
      const stamp = new Date().toISOString().slice(0, 10);
      downloadFile(JSON.stringify(appState.films, null, 2), "cinevault_films_" + stamp + ".json", "application/json;charset=utf-8");
      showToast("已导出 " + appState.films.length + " 部影片为 JSON", "success");
    });
    document.getElementById("btn-export-csv").addEventListener("click", function () {
      const stamp = new Date().toISOString().slice(0, 10);
      downloadFile(global.CineSchema.filmsToCSV(appState.films), "cinevault_films_" + stamp + ".csv", "text/csv;charset=utf-8");
      showToast("已导出 " + appState.films.length + " 部影片为 CSV", "success");
    });

    // Gallery filter listeners
    let searchTimer = null;
    document.getElementById("gallery-search").addEventListener("input", function (e) {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        appState.filters.search = e.target.value;
        appState.galleryPage = 1;
        renderGallery();
      }, 180);
    });
    ["status", "decade", "director", "country", "movement", "sort"].forEach(function (k) {
      const el = document.getElementById("filter-" + k);
      if (el) {
        el.addEventListener("change", function () {
          appState.filters[k] = el.value;
          appState.galleryPage = 1;
          renderGallery();
        });
      }
    });

    document.getElementById("btn-hydrate-batch-gal").addEventListener("click", function () {
      runBatchEnrich(24);
    });

    // Analytics sub-toggles
    document.querySelectorAll("[data-year-mode]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        appState.analytics.yearMode = btn.getAttribute("data-year-mode");
        document.querySelectorAll("[data-year-mode]").forEach(function (b) { b.classList.toggle("active", b === btn); });
        renderAnalyticsView();
      });
    });
    document.querySelectorAll("[data-creator-role]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        appState.analytics.creatorRole = btn.getAttribute("data-creator-role");
        document.querySelectorAll("[data-creator-role]").forEach(function (b) { b.classList.toggle("active", b === btn); });
        renderAnalyticsView();
      });
    });
    document.querySelectorAll("[data-creator-sort]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        appState.analytics.creatorSort = btn.getAttribute("data-creator-sort");
        document.querySelectorAll("[data-creator-sort]").forEach(function (b) { b.classList.toggle("active", b === btn); });
        renderAnalyticsView();
      });
    });

    // Drawers & Modals backdrop close
    document.getElementById("movie-drawer-backdrop").addEventListener("click", closeMovieDrawer);
    document.getElementById("close-film-modal").addEventListener("click", closeFilmModal);
    document.getElementById("cancel-film-modal").addEventListener("click", closeFilmModal);
    document.getElementById("film-form").addEventListener("submit", saveFilmForm);
    document.getElementById("btn-modal-tmdb-search").addEventListener("click", runModalTMDBSearch);
    document.getElementById("modal-tmdb-query").addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); runModalTMDBSearch(); }
    });

    // Rating slider sync
    const rangeEl = document.getElementById("fm-my-rating-range");
    const numEl = document.getElementById("fm-my-rating");
    rangeEl.addEventListener("input", function () { numEl.value = rangeEl.value; });
    numEl.addEventListener("input", function () { if (numEl.value !== "") rangeEl.value = numEl.value; });

    // Settings Modal
    document.getElementById("close-settings-modal").addEventListener("click", closeSettingsModal);
    document.getElementById("btn-save-settings").addEventListener("click", saveSettingsFromUI);
    document.querySelectorAll("[data-settings-tab]").forEach(function (btn) {
      btn.addEventListener("click", function () { switchSettingsPane(btn.getAttribute("data-settings-tab")); });
    });

    document.getElementById("btn-test-tmdb").addEventListener("click", async function () {
      saveSettingsFromUI();
      const box = document.getElementById("tmdb-test-status");
      box.className = "status-banner";
      box.textContent = "正在连接 TMDB API...";
      try {
        await global.CineTMDB.testConnection(appState.settings);
        box.className = "status-banner success";
        box.textContent = "TMDB API 连接成功！已支持实时搜索、海报/剧照与摄影师信息抓取。";
      } catch (err) {
        box.className = "status-banner error";
        box.textContent = err.message;
      }
    });

    document.getElementById("btn-test-gh").addEventListener("click", async function () {
      saveSettingsFromUI();
      const box = document.getElementById("gh-sync-status-box");
      box.className = "status-banner";
      box.textContent = "正在验证 GitHub 仓库与 Token 权限...";
      try {
        const info = await global.CineGitHubSync.testConnection(appState.settings.github);
        box.className = "status-banner success";
        box.innerHTML = "连接成功：<strong>" + escapeHtml(info.fullName) + "</strong>（"
          + (info.private ? "私有仓库" : "公开仓库") + " · 写入权限：" + (info.canPush ? "✓ 可推送" : "✗ 仅只读") + "）";
      } catch (err) {
        box.className = "status-banner error";
        box.textContent = err.message;
      }
    });

    document.getElementById("btn-gh-push").addEventListener("click", function () {
      saveSettingsFromUI();
      runGitHubPush("manual push from settings");
    });
    document.getElementById("btn-gh-pull").addEventListener("click", function () {
      saveSettingsFromUI();
      runGitHubPull();
    });

    // Presets & Bulk tools in Settings
    document.getElementById("btn-load-classic-preset").addEventListener("click", async function () {
      if (!confirm("确定切换到内置 12 部经典影史示例片单吗？（可随时一键切回您的 2,797 部个人片单）")) return;
      appState.films = (global.__CINEVAULT_CLASSIC_SHOWCASE__ || []).map(global.CineSchema.normalizeFilm);
      await persistFilms("switch to classic showcase preset", false);
      closeSettingsModal();
      renderAll();
      showToast("已加载 12 部影史经典示例数据！", "success");
    });

    document.getElementById("btn-load-user-archive").addEventListener("click", async function () {
      if (!global.__CINEVAULT_USER_ARCHIVE__ || !global.__CINEVAULT_USER_ARCHIVE__.length) {
        showToast("未找到本地预置片单，请使用顶部「导入 CSV/JSON」导入 film_archive.csv", "info");
        return;
      }
      if (!confirm("确定重新加载本地完整片单（" + global.__CINEVAULT_USER_ARCHIVE__.length + " 部影片）吗？")) return;
      appState.films = global.__CINEVAULT_USER_ARCHIVE__.map(global.CineSchema.normalizeFilm);
      await persistFilms("restore local user archive", false);
      closeSettingsModal();
      renderAll();
      showToast("已恢复您的完整片单（" + appState.films.length + " 部）！", "success");
    });

    document.getElementById("btn-batch-enrich-30").addEventListener("click", function () {
      closeSettingsModal();
      runBatchEnrich(30);
    });
    document.getElementById("btn-batch-enrich-100").addEventListener("click", function () {
      closeSettingsModal();
      runBatchEnrich(100);
    });
    document.getElementById("btn-batch-enrich-all").addEventListener("click", function () {
      const remaining = appState.films.filter(function (f) {
        return global.CineSchema.isWatchedStatus(f.status) && (!f.poster_url || !f.tmdb_rating || !f.cinematographer);
      }).length;
      if (!remaining) {
        showToast("所有已看影片的 TMDB 元数据已完整！", "success");
        return;
      }
      if (!confirm("确定批量补全全部 " + remaining + " 部待补全的已看影片吗？（过程中可随时点击左下角「停止」中断，已补全的数据会自动保存）")) return;
      closeSettingsModal();
      runBatchEnrich(Infinity);
    });
    document.getElementById("btn-stop-enrich").addEventListener("click", function () {
      appState.batchAbort = true;
    });

    // Populate movement datalist in film modal
    const dl = document.getElementById("movement-datalist");
    if (dl) {
      dl.innerHTML = global.CineSchema.FILM_MOVEMENTS.map(function (m) {
        return '<option value="' + escapeHtml(m) + '"></option>';
      }).join("");
    }

    // Window resize -> resize ECharts
    window.addEventListener("resize", function () {
      if (appState.activeTab === "analytics") global.CineAnalytics.resizeAll();
    });

    // ESC closes modals / drawers
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        closeFilmModal();
        closeImportHubModal();
        closeSettingsModal();
        closeMovieDrawer();
        global.CineJapaneseHub.closeDrawer();
      }
    });

    window.addEventListener("hashchange", checkBookmarkletHashImport);
  }

  async function init() {
    appState.settings = global.CineStorage.loadSettings();
    appState.syncMeta = global.CineStorage.loadSyncMeta();
    appState.films = await global.CineStorage.loadFilms();
    appState.lineage = await global.CineStorage.loadLineage();

    bindGlobalEvents();
    renderAll();
    checkBookmarkletHashImport();

    // On startup, if GitHub sync is configured and there are no unsynced local edits,
    // fetch fresh data directly from GitHub Contents API (bypassing GitHub Pages CDN cache).
    if (global.CineGitHubSync.isConfigured(appState.settings.github) && !(appState.syncMeta && appState.syncMeta.dirtyCount > 0)) {
      try {
        const res = await global.CineGitHubSync.pullAll(appState.settings);
        let changed = false;
        if (res.films && res.films.length > 0 && (!appState.syncMeta.filmsSha || res.filmsSha !== appState.syncMeta.filmsSha)) {
          appState.films = res.films.map(global.CineSchema.normalizeFilm);
          await global.CineStorage.saveFilms(appState.films);
          appState.syncMeta.filmsSha = res.filmsSha;
          changed = true;
        }
        if (res.lineage && Array.isArray(res.lineage.directors) && res.lineage.directors.length > 0) {
          appState.lineage = res.lineage;
          await global.CineStorage.saveLineage(appState.lineage);
          changed = true;
        }
        if (changed) {
          appState.syncMeta.lastSyncedAt = new Date().toISOString();
          global.CineStorage.saveSyncMeta(appState.syncMeta);
          renderAll();
        }
      } catch (e) {
        console.warn("Background GitHub refresh skipped:", e);
      }
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})(window);
