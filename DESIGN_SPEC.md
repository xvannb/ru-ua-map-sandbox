# 俄乌冲突历史态势地图沙盘（ru-ua-map-sandbox）设计规格书 v1.3

> 本文档为 `ru-ua-map-sandbox` 的权威需求与验收基线。v1.1 锁定**浅色战略图集主题（Light Editorial Cartography）**；v1.2（2026-12-28）锁定**高细节浅色详图与分级中小城镇地名库**、**严格 4 色态势体系与不透明高对比右上角图例卡**、以及**7 阶段俄乌兵力布置与原生矢量推进方向箭头**；**v1.3（2026-12-29 升级，对应代码发布 v1.2）** 在此基础上新增**「自动 + 手动双轨战线追更」**体系：页面内一键热重载追更接口与高对比反馈条、以及幂等离线容错的每日自动追更并推 GitHub 脚本。

## 1. 产品定位
- **核心形态**：纯历史态势时间轴复盘沙盘（聚焦 2022-02-24 全面开战至今的战线演变、7 阶段兵力布置与攻防方向、重大战役节点、控制区面积统计与双时间点对比，不做手动摆兵推演）。
- **目标体验**：打开即可秒级丝滑回放近几年战线与兵力部署演变全貌；宏观（z5–z6）一眼看清战略控制区、作战集群与攻防轴线，放大（z9–z12）清晰呈现小城镇、村镇、森林绿地与公路路网细节；并支持页面一键免重启追更与每日定时自动追更双轨更新。

## 2. 数据来源、真实性与双轨追更机制（v1.3 核心升级）
- **主数据策略**：基于真实公开 OSINT 历史战线 GeoJSON 数据源（DeepStateMap Public History API + ISW 公开评估）采集、清洗、压缩并**离线本地打包**进项目，确保拖动时间轴毫秒级 60fps 响应、零外网依赖运行。
- **时间粒度**：覆盖 `2022-02-24` 至最新可获取日期，采用**按周连续快照 + 重大战役转折日**抽样，并划分为 **7 大战争阶段**：
  1. `2022-02 ~ 2022-04`：基辅北线闪击与撤离
  2. `2022-04 ~ 2022-08`：马里乌波尔与顿巴斯攻势
  3. `2022-09 ~ 2022-11`：哈尔科夫与赫尔松反攻
  4. `2022-12 ~ 2023-11`：巴赫穆特与 2023 夏季反攻
  5. `2023-12 ~ 2024-08`：阿夫迪夫卡与波克罗夫斯克推进
  6. `2024-08 ~ 2025-03`：2024.8 库尔斯克跨境攻势
  7. `2025-03 ~ 2026`：2025–2026 全线消耗与顿巴斯推进
- **作战集群与攻防轴线口径**：地图呈现的俄乌主要作战集群（如俄军北部/西部/中部/南部/东部/第聂伯集群，乌军霍尔季察/塔夫里亚/北方防区/库尔斯克突击集群/敖德萨南部集群）及推进/撤离方向箭头，均为基于公开 OSINT 资料（ISW / DeepStateMap 等公开战史评估）整理的**阶段态势示意**，在图例卡底部与「关于数据源」弹窗明确声明。
- **基础同步引擎（`scripts/sync-frontline.mjs`）**：内置 20s 单次请求超时、有限重试、本地 `.cache/dsm/` 缓存复用、`@turf/area` 球面测地面积重算与 GeoJSON/Schema 强校验；且在无实质战线变更时保持 `public/data/manifest.json` 与 `snapshots-*.json` 字节级幂等，不产生无意义的时间戳脏改动。

