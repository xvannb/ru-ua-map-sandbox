import { useMemo } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Compass,
  Crosshair,
  ExternalLink,
  Info,
  Layers,
  MapPin,
  Play,
  Ruler,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { WAR_PHASES, getPhaseForDate } from '../data/phases';
import { formatNumber, formatSignedKm2 } from '../lib/geoUtils';
import type {
  BasemapMode,
  CampaignRecord,
  DrawerTab,
  InspectionTarget,
  PlaybackRange,
  ReferenceLayerState,
  ResolvedTacticalFrame,
  SnapshotMeta,
  WarPhase,
} from '../types';

interface UnifiedDrawerProps {
  open: boolean;
  activeTab: DrawerTab;
  snapshots: SnapshotMeta[];
  currentIndex: number;
  tacticalFrame: ResolvedTacticalFrame | null;
  campaigns: CampaignRecord[];
  selectedCampaign: CampaignRecord | null;
  playbackRange: PlaybackRange | null;
  inspection: InspectionTarget | null;
  basemapMode: BasemapMode;
  referenceLayers: ReferenceLayerState;
  measureActive: boolean;
  onTabChange: (tab: DrawerTab) => void;
  onClose: () => void;
  onSelectDateIndex: (idx: number) => void;
  onSelectDateString: (date: string) => void;
  onPhaseJump: (phase: WarPhase) => void;
  onSelectCampaign: (campaign: CampaignRecord | null) => void;
  onReplayCampaign: (campaign: CampaignRecord) => void;
  onFlyToCampaign: (campaign: CampaignRecord) => void;
  onInspectOblastById: (oblastId: string) => void;
  onBasemapChange: (mode: BasemapMode) => void;
  onToggleLayer: (key: keyof ReferenceLayerState) => void;
  onToggleMeasure: () => void;
  onOpenAbout: () => void;
}

const ECHELON_ZH: Record<string, string> = {
  army: '集团军级 (XXXX)',
  corps: '军级 (XXX)',
  division: '师级 (XX)',
  brigade: '旅级 (X)',
  regiment: '团级 (III)',
  battalion: '营级 (II)',
  airfield: '军用机场 / 航空团',
  unit: '独立战术分队',
};

const BASEMAP_OPTIONS: Array<{ mode: BasemapMode; label: string; desc: string }> = [
  { mode: 'light', label: '浅色矢量', desc: 'OpenFreeMap 矢量无极缩放（本地缓存加速）' },
  { mode: 'terrain', label: '等高地形', desc: '地形起伏与高地水系晕渲' },
  { mode: 'satellite', label: '卫星影像', desc: '高分辨率航空航天影像' },
  { mode: 'offline', label: '纯离线矢量', desc: '零外网依赖本地国界/州界/水库矢量图' },
];

const LAYER_TOGGLES: Array<{ key: keyof ReferenceLayerState; label: string; sourceHint: string }> = [
  { key: 'forces', label: '俄军部队、司令部与机场', sourceHint: 'DeepStateMap 逐帧' },
  { key: 'uaForces', label: '乌军旅/团级防区点位', sourceHint: 'Project Owl 开源对齐' },
  { key: 'arrows', label: '逐帧 16 方位进攻箭头', sourceHint: 'DeepStateMap 逐帧' },
  { key: 'oblasts', label: '乌克兰 27 州行政边界', sourceHint: '支持点击查分州统计' },
  { key: 'rivers', label: '战略水系与第聂伯水库', sourceHint: 'Natural Earth 10m' },
  { key: 'cityLabels', label: '分级双语城镇地名', sourceHint: 'GPU 无冲突避让' },
  { key: 'railways', label: '主要铁路干线', sourceHint: '默认关闭' },
  { key: 'fortifications', label: '防御工事参考带', sourceHint: '默认关闭' },
];

