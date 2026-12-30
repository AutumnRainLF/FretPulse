import { useMemo } from 'react';
import type { ChordChartNote } from '../chart';
import { NOTE_NAMES } from '../dsp/musicTheory';
import type { ChordEstimate } from '../dsp/types';
import { computeChordDiagramLayout } from '../render';

export interface ChordDiagramCardProps {
  targetChord: ChordChartNote | null;
  nextChord: ChordChartNote | null;
  liveChord: ChordEstimate | null;
  chroma: Float32Array;
}

const STRUM_LABEL: Record<NonNullable<ChordChartNote['strumDir']>, string> = {
  down: '↓ 下扫',
  up: '↑ 上扫',
  auto: '↕ 扫弦',
};

function ChordSvg({
  voicing,
}: {
  voicing: ReadonlyArray<number | null> | undefined;
}) {
  const layout = useMemo(() => computeChordDiagramLayout(voicing, 5), [voicing]);
  const width = 152;
  const height = 148;
  const padLeft = 26;
  const padTop = 26;
  const gridW = 104;
  const gridH = 105;
  const stringGap = gridW / 5;
  const fretGap = gridH / layout.fretsToShow;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="chord-svg" aria-label="吉他和弦指法图">
      {/* Base fret indicator */}
      {layout.baseFret > 1 ? (
        <text x={padLeft - 8} y={padTop + fretGap * 0.65} className="chord-base-fret" textAnchor="end">
          {layout.baseFret}fr
        </text>
      ) : (
        <rect
          x={padLeft - 1}
          y={padTop - 3}
          width={gridW + 2}
          height={5}
          rx={2}
          className="chord-nut"
        />
      )}

      {/* Horizontal fret lines */}
      {Array.from({ length: layout.fretsToShow + 1 }, (_, fIdx) => (
        <line
          key={`f-${fIdx}`}
          x1={padLeft}
          y1={padTop + fIdx * fretGap}
          x2={padLeft + gridW}
          y2={padTop + fIdx * fretGap}
          className="chord-fret-line"
        />
      ))}

      {/* Vertical string lines (6E left -> 1e right) */}
      {Array.from({ length: 6 }, (_, sIdx) => (
        <line
          key={`s-${sIdx}`}
          x1={padLeft + sIdx * stringGap}
          y1={padTop}
          x2={padLeft + sIdx * stringGap}
          y2={padTop + gridH}
          className="chord-string-line"
          strokeWidth={1 + (5 - sIdx) * 0.22}
        />
      ))}

      {/* Mute X / Open O markers */}
      {layout.markers.map((marker, sIdx) => {
        const cx = padLeft + sIdx * stringGap;
        if (marker === 'mute') {
          return (
            <text key={`m-${sIdx}`} x={cx} y={padTop - 9} textAnchor="middle" className="chord-mute">
              ×
            </text>
          );
        }
        if (marker === 'open') {
          return (
            <circle
              key={`m-${sIdx}`}
              cx={cx}
              cy={padTop - 12}
              r={4.5}
              className="chord-open"
            />
          );
        }
        return null;
      })}

      {/* Finger dots */}
      {layout.dots.map((dot) => {
        const cx = padLeft + dot.stringIndex * stringGap;
        const cy = padTop + (dot.relativeFret - 0.5) * fretGap;
        return (
          <g key={`d-${dot.stringIndex}-${dot.fret}`}>
            <circle cx={cx} cy={cy} r={8.5} className="chord-dot" />
            <text x={cx} y={cy + 3.5} textAnchor="middle" className="chord-dot-text">
              {dot.fret}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function ChordDiagramCard({
  targetChord,
  nextChord,
  liveChord,
  chroma,
}: ChordDiagramCardProps) {
  const isMatched =
    Boolean(targetChord && liveChord) &&
    liveChord!.chordName.toLowerCase() === targetChord!.chordName.toLowerCase();

  return (
    <section className="panel chord-panel">
      <div className="chord-card-grid">
        <div className="chord-diagram-block">
          <div className="chord-title-row">
            <strong className="chord-target-name">{targetChord?.chordName ?? '--'}</strong>
            {targetChord && (
              <span className="strum-badge">
                {STRUM_LABEL[targetChord.strumDir ?? 'auto']}
              </span>
            )}
            {nextChord && (
              <span className="next-chord-pill">下一和弦：{nextChord.chordName}</span>
            )}
          </div>
          <ChordSvg voicing={targetChord?.voicing} />
        </div>

        <div className="chord-live-block">
          <div className="chord-live-head">
            <span className="live-label">实时识别和弦</span>
            <strong className={`live-chord-name ${isMatched ? 'matched' : ''}`}>
              {liveChord ? `${liveChord.chordName} · ${Math.round(liveChord.confidence * 100)}%` : '--'}
            </strong>
          </div>

          {liveChord && liveChord.candidates.length > 1 && (
            <div className="chord-candidates">
              {liveChord.candidates.map((c, idx) => (
                <span key={c.chordName} className={`cand-pill ${idx === 0 ? 'top' : ''}`}>
                  {c.chordName} {Math.round(c.score * 100)}%
                </span>
              ))}
            </div>
          )}

          <div className="chroma-wrap" aria-label="12 维 Chroma 能量分布">
            <span className="chroma-title">12 维 Chroma 能量分布</span>
            <div className="chroma-bars">
              {NOTE_NAMES.map((name, pc) => {
                const v = chroma[pc] ?? 0;
                const pct = Math.max(4, Math.min(100, Math.round(v * 100)));
                const isRoot = targetChord?.rootPc === pc;
                return (
                  <div key={name} className="chroma-col">
                    <div className="chroma-track">
                      <div
                        className={`chroma-fill ${isRoot ? 'is-root' : ''}`}
                        style={{ height: `${pct}%` }}
                      />
                    </div>
                    <span className={`chroma-lbl ${isRoot ? 'is-root' : ''}`}>{name}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
