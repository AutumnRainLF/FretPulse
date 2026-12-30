import type { GuitarStringNumber } from '../chart/types';
import type { JudgeGrade, LoopBounds, MeasureTickInfo, NoteRuntimeState } from '../game';

export type HighwayViewMode = 'horizontal' | 'vertical';

export interface HighwayRenderConfig {
  targetFps: number;
  lookaheadMs: number;
  stringCount: number;
}

export const DEFAULT_HIGHWAY_CONFIG: HighwayRenderConfig = {
  targetFps: 60,
  lookaheadMs: 2600,
  stringCount: 6,
};

export interface HitEffect {
  string: GuitarStringNumber;
  grade: JudgeGrade;
  label: string;
  deltaMs: number;
  createdAtMs: number;
}

export interface HighwayRenderParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  viewMode: HighwayViewMode;
  songTimeMs: number;
  speed: number;
  lookaheadMs: number;
  noteStates: readonly NoteRuntimeState[];
  measures: readonly MeasureTickInfo[];
  loopBounds: LoopBounds | null;
  livePitchString: GuitarStringNumber | null;
  livePitchNoteName: string | null;
  activeTargetNoteId: string | null;
  isFrozen: boolean;
  hitEffects: readonly HitEffect[];
  nowMs: number;
}

const STRING_COLORS: Record<GuitarStringNumber, string> = {
  6: '#ef4444', // Low E - Red
  5: '#f59e0b', // A - Amber
  4: '#38bdf8', // D - Sky
  3: '#34d399', // G - Emerald
  2: '#a78bfa', // B - Violet
  1: '#f472b6', // High e - Pink
};

const STRING_LABELS: Record<GuitarStringNumber, string> = {
  1: '1e',
  2: '2B',
  3: '3G',
  4: '4D',
  5: '5A',
  6: '6E',
};

