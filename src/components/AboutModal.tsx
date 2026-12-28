import { ExternalLink, X } from 'lucide-react';
import { BATTLE_EVENTS } from '../data/battles';
import type { DataManifest } from '../types';

interface AboutModalProps {
  manifest: DataManifest;
  onClose: () => void;
}

export function AboutModal({ manifest, onClose }: AboutModalProps) {
  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-modal-title"
      data-testid="about-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card">
        <div className="modal-head">
          <h2 id="about-modal-title" className="modal-title">
            关于数据源、计算口径与离线追更
          </h2>
          <button
            type="button"
            className="tool-btn tool-btn-icon"
            onClick={onClose}
            aria-label="关闭弹窗"
            data-testid="btn-close-about"
          >
            <X size={16} />
          </button>
        </div>

        <div className="stat-meta-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
          <div className="stat-cell">
            <div className="stat-cell-label">时间覆盖跨度</div>
            <div className="stat-cell-value mono">
              {manifest.dateRange.start} ~ {manifest.dateRange.end}
            </div>
          </div>
          <div className="stat-cell">
            <div className="stat-cell-label">离线历史快照总数</div>
            <div className="stat-cell-value mono">{manifest.snapshotCount} 帧（按周+节点）</div>
          </div>
          <div className="stat-cell">
            <div className="stat-cell-label">精编重大战役档案</div>
            <div className="stat-cell-value mono">{BATTLE_EVENTS.length} 个核心节点</div>
          </div>
        </div>

        <div>
          <h3 className="dossier-section-title">公开 OSINT 与基础地理数据源</h3>
          <table className="source-table">
            <thead>
              <tr>
                <th>数据源</th>
                <th>覆盖范围</th>
                <th>用途说明</th>
              </tr>
            </thead>
            <tbody>
              {manifest.sources.map((s) => (
                <tr key={s.name}>
                  <td>
                    <a
                      href={s.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: 'var(--accent-primary)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    >
                      <span>{s.name}</span>
                      <ExternalLink size={11} />
                    </a>
                  </td>
                  <td className="mono">{s.coverage}</td>
                  <td>{s.role}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div>
          <h3 className="dossier-section-title">面积计算口径</h3>
          <p className="dossier-text">{manifest.methodology}</p>
        </div>

        <div>
          <h3 className="dossier-section-title">一键手动追更命令</h3>
          <div className="code-block">npm run sync:data</div>
          <p style={{ margin: '6px 0 0', fontSize: 'var(--text-xs)', color: 'var(--ink-muted)' }}>
            脚本位置：scripts/sync-frontline.mjs（内置 20s 请求超时、有限重试、本地缓存与 GeoJSON 完整性校验，拉新后自动重算 Turf.js 面积与年度分片包）。
          </p>
        </div>

        <div className="disclaimer-box">
          <strong>中立免责声明：</strong>
          {manifest.disclaimer}
        </div>
      </div>
    </div>
  );
}