### 2.1 轨道一 · 页面内「手动一键追更」（免重启热重载）
- **共享本地服务核心（`scripts/lib/syncService.mjs`）**：由 `scripts/serve-dist.mjs`（桌面快捷方式 / `start.bat` / `start.ps1`）与 `vite.config.ts`（`configureServer` / `configurePreviewServer` 中间件）共同复用。
- **HTTP 接口契约**：
  1. `GET /api/sync-status`（`Cache-Control: no-store`）：
     - 实时读取 `public/data/manifest.json`（回退 `dist/data/manifest.json`），返回 `{ available: true, syncing: boolean, latestDate: string, snapshotCount: number, lastResult: SyncApiResult | null }`。
  2. `POST /api/sync-data`（`Cache-Control: no-store`）：
     - **并发互斥锁**：若同步正在进行中，立即返回 `200` 与 `{ ok: false, syncing: true, updated: false, previousLatestDate, latestDate, snapshotCount, addedSnapshots: 0, message: '正在同步最新战线，请稍候…', syncedAt }`，严禁重复并发启动子进程。
     - **有界超时执行与校验**：带硬超时（拉取 90s、校验 30s）依次执行 `scripts/sync-frontline.mjs` 与 `scripts/sync-frontline.mjs --check`，记录同步前后 `latestDate` 与 `snapshotCount`。
     - **免重启热同步 `dist/data/`**：校验通过后，若 `dist/` 目录存在，先原子复制所有 `snapshots-*.json` 再原子复制 `manifest.json` 至 `dist/data/`，确保运行中的 `serve-dist.mjs` 无需重建或重启即可立即可见最新战线。
     - **统一返回结构**：`{ ok, syncing, updated, previousLatestDate, latestDate, snapshotCount, addedSnapshots, message, syncedAt }`。
     - **离线/超时容错**：捕获网络不可达、上游超时、校验或非零退出错误，返回 `ok: false` 与友好中文提示（如「网络不可达或上游超时，继续使用当前本地离线缓存」），绝不导致服务进程崩溃。
  3. **静态数据防强缓存**：`/data/*.json` 与 HTML 响应头固定输出 `Cache-Control: no-cache`。
- **前端交互与热重载闭环**：
  - `TopHud` 顶栏新增克制「**追更**」按钮（高度 32px，加载中图标平滑旋转且 `disabled` 防连点），在 `1280×720`（含离线徽章显示态）零溢出、零挤压。
  - 点击后调用 `POST /api/sync-data`；纯静态托管（404 / 405 / 非 JSON）自动降级提示「请通过桌面快捷方式或 start.bat 启动以使用一键追更，或运行 npm run sync:data」。
  - `ok: true` 时自动清空 `dataLoader` 内存缓存并以防缓存参数（`?t=<timestamp>` + `cache: 'no-store'`）重载 `manifest.json` 与快照，同步刷新时间轴、面积统计卡、趋势折线图与双日对比日期列表；若有新增帧则平滑跳转至最新帧。
  - 顶栏下方展示高对比实底浅纸面反馈条（WCAG AAA 深墨字阶、语义 1px 边框、4.8 秒自动淡出、支持点击关闭与 `Esc` 关闭），并纳入 `MapStage` 的 HUD 实时排斥区保证零标注遮挡。

### 2.2 轨道二 · 幂等每日自动追更并推 GitHub（`scripts/daily-auto-sync.mjs` + `npm run sync:daily`）
- **预检模式（`node scripts/daily-auto-sync.mjs --check-remote`）**：
  - 严格 `AbortSignal.timeout(20000)` 轻量拉取 DeepStateMap 公开历史目录，解析远端最新日期并与本地 `public/data/manifest.json` 的 `latestDate` 比对；同时检查 `git status --porcelain -- public/data/` 是否有本地待提交数据变更。
  - **退出码 `0`（放行）**：远端最新日期严格晚于本地 `latestDate`，或本地 `public/data/` 已有待提交变更（输出 `PRECHECK=RUN | reason=remote_newer ...` / `local_uncommitted_data` / `remote_newer_and_local_uncommitted_data`）。
  - **退出码 `1`（静默跳过）**：远端已是最新且本地无未提交数据，或断网/超时/接口异常（输出 `PRECHECK=SKIP | reason=up_to_date` 或 `reason=network_error`）。
- **正式执行模式（`npm run sync:daily`，支持 `--no-push` 本地验证）**：
  1. 带严格超时运行 `node scripts/sync-frontline.mjs` 与 `node scripts/sync-frontline.mjs --check`；失败则写 `.cache/last-daily-sync.json` 并返回非零退出码。
  2. 检查 `git status --porcelain -- public/data/`：无变更时写 `.cache/last-daily-sync.json`、输出 `STATUS=UP_TO_DATE | latestDate=... | snapshots=...` 并退出码 `0` 干净退出（不构建、不空提交、不推送）。
  3. 有变更时依次执行：`npm run build` 更新 `dist/` → `git add -- public/data/`（严禁误暂存无关文件）→ `git commit --only -m "chore(data): daily frontline sync (<latestDate>)" -- public/data/` → 未传 `--no-push` 时带 60s 超时执行 `git push origin main` → 写 `.cache/last-daily-sync.json` 并输出 `STATUS=UPDATED | latestDate=<date> | snapshots=<n> | pushed=<true|false>`。
  4. `.cache/` 已纳入 `.gitignore`，绝不污染工作区状态。

