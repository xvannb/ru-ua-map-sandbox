import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Columns2,
  Compass,
  Info,
  Layers,
  Map as MapIcon,
  RefreshCw,
  Ruler,
  Search,
  ShieldAlert,
  WifiOff,
  X,
} from 'lucide-react';
import { searchPlaces } from '../lib/geoUtils';
import type { BasemapMode, PlaceItem, ReferenceLayerState } from '../types';

interface TopHudProps {
  places: PlaceItem[];
  basemapMode: BasemapMode;
  effectiveOffline: boolean;
  referenceLayers: ReferenceLayerState;
  compareActive: boolean;
  battlesOpen: boolean;
  measureActive: boolean;
  isSyncing: boolean;
  onSelectPlace: (place: PlaceItem) => void;
  onToggleCompare: () => void;
  onToggleBattles: () => void;
  onToggleMeasure: () => void;
  onToggleLayer: (key: keyof ReferenceLayerState) => void;
  onBasemapChange: (mode: BasemapMode) => void;
  onSyncFrontline: () => void;
  onOpenAbout: () => void;
}

const BASEMAP_OPTIONS: { mode: BasemapMode; name: string; desc: string }[] = [
  { mode: 'light', name: '浅色详图', desc: '高细节城镇/绿地/路网' },
  { mode: 'terrain', name: '地形等高', desc: '自然地貌与起伏' },
  { mode: 'satellite', name: '卫星影像', desc: '遥感正射影像' },
  { mode: 'offline', name: '纯离线矢量', desc: '零外网浅色矢量' },
];

const LAYER_OPTIONS: { key: keyof ReferenceLayerState; label: string; color: string }[] = [
  { key: 'forces', label: '兵力布置（俄乌集群）', color: 'var(--force-ru)' },
  { key: 'arrows', label: '推进方向（攻防箭头）', color: 'var(--force-ua)' },
  { key: 'battles', label: '重大战役地图标记', color: 'var(--accent-primary)' },
  { key: 'cityLabels', label: '分级地名与城镇标注', color: 'var(--ink-primary)' },
  { key: 'oblasts', label: '乌克兰州界（27州）', color: 'var(--swatch-oblasts)' },
  { key: 'rivers', label: '战略水系（第聂伯河等）', color: 'var(--swatch-rivers)' },
  { key: 'railways', label: '主要铁路干线', color: 'var(--swatch-railways)' },
  { key: 'fortifications', label: '防御工事参考线', color: 'var(--swatch-fortifications)' },
];

