import type { GameStatsSnapshot } from '../game';
import { IconBook, IconRestart, IconTimer } from './Icons';

export interface ResultPageProps {
  title: string;
  trackName: string;
  speed: number;
  stats: GameStatsSnapshot;
  isNewBest?: boolean;
  onRetry: () => void;
  onBackToLibrary: () => void;
  onGoToCalibration: () => void;
}

function computeRank(accuracyPct: number): 'S' | 'A' | 'B' | 'C' | 'D' {
  if (accuracyPct >= 95) return 'S';
  if (accuracyPct >= 88) return 'A';
  if (accuracyPct >= 78) return 'B';
  if (accuracyPct >= 65) return 'C';
  return 'D';
}

interface HistogramBin {
  label: string;
  minMs: number;
  maxMs: number;
  count: number;
}

function buildOffsetHistogram(deltasMs: readonly number[]): HistogramBin[] {
  const step = 30;
  const bins: HistogramBin[] = [];
  for (let start = -150; start < 150; start += step) {
    bins.push({
      label: `${start >= 0 ? '+' : ''}${start}`,
      minMs: start,
      maxMs: start + step,
      count: 0,
    });
  }

  for (const d of deltasMs) {
    const clamped = Math.max(-150, Math.min(149.9, d));
    const idx = Math.floor((clamped + 150) / step);
    if (bins[idx]) bins[idx].count += 1;
  }
  return bins;
}

export function ResultPage({
  title,
  trackName,
  speed,
  stats,
  isNewBest = false,
  onRetry,
  onBackToLibrary,
  onGoToCalibration,
}: ResultPageProps) {
  const rank = computeRank(stats.accuracyPct);
  const bins = buildOffsetHistogram(stats.deltasMs);
  const maxBinCount = Math.max(1, ...bins.map((b) => b.count));
  const needsCalibration = Math.abs(stats.avgOffsetMs) >= 20 && stats.deltasMs.length >= 4;

  return (
    <div className="page-stack">
      <section className="panel result-hero">
        <div className="result-rank-wrap">
          <div className={`rank-badge rank-${rank}`}>{rank}</div>
          <div>
            <h2>
              {title}{' '}
              {isNewBest && <span className="new-best-badge">NEW BEST</span>}
            </h2>
            <p className="subtitle">
              音轨：{trackName} · 速度 {Math.round(speed * 100)}%
            </p>
          </div>
        </div>

        <div className="result-stats-grid">
          <div className="stat-chip">
            <span>总分 Score</span>
            <strong>{stats.score.toLocaleString()}</strong>
          </div>
          <div className="stat-chip">
            <span>准确率 Accuracy</span>
            <strong>{stats.accuracyPct.toFixed(1)}%</strong>
          </div>
          <div className="stat-chip">
            <span>最大连击 Max Combo</span>
            <strong>{stats.maxCombo}</strong>
          </div>
          <div className="stat-chip">
            <span>平均偏移 Avg Offset</span>
            <strong>
              {stats.avgOffsetMs >= 0 ? '+' : ''}
              {stats.avgOffsetMs.toFixed(1)} ms
            </strong>
          </div>
        </div>

        <div className="grade-counts-row">
          <span className="grade-pill g-perfect">PERFECT {stats.counts.perfect}</span>
          <span className="grade-pill g-great">GREAT {stats.counts.great}</span>
          <span className="grade-pill g-good">GOOD {stats.counts.good}</span>
          <span className="grade-pill g-miss">MISS {stats.counts.miss}</span>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>早 / 晚判定偏移分布直方图（ms）</h2>
          <span className="pill-summary">负值偏早 FAST · 正值偏晚 LATE</span>
        </div>

        <div className="histogram">
          {bins.map((bin) => {
            const heightPct = (bin.count / maxBinCount) * 100;
            const isCenter = bin.minMs >= -30 && bin.maxMs <= 30;
            return (
              <div key={bin.label} className="hist-col" title={`${bin.minMs} ~ ${bin.maxMs}ms: ${bin.count}`}>
                <span className="hist-count">{bin.count > 0 ? bin.count : ''}</span>
                <div className="hist-bar-track">
                  <div
                    className={`hist-bar ${isCenter ? 'is-center' : ''}`}
                    style={{ height: `${heightPct}%` }}
                  />
                </div>
                <span className="hist-label">{bin.label}</span>
              </div>
            );
          })}
        </div>

        {needsCalibration && (
          <div className="warn-banner" style={{ marginTop: 14 }}>
            <div>
              检测到系统性偏移（平均{' '}
              <strong>
                {stats.avgOffsetMs >= 0 ? '+' : ''}
                {stats.avgOffsetMs.toFixed(1)} ms
              </strong>
              ），建议重新运行延迟校准向导。
            </div>
            <button type="button" className="btn-secondary" onClick={onGoToCalibration}>
              <IconTimer size={14} />
              前往延迟校准
            </button>
          </div>
        )}

        <div className="result-actions">
          <button type="button" className="btn-primary" onClick={onRetry}>
            <IconRestart size={15} />
            再弹一次
          </button>
          <button type="button" className="btn-secondary" onClick={onBackToLibrary}>
            <IconBook size={15} />
            返回曲库
          </button>
        </div>
      </section>
    </div>
  );
}
