import { useMemo } from 'react';
import type { ChordBarreSpec, ChordChartNote, ChordVoicingOption } from '../chart';
import { NOTE_NAMES } from '../dsp/musicTheory';
import type { ChordEstimate } from '../dsp/types';
import { computeChordDiagramLayout } from '../render';

export interface ChordDiagramCardProps {
  targetChord: ChordChartNote | null;
  nextChord: ChordChartNote | null;
  liveChord: ChordEstimate | null;
  chroma: Float32Array;
  voicingOptions?: readonly ChordVoicingOption[];
  selectedVoicingId?: string;
  showFingers?: boolean;
  onSelectVoicing?: (chordName: string, voicingId: string) => void;
  onToggleShowFingers?: () => void;
}

const STRUM_LABEL: Record<NonNullable<ChordChartNote['strumDir']>, string> = {
  down: '↓ 下扫',
  up: '↑ 上扫',
  auto: '↕ 扫弦',
};

export interface ChordSvgProps {
  voicing: ReadonlyArray<number | null> | undefined;
  fingers?: ReadonlyArray<number | null>;
  barre?: ChordBarreSpec;
  showFingers?: boolean;
  compact?: boolean;
}

export function ChordSvg({
  voicing,
  fingers,
  barre,
  showFingers = true,
  compact = false,
}: ChordSvgProps) {
  const layout = useMemo(
    () => computeChordDiagramLayout(voicing, 5, fingers, barre),
    [voicing, fingers, barre],
  );
  const width = 152;
  const height = 148;
  const padLeft = 26;
  const padTop = 26;
  const gridW = 104;
  const gridH = 105;
  const stringGap = gridW / 5;
  const fretGap = gridH / layout.fretsToShow;

  const barreX1 = layout.barre ? padLeft + layout.barre.fromString * stringGap - 7 : 0;
  const barreX2 = layout.barre ? padLeft + layout.barre.toString * stringGap + 7 : 0;
  const barreY = layout.barre ? padTop + (layout.barre.relativeFret - 0.5) * fretGap - 7 : 0;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={compact ? 'chord-svg chord-svg-compact' : 'chord-svg'}
      aria-label="吉他和弦指法图"
    >
      {/* Base fret indicator */}
      {layout.baseFret > 1 ? (
        <text
          x={padLeft - 8}
          y={padTop + fretGap * 0.65}
          className="chord-base-fret"
          textAnchor="end"
        >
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
            <text
              key={`m-${sIdx}`}
              x={cx}
              y={padTop - 9}
              textAnchor="middle"
              className="chord-mute"
            >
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

      {/* Barre arc/pill spanning strings */}
      {layout.barre && (
        <g>
          <rect
            x={barreX1}
            y={barreY}
            width={Math.max(16, barreX2 - barreX1)}
            height={14}
            rx={7}
            className="chord-barre"
          />
          {showFingers && (
            <text
              x={(barreX1 + barreX2) / 2}
              y={barreY + 10.5}
              textAnchor="middle"
              className="chord-dot-text"
            >
              {layout.barre.finger}
            </text>
          )}
        </g>
      )}

      {/* Finger dots */}
      {layout.dots.map((dot) => {
        const coveredByBarre =
          layout.barre &&
          dot.relativeFret === layout.barre.relativeFret &&
          dot.stringIndex >= layout.barre.fromString &&
          dot.stringIndex <= layout.barre.toString &&
          dot.finger === layout.barre.finger;
        if (coveredByBarre) return null;

        const cx = padLeft + dot.stringIndex * stringGap;
        const cy = padTop + (dot.relativeFret - 0.5) * fretGap;
        const innerLabel = showFingers && dot.finger ? String(dot.finger) : String(dot.fret);
        return (
          <g key={`d-${dot.stringIndex}-${dot.fret}`}>
            <circle cx={cx} cy={cy} r={8.5} className="chord-dot" />
            <text x={cx} y={cy + 3.5} textAnchor="middle" className="chord-dot-text">
              {innerLabel}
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
  voicingOptions = [],
  selectedVoicingId,
  showFingers = true,
  onSelectVoicing,
  onToggleShowFingers,
}: ChordDiagramCardProps) {
  const isMatched =
    Boolean(targetChord && liveChord) &&
    liveChord!.chordName.toLowerCase() === targetChord!.chordName.toLowerCase();

  const activeOpt =
    voicingOptions.find((o) => o.id === selectedVoicingId) ?? voicingOptions[0];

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
          <ChordSvg
            voicing={activeOpt?.voicing ?? targetChord?.voicing}
            fingers={activeOpt?.fingers}
            barre={activeOpt?.barre}
            showFingers={showFingers}
          />
          {targetChord && (voicingOptions.length > 1 || onToggleShowFingers) && (
            <div className="voicing-chips-row">
              {voicingOptions.length > 1 &&
                onSelectVoicing &&
                voicingOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`voicing-chip ${activeOpt?.id === opt.id ? 'active' : ''}`}
                    onClick={() => onSelectVoicing(targetChord.chordName, opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              {onToggleShowFingers && (
                <button
                  type="button"
                  className="voicing-chip voicing-mode-chip"
                  onClick={onToggleShowFingers}
                >
                  {showFingers ? '指法' : '品位'}
                </button>
              )}
            </div>
          )}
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