export function TopHud({
  places,
  basemapMode,
  effectiveOffline,
  referenceLayers,
  compareActive,
  battlesOpen,
  measureActive,
  isSyncing,
  onSelectPlace,
  onToggleCompare,
  onToggleBattles,
  onToggleMeasure,
  onToggleLayer,
  onBasemapChange,
  onSyncFrontline,
  onOpenAbout,
}: TopHudProps) {
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [activePopover, setActivePopover] = useState<'layers' | 'basemap' | null>(null);
  const hudRef = useRef<HTMLDivElement | null>(null);

  const searchResults = useMemo(() => searchPlaces(places, query, 8), [places, query]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (!hudRef.current?.contains(e.target as Node)) {
        setSearchOpen(false);
        setActivePopover(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const handleChoosePlace = (place: PlaceItem) => {
    onSelectPlace(place);
    setQuery(`${place.nameZh} · ${place.nameEn}`);
    setSearchOpen(false);
  };

  return (
    <header className="top-hud" ref={hudRef}>
      <div className="hud-group">
        <div className="brand-bar hud-panel">
          <span className="brand-mark" aria-hidden="true">
            <Compass size={15} />
          </span>
          <h1 className="brand-title">俄乌冲突历史态势沙盘</h1>
          <span className="brand-sub mono">2022 ~ 2026 OSINT</span>
        </div>

        <div className="search-box">
          <div className="search-input-wrap">
            <Search size={14} style={{ color: 'var(--ink-muted)', flexShrink: 0 }} />
            <input
              type="text"
              className="search-input"
              value={query}
              placeholder="搜地名：红军城 / 巴赫穆特 / Pokrovsk…"
              aria-label="中英双语与别名地名快搜"
              data-testid="place-search-input"
              onFocus={() => setSearchOpen(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                setSearchOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && searchResults.length > 0) {
                  handleChoosePlace(searchResults[0]);
                } else if (e.key === 'Escape') {
                  setSearchOpen(false);
                }
              }}
            />
            {query && (
              <button
                type="button"
                aria-label="清除搜索"
                onClick={() => {
                  setQuery('');
                  setSearchOpen(false);
                }}
                style={{ color: 'var(--ink-muted)', padding: 2 }}
              >
                <X size={13} />
              </button>
            )}
          </div>

          {searchOpen && (
            <div className="search-dropdown" role="listbox" data-testid="place-search-results">
              {searchResults.length === 0 ? (
                <div style={{ padding: '10px 12px', fontSize: 'var(--text-xs)', color: 'var(--ink-muted)' }}>
                  未找到匹配地名，可尝试“红军城 / 阿特木斯克 / 红利曼 / 奥列霍夫 / Pokrovsk”。
                </div>
              ) : (
                searchResults.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="search-item"
                    role="option"
                    onClick={() => handleChoosePlace(p)}
                    data-testid={`search-result-${p.id}`}
                  >
                    <span className="search-item-main">
                      <span className="search-item-zh">{p.nameZh}</span>
                      <span className="search-item-en">{p.nameEn}</span>
                    </span>
                    <span className="search-item-region">{p.regionZh}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      <div className="hud-group">
        {(effectiveOffline || basemapMode === 'offline') && (
          <div
            className="offline-pill"
            title="当前由本地离线矢量底图提供清晰渲染"
            data-testid="offline-badge"
          >
            <WifiOff size={13} />
            <span>离线矢量底图</span>
          </div>
        )}

        <div className="toolbar-strip hud-panel">
          <button
            type="button"
            className={`tool-btn ${compareActive ? 'is-active' : ''}`}
            onClick={() => {
              setActivePopover(null);
              onToggleCompare();
            }}
            data-testid="btn-toggle-compare"
          >
            <Columns2 size={14} />
            <span>双日对比</span>
          </button>

          <button
            type="button"
            className={`tool-btn ${battlesOpen ? 'is-active' : ''}`}
            onClick={() => {
              setActivePopover(null);
              onToggleBattles();
            }}
            data-testid="btn-toggle-battles"
          >
            <ShieldAlert size={14} />
            <span>战役档案</span>
          </button>

          <button
            type="button"
            className={`tool-btn ${measureActive ? 'is-active' : ''}`}
            onClick={() => {
              setActivePopover(null);
              onToggleMeasure();
            }}
            data-testid="btn-toggle-measure"
          >
            <Ruler size={14} />
            <span>测距</span>
          </button>

          <div className="popover-anchor">
            <button
              type="button"
              className={`tool-btn ${activePopover === 'layers' ? 'is-active' : ''}`}
              onClick={() => setActivePopover(activePopover === 'layers' ? null : 'layers')}
              data-testid="btn-layers-menu"
            >
              <Layers size={14} />
              <span>图层</span>
            </button>
            {activePopover === 'layers' && (
              <div className="popover-card" data-testid="layers-popover">
                <h3 className="popover-title">态势与参考图层开关</h3>
                <div className="layer-toggle-list">
                  {LAYER_OPTIONS.map((opt) => (
                    <label key={opt.key} className="layer-toggle-row">
                      <span className="layer-toggle-label">
                        <span className="layer-swatch" style={{ backgroundColor: opt.color }} />
                        <span>{opt.label}</span>
                      </span>
                      <input
                        type="checkbox"
                        checked={referenceLayers[opt.key]}
                        onChange={() => onToggleLayer(opt.key)}
                        data-testid={`layer-toggle-${opt.key}`}
                      />
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="popover-anchor">
            <button
              type="button"
              className={`tool-btn ${activePopover === 'basemap' ? 'is-active' : ''}`}
              onClick={() => setActivePopover(activePopover === 'basemap' ? null : 'basemap')}
              data-testid="btn-basemap-menu"
            >
              <MapIcon size={14} />
              <span>底图</span>
            </button>
            {activePopover === 'basemap' && (
              <div className="popover-card" data-testid="basemap-popover">
                <h3 className="popover-title">底图模式切换</h3>
                <div className="basemap-grid">
                  {BASEMAP_OPTIONS.map((opt) => (
                    <button
                      key={opt.mode}
                      type="button"
                      className={`basemap-option ${basemapMode === opt.mode ? 'is-active' : ''}`}
                      onClick={() => {
                        onBasemapChange(opt.mode);
                        setActivePopover(null);
                      }}
                      data-testid={`basemap-opt-${opt.mode}`}
                    >
                      <span className="basemap-option-name">{opt.name}</span>
                      <span className="basemap-option-desc">{opt.desc}</span>
                    </button>
                  ))}
                </div>
                <p style={{ margin: '10px 0 0', fontSize: 'var(--text-xs)', color: 'var(--ink-muted)' }}>
                  默认采用无水印 Esri World Topo 浅色详图；断网时自动无缝回退至本地离线矢量底图。
                </p>
              </div>
            )}
          </div>

          <button
            type="button"
            className={`tool-btn ${isSyncing ? 'is-active' : ''}`}
            onClick={() => {
              setActivePopover(null);
              onSyncFrontline();
            }}
            disabled={isSyncing}
            aria-busy={isSyncing}
            title={isSyncing ? '正在同步最新历史战线…' : '一键追更最新历史战线'}
            aria-label={isSyncing ? '正在同步最新历史战线' : '一键追更最新历史战线'}
            data-testid="btn-sync-frontline"
          >
            <RefreshCw
              size={14}
              className={isSyncing ? 'sync-icon-spin' : ''}
              aria-hidden="true"
            />
            <span>追更</span>
          </button>

          <button
            type="button"
            className="tool-btn tool-btn-icon"
            onClick={() => {
              setActivePopover(null);
              onOpenAbout();
            }}
            title="关于数据源与口径说明"
            aria-label="关于数据源与口径说明"
            data-testid="btn-open-about"
          >
            <Info size={15} />
          </button>
        </div>
      </div>
    </header>
  );
}