function TrendChart({
  snapshots,
  currentIndex,
  onSelectDateIndex,
}: {
  snapshots: SnapshotMeta[];
  currentIndex: number;
  onSelectDateIndex: (idx: number) => void;
}) {
  const { pathD, areaD, markerX, markerY } = useMemo(() => {
    const w = 296;
    const h = 72;
    const padX = 4;
    const padY = 6;
    const innerW = w - padX * 2;
    const innerH = h - padY * 2;
    if (snapshots.length === 0) {
      return { pathD: '', areaD: '', markerX: 0, markerY: 0 };
    }
    const vals = snapshots.map((s) => s.stats.pctOfUkraine);
    const minV = Math.max(0, Math.min(...vals) - 1.5);
    const maxV = Math.max(...vals) + 1.5;
    const span = Math.max(1, maxV - minV);

    const pts = snapshots.map((s, i) => {
      const x = padX + (i / Math.max(1, snapshots.length - 1)) * innerW;
      const y = padY + (1 - (s.stats.pctOfUkraine - minV) / span) * innerH;
      return [x, y] as const;
    });

    const d = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    const areaPath = `${d} L${pts[pts.length - 1][0].toFixed(1)},${(h - padY).toFixed(1)} L${pts[0][0].toFixed(1)},${(h - padY).toFixed(1)} Z`;
    const cur = pts[Math.max(0, Math.min(pts.length - 1, currentIndex))];
    return { pathD: d, areaD: areaPath, markerX: cur[0], markerY: cur[1] };
  }, [snapshots, currentIndex]);

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (snapshots.length <= 1) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSelectDateIndex(Math.round(ratio * (snapshots.length - 1)));
  };

  return (
    <div className="trend-chart-box">
      <div className="trend-chart-head">
        <span>俄控领土占比走势（点击直跳）</span>
        <span className="mono">{snapshots[currentIndex]?.stats.pctOfUkraine.toFixed(2)}%</span>
      </div>
      <svg
        viewBox="0 0 296 72"
        className="trend-svg"
        role="img"
        aria-label="俄控领土占比历史折线图"
        onClick={handleSvgClick}
      >
        <path d={areaD} className="trend-area" />
        <path d={pathD} className="trend-line" />
        <line x1={markerX} y1={4} x2={markerX} y2={68} className="trend-cursor" />
        <circle cx={markerX} cy={markerY} r={3.5} className="trend-dot" />
      </svg>
    </div>
  );
}

