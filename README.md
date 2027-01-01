# 俄乌冲突历史态势地图沙盘（ru-ua-map-sandbox）v2.0

基于 **DeepStateMap** 与 **Project Owl** 公开 OSINT 历史数据构建的离线可用 2D WebGL 历史态势复盘沙盘（MapLibre GL JS + Turf.js + `milsymbol` + React + TypeScript），覆盖 **2022-02-24 全面开战至今** 的连续周级与关键战役日战线演变、逐帧俄乌兵力部署与 16 方位进攻方向箭头、零重叠双日净变化对比、全域点击「此地战史时间机器」、14 场决定性战役深度档案与一键区间回放，以及全自动双轨同步体系。

---

## v2.0 核心特性

1. **画布优先极简界面（`1440×900` 有效地图净空 > 94%）**
   - 首屏仅保留左上极轻态势胶囊、右上紧凑浮动工具条与底部居中单行时间轴；所有深度分析统一收编进左侧可折叠抽屉 `UnifiedDrawer`（默认收起），整合 **「概览 / 战史 / 检视 / 图层」** 四大标签页。
2. **OpenFreeMap 浅色矢量底图 + 本地磁盘瓦片缓存代理**
   - 默认采用 **OpenFreeMap `liberty` 浅色矢量底图**（WebGL 无极缩放零白块/零马赛克），低中缩放自动屏蔽与中文标注冲突的底图外文城市/国名标签，放大至 z11+ 清晰呈现村庄、森林、水系与道路。
   - 内置 `/api/tile-cache/*` 本地磁盘瓦片缓存代理（落盘 `.cache/tiles/`，支持 Dev 与 `serve-dist` 生产服务），二次访问毫秒级命中本地磁盘；支持 **浅色矢量 / 等高地形 / 卫星影像 / 纯离线矢量** 四档切换，断网无缝回退本地离线矢量底图（含清洗去 USA 后的周边国界、27 州界与第聂伯河梯级水库）。
3. **复活逐帧俄军战术资产 + Project Owl 乌军点位（GPU 原生 `milsymbol`）**
   - 按年度分片打包 `public/data/tactical-2022..2026.json`，复活 DeepStateMap 逐帧真实俄军师/旅/团番号、集团军/军级司令部、军用机场及 **16 方位实时进攻方向箭头**（随拖动时间轴逐周真实移动转向）。
   - 额外接入开源 **Project Owl（`owlmaps/UAControlMapBackups`）** 历史归档补全乌军旅/团级防区点位（严格过滤黑海停放区坐标并透明标注跨源时间对齐误差与 2022-12 归档起始点）。
   - 全面采用 **`milsymbol`（NATO APP-6）** 生成高 DPI 雪碧图，由 MapLibre GPU 原生 `symbol` 图层按缩放分级避让呈现（`z < 7.5` 司令部 + 聚合兵力徽章；`z 7.5 ~ 9.5` 师/旅级；`z >= 9.5` 团/营与军用机场）。
4. **零重叠净变化对比 + A/B/净变化一键瞬切**
   - 彻底移除双实例卷帘；进入对比模式自动隐藏常规 5 色层（彻底杜绝 41,445 km² 2022 历史旧收复蓝干扰），未变化控制区退为极淡灰底（`0.14`），仅用朱红（俄期间新占）与钴蓝（乌期间新收复/推进）互斥高亮；完整独立核算 **库尔斯克跨境控制区（`crossBorder`）**，支持 **「净变化 / 看日期 A / 看日期 B」** 一键瞬切与 **「聚焦最大变化区」** 一键飞镜。
5. **全域点击交互总线 +「此地战史时间机器」+ 14 场深度战役**
   - 点击地图任意坐标或控制区即可反查全量 274+ 帧快照生成 **2022 至今完整易手时间线**（点击易手日期直跳时间轴）、展示 DeepState 原始区域名/战报、距前线距离及一键查看所属州 Turf 精确俄控面积与近 30 日变化；点击任意俄乌军标、箭头、城镇、防御工事、水系/水库、铁路均即时高亮检视。
   - 取消 28 枚常驻钉子，精编 **14 场决定性战役深度档案**（背景、主力部队、子日期节点、量化战果、公开信源）并配备 **「一键回放本战役」**（自动飞镜 + 锁定起止区间循环回放）。
