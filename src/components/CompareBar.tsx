import { Crosshair, X } from 'lucide-react';
import { formatNumber, formatSignedKm2 } from '../lib/geoUtils';
import type { CompareDiffResult, CompareDisplayMode, SnapshotMeta } from '../types';

interface CompareBarProps {
  snapshots: SnapshotMeta[];
  dateA: string;
  dateB: string;
  displayMode: CompareDisplayMode;
  diffResult: CompareDiffResult | null;
  computing: boolean;
  onDateAChange: (date: string) => void;
  onDateBChange: (date: string) => void;
  onDisplayModeChange: (mode: CompareDisplayMode) => void;
  onFocusMaxChange: () => void;
  onClose: () => void;
}

export function CompareBar({
  snapshots,
  dateA,
  dateB,
  displayMode,
  diffResult,
  computing,
  onDateAChange,
  onDateBChange,
  onDisplayModeChange,
  onFocusMaxChange,
  onClose,
}: CompareBarProps) {
  const hasKursk = Boolean(
    diffResult && (diffResult.crossBorderAKm2 > 0 || diffResult.crossBorderBKm2 > 0)
  );

  return (
    <section className="compare-bar hud-surface" aria-label="零重叠双时间点净变化对比" data-testid="compare-bar">
      <div className="compare-top-row">
        <div className="compare-dates">
          <label className="compare-select-label">
            <span>日期 A</span>
            <select
              className="compact-select mono"
              value={dateA}
              onChange={(e) => onDateAChange(e.target.value)}
              data-testid="compare-select-a"
            >
              {snapshots.map((s) => (
                <option key={s.date} value={s.date}>
                  {s.date}
                </option>
              ))}
            </select>
          </label>
          <span className="compare-vs">至</span>
          <label className="compare-select-label">
            <span>日期 B</span>
            <select
              className="compact-select mono"
              value={dateB}
              onChange={(e) => onDateBChange(e.target.value)}
              data-testid="compare-select-b"
            >
              {snapshots.map((s) => (
                <option key={s.date} value={s.date}>
                  {s.date}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="compare-mode-group" role="tablist" aria-label="对比显示切换">
          <button
            type="button"
            role="tab"
            aria-selected={displayMode === 'diff'}
            className={`seg-btn ${displayMode === 'diff' ? 'is-active' : ''}`}
            onClick={() => onDisplayModeChange('diff')}
            data-testid="compare-mode-diff"
          >
            净变化
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={displayMode === 'dateA'}
            className={`seg-btn ${displayMode === 'dateA' ? 'is-active' : ''}`}
            onClick={() => onDisplayModeChange('dateA')}
            data-testid="compare-mode-dateA"
          >
            看日期 A
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={displayMode === 'dateB'}
            className={`seg-btn ${displayMode === 'dateB' ? 'is-active' : ''}`}
            onClick={() => onDisplayModeChange('dateB')}
            data-testid="compare-mode-dateB"
          >
            看日期 B
          </button>
        </div>

        <button
          type="button"
          className="hud-btn"
          disabled={!diffResult?.maxChangeBbox}
          onClick={onFocusMaxChange}
          data-testid="btn-focus-max-change"
        >
          <Crosshair size={14} />
          <span>聚焦最大变化区</span>
        </button>

        <button
          type="button"
          className="hud-btn hud-btn-icon"
          onClick={onClose}
          aria-label="退出双日对比"
          data-testid="btn-close-compare"
        >
          <X size={15} />
        </button>
      </div>

      <div className="compare-metrics-row" data-testid="compare-metrics">
        {computing ? (
          <span className="compare-computing">正在计算 Turf.js 净变化差集…</span>
        ) : diffResult ? (
          <>
            <span className="compare-metric-item">
              <span className="swatch-sq is-ru-gain" aria-hidden="true" />
              <span>俄方期间新占</span>
              <strong className="mono is-ru" data-testid="diff-ru-gain-km2">
                +{formatNumber(diffResult.ruGainKm2)} km²
              </strong>
            </span>
            <span className="compare-metric-item">
              <span className="swatch-sq is-ua-gain" aria-hidden="true" />
              <span>乌方期间新收复/推进</span>
              <strong className="mono is-ua" data-testid="diff-ua-gain-km2">
                +{formatNumber(diffResult.uaGainKm2)} km²
              </strong>
            </span>
            <span className="compare-metric-item">
              <span>乌本土俄控净变</span>
              <strong className="mono">{formatSignedKm2(diffResult.netRuChangeKm2)}</strong>
            </span>
            {hasKursk && (
              <span className="compare-metric-item is-kursk" data-testid="diff-kursk-metric">
                <span>库尔斯克跨境区</span>
                <strong className="mono is-ua">
                  {formatNumber(diffResult.crossBorderAKm2)} → {formatNumber(diffResult.crossBorderBKm2)} km² (
                  {formatSignedKm2(diffResult.crossBorderDeltaKm2)})
                </strong>
              </span>
            )}
          </>
        ) : null}
      </div>
    </section>
  );
}
