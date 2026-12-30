import { useMemo } from 'react';
import {
  computePracticeHeatmap,
  computePracticeStreak,
  type PracticeRecord,
} from '../storage';
import { IconCalendar, IconFlame } from './Icons';

export interface PracticeCalendarCardProps {
  records: readonly PracticeRecord[];
  dailyGoalMin: number;
  onChangeDailyGoalMin: (minutes: number) => void;
}

const GOAL_OPTIONS = [15, 20, 30, 45, 60] as const;

export function PracticeCalendarCard({
  records,
  dailyGoalMin,
  onChangeDailyGoalMin,
}: PracticeCalendarCardProps) {
  const heatmap = useMemo(() => computePracticeHeatmap(records, 28), [records]);
  const streak = useMemo(() => computePracticeStreak(records), [records]);
  const goalPct = Math.min(100, Math.round((streak.todayMinutes / Math.max(1, dailyGoalMin)) * 100));

  return (
    <section className="panel practice-calendar-panel">
      <div className="panel-header">
        <h2 className="panel-title-icon">
          <IconCalendar size={17} />
          近 4 周练琴打卡与每日目标
        </h2>
        <div className="streak-pills">
          <span className="pill-summary streak-pill active">
            <IconFlame size={13} />
            连续 {streak.currentStreak} 天
          </span>
          <span className="pill-summary">最长 {streak.bestStreak} 天</span>
          <span className="pill-summary">活跃 {streak.totalDaysActive} 天</span>
        </div>
      </div>

      <div className="goal-block">
        <div className="goal-head">
          <span>
            今日进度：<strong>{streak.todayMinutes.toFixed(1)}</strong> / {dailyGoalMin} 分钟
            {goalPct >= 100 && <span className="goal-done-badge">已达成</span>}
          </span>
          <span className="goal-pct">{goalPct}%</span>
        </div>
        <div className="goal-progress-track">
          <div className="goal-progress-fill" style={{ width: `${goalPct}%` }} />
        </div>
        <div className="goal-chips">
          <span className="goal-label">每日目标</span>
          {GOAL_OPTIONS.map((m) => (
            <button
              key={m}
              type="button"
              className={`chip-toggle ${dailyGoalMin === m ? 'active' : ''}`}
              onClick={() => onChangeDailyGoalMin(m)}
            >
              <span className="status-led" aria-hidden="true" />
              {m} 分钟
            </button>
          ))}
        </div>
      </div>

      <div className="heatmap-wrap" aria-label="近 28 天练琴热力图">
        <div className="heatmap-grid">
          {heatmap.map((cell) => (
            <div
              key={cell.dateKey}
              className={`heatmap-cell lvl-${cell.level}`}
              title={`${cell.dateKey} · ${cell.minutes} 分钟 · ${cell.sessions} 次练习`}
            >
              <span className="heatmap-day">{cell.label}</span>
            </div>
          ))}
        </div>
        <div className="heatmap-legend">
          <span>少</span>
          <span className="heatmap-swatch lvl-0" />
          <span className="heatmap-swatch lvl-1" />
          <span className="heatmap-swatch lvl-2" />
          <span className="heatmap-swatch lvl-3" />
          <span className="heatmap-swatch lvl-4" />
          <span>多</span>
        </div>
      </div>
    </section>
  );
}
