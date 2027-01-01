import { ChevronLeft, ChevronRight, Pause, Play, X } from 'lucide-react';
import { WAR_PHASES, getPhaseForDate } from '../data/phases';
import type { PlaybackRange, SnapshotMeta, WarPhase } from '../types';

export type PlaybackSpeed = 0.5 | 1 | 2 | 4;

interface TimelineDockProps {
  snapshots: SnapshotMeta[];
  currentIndex: number;
  isPlaying: boolean;
  speed: PlaybackSpeed;
  playbackRange: PlaybackRange | null;
  onIndexChange: (index: number) => void;
  onTogglePlay: () => void;
  onSpeedChange: (speed: PlaybackSpeed) => void;
  onPhaseJump: (phase: WarPhase) => void;
  onClearPlaybackRange: () => void;
}

const SPEED_ORDER: PlaybackSpeed[] = [0.5, 1, 2, 4];

export function TimelineDock({
  snapshots,
  currentIndex,
  isPlaying,
  speed,
  playbackRange,
  onIndexChange,
  onTogglePlay,
  onSpeedChange,
  onPhaseJump,
  onClearPlaybackRange,
}: TimelineDockProps) {
  const current = snapshots[currentIndex];
  const activePhase = current ? getPhaseForDate(current.date) : WAR_PHASES[0];

  const minIdx = playbackRange ? playbackRange.startIndex : 0;
  const maxIdx = playbackRange ? playbackRange.endIndex : Math.max(0, snapshots.length - 1);

  const cycleSpeed = () => {
    const pos = SPEED_ORDER.indexOf(speed);
    onSpeedChange(SPEED_ORDER[(pos + 1) % SPEED_ORDER.length]);
  };

  return (
    <div className="timeline-dock-wrap" data-testid="timeline-dock">
      {playbackRange && (
        <div className="range-lock-banner hud-surface" data-testid="campaign-range-banner">
          <span className="range-lock-title">
            战役区间回放：{playbackRange.campaignNameZh}
          </span>
          <span className="range-lock-dates mono">
            {playbackRange.startDate} ~ {playbackRange.endDate}
          </span>
          <button
            type="button"
            className="range-exit-btn"
            onClick={onClearPlaybackRange}
            data-testid="btn-exit-range"
          >
            <X size={13} />
            <span>退出区间</span>
          </button>
        </div>
      )}

      <footer className="timeline-dock hud-surface">
        <div className="timeline-controls">
          <button
            type="button"
            className="tl-btn"
            onClick={() => onIndexChange(Math.max(minIdx, currentIndex - 1))}
            disabled={currentIndex <= minIdx}
            aria-label="上一帧"
            data-testid="btn-prev-frame"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            className="tl-btn tl-btn-play"
            onClick={onTogglePlay}
            aria-label={isPlaying ? '暂停回放' : '开始回放'}
            data-testid="btn-play-pause"
          >
            {isPlaying ? <Pause size={15} /> : <Play size={15} />}
          </button>
          <button
            type="button"
            className="tl-btn"
            onClick={() => onIndexChange(Math.min(maxIdx, currentIndex + 1))}
            disabled={currentIndex >= maxIdx}
            aria-label="下一帧"
            data-testid="btn-next-frame"
          >
            <ChevronRight size={16} />
          </button>
          <button
            type="button"
            className="tl-speed-btn mono"
            onClick={cycleSpeed}
            title="点击切换播放倍速"
            data-testid="btn-speed-cycle"
          >
            {speed}x
          </button>
        </div>

        <span className="timeline-date mono" data-testid="timeline-current-date">
          {current?.date ?? '--'}
        </span>

        <div className="timeline-slider-wrap">
          <input
            type="range"
            className="timeline-range"
            min={minIdx}
            max={maxIdx}
            value={Math.max(minIdx, Math.min(maxIdx, currentIndex))}
            onChange={(e) => onIndexChange(Number(e.target.value))}
            aria-label="历史战线时间轴"
            data-testid="timeline-slider"
          />
        </div>

        <select
          className="phase-select"
          value={activePhase.id}
          aria-label="跳转战争阶段"
          onChange={(e) => {
            const p = WAR_PHASES.find((item) => item.id === e.target.value);
            if (p) onPhaseJump(p);
          }}
          data-testid="phase-select"
        >
          {WAR_PHASES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.shortZh}
            </option>
          ))}
        </select>
      </footer>
    </div>
  );
}
