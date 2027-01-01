import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  RotateCcw,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
import { CAMPAIGNS } from './data/campaigns';
import { PLACES } from './data/places';
import {
  ensureAllYearsLoaded,
  getCachedSnapshot,
  getCachedTacticalFrame,
  loadManifest,
  loadSnapshot,
  loadStaticGeoBundle,
  loadTacticalFrame,
  preloadAllYears,
  reloadFrontlineData,
  requestFrontlineSync,
  type StaticGeoBundle,
} from './lib/dataLoader';
import {
  calculateGeodesicDistanceKm,
  computeNetTerritorialDiff,
} from './lib/geoUtils';
import {
  CONTROL_STATE_LABEL_ZH,
  classifyPointInSnapshot,
  compassBearingToZh,
  computeDistanceToFrontlineKm,
  computeOblastStats,
  computePointControlHistory,
  findContainingOblast,
} from './lib/spatialInspector';
import { MapStage, type MapStageHandle } from './components/MapStage';
import { TopHud } from './components/TopHud';
import { UnifiedDrawer } from './components/UnifiedDrawer';
import { TimelineDock, type PlaybackSpeed } from './components/TimelineDock';
import { CompareBar } from './components/CompareBar';
import { AboutModal } from './components/AboutModal';
import type {
  BasemapMode,
  CampaignRecord,
  CompareDiffResult,
  CompareDisplayMode,
  ControlPolygonProps,
  DataManifest,
  DrawerTab,
  InspectionTarget,
  PlaceItem,
  PlaybackRange,
  ReferenceLayerState,
  ResolvedTacticalFrame,
  SnapshotFeatureCollection,
  SyncToastState,
  SyncToastTone,
  TacticalArrow,
  TacticalUnit,
  WarPhase,
} from './types';

