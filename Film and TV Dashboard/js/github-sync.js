/* ==========================================================================
   CineVault — Two-Way GitHub Contents API Sync Engine
   Syncs web UI CRUD edits directly to a GitHub repository without any backend.
   Secrets (TMDB Token / GitHub PAT) stay strictly in browser localStorage.
   ========================================================================== */
(function (global) {
  "use strict";

  const GH_API = "https://api.github.com";

  function encodeBase64UTF8(str) {
    const bytes = new TextEncoder().encode(str);
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  function decodeBase64UTF8(b64) {
    const clean = String(b64 || "").replace(/\s+/g, "");
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder("utf-8").decode(bytes);
  }

  function isConfigured(gh) {
    return Boolean(gh && gh.token && gh.owner && gh.repo);
  }

  async function ghRequest(path, options, token) {
    const baseHeaders = {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28"
    };
    if (token) baseHeaders.Authorization = "Bearer " + token;
    const res = await fetch(GH_API + path, Object.assign({}, options, {
      headers: Object.assign(baseHeaders, (options && options.headers) || {})
    }));
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (_) {}
    return { ok: res.ok, status: res.status, data: json, raw: text };
  }

  async function testConnection(gh) {
    if (!isConfigured(gh)) {
      throw new Error("请完整填写 GitHub Owner、仓库名和 Personal Access Token。");
    }
    const repoPath = "/repos/" + encodeURIComponent(gh.owner) + "/" + encodeURIComponent(gh.repo);
    const res = await ghRequest(repoPath, { method: "GET" }, gh.token);
    if (!res.ok) {
      const msg = (res.data && res.data.message) || ("HTTP " + res.status);
      throw new Error("连接 GitHub 失败：" + msg);
    }
    const canPush = Boolean(res.data && res.data.permissions && res.data.permissions.push);
    return {
      fullName: res.data.full_name,
      defaultBranch: res.data.default_branch,
      private: Boolean(res.data.private),
      canPush: canPush
    };
  }

  async function getFileContent(gh, filePath) {
    const branch = gh.branch || "main";
    const apiPath = "/repos/" + encodeURIComponent(gh.owner) + "/" + encodeURIComponent(gh.repo)
      + "/contents/" + filePath.split("/").map(encodeURIComponent).join("/")
      + "?ref=" + encodeURIComponent(branch);
    const res = await ghRequest(apiPath, { method: "GET" }, gh.token);
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error("读取远程文件失败 (" + res.status + "): " + ((res.data && res.data.message) || ""));
    }

    // For files > 1MB, GitHub Contents API omits inline content and provides git_url (Git Blobs API)
    let decoded = "";
    if (res.data.content) {
      decoded = decodeBase64UTF8(res.data.content);
    } else if (res.data.sha) {
      const blobPath = "/repos/" + encodeURIComponent(gh.owner) + "/" + encodeURIComponent(gh.repo)
        + "/git/blobs/" + encodeURIComponent(res.data.sha);
      const blobRes = await ghRequest(blobPath, { method: "GET" }, gh.token);
      if (!blobRes.ok || !blobRes.data || !blobRes.data.content) {
        throw new Error("读取 GitHub 大文件 Blob 失败 (" + blobRes.status + ")");
      }
      decoded = decodeBase64UTF8(blobRes.data.content);
    }

    return { sha: res.data.sha, content: decoded };
  }

  async function putFileContent(gh, filePath, jsonString, commitMessage, knownSha) {
    const branch = gh.branch || "main";
    const apiPath = "/repos/" + encodeURIComponent(gh.owner) + "/" + encodeURIComponent(gh.repo)
      + "/contents/" + filePath.split("/").map(encodeURIComponent).join("/");

    // Always resolve latest SHA right before push to avoid 409 conflict
    let sha = knownSha || "";
    try {
      const current = await ghRequest(apiPath + "?ref=" + encodeURIComponent(branch), { method: "GET" }, gh.token);
      if (current.ok && current.data && current.data.sha) {
        sha = current.data.sha;
      } else if (current.status === 404) {
        sha = "";
      }
    } catch (_) {}

    const body = {
      message: commitMessage,
      content: encodeBase64UTF8(jsonString),
      branch: branch
    };
    if (sha) body.sha = sha;

    const res = await ghRequest(apiPath, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }, gh.token);

    if (!res.ok) {
      const msg = (res.data && res.data.message) || ("HTTP " + res.status);
      throw new Error("推送 " + filePath + " 失败：" + msg);
    }

    return {
      sha: res.data && res.data.content ? res.data.content.sha : "",
      commitUrl: res.data && res.data.commit ? res.data.commit.html_url : ""
    };
  }

  async function pushAll(settings, films, lineage, reason, options) {
    const gh = settings.github || {};
    if (!isConfigured(gh)) {
      throw new Error("尚未配置 GitHub 仓库与 Token，请先在「设置 → GitHub 同步」中填写。");
    }

    const opts = options || {};
    const shouldPushFilms = opts.syncFilms !== false;
    const shouldPushLineage = opts.syncLineage !== false;
    const filmsPath = gh.filmsPath || "Film and TV Dashboard/data/films.json";
    const lineagePath = gh.lineagePath || "Film and TV Dashboard/data/japanese_lineage.json";
    const stamp = new Date().toISOString().slice(0, 19).replace("T", " ");
    const msgPrefix = reason ? ("chore(archive): " + reason) : ("chore(archive): sync " + films.length + " films");

    const prevMeta = global.CineStorage.loadSyncMeta();
    let filmsRes = { sha: prevMeta.filmsSha || "", commitUrl: "" };
    if (shouldPushFilms) {
      filmsRes = await putFileContent(
        gh,
        filmsPath,
        JSON.stringify(films),
        msgPrefix + " [" + stamp + "]"
      );
    }

    let lineageRes = { sha: prevMeta.lineageSha || "", commitUrl: "" };
    if (shouldPushLineage && lineage && Array.isArray(lineage.directors) && lineage.directors.length > 0 && lineagePath) {
      lineageRes = await putFileContent(
        gh,
        lineagePath,
        JSON.stringify(lineage),
        "chore(lineage): sync Japanese director lineage (" + lineage.directors.length + " directors) [" + stamp + "]"
      );
    }

    const meta = {
      dirtyCount: 0,
      lastSyncedAt: new Date().toISOString(),
      lastCommitUrl: filmsRes.commitUrl || lineageRes.commitUrl || prevMeta.lastCommitUrl || "",
      filmsSha: filmsRes.sha,
      lineageSha: lineageRes.sha
    };
    global.CineStorage.saveSyncMeta(meta);
    return meta;
  }

  async function pullAll(settings) {
    const gh = settings.github || {};
    if (!isConfigured(gh)) {
      throw new Error("尚未配置 GitHub 仓库与 Token。");
    }
    const filmsPath = gh.filmsPath || "data/films.json";
    const lineagePath = gh.lineagePath || "data/japanese_lineage.json";

    const remoteFilmsFile = await getFileContent(gh, filmsPath);
    let remoteFilms = null;
    if (remoteFilmsFile && remoteFilmsFile.content) {
      remoteFilms = JSON.parse(remoteFilmsFile.content);
    }

    let remoteLineage = null;
    if (lineagePath) {
      try {
        const remoteLineageFile = await getFileContent(gh, lineagePath);
        if (remoteLineageFile && remoteLineageFile.content) {
          remoteLineage = JSON.parse(remoteLineageFile.content);
        }
      } catch (_) {}
    }

    return {
      films: Array.isArray(remoteFilms) ? remoteFilms : null,
      lineage: remoteLineage && Array.isArray(remoteLineage.directors) ? remoteLineage : null,
      filmsSha: remoteFilmsFile ? remoteFilmsFile.sha : ""
    };
  }

  global.CineGitHubSync = {
    isConfigured: isConfigured,
    testConnection: testConnection,
    pushAll: pushAll,
    pullAll: pullAll
  };
})(window);
