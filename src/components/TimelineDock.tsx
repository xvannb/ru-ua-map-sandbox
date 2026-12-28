import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { WAR_PHASES, getPhaseForDate } from '../data/phases';
import type { SnapshotMeta, WarPhase } from '../types';

export const PLAYBACK_SPEEDS = [0.5, 1, 2, 4] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

interface TimelineDockProps {
  snapshots: SnapshotMeta[];
  currentIndex: number;
  isPlaying: boolean;
  speed: PlaybackSpeed;
  onIndexChange: (index: number) => void;
  onTogglePlay: () => void;
  onSpeedChange: (speed: PlaybackSpeed) => void;
  onPhaseJump: (phase: WarPhase) => void;
}

export function TimelineDock({
  snapshots,
  currentIndex,
  isPlaying,
  speed,
  onIndexChange,
  onTogglePlay,
  onSpeedChange,
  onPhaseJump,
}: TimelineDockProps) {
  const current = snapshots[currentIndex];
  if (!current) return null;

  const activePhase = getPhaseForDate(current.date);
  const firstDate = snapshots[0]?.date ?? '2022-02-24';
  const lastDate = snapshots[snapshots.length - 1]?.date ?? current.date;

  return (
    <section
      className="timeline-dock hud-panel"
      aria-label="历史战线时间轴控制条"
      data-testid="timeline-dock"
    >
      <div className="timeline-top-row">
        <div className="timeline-transport">
          <button
            type="button"
            className="step-btn"
            onClick={() => onIndexChange(0)}
            disabled={currentIndex <= 0}
            title="回到开战首日 (2022-02-24)"
            aria-label="回到开战首日"
          >
            <SkipBack size={14} />
          </button>
          <button
            type="button"
            className="step-btn"
            onClick={() => onIndexChange(Math.max(0, currentIndex - 1))}
            disabled={currentIndex <= 0}
            title="上一帧（键盘 ←）"
            aria-label="上一帧"
            data-testid="btn-prev-frame"
          >
            <ChevronLeft size={15} />
          </button>
          <button
            type="button"
            className="play-btn"
            onClick={onTogglePlay}
            title={isPlaying ? '暂停播放（空格键）' : '播放演变（空格键）'}
            aria-label={isPlaying ? '暂停播放' : '播放演变'}
            data-testid="btn-play-toggle"
          >
            {isPlaying ? <Pause size={16} /> : <Play size={16} />}
          </button>
          <button
            type="button"
            className="step-btn"
            onClick={() => onIndexChange(Math.min(snapshots.length - 1, currentIndex + 1))}
            disabled={currentIndex >= snapshots.length - 1}
            title="下一帧（键盘 →）"
            aria-label="下一帧"
            data-testid="btn-next-frame"
          >
            <ChevronRight size={15} />
          </button>
          <button
            type="button"
            className="step-btn"
            onClick={() => onIndexChange(snapshots.length - 1)}
            disabled={currentIndex >= snapshots.length - 1}
            title="跳至最新快照"
            aria-label="跳至最新快照"
          >
            <SkipForward size={14} />
          </button>

          <div className="segmented" role="group" aria-label="播放倍速">
            {PLAYBACK_SPEEDS.map((s) => (
              <button
                key={s}
                type="button"
                className={`segmented-btn mono ${speed === s ? 'is-active' : ''}`}
                onClick={() => onSpeedChange(s)}
                data-testid={`speed-${s}`}
              >
                {s}x
              </button>
            ))}
          </div>

          <div className="date-readout">
            <span className="date-main mono" data-testid="current-date">
              {current.date}
            </span>
            <span className="date-phase">{activePhase.labelZh}</span>
            <span className="date-frame-idx mono">
              {currentIndex + 1} / {snapshots.length}
            </span>
          </div>
        </div>

        <div className="phase-strip" role="group" aria-label="战争阶段快捷跳转">
          {WAR_PHASES.map((phase) => (
            <button
              key={phase.id}
              type="button"
              className={`phase-btn ${activePhase.id === phase.id ? 'is-active' : ''}`}
              onClick={() => onPhaseJump(phase)}
              title={`${phase.labelZh} (${phase.startDate} ~ ${phase.endDate})`}
              data-testid={`phase-${phase.id}`}
            >
              {phase.shortZh}
            </button>
          ))}
        </div>
      </div>

      <div className="timeline-slider-row">
        <span className="timeline-edge-date mono">{firstDate}</span>
        <input
          type="range"
          className="timeline-range"
          min={0}
          max={Math.max(0, snapshots.length - 1)}
          value={currentIndex}
          onChange={(e) => onIndexChange(Number(e.target.value))}
          aria-label="拖动切换历史日期"
          data-testid="timeline-slider"
        />
        <span className="timeline-edge-date mono">{lastDate}</span>
      </div>
    </section>
  );
}
