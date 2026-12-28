import { Columns2, Layers, X } from 'lucide-react';
import { formatNumber, formatSignedKm2 } from '../lib/geoUtils';
import type { CompareDiffResult, SnapshotMeta } from '../types';

export type CompareViewMode = 'swipe' | 'diff';

interface CompareBarProps {
  snapshots: SnapshotMeta[];
  dateA: string;
  dateB: string;
  mode: CompareViewMode;
  diffResult: CompareDiffResult | null;
  computing: boolean;
  onDateAChange: (date: string) => void;
  onDateBChange: (date: string) => void;
  onModeChange: (mode: CompareViewMode) => void;
  onClose: () => void;
}

const COMPARE_PRESETS = [
  { label: '基辅撤军 vs 赫尔松收复', a: '2022-04-03', b: '2022-11-11' },
  { label: '2023夏反攻前后', a: '2023-06-06', b: '2023-11-15' },
  { label: '阿夫迪夫卡前 vs 最新', a: '2024-02-01', b: 'LATEST' },
];

export function CompareBar({
  snapshots,
  dateA,
  dateB,
  mode,
  diffResult,
  computing,
  onDateAChange,
  onDateBChange,
  onModeChange,
  onClose,
}: CompareBarProps) {
  const findNearest = (target: string) => {
    if (target === 'LATEST') return snapshots[snapshots.length - 1]?.date ?? dateB;
    let best = snapshots[0]?.date ?? target;
    let bestDiff = Infinity;
    const tMs = Date.parse(target);
    for (const s of snapshots) {
      const d = Math.abs(Date.parse(s.date) - tMs);
      if (d < bestDiff) {
        bestDiff = d;
        best = s.date;
      }
    }
    return best;
  };

  return (
    <section
      className="compare-panel hud-panel"
      aria-label="双时间点战线对比"
      data-testid="compare-panel"
    >
      <div className="compare-row">
        <div className="compare-select-group">
          <label className="stat-cell-label" htmlFor="compare-date-a">
            日期 A
          </label>
          <select
            id="compare-date-a"
            className="compare-select mono"
            value={dateA}
            onChange={(e) => onDateAChange(e.target.value)}
            data-testid="compare-select-a"
          >
            {snapshots.map((s) => (
              <option key={s.date} value={s.date}>
                {s.date} ({s.stats.pctOfUkraine.toFixed(1)}%)
              </option>
            ))}
          </select>

          <span style={{ color: 'var(--ink-muted)' }}>对比</span>

          <label className="stat-cell-label" htmlFor="compare-date-b">
            日期 B
          </label>
          <select
            id="compare-date-b"
            className="compare-select mono"
            value={dateB}
            onChange={(e) => onDateBChange(e.target.value)}
            data-testid="compare-select-b"
          >
            {snapshots.map((s) => (
              <option key={s.date} value={s.date}>
                {s.date} ({s.stats.pctOfUkraine.toFixed(1)}%)
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div className="segmented" role="group" aria-label="对比显示模式">
            <button
              type="button"
              className={`segmented-btn ${mode === 'swipe' ? 'is-active' : ''}`}
              onClick={() => onModeChange('swipe')}
              data-testid="compare-mode-swipe"
            >
              <Columns2 size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
              左右卷帘
            </button>
            <button
              type="button"
              className={`segmented-btn ${mode === 'diff' ? 'is-active' : ''}`}
              onClick={() => onModeChange('diff')}
              data-testid="compare-mode-diff"
            >
              <Layers size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
              净变化高亮
            </button>
          </div>

          <button
            type="button"
            className="tool-btn tool-btn-icon"
            onClick={onClose}
            aria-label="退出对比模式"
            title="退出对比模式"
            data-testid="btn-close-compare"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="compare-diff-summary">
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          {computing ? (
            <span style={{ color: 'var(--ink-muted)' }}>正在以 Turf.js 计算多边形差集...</span>
          ) : diffResult ? (
            <>
              <span className="legend-item">
                <span className="legend-swatch" style={{ backgroundColor: 'var(--diff-ru-gain)' }} />
                <span>俄新增占领</span>
                <strong className="mono stat-delta-pos" data-testid="diff-ru-gain">
                  +{formatNumber(diffResult.ruGainKm2)} km²
                </strong>
              </span>
              <span className="legend-item">
                <span className="legend-swatch" style={{ backgroundColor: 'var(--diff-ua-gain)' }} />
                <span>乌收复区域</span>
                <strong className="mono stat-delta-neg" data-testid="diff-ua-gain">
                  +{formatNumber(diffResult.uaGainKm2)} km²
                </strong>
              </span>
              <span className="legend-item">
                <span>俄控净变化</span>
                <strong className="mono" data-testid="diff-net-change">
                  {formatSignedKm2(diffResult.netRuChangeKm2)}
                </strong>
              </span>
            </>
          ) : null}
        </div>

        <div className="compare-presets">
          {COMPARE_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              className="preset-chip"
              onClick={() => {
                onDateAChange(findNearest(p.a));
                onDateBChange(findNearest(p.b));
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
