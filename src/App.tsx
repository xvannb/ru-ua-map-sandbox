import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw, Trash2, X } from 'lucide-react';
import { BATTLE_EVENTS } from './data/battles';
import { getOperationsForDate } from './data/operations';
import { PLACES } from './data/places';
import {
  getCachedSnapshot,
  loadManifest,
  loadSnapshot,
  loadStaticGeoBundle,
  preloadAllYears,
  type StaticGeoBundle,
} from './lib/dataLoader';
import {
  calculateGeodesicDistanceKm,
  computeNetTerritorialDiff,
} from './lib/geoUtils';
import { MapStage, type MapStageHandle } from './components/MapStage';
import { TopHud } from './components/TopHud';
import { StatsPanel } from './components/StatsPanel';
import { TimelineDock, type PlaybackSpeed } from './components/TimelineDock';
import { BattleDrawer } from './components/BattleDrawer';
import { CompareBar, type CompareViewMode } from './components/CompareBar';
import { AboutModal } from './components/AboutModal';
import { LegendCard } from './components/LegendCard';
import { ForceInfoCard } from './components/ForceInfoCard';
import type {
  BasemapMode,
  BattleCategory,
  BattleEvent,
  CompareDiffResult,
  DataManifest,
  ForceUnit,
  PlaceItem,
  ReferenceLayerState,
  SnapshotFeatureCollection,
  WarPhase,
} from './types';