const GRADE_COLORS: Record<JudgeGrade, string> = {
  perfect: '#34d399',
  great: '#38bdf8',
  good: '#f59e0b',
  miss: '#f87171',
};

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function renderHighway(params: HighwayRenderParams): void {
  const {
    ctx,
    width,
    height,
    viewMode,
    songTimeMs,
    speed,
    lookaheadMs,
    noteStates,
    measures,
    loopBounds,
    livePitchString,
    livePitchNoteName,
    activeTargetNoteId,
    isFrozen,
    hitEffects,
    nowMs,
  } = params;

  ctx.clearRect(0, 0, width, height);

  // Dark stage backdrop
  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, '#090e16');
  bg.addColorStop(1, '#101827');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  const safeLookaheadSongMs = lookaheadMs * Math.max(0.5, Math.min(1.5, speed));
  const pastSongMs = 350 * Math.max(0.5, Math.min(1.5, speed));

  if (viewMode === 'horizontal') {
    const padLeft = 56;
    const padTop = 34;
    const padBottom = 30;
    const laneHeight = (height - padTop - padBottom) / 6;
    const hitX = padLeft + (width - padLeft) * 0.16;
    const travelW = width - hitX - 24;
    const timeToX = (ms: number) => hitX + ((ms - songTimeMs) / safeLookaheadSongMs) * travelW;

    // A-B Loop shading & glowing boundary lines
    if (loopBounds && loopBounds.enabled && loopBounds.endMs > loopBounds.startMs + 50) {
      const loopLen = loopBounds.endMs - loopBounds.startMs;
      const startCycle = Math.max(0, Math.floor((songTimeMs - pastSongMs - loopBounds.startMs) / loopLen));
      const lxStart = Math.max(padLeft, timeToX(loopBounds.startMs));
      if (lxStart < width) {
        ctx.fillStyle = 'rgba(34, 211, 238, 0.08)';
        ctx.fillRect(lxStart, padTop, width - lxStart, laneHeight * 6);
      }
      for (let k = startCycle; k <= startCycle + 5; k += 1) {
        const bMs = loopBounds.startMs + k * loopLen;
        if (bMs < songTimeMs - pastSongMs) continue;
        if (bMs > songTimeMs + safeLookaheadSongMs) break;
        const bx = timeToX(bMs);
        ctx.save();
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.85)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(bx, padTop - 4);
        ctx.lineTo(bx, padTop + laneHeight * 6 + 4);
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = '#22d3ee';
        ctx.font = 'bold 10px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('A-B', bx, padTop - 20);
      }
    }

    // Measure gridlines
    ctx.font = '11px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'left';
    for (const m of measures) {
      if (m.startMs < songTimeMs - pastSongMs || m.startMs > songTimeMs + safeLookaheadSongMs) continue;
      const x = timeToX(m.startMs);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + laneHeight * 6);
      ctx.stroke();

      ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
      const mLabel = m.measureIndex < 0 ? '预备' : `M${m.measureIndex + 1}`;
      ctx.fillText(mLabel, x + 4, padTop - 10);
    }

    // 6 string horizontal lines & labels (1e top -> 6E bottom)
    for (let sIdx = 0; sIdx < 6; sIdx += 1) {
      const stringNum = (sIdx + 1) as GuitarStringNumber;
      const cy = padTop + laneHeight * (sIdx + 0.5);
      const isLive = livePitchString === stringNum;

      ctx.strokeStyle = isLive ? STRING_COLORS[stringNum] : 'rgba(148, 163, 184, 0.24)';
      ctx.lineWidth = isLive ? 3 : 1 + sIdx * 0.3;
      ctx.beginPath();
      ctx.moveTo(padLeft, cy);
      ctx.lineTo(width, cy);
      ctx.stroke();

      ctx.fillStyle = isLive ? STRING_COLORS[stringNum] : '#94a3b8';
      ctx.font = isLive ? 'bold 13px ui-monospace, monospace' : '12px ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(STRING_LABELS[stringNum], padLeft - 12, cy);
    }

    // Hit line
    ctx.strokeStyle = isFrozen ? '#f59e0b' : '#38bdf8';
    ctx.lineWidth = 3;
    ctx.shadowColor = isFrozen ? 'rgba(245, 158, 11, 0.8)' : 'rgba(56, 189, 248, 0.85)';
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(hitX, padTop - 6);
    ctx.lineTo(hitX, padTop + laneHeight * 6 + 6);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Live pitch marker on hit line
    if (livePitchString !== null) {
      const cy = padTop + laneHeight * (livePitchString - 0.5);
      ctx.fillStyle = STRING_COLORS[livePitchString];
      ctx.beginPath();
      ctx.arc(hitX, cy, 8, 0, Math.PI * 2);
      ctx.fill();
      if (livePitchNoteName) {
        ctx.fillStyle = '#071018';
        ctx.font = 'bold 9px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(livePitchNoteName.replace(/\d/, ''), hitX, cy);
      }
    }

    // Render notes
    for (const state of noteStates) {
      const n = state.note;
      if (n.startMs + n.durationMs < songTimeMs - pastSongMs) continue;
      if (n.startMs > songTimeMs + safeLookaheadSongMs) break;

      const x = timeToX(n.startMs);
      const endX = timeToX(n.startMs + n.durationMs);
      const alpha = state.status === 'hit' ? 0.28 : state.status === 'missed' ? 0.4 : 1;
      ctx.globalAlpha = alpha;

      if (n.kind === 'single') {
        const cy = padTop + laneHeight * (n.string - 0.5);
        const color = state.status === 'missed' ? '#ef4444' : STRING_COLORS[n.string];
        const isTarget = activeTargetNoteId === n.id;

        // Sustain tail
        if (endX - x > 22) {
          ctx.fillStyle = color;
          ctx.globalAlpha = alpha * 0.25;
          drawRoundRect(ctx, x, cy - 6, endX - x, 12, 6);
          ctx.fill();
          ctx.globalAlpha = alpha;
        }

        const pillW = isTarget ? 38 : 32;
        const pillH = isTarget ? 28 : 24;
        ctx.fillStyle = color;
        if (isTarget) {
          ctx.shadowColor = color;
          ctx.shadowBlur = 14;
        }
        drawRoundRect(ctx, x - pillW / 2, cy - pillH / 2, pillW, pillH, 8);
        ctx.fill();
        ctx.shadowBlur = 0;

        ctx.fillStyle = '#061018';
        ctx.font = 'bold 13px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(n.fret), x, cy + 0.5);
      } else {
        // Chord bar spanning played strings
        const topY = padTop + 8;
        const barH = laneHeight * 6 - 16;
        const color = state.status === 'missed' ? '#ef4444' : '#f59e0b';
        ctx.fillStyle = color;
        ctx.globalAlpha = alpha * 0.22;
        drawRoundRect(ctx, x - 14, topY, Math.max(28, endX - x), barH, 10);
        ctx.fill();
        ctx.globalAlpha = alpha;

        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        drawRoundRect(ctx, x - 14, topY, 28, barH, 8);
        ctx.stroke();

        ctx.fillStyle = '#fbbf24';
        ctx.font = 'bold 12px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(n.chordName, x, topY - 4);

        if (n.voicing) {
          for (let i = 0; i < 6; i += 1) {
            const fret = n.voicing[i];
            if (fret === null || fret === undefined) continue;
            const sNum = (6 - i) as GuitarStringNumber;
            const cy = padTop + laneHeight * (sNum - 0.5);
            ctx.fillStyle = '#fbbf24';
            drawRoundRect(ctx, x - 11, cy - 10, 22, 20, 6);
            ctx.fill();
            ctx.fillStyle = '#061018';
            ctx.font = 'bold 11px ui-monospace, monospace';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(fret), x, cy);
          }
        }
      }
      ctx.globalAlpha = 1;
    }

    // Hit effects
    for (const fx of hitEffects) {
      const ageMs = nowMs - fx.createdAtMs;
      if (ageMs < 0 || ageMs > 520) continue;
      const p = ageMs / 520;
      const cy = padTop + laneHeight * (fx.string - 0.5);
      const color = GRADE_COLORS[fx.grade];

      ctx.strokeStyle = color;
      ctx.globalAlpha = (1 - p) * 0.9;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(hitX, cy, 14 + p * 28, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const deltaText =
        fx.grade === 'miss'
          ? 'MISS'
          : `${fx.grade.toUpperCase()} ${fx.deltaMs >= 0 ? '+' : ''}${fx.deltaMs.toFixed(0)}ms`;
      ctx.fillText(deltaText, hitX + 20, cy - p * 18);
      ctx.globalAlpha = 1;
    }
  } else {
    // VERTICAL falling lanes (6E left -> 1e right)
    const padX = Math.max(40, width * 0.14);
    const laneW = (width - padX * 2) / 6;
    const hitY = height * 0.82;
    const travelH = hitY - 26;
    const timeToY = (ms: number) => hitY - ((ms - songTimeMs) / safeLookaheadSongMs) * travelH;

    // A-B Loop subtle background tint over lane area
    if (loopBounds && loopBounds.enabled && loopBounds.endMs > loopBounds.startMs + 50) {
      const lyBottom = Math.min(hitY + 12, timeToY(loopBounds.startMs));
      if (lyBottom > 16) {
        ctx.fillStyle = 'rgba(34, 211, 238, 0.07)';
        ctx.fillRect(padX, 16, laneW * 6, lyBottom - 16);
      }
    }

    // Lanes
    for (let i = 0; i < 6; i += 1) {
      const sNum = (6 - i) as GuitarStringNumber;
      const cx = padX + laneW * (i + 0.5);
      const isLive = livePitchString === sNum;
      ctx.strokeStyle = isLive ? STRING_COLORS[sNum] : 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = isLive ? 3 : 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, 16);
      ctx.lineTo(cx, hitY + 24);
      ctx.stroke();

      ctx.fillStyle = isLive ? STRING_COLORS[sNum] : '#94a3b8';
      ctx.font = 'bold 13px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(STRING_LABELS[sNum], cx, hitY + 28);
    }

    // Measure lines & labels
    ctx.font = '11px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const m of measures) {
      if (m.startMs < songTimeMs - pastSongMs || m.startMs > songTimeMs + safeLookaheadSongMs) continue;
      const y = timeToY(m.startMs);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(padX, y);
      ctx.lineTo(width - padX, y);
      ctx.stroke();

      ctx.fillStyle = 'rgba(148, 163, 184, 0.7)';
      const mLabel = m.measureIndex < 0 ? '预备' : `M${m.measureIndex + 1}`;
      ctx.fillText(mLabel, padX - 8, y);
    }

    // A-B Loop glowing horizontal boundary lines & LOOP A badge
    if (loopBounds && loopBounds.enabled && loopBounds.endMs > loopBounds.startMs + 50) {
      const loopLen = loopBounds.endMs - loopBounds.startMs;
      const startCycle = Math.max(0, Math.floor((songTimeMs - pastSongMs - loopBounds.startMs) / loopLen));
      for (let k = startCycle; k <= startCycle + 5; k += 1) {
        const bMs = loopBounds.startMs + k * loopLen;
        if (bMs < songTimeMs - pastSongMs) continue;
        if (bMs > songTimeMs + safeLookaheadSongMs) break;
        const by = timeToY(bMs);
        ctx.save();
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.9)';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([7, 4]);
        ctx.shadowColor = 'rgba(34, 211, 238, 0.65)';
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.moveTo(padX - 6, by);
        ctx.lineTo(width - padX + 6, by);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = 'rgba(14, 116, 144, 0.9)';
        drawRoundRect(ctx, width - padX + 10, by - 9, 44, 18, 5);
        ctx.fill();
        ctx.fillStyle = '#e0f2fe';
        ctx.font = 'bold 9px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('LOOP A', width - padX + 32, by + 0.5);
      }
    }

    // Hit line
    ctx.strokeStyle = isFrozen ? '#f59e0b' : '#38bdf8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(padX - 12, hitY);
    ctx.lineTo(width - padX + 12, hitY);
    ctx.stroke();

    // Notes
    for (const state of noteStates) {
      const n = state.note;
      if (n.startMs + n.durationMs < songTimeMs - pastSongMs) continue;
      if (n.startMs > songTimeMs + safeLookaheadSongMs) break;
      const y = timeToY(n.startMs);
      ctx.globalAlpha = state.status === 'hit' ? 0.25 : state.status === 'missed' ? 0.4 : 1;

      if (n.kind === 'single') {
        const laneIdx = 6 - n.string;
        const cx = padX + laneW * (laneIdx + 0.5);
        const color = state.status === 'missed' ? '#ef4444' : STRING_COLORS[n.string];
        ctx.fillStyle = color;
        drawRoundRect(ctx, cx - Math.min(28, laneW * 0.36), y - 13, Math.min(56, laneW * 0.72), 26, 8);
        ctx.fill();
        ctx.fillStyle = '#061018';
        ctx.font = 'bold 13px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(n.fret), cx, y);
      } else {
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2;
        drawRoundRect(ctx, padX, y - 12, laneW * 6, 24, 8);
        ctx.stroke();
        ctx.fillStyle = '#fbbf24';
        ctx.font = 'bold 13px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(n.chordName, width / 2, y);
      }
      ctx.globalAlpha = 1;
    }

    // Floating hit effects
    for (const fx of hitEffects) {
      const ageMs = nowMs - fx.createdAtMs;
      if (ageMs < 0 || ageMs > 520) continue;
      const p = ageMs / 520;
      const cx = padX + laneW * (6 - fx.string + 0.5);
      ctx.fillStyle = GRADE_COLORS[fx.grade];
      ctx.globalAlpha = 1 - p;
      ctx.font = 'bold 14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(fx.grade.toUpperCase(), cx, hitY - 24 - p * 30);
      ctx.globalAlpha = 1;
    }
  }

  // Wait Mode frozen overlay indicator
  if (isFrozen) {
    ctx.fillStyle = 'rgba(245, 158, 11, 0.92)';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText('等待模式 · 请弹出高亮音符继续', width - 16, 10);
  }
}