6. **双轨零交互自动更新**
   - **GitHub Actions 云端定时（`.github/workflows/daily-frontline-sync.yml`）**：每日北京时间 09:00 自动同步最新战线、逐帧战术资产与 Project Owl 乌军点位，校验通过且有实质更新时自动提交推回 `origin/main`（零空提交）。
   - **Windows 一键启动快进（`start.bat` / `start.ps1`）**：启动时非阻塞探测 `origin/main`（<= 7s 超时、断网秒跳过），工作区干净且远端领先时自动 `git pull --ff-only` 并刷新 `dist/data/`；同时保留页内顶栏「追更」按钮免重启热重载。

---

## 快速启动

### Windows 一键启动（推荐）
直接双击项目根目录的 `start.bat`（或在 PowerShell 中运行 `.\start.ps1`），将自动完成轻量启动同步探测、启动内置追更与本地瓦片缓存代理的离线服务（`scripts/serve-dist.mjs`）并在默认浏览器打开；按 `Ctrl+C` 或关闭窗口即干净释放端口。

### 命令行开发、同步与测试
```bash
npm install
npm run dev                                        # 启动开发服务器（含 /api/tile-cache/* 与 /api/sync-*）
npm run typecheck                                  # TypeScript 严格类型检查
npm run test                                       # 运行全量 Vitest 自动化单元测试
npm run build                                      # TypeScript 检查 + 生产构建
npm run sync:data                                  # 同步 DeepStateMap 主战线 + 逐帧战术 + Project Owl 乌军点位
node scripts/sync-frontline.mjs --check            # 离线校验全量数据包、tactical 分片及去 USA/水库完整性
npm run sync:basemap                               # 重新生成离线国界、27 州界、水系、水库、铁路与防线
node scripts/daily-auto-sync.mjs --check-remote    # 轻量远端预检（20s 超时）
npm run sync:daily                                 # 幂等每日自动同步并推送
```

---

## 数据源与口径说明

| 数据源 | 覆盖范围 | 用途说明 |
| :--- | :--- | :--- |
| [DeepStateMap.Live Public History API](https://deepstatemap.live/api/history/public) | `2022-04-03` ~ 最新 | 主战线个体多边形（保留区名与战报）+ 逐帧俄军师/旅/团番号、司令部、军用机场及 16 方位进攻箭头 |
| [Project Owl (UAControlMapBackups)](https://github.com/owlmaps/UAControlMapBackups) | `2022-12-08` ~ 最新 | 开源乌军旅/团级防区点位（按月及战役节点提取并就近对齐，跨源存在数日至两周时间偏移，2022-12 前无归档） |
| DeepStateMap `2022-04-03` Archive + ISW | `2022-02-24` ~ `2022-03-31` | 开战前五周北线推进与撤离早期态势复原 |
| [OpenFreeMap (Liberty)](https://openfreemap.org/) | 在线默认浅色矢量底图 | 无极缩放矢量道路、村庄、森林与水系底图（经本地磁盘缓存代理加速） |
| [Natural Earth 10m/50m](https://www.naturalearthdata.com/) & [geoBoundaries UKR ADM1](https://www.geoboundaries.org/) | 离线矢量底图与参考层 | 清洗去 USA 的战区国界、乌克兰 27 州界、水系、第聂伯河梯级水库与铁路干线 |

## 免责声明

本项目仅基于公开 OSINT 开源情报历史数据用于客观态势复盘、地理可视化与研究，不代表任何政治立场；战区控制线受开源信息滞后与几何简化影响，控制面积存在约 ±0.5% ~ 1% 的口径误差；DeepStateMap 与 Project Owl 属两套独立公开信源，跨源部队点位对齐存在一定时间偏移。