export function UnifiedDrawer({
  open,
  activeTab,
  snapshots,
  currentIndex,
  tacticalFrame,
  campaigns,
  selectedCampaign,
  playbackRange,
  inspection,
  basemapMode,
  referenceLayers,
  measureActive,
  onTabChange,
  onClose,
  onSelectDateIndex,
  onSelectDateString,
  onPhaseJump,
  onSelectCampaign,
  onReplayCampaign,
  onFlyToCampaign,
  onInspectOblastById,
  onBasemapChange,
  onToggleLayer,
  onToggleMeasure,
  onOpenAbout,
}: UnifiedDrawerProps) {
  if (!open) return null;

  const current = snapshots[currentIndex];
  const activePhase = current ? getPhaseForDate(current.date) : WAR_PHASES[0];

  const ruEnemyCount = tacticalFrame?.ruUnits.filter((u) => u.kind === 'enemy').length ?? 0;
  const ruHqCount = tacticalFrame?.ruUnits.filter((u) => u.kind === 'hq').length ?? 0;
  const ruAirportCount = tacticalFrame?.ruUnits.filter((u) => u.kind === 'airport').length ?? 0;
  const uaUnitCount = tacticalFrame?.uaUnits.length ?? 0;
  const arrowCount = tacticalFrame?.arrows.length ?? 0;

  return (
    <aside className="unified-drawer hud-surface" aria-label="态势分析与检视抽屉" data-testid="unified-drawer">
      <div className="drawer-header">
        <div className="drawer-tabs" role="tablist" aria-label="抽屉功能标签">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'overview'}
            className={`drawer-tab ${activeTab === 'overview' ? 'is-active' : ''}`}
            onClick={() => onTabChange('overview')}
            data-testid="tab-overview"
          >
            <Compass size={14} />
            <span>概览</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'campaigns'}
            className={`drawer-tab ${activeTab === 'campaigns' ? 'is-active' : ''}`}
            onClick={() => onTabChange('campaigns')}
            data-testid="tab-campaigns"
          >
            <BookOpen size={14} />
            <span>战史</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'inspector'}
            className={`drawer-tab ${activeTab === 'inspector' ? 'is-active' : ''}`}
            onClick={() => onTabChange('inspector')}
            data-testid="tab-inspector"
          >
            <MapPin size={14} />
            <span>检视</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'layers'}
            className={`drawer-tab ${activeTab === 'layers' ? 'is-active' : ''}`}
            onClick={() => onTabChange('layers')}
            data-testid="tab-layers"
          >
            <Layers size={14} />
            <span>图层</span>
          </button>
        </div>

        <button
          type="button"
          className="hud-btn hud-btn-icon"
          onClick={onClose}
          aria-label="收起侧栏"
          data-testid="btn-close-drawer"
        >
          <X size={15} />
        </button>
      </div>

      <div className="drawer-body">
        {/* TAB 1: OVERVIEW */}
        {activeTab === 'overview' && current && (
          <div className="drawer-section-stack" data-testid="panel-overview">
            <div className="overview-headline">
              <div>
                <h2 className="drawer-heading">俄乌历史态势概览</h2>
                <p className="drawer-subline">{activePhase.labelZh}</p>
              </div>
              <span className="date-pill mono">{current.date}</span>
            </div>

            <dl className="metric-grid">
              <div className="metric-row">
                <dt>俄控总面积（含 2014）</dt>
                <dd className="mono is-ru">
                  {formatNumber(current.stats.totalRuKm2)} km² ({current.stats.pctOfUkraine.toFixed(2)}%)
                </dd>
              </div>
              <div className="metric-row">
                <dt>2022 后新增占领</dt>
                <dd className="mono">{formatNumber(current.stats.occupiedKm2)} km²</dd>
              </div>
              <div className="metric-row">
                <dt>2014 战前既控区</dt>
                <dd className="mono">{formatNumber(current.stats.pre2022Km2)} km²</dd>
              </div>
              <div className="metric-row">
                <dt>交火争议灰区</dt>
                <dd className="mono">{formatNumber(current.stats.contestedKm2)} km²</dd>
              </div>
              <div className="metric-row">
                <dt>乌跨境控制（库尔斯克）</dt>
                <dd className="mono is-ua">{formatNumber(current.stats.crossBorderKm2)} km²</dd>
              </div>
              <div className="metric-row">
                <dt>较 30 日前俄控净变</dt>
                <dd className="mono">{formatSignedKm2(current.stats.deltaFromPrevMonthKm2)}</dd>
              </div>
            </dl>

            <TrendChart
              snapshots={snapshots}
              currentIndex={currentIndex}
              onSelectDateIndex={onSelectDateIndex}
            />

            <div className="drawer-divider-block">
              <h3 className="section-title">当帧战术部署要素</h3>
              <dl className="metric-grid">
                <div className="metric-row">
                  <dt>俄军番号部队 / 司令部 / 机场</dt>
                  <dd className="mono">
                    {ruEnemyCount} / {ruHqCount} / {ruAirportCount}
                  </dd>
                </div>
                <div className="metric-row">
                  <dt>逐帧 16 方位进攻箭头</dt>
                  <dd className="mono">{arrowCount} 枚</dd>
                </div>
                <div className="metric-row">
                  <dt>乌军旅/团点位（Project Owl）</dt>
                  <dd className="mono">
                    {uaUnitCount > 0
                      ? `${uaUnitCount} 支（对齐 ${tacticalFrame?.owlDate}）`
                      : '此时段无开源点位归档'}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="drawer-divider-block">
              <h3 className="section-title">战争阶段快捷跳转</h3>
              <div className="phase-list">
                {WAR_PHASES.map((phase) => (
                  <button
                    key={phase.id}
                    type="button"
                    className={`phase-item ${activePhase.id === phase.id ? 'is-active' : ''}`}
                    onClick={() => onPhaseJump(phase)}
                  >
                    <span className="phase-item-title">{phase.labelZh}</span>
                    <span className="phase-item-dates mono">
                      {phase.startDate.slice(0, 7)} ~ {phase.endDate.slice(0, 7)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: DEEP CAMPAIGNS (14 DECISIVE CAMPAIGNS + ONE-CLICK REPLAY) */}
        {activeTab === 'campaigns' && (
          <div className="drawer-section-stack" data-testid="panel-campaigns">
            {selectedCampaign ? (
              <div className="campaign-detail" data-testid="campaign-detail">
                <button
                  type="button"
                  className="back-link-btn"
                  onClick={() => onSelectCampaign(null)}
                >
                  <ArrowLeft size={14} />
                  <span>返回全部 {campaigns.length} 场决定性战役</span>
                </button>

                <h2 className="drawer-heading">{selectedCampaign.nameZh}</h2>
                <p className="drawer-subline">{selectedCampaign.nameEn}</p>

                <div className="campaign-meta-strip">
                  <span className="mono">
                    {selectedCampaign.startDate} ~ {selectedCampaign.endDate}
                  </span>
                  <span>{selectedCampaign.theaterZh}</span>
                </div>

                <div className="campaign-actions-row">
                  <button
                    type="button"
                    className="primary-action-btn"
                    onClick={() => onReplayCampaign(selectedCampaign)}
                    data-testid="btn-replay-campaign"
                  >
                    <Play size={14} />
                    <span>
                      {playbackRange?.campaignId === selectedCampaign.id
                        ? '重新回放本战役'
                        : '一键回放本战役'}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="secondary-action-btn"
                    onClick={() => onFlyToCampaign(selectedCampaign)}
                  >
                    <Crosshair size={14} />
                    <span>飞镜战区</span>
                  </button>
                </div>

                <div className="drawer-divider-block">
                  <h3 className="section-title">战果与控制面积变动</h3>
                  <p className="body-copy">{selectedCampaign.resultZh}</p>
                  <p className="body-copy-muted">{selectedCampaign.areaDeltaZh}</p>
                </div>

                <div className="drawer-divider-block">
                  <h3 className="section-title">战前态势背景</h3>
                  <p className="body-copy">{selectedCampaign.backgroundZh}</p>
                </div>

                <div className="drawer-divider-block">
                  <h3 className="section-title">双方主力参战部队</h3>
                  <div className="forces-dual-list">
                    <div>
                      <strong className="side-label is-ru">俄方主要参战序列</strong>
                      <ul className="plain-list">
                        {selectedCampaign.ruForcesZh.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <strong className="side-label is-ua">乌方主要参战序列</strong>
                      <ul className="plain-list">
                        {selectedCampaign.uaForcesZh.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>

                <div className="drawer-divider-block">
                  <h3 className="section-title">关键子日期节点（点击直跳）</h3>
                  <div className="milestone-list">
                    {selectedCampaign.timeline.map((step) => (
                      <button
                        key={`${step.date}-${step.titleZh}`}
                        type="button"
                        className="milestone-item"
                        onClick={() => onSelectDateString(step.date)}
                      >
                        <span className="milestone-date mono">{step.date}</span>
                        <span className="milestone-title">{step.titleZh}</span>
                        <span className="milestone-detail">{step.detailZh}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="drawer-divider-block">
                  <h3 className="section-title">战略意义与公开信源</h3>
                  <p className="body-copy">{selectedCampaign.significanceZh}</p>
                  <div className="source-links">
                    {selectedCampaign.sources.map((src) => (
                      <a
                        key={src.label}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="source-link"
                      >
                        <span>{src.label}</span>
                        <ExternalLink size={12} />
                      </a>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="campaign-list-view" data-testid="campaign-list">
                <div className="overview-headline">
                  <div>
                    <h2 className="drawer-heading">深度战史档案</h2>
                    <p className="drawer-subline">
                      精编 {campaigns.length} 场决定性战役，地图仅在活跃期或选中时柔和显现锚点
                    </p>
                  </div>
                </div>

                <div className="campaign-list">
                  {campaigns.map((camp) => (
                    <div key={camp.id} className="campaign-row">
                      <button
                        type="button"
                        className="campaign-row-main"
                        onClick={() => {
                          onSelectCampaign(camp);
                          onFlyToCampaign(camp);
                        }}
                        data-testid={`campaign-item-${camp.id}`}
                      >
                        <div className="campaign-row-top">
                          <span className="campaign-row-title">{camp.nameZh}</span>
                          <span className="campaign-row-dates mono">
                            {camp.startDate.slice(0, 7)} ~ {camp.endDate.slice(0, 7)}
                          </span>
                        </div>
                        <span className="campaign-row-theater">{camp.theaterZh}</span>
                        <span className="campaign-row-result">{camp.resultZh}</span>
                      </button>
                      <button
                        type="button"
                        className="campaign-quick-replay"
                        onClick={() => onReplayCampaign(camp)}
                        title={`一键回放：${camp.nameZh}`}
                        data-testid={`campaign-replay-${camp.id}`}
                      >
                        <Play size={13} />
                        <span>回放</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: ENTITY INSPECTOR + LOCATION HISTORY TIME MACHINE */}
        {activeTab === 'inspector' && (
          <div className="drawer-section-stack" data-testid="panel-inspector">
            {!inspection ? (
              <div className="inspector-empty">
                <MapPin size={22} className="empty-icon" />
                <h2 className="drawer-heading">全域实体检视与战史时间机器</h2>
                <p className="body-copy-muted">
                  点击地图任意位置、控制区多边形、27 个乌克兰州、俄乌部队军标、司令部、军用机场、逐帧进攻箭头、城镇或防御工事，即可在此查看实时战报、分州统计与 2022 至今完整易手时间线。
                </p>
              </div>
            ) : inspection.kind === 'location' ? (
              <div className="inspector-content" data-testid="inspector-location">
                <h2 className="drawer-heading">
                  {inspection.polygonNameZh || inspection.currentLabelZh}
                </h2>
                <p className="drawer-subline mono">
                  {inspection.coords[1].toFixed(4)}°N, {inspection.coords[0].toFixed(4)}°E
                </p>

                <dl className="metric-grid">
                  <div className="metric-row">
                    <dt>当前控制方（{inspection.date}）</dt>
                    <dd>{inspection.currentLabelZh}</dd>
                  </div>
                  {inspection.oblastNameZh && (
                    <div className="metric-row">
                      <dt>所属行政区</dt>
                      <dd>{inspection.oblastNameZh}</dd>
                    </div>
                  )}
                  {inspection.polygonKm2 !== null && (
                    <div className="metric-row">
                      <dt>所在控制片区面积</dt>
                      <dd className="mono">{formatNumber(inspection.polygonKm2)} km²</dd>
                    </div>
                  )}
                  {inspection.distanceToFrontlineKm !== null && (
                    <div className="metric-row">
                      <dt>距最近当前前线</dt>
                      <dd className="mono">{inspection.distanceToFrontlineKm.toFixed(1)} km</dd>
                    </div>
                  )}
                  {inspection.libDate && (
                    <div className="metric-row">
                      <dt>DeepState 标注日期</dt>
                      <dd className="mono">{inspection.libDate}</dd>
                    </div>
                  )}
                </dl>

                {inspection.oblastId && inspection.oblastNameZh && (
                  <button
                    type="button"
                    className="secondary-action-btn full-width-btn"
                    onClick={() => onInspectOblastById(inspection.oblastId!)}
                    data-testid="btn-inspect-parent-oblast"
                  >
                    <SlidersHorizontal size={14} />
                    <span>查看「{inspection.oblastNameZh}」分州俄控统计</span>
                  </button>
                )}

                {inspection.polygonName && (
                  <div className="drawer-divider-block">
                    <h3 className="section-title">DeepState 原始区域标注</h3>
                    <p className="body-copy">{inspection.polygonName}</p>
                    {inspection.description && (
                      <p className="body-copy-muted">{inspection.description}</p>
                    )}
                  </div>
                )}

                <div className="drawer-divider-block">
                  <h3 className="section-title">
                    此地战史时间机器（已扫描 {inspection.historyScannedCount} 帧）
                  </h3>
                  <div className="history-timeline" data-testid="location-history-list">
                    {inspection.history.map((tr, i) => (
                      <button
                        key={`${tr.date}-${i}`}
                        type="button"
                        className={`history-step is-${tr.state}`}
                        onClick={() => onSelectDateString(tr.date)}
                        data-testid={`history-step-${tr.date}`}
                      >
                        <span className="history-date mono">{tr.date}</span>
                        <span className="history-label">{tr.labelZh}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : inspection.kind === 'oblast' ? (
              <div className="inspector-content" data-testid="inspector-oblast">
                <h2 className="drawer-heading">{inspection.nameZh}</h2>
                <p className="drawer-subline">{inspection.nameEn}</p>
                <dl className="metric-grid">
                  <div className="metric-row">
                    <dt>全州测地总面积</dt>
                    <dd className="mono">{formatNumber(inspection.totalKm2)} km²</dd>
                  </div>
                  <div className="metric-row">
                    <dt>当前俄控面积（{inspection.date}）</dt>
                    <dd className="mono is-ru">{formatNumber(inspection.ruControlledKm2)} km²</dd>
                  </div>
                  <div className="metric-row">
                    <dt>全州俄控占比</dt>
                    <dd className="mono is-ru">{inspection.ruControlledPct.toFixed(1)}%</dd>
                  </div>
                  <div className="metric-row">
                    <dt>近 30 天俄控净变化</dt>
                    <dd className="mono">{formatSignedKm2(inspection.delta30dKm2)}</dd>
                  </div>
                </dl>
              </div>
            ) : inspection.kind === 'unit' ? (
              <div className="inspector-content" data-testid="inspector-unit">
                <h2 className="drawer-heading">{inspection.unit.nameZh}</h2>
                <p className="drawer-subline">{inspection.unit.nameEn}</p>
                <dl className="metric-grid">
                  <div className="metric-row">
                    <dt>所属阵营</dt>
                    <dd className={inspection.unit.side === 'RU' ? 'is-ru' : 'is-ua'}>
                      {inspection.unit.side === 'RU' ? '俄罗斯联邦武装力量' : '乌克兰武装力量'}
                    </dd>
                  </div>
                  <div className="metric-row">
                    <dt>编制层级</dt>
                    <dd>{ECHELON_ZH[inspection.unit.echelon] || inspection.unit.echelon}</dd>
                  </div>
                  <div className="metric-row">
                    <dt>坐标位置</dt>
                    <dd className="mono">
                      {inspection.unit.lat.toFixed(4)}°N, {inspection.unit.lng.toFixed(4)}°E
                    </dd>
                  </div>
                  <div className="metric-row">
                    <dt>公开信源</dt>
                    <dd>{inspection.unit.source}</dd>
                  </div>
                  <div className="metric-row">
                    <dt>对应快照日期</dt>
                    <dd className="mono">{inspection.unit.snapshotDate}</dd>
                  </div>
                </dl>
                {inspection.unit.source === 'Project Owl' && (
                  <p className="source-note">
                    乌军旅/团点位来自开源 Project Owl（UAControlMapBackups），按最近可用归档快照日期与 DeepStateMap 战线就近对齐，跨源可能存在数日时间偏移。
                  </p>
                )}
              </div>
            ) : inspection.kind === 'arrow' ? (
              <div className="inspector-content" data-testid="inspector-arrow">
                <h2 className="drawer-heading">逐帧进攻方向箭头</h2>
                <p className="drawer-subline">DeepStateMap 实时方向指示（{inspection.date}）</p>
                <dl className="metric-grid">
                  <div className="metric-row">
                    <dt>指示方位角</dt>
                    <dd className="mono is-ru">{inspection.compassZh}</dd>
                  </div>
                  {inspection.oblastNameZh && (
                    <div className="metric-row">
                      <dt>所在战区</dt>
                      <dd>{inspection.oblastNameZh}</dd>
                    </div>
                  )}
                  <div className="metric-row">
                    <dt>坐标</dt>
                    <dd className="mono">
                      {inspection.arrow.lat.toFixed(4)}°N, {inspection.arrow.lng.toFixed(4)}°E
                    </dd>
                  </div>
                  <div className="metric-row">
                    <dt>原始编码</dt>
                    <dd className="mono">{inspection.arrow.rawIcon}</dd>
                  </div>
                </dl>
              </div>
            ) : inspection.kind === 'place' ? (
              <div className="inspector-content" data-testid="inspector-place">
                <h2 className="drawer-heading">{inspection.place.nameZh}</h2>
                <p className="drawer-subline">
                  {inspection.place.nameEn}（{inspection.place.regionZh}）
                </p>
                <dl className="metric-grid">
                  <div className="metric-row">
                    <dt>当前状态（{inspection.date}）</dt>
                    <dd>{inspection.currentLabelZh}</dd>
                  </div>
                  {inspection.distanceToFrontlineKm !== null && (
                    <div className="metric-row">
                      <dt>距最近当前前线</dt>
                      <dd className="mono">{inspection.distanceToFrontlineKm.toFixed(1)} km</dd>
                    </div>
                  )}
                  {inspection.place.aliases.length > 0 && (
                    <div className="metric-row">
                      <dt>历史/常见译名</dt>
                      <dd>{inspection.place.aliases.join(' / ')}</dd>
                    </div>
                  )}
                </dl>
                <div className="drawer-divider-block">
                  <h3 className="section-title">
                    此地战史时间机器（已扫描 {inspection.historyScannedCount} 帧）
                  </h3>
                  <div className="history-timeline" data-testid="location-history-list">
                    {inspection.history.map((tr, i) => (
                      <button
                        key={`${tr.date}-${i}`}
                        type="button"
                        className={`history-step is-${tr.state}`}
                        onClick={() => onSelectDateString(tr.date)}
                      >
                        <span className="history-date mono">{tr.date}</span>
                        <span className="history-label">{tr.labelZh}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : inspection.kind === 'fortification' ? (
              <div className="inspector-content" data-testid="inspector-fortification">
                <h2 className="drawer-heading">{inspection.nameZh}</h2>
                <p className="drawer-subline">{inspection.nameEn}</p>
                <dl className="metric-grid">
                  <div className="metric-row">
                    <dt>构筑方</dt>
                    <dd>{inspection.side === 'UA' ? '乌方防御工事' : '俄方防御工事'}</dd>
                  </div>
                  <div className="metric-row">
                    <dt>主要构筑时段</dt>
                    <dd className="mono">{inspection.built}</dd>
                  </div>
                </dl>
                <div className="drawer-divider-block">
                  <h3 className="section-title">防线特征说明</h3>
                  <p className="body-copy">{inspection.note}</p>
                </div>
              </div>
            ) : (
              <div className="inspector-content" data-testid="inspector-infra">
                <h2 className="drawer-heading">{inspection.nameZh}</h2>
                <p className="drawer-subline">{inspection.nameEn}</p>
                <p className="body-copy">{inspection.detailZh}</p>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: LAYERS, BASEMAP & HIGH-CONTRAST LEGEND */}
        {activeTab === 'layers' && (
          <div className="drawer-section-stack" data-testid="panel-layers">
            <h2 className="drawer-heading">底图、图层与图例</h2>

            <div className="drawer-divider-block">
              <h3 className="section-title">底图风格（四档切换）</h3>
              <div className="basemap-grid">
                {BASEMAP_OPTIONS.map((opt) => (
                  <button
                    key={opt.mode}
                    type="button"
                    className={`basemap-opt ${basemapMode === opt.mode ? 'is-active' : ''}`}
                    onClick={() => onBasemapChange(opt.mode)}
                    data-testid={`basemap-opt-${opt.mode}`}
                  >
                    <span className="basemap-opt-label">{opt.label}</span>
                    <span className="basemap-opt-desc">{opt.desc}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="drawer-divider-block">
              <h3 className="section-title">战术与地理叠加图层</h3>
              <div className="layer-toggle-list">
                {LAYER_TOGGLES.map((item) => (
                  <label key={item.key} className="layer-toggle-row">
                    <input
                      type="checkbox"
                      checked={referenceLayers[item.key]}
                      onChange={() => onToggleLayer(item.key)}
                      data-testid={`layer-toggle-${item.key}`}
                    />
                    <span className="layer-toggle-text">
                      <span>{item.label}</span>
                      <span className="layer-toggle-hint">{item.sourceHint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div className="drawer-divider-block">
              <h3 className="section-title">核心四色战区与军标图例</h3>
              <div className="legend-list" data-testid="legend-list">
                <div className="legend-row">
                  <span className="swatch-sq is-occupied" aria-hidden="true" />
                  <span>俄军 2022 后新增控制区</span>
                </div>
                <div className="legend-row">
                  <span className="swatch-sq is-pre2022" aria-hidden="true" />
                  <span>2014 战前既控区（克里米亚 / 顿巴斯）</span>
                </div>
                <div className="legend-row">
                  <span className="swatch-sq is-contested" aria-hidden="true" />
                  <span>交火 / 争议灰区</span>
                </div>
                <div className="legend-row">
                  <span className="swatch-sq is-ua-cobalt" aria-hidden="true" />
                  <span>乌军收复区 / 库尔斯克跨境控制区</span>
                </div>
                <div className="legend-row">
                  <span className="swatch-symbol is-ru-sym" aria-hidden="true">RU</span>
                  <span>俄军部队 / 司令部 / 机场（DeepStateMap · NATO APP-6）</span>
                </div>
                <div className="legend-row">
                  <span className="swatch-symbol is-ua-sym" aria-hidden="true">UA</span>
                  <span>乌军旅/团防区点位（Project Owl 开源对齐）</span>
                </div>
                <div className="legend-row">
                  <span className="swatch-symbol is-arrow-sym" aria-hidden="true">▲</span>
                  <span>逐帧 16 方位进攻方向箭头（DeepStateMap）</span>
                </div>
              </div>
            </div>

            <div className="drawer-divider-block drawer-tools-footer">
              <button
                type="button"
                className={`secondary-action-btn ${measureActive ? 'is-active' : ''}`}
                onClick={onToggleMeasure}
                data-testid="btn-measure"
              >
                <Ruler size={14} />
                <span>{measureActive ? '退出测距' : '测地测距'}</span>
              </button>
              <button
                type="button"
                className="secondary-action-btn"
                onClick={onOpenAbout}
                data-testid="btn-about"
              >
                <Info size={14} />
                <span>关于数据源</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
