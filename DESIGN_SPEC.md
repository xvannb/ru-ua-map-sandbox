# 俄乌冲突历史态势地图沙盘（ru-ua-map-sandbox）设计规格书 v2.0

> 本文档为 `ru-ua-map-sandbox` v2.0 的权威架构规格与验收基线。v2.0 在保留 **浅色战略图集主题（Light Editorial Cartography）** 与 **严格 4 色态势体系** 的基础上，完成了从数据管线、底图引擎、对比模式、画布净空布局、GPU 原生军标到全域交互与双轨零交互自动同步的架构级全量重构。

---

## 1. 核心架构升级总览（v1.2 → v2.0）

| 维度 | v1.2 旧架构 | v2.0 架构级升级 |
| :--- | :--- | :--- |
| **自动更新** | 依赖终端式外部调度（易卡交互提示） | **双轨零交互自动更新**：GitHub Actions 每日 09:00 BJT 自动同步推 `main` + `start.bat`/`start.ps1` 启动非阻塞快进拉取 + 页内一键「追更」热重载 |
| **历史战线与战术数据** | 丢弃 DeepStateMap 8.2 万 Point 要素；多边形压扁为 5 个匿名 MultiPolygon | 保留个体控制区多边形属性（`id/zone/name/nameZh/libDate/description/km2`）；分年度打包 `tactical-2022..2026.json` 复活逐帧俄军师/旅/团、司令部、机场、**16 方位进攻箭头**，并额外接入开源 **Project Owl** 补全乌军旅/团级防区点位 |
| **基础地理数据** | `countries.geojson` 误收 `USA`；缺水库面 | 修复子多边形 bbox 过滤彻底移除 `USA`（保留俄欧陆及周边 26 国）；新增 `waterbodies.geojson` 涵盖第聂伯河梯级水库 |
| **底图与缓存** | 单域海外 Esri 栅格直连、默认 300ms 渐显导致缩放白块、双语字打架 | 默认升级 **OpenFreeMap `liberty` 浅色矢量底图**（GPU 无极缩放零马赛克/白块、隐藏低中缩放冲突外文、z11+ 释放村庄道路）+ **本地磁盘瓦片缓存代理** (`/api/tile-cache/*` → `.cache/tiles/`)；备选等高/卫星统一 `raster-fade-duration: 0` |
| **双时间点对比** | 笨重双实例卷帘 + 净变化与 41,445 km² 历史旧蓝叠压 + 漏算库尔斯克 | **彻底移除双图卷帘**，专注 **零重叠退灰净变化高亮（未变化退灰 `0.14`、隐藏常规 5 色层、完整独立核算库尔斯克 `crossBorder`）+ 净变化 / 看日期 A / 看日期 B 三态一键瞬切 + 聚焦最大变化区** |
| **布局净空与军标** | 4 大常驻浮层吞噬 35%~40% 视口；`hoverHint` 硬盖比例尺；DOM 胶囊碰撞藏匿 60%~80% 箭头标签 | **画布优先布局（实测 `1440×900` 有效净空 > 94%）**：左上轻量胶囊 + 右上紧凑浮动条 + 左侧唯一可折叠统一抽屉 `UnifiedDrawer`（默认收起）+ 底部居中单行时间轴；全面迁移至 **GPU 原生 `milsymbol` NATO APP-6 军标与旋转箭头图层** |
| **交互与战史** | `map.on('click')` 非测距为空；28 个短评钉子常年堆砌 | **全域点击交互总线 + `feature-state` 悬停高亮 +「此地战史时间机器」**（反查全量 274+ 帧易手时间线、分州 Turf 统计）；精编 **14 场决定性战役深度档案**与**「一键回放本战役」**区间锁播 |

---

## 2. 六大模块详细规格

