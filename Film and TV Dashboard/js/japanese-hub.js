/* ==========================================================================
   CineVault — Module E: Japanese Cinema Hub (日影专区)
   - Browser-side SheetJS (.xlsx) lineage parser & localStorage persistence
   - 3 Core Lineage Threads + 9-Generation Collapsible Era Explorer
   - Auto-matching with user's film archive (watched count, avg rating, unlock status)
   - Director Deep-Dive Sidebar with Masterpieces, Complete Filmography & One-Click TMDB Add
   ========================================================================== */
(function (global) {
  "use strict";

  const state = {
    unlockFilter: "all", // all | unlocked | locked
    search: "",
    viewMode: "eras", // eras | threads
    collapsedGens: {},
    activeDirectorId: null,
    filmographyFilter: "all" // all | unwatched | watched
  };

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getDirectorAliases(name) {
    const raw = String(name || "").trim();
    const parts = raw.split(/[（()）\/、]+/).map(function (x) { return x.trim(); }).filter(Boolean);
    return Array.from(new Set(parts.map(global.CineSchema.normalizeNameForMatch).filter(Boolean)));
  }

  function matchDirectorFilms(director, films) {
    const aliases = getDirectorAliases(director.name);
    if (!aliases.length) return { watched: [], watchlist: [], all: [], avgRating: null };

    const matched = films.filter(function (f) {
      const dirNorm = global.CineSchema.normalizeNameForMatch(f.director);
      if (!dirNorm) return false;
      return aliases.some(function (a) { return a.length >= 2 && dirNorm.indexOf(a) !== -1; });
    });

    const watched = matched.filter(function (f) { return global.CineSchema.isWatchedStatus(f.status); });
    const watchlist = matched.filter(function (f) { return f.status === "watchlist" || f.status === "watching"; });
    const rated = watched.filter(function (f) { return f.my_rating !== null && f.my_rating !== undefined; });
    const avg = rated.length
      ? rated.reduce(function (acc, f) { return acc + f.my_rating; }, 0) / rated.length
      : null;

    return {
      watched: watched,
      watchlist: watchlist,
      all: matched,
      avgRating: avg
    };
  }

  function findWorkInArchive(workTitle, directorMatchedFilms, allFilms) {
    const target = global.CineSchema.normalizeNameForMatch(workTitle);
    if (!target) return null;

    // Prefer exact/partial match within this director's matched films first
    function checkPool(pool) {
      for (let i = 0; i < pool.length; i++) {
        const f = pool[i];
        const zh = global.CineSchema.normalizeNameForMatch(f.title_zh);
        const en = global.CineSchema.normalizeNameForMatch(f.title_en);
        if (zh && (zh === target || (target.length >= 3 && (zh.indexOf(target) !== -1 || target.indexOf(zh) !== -1)))) {
          return f;
        }
        if (en && (en === target || (target.length >= 4 && (en.indexOf(target) !== -1 || target.indexOf(en) !== -1)))) {
          return f;
        }
      }
      return null;
    }

    return checkPool(directorMatchedFilms) || checkPool(allFilms);
  }

  function render(lineage, films, callbacks) {
    const root = document.getElementById("jphub-view-root");
    if (!root) return;

    const directors = (lineage && Array.isArray(lineage.directors)) ? lineage.directors : [];
    const threads = (lineage && Array.isArray(lineage.threads)) ? lineage.threads : [];

    // Compute matches for all directors
    const enriched = directors.map(function (d) {
      const m = matchDirectorFilms(d, films);
      return Object.assign({}, d, { match: m, unlocked: m.watched.length > 0 });
    });

    const unlockedCount = enriched.filter(function (d) { return d.unlocked; }).length;
    const jpWatchedFilms = films.filter(function (f) {
      return global.CineSchema.isWatchedStatus(f.status) && f.countries && f.countries.indexOf("JP") !== -1;
    });
    const jpRated = jpWatchedFilms.filter(function (f) { return f.my_rating !== null && f.my_rating !== undefined; });
    const jpAvg = jpRated.length
      ? (jpRated.reduce(function (s, f) { return s + f.my_rating; }, 0) / jpRated.length).toFixed(2)
      : "—";

    const q = state.search.trim().toLowerCase();
    const filtered = enriched.filter(function (d) {
      if (state.unlockFilter === "unlocked" && !d.unlocked) return false;
      if (state.unlockFilter === "locked" && d.unlocked) return false;
      if (!q) return true;
      return d.name.toLowerCase().indexOf(q) !== -1
        || (d.school || "").toLowerCase().indexOf(q) !== -1
        || (d.lineage || "").toLowerCase().indexOf(q) !== -1
        || (d.style || "").toLowerCase().indexOf(q) !== -1
        || (d.masterpieces_raw || "").toLowerCase().indexOf(q) !== -1;
    });

    // Group by generation preserving original order
    const genOrder = [];
    const genGroups = {};
    filtered.forEach(function (d) {
      const g = d.generation || "其他代际";
      if (!genGroups[g]) {
        genGroups[g] = [];
        genOrder.push(g);
      }
      genGroups[g].push(d);
    });

    root.innerHTML = ''
      // Top Banner & Excel Importer
      + '<section class="bento-card jphub-hero">'
      +   '<div class="jphub-hero-top">'
      +     '<div>'
      +       '<div class="eyebrow">JAPANESE CINEMA ARCHIVE · 日本映画谱系</div>'
      +       '<h2 class="card-title jphub-title"><i data-lucide="git-branch"></i> 日影导演谱系与时代脉络探索</h2>'
      +       '<p class="muted-desc">数据源：' + escapeHtml((lineage && lineage.source_file) || "未导入谱系表") + ' · 自动与您的个人观影库实时比对解锁状态与均分</p>'
      +     '</div>'
      +     '<div class="jphub-upload-wrap">'
      +       '<input type="file" id="jp-xlsx-file-input" accept=".xlsx,.xls" hidden />'
      +       '<button id="btn-import-jp-xlsx" class="btn btn-primary"><i data-lucide="file-spreadsheet"></i> 导入日本导演谱系 Excel (.xlsx)</button>'
      +     '</div>'
      +   '</div>'

      +   '<div class="jphub-kpi-strip">'
      +     '<div class="mini-kpi"><span>谱系导演</span><strong class="tabular-nums">' + directors.length + ' <small>位</small></strong></div>'
      +     '<div class="mini-kpi accent-purple"><span>已解锁导演</span><strong class="tabular-nums">' + unlockedCount + ' <small>/ ' + directors.length + ' (' + (directors.length ? Math.round((unlockedCount / directors.length) * 100) : 0) + '%)</small></strong></div>'
      +     '<div class="mini-kpi accent-red"><span>日影已看总数</span><strong class="tabular-nums">' + jpWatchedFilms.length + ' <small>部</small></strong></div>'
      +     '<div class="mini-kpi"><span>日影个人均分</span><strong class="tabular-nums">' + jpAvg + '</strong></div>'
      +   '</div>'

      // Three Core Lineage Threads
      +   (threads.length ? renderThreadsPanel(threads, enriched) : '')
      + '</section>'

      // Filter toolbar
      + '<div class="jphub-toolbar bento-card">'
      +   '<div class="segmented-control">'
      +     '<button class="seg-btn' + (state.unlockFilter === "all" ? " active" : "") + '" data-jp-filter="all">全部 (' + enriched.length + ')</button>'
      +     '<button class="seg-btn' + (state.unlockFilter === "unlocked" ? " active" : "") + '" data-jp-filter="unlocked">已解锁 (' + unlockedCount + ')</button>'
      +     '<button class="seg-btn' + (state.unlockFilter === "locked" ? " active" : "") + '" data-jp-filter="locked">待解锁 (' + (enriched.length - unlockedCount) + ')</button>'
      +   '</div>'
      +   '<div class="search-input-wrap jphub-search">'
      +     '<i data-lucide="search"></i>'
      +     '<input type="text" id="jp-dir-search" class="cinema-input" value="' + escapeHtml(state.search) + '" placeholder="搜索导演、流派、师承、代表作..." />'
      +   '</div>'
      + '</div>'

      // Generations Explorer
      + '<div class="jphub-generations">'
      +   (genOrder.length
            ? genOrder.map(function (gen) { return renderGenerationSection(gen, genGroups[gen]); }).join("")
            : '<div class="bento-card empty-state">未找到符合条件的日本导演，可点击上方按钮导入《日本导演谱系完整梳理.xlsx》。</div>')
      + '</div>';

    bindEvents(root, lineage, enriched, films, callbacks);

    // Refresh active director drawer if open
    if (state.activeDirectorId) {
      const activeDir = enriched.find(function (d) { return d.id === state.activeDirectorId; });
      if (activeDir) renderDirectorDrawer(activeDir, films, callbacks);
    }

    if (global.lucide) global.lucide.createIcons();
  }

  function renderThreadsPanel(threads, enrichedDirectors) {
    return '<div class="lineage-threads-wrap">'
      + '<div class="threads-label"><i data-lucide="waypoints"></i> 三条核心传承主线（点击节点查看导演谱系详情）</div>'
      + '<div class="threads-grid">'
      + threads.map(function (t, idx) {
          const nodesHtml = (t.chain || []).map(function (name, nIdx) {
            const normTarget = global.CineSchema.normalizeNameForMatch(name);
            const found = enrichedDirectors.find(function (d) {
              const dNorm = global.CineSchema.normalizeNameForMatch(d.name);
              return dNorm.indexOf(normTarget) !== -1 || normTarget.indexOf(dNorm) !== -1;
            });
            const isUnlocked = found && found.unlocked;
            const countTag = isUnlocked ? ' <span class="node-cnt tabular-nums">' + found.match.watched.length + '</span>' : '';
            const arrow = nIdx < t.chain.length - 1 ? '<span class="thread-arrow">→</span>' : '';
            return '<button class="thread-node' + (isUnlocked ? " unlocked" : "") + '" data-open-dir="' + (found ? escapeHtml(found.id) : "") + '">'
              + escapeHtml(name) + countTag + '</button>' + arrow;
          }).join("");

          return '<div class="thread-card thread-accent-' + idx + '">'
            + '<div class="thread-title">' + escapeHtml(t.name) + '</div>'
            + '<div class="thread-chain">' + nodesHtml + '</div>'
            + '<div class="thread-theme">' + escapeHtml(t.theme) + '</div>'
            + '</div>';
        }).join("")
      + '</div>'
      + '</div>';
  }

  function renderGenerationSection(gen, dirs) {
    const unlocked = dirs.filter(function (d) { return d.unlocked; }).length;
    const pct = dirs.length ? Math.round((unlocked / dirs.length) * 100) : 0;
    const isCollapsed = Boolean(state.collapsedGens[gen]);

    return '<section class="bento-card gen-section' + (isCollapsed ? " collapsed" : "") + '">'
      + '<button class="gen-header" data-toggle-gen="' + escapeHtml(gen) + '">'
      +   '<div class="gen-title-wrap">'
      +     '<i data-lucide="' + (isCollapsed ? "chevron-right" : "chevron-down") + '"></i>'
      +     '<h3 class="gen-title">' + escapeHtml(gen) + '</h3>'
      +     '<span class="gen-progress-text tabular-nums">' + unlocked + ' / ' + dirs.length + ' 位已解锁</span>'
      +   '</div>'
      +   '<div class="gen-progress-bar"><div class="gen-progress-fill" style="width:' + pct + '%"></div></div>'
      + '</button>'
      + (isCollapsed ? '' : (
          '<div class="director-cards-grid">'
          + dirs.map(function (d) { return renderDirectorCard(d); }).join("")
          + '</div>'
        ))
      + '</section>';
  }

  function renderDirectorCard(d) {
    const m = d.match;
    const avgText = m.avgRating !== null ? m.avgRating.toFixed(1) : "—";
    const statusBadge = d.unlocked
      ? '<span class="dir-badge unlocked tabular-nums">' + m.watched.length + '部 · 均分 ' + avgText + '</span>'
      : '<span class="dir-badge locked">待解锁</span>';

    return '<article class="director-card' + (d.unlocked ? " is-unlocked" : " is-locked") + '" data-open-dir="' + escapeHtml(d.id) + '">'
      + '<div class="dir-card-top">'
      +   '<div>'
      +     '<div class="dir-name">' + escapeHtml(d.name) + '</div>'
      +     '<div class="dir-life tabular-nums">' + escapeHtml(d.lifespan || "") + '</div>'
      +   '</div>'
      +   statusBadge
      + '</div>'
      + '<div class="dir-school">' + escapeHtml(d.school || "") + '</div>'
      + '<p class="dir-style">' + escapeHtml(d.style || d.lineage || "") + '</p>'
      + '<div class="dir-footer">'
      +   '<div class="dir-reps" title="' + escapeHtml(d.masterpieces_raw) + '">' + escapeHtml(d.masterpieces_raw || "") + '</div>'
      +   '<div class="dir-counts tabular-nums">'
      +     (m.watchlist.length ? '<span class="dir-wl-pill">想看 ' + m.watchlist.length + '</span>' : '')
      +     (d.filmography && d.filmography.length ? '<span class="dir-total-pill">片目 ' + d.filmography.length + '</span>' : '')
      +   '</div>'
      + '</div>'
      + '</article>';
  }

  function renderDirectorDrawer(director, films, callbacks) {
    const drawer = document.getElementById("jp-director-drawer");
    const backdrop = document.getElementById("jp-director-backdrop");
    if (!drawer || !backdrop) return;

    const m = director.match;
    const avgText = m.avgRating !== null ? m.avgRating.toFixed(2) : "—";

    // Build masterpieces comparison
    const masterpiecesList = (director.masterpieces || []).map(function (title) {
      const found = findWorkInArchive(title, m.all, films);
      return { title: title, film: found };
    });

    // Build full filmography comparison
    const filmographyItems = (director.filmography || []).map(function (w) {
      const found = findWorkInArchive(w.title, m.all, films);
      return { title: w.title, year: w.year, raw: w.raw, film: found };
    });

    const filteredFilmography = filmographyItems.filter(function (item) {
      if (state.filmographyFilter === "watched") return item.film && global.CineSchema.isWatchedStatus(item.film.status);
      if (state.filmographyFilter === "unwatched") return !item.film || !global.CineSchema.isWatchedStatus(item.film.status);
      return true;
    });

    drawer.innerHTML = ''
      + '<div class="drawer-header-bar">'
      +   '<div>'
      +     '<div class="eyebrow">' + escapeHtml(director.generation) + ' · ' + escapeHtml(director.school) + '</div>'
      +     '<h2 class="drawer-title">' + escapeHtml(director.name) + ' <span class="drawer-life tabular-nums">' + escapeHtml(director.lifespan) + '</span></h2>'
      +   '</div>'
      +   '<button class="btn-icon" id="close-jp-drawer"><i data-lucide="x"></i></button>'
      + '</div>'
      + '<div class="drawer-body">'
      +   '<div class="dir-drawer-stats">'
      +     '<div class="mini-kpi accent-purple"><span>已看部数</span><strong class="tabular-nums">' + m.watched.length + '</strong></div>'
      +     '<div class="mini-kpi"><span>想看部数</span><strong class="tabular-nums">' + m.watchlist.length + '</strong></div>'
      +     '<div class="mini-kpi accent-red"><span>个人均分</span><strong class="tabular-nums">' + avgText + '</strong></div>'
      +     '<div class="mini-kpi"><span>总记录片目</span><strong class="tabular-nums">' + filmographyItems.length + '</strong></div>'
      +   '</div>'

      +   (m.all.length ? '<button class="btn btn-secondary btn-full" id="btn-filter-dir-gallery"><i data-lucide="filter"></i> 在主画廊中查看该导演的全部 ' + m.all.length + ' 条记录</button>' : '')

      +   '<div class="drawer-info-card">'
      +     '<div class="info-row"><span>传承脉络</span><p>' + escapeHtml(director.lineage || "—") + '</p></div>'
      +     '<div class="info-row"><span>核心风格</span><p>' + escapeHtml(director.style || "—") + '</p></div>'
      +   '</div>'

      +   '<div class="drawer-section">'
      +     '<h3 class="drawer-sec-title"><i data-lucide="award"></i> 代表作清单</h3>'
      +     '<div class="works-list">'
      +       (masterpiecesList.length ? masterpiecesList.map(function (w) {
                return renderWorkRow(w.title, null, w.film, director.name);
              }).join("") : '<div class="muted-desc">暂无代表作条目</div>')
      +     '</div>'
      +   '</div>'

      +   '<div class="drawer-section">'
      +     '<div class="drawer-sec-head">'
      +       '<h3 class="drawer-sec-title"><i data-lucide="film"></i> 完整补完片单 (' + filmographyItems.length + ')</h3>'
      +       '<div class="segmented-control sm">'
      +         '<button class="seg-btn' + (state.filmographyFilter === "all" ? " active" : "") + '" data-fg-filter="all">全部</button>'
      +         '<button class="seg-btn' + (state.filmographyFilter === "unwatched" ? " active" : "") + '" data-fg-filter="unwatched">未看</button>'
      +         '<button class="seg-btn' + (state.filmographyFilter === "watched" ? " active" : "") + '" data-fg-filter="watched">已看</button>'
      +       '</div>'
      +     '</div>'
      +     '<div class="works-list compact">'
      +       (filteredFilmography.length
                ? filteredFilmography.slice(0, 120).map(function (w) {
                    return renderWorkRow(w.title, w.year, w.film, director.name);
                  }).join("")
                : '<div class="muted-desc">该筛选下暂无条目</div>')
      +     '</div>'
      +   '</div>'
      + '</div>';

    backdrop.classList.add("open");
    drawer.classList.add("open");

    const closeBtn = drawer.querySelector("#close-jp-drawer");
    if (closeBtn) closeBtn.addEventListener("click", closeDrawer);

    const filterGalBtn = drawer.querySelector("#btn-filter-dir-gallery");
    if (filterGalBtn && callbacks && callbacks.onFilterDirectorInGallery) {
      filterGalBtn.addEventListener("click", function () {
        closeDrawer();
        callbacks.onFilterDirectorInGallery(director.name.split(/[（(]/)[0].trim());
      });
    }

    drawer.querySelectorAll("[data-fg-filter]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.filmographyFilter = btn.getAttribute("data-fg-filter");
        renderDirectorDrawer(director, films, callbacks);
      });
    });

    drawer.querySelectorAll("[data-open-film-id]").forEach(function (el) {
      el.addEventListener("click", function () {
        if (callbacks && callbacks.onOpenFilm) callbacks.onOpenFilm(el.getAttribute("data-open-film-id"));
      });
    });

    drawer.querySelectorAll("[data-tmdb-add-title]").forEach(function (btn) {
      btn.addEventListener("click", async function () {
        const title = btn.getAttribute("data-tmdb-add-title");
        const yr = btn.getAttribute("data-tmdb-add-year");
        const dirName = btn.getAttribute("data-tmdb-add-dir");
        if (callbacks && callbacks.onSearchAndAddWatchlist) {
          await callbacks.onSearchAndAddWatchlist(title, yr ? Number(yr) : null, dirName, btn);
        }
      });
    });

    if (global.lucide) global.lucide.createIcons();
  }

  function renderWorkRow(title, year, matchedFilm, directorName) {
    if (matchedFilm) {
      const isWatched = global.CineSchema.isWatchedStatus(matchedFilm.status);
      const pill = isWatched
        ? '<span class="work-status watched tabular-nums">已看' + (matchedFilm.my_rating !== null ? ' · ' + matchedFilm.my_rating.toFixed(1) : '') + '</span>'
        : '<span class="work-status watchlist">已在想看</span>';
      return '<div class="work-row matched" data-open-film-id="' + escapeHtml(matchedFilm.id) + '">'
        + '<div class="work-row-main">'
        +   '<span class="work-title">《' + escapeHtml(title) + '》</span>'
        +   (year ? '<span class="work-year tabular-nums">' + year + '</span>' : (matchedFilm.year ? '<span class="work-year tabular-nums">' + matchedFilm.year + '</span>' : ''))
        + '</div>'
        + pill
        + '</div>';
    }
    return '<div class="work-row unwatched">'
      + '<div class="work-row-main">'
      +   '<span class="work-title">《' + escapeHtml(title) + '》</span>'
      +   (year ? '<span class="work-year tabular-nums">' + year + '</span>' : '')
      + '</div>'
      + '<button class="mini-btn accent" data-tmdb-add-title="' + escapeHtml(title) + '" data-tmdb-add-year="' + escapeHtml(year || "") + '" data-tmdb-add-dir="' + escapeHtml(directorName) + '">'
      +   '<i data-lucide="plus"></i> TMDB 加入想看'
      + '</button>'
      + '</div>';
  }

  function closeDrawer() {
    state.activeDirectorId = null;
    const drawer = document.getElementById("jp-director-drawer");
    const backdrop = document.getElementById("jp-director-backdrop");
    if (drawer) drawer.classList.remove("open");
    if (backdrop) backdrop.classList.remove("open");
  }

  function bindEvents(root, lineage, enriched, films, callbacks) {
    const fileInput = root.querySelector("#jp-xlsx-file-input");
    const importBtn = root.querySelector("#btn-import-jp-xlsx");
    if (importBtn && fileInput) {
      importBtn.addEventListener("click", function () { fileInput.click(); });
      fileInput.addEventListener("change", function () {
        const file = fileInput.files && fileInput.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = function (ev) {
          try {
            const data = new Uint8Array(ev.target.result);
            const wb = global.XLSX.read(data, { type: "array" });
            const parsed = global.CineSchema.parseLineageWorkbook(wb);
            parsed.source_file = file.name;
            if (callbacks && callbacks.onImportLineage) {
              callbacks.onImportLineage(parsed);
            }
          } catch (err) {
            if (callbacks && callbacks.onToast) callbacks.onToast("Excel 解析失败：" + err.message, "error");
          }
        };
        reader.readAsArrayBuffer(file);
        fileInput.value = "";
      });
    }

    root.querySelectorAll("[data-jp-filter]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.unlockFilter = btn.getAttribute("data-jp-filter");
        render(lineage, films, callbacks);
      });
    });

    const searchInp = root.querySelector("#jp-dir-search");
    if (searchInp) {
      searchInp.addEventListener("input", function () {
        state.search = searchInp.value;
        render(lineage, films, callbacks);
        const inp = document.getElementById("jp-dir-search");
        if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
      });
    }

    root.querySelectorAll("[data-toggle-gen]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const g = btn.getAttribute("data-toggle-gen");
        state.collapsedGens[g] = !state.collapsedGens[g];
        render(lineage, films, callbacks);
      });
    });

    root.querySelectorAll("[data-open-dir]").forEach(function (el) {
      el.addEventListener("click", function () {
        const id = el.getAttribute("data-open-dir");
        if (!id) return;
        const dir = enriched.find(function (d) { return d.id === id; });
        if (!dir) return;
        state.activeDirectorId = id;
        state.filmographyFilter = "all";
        renderDirectorDrawer(dir, films, callbacks);
      });
    });

    const backdrop = document.getElementById("jp-director-backdrop");
    if (backdrop) {
      backdrop.onclick = closeDrawer;
    }
  }

  global.CineJapaneseHub = {
    render: render,
    closeDrawer: closeDrawer
  };
})(window);
