import { ExternalLink, X } from 'lucide-react';
import { CAMPAIGNS } from '../data/campaigns';
import { WAR_PHASES } from '../data/phases';
import type { DataManifest } from '../types';

interface AboutModalProps {
  manifest: DataManifest;
  onClose: () => void;
}

export function AboutModal({ manifest, onClose }: AboutModalProps) {
  const tac = manifest.tacticalSummary;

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
            关于数据源、双源兵力口径与自动同步（v2.0）
          </h2>
          <button
            type="button"
            className="hud-btn hud-btn-icon"
            onClick={onClose}
            aria-label="关闭弹窗"
            data-testid="btn-close-about"
          >
            <X size={16} />
          </button>
        </div>

        <dl className="metric-ledger">
          <div className="metric-ledger-item">
            <dt className="ledger-label">时间覆盖跨度</dt>
            <dd className="ledger-value mono">
              {manifest.dateRange.start} ~ {manifest.dateRange.end}
            </dd>
          </div>
          <div className="metric-ledger-item">
            <dt className="ledger-label">历史快照与阶段</dt>
            <dd className="ledger-value mono">
              {manifest.snapshotCount} 帧 / {WAR_PHASES.length} 阶段
            </dd>
          </div>
          <div className="metric-ledger-item">
            <dt className="ledger-label">深度战役档案</dt>
            <dd className="ledger-value mono">{CAMPAIGNS.length} 场决定性战役</dd>
          </div>
          {tac && (
            <div className="metric-ledger-item">
              <dt className="ledger-label">逐帧战术资产</dt>
              <dd className="ledger-value mono">
                {tac.totalRuEnemyUnits.toLocaleString()} 俄军点位 / {tac.totalAttackArrows.toLocaleString()} 箭头 / {tac.owlSnapshotCount} 期 Owl 乌军
              </dd>
            </div>
          )}
        </dl>

        <div>
          <h3 className="section-title">公开 OSINT 与基础地理数据源</h3>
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
                      className="source-link"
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
          <h3 className="section-title">俄乌双源兵力口径与时间对齐误差说明</h3>
          <p className="body-copy">
            地图采用 NATO APP-6 标准军标（milsymbol）在 GPU 图层分级渲染两套公开 OSINT 来源：俄军部队番号、集团军/军级司令部、军用机场及 16 方位进攻方向箭头来自 DeepStateMap 逐帧公开数据；乌军旅/团级防区点位来自开源 Project Owl（owlmaps/UAControlMapBackups）历史归档并按最近可用日期对齐（跨源存在约数日至两周时间对齐误差，2022-12 之前 Project Owl 无归档故不显示乌军点位）。
          </p>
        </div>

        <div>
          <h3 className="section-title">面积计算与零重叠对比口径</h3>
          <p className="body-copy">{manifest.methodology}</p>
        </div>

        <div>
          <h3 className="section-title">双轨零交互自动追更与本地瓦片缓存</h3>
          <p className="body-copy">
            GitHub Actions 每日北京时间 09:00 自动同步最新战线与战术资产并提交主干；Windows 桌面快捷方式（start.bat / start.ps1）启动时在工作区干净且联网状态下自动执行非阻塞快进拉取，并内置 /api/tile-cache/ 本地磁盘瓦片缓存代理与 /api/sync-data 页内免重启追更。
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
