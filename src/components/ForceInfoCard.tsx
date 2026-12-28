import { X } from 'lucide-react';
import type { ForceSymbolType, ForceUnit } from '../types';

interface ForceInfoCardProps {
  unit: ForceUnit;
  onClose: () => void;
}

export function renderNatoSymbolSvg(side: ForceUnit['side'], symbolType: ForceSymbolType): string {
  const strokeVar = side === 'RU' ? 'var(--force-ru)' : 'var(--force-ua)';
  const bgVar = side === 'RU' ? 'var(--force-ru-bg)' : 'var(--force-ua-bg)';

  let inner = '';
  if (symbolType === 'infantry') {
    inner = `<line x1="2.5" y1="2.5" x2="19.5" y2="11.5" stroke="${strokeVar}" stroke-width="1.35"/><line x1="19.5" y1="2.5" x2="2.5" y2="11.5" stroke="${strokeVar}" stroke-width="1.35"/>`;
  } else if (symbolType === 'armor') {
    inner = `<rect x="5" y="4" width="12" height="6" rx="3" fill="none" stroke="${strokeVar}" stroke-width="1.45"/>`;
  } else if (symbolType === 'mech') {
    inner = `<line x1="2.5" y1="2.5" x2="19.5" y2="11.5" stroke="${strokeVar}" stroke-width="1.25"/><line x1="19.5" y1="2.5" x2="2.5" y2="11.5" stroke="${strokeVar}" stroke-width="1.25"/><rect x="5.5" y="4.2" width="11" height="5.6" rx="2.8" fill="none" stroke="${strokeVar}" stroke-width="1.35"/>`;
  } else if (symbolType === 'airborne') {
    inner = `<line x1="2.5" y1="2.5" x2="19.5" y2="11.5" stroke="${strokeVar}" stroke-width="1.2"/><line x1="19.5" y1="2.5" x2="2.5" y2="11.5" stroke="${strokeVar}" stroke-width="1.2"/><path d="M5 10.5 Q8 7.5 11 10.5 Q14 7.5 17 10.5" fill="none" stroke="${strokeVar}" stroke-width="1.35"/>`;
  } else {
    inner = `<polygon points="11,3 17,7 11,11 5,7" fill="none" stroke="${strokeVar}" stroke-width="1.4"/>`;
  }

  return `<svg width="22" height="14" viewBox="0 0 22 14" aria-hidden="true"><rect x="1" y="1" width="20" height="12" rx="1.5" fill="${bgVar}" stroke="${strokeVar}" stroke-width="1.6"/>${inner}</svg>`;
}

export function ForceInfoCard({ unit, onClose }: ForceInfoCardProps) {
  const isRu = unit.side === 'RU';

  return (
    <section
      className={`force-info-card ${isRu ? 'is-ru' : 'is-ua'}`}
      aria-label={`兵力态势卡：${unit.nameZh}`}
      data-testid="force-info-card"
    >
      <div className="force-info-head">
        <div className="force-info-identity">
          <span
            className="force-info-emblem"
            dangerouslySetInnerHTML={{ __html: renderNatoSymbolSvg(unit.side, unit.symbolType) }}
          />
          <div className="force-info-titles">
            <span className={`force-side-tag ${isRu ? 'is-ru' : 'is-ua'}`}>
              {isRu ? '俄军作战集群' : '乌军作战集群'}
            </span>
            <h3 className="force-info-name">{unit.nameZh}</h3>
            <p className="force-info-en">{unit.nameEn}</p>
          </div>
        </div>

        <button
          type="button"
          className="tool-btn tool-btn-icon"
          onClick={onClose}
          aria-label="关闭兵力态势卡"
          data-testid="btn-close-force-card"
        >
          <X size={15} />
        </button>
      </div>

      <dl className="force-info-meta">
        <div className="force-info-row">
          <dt>适用阶段</dt>
          <dd className="mono">{unit.periodZh}</dd>
        </div>
        <div className="force-info-row">
          <dt>负责战区</dt>
          <dd>{unit.sectorZh}</dd>
        </div>
      </dl>

      <div className="force-info-mission">
        <h4 className="dossier-section-title">当期主要任务与兵力特征</h4>
        <p className="force-info-text">{unit.missionZh}</p>
      </div>

      <p className="force-info-note">
        注：作战集群部署为基于公开 OSINT 资料整理的阶段态势示意。
      </p>
    </section>
  );
}
