import { ArrowLeft, Calendar, Crosshair, ExternalLink, ShieldAlert, X } from 'lucide-react';
import { WAR_PHASES } from '../data/phases';
import type { BattleCategory, BattleEvent } from '../types';

const CATEGORY_META: Record<BattleCategory, string> = {
  ground: '地面战役',
  raid: '重大突袭',
  milestone: '关键节点',
};

interface BattleDrawerProps {
  events: BattleEvent[];
  selectedEvent: BattleEvent | null;
  categoryFilter: BattleCategory | 'all';
  currentDate: string;
  onFilterChange: (cat: BattleCategory | 'all') => void;
  onSelectEvent: (event: BattleEvent | null) => void;
  onJumpToEventDate: (event: BattleEvent) => void;
  onFlyToEvent: (event: BattleEvent) => void;
  onClose: () => void;
}

export function BattleDrawer({
  events,
  selectedEvent,
  categoryFilter,
  currentDate,
  onFilterChange,
  onSelectEvent,
  onJumpToEventDate,
  onFlyToEvent,
  onClose,
}: BattleDrawerProps) {
  const filtered =
    categoryFilter === 'all'
      ? events
      : events.filter((ev) => ev.category === categoryFilter);

  const selectedPhase = selectedEvent
    ? WAR_PHASES.find((p) => p.id === selectedEvent.phaseId)
    : null;

  return (
    <aside
      className="battle-drawer hud-panel"
      aria-label="重大战役与关键节点档案"
      data-testid="battle-drawer"
    >
      <div className="dock-header">
        <h2 className="dock-header-title">
          <ShieldAlert size={15} />
          <span>重大战役档案（{filtered.length}）</span>
        </h2>
        <button
          type="button"
          className="tool-btn tool-btn-icon"
          onClick={onClose}
          aria-label="关闭战役档案面板"
          data-testid="btn-close-battles"
        >
          <X size={15} />
        </button>
      </div>

      {!selectedEvent ? (
        <>
          <div className="drawer-filters" role="tablist" aria-label="战役类型筛选">
            {(['all', 'ground', 'raid', 'milestone'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={categoryFilter === cat}
                className={`filter-pill ${categoryFilter === cat ? 'is-active' : ''}`}
                onClick={() => onFilterChange(cat)}
                data-testid={`battle-filter-${cat}`}
              >
                {cat === 'all' ? `全部 (${events.length})` : CATEGORY_META[cat]}
              </button>
            ))}
          </div>

          <div className="battle-list">
            {filtered.map((ev) => {
              const happened = ev.date <= currentDate;
              return (
                <button
                  key={ev.id}
                  type="button"
                  className="battle-row"
                  style={{ opacity: happened ? 1 : 0.68 }}
                  onClick={() => {
                    onSelectEvent(ev);
                    onFlyToEvent(ev);
                  }}
                  data-testid={`battle-item-${ev.id}`}
                >
                  <div className="battle-row-top">
                    <span className="battle-row-date mono">
                      {ev.date}
                      {ev.endDate && ev.endDate !== ev.date ? ` ~ ${ev.endDate}` : ''}
                    </span>
                    <span className="battle-cat-tag">{CATEGORY_META[ev.category]}</span>
                  </div>
                  <div className="battle-row-name">{ev.nameZh}</div>
                  <div className="battle-row-en">{ev.nameEn}</div>
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <div className="dossier-view" data-testid="battle-dossier">
          <button
            type="button"
            className="dossier-back"
            onClick={() => onSelectEvent(null)}
            data-testid="btn-dossier-back"
          >
            <ArrowLeft size={14} />
            <span>返回战役列表</span>
          </button>

          <div>
            <h3 className="dossier-title">{selectedEvent.nameZh}</h3>
            <p className="dossier-subtitle">{selectedEvent.nameEn}</p>
          </div>

          <div className="dossier-meta-strip">
            <span className="meta-chip mono">
              {selectedEvent.date}
              {selectedEvent.endDate && selectedEvent.endDate !== selectedEvent.date
                ? ` ~ ${selectedEvent.endDate}`
                : ''}
            </span>
            <span className="meta-chip">{CATEGORY_META[selectedEvent.category]}</span>
            {selectedPhase && <span className="meta-chip">{selectedPhase.shortZh}</span>}
          </div>

          <div className="dossier-actions">
            <button
              type="button"
              className="primary-btn"
              onClick={() => onJumpToEventDate(selectedEvent)}
              data-testid="btn-dossier-jump-date"
            >
              <Calendar size={14} />
              <span>切换至该日战线</span>
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={() => onFlyToEvent(selectedEvent)}
            >
              <Crosshair size={14} />
              <span>重新定位</span>
            </button>
          </div>

          <div>
            <h4 className="dossier-section-title">战役经过</h4>
            <p className="dossier-text">{selectedEvent.summaryZh}</p>
          </div>

          <div>
            <h4 className="dossier-section-title">战局意义</h4>
            <p className="dossier-text">{selectedEvent.significanceZh}</p>
          </div>

          <div>
            <h4 className="dossier-section-title">坐标位置</h4>
            <p className="dossier-text mono">
              {selectedEvent.coords[1].toFixed(4)}° N, {selectedEvent.coords[0].toFixed(4)}° E
            </p>
          </div>

          <div>
            <h4 className="dossier-section-title">公开信源参考</h4>
            <div className="source-list">
              {selectedEvent.sources.map((src) => (
                <a
                  key={src.url}
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="source-link"
                >
                  <span>{src.label}</span>
                  <ExternalLink size={13} />
                </a>
              ))}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
