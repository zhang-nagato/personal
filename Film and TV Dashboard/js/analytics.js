/* ==========================================================================
   CineVault — Module C: Deep Analytics Panel (ECharts)
   1. World Map Heatmap (world-atlas TopoJSON + micro-territory scatter pins)
   2. Release Year / Decade Distribution
   3. Director / Cinematographer Leaderboard
   4. Personal vs Public Rating Scatter/Bubble Chart (y = x + quadrant labels)
   ========================================================================== */
(function (global) {
  "use strict";

  const ECHARTS_WORLD_URLS = [
    "https://cdn.jsdelivr.net/npm/echarts@4.9.0/map/json/world.json",
    "https://unpkg.com/echarts@4.9.0/map/json/world.json"
  ];

  const WORLD_ATLAS_URLS = [
    "https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json",
    "https://unpkg.com/world-atlas@2/countries-110m.json"
  ];

  // Map ECharts world.json English country names -> ISO2 codes
  const ECHARTS_NAME_TO_ISO = {
    "china": "CN", "taiwan": "TW", "japan": "JP",
    "korea": "KR", "south korea": "KR", "dem. rep. korea": "KP", "north korea": "KP",
    "united states": "US", "united states of america": "US",
    "united kingdom": "GB", "france": "FR", "germany": "DE", "italy": "IT",
    "spain": "ES", "russia": "RU", "russian federation": "RU",
    "canada": "CA", "australia": "AU", "new zealand": "NZ",
    "sweden": "SE", "denmark": "DK", "norway": "NO", "finland": "FI", "iceland": "IS",
    "switzerland": "CH", "austria": "AT", "belgium": "BE", "netherlands": "NL",
    "luxembourg": "LU", "ireland": "IE", "portugal": "PT", "greece": "GR",
    "poland": "PL", "czech rep.": "CZ", "czechia": "CZ", "czech republic": "CZ",
    "slovakia": "SK", "hungary": "HU", "romania": "RO", "bulgaria": "BG",
    "ukraine": "UA", "belarus": "BY", "serbia": "RS", "croatia": "HR",
    "bosnia and herz.": "BA", "slovenia": "SI", "albania": "AL",
    "estonia": "EE", "latvia": "LV", "lithuania": "LT",
    "georgia": "GE", "armenia": "AM", "azerbaijan": "AZ",
    "kazakhstan": "KZ", "uzbekistan": "UZ", "kyrgyzstan": "KG",
    "iran": "IR", "iraq": "IQ", "turkey": "TR", "israel": "IL",
    "palestine": "PS", "lebanon": "LB", "syria": "SY", "jordan": "JO",
    "saudi arabia": "SA", "united arab emirates": "AE", "qatar": "QA",
    "egypt": "EG", "morocco": "MA", "w. sahara": "MA", "tunisia": "TN",
    "algeria": "DZ", "south africa": "ZA", "nigeria": "NG", "kenya": "KE",
    "ethiopia": "ET", "senegal": "SN", "mali": "ML",
    "india": "IN", "pakistan": "PK", "bangladesh": "BD", "sri lanka": "LK",
    "nepal": "NP", "bhutan": "BT", "thailand": "TH", "vietnam": "VN",
    "singapore": "SG", "malaysia": "MY", "indonesia": "ID", "philippines": "PH",
    "myanmar": "MM", "cambodia": "KH", "lao pdr": "LA", "laos": "LA", "mongolia": "MN",
    "mexico": "MX", "brazil": "BR", "argentina": "AR", "chile": "CL",
    "colombia": "CO", "peru": "PE", "venezuela": "VE", "uruguay": "UY",
    "cuba": "CU", "dominican rep.": "DO", "panama": "PA", "costa rica": "CR",
    "guatemala": "GT", "ecuador": "EC", "bolivia": "BO", "paraguay": "PY",
    "jamaica": "JM", "haiti": "HT", "puerto rico": "PR", "cyprus": "CY",
    "macedonia": "MK", "north macedonia": "MK", "montenegro": "ME",
    "moldova": "MD", "afghanistan": "AF", "greenland": "GL", "n. cyprus": "CY"
  };

  let worldMapReady = false;
  let worldMapPromise = null;
  const chartInstances = {};

  function getChart(domId) {
    const el = document.getElementById(domId);
    if (!el || !global.echarts) return null;
    if (chartInstances[domId] && !chartInstances[domId].isDisposed()) {
      if (chartInstances[domId].getDom() === el) {
        return chartInstances[domId];
      }
      chartInstances[domId].dispose();
    }
    const inst = global.echarts.init(el, null, { renderer: "canvas" });
    chartInstances[domId] = inst;
    return inst;
  }

  function resizeAll() {
    Object.keys(chartInstances).forEach(function (k) {
      const c = chartInstances[k];
      if (c && !c.isDisposed()) {
        try { c.resize(); } catch (_) {}
      }
    });
  }

  async function ensureWorldMapRegistered() {
    if (worldMapReady) return true;
    if (worldMapPromise) return worldMapPromise;

    worldMapPromise = (async function () {
      if (!global.echarts) return false;

      // Primary: Official ECharts world.json (antimeridian-clean GeoJSON, zero horizontal wrap artifacts)
      for (let i = 0; i < ECHARTS_WORLD_URLS.length; i++) {
        try {
          const res = await fetch(ECHARTS_WORLD_URLS[i]);
          if (res.ok) {
            const rawGeo = await res.json();
            if (rawGeo && Array.isArray(rawGeo.features)) {
              const features = rawGeo.features
                .filter(function (f) {
                  const nm = (f.properties && f.properties.name || "").toLowerCase();
                  return nm !== "antarctica";
                })
                .map(function (f) {
                  const origName = (f.properties && f.properties.name) || "";
                  const lower = origName.toLowerCase().trim();
                  const iso = ECHARTS_NAME_TO_ISO[lower] || global.CineSchema.normalizeCountryCode(origName) || origName;
                  return Object.assign({}, f, {
                    properties: Object.assign({}, f.properties, {
                      name: iso,
                      iso: iso,
                      origName: origName
                    })
                  });
                });

              // Ensure Taiwan (TW) is split out as an independent region on the world map
              const hasTwFeature = features.some(function (f) { return f.properties && f.properties.name === "TW"; });
              if (!hasTwFeature) {
                const twPolys = [];
                const isTaiwanPoly = function (poly) {
                  const ring = Array.isArray(poly) && Array.isArray(poly[0]) ? poly[0] : null;
                  if (!ring || !ring.length) return false;
                  let minLon = 180, maxLon = -180, minLat = 90, maxLat = -90;
                  for (let k = 0; k < ring.length; k++) {
                    const lon = ring[k][0], lat = ring[k][1];
                    if (lon < minLon) minLon = lon;
                    if (lon > maxLon) maxLon = lon;
                    if (lat < minLat) minLat = lat;
                    if (lat > maxLat) maxLat = lat;
                  }
                  return minLon >= 119.0 && maxLon <= 123.0 && minLat >= 21.5 && maxLat <= 25.8;
                };

                features.forEach(function (f) {
                  if (f.properties && f.properties.name === "CN" && f.geometry && f.geometry.type === "MultiPolygon") {
                    const keep = [];
                    f.geometry.coordinates.forEach(function (poly) {
                      if (isTaiwanPoly(poly)) twPolys.push(poly);
                      else keep.push(poly);
                    });
                    if (twPolys.length) {
                      f.geometry = { type: "MultiPolygon", coordinates: keep };
                    }
                  }
                });

                const twGeometry = twPolys.length
                  ? (twPolys.length === 1
                      ? { type: "Polygon", coordinates: twPolys[0] }
                      : { type: "MultiPolygon", coordinates: twPolys })
                  : {
                      type: "Polygon",
                      coordinates: [[[121.77, 24.97], [121.66, 24.48], [121.50, 23.95], [121.39, 23.14], [121.00, 22.58], [120.75, 21.95], [120.23, 22.81], [120.11, 23.51], [120.51, 24.21], [121.02, 24.85], [121.56, 25.25], [121.95, 25.00], [121.77, 24.97]]]
                    };

                features.push({
                  type: "Feature",
                  properties: { name: "TW", iso: "TW", origName: "Taiwan" },
                  geometry: twGeometry
                });
              }

              global.echarts.registerMap("world_cinevault", {
                type: "FeatureCollection",
                features: features
              });
              worldMapReady = true;
              return true;
            }
          }
        } catch (_) {}
      }

      // Fallback: world-atlas TopoJSON with antimeridian filtering
      if (!global.topojson) {
        worldMapPromise = null;
        return false;
      }
      let topo = null;
      for (let i = 0; i < WORLD_ATLAS_URLS.length; i++) {
        try {
          const res = await fetch(WORLD_ATLAS_URLS[i]);
          if (res.ok) {
            topo = await res.json();
            break;
          }
        } catch (_) {}
      }
      if (!topo || !topo.objects || !topo.objects.countries) {
        worldMapPromise = null;
        return false;
      }

      function ringCrossesAntimeridian(ring) {
        if (!Array.isArray(ring) || ring.length < 2) return false;
        let minLon = 180;
        let maxLon = -180;
        for (let i = 0; i < ring.length; i++) {
          const lon = ring[i][0];
          if (lon < minLon) minLon = lon;
          if (lon > maxLon) maxLon = lon;
          if (i > 0 && Math.abs(lon - ring[i - 1][0]) > 160) return true;
        }
        return (maxLon - minLon) > 175;
      }

      function sanitizeGeometry(geom) {
        if (!geom || !geom.coordinates) return geom;
        if (geom.type === "Polygon") {
          const clean = geom.coordinates.filter(function (ring) { return !ringCrossesAntimeridian(ring); });
          return clean.length ? { type: "Polygon", coordinates: clean } : null;
        }
        if (geom.type === "MultiPolygon") {
          const cleanPolys = geom.coordinates
            .map(function (poly) {
              return poly.filter(function (ring) { return !ringCrossesAntimeridian(ring); });
            })
            .filter(function (poly) { return poly.length > 0; });
          return cleanPolys.length ? { type: "MultiPolygon", coordinates: cleanPolys } : null;
        }
        return geom;
      }

      const geo = global.topojson.feature(topo, topo.objects.countries);
      const numToIso = global.CineSchema.NUM_TO_ISO;
      geo.features = geo.features
        .filter(function (f) { return String(f.id) !== "010"; })
        .map(function (f) {
          const padded = String(f.id || "").padStart(3, "0");
          const iso = numToIso[padded] || (f.properties && f.properties.name) || padded;
          const cleanGeom = sanitizeGeometry(f.geometry);
          if (!cleanGeom) return null;
          return Object.assign({}, f, {
            geometry: cleanGeom,
            properties: Object.assign({}, f.properties, {
              name: iso,
              iso: iso
            })
          });
        })
        .filter(Boolean);

      global.echarts.registerMap("world_cinevault", geo);
      worldMapReady = true;
      return true;
    })();

    return worldMapPromise;
  }

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getWatchedFilms(films, scopeYear) {
    return films.filter(function (f) {
      if (!global.CineSchema.isWatchedStatus(f.status)) return false;
      if (scopeYear && (!f.watch_date || !f.watch_date.startsWith(String(scopeYear)))) return false;
      return true;
    });
  }

  async function renderWorldMap(films, scopeYear, callbacks) {
    const container = document.getElementById("chart-world-map");
    const stripEl = document.getElementById("world-top-countries");
    const statusEl = document.getElementById("world-map-status");
    if (!container) return;

    const watched = getWatchedFilms(films, scopeYear);
    const countryStats = {};

    watched.forEach(function (f) {
      (f.countries || []).forEach(function (rawIso) {
        const iso = global.CineSchema.normalizeCountryCode(rawIso);
        if (!iso) return;
        if (!countryStats[iso]) {
          countryStats[iso] = { iso: iso, count: 0, ratingSum: 0, ratingCnt: 0, films: [] };
        }
        countryStats[iso].count++;
        if (f.my_rating !== null && f.my_rating !== undefined) {
          countryStats[iso].ratingSum += f.my_rating;
          countryStats[iso].ratingCnt++;
        }
        countryStats[iso].films.push(f);
      });
    });

    const sortedCountries = Object.values(countryStats).sort(function (a, b) {
      return b.count - a.count;
    });

    if (statusEl) {
      statusEl.textContent = "已点亮 " + sortedCountries.length + " 个国家/地区 · 点击地图国家可联动筛选画廊";
    }

    function getMapCountryName(iso) {
      if (iso === "TW") return "台湾";
      return global.CineSchema.getCountryLabel(iso);
    }

    // Render interactive quick country chips below map
    if (stripEl) {
      stripEl.innerHTML = sortedCountries.slice(0, 12).map(function (c) {
        const label = getMapCountryName(c.iso);
        return '<button class="country-pill" data-iso="' + escapeHtml(c.iso) + '">'
          + '<span class="country-pill-code">' + escapeHtml(c.iso) + '</span>'
          + '<span>' + escapeHtml(label) + '</span>'
          + '<span class="country-pill-count tabular-nums">' + c.count + '</span>'
          + '</button>';
      }).join("");
      stripEl.querySelectorAll(".country-pill").forEach(function (btn) {
        btn.addEventListener("click", function () {
          if (callbacks && callbacks.onFilterCountry) {
            callbacks.onFilterCountry(btn.getAttribute("data-iso"));
          }
        });
      });
    }

    const loaded = await ensureWorldMapRegistered();
    if (!loaded) {
      container.innerHTML = '<div class="chart-empty">世界地图地理数据正在加载或离线受限，您可直接点击下方国家标签筛选画廊。</div>';
      return;
    }

    const chart = getChart("chart-world-map");
    if (!chart) return;

    // 5-tier custom color scale requested by user:
    // 1–10: yellow, 11–50: pink, 50–100 (51–100): orange-red, 101–300: red, 301+: deep purple
    function getCountryTierColor(count) {
      if (!count || count <= 0) return "#1B202A";
      if (count <= 10) return "#FACC15";   // 黄色
      if (count <= 50) return "#F472B6";   // 粉红色
      if (count <= 100) return "#FB6D3A";  // 橘红色
      if (count <= 300) return "#E11D48";  // 红色
      return "#6B21A8";                    // 深紫色
    }

    const mapData = sortedCountries.map(function (c) {
      return { name: c.iso, value: c.count, stat: c };
    });

    // Micro-territories & standalone Taiwan marker colored by the exact same 5 tiers
    const microPins = [];
    sortedCountries.forEach(function (c) {
      const meta = global.CineSchema.COUNTRY_META[c.iso];
      const coord = c.iso === "TW" ? [120.96, 23.69] : (meta && meta.coord);
      if (coord) {
        const pinColor = getCountryTierColor(c.count);
        microPins.push({
          name: c.iso,
          value: [coord[0], coord[1], c.count],
          stat: c,
          label: {
            position: c.iso === "HK" ? "bottom" : "right",
            distance: c.iso === "HK" ? 5 : 6
          },
          itemStyle: {
            color: pinColor,
            borderColor: "#FFFFFF",
            borderWidth: 1.2,
            shadowBlur: 12,
            shadowColor: pinColor
          }
        });
      }
    });

    function formatCountryTooltip(iso, stat) {
      const meta = global.CineSchema.COUNTRY_META[iso];
      const zh = iso === "TW" ? "台湾" : (meta ? meta.zh : iso);
      const en = meta ? meta.en : "";
      if (!stat || !stat.count) {
        return '<div class="tt-box"><div class="tt-title">' + escapeHtml(zh) + (en ? ' <span class="tt-sub">' + escapeHtml(en) + '</span>' : '') + '</div><div class="tt-muted">暂无观影记录</div></div>';
      }
      const avg = stat.ratingCnt ? (stat.ratingSum / stat.ratingCnt).toFixed(2) : "—";
      const topFilms = stat.films
        .slice()
        .sort(function (a, b) { return (b.my_rating || 0) - (a.my_rating || 0); })
        .slice(0, 4);
      const listHtml = topFilms.map(function (f) {
        const score = f.my_rating !== null ? '<span class="tt-score">' + f.my_rating.toFixed(1) + '</span>' : '';
        return '<div class="tt-row"><span>《' + escapeHtml(f.title_zh || f.title_en) + '》' + (f.year ? ' (' + f.year + ')' : '') + '</span>' + score + '</div>';
      }).join("");

      return '<div class="tt-box">'
        + '<div class="tt-title">' + escapeHtml(zh) + (en ? ' <span class="tt-sub">' + escapeHtml(en) + '</span>' : '') + '</div>'
        + '<div class="tt-kpi"><span>观影 <strong>' + stat.count + '</strong> 部</span><span>均分 <strong>' + avg + '</strong></span></div>'
        + '<div class="tt-divider"></div>'
        + '<div class="tt-label">代表记录</div>'
        + listHtml
        + '<div class="tt-hint">点击地图区域 → 联动筛选画廊</div>'
        + '</div>';
    }

    chart.setOption({
      backgroundColor: "transparent",
      tooltip: {
        trigger: "item",
        backgroundColor: "rgba(18, 21, 27, 0.96)",
        borderColor: "rgba(255,255,255,0.12)",
        borderWidth: 1,
        padding: 12,
        textStyle: { color: "#E8ECEF", fontSize: 12 },
        formatter: function (params) {
          const iso = params.name;
          const stat = (params.data && params.data.stat) || countryStats[iso];
          return formatCountryTooltip(iso, stat);
        }
      },
      visualMap: {
        type: "piecewise",
        left: 14,
        bottom: 12,
        itemWidth: 14,
        itemHeight: 10,
        itemGap: 8,
        textStyle: { color: "#CBD5E1", fontSize: 11.5 },
        pieces: [
          { min: 301, label: "301 部及以上", color: "#6B21A8" },
          { min: 101, max: 300, label: "101–300 部", color: "#E11D48" },
          { min: 51, max: 100, label: "50–100 部", color: "#FB6D3A" },
          { min: 11, max: 50, label: "11–50 部", color: "#F472B6" },
          { min: 1, max: 10, label: "1–10 部", color: "#FACC15" }
        ],
        outOfRange: { color: "#1B202A" }
      },
      geo: {
        map: "world_cinevault",
        roam: true,
        zoom: 1.18,
        center: [12, 18],
        scaleLimit: { min: 1, max: 6 },
        itemStyle: {
          areaColor: "#1B202A",
          borderColor: "rgba(255,255,255,0.12)",
          borderWidth: 0.75
        },
        emphasis: {
          label: { show: false },
          itemStyle: {
            areaColor: "#A855F7",
            borderColor: "#FFFFFF",
            borderWidth: 1.4
          }
        }
      },
      series: [
        {
          name: "观影部数",
          type: "map",
          geoIndex: 0,
          data: mapData
        },
        {
          name: "地区节点",
          type: "effectScatter",
          coordinateSystem: "geo",
          rippleEffect: { brushType: "stroke", scale: 3.2, period: 5 },
          symbolSize: function (val) {
            const cnt = val[2] || 1;
            return Math.min(18, Math.max(8, 7 + Math.sqrt(cnt) * 1.4));
          },
          label: {
            show: true,
            formatter: function (p) { return global.CineSchema.getCountryLabel(p.name).replace("中国", ""); },
            position: "right",
            color: "#E8ECEF",
            fontSize: 10.5,
            distance: 5
          },
          data: microPins
        }
      ]
    }, true);

    chart.off("click");
    chart.on("click", function (params) {
      if (params && params.name && countryStats[params.name] && callbacks && callbacks.onFilterCountry) {
        callbacks.onFilterCountry(params.name);
      }
    });
  }

  function renderYearDistribution(films, scopeYear, mode, callbacks) {
    const chart = getChart("chart-year-dist");
    const badgeEl = document.getElementById("golden-era-badge");
    if (!chart) return;

    const watched = getWatchedFilms(films, scopeYear);
    const byYear = {};
    const byDecade = {};

    watched.forEach(function (f) {
      if (!f.year) return;
      byYear[f.year] = (byYear[f.year] || 0) + 1;
      const dec = Math.floor(f.year / 10) * 10;
      const decLabel = dec + "s";
      byDecade[decLabel] = (byDecade[decLabel] || 0) + 1;
    });

    // Golden decade callout
    const decEntries = Object.entries(byDecade).sort(function (a, b) { return b[1] - a[1]; });
    if (badgeEl) {
      if (decEntries.length) {
        badgeEl.textContent = "偏爱年代：" + decEntries[0][0] + "（" + decEntries[0][1] + " 部）";
      } else {
        badgeEl.textContent = "暂无年份数据";
      }
    }

    let xLabels = [];
    let yCounts = [];

    if (mode === "decade") {
      const decKeys = Object.keys(byDecade).sort(function (a, b) { return parseInt(a, 10) - parseInt(b, 10); });
      xLabels = decKeys;
      yCounts = decKeys.map(function (k) { return byDecade[k]; });
    } else {
      const years = Object.keys(byYear).map(Number).sort(function (a, b) { return a - b; });
      if (years.length) {
        const minY = years[0];
        const maxY = years[years.length - 1];
        for (let y = minY; y <= maxY; y++) {
          xLabels.push(String(y));
          yCounts.push(byYear[y] || 0);
        }
      }
    }

    chart.setOption({
      backgroundColor: "transparent",
      grid: { left: 38, right: 16, top: 24, bottom: 32 },
      tooltip: {
        trigger: "axis",
        backgroundColor: "rgba(18, 21, 27, 0.96)",
        borderColor: "rgba(255,255,255,0.12)",
        textStyle: { color: "#E8ECEF", fontSize: 12 },
        axisPointer: { type: "shadow", shadowStyle: { color: "rgba(106,44,145,0.14)" } },
        formatter: function (items) {
          const it = items[0];
          return '<div class="tt-title">' + it.name + '</div><div>观影部数：<strong class="tabular-nums">' + it.value + '</strong> 部</div>';
        }
      },
      xAxis: {
        type: "category",
        data: xLabels,
        axisLine: { lineStyle: { color: "rgba(255,255,255,0.1)" } },
        axisTick: { show: false },
        axisLabel: { color: "#94A3B8", fontSize: 11 }
      },
      yAxis: {
        type: "value",
        minInterval: 1,
        splitLine: { lineStyle: { color: "rgba(255,255,255,0.05)", type: "dashed" } },
        axisLabel: { color: "#64748B", fontSize: 11 }
      },
      series: [
        {
          name: "上映部数",
          type: "bar",
          barMaxWidth: mode === "decade" ? 36 : 12,
          data: yCounts,
          itemStyle: {
            borderRadius: [4, 4, 0, 0],
            color: new global.echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: "#9E2A2B" },
              { offset: 0.55, color: "#6A2C91" },
              { offset: 1, color: "rgba(106,44,145,0.22)" }
            ])
          },
          emphasis: {
            itemStyle: { color: "#E8ECEF" }
          }
        },
        {
          name: "趋势",
          type: "line",
          smooth: 0.35,
          showSymbol: false,
          data: yCounts,
          lineStyle: { color: "rgba(232,236,239,0.55)", width: 1.5 }
        }
      ]
    }, true);

    chart.off("click");
    chart.on("click", function (params) {
      if (!params || !params.name || !callbacks || !callbacks.onFilterDecade) return;
      if (mode === "decade") {
        const y = parseInt(params.name, 10);
        callbacks.onFilterDecade(global.CineSchema.getDecade(y));
      } else {
        callbacks.onFilterDecade(global.CineSchema.getDecade(parseInt(params.name, 10)));
      }
    });
  }

  function renderCreatorLeaderboard(films, scopeYear, role, sortBy, callbacks) {
    const listEl = document.getElementById("creator-leaderboard-list");
    const hintEl = document.getElementById("creator-leaderboard-hint");
    if (!listEl) return;

    const watched = getWatchedFilms(films, scopeYear);
    const field = role === "cinematographer" ? "cinematographer" : "director";
    const map = {};

    watched.forEach(function (f) {
      const raw = (f[field] || "").trim();
      if (!raw) return;
      raw.split(/[,，/]+/).map(function (x) { return x.trim(); }).filter(Boolean).forEach(function (name) {
        if (!map[name]) {
          map[name] = { name: name, count: 0, ratingSum: 0, ratingCnt: 0, films: [] };
        }
        map[name].count++;
        if (f.my_rating !== null && f.my_rating !== undefined) {
          map[name].ratingSum += f.my_rating;
          map[name].ratingCnt++;
        }
        map[name].films.push(f);
      });
    });

    let items = Object.values(map).map(function (entry) {
      entry.avg = entry.ratingCnt ? entry.ratingSum / entry.ratingCnt : 0;
      return entry;
    });

    if (sortBy === "rating") {
      // Require >= 2 films when dataset has enough entries, else fallback to >= 1
      const multi = items.filter(function (x) { return x.count >= 2 && x.ratingCnt > 0; });
      items = (multi.length >= 4 ? multi : items.filter(function (x) { return x.ratingCnt > 0; }))
        .sort(function (a, b) { return b.avg - a.avg || b.count - a.count; });
    } else {
      items.sort(function (a, b) { return b.count - a.count || b.avg - a.avg; });
    }

    const top = items.slice(0, 12);
    const maxVal = top.length ? (sortBy === "rating" ? 10 : top[0].count) : 1;

    if (hintEl) {
      if (role === "cinematographer") {
        const covered = watched.filter(function (f) { return Boolean(f.cinematographer); }).length;
        hintEl.innerHTML = '<span>已收录摄影指导：' + covered + ' / ' + watched.length + ' 部</span>'
          + '<button class="inline-action-btn" id="btn-enrich-dp">TMDB 补全摄影师</button>';
        const btn = document.getElementById("btn-enrich-dp");
        if (btn && callbacks && callbacks.onRequestEnrich) {
          btn.addEventListener("click", function () { callbacks.onRequestEnrich(30); });
        }
      } else {
        hintEl.innerHTML = '<span>共收录 ' + Object.keys(map).length + ' 位已看导演 · 点击姓名联动筛选画廊</span>';
      }
    }

    if (!top.length) {
      listEl.innerHTML = '<div class="chart-empty">暂无' + (role === "cinematographer" ? "摄影师" : "导演") + '统计数据，请点击右上角「TMDB 补全」或手动编辑影片补充。</div>';
      return;
    }

    listEl.innerHTML = top.map(function (item, idx) {
      const pct = Math.max(8, Math.round(((sortBy === "rating" ? item.avg : item.count) / maxVal) * 100));
      const rep = item.films.slice().sort(function (a, b) { return (b.my_rating || 0) - (a.my_rating || 0); })[0];
      const rankClass = idx < 3 ? " rank-top" : "";
      return '<button class="leader-item" data-creator="' + escapeHtml(item.name) + '" data-role="' + role + '">'
        + '<div class="leader-top">'
        +   '<span class="leader-rank tabular-nums' + rankClass + '">' + String(idx + 1).padStart(2, "0") + '</span>'
        +   '<span class="leader-name">' + escapeHtml(item.name) + '</span>'
        +   '<span class="leader-rep">《' + escapeHtml(rep ? (rep.title_zh || rep.title_en) : "") + '》</span>'
        +   '<span class="leader-metrics tabular-nums">'
        +     '<span class="leader-count">' + item.count + ' 部</span>'
        +     (item.ratingCnt ? '<span class="leader-avg">★ ' + item.avg.toFixed(2) + '</span>' : '')
        +   '</span>'
        + '</div>'
        + '<div class="leader-bar-track"><div class="leader-bar-fill' + (role === "cinematographer" ? " dp-fill" : "") + '" style="width:' + pct + '%"></div></div>'
        + '</button>';
    }).join("");

    listEl.querySelectorAll(".leader-item").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const creator = btn.getAttribute("data-creator");
        const r = btn.getAttribute("data-role");
        if (callbacks && callbacks.onFilterCreator) {
          callbacks.onFilterCreator(creator, r);
        }
      });
    });
  }

  function renderRatingScatter(films, scopeYear, callbacks) {
    const chart = getChart("chart-rating-scatter");
    const metaEl = document.getElementById("scatter-meta-bar");
    if (!chart) return;

    const watched = getWatchedFilms(films, scopeYear);
    const paired = watched.filter(function (f) {
      return f.my_rating !== null && f.my_rating !== undefined
        && f.tmdb_rating !== null && f.tmdb_rating !== undefined && f.tmdb_rating > 0;
    });

    if (metaEl) {
      metaEl.innerHTML = '<span class="tabular-nums">双评分对照影片：<strong>' + paired.length + '</strong> 部（点击气泡打开详情抽屉）</span>'
        + '<button class="inline-action-btn" id="btn-enrich-scatter">从 TMDB 补全大众评分</button>';
      const btn = document.getElementById("btn-enrich-scatter");
      if (btn && callbacks && callbacks.onRequestEnrich) {
        btn.addEventListener("click", function () { callbacks.onRequestEnrich(30); });
      }
    }

    if (!paired.length) {
      chart.clear();
      return;
    }

    const favPoints = [];
    const criticalPoints = [];
    const alignedPoints = [];

    paired.forEach(function (f) {
      const diff = Math.round((f.my_rating - f.tmdb_rating) * 10) / 10;
      const point = {
        value: [f.tmdb_rating, f.my_rating, Math.abs(diff), f.rewatch_count || 0],
        film: f,
        diff: diff
      };
      if (diff >= 0.8) favPoints.push(point);
      else if (diff <= -0.8) criticalPoints.push(point);
      else alignedPoints.push(point);
    });

    const minX = Math.max(3.5, Math.floor(Math.min.apply(null, paired.map(function (f) { return f.tmdb_rating; })) - 0.5));

    chart.setOption({
      backgroundColor: "transparent",
      grid: { left: 46, right: 26, top: 34, bottom: 42 },
      tooltip: {
        trigger: "item",
        backgroundColor: "rgba(18, 21, 27, 0.96)",
        borderColor: "rgba(255,255,255,0.14)",
        padding: 12,
        textStyle: { color: "#E8ECEF", fontSize: 12 },
        formatter: function (params) {
          if (!params.data || !params.data.film) return "";
          const f = params.data.film;
          const diff = params.data.diff;
          const sign = diff > 0 ? "+" : "";
          const badgeCls = diff > 0 ? "diff-pos" : diff < 0 ? "diff-neg" : "diff-zero";
          return '<div class="tt-box">'
            + '<div class="tt-title">《' + escapeHtml(f.title_zh || f.title_en) + '》' + (f.year ? ' <span class="tt-sub">' + f.year + '</span>' : '') + '</div>'
            + '<div class="tt-sub">' + escapeHtml(f.director || "未知导演") + '</div>'
            + '<div class="tt-divider"></div>'
            + '<div class="tt-row"><span>个人评分</span><strong class="tabular-nums">' + f.my_rating.toFixed(1) + '</strong></div>'
            + '<div class="tt-row"><span>TMDB 大众评分</span><strong class="tabular-nums">' + f.tmdb_rating.toFixed(1) + '</strong></div>'
            + '<div class="tt-row"><span>评分差值</span><span class="tt-diff ' + badgeCls + ' tabular-nums">' + sign + diff.toFixed(1) + '</span></div>'
            + '<div class="tt-hint">点击气泡 → 查看电影详情</div>'
            + '</div>';
        }
      },
      xAxis: {
        name: "大众评分 (TMDB)",
        nameLocation: "middle",
        nameGap: 26,
        nameTextStyle: { color: "#94A3B8", fontSize: 11 },
        type: "value",
        min: minX,
        max: 10,
        splitLine: { lineStyle: { color: "rgba(255,255,255,0.05)", type: "dashed" } },
        axisLine: { lineStyle: { color: "rgba(255,255,255,0.12)" } },
        axisLabel: { color: "#94A3B8", fontSize: 11 }
      },
      yAxis: {
        name: "个人评分",
        nameTextStyle: { color: "#94A3B8", fontSize: 11, padding: [0, 0, 0, 12] },
        type: "value",
        min: Math.max(0, minX - 1),
        max: 10.4,
        splitLine: { lineStyle: { color: "rgba(255,255,255,0.05)", type: "dashed" } },
        axisLine: { lineStyle: { color: "rgba(255,255,255,0.12)" } },
        axisLabel: { color: "#94A3B8", fontSize: 11 }
      },
      graphic: [
        {
          type: "text",
          left: 58,
          top: 42,
          style: {
            text: "↖ 力排众议 · 个人偏爱的心头好",
            fill: "rgba(182, 134, 224, 0.9)",
            fontSize: 11,
            fontWeight: 600
          }
        },
        {
          type: "text",
          right: 34,
          bottom: 54,
          style: {
            text: "大众高分 · 个人觉得被高估 ↘",
            fill: "rgba(224, 114, 116, 0.9)",
            fontSize: 11,
            fontWeight: 600
          }
        }
      ],
      series: [
        {
          name: "y = x 共识线",
          type: "line",
          silent: true,
          showSymbol: false,
          z: 1,
          data: [[minX, minX], [10, 10]],
          lineStyle: { color: "rgba(232, 236, 239, 0.34)", type: "dashed", width: 1.5 },
          endLabel: {
            show: true,
            formatter: "y = x 共识线",
            color: "#94A3B8",
            fontSize: 10.5,
            offset: [-62, -12]
          }
        },
        {
          name: "个人偏爱",
          type: "scatter",
          z: 3,
          data: favPoints,
          symbolSize: function (v) { return Math.min(26, Math.max(11, 10 + v[2] * 3.8 + v[3] * 2)); },
          itemStyle: {
            color: "rgba(138, 72, 189, 0.85)",
            borderColor: "#E8ECEF",
            borderWidth: 1,
            shadowBlur: 10,
            shadowColor: "rgba(106,44,145,0.5)"
          }
        },
        {
          name: "个人严苛",
          type: "scatter",
          z: 3,
          data: criticalPoints,
          symbolSize: function (v) { return Math.min(26, Math.max(11, 10 + v[2] * 3.8)); },
          itemStyle: {
            color: "rgba(182, 54, 56, 0.85)",
            borderColor: "#F5B7B8",
            borderWidth: 1,
            shadowBlur: 10,
            shadowColor: "rgba(158,42,43,0.45)"
          }
        },
        {
          name: "共识一致",
          type: "scatter",
          z: 3,
          data: alignedPoints,
          symbolSize: function (v) { return Math.min(20, Math.max(9, 10 + v[3] * 2.5)); },
          itemStyle: {
            color: "rgba(232, 236, 239, 0.72)",
            borderColor: "rgba(255,255,255,0.35)",
            borderWidth: 1
          }
        }
      ]
    }, true);

    chart.off("click");
    chart.on("click", function (params) {
      if (params && params.data && params.data.film && callbacks && callbacks.onOpenFilm) {
        callbacks.onOpenFilm(params.data.film.id);
      }
    });
  }

  global.CineAnalytics = {
    renderWorldMap: renderWorldMap,
    renderYearDistribution: renderYearDistribution,
    renderCreatorLeaderboard: renderCreatorLeaderboard,
    renderRatingScatter: renderRatingScatter,
    resizeAll: resizeAll
  };
})(window);
