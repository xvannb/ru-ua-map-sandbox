import { useEffect, useMemo, useRef, useState } from 'react';
import {
  GitCompareArrows,
  PanelLeft,
  RefreshCw,
  Search,
  WifiOff,
  X,
} from 'lucide-react';
import { searchPlaces } from '../lib/geoUtils';
import type { PlaceItem } from '../types';

interface TopHudProps {
  currentDate: string;
  pctOfUkraine: number;
  places: PlaceItem[];
  effectiveOffline: boolean;
  compareActive: boolean;
  drawerOpen: boolean;
  isSyncing: boolean;
  onToggleDrawer: () => void;
  onOpenOverview: () => void;
  onSelectPlace: (place: PlaceItem) => void;
  onToggleCompare: () => void;
  onSyncFrontline: () => void;
}

export function TopHud({
  currentDate,
  pctOfUkraine,
  places,
  effectiveOffline,
  compareActive,
  drawerOpen,
  isSyncing,
  onToggleDrawer,
  onOpenOverview,
  onSelectPlace,
  onToggleCompare,
  onSyncFrontline,
}: TopHudProps) {
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement | null>(null);

  const searchResults = useMemo(() => searchPlaces(places, query, 8), [places, query]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  return (
    <>
      {/* Top-Left Ultra-Light Status Capsule (Click opens UnifiedDrawer -> Overview) */}
      <button
        type="button"
        className={`status-capsule hud-surface ${drawerOpen ? 'is-active' : ''}`}
        onClick={onOpenOverview}
        title="点击展开态势概览、战史、检视器与图层图例"
        data-testid="status-capsule"
      >
        <PanelLeft size={15} className="capsule-icon" />
        <span className="capsule-date mono" data-testid="capsule-date">
          {currentDate}
        </span>
        <span className="capsule-sep" aria-hidden="true" />
        <span className="capsule-metric" data-testid="capsule-ru-pct">
          俄控 <strong className="mono">{pctOfUkraine.toFixed(1)}%</strong>
        </span>
      </button>

      {/* Top-Right Compact Action Floating Bar (Never full-width -> preserves >= 85% clear map canvas) */}
      <header className="top-actions hud-surface" data-testid="top-hud">
        <div className="search-wrap" ref={searchRef}>
          <Search size={14} className="search-icon" aria-hidden="true" />
          <input
            type="text"
            className="search-input"
            placeholder="搜城镇/红军城/苏贾…"
            value={query}
            onFocus={() => setSearchOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setSearchOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && searchResults.length > 0) {
                onSelectPlace(searchResults[0]);
                setQuery(searchResults[0].nameZh);
                setSearchOpen(false);
              } else if (e.key === 'Escape') {
                setSearchOpen(false);
              }
            }}
            aria-label="搜索城市或前线城镇"
            data-testid="search-input"
          />
          {query && (
            <button
              type="button"
              className="search-clear"
              aria-label="清空搜索"
              onClick={() => setQuery('')}
            >
              <X size={13} />
            </button>
          )}
          {searchOpen && (
            <div className="search-dropdown" role="listbox" data-testid="search-dropdown">
              {searchResults.length === 0 ? (
                <div className="search-empty">未找到匹配地名</div>
              ) : (
                searchResults.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="search-item"
                    role="option"
                    onClick={() => {
                      onSelectPlace(p);
                      setQuery(p.nameZh);
                      setSearchOpen(false);
                    }}
                  >
                    <span className="search-item-main">
                      <span>{p.nameZh}</span>
                      <span className="search-item-en">{p.nameEn}</span>
                    </span>
                    <span className="search-item-region">{p.regionZh}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          className={`hud-btn ${compareActive ? 'is-active' : ''}`}
          onClick={onToggleCompare}
          aria-pressed={compareActive}
          data-testid="btn-compare"
        >
          <GitCompareArrows size={14} />
          <span>对比</span>
        </button>

        <button
          type="button"
          className={`hud-btn ${isSyncing ? 'is-busy' : ''}`}
          onClick={onSyncFrontline}
          disabled={isSyncing}
          title="拉取最新公开战线并免重启热重载"
          data-testid="btn-sync-frontline"
        >
          <RefreshCw size={14} className={isSyncing ? 'spin-icon' : undefined} />
          <span>{isSyncing ? '同步中' : '追更'}</span>
        </button>

        <button
          type="button"
          className={`hud-btn ${drawerOpen ? 'is-active' : ''}`}
          onClick={onToggleDrawer}
          aria-pressed={drawerOpen}
          data-testid="btn-toggle-drawer"
        >
          <PanelLeft size={14} />
          <span>{drawerOpen ? '收起' : '侧栏'}</span>
        </button>

        {effectiveOffline && (
          <span
            className="offline-chip"
            title="离线或瓦片不可达，已自动切换本地矢量底图"
            data-testid="offline-badge"
          >
            <WifiOff size={13} />
            <span>离线</span>
          </span>
        )}
      </header>
    </>
  );
}
