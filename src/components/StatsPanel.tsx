import { useMemo, useState } from 'react';
import { BarChart3, ChevronDown, ChevronUp } from 'lucide-react';
import { formatNumber, formatSignedKm2, UKRAINE_1991_AREA_KM2 } from '../lib/geoUtils';
import type { SnapshotMeta } from '../types';

interface StatsPanelProps {
  snapshots: SnapshotMeta[];
  currentIndex: number;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelectDateIndex: (index: number) => void;
}

export function StatsPanel({
  snapshots,
  currentIndex,
  collapsed,
  onToggleCollapse,
  onSelectDateIndex,
}: StatsPanelProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const current = snapshots[currentIndex];

  const chart = useMemo(() => {
    if (snapshots.length === 0) {
      return { path: '', areaPath: '', minVal: 0, maxVal: 1, points: [] as { x: number; y: number }[] };
    }
    const w = 260;
    const h = 76;
    const padTop = 6;
    const padBottom = 6;
    const values = snapshots.map((s) => s.stats.totalRuKm2);
    const minVal = Math.min(...values) * 0.92;
    const maxVal = Math.max(...values) * 1.04;
    const span = Math.max(1, maxVal - minVal);

    const points = snapshots.map((s, idx) => {
      const x = snapshots.length === 1 ? 0 : (idx / (snapshots.length - 1)) * w;
      const y = h - padBottom - ((s.stats.totalRuKm2 - minVal) / span) * (h - padTop - padBottom);
      return { x, y };
    });

    const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const areaD = `${line} L${w},${h} L0,${h} Z`;
    return { path: line, areaPath: areaD, minVal, maxVal, points };
  }, [snapshots]);

  if (!current) return null;

  const { stats } = current;
  const activePoint = chart.points[currentIndex];
  const hoverSnapshot = hoverIdx !== null ? snapshots[hoverIdx] : null;
  const hoverPoint = hoverIdx !== null ? chart.points[hoverIdx] : null;

  const handleChartPointer = (e: React.MouseEvent<SVGSVGElement>, shouldSelect: boolean) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const idx = Math.round(relX * (snapshots.length - 1));
    setHoverIdx(idx);
    if (shouldSelect) {
      onSelectDateIndex(idx);
    }
  };

  return (
    <aside
      className={`stats-dock hud-panel ${collapsed ? 'is-collapsed' : ''}`}
      aria-label="控制区面积态势统计"
      data-testid="stats-panel"
    >
      <div className="dock-header">
        <h2 className="dock-header-title">
          <BarChart3 size={15} />
          <span>态势面积统计</span>
        </h2>
        <button
          type="button"
          className="tool-btn tool-btn-icon"
          onClick={onToggleCollapse}
          aria-label={collapsed ? '展开态势统计' : '收起态势统计'}
          title={collapsed ? '展开态势统计' : '收起态势统计'}
          data-testid="btn-toggle-stats"
        >
          {collapsed ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
        </button>
      </div>

      {!collapsed && (
        <div className="dock-body">
          <div>
            <div className="stat-cell-label">
              <span>俄方控制总面积（含2014既控）</span>
            </div>
            <div className="stat-primary-row">
              <div className="stat-primary-value mono" data-testid="stat-total-ru">
                {formatNumber(stats.totalRuKm2)}
                <span className="stat-primary-unit">&nbsp;km²</span>
              </div>
              <span className="stat-pct-badge mono" data-testid="stat-pct-ukr">
                {stats.pctOfUkraine.toFixed(2)}%
              </span>
            </div>
            <div className="stat-cell-label" style={{ marginTop: 4 }}>
              <span>按 1991 国际公认领土 {formatNumber(UKRAINE_1991_AREA_KM2)} km² 计</span>
            </div>
          </div>

          <dl className="stat-ledger">
            <div className="stat-ledger-cell">
              <dt className="stat-cell-label">
                <span className="legend-swatch" style={{ backgroundColor: 'var(--zone-occupied)' }} />
                <span>2022后新占</span>
              </dt>
              <dd className="stat-cell-value mono">{formatNumber(stats.occupiedKm2)} km²</dd>
            </div>

            <div className="stat-ledger-cell">
              <dt className="stat-cell-label">
                <span className="legend-swatch" style={{ backgroundColor: 'var(--zone-pre2022)' }} />
                <span>2014既控区</span>
              </dt>
              <dd className="stat-cell-value mono">{formatNumber(stats.pre2022Km2)} km²</dd>
            </div>

            <div className="stat-ledger-cell">
              <dt className="stat-cell-label">较开战日净变</dt>
              <dd
                className={`stat-cell-value mono ${
                  stats.deltaFromStartKm2 > 0
                    ? 'stat-delta-pos'
                    : stats.deltaFromStartKm2 < 0
                    ? 'stat-delta-neg'
                    : ''
                }`}
              >
                {formatSignedKm2(stats.deltaFromStartKm2)}
              </dd>
            </div>

            <div className="stat-ledger-cell">
              <dt className="stat-cell-label">近30日净变</dt>
              <dd
                className={`stat-cell-value mono ${
                  stats.deltaFromPrevMonthKm2 > 0
                    ? 'stat-delta-pos'
                    : stats.deltaFromPrevMonthKm2 < 0
                    ? 'stat-delta-neg'
                    : ''
                }`}
              >
                {formatSignedKm2(stats.deltaFromPrevMonthKm2)}
              </dd>
            </div>

            <div className="stat-ledger-cell">
              <dt className="stat-cell-label">
                <span className="legend-swatch" style={{ backgroundColor: 'var(--zone-contested)' }} />
                <span>争议灰区</span>
              </dt>
              <dd className="stat-cell-value mono">{formatNumber(stats.contestedKm2)} km²</dd>
            </div>

            <div className="stat-ledger-cell">
              <dt className="stat-cell-label">
                <span className="legend-swatch" style={{ backgroundColor: 'var(--zone-crossborder)' }} />
                <span>库尔斯克跨境</span>
              </dt>
              <dd className="stat-cell-value mono">{formatNumber(stats.crossBorderKm2)} km²</dd>
            </div>
          </dl>

          <div className="trend-box">
            <div className="trend-head">
              <span>全时段控制面积趋势</span>
              <span className="mono">
                {hoverSnapshot
                  ? `${hoverSnapshot.date} · ${hoverSnapshot.stats.pctOfUkraine.toFixed(1)}%`
                  : `${current.date} · ${stats.pctOfUkraine.toFixed(1)}%`}
              </span>
            </div>
            <svg
              className="trend-svg"
              viewBox="0 0 260 76"
              preserveAspectRatio="none"
              role="img"
              aria-label="控制面积演变折线图，点击任意位置可跳转至对应日期"
              data-testid="trend-chart"
              onMouseMove={(e) => handleChartPointer(e, false)}
              onMouseLeave={() => setHoverIdx(null)}
              onClick={(e) => handleChartPointer(e, true)}
            >
              <line x1="0" y1="18" x2="260" y2="18" stroke="var(--chart-grid)" strokeWidth="1" />
              <line x1="0" y1="42" x2="260" y2="42" stroke="var(--chart-grid)" strokeWidth="1" />
              <line x1="0" y1="66" x2="260" y2="66" stroke="var(--chart-grid)" strokeWidth="1" />

              <path d={chart.areaPath} fill="var(--chart-area)" />
              <path d={chart.path} fill="none" stroke="var(--chart-line)" strokeWidth="1.8" />

              {hoverPoint && (
                <>
                  <line
                    x1={hoverPoint.x}
                    y1="0"
                    x2={hoverPoint.x}
                    y2="76"
                    stroke="var(--chart-hover)"
                    strokeWidth="1"
                    strokeDasharray="2 2"
                  />
                  <circle
                    cx={hoverPoint.x}
                    cy={hoverPoint.y}
                    r="3"
                    fill="var(--chart-line)"
                    stroke="var(--bg-surface-solid)"
                    strokeWidth="1.2"
                  />
                </>
              )}
              {activePoint && (
                <>
                  <line
                    x1={activePoint.x}
                    y1="0"
                    x2={activePoint.x}
                    y2="76"
                    stroke="var(--accent-primary)"
                    strokeWidth="1.35"
                  />
                  <circle
                    cx={activePoint.x}
                    cy={activePoint.y}
                    r="3.8"
                    fill="var(--accent-primary)"
                    stroke="var(--bg-surface-solid)"
                    strokeWidth="1.5"
                  />
                </>
              )}
            </svg>
            <div className="trend-hint">
              <span>点击曲线可直跳日期</span>
              <span className="mono">
                {snapshots[0]?.date.slice(0, 4)} ~ {snapshots[snapshots.length - 1]?.date.slice(0, 4)}
              </span>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
