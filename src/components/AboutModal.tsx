import { ExternalLink, X } from 'lucide-react';
import { BATTLE_EVENTS } from '../data/battles';
import { WAR_PHASES } from '../data/phases';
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
            关于数据源、兵力态势口径与离线追更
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

        <dl className="metric-ledger">
          <div className="metric-ledger-item">
            <dt className="stat-cell-label">时间覆盖跨度</dt>
            <dd className="stat-cell-value mono">
              {manifest.dateRange.start} ~ {manifest.dateRange.end}
            </dd>
          </div>
          <div className="metric-ledger-item">
            <dt className="stat-cell-label">离线历史快照 / 阶段</dt>
            <dd className="stat-cell-value mono">
              {manifest.snapshotCount} 帧 · {WAR_PHASES.length} 大阶段
            </dd>
          </div>
          <div className="metric-ledger-item">
            <dt className="stat-cell-label">精编重大战役档案</dt>
            <dd className="stat-cell-value mono">{BATTLE_EVENTS.length} 个核心节点</dd>
          </div>
        </dl>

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
                      style={{
                        color: 'var(--accent-primary)',
                        textDecoration: 'none',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      <span>{s.name}</span>
                      <ExternalLink size={11} />
                    </a>
                  </td>
                  <td className="mono">{s.coverage}</td>
                  <td>{s.role}</td>
                </tr>
              ))}
              <tr>
                <td>Esri World Topo Map</td>
                <td className="mono">在线默认详图</td>
                <td>高细节浅色地形、森林绿地、村庄与公路底图（断网自动回退本地矢量）</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div>
          <h3 className="dossier-section-title">作战集群与攻防轴线口径</h3>
          <p className="dossier-text">
            地图中展示的 7 阶段俄乌主要作战集群（如俄军北部/西部/中部/南部/东部/第聂伯集群，乌军霍尔季察/塔夫里亚/北方防区/库尔斯克突击集群）与弧形推进/撤离方向箭头，均为基于公开 OSINT 资料（ISW、DeepStateMap 与公开战史评估）整理的阶段态势示意，用于直观辅助复盘各阶段战略重心与攻防轴线，不构成实时精确部队坐标。
          </p>
        </div>

        <div>
          <h3 className="dossier-section-title">面积计算口径</h3>
          <p className="dossier-text">{manifest.methodology}</p>
        </div>

        <div>
          <h3 className="dossier-section-title">双轨战线追更（页面一键 + 每日自动）</h3>
          <div className="code-block">npm run sync:data &amp;&amp; npm run sync:daily</div>
          <p style={{ margin: '6px 0 0', fontSize: 'var(--text-xs)', color: 'var(--ink-muted)' }}>
            通过桌面快捷方式或 start.bat 启动时，点击顶栏「追更」按钮即可免重启热重载最新历史战线；也可运行 scripts/daily-auto-sync.mjs（支持 --check-remote 预检与 --no-push 本地验证）执行幂等每日自动追更。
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