## 3. 视觉美学、底图详图与 4 色克制体系
- **整体风格**：**浅色战略图集（Light Editorial Cartography）**，采用 2D 高性能 WebGL 矢量渲染（MapLibre GL JS）。先由 `hallmark` 建立浅色纸面设计令牌与硬门槛，再经 `impeccable` 执行视觉审校、对比度与包围盒零相交走查。
- **高细节浅色详图与离线兜底**：
  - 默认底图「**浅色详图**」采用无水印、HTTP 200 实测稳定的 **Esri World Topo Map**（`World_Topo_Map`），缩放至 z11–z12 时清晰展示小城市、村镇、森林绿地、公路路网与地形起伏。
  - 保留底图切换：**浅色详图（默认）/ 地形等高 / 卫星影像 / 纯离线矢量**。
  - **丰满离线浅色矢量兜底**：内置浅石白/米灰陆地、浅蓝黑海/亚速海、乌克兰国界双层描边、27 州界底纹、主要水系与轻量化干线底图，断网或拦截外部瓦片时无缝呈现、绝不白屏。
- **严格 4 色核心态势语义体系（Strict Cartographic Palette）**：
  - 所有战线面状填充不透明度严格控制在 **`0.26 ~ 0.36`** 区间并配清晰细边线，确保完整透出下方详图中的森林、村庄、河流与公路纹理：
    1. **俄军 2022 后新增控制区**：克制深砖红 / 猩红（`#c22f2f`, opacity `0.30` + 实边 `#9b1c1c`）
    2. **2014 战前既控区（克里米亚/顿巴斯）**：更深沉低饱和暗绛灰红（`#752a3f`, opacity `0.34` + 深绛边 `#561b2c`）
    3. **争议 / 交火灰区**：克制冷灰（`#7d848c`, opacity `0.28` + 细虚线边 `#565d66`）
    4. **乌军收复 / 跨境反攻区（含库尔斯克及双日净变化乌收复区）**：清澈深钴蓝（`#1e5fa8`, opacity `0.30` + 深钴边 `#144780`，与浅蓝水系明确拉开明度与色相差）
  - 装饰性参考线（铁路干线、防御工事参考线）**默认关闭**、一键可开，保持首屏纯粹克制。
- **右上角高对比图例卡**：
  - 采用不透明浅纸面实底（`--bg-surface-solid`）+ 1px 深中性灰边框 + 柔和阴影，带清晰标题「图例」与折叠/展开按钮（默认展开，战役抽屉或双日对比展开时自动收起/避让）。
  - 所有图例样例面状色块尺寸 `>= 16×12px` 带清晰边框，并同步收录俄/乌军标样例及红/蓝实线与虚线推进箭头；文字 `>= 12px`、与背景对比度 `>= 7:1`；底部附 OSINT 阶段态势示意说明。
  - 展开态图例卡实时纳入地图屏幕空间 HUD 排斥区，严守零遮挡、零溢出。

## 4. 核心功能规格
### 4.1 核心五件套
1. **历史时间轴与 7 阶段跳转**：底部紧凑控制条支持日期拖拽、播放/暂停、倍速（`0.5x / 1x / 2x / 4x`）、键盘步进（`Space / ← / → / Esc`）及 7 大战争阶段一键飞镜跳转。
2. **俄乌双方兵力布置与推进方向（默认开启）**：
   - 顶部图层菜单提供「**兵力布置**」与「**推进方向**」两个独立开关。
   - **兵力布置**：覆盖全部 7 个战争阶段，随时间轴自动切换当期部署；采用 **NATO APP-6 风格简洁矩形军徽 + 中文简名**（红系俄军集群 / 蓝系乌军集群），点击弹出非阻塞兵力态势卡（阵营、集群名、适用阶段、负责战区、主要任务与兵力特征，可随时关闭）。
   - **推进方向箭头**：在 **MapLibre 原生矢量图层**中以贝塞尔平滑曲线 + 墨卡托纬度补偿几何箭头多边形渲染（纯离线模式同样丝滑可用），区分俄军粗实红箭头、乌军粗实钴蓝箭头与战略撤离/牵制虚线箭头，并附简洁中文方向标签。
   - **统一屏幕空间防碰撞避让调度**：实时读取全部 HUD 面板 DOM 边界框（含同步反馈条），对战役标点、兵力军标牌、箭头方向标签与分级地名/水系标签实施统一排斥与多候选位避让，保证 `1440×900` 与 `1280×720` 下零重叠相交、零 HUD 遮挡。
3. **双时间点对比（卷帘 + 净变化高亮）**：任意选择日期 A/B 进行左右卷帘对比或 Turf.js 净变化高亮（红/蓝统一口径）。
4. **重大战役与事件档案卡**：28 个精编核心战役节点，支持类别筛选、飞镜定位与公开信源外链。
5. **态势面积统计与趋势曲线**：基于 `@turf/area`（WGS84 球面测地算法）与 1991 领土基准（`603,550 km²`）实时展示控制面积、占比、净变化及可点击直跳趋势图。