export default function App() {
  const mapRef = useRef<MapStageHandle | null>(null);

  const [manifest, setManifest] = useState<DataManifest | null>(null);
  const [geo, setGeo] = useState<StaticGeoBundle | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Timeline & Campaign Range Replay state
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [activeSnapshot, setActiveSnapshot] = useState<SnapshotFeatureCollection | null>(null);
  const [tacticalFrame, setTacticalFrame] = useState<ResolvedTacticalFrame | null>(null);
  const [playbackRange, setPlaybackRange] = useState<PlaybackRange | null>(null);

  // Zero-Overlap Compare state (NO dual-instance swipe!)
  const [compareActive, setCompareActive] = useState(false);
  const [compareDisplayMode, setCompareDisplayMode] = useState<CompareDisplayMode>('diff');
  const [compareDateA, setCompareDateA] = useState('2022-04-03');
  const [compareDateB, setCompareDateB] = useState('');
  const [compareSnapshotA, setCompareSnapshotA] = useState<SnapshotFeatureCollection | null>(null);
  const [compareSnapshotB, setCompareSnapshotB] = useState<SnapshotFeatureCollection | null>(null);
  const [compareDiff, setCompareDiff] = useState<CompareDiffResult | null>(null);
  const [computingDiff, setComputingDiff] = useState(false);

  // Unified Left Drawer state (DEFAULT COLLAPSED -> >= 85% clear map canvas!)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('overview');
  const [selectedCampaign, setSelectedCampaign] = useState<CampaignRecord | null>(null);
  const [inspection, setInspection] = useState<InspectionTarget | null>(null);
  const [selectedCoords, setSelectedCoords] = useState<[number, number] | null>(null);
  const [selectedOblastId, setSelectedOblastId] = useState<string | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);

  // Tools & Search
  const [measureActive, setMeasureActive] = useState(false);
  const [measurePoints, setMeasurePoints] = useState<[number, number][]>([]);
  const [searchPin, setSearchPin] = useState<PlaceItem | null>(null);

  // Sync hot-reload state
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncToast, setSyncToast] = useState<SyncToastState | null>(null);
  const [dataRevision, setDataRevision] = useState(0);
  const syncInFlightRef = useRef(false);
  const syncToastTimerRef = useRef<number | null>(null);
  const syncToastSeqRef = useRef(0);

  // Basemap & Tactical Reference Layers (Default: OpenFreeMap Liberty Vector + GPU milsymbol & 16-bearing arrows)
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
    forces: true,
    uaForces: true,
    arrows: true,
  });

  // Boot: load manifest, offline geo bundle, latest snapshot + latest tactical frame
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

        const latestDate = m.snapshots[latestIdx].date;
        const [firstFc, firstTac] = await Promise.all([
          loadSnapshot(latestDate),
          loadTacticalFrame(latestDate),
        ]);
        if (!cancelled) {
          setActiveSnapshot(firstFc);
          setTacticalFrame(firstTac);
        }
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

  useEffect(() => {
    return () => {
      if (syncToastTimerRef.current !== null) {
        window.clearTimeout(syncToastTimerRef.current);
      }
    };
  }, []);

  const dismissSyncToast = useCallback(() => {
    if (syncToastTimerRef.current !== null) {
      window.clearTimeout(syncToastTimerRef.current);
      syncToastTimerRef.current = null;
    }
    setSyncToast(null);
  }, []);

  const showSyncToast = useCallback((tone: SyncToastTone, message: string) => {
    if (syncToastTimerRef.current !== null) {
      window.clearTimeout(syncToastTimerRef.current);
    }
    syncToastSeqRef.current += 1;
    setSyncToast({ id: syncToastSeqRef.current, tone, message });
    syncToastTimerRef.current = window.setTimeout(() => {
      setSyncToast(null);
      syncToastTimerRef.current = null;
    }, 4800);
  }, []);

  const currentMeta = manifest?.snapshots[currentIndex] ?? null;
  const currentDate = currentMeta?.date ?? manifest?.dateRange.end ?? '2026-12-31';

  // Load current timeline snapshot & per-frame tactical assets (lazy per-year!)
  useEffect(() => {
    if (!currentMeta) return;
    let cancelled = false;

    const cachedSnap = getCachedSnapshot(currentMeta.date);
    if (cachedSnap) setActiveSnapshot(cachedSnap);
    else {
      loadSnapshot(currentMeta.date)
        .then((fc) => {
          if (!cancelled) setActiveSnapshot(fc);
        })
        .catch(() => {});
    }

    const cachedTac = getCachedTacticalFrame(currentMeta.date);
    if (cachedTac) setTacticalFrame(cachedTac);
    else {
      loadTacticalFrame(currentMeta.date)
        .then((tac) => {
          if (!cancelled) setTacticalFrame(tac);
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [currentMeta, dataRevision]);

  // Playback timer (respects locked Campaign Playback Range when active!)
  useEffect(() => {
    if (!isPlaying || !manifest) return;
    const minIdx = playbackRange ? playbackRange.startIndex : 0;
    const maxIdx = playbackRange ? playbackRange.endIndex : manifest.snapshots.length - 1;
    const intervalMs = Math.max(120, Math.round(620 / speed));

    const timer = window.setInterval(() => {
      setCurrentIndex((prev) => {
        if (prev >= maxIdx) {
          if (playbackRange) {
            return minIdx; // Smoothly loop locked campaign replay!
          }
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, speed, manifest, playbackRange]);

  // Keyboard shortcuts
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
      const minIdx = playbackRange ? playbackRange.startIndex : 0;
      const maxIdx = playbackRange ? playbackRange.endIndex : manifest.snapshots.length - 1;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => {
          if (!p && currentIndex >= maxIdx) setCurrentIndex(minIdx);
          return !p;
        });
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIsPlaying(false);
        setCurrentIndex((prev) => Math.max(minIdx, prev - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIsPlaying(false);
        setCurrentIndex((prev) => Math.min(maxIdx, prev + 1));
      } else if (e.key === 'Escape') {
        if (aboutOpen) setAboutOpen(false);
        else if (measureActive) {
          setMeasureActive(false);
          setMeasurePoints([]);
        } else if (syncToast) dismissSyncToast();
        else if (drawerOpen) setDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [manifest, currentIndex, playbackRange, aboutOpen, measureActive, syncToast, drawerOpen, dismissSyncToast]);

  // Zero-overlap dual-date diff computation (includes Kursk crossBorder & maxChangeBbox)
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
  }, [compareActive, compareDateA, compareDateB, dataRevision]);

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
      setPlaybackRange(null);
      setCurrentIndex(findNearestDateIndex(phase.jumpDate));
      mapRef.current?.flyTo(phase.center, phase.zoom);
    },
    [findNearestDateIndex]
  );

  const handleSelectDateString = useCallback(
    (targetDate: string) => {
      setIsPlaying(false);
      setCompareActive(false);
      setCurrentIndex(findNearestDateIndex(targetDate));
    },
    [findNearestDateIndex]
  );

  // Campaign One-Click Replay: fly to campaign bbox + lock [startDate, endDate] + auto-play!
  const handleReplayCampaign = useCallback(
    (campaign: CampaignRecord) => {
      if (!manifest) return;
      const startIndex = findNearestDateIndex(campaign.startDate);
      const endIndex = Math.max(startIndex, findNearestDateIndex(campaign.endDate));
      setCompareActive(false);
      setSelectedCampaign(campaign);
      setPlaybackRange({
        campaignId: campaign.id,
        campaignNameZh: campaign.nameZh,
        startDate: manifest.snapshots[startIndex]?.date ?? campaign.startDate,
        endDate: manifest.snapshots[endIndex]?.date ?? campaign.endDate,
        startIndex,
        endIndex,
      });
      setCurrentIndex(startIndex);
      setIsPlaying(true);
      mapRef.current?.fitBounds(campaign.bbox, campaign.zoom);
    },
    [manifest, findNearestDateIndex]
  );

  const handleFlyToCampaign = useCallback((campaign: CampaignRecord) => {
    mapRef.current?.fitBounds(campaign.bbox, campaign.zoom);
  }, []);

  const handleSelectCampaignById = useCallback((campaignId: string) => {
    const found = CAMPAIGNS.find((c) => c.id === campaignId);
    if (!found) return;
    setSelectedCampaign(found);
    setDrawerTab('campaigns');
    setDrawerOpen(true);
    mapRef.current?.fitBounds(found.bbox, found.zoom);
  }, []);

  // Global Click Inspection Bus Handlers
  const handleInspectLocation = useCallback(
    (coords: [number, number], polygonProps: ControlPolygonProps | null) => {
      if (!manifest || !geo || !activeSnapshot) return;
      setSelectedCoords(coords);

      const oblastFeat = findContainingOblast(coords, geo.oblasts);
      const oblastId = oblastFeat
        ? String(oblastFeat.properties?.id || oblastFeat.properties?.nameEn || '')
        : null;
      const oblastNameZh = oblastFeat ? String(oblastFeat.properties?.nameZh || '') : null;
      const isInsideUkraine = Boolean(oblastFeat);
      setSelectedOblastId(oblastId);

      const { state, matchedProps } = classifyPointInSnapshot(coords, activeSnapshot, isInsideUkraine);
      const effectiveProps = polygonProps || matchedProps;
      const distKm = computeDistanceToFrontlineKm(coords, activeSnapshot);

      const buildTarget = () => {
        const { transitions, scannedCount } = computePointControlHistory(
          coords,
          manifest.snapshots,
          getCachedSnapshot,
          isInsideUkraine
        );
        return {
          kind: 'location' as const,
          coords,
          date: currentDate,
          oblastId,
          oblastNameZh,
          currentState: state,
          currentLabelZh: CONTROL_STATE_LABEL_ZH[state],
          polygonName: effectiveProps?.name ? String(effectiveProps.name) : null,
          polygonNameZh: effectiveProps?.nameZh ? String(effectiveProps.nameZh) : null,
          libDate: effectiveProps?.libDate ? String(effectiveProps.libDate) : null,
          description: effectiveProps?.description ? String(effectiveProps.description) : null,
          polygonKm2:
            typeof effectiveProps?.km2 === 'number' && Number.isFinite(effectiveProps.km2)
              ? effectiveProps.km2
              : null,
          distanceToFrontlineKm: distKm,
          history: transitions,
          historyScannedCount: scannedCount,
        };
      };

      setInspection(buildTarget());
      setDrawerTab('inspector');
      setDrawerOpen(true);

      // Ensure all yearly snapshot chunks are loaded so Time Machine scans 100% of 274+ frames
      void ensureAllYearsLoaded(manifest.years).then(() => {
        setInspection((prev) => {
          if (
            prev?.kind === 'location' &&
            prev.coords[0] === coords[0] &&
            prev.coords[1] === coords[1]
          ) {
            return buildTarget();
          }
          return prev;
        });
      });
    },
    [manifest, geo, activeSnapshot, currentDate]
  );

  const handleInspectOblastById = useCallback(
    async (oblastId: string) => {
      if (!manifest || !geo || !activeSnapshot || !currentMeta) return;
      const oblastFeat = (geo.oblasts.features || []).find(
        (f) => String(f.properties?.id || f.properties?.nameEn) === oblastId
      ) as Feature<Polygon | MultiPolygon> | undefined;
      if (!oblastFeat) return;

      setSelectedOblastId(oblastId);
      const prevDate = currentMeta.stats.prevMonthDate;
      const prevSnap = await loadSnapshot(prevDate).catch(() => null);
      const stats = computeOblastStats(oblastFeat, currentDate, activeSnapshot, prevDate, prevSnap);
      setInspection(stats);
      setDrawerTab('inspector');
      setDrawerOpen(true);
    },
    [manifest, geo, activeSnapshot, currentMeta, currentDate]
  );

  const handleInspectUnit = useCallback(
    (unit: TacticalUnit) => {
      setSelectedCoords([unit.lng, unit.lat]);
      setSelectedOblastId(null);
      setInspection({
        kind: 'unit',
        unit,
        date: currentDate,
      });
      setDrawerTab('inspector');
      setDrawerOpen(true);
    },
    [currentDate]
  );

  const handleInspectArrow = useCallback(
    (arrow: TacticalArrow) => {
      setSelectedCoords([arrow.lng, arrow.lat]);
      const oblastFeat = geo ? findContainingOblast([arrow.lng, arrow.lat], geo.oblasts) : null;
      setSelectedOblastId(
        oblastFeat ? String(oblastFeat.properties?.id || oblastFeat.properties?.nameEn || '') : null
      );
      setInspection({
        kind: 'arrow',
        arrow,
        date: currentDate,
        compassZh: compassBearingToZh(arrow.bearing),
        oblastNameZh: oblastFeat ? String(oblastFeat.properties?.nameZh || '') : null,
      });
      setDrawerTab('inspector');
      setDrawerOpen(true);
    },
    [geo, currentDate]
  );

  const handleInspectPlace = useCallback(
    (placeId: string) => {
      const place = PLACES.find((p) => p.id === placeId);
      if (!place || !manifest || !geo || !activeSnapshot) return;
      setSelectedCoords(place.coords);
      const oblastFeat = findContainingOblast(place.coords, geo.oblasts);
      const isInsideUkraine = Boolean(oblastFeat);
      setSelectedOblastId(
        oblastFeat ? String(oblastFeat.properties?.id || oblastFeat.properties?.nameEn || '') : null
      );
      const { state } = classifyPointInSnapshot(place.coords, activeSnapshot, isInsideUkraine);
      const distKm = computeDistanceToFrontlineKm(place.coords, activeSnapshot);

      const buildPlaceTarget = () => {
        const { transitions, scannedCount } = computePointControlHistory(
          place.coords,
          manifest.snapshots,
          getCachedSnapshot,
          isInsideUkraine
        );
        return {
          kind: 'place' as const,
          place,
          date: currentDate,
          currentState: state,
          currentLabelZh: CONTROL_STATE_LABEL_ZH[state],
          distanceToFrontlineKm: distKm,
          history: transitions,
          historyScannedCount: scannedCount,
        };
      };

      setInspection(buildPlaceTarget());
      setDrawerTab('inspector');
      setDrawerOpen(true);

      void ensureAllYearsLoaded(manifest.years).then(() => {
        setInspection((prev) =>
          prev?.kind === 'place' && prev.place.id === place.id ? buildPlaceTarget() : prev
        );
      });
    },
    [manifest, geo, activeSnapshot, currentDate]
  );

  const handleInspectFortification = useCallback((props: Record<string, string>) => {
    setSelectedCoords(null);
    setSelectedOblastId(null);
    setInspection({
      kind: 'fortification',
      id: props.id || 'fort',
      nameZh: props.nameZh || '防御工事带',
      nameEn: props.nameEn || 'Fortification Line',
      side: props.side || 'RU',
      tier: props.tier || 'primary',
      built: props.built || '2022–2025',
      note: props.note || '公开 OSINT 卫星影像标绘防线参考轴线。',
    });
    setDrawerTab('inspector');
    setDrawerOpen(true);
  }, []);

  const handleInspectWater = useCallback((props: Record<string, string>, coords: [number, number]) => {
    setSelectedCoords(coords);
    setSelectedOblastId(null);
    setInspection({
      kind: 'water',
      nameZh: props.nameZh || '乌克兰重要水系/水库',
      nameEn: props.nameEn || 'Waterway',
      detailZh:
        props.kind === 'reservoir'
          ? '第聂伯河梯级重要水库，构成天然水上机动障碍与能源/水文咽喉。'
          : '乌克兰战区主要战略河道，多次在战役中构成天然防御屏障与渡河瓶颈。',
      coords,
    });
    setDrawerTab('inspector');
    setDrawerOpen(true);
  }, []);

  const handleInspectRailway = useCallback(
    (props: Record<string, unknown>, coords: [number, number]) => {
      setSelectedCoords(coords);
      setSelectedOblastId(null);
      setInspection({
        kind: 'railway',
        nameZh: '乌克兰主要铁路干线',
        nameEn: `Railway (${String(props.category || 'Main')})`,
        detailZh: '东欧宽轨（1520mm）干线铁路，承担重装备机动、炮弹运输与大纵深后勤补给。',
        coords,
      });
      setDrawerTab('inspector');
      setDrawerOpen(true);
    },
    []
  );

  const handleSelectPlaceFromSearch = useCallback(
    (place: PlaceItem) => {
      setSearchPin(place);
      mapRef.current?.flyTo(place.coords, place.zoom);
      handleInspectPlace(place.id);
    },
    [handleInspectPlace]
  );

  const handleToggleLayer = useCallback((key: keyof ReferenceLayerState) => {
    setReferenceLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleAddMeasurePoint = useCallback((pt: [number, number]) => {
    setMeasurePoints((prev) => [...prev, pt]);
  }, []);

  const handleFocusMaxChange = useCallback(() => {
    if (compareDiff?.maxChangeBbox) {
      mapRef.current?.fitBounds(compareDiff.maxChangeBbox, 9.2);
    }
  }, [compareDiff]);

  const handleSyncFrontline = useCallback(async () => {
    if (syncInFlightRef.current) return;
    syncInFlightRef.current = true;
    setIsSyncing(true);
    try {
      const outcome = await requestFrontlineSync();
      if (outcome.kind === 'static-unavailable') {
        showSyncToast('warning', outcome.message);
        return;
      }
      if (outcome.kind === 'busy') {
        showSyncToast('info', outcome.message);
        return;
      }
      if (outcome.kind === 'error') {
        showSyncToast('error', outcome.message);
        return;
      }

      const previousEnd = manifest?.dateRange.end ?? '';
      const reloaded = await reloadFrontlineData(outcome.result.updated ? undefined : currentDate);
      setIsPlaying(false);
      setManifest(reloaded.manifest);
      setCurrentIndex(reloaded.targetIndex);
      setActiveSnapshot(reloaded.snapshot);
      setTacticalFrame(reloaded.tactical);
      setDataRevision((v) => v + 1);

      if (outcome.result.updated || compareDateB === previousEnd || !compareDateB) {
        setCompareDateB(reloaded.manifest.dateRange.end);
      }

      showSyncToast(outcome.result.updated ? 'success' : 'info', outcome.message);
    } catch {
      showSyncToast('error', '最新战线数据重载失败，继续使用当前本地缓存');
    } finally {
      syncInFlightRef.current = false;
      setIsSyncing(false);
    }
  }, [compareDateB, currentDate, manifest, showSyncToast]);

  const distanceInfo = useMemo(
    () => calculateGeodesicDistanceKm(measurePoints),
    [measurePoints]
  );

  if (loadError) {
    return (
      <div className="center-overlay">
        <div className="status-panel">
          <h2 className="drawer-heading">本地历史态势数据加载失败</h2>
          <p className="body-copy">{loadError}</p>
          <p className="body-copy-muted">
            请确认已运行 npm run sync:basemap 与 npm run sync:data 生成本地离线包。
          </p>
          <button
            type="button"
            className="primary-action-btn"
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
          <h2 className="drawer-heading">正在载入离线战线与矢量地理包…</h2>
          <p className="body-copy-muted">
            无需外网连接即可离线回放 2022 至 2026 全量历史态势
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
        campaigns={CAMPAIGNS}
        selectedCampaignId={selectedCampaign?.id ?? null}
        currentDate={currentDate}
        activeSnapshot={activeSnapshot}
        tacticalFrame={tacticalFrame}
        compareActive={compareActive}
        compareDisplayMode={compareDisplayMode}
        compareSnapshotA={compareSnapshotA}
        compareSnapshotB={compareSnapshotB}
        compareDiff={compareDiff}
        basemapMode={basemapMode}
        referenceLayers={referenceLayers}
        measureActive={measureActive}
        measurePoints={measurePoints}
        searchPin={searchPin}
        selectedCoords={selectedCoords}
        selectedOblastId={selectedOblastId}
        onAddMeasurePoint={handleAddMeasurePoint}
        onInspectLocation={handleInspectLocation}
        onInspectUnit={handleInspectUnit}
        onInspectArrow={handleInspectArrow}
        onInspectPlace={handleInspectPlace}
        onInspectFortification={handleInspectFortification}
        onInspectWater={handleInspectWater}
        onInspectRailway={handleInspectRailway}
        onSelectCampaign={handleSelectCampaignById}
        onOfflineDetected={setEffectiveOffline}
      />

      <TopHud
        currentDate={currentDate}
        pctOfUkraine={currentMeta?.stats.pctOfUkraine ?? 0}
        places={PLACES}
        effectiveOffline={effectiveOffline}
        compareActive={compareActive}
        drawerOpen={drawerOpen}
        isSyncing={isSyncing}
        onToggleDrawer={() => setDrawerOpen((v) => !v)}
        onOpenOverview={() => {
          setDrawerTab('overview');
          setDrawerOpen((prev) => (drawerTab === 'overview' ? !prev : true));
        }}
        onSelectPlace={handleSelectPlaceFromSearch}
        onToggleCompare={() => {
          setIsPlaying(false);
          setCompareActive((v) => {
            if (!v) setCompareDisplayMode('diff');
            return !v;
          });
        }}
        onSyncFrontline={() => {
          void handleSyncFrontline();
        }}
      />

      {syncToast && (
        <div
          className={`sync-toast hud-surface is-${syncToast.tone}`}
          role={syncToast.tone === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          data-testid="sync-toast"
          data-tone={syncToast.tone}
        >
          <span className={`sync-toast-icon is-${syncToast.tone}`} aria-hidden="true">
            {syncToast.tone === 'success' && <CheckCircle2 size={15} />}
            {syncToast.tone === 'info' && <Info size={15} />}
            {syncToast.tone === 'warning' && <AlertTriangle size={15} />}
            {syncToast.tone === 'error' && <WifiOff size={15} />}
          </span>
          <span className="sync-toast-text">{syncToast.message}</span>
          <button
            type="button"
            className="hud-btn hud-btn-icon"
            onClick={dismissSyncToast}
            aria-label="关闭同步提示"
            data-testid="btn-dismiss-sync-toast"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {compareActive && (
        <CompareBar
          snapshots={manifest.snapshots}
          dateA={compareDateA}
          dateB={compareDateB}
          displayMode={compareDisplayMode}
          diffResult={compareDiff}
          computing={computingDiff}
          onDateAChange={setCompareDateA}
          onDateBChange={setCompareDateB}
          onDisplayModeChange={setCompareDisplayMode}
          onFocusMaxChange={handleFocusMaxChange}
          onClose={() => setCompareActive(false)}
        />
      )}

      <UnifiedDrawer
        open={drawerOpen}
        activeTab={drawerTab}
        snapshots={manifest.snapshots}
        currentIndex={currentIndex}
        tacticalFrame={tacticalFrame}
        campaigns={CAMPAIGNS}
        selectedCampaign={selectedCampaign}
        playbackRange={playbackRange}
        inspection={inspection}
        basemapMode={basemapMode}
        referenceLayers={referenceLayers}
        measureActive={measureActive}
        onTabChange={setDrawerTab}
        onClose={() => setDrawerOpen(false)}
        onSelectDateIndex={(idx) => {
          setIsPlaying(false);
          setCurrentIndex(idx);
        }}
        onSelectDateString={handleSelectDateString}
        onPhaseJump={handlePhaseJump}
        onSelectCampaign={setSelectedCampaign}
        onReplayCampaign={handleReplayCampaign}
        onFlyToCampaign={handleFlyToCampaign}
        onInspectOblastById={(id) => {
          void handleInspectOblastById(id);
        }}
        onBasemapChange={(mode) => {
          setBasemapMode(mode);
          if (mode !== 'offline' && navigator.onLine) {
            setEffectiveOffline(false);
          }
        }}
        onToggleLayer={handleToggleLayer}
        onToggleMeasure={() => {
          setMeasureActive((v) => {
            if (v) setMeasurePoints([]);
            return !v;
          });
        }}
        onOpenAbout={() => setAboutOpen(true)}
      />

      {measureActive && (
        <div className="measure-hud hud-surface" data-testid="measure-hud">
          <span>测距模式：点击地图添加测点（{measurePoints.length} 点）</span>
          <strong className="mono is-ua" data-testid="measure-total-km">
            {distanceInfo.totalKm.toFixed(1)} km
          </strong>
          {measurePoints.length > 0 && (
            <button
              type="button"
              className="hud-btn"
              onClick={() => setMeasurePoints((prev) => prev.slice(0, -1))}
            >
              撤销
            </button>
          )}
          <button
            type="button"
            className="hud-btn"
            onClick={() => setMeasurePoints([])}
            data-testid="btn-measure-clear"
          >
            <Trash2 size={13} />
            <span>清空</span>
          </button>
          <button
            type="button"
            className="hud-btn hud-btn-icon"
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
          playbackRange={playbackRange}
          onIndexChange={(idx) => {
            setIsPlaying(false);
            setCurrentIndex(idx);
          }}
          onTogglePlay={() => {
            setIsPlaying((p) => {
              const minIdx = playbackRange ? playbackRange.startIndex : 0;
              const maxIdx = playbackRange
                ? playbackRange.endIndex
                : manifest.snapshots.length - 1;
              if (!p && currentIndex >= maxIdx) {
                setCurrentIndex(minIdx);
              }
              return !p;
            });
          }}
          onSpeedChange={setSpeed}
          onPhaseJump={handlePhaseJump}
          onClearPlaybackRange={() => {
            setIsPlaying(false);
            setPlaybackRange(null);
          }}
        />
      )}

      {aboutOpen && <AboutModal manifest={manifest} onClose={() => setAboutOpen(false)} />}
    </div>
  );
}
