/* ==========================================================================
   CineVault — Module D: Watchlist Queue + "今晚看什么" Random Reel Picker
   ========================================================================== */
(function (global) {
  "use strict";

  const state = {
    runtimeFilter: "all",
    decadeFilter: "all",
    countryFilter: "all",
    search: "",
    page: 1,
    pageSize: 24,
    pickedFilmId: null,
    spinning: false,
    quickResults: []
  };

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getWatchlist(films) {
    return films.filter(function (f) { return f.status === "watchlist"; });
  }

  function filterPickerCandidates(watchlist) {
    return watchlist.filter(function (f) {
      if (state.runtimeFilter !== "all") {
        const rt = f.runtime;
        if (!rt) return false;
        if (state.runtimeFilter === "lt90" && rt >= 90) return false;
        if (state.runtimeFilter === "lt100" && rt >= 100) return false;
        if (state.runtimeFilter === "90_120" && (rt < 90 || rt > 120)) return false;
        if (state.runtimeFilter === "gt120" && rt <= 120) return false;
      }
      if (state.decadeFilter !== "all") {
        if (global.CineSchema.getDecade(f.year) !== state.decadeFilter) return false;
      }
      if (state.countryFilter !== "all") {
        if (!f.countries || f.countries.indexOf(state.countryFilter) === -1) return false;
      }
      return true;
    });
  }

  function render(films, callbacks) {
    const root = document.getElementById("watchlist-view-root");
    if (!root) return;

    const watchlist = getWatchlist(films);
    const candidates = filterPickerCandidates(watchlist);

    // Populate country choices from watchlist
    const countryCounts = {};
    watchlist.forEach(function (f) {
      (f.countries || []).forEach(function (c) { countryCounts[c] = (countryCounts[c] || 0) + 1; });
    });
    const topCountries = Object.entries(countryCounts).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 28);

    const pickedFilm = state.pickedFilmId
      ? films.find(function (f) { return f.id === state.pickedFilmId; })
      : null;

    // Filtered grid list
    const q = state.search.trim().toLowerCase();
    const visibleList = watchlist.filter(function (f) {
      if (!q) return true;
      return (f.title_zh || "").toLowerCase().indexOf(q) !== -1
        || (f.title_en || "").toLowerCase().indexOf(q) !== -1
        || (f.director || "").toLowerCase().indexOf(q) !== -1
        || (f.tags || []).join(" ").toLowerCase().indexOf(q) !== -1;
    });

    const totalPages = Math.max(1, Math.ceil(visibleList.length / state.pageSize));
    if (state.page > totalPages) state.page = totalPages;
    const slice = visibleList.slice((state.page - 1) * state.pageSize, state.page * state.pageSize);

    root.innerHTML = ''
      + '<div class="watchlist-bento-top">'
      // Card 1: Tonight's Random Picker
      +   '<section class="bento-card picker-card">'
      +     '<div class="card-header">'
      +       '<div>'
      +         '<div class="eyebrow">TONIGHT\'S SCREENING</div>'
      +         '<h2 class="card-title"><i data-lucide="dices"></i> 今晚看什么 · 影院随机抽片机</h2>'
      +       '</div>'
      +       '<span class="pill-badge tabular-nums">候选池 ' + candidates.length + ' / ' + watchlist.length + ' 部</span>'
      +     '</div>'

      +     '<div class="picker-filters">'
      +       '<div class="filter-field">'
      +         '<label>片长限制</label>'
      +         '<select id="wl-pick-runtime" class="cinema-select">'
      +           '<option value="all"' + (state.runtimeFilter === "all" ? " selected" : "") + '>不限片长</option>'
      +           '<option value="lt90"' + (state.runtimeFilter === "lt90" ? " selected" : "") + '>&lt; 90 分钟（轻巧）</option>'
      +           '<option value="lt100"' + (state.runtimeFilter === "lt100" ? " selected" : "") + '>&lt; 100 分钟</option>'
      +           '<option value="90_120"' + (state.runtimeFilter === "90_120" ? " selected" : "") + '>90 – 120 分钟（标准）</option>'
      +           '<option value="gt120"' + (state.runtimeFilter === "gt120" ? " selected" : "") + '>&gt; 120 分钟（史诗长片）</option>'
      +         '</select>'
      +       '</div>'
      +       '<div class="filter-field">'
      +         '<label>年代</label>'
      +         '<select id="wl-pick-decade" class="cinema-select">'
      +           '<option value="all"' + (state.decadeFilter === "all" ? " selected" : "") + '>全部年代</option>'
      +           ["pre50s", "50s", "60s", "70s", "80s", "90s", "00s", "10s", "20s"].map(function (d) {
                    const lbl = d === "pre50s" ? "50s 以前" : d;
                    return '<option value="' + d + '"' + (state.decadeFilter === d ? " selected" : "") + '>' + lbl + '</option>';
                  }).join("")
      +         '</select>'
      +       '</div>'
      +       '<div class="filter-field">'
      +         '<label>国家 / 地区</label>'
      +         '<select id="wl-pick-country" class="cinema-select">'
      +           '<option value="all"' + (state.countryFilter === "all" ? " selected" : "") + '>全部国家</option>'
      +           topCountries.map(function (entry) {
                    const iso = entry[0];
                    return '<option value="' + iso + '"' + (state.countryFilter === iso ? " selected" : "") + '>' + escapeHtml(global.CineSchema.getCountryLabel(iso)) + ' (' + entry[1] + ')</option>';
                  }).join("")
      +         '</select>'
      +       '</div>'
      +       '<button id="btn-spin-picker" class="btn btn-primary btn-spin"' + (!candidates.length ? " disabled" : "") + '>'
      +         '<i data-lucide="shuffle"></i> 随机抽一部'
      +       '</button>'
      +     '</div>'

      +     '<div id="picker-stage" class="picker-stage">'
      +       renderPickerStage(pickedFilm, candidates.length)
      +     '</div>'
      +   '</section>'

      // Card 2: Quick Add Watchlist from TMDB
      +   '<section class="bento-card quick-add-card">'
      +     '<div class="card-header">'
      +       '<div>'
      +         '<div class="eyebrow">QUICK QUEUE</div>'
      +         '<h2 class="card-title"><i data-lucide="bookmark-plus"></i> 快速加入想看</h2>'
      +       '</div>'
      +     '</div>'
      +     '<p class="muted-desc">输入中文/外文片名或 TMDB ID，一键抓取海报、导演、摄影师与片长加入想看片单。</p>'
      +     '<div class="quick-search-row">'
      +       '<input type="text" id="wl-quick-input" class="cinema-input" placeholder="例如：镜子 / 东京物语 / 1396..." />'
      +       '<button id="wl-quick-search-btn" class="btn btn-secondary"><i data-lucide="search"></i> 搜索</button>'
      +     '</div>'
      +     '<div id="wl-quick-results" class="quick-results-list">'
      +       renderQuickResults()
      +     '</div>'
      +   '</section>'
      + '</div>'

      // Card 3: Full Watchlist Gallery
      + '<section class="bento-card watchlist-grid-card">'
      +   '<div class="card-header wrap-header">'
      +     '<div>'
      +       '<div class="eyebrow">WATCHLIST ARCHIVE</div>'
      +       '<h2 class="card-title"><i data-lucide="list-video"></i> 想看队列 <span class="count-chip tabular-nums">' + visibleList.length + '</span></h2>'
      +     '</div>'
      +     '<div class="wl-grid-controls">'
      +       '<div class="search-input-wrap">'
      +         '<i data-lucide="search"></i>'
      +         '<input type="text" id="wl-list-search" class="cinema-input" value="' + escapeHtml(state.search) + '" placeholder="筛选想看片名、导演..." />'
      +       '</div>'
      +       '<div class="pagination-inline tabular-nums">'
      +         '<button class="btn-icon" id="wl-prev-page"' + (state.page <= 1 ? " disabled" : "") + '><i data-lucide="chevron-left"></i></button>'
      +         '<span>' + state.page + ' / ' + totalPages + '</span>'
      +         '<button class="btn-icon" id="wl-next-page"' + (state.page >= totalPages ? " disabled" : "") + '><i data-lucide="chevron-right"></i></button>'
      +       '</div>'
      +     '</div>'
      +   '</div>'
      +   '<div class="wl-cards-grid">'
      +     (slice.length ? slice.map(function (f) { return renderWatchlistItem(f); }).join("")
              : '<div class="empty-state">暂无符合条件的想看影片。</div>')
      +   '</div>'
      + '</section>';

    bindEvents(root, films, candidates, callbacks);
    if (global.lucide) global.lucide.createIcons();
  }

  function renderPickerStage(film, candidateCount) {
    if (!film) {
      return '<div class="picker-idle">'
        + '<div class="picker-reel-icon"><i data-lucide="film"></i></div>'
        + '<div class="picker-idle-text">'
        +   (candidateCount ? '已就绪 <strong>' + candidateCount + '</strong> 部待映影片，点击「随机抽一部」开启今晚放映' : '当前筛选条件下没有候选影片，请放宽条件')
        + '</div>'
        + '</div>';
    }
    const countriesText = (film.countries || []).map(global.CineSchema.getCountryLabel).join(" / ") || "未知地区";
    return '<div class="picker-result">'
      + '<div class="picker-poster">'
      +   (film.poster_url
            ? '<img src="' + escapeHtml(film.poster_url) + '" alt="' + escapeHtml(film.title_zh) + '" />'
            : '<div class="typographic-poster compact"><span>' + escapeHtml(film.year || "FILM") + '</span><strong>' + escapeHtml(film.title_zh || film.title_en) + '</strong><small>' + escapeHtml(film.director || "") + '</small></div>')
      + '</div>'
      + '<div class="picker-info">'
      +   '<div class="picker-kicker">今晚推荐放映</div>'
      +   '<h3 class="picker-title">' + escapeHtml(film.title_zh || film.title_en) + (film.year ? ' <span class="tabular-nums">(' + film.year + ')</span>' : '') + '</h3>'
      +   (film.title_en && film.title_en !== film.title_zh ? '<div class="picker-orig">' + escapeHtml(film.title_en) + '</div>' : '')
      +   '<div class="picker-meta tabular-nums">'
      +     (film.director ? '<span><i data-lucide="clapperboard"></i> ' + escapeHtml(film.director) + '</span>' : '')
      +     (film.runtime ? '<span><i data-lucide="clock"></i> ' + film.runtime + ' 分钟</span>' : '')
      +     '<span><i data-lucide="globe"></i> ' + escapeHtml(countriesText) + '</span>'
      +     (film.tmdb_rating ? '<span class="tmdb-chip">TMDB ' + film.tmdb_rating.toFixed(1) + '</span>' : '')
      +   '</div>'
      +   '<p class="picker-overview">' + escapeHtml(film.overview || (film.genres && film.genres.length ? "类型：" + film.genres.join(" / ") : "点击详情可自动从 TMDB 拉取完整剧情简介与摄影师信息。")) + '</p>'
      +   '<div class="picker-actions">'
      +     '<button class="btn btn-primary" data-pick-action="mark-watched" data-id="' + escapeHtml(film.id) + '"><i data-lucide="check-circle-2"></i> 一键标记为已看</button>'
      +     '<button class="btn btn-secondary" data-pick-action="open-detail" data-id="' + escapeHtml(film.id) + '"><i data-lucide="panel-right-open"></i> 影片详情</button>'
      +     '<button class="btn btn-ghost" data-pick-action="respin"><i data-lucide="refresh-cw"></i> 再抽一次</button>'
      +   '</div>'
      + '</div>'
      + '</div>';
  }

  function renderQuickResults() {
    if (!state.quickResults.length) {
      return '<div class="quick-empty">输入关键词点击搜索，结果将显示在此处。</div>';
    }
    return state.quickResults.map(function (r, idx) {
      return '<div class="quick-res-item">'
        + '<div class="quick-res-thumb">'
        +   (r.poster_url ? '<img src="' + escapeHtml(r.poster_url) + '" alt="" />' : '<i data-lucide="film"></i>')
        + '</div>'
        + '<div class="quick-res-info">'
        +   '<div class="quick-res-title">' + escapeHtml(r.title_zh) + (r.year ? ' <span class="tabular-nums">(' + r.year + ')</span>' : '') + '</div>'
        +   '<div class="quick-res-sub">' + escapeHtml(r.title_en || "") + (r.tmdb_rating ? ' · TMDB ' + r.tmdb_rating.toFixed(1) : '') + '</div>'
        + '</div>'
        + '<button class="btn btn-sm btn-primary" data-quick-add-idx="' + idx + '"><i data-lucide="plus"></i> 想看</button>'
        + '</div>';
    }).join("");
  }

  function renderWatchlistItem(f) {
    const countriesText = (f.countries || []).map(global.CineSchema.getCountryLabel).slice(0, 2).join(" / ");
    return '<article class="wl-item-card" data-wl-open="' + escapeHtml(f.id) + '">'
      + '<div class="wl-item-poster">'
      +   (f.poster_url
            ? '<img src="' + escapeHtml(f.poster_url) + '" loading="lazy" alt="' + escapeHtml(f.title_zh) + '" />'
            : '<div class="typographic-poster mini"><span>' + escapeHtml(f.year || "") + '</span><strong>' + escapeHtml(f.title_zh || f.title_en) + '</strong></div>')
      + '</div>'
      + '<div class="wl-item-body">'
      +   '<div class="wl-item-title" title="' + escapeHtml(f.title_zh) + '">' + escapeHtml(f.title_zh || f.title_en) + '</div>'
      +   '<div class="wl-item-sub">' + escapeHtml(f.director || "未知导演") + '</div>'
      +   '<div class="wl-item-meta tabular-nums">'
      +     (f.year ? '<span>' + f.year + '</span>' : '')
      +     (f.runtime ? '<span>' + f.runtime + 'm</span>' : '')
      +     (countriesText ? '<span>' + escapeHtml(countriesText) + '</span>' : '')
      +   '</div>'
      +   '<div class="wl-item-actions">'
      +     '<button class="mini-btn accent" data-wl-watched="' + escapeHtml(f.id) + '" title="标记为已看"><i data-lucide="check"></i> 已看</button>'
      +     '<button class="mini-btn" data-wl-open="' + escapeHtml(f.id) + '" title="查看详情"><i data-lucide="eye"></i> 详情</button>'
      +   '</div>'
      + '</div>'
      + '</article>';
  }

  function spinPicker(candidates, films, callbacks) {
    if (!candidates.length || state.spinning) return;
    state.spinning = true;
    const stage = document.getElementById("picker-stage");
    let ticks = 0;
    const totalTicks = 14;

    const timer = setInterval(function () {
      const rand = candidates[Math.floor(Math.random() * candidates.length)];
      ticks++;
      if (stage) {
        stage.innerHTML = '<div class="picker-spinning">'
          + '<div class="reel-pulse"></div>'
          + '<div class="reel-flash-year tabular-nums">' + (rand.year || "••••") + '</div>'
          + '<div class="reel-flash-title">' + escapeHtml(rand.title_zh || rand.title_en) + '</div>'
          + '<div class="reel-flash-dir">' + escapeHtml(rand.director || "") + '</div>'
          + '</div>';
      }
      if (ticks >= totalTicks) {
        clearInterval(timer);
        state.spinning = false;
        const chosen = candidates[Math.floor(Math.random() * candidates.length)];
        state.pickedFilmId = chosen.id;
        render(films, callbacks);
        // Hydrate chosen film from TMDB if missing poster/overview
        if ((!chosen.poster_url || !chosen.overview) && callbacks && callbacks.onHydrateSingle) {
          callbacks.onHydrateSingle(chosen.id);
        }
      }
    }, 75);
  }

  function bindEvents(root, films, candidates, callbacks) {
    const rtSel = root.querySelector("#wl-pick-runtime");
    const decSel = root.querySelector("#wl-pick-decade");
    const cSel = root.querySelector("#wl-pick-country");
    const spinBtn = root.querySelector("#btn-spin-picker");
    const listSearch = root.querySelector("#wl-list-search");
    const prevBtn = root.querySelector("#wl-prev-page");
    const nextBtn = root.querySelector("#wl-next-page");

    if (rtSel) rtSel.addEventListener("change", function () { state.runtimeFilter = rtSel.value; render(films, callbacks); });
    if (decSel) decSel.addEventListener("change", function () { state.decadeFilter = decSel.value; render(films, callbacks); });
    if (cSel) cSel.addEventListener("change", function () { state.countryFilter = cSel.value; render(films, callbacks); });
    if (spinBtn) spinBtn.addEventListener("click", function () { spinPicker(candidates, films, callbacks); });

    if (listSearch) {
      listSearch.addEventListener("input", function () {
        state.search = listSearch.value;
        state.page = 1;
        render(films, callbacks);
        const inp = document.getElementById("wl-list-search");
        if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
      });
    }
    if (prevBtn) prevBtn.addEventListener("click", function () { if (state.page > 1) { state.page--; render(films, callbacks); } });
    if (nextBtn) nextBtn.addEventListener("click", function () { state.page++; render(films, callbacks); });

    // Picker result actions
    root.querySelectorAll("[data-pick-action]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const action = btn.getAttribute("data-pick-action");
        const id = btn.getAttribute("data-id");
        if (action === "respin") {
          spinPicker(candidates, films, callbacks);
        } else if (action === "open-detail" && callbacks && callbacks.onOpenFilm) {
          callbacks.onOpenFilm(id);
        } else if (action === "mark-watched" && callbacks && callbacks.onMarkWatched) {
          state.pickedFilmId = null;
          callbacks.onMarkWatched(id);
        }
      });
    });

    // Quick add TMDB search
    const qInput = root.querySelector("#wl-quick-input");
    const qBtn = root.querySelector("#wl-quick-search-btn");
    async function runQuickSearch() {
      const q = qInput ? qInput.value.trim() : "";
      if (!q) return;
      const box = document.getElementById("wl-quick-results");
      if (box) box.innerHTML = '<div class="quick-empty">正在从 TMDB 检索...</div>';
      try {
        state.quickResults = await global.CineTMDB.searchMovies(q, null, callbacks.getSettings());
        if (box) {
          box.innerHTML = renderQuickResults();
          if (global.lucide) global.lucide.createIcons();
          bindQuickAddButtons(box, callbacks);
        }
      } catch (err) {
        if (box) box.innerHTML = '<div class="quick-empty error-text">' + escapeHtml(err.message) + '</div>';
      }
    }
    if (qBtn) qBtn.addEventListener("click", runQuickSearch);
    if (qInput) qInput.addEventListener("keydown", function (e) { if (e.key === "Enter") runQuickSearch(); });
    bindQuickAddButtons(root, callbacks);

    // Watchlist item card interactions
    root.querySelectorAll("[data-wl-watched]").forEach(function (btn) {
      btn.addEventListener("click", function (e) {
        e.stopPropagation();
        if (callbacks && callbacks.onMarkWatched) callbacks.onMarkWatched(btn.getAttribute("data-wl-watched"));
      });
    });
    root.querySelectorAll("[data-wl-open]").forEach(function (el) {
      el.addEventListener("click", function (e) {
        if (e.target.closest("[data-wl-watched]")) return;
        if (callbacks && callbacks.onOpenFilm) callbacks.onOpenFilm(el.getAttribute("data-wl-open"));
      });
    });
  }

  function bindQuickAddButtons(container, callbacks) {
    container.querySelectorAll("[data-quick-add-idx]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        const idx = parseInt(btn.getAttribute("data-quick-add-idx"), 10);
        const item = state.quickResults[idx];
        if (!item) return;
        btn.disabled = true;
        btn.textContent = "拉取中...";
        try {
          const detail = await global.CineTMDB.getDetails(item.tmdb_id, item.media_type, item.season_number, callbacks.getSettings());
          if (callbacks && callbacks.onQuickAddWatchlist) {
            callbacks.onQuickAddWatchlist(detail);
          }
          btn.textContent = "已加入";
        } catch (err) {
          btn.disabled = false;
          btn.textContent = "重试";
          if (callbacks && callbacks.onToast) callbacks.onToast(err.message, "error");
        }
      });
    });
  }

  global.CineWatchlist = {
    render: render
  };
})(window);