### 4.2 分级中小城镇地名库与别名快搜
- 本地 `src/data/places.ts` 收录 66 个关键城市与前线中小城镇/村镇（波克罗夫斯克/红军城、米尔诺赫拉德、阿夫迪夫卡、恰索夫亚尔、托列茨克、库拉霍沃、武赫莱达尔、大诺沃西尔卡、塞弗尔斯克、红利曼、库皮扬斯克、沃夫昌斯克、苏贾、拉博季诺、奥列霍夫、奥切列季涅、新格罗季夫卡、谢利多沃、克里米纳、鲁比日内、索列达尔、马林卡、赫尔松、梅利托波尔、托克马克等）。
- **缩放分级释放**：`< z7.5` 释放 Tier 1、`z7.5 ~ z9.5` 释放 Tier 2、`>= z9.5` 释放 Tier 3 前线中小城镇。
- **中文历史/译名别名快搜**：支持「红军城 → 波克罗夫斯克」「阿特木斯克 → 巴赫穆特」「红利曼 → 利曼」「俄勒霍夫 / 奥里希夫 → 奥列霍夫」等中英文历史译名一键命中与飞镜定位。

## 5. 技术栈与运行形态
- **技术栈**：React + TypeScript + Vite + MapLibre GL JS + Turf.js。
- **一键启动**：Windows 根目录提供 `start.bat` 与 `start.ps1`，双击即自动启动内置同步接口的本地服务（`scripts/serve-dist.mjs`）并在默认浏览器打开，关闭即干净释放端口无残留。
- **仓库地址**：`https://github.com/xvannb/ru-ua-map-sandbox`（分支 `main`）。

## 6. v1.3 硬验收标准
- **AC-1（高细节浅色详图与分级地名别名）**：默认浅色详图（Esri World Topo）在 z6/z9/z12 清晰呈现森林绿地、村庄与路网，离线模式无白屏；地名库按 `<z7.5 / z7.5~9.5 / >=z9.5` 分级释放；输入「红军城」「阿特木斯克」「红利曼」「俄勒霍夫」等别名精准命中并有单元测试覆盖。
- **AC-2（4 色精简与高对比图例卡）**：战线收敛为 4 个互斥核心色且填充不透明度位于 `0.26 ~ 0.36` 透出详图纹理；铁路/防线默认关闭；右上角图例卡为实底高对比浅纸面、文字 `>= 12px` 且对比度 `>= 7:1`、包含面状色块/军标/推进箭头并可折叠避让。
- **AC-3（7 阶段兵力布置与矢量推进箭头）**：完整覆盖 7 个战争阶段并随时间轴自动联动，顶部图层菜单提供「兵力布置」与「推进方向」独立开关；点击军标牌弹出非阻塞兵力态势卡；矢量曲线箭头离线可用；图例卡与「关于数据源」弹窗明确标注 OSINT 阶段态势示意声明。
- **AC-4（零重叠与双门禁清零）**：Hallmark `sloplint --genre editorial --scope app --render` 与默认 `sloplint --render` 严格达成 `0 FAIL, 0 REFLEX, 0 WARN`；Impeccable `detect --json src` 与 `1440×900` / `1280×720` 检测全空 `[]`；加入顶栏「追更」按钮与反馈条后，在线态、离线徽章态、反馈条显示态下均无挤压、无横向溢出、DOM 包围盒相交数严格为 `0`。
- **AC-5（页面一键追更与免重启热重载）**：`GET /api/sync-status` 与 `POST /api/sync-data` 在 `serve-dist.mjs` 与 Vite dev/preview 下均可用；并发互斥锁阻止重复拉取；同步成功后原子热同步 `dist/data/` 且 `/data/*.json` 输出 `Cache-Control: no-cache`；前端无刷新清空缓存重载 manifest 与快照，正确呈现有更新/已是最新/断网失败/纯静态降级四类高对比提示且单测全覆盖。
- **AC-6（幂等每日自动追更与工程回归）**：`node scripts/daily-auto-sync.mjs --check-remote` 在 20s 超时约束下精准输出放行（退出码 `0`）或跳过（退出码 `1`）；`npm run sync:daily`（含 `--no-push`）幂等运行、无变更不空提交、有变更仅暂存提交 `public/data/` 并自动构建 `dist/` 且写入 `.cache/last-daily-sync.json`；`sync-frontline.mjs --check`、`npm run typecheck`、`npm run test`、`npm run build`、`start.ps1` 全绿通过。
