import { ChevronDown, ChevronUp, MapPinned } from 'lucide-react';

interface LegendCardProps {
  expanded: boolean;
  onToggleExpand: () => void;
}

export function LegendCard({ expanded, onToggleExpand }: LegendCardProps) {
  return (
    <aside
      className={`legend-card ${expanded ? 'is-expanded' : 'is-collapsed'}`}
      aria-label="态势图例"
      data-testid="legend-card"
    >
      <div className="legend-card-header">
        <span className="legend-card-title">
          <MapPinned size={14} aria-hidden="true" />
          <span>图例</span>
        </span>
        <button
          type="button"
          className="tool-btn tool-btn-icon legend-toggle-btn"
          onClick={onToggleExpand}
          aria-expanded={expanded}
          aria-label={expanded ? '收起图例卡' : '展开图例卡'}
          title={expanded ? '收起图例' : '展开图例'}
          data-testid="btn-toggle-legend"
        >
          {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
      </div>

      {expanded && (
        <div className="legend-card-body">
          <div className="legend-group" role="list" aria-label="控制态势图例">
            <div className="legend-row" role="listitem">
              <span className="legend-poly-swatch is-occupied" aria-hidden="true" />
              <span className="legend-row-label">2022 后俄占区</span>
            </div>
            <div className="legend-row" role="listitem">
              <span className="legend-poly-swatch is-pre2022" aria-hidden="true" />
              <span className="legend-row-label">2014 战前既控区</span>
            </div>
            <div className="legend-row" role="listitem">
              <span className="legend-poly-swatch is-contested" aria-hidden="true" />
              <span className="legend-row-label">争议 / 交火灰区</span>
            </div>
            <div className="legend-row" role="listitem">
              <span className="legend-poly-swatch is-ua-cobalt" aria-hidden="true" />
              <span className="legend-row-label">乌收复 / 跨境反攻区</span>
            </div>
          </div>

          <div className="legend-divider" />

          <div className="legend-group" role="list" aria-label="兵力布置与推进方向图例">
            <div className="legend-row" role="listitem">
              <svg
                className="legend-symbol-svg"
                width="22"
                height="14"
                viewBox="0 0 22 14"
                aria-hidden="true"
              >
                <rect
                  x="1"
                  y="1.5"
                  width="20"
                  height="11"
                  rx="1.5"
                  fill="var(--force-ru-bg)"
                  stroke="var(--force-ru)"
                  strokeWidth="1.6"
                />
                <line x1="2.5" y1="3" x2="19.5" y2="11" stroke="var(--force-ru)" strokeWidth="1.3" />
                <line x1="19.5" y1="3" x2="2.5" y2="11" stroke="var(--force-ru)" strokeWidth="1.3" />
              </svg>
              <span className="legend-row-label">俄军作战集群</span>
            </div>

            <div className="legend-row" role="listitem">
              <svg
                className="legend-symbol-svg"
                width="22"
                height="14"
                viewBox="0 0 22 14"
                aria-hidden="true"
              >
                <rect
                  x="1"
                  y="1.5"
                  width="20"
                  height="11"
                  rx="1.5"
                  fill="var(--force-ua-bg)"
                  stroke="var(--force-ua)"
                  strokeWidth="1.6"
                />
                <line x1="2.5" y1="3" x2="19.5" y2="11" stroke="var(--force-ua)" strokeWidth="1.3" />
                <line x1="19.5" y1="3" x2="2.5" y2="11" stroke="var(--force-ua)" strokeWidth="1.3" />
              </svg>
              <span className="legend-row-label">乌军作战集群</span>
            </div>

            <div className="legend-row" role="listitem">
              <svg
                className="legend-symbol-svg"
                width="22"
                height="14"
                viewBox="0 0 22 14"
                aria-hidden="true"
              >
                <line
                  x1="1"
                  y1="7"
                  x2="15"
                  y2="7"
                  stroke="var(--force-ru)"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                />
                <polygon points="21,7 13.5,3 15.2,7 13.5,11" fill="var(--force-ru)" />
              </svg>
              <span className="legend-row-label">俄军主攻推进</span>
            </div>

            <div className="legend-row" role="listitem">
              <svg
                className="legend-symbol-svg"
                width="22"
                height="14"
                viewBox="0 0 22 14"
                aria-hidden="true"
              >
                <line
                  x1="1"
                  y1="7"
                  x2="15"
                  y2="7"
                  stroke="var(--force-ua)"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                />
                <polygon points="21,7 13.5,3 15.2,7 13.5,11" fill="var(--force-ua)" />
              </svg>
              <span className="legend-row-label">乌军反攻突袭</span>
            </div>

            <div className="legend-row" role="listitem">
              <svg
                className="legend-symbol-svg"
                width="22"
                height="14"
                viewBox="0 0 22 14"
                aria-hidden="true"
              >
                <line
                  x1="1"
                  y1="7"
                  x2="15"
                  y2="7"
                  stroke="var(--arrow-withdrawal)"
                  strokeWidth="2.1"
                  strokeDasharray="3.5 2.2"
                />
                <polygon points="21,7 14,3.5 15.4,7 14,10.5" fill="var(--arrow-withdrawal)" />
              </svg>
              <span className="legend-row-label">战略撤离 / 牵制</span>
            </div>
          </div>

          <p className="legend-footnote">
            作战集群与攻防轴线为基于公开 OSINT 资料整理的阶段态势示意
          </p>
        </div>
      )}
    </aside>
  );
}