export default function App() {
  const mapRef = useRef<MapStageHandle | null>(null);

  const [manifest, setManifest] = useState<DataManifest | null>(null);
  const [geo, setGeo] = useState<StaticGeoBundle | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Timeline state
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [activeSnapshot, setActiveSnapshot] = useState<SnapshotFeatureCollection | null>(null);

  // Compare state
  const [compareActive, setCompareActive] = useState(false);
  const [compareMode, setCompareMode] = useState<CompareViewMode>('swipe');
  const [compareDateA, setCompareDateA] = useState('2022-04-03');
  const [compareDateB, setCompareDateB] = useState('');
  const [compareSnapshotA, setCompareSnapshotA] = useState<SnapshotFeatureCollection | null>(null);
  const [compareSnapshotB, setCompareSnapshotB] = useState<SnapshotFeatureCollection | null>(null);
  const [compareDiff, setCompareDiff] = useState<CompareDiffResult | null>(null);
  const [computingDiff, setComputingDiff] = useState(false);

  // Panels & Tools state
  const [statsCollapsed, setStatsCollapsed] = useState(false);
  const [legendExpanded, setLegendExpanded] = useState(true);
  const [battlesOpen, setBattlesOpen] = useState(false);
  const [battleCategoryFilter, setBattleCategoryFilter] = useState<BattleCategory | 'all'>('all');
  const [selectedBattle, setSelectedBattle] = useState<BattleEvent | null>(null);
  const [selectedForce, setSelectedForce] = useState<ForceUnit | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);

  const [measureActive, setMeasureActive] = useState(false);
  const [measurePoints, setMeasurePoints] = useState<[number, number][]>([]);
  const [searchPin, setSearchPin] = useState<PlaceItem | null>(null);

  // Basemap & Reference layers (default: Esri World Topo detailed light atlas + 4-color frontline + forces/arrows)
  const [basemapMode, setBasemapMode] = useState<BasemapMode>('light');
  const [effectiveOffline, setEffectiveOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [referenceLayers, setReferenceLayers] = useState<ReferenceLayerState>({
    oblasts: true,
    rivers: true,
    railways: false,
    fortifications: false,
    cityLabels: true,
    battles: true,
    forces: true,
    arrows: true,
  });

  // Boot: load manifest & offline geo bundle
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [m, g] = await Promise.all([loadManifest(), loadStaticGeoBundle()]);
        if (cancelled) return;
        setManifest(m);
        setGeo(g);
        const latestIdx = Math.max(0, m.snapshots.length - 1);
        setCurrentIndex(latestIdx);

        const aprIdx = m.snapshots.findIndex((s) => s.date >= '2022-04-03');
        setCompareDateA(m.snapshots[aprIdx >= 0 ? aprIdx : 0].date);
        setCompareDateB(m.snapshots[latestIdx].date);

        const firstFc = await loadSnapshot(m.snapshots[latestIdx].date);
        if (!cancelled) setActiveSnapshot(firstFc);
        preloadAllYears(m.years);
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : '数据初始化失败');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Track browser online/offline transitions
  useEffect(() => {
    const onOffline = () => setEffectiveOffline(true);
    const onOnline = () => setEffectiveOffline(false);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  const currentMeta = manifest?.snapshots[currentIndex] ?? null;
  const currentDate = currentMeta?.date ?? manifest?.dateRange.end ?? '2026-01-01';

  // Active 7-phase Force Disposition & Thrust Arrows synchronized with timeline date
  const phaseOperations = useMemo(() => getOperationsForDate(currentDate), [currentDate]);

  // Auto-clear selected force card if phase changes or compare opens
  useEffect(() => {
    if (selectedForce && selectedForce.phaseId !== phaseOperations.phaseId) {
      setSelectedForce(null);
    }
  }, [phaseOperations.phaseId, selectedForce]);

  // Auto-collapse legend card whenever battle drawer or dual-date compare bar opens
  useEffect(() => {
    if (battlesOpen || compareActive) {
      setLegendExpanded(false);
    }
    if (compareActive) {
      setSelectedForce(null);
    }
  }, [battlesOpen, compareActive]);

  // Load current timeline snapshot when index changes
  useEffect(() => {
    if (!currentMeta) return;
    const cached = getCachedSnapshot(currentMeta.date);
    if (cached) {
      setActiveSnapshot(cached);
      return;
    }
    let cancelled = false;
    loadSnapshot(currentMeta.date)
      .then((fc) => {
        if (!cancelled) setActiveSnapshot(fc);
      })
      .catch(() => {
        // Ignore stale fetch errors
      });
    return () => {
      cancelled = true;
    };
  }, [currentMeta]);

  // Playback timer
  useEffect(() => {
    if (!isPlaying || !manifest) return;
    const intervalMs = Math.max(120, Math.round(620 / speed));
    const timer = window.setInterval(() => {
      setCurrentIndex((prev) => {
        if (prev >= manifest.snapshots.length - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, speed, manifest]);

  // Keyboard shortcuts: Space play/pause, Left/Right frame step, Escape close/cancel
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')
      ) {
        return;
      }
      if (!manifest) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => {
          if (!p && currentIndex >= manifest.snapshots.length - 1) {
            setCurrentIndex(0);
          }
          return !p;
        });
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIsPlaying(false);
        setCurrentIndex((prev) => Math.max(0, prev - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIsPlaying(false);
        setCurrentIndex((prev) => Math.min(manifest.snapshots.length - 1, prev + 1));
      } else if (e.key === 'Escape') {
        if (aboutOpen) setAboutOpen(false);
        else if (selectedForce) setSelectedForce(null);
        else if (measureActive) {
          setMeasureActive(false);
          setMeasurePoints([]);
        } else if (selectedBattle) setSelectedBattle(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [manifest, currentIndex, aboutOpen, measureActive, selectedBattle, selectedForce]);

  // Load & compute dual-date compare snapshots + Turf.js net difference
  useEffect(() => {
    if (!compareActive || !compareDateA || !compareDateB) return;
    let cancelled = false;
    setComputingDiff(true);

    Promise.all([loadSnapshot(compareDateA), loadSnapshot(compareDateB)])
      .then(([fcA, fcB]) => {
        if (cancelled) return;
        setCompareSnapshotA(fcA);
        setCompareSnapshotB(fcB);
        window.requestAnimationFrame(() => {
          if (cancelled) return;
          const result = computeNetTerritorialDiff(compareDateA, fcA, compareDateB, fcB);
          setCompareDiff(result);
          setComputingDiff(false);
        });
      })
      .catch(() => {
        if (!cancelled) setComputingDiff(false);
      });

    return () => {
      cancelled = true;
    };
  }, [compareActive, compareDateA, compareDateB]);

  const findNearestDateIndex = useCallback(
    (targetDate: string): number => {
      if (!manifest) return 0;
      const targetMs = Date.parse(targetDate);
      let bestIdx = 0;
      let bestDiff = Infinity;
      manifest.snapshots.forEach((s, idx) => {
        const diff = Math.abs(Date.parse(s.date) - targetMs);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestIdx = idx;
        }
      });
      return bestIdx;
    },
    [manifest]
  );

  const handlePhaseJump = useCallback(
    (phase: WarPhase) => {
      setIsPlaying(false);
      setCompareActive(false);
      setSelectedForce(null);
      setCurrentIndex(findNearestDateIndex(phase.jumpDate));
      mapRef.current?.flyTo(phase.center, phase.zoom);
    },
    [findNearestDateIndex]
  );

  const handleSelectBattle = useCallback((ev: BattleEvent) => {
    setSelectedForce(null);
    setSelectedBattle(ev);
    setBattlesOpen(true);
    mapRef.current?.flyTo(ev.coords, ev.zoom);
  }, []);

  const handleSelectForce = useCallback((unit: ForceUnit) => {
    setSelectedForce(unit);
    if (typeof window !== 'undefined' && window.innerHeight < 820) {
      setLegendExpanded(false);
    }
  }, []);

  const handleJumpToEventDate = useCallback(
    (ev: BattleEvent) => {
      setIsPlaying(false);
      setCompareActive(false);
      setCurrentIndex(findNearestDateIndex(ev.date));
      mapRef.current?.flyTo(ev.coords, ev.zoom);
    },
    [findNearestDateIndex]
  );

  const handleSelectPlace = useCallback((place: PlaceItem) => {
    setSearchPin(place);
    mapRef.current?.flyTo(place.coords, place.zoom);
  }, []);

  const handleToggleLayer = useCallback((key: keyof ReferenceLayerState) => {
    setReferenceLayers((prev) => {
      const nextVal = !prev[key];
      if (key === 'forces' && !nextVal) {
        setSelectedForce(null);
      }
      return { ...prev, [key]: nextVal };
    });
  }, []);

  const handleAddMeasurePoint = useCallback((pt: [number, number]) => {
    setMeasurePoints((prev) => [...prev, pt]);
  }, []);

  const distanceInfo = useMemo(
    () => calculateGeodesicDistanceKm(measurePoints),
    [measurePoints]
  );

  const hudLayoutKey = [
    statsCollapsed ? 'sc1' : 'sc0',
    legendExpanded ? 'le1' : 'le0',
    battlesOpen ? 'bo1' : 'bo0',
    compareActive ? `ca1-${compareMode}-${computingDiff ? 'c1' : 'c0'}-${compareDiff ? compareDiff.ruGainKm2 : 'x'}` : 'ca0',
    selectedForce?.id ?? 'nf',
    measureActive ? 'ma1' : 'ma0',
  ].join('|');

  if (loadError) {
    return (
      <div className="center-overlay">
        <div className="status-panel">
          <h2 style={{ margin: 0, fontSize: 'var(--text-md)' }}>本地历史态势数据加载失败</h2>
          <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--ink-secondary)' }}>
            {loadError}
          </p>
          <p style={{ margin: 0, fontSize: 'var(--text-xs)', color: 'var(--ink-muted)' }}>
            请确认已运行 npm run sync:basemap 与 npm run sync:data 生成本地离线包。
          </p>
          <button
            type="button"
            className="primary-btn"
            onClick={() => window.location.reload()}
          >
            <RotateCcw size={14} />
            <span>重新加载</span>
          </button>
        </div>
      </div>
    );
  }

  if (!manifest || !geo) {
    return (
      <div className="center-overlay">
        <div className="status-panel">
          <h2 style={{ margin: 0, fontSize: 'var(--text-md)' }}>正在载入离线战线与矢量地理包…</h2>
          <p style={{ margin: 0, fontSize: 'var(--text-xs)', color: 'var(--ink-muted)' }}>
            无需外网连接 · 本地加载 2022 至 2026 历史态势快照
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`app-shell ${compareActive ? 'is-compare' : ''} ${
        basemapMode === 'satellite' ? 'is-satellite' : ''
      }`}
    >
      <MapStage
        ref={mapRef}
        geo={geo}
        places={PLACES}
        battles={BATTLE_EVENTS}
        battleCategoryFilter={battleCategoryFilter}
        selectedBattleId={selectedBattle?.id ?? null}
        phaseOperations={phaseOperations}
        selectedForceId={selectedForce?.id ?? null}
        currentDate={currentDate}
        activeSnapshot={activeSnapshot}
        compareActive={compareActive}
        compareMode={compareMode}
        compareDateA={compareDateA}
        compareDateB={compareDateB}
        compareSnapshotA={compareSnapshotA}
        compareSnapshotB={compareSnapshotB}
        compareDiff={compareDiff}
        basemapMode={basemapMode}
        referenceLayers={referenceLayers}
        measureActive={measureActive}
        measurePoints={measurePoints}
        searchPin={searchPin}
        hudLayoutKey={hudLayoutKey}
        onAddMeasurePoint={handleAddMeasurePoint}
        onSelectBattle={handleSelectBattle}
        onSelectForce={handleSelectForce}
        onOfflineDetected={setEffectiveOffline}
      />

      <TopHud
        places={PLACES}
        basemapMode={basemapMode}
        effectiveOffline={effectiveOffline}
        referenceLayers={referenceLayers}
        compareActive={compareActive}
        battlesOpen={battlesOpen}
        measureActive={measureActive}
        onSelectPlace={handleSelectPlace}
        onToggleCompare={() => {
          setIsPlaying(false);
          setCompareActive((v) => !v);
        }}
        onToggleBattles={() => setBattlesOpen((v) => !v)}
        onToggleMeasure={() => {
          setMeasureActive((v) => {
            if (v) setMeasurePoints([]);
            return !v;
          });
        }}
        onToggleLayer={handleToggleLayer}
        onBasemapChange={(mode) => {
          setBasemapMode(mode);
          if (mode !== 'offline' && navigator.onLine) {
            setEffectiveOffline(false);
          }
        }}
        onOpenAbout={() => setAboutOpen(true)}
      />

      {!compareActive && (
        <StatsPanel
          snapshots={manifest.snapshots}
          currentIndex={currentIndex}
          collapsed={statsCollapsed}
          onToggleCollapse={() => setStatsCollapsed((v) => !v)}
          onSelectDateIndex={(idx) => {
            setIsPlaying(false);
            setCurrentIndex(idx);
          }}
        />
      )}

      {compareActive && (
        <CompareBar
          snapshots={manifest.snapshots}
          dateA={compareDateA}
          dateB={compareDateB}
          mode={compareMode}
          diffResult={compareDiff}
          computing={computingDiff}
          onDateAChange={setCompareDateA}
          onDateBChange={setCompareDateB}
          onModeChange={setCompareMode}
          onClose={() => setCompareActive(false)}
        />
      )}

      {battlesOpen && (
        <BattleDrawer
          events={BATTLE_EVENTS}
          selectedEvent={selectedBattle}
          categoryFilter={battleCategoryFilter}
          currentDate={currentDate}
          onFilterChange={setBattleCategoryFilter}
          onSelectEvent={setSelectedBattle}
          onJumpToEventDate={handleJumpToEventDate}
          onFlyToEvent={(ev) => mapRef.current?.flyTo(ev.coords, ev.zoom)}
          onClose={() => setBattlesOpen(false)}
        />
      )}

      {!battlesOpen && (
        <LegendCard
          expanded={legendExpanded}
          onToggleExpand={() => setLegendExpanded((v) => !v)}
        />
      )}

      {selectedForce && !battlesOpen && !compareActive && (
        <ForceInfoCard unit={selectedForce} onClose={() => setSelectedForce(null)} />
      )}

      {measureActive && (
        <div className="measure-hud hud-panel" data-testid="measure-hud">
          <span style={{ color: 'var(--ink-secondary)' }}>
            测距模式：点击地图添加测点（{measurePoints.length} 点）
          </span>
          <strong className="mono" style={{ color: 'var(--accent-primary)' }} data-testid="measure-total-km">
            {distanceInfo.totalKm.toFixed(1)} km
          </strong>
          {measurePoints.length > 0 && (
            <button
              type="button"
              className="tool-btn"
              onClick={() => setMeasurePoints((prev) => prev.slice(0, -1))}
            >
              撤销
            </button>
          )}
          <button
            type="button"
            className="tool-btn"
            onClick={() => setMeasurePoints([])}
            data-testid="btn-measure-clear"
          >
            <Trash2 size={13} />
            <span>清空</span>
          </button>
          <button
            type="button"
            className="tool-btn tool-btn-icon"
            onClick={() => {
              setMeasureActive(false);
              setMeasurePoints([]);
            }}
            aria-label="退出测距"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {!compareActive && (
        <TimelineDock
          snapshots={manifest.snapshots}
          currentIndex={currentIndex}
          isPlaying={isPlaying}
          speed={speed}
          onIndexChange={(idx) => {
            setIsPlaying(false);
            setCurrentIndex(idx);
          }}
          onTogglePlay={() => {
            setIsPlaying((p) => {
              if (!p && currentIndex >= manifest.snapshots.length - 1) {
                setCurrentIndex(0);
              }
              return !p;
            });
          }}
          onSpeedChange={setSpeed}
          onPhaseJump={handlePhaseJump}
        />
      )}

      {aboutOpen && <AboutModal manifest={manifest} onClose={() => setAboutOpen(false)} />}
    </div>
  );
}
