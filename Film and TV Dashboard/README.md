# CineVault · 个人观影档案馆与电影数据分析看板

深色影院级 Bento Grid 风格的纯前端个人观影记录与数据分析单页应用（零后端部署，支持直接打开、本地静态服务或一键部署至 **GitHub Pages**，并内置 **GitHub Contents API 双向同步**）。

## 核心功能一览

- **模块 A · 核心 KPI 指标行**：支持 `全部累计 / 今年` 一键切换，展示累计观影部数与重刷次数、可编辑年度观影目标进度条、总观影时长（小时 + 等效天数 + 均片长）、个人均分 vs TMDB 大众均分（自动标注严苛/宽容度）。
- **模块 B · 可筛选海报画廊 & 电影详情抽屉**：支持关键词检索、状态/年代/导演/国家/电影运动多维筛选、4 种排序方式；2:3 海报卡片内置高颜值暗色排版回退与 TMDB 实时海报自动补全；右侧滑出详情抽屉含宽幅剧照渐变、完整主创、双评分对比、影评笔记以及 Letterboxd / IMDb / 豆瓣 / TMDB 一键跳转。
- **模块 C · 深度数据分析面板（ECharts）**：
  - **交互式世界地图热力图**（`world-atlas` TopoJSON + 港澳新微地区高亮节点，悬浮展示代表作，点击国家直接联动筛选画廊）。
  - **上映年份与黄金年代分布图**（支持按年代 / 按年份切换，点击联动筛选）。
  - **导演 / 摄影师榜单**（支持部数 / 均分排序切换，点击姓名联动筛选）。
  - **个人评分 vs 大众评分气泡图**（`y = x` 对角共识线 + “力排众议心头好 / 大众高分被高估”象限标注，点击气泡直达详情抽屉）。
- **模块 D · 想看队列 & 「今晚看什么」随机抽片机**：按片长/年代/国家筛选候选池，带放映卷轴抽取动画与“一键标为已看”，右侧提供 TMDB 快速搜索加入想看。
- **模块 E · 日影专区（Japanese Cinema Hub）**：已预解析本地《日本导演谱系完整梳理.xlsx》（86 位导演、9 个代际、3 条核心传承主线、3,630 条作品片目），同时支持随时通过 **「导入日本导演谱系 Excel (.xlsx)」** 使用 SheetJS 在浏览器端解析更新；自动与观影库匹配已看部数与均分，支持“全部 / 已解锁 / 待解锁”筛选，并在导演侧边栏提供代表作与完整片目比对及 **「+ TMDB 加入想看」**。

---

## 本地启动方式

1. **直接打开**：双击根目录 [index.html](index.html) 即可在浏览器中运行（已预打包 `data/seed-bundle.js`，无 `file://` CORS 限制）。
2. **推荐通过本地 HTTP 服务启动**（完整支持 `fetch`）：
   ```bash
   python3 -m http.server 8080
   ```
   然后访问 `http://localhost:8080`。

> **关于本地 TMDB 密钥保护**：已将您提供的 TMDB Token 与 API Key 预填入 `.gitignore` 忽略的 `js/local-secrets.js` 中，本地打开即用且推送至 GitHub 时不会泄露密钥。部署到 GitHub Pages 后，在页面右上角 **「设置 → TMDB API 配置」** 填写一次即可持久化保存在浏览器 `localStorage` 中。

---

## 部署到 GitHub Pages 与开启网页端同步到 GitHub

### 1. 部署到 GitHub Pages
1. 将本项目推送至你的 GitHub 仓库（确保 `.gitignore` 生效，不会提交 `js/local-secrets.js`）。
2. 进入 GitHub 仓库 → **Settings → Pages** → **Source** 选择 `Deploy from a branch`，分支选择 `main`、目录选择 `/ (root)`，保存即可获得 `https://<你的用户名>.github.io/<仓库名>/`。

### 2. 开启网页端 CRUD 直接同步到 GitHub
1. 前往 GitHub **Settings → Developer settings → Personal access tokens → Fine-grained tokens** 创建一个新 Token：
   - **Repository access**：仅选择你的观影看板仓库。
   - **Repository permissions**：将 **Contents** 设为 `Read and write`。
2. 在 CineVault 页面右上角点击 **「设置 → GitHub 仓库同步」**，填入：
   - `Owner`（你的 GitHub 用户名）
   - `Repository`（仓库名）
   - `Personal Access Token`
   - 分支（默认 `main`）、路径（默认 `data/films.json` 与 `data/japanese_lineage.json`）
3. 点击 **「测试连接」** 确认具备写入权限后保存；勾选 **「网页端修改后自动同步到 GitHub」**，或点击顶栏同步胶囊随时一键推送 / 从 GitHub 拉取合并。

---

## 更新本地源数据

如果后续在 `flim_tv_database/` 更新了 `film_archive.csv` 或 `日本导演谱系完整梳理.xlsx`，既可以直接在网页端点击 **「导入 CSV/JSON」** / **「导入日本导演谱系 Excel」** 增量合并，也可以重新运行：

```bash
python3 scripts/build_data.py
```
重新生成 `data/films.json`、`data/japanese_lineage.json` 和 `data/seed-bundle.js`。
