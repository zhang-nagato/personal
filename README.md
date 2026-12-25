# personal（个人兴趣与生活数据可视化项目集）

> [!TIP]
> 在 GitHub 仓库里点击 `.html` 文件默认只会展示代码，请点击下方按钮直接打开**在线可视化交互界面**（支持网页端直接增删改并自动同步回本仓库）：

[![打开 Film and TV Dashboard 观影看板](https://img.shields.io/badge/%F0%9F%8E%AC_%E6%89%93%E5%BC%80%E8%A7%82%E5%BD%B1%E7%9C%8B%E6%9D%BF-Film_and_TV_Dashboard-E50914?style=for-the-badge)](https://zhang-nagato.github.io/personal/Film%20and%20TV%20Dashboard/)
[![打开项目导航首页](https://img.shields.io/badge/%F0%9F%97%BA%EF%B8%8F_%E9%A1%B9%E7%9B%AE%E5%AF%BC%E8%88%AA%E9%A6%96%E9%A1%B5-Personal_Portal-1F2937?style=for-the-badge)](https://zhang-nagato.github.io/personal/)

---

## 🌐 在线可视化入口（GitHub Pages）

- **Film and TV Dashboard（CineVault 个人观影档案馆与电影数据分析看板）**：https://zhang-nagato.github.io/personal/Film%20and%20TV%20Dashboard/
- **项目导航首页**：https://zhang-nagato.github.io/personal/

---

## 📂 项目清单

### [`Film and TV Dashboard/`](./Film%20and%20TV%20Dashboard/) — Film and TV Dashboard（CineVault 个人观影档案馆）

深色影院级 Bento Grid 风格的纯前端个人观影记录与电影数据分析看板，内置 **GitHub Contents API 双向实时同步**（已预填 `zhang-nagato/personal` 与 `Film and TV Dashboard/data/films.json` 路径并默认开启自动同步；在网页右上角 **「设置 → GitHub 同步」** 填入 Fine-grained PAT 后，网页端的任何新增、编辑、评分、删改均会在 1.5 秒内自动提交同步回本仓库，且刷新页面自动从 GitHub 拉取最新数据）。

- **可视化入口与说明**：[`README.md`](./Film%20and%20TV%20Dashboard/README.md)
- **前端页面与核心逻辑**：[`index.html`](./Film%20and%20TV%20Dashboard/index.html)、[`css/styles.css`](./Film%20and%20TV%20Dashboard/css/styles.css)、[`js/`](./Film%20and%20TV%20Dashboard/js/)（`app.js`、`analytics.js`、`storage.js`、`github-sync.js`、`tmdb.js`、`watchlist.js`、`japanese-hub.js`、`schema.js`）
- **数据文件**：[`data/`](./Film%20and%20TV%20Dashboard/data/)（`films.json`、`japanese_lineage.json`、`seed-bundle.js`）与源档案 [`flim_tv_database/`](./Film%20and%20TV%20Dashboard/flim_tv_database/)（`film_archive.csv`、`日本导演谱系完整梳理.xlsx`）
- **数据构建脚本**：[`scripts/build_data.py`](./Film%20and%20TV%20Dashboard/scripts/build_data.py)