### 2.1 模块 1 · 双轨零交互自动更新
- **云端定时（`.github/workflows/daily-frontline-sync.yml`）**：`cron: '0 1 * * *'`（北京时间每日 09:00）+ `workflow_dispatch` 手动触发，`permissions: { contents: write }`，自动执行 `node scripts/sync-frontline.mjs`（内置 Project Owl 容错降级不阻断主战线更新）与 `node scripts/sync-frontline.mjs --check`，仅在 `public/data/` 有实质变化时提交推回 `origin/main`（零空提交）。
- **本地启动快进（`start.ps1` / `start.bat`）**：启动时在总预算 `<= 7s` 内执行非阻塞轻量同步探测：仅当本地工作区干净且 `origin/main` 领先时自动 `git pull --ff-only` 并刷新 `dist/data/`，断网或超时秒级跳过绝不卡开屏。
- **页面内免重启追更**：保留顶栏「追更」按钮与 `/api/sync-status`、`/api/sync-data`（并发互斥锁 + 原子热同步 `dist/data/` 含 `snapshots-*.json`、`tactical-*.json`、`geo/*.geojson`、`manifest.json`）。

### 2.2 模块 2 · v2.0 数据管线与双源兵力口径
- **DeepStateMap 主战线与逐帧战术资产（`scripts/sync-frontline.mjs`）**：
  - 保留每个重要控制区多边形（`>= 2.5 km²` 或携带战报/日期描述）为独立 Feature，仅合并极小无名碎斑控体积；
  - 提取每帧 `enemy`（俄军番号部队）、`headquarter`（集团军/军级司令部）、`airport`（军用机场/航空团）及 `arrow_1..16`（精确映射 `bearing = ((n - 1) * 22.5) % 360`），内置中英自动军事词典译名；
  - 按年度分片写入 `public/data/tactical-2022..2026.json`，前端按年份懒加载且无新数据时字节级幂等。
- **Project Owl 乌军旅/团级防区点位（`scripts/sync-owl-units.mjs`）**：
  - 零外部依赖纯 Node ZIP 中央目录解压 `owlmaps/UAControlMapBackups` 历史 `.kmz` 文件，提取 `Ukrainian Unit Positions` 旅/团/军级点位，严格过滤黑海预备队停放区假坐标，缓存于 `.cache/owl/` 并按最近可用快照日期与主时间轴就近对齐（在界面、检视卡与关于弹窗明确标注双源来源及数日至两周跨源时间对齐误差说明，2022-12 前无归档）。
- **基础地理清理（`scripts/build-basemap.mjs`）**：
  - 按子多边形过滤战区国家，彻底移除误收的 `USA` 与海外属地脏数据；
  - 新增 `public/data/geo/waterbodies.geojson` 打包第聂伯河梯级水库与主要湖泊水面。

### 2.3 模块 3 · 无白块矢量底图与本地磁盘瓦片缓存代理
- **本地磁盘瓦片缓存代理（`scripts/lib/tileCacheProxy.mjs`）**：由 `scripts/serve-dist.mjs` 与 `vite.config.ts` 共同挂载 `/api/tile-cache/<provider>/<subpath>`，严格白名单限制上游（OpenFreeMap 与 Esri），命中 `.cache/tiles/` 秒级返回（`X-Tile-Cache: HIT`），未命中 12s 超时拉取落盘并改写 OpenFreeMap 样式与 TileJSON 源址，失败优雅降级回退本地离线矢量。
- **OpenFreeMap `liberty` 浅色矢量底图（默认）**：调校温和石白/浅灰与柔和林地水系，剔除慢速外置 `ne2_shaded` 栅格接缝，隐藏低中缩放外文国名/省名/大城标签（消除双语打架），z11+ 释放村镇道路；保留四档切换（**浅色矢量 / 等高地形 / 卫星影像 / 纯离线矢量**）；栅格层统一 `raster-fade-duration: 0`，Map 实例配齐 `fadeDuration: 0`、`maxTileCacheZoomLevels: 8`、`cancelPendingTileRequestsWhileZooming: false`。

### 2.4 模块 4 · 零重叠净变化对比引擎
- 彻底移除双实例卷帘（无 `map-canvas-compare`）。
- 完整修复库尔斯克 `crossBorder` 漏算 Bug：乌克兰本土俄控净变化与库尔斯克乌方跨境控制区变动独立核算并在对比条清晰呈现，同时纳入 `ruGainFc` / `uaGainFc` 差集高亮。
- 进入净变化视图时，隐藏常规 5 层彩色多边形（彻底消除 41,445 km² 2022 历史旧收复蓝污染），未变化控制区退为极淡单色灰底（`opacity 0.14`），仅用朱红（俄期间新占）与钴蓝（乌期间新收复/推进）互斥高亮；提供 **净变化 / 看日期 A / 看日期 B** 三态瞬切与 **聚焦最大变化区** 一键 `fitBounds`。

### 2.5 模块 5 · 画布优先（>= 85% 净空）极简 UI 与 GPU 原生军标
- **画布优先布局**：撤除常驻大统计卡、常驻右上图例大卡与通栏厚重顶栏，仅保留左上态势胶囊、右上紧凑浮动条与底部居中单行时间轴；`1440×900` 首屏有效地图净空 **> 94%**（远超 85% 红线），零 HUD 重叠，消除 `hoverHint` 盖死比例尺缺陷。
- **左侧唯一可折叠统一抽屉 `UnifiedDrawer`（默认收起）**：整合「概览」「战史」「检视」「图层」四标签页。
- **GPU 原生军标与箭头（`milsymbol` + Canvas HiDPI 精灵）**：
  - 使用 `milsymbol` 按阵营与编制生成 `pixelRatio: 2` 标准 NATO APP-6 雪碧图注册到 MapLibre，分三级释放：`z < 7.5` 显司令部 + 聚合兵力徽章；`z 7.5 ~ 9.5` 展开师/旅级；`z >= 9.5` 展开团/营与军用机场；
  - 逐帧 16 方位进攻箭头与 66 个分级双语地名均以 GPU 原生 `symbol` 图层渲染，零远程字体 PBF 依赖、纯离线同样 60fps 丝滑无碰撞。

### 2.6 模块 6 · 全域点击交互总线、战史时间机器与 14 场深度战役
- 全图层接入 MapLibre `feature-state` 悬停高亮与统一点击分发：点击任意坐标/控制区即刻弹出「检视」页展示所属州、当前控制方、DeepState 原始区名/战报、距前线距离（km）及扫描全量 274+ 帧反查的**「此地战史时间机器」**（点击易手日期直跳时间轴）；支持一键查看所属州 Turf 精确俄控面积/占比/近 30 日净变；点击俄乌军标、进攻箭头、城镇、防御工事、水系/水库、铁路均展示完整档案。
- 取消 28 个常驻钉子，精编 **14 场决定性战役**（`src/data/campaigns.ts`），含战前背景、双方主力序列、3~5 个可点击子日期时间轴、量化战果、权威公开信源与**「一键回放本战役」**（飞镜 + 锁定起止区间自动播放 + 底部区间退出条）；地图仅在选中或处于战役活跃期时柔和显现轻量锚点。

---

## 3. v2.0 质量门禁与硬验收标准
1. **数据校验**：`node scripts/sync-frontline.mjs --check` 通过，断言多边形保留个体属性、`tactical-*.json` 俄军部队/司令部/机场/16 方位箭头与 Project Owl 乌军点位有效、`countries.geojson` 不含 `USA`、`waterbodies.geojson` 有效。
2. **工程与单测**：`npm run typecheck` 0 错误、`npm run test` 全绿（覆盖点位时间机器、含库尔斯克净变化、瓦片缓存代理、DSM/Owl 解析、14 场战役）、`npm run build` 成功、`start.ps1 -NoBrowser -AutoExitSeconds 2` 干净退出。
3. **双美学门禁清零**：Hallmark `sloplint.mjs src --genre editorial --scope app --render` 与默认 `sloplint.mjs src --render` 均达 **`0 FAIL, 0 REFLEX, 0 WARN`**；Impeccable `detect --json src`、`1440x900`、`1280x720` 全空 **`[]`**。
4. **真机全量走查**：`1440×900` 有效地图净空 `>= 85%`、`overflowX=false`、`hudOverlapCount=0`、`errors=[]`；覆盖全局、z12 局域细节、零重叠含库尔斯克对比、全域点击易手时间线、战役一键回放与纯离线零白屏目检。
