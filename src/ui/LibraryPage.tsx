import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  GUITAR_TONE_PRESETS,
  realGuitarPlayer,
  scheduleClick,
  type GuitarToneId,
} from '../audio';
import {
  DEMO_CHART_PRESETS,
  compileChartFromBytes,
  compileChartFromText,
  scaleMsBySpeed,
  type ChartDocument,
  type ChartNote,
} from '../chart';
import {
  deleteChart,
  listSavedCharts,
  saveChart,
  type ChartBestRecord,
} from '../storage';
import { IconCheck, IconPlay, IconTrash, IconUpload, IconVolume } from './Icons';

const STRING_LABELS = ['1e', '2B', '3G', '4D', '5A', '6E'] as const;

function formatTempoSummary(chart: ChartDocument, speed: number): string {
  const uniqueBpms = Array.from(
    new Set(chart.tempoMap.map((t) => Math.round(t.bpm * speed * 10) / 10)),
  );
  if (uniqueBpms.length <= 1) {
    return `${uniqueBpms[0] ?? Math.round(120 * speed)} BPM`;
  }
  return `${uniqueBpms[0]} → ${uniqueBpms[uniqueBpms.length - 1]} BPM (${chart.tempoMap.length} 段)`;
}

function formatTimeSigSummary(chart: ChartDocument): string {
  const parts = chart.timeSignatures.map((ts) => `${ts.numerator}/${ts.denominator}`);
  return Array.from(new Set(parts)).join(' → ');
}

function formatMs(ms: number): string {
  const sec = ms / 1000;
  return `${sec.toFixed(2)}s`;
}

function getTotalDurationMs(notes: readonly ChartNote[]): number {
  if (notes.length === 0) return 0;
  return Math.max(...notes.map((n) => n.startMs + n.durationMs));
}

export interface LibraryPageProps {
  onSelectPlayChart?: (chart: ChartDocument) => void;
  guitarTone?: GuitarToneId;
  onChangeTone?: (tone: GuitarToneId) => void;
  chartBests?: readonly ChartBestRecord[];
}

export function LibraryPage({
  onSelectPlayChart,
  guitarTone = 'steel',
  onChangeTone,
  chartBests = [],
}: LibraryPageProps = {}) {
  const [activeChart, setActiveChart] = useState<ChartDocument | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [dragging, setDragging] = useState(false);

  const [defaultBpm, setDefaultBpm] = useState(100);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteName, setPasteName] = useState('custom-tab.txt');

  const [selectedTrackIdx, setSelectedTrackIdx] = useState(0);
  const [speed, setSpeed] = useState(1.0);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [savedCharts, setSavedCharts] = useState<ChartDocument[]>([]);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewCtxRef = useRef<AudioContext | null>(null);
  const previewStopTimerRef = useRef<number | null>(null);

  const refreshSaved = async () => {
    const list = await listSavedCharts().catch(() => []);
    setSavedCharts(list);
  };

  useEffect(() => {
    void refreshSaved();
    return () => {
      if (previewStopTimerRef.current !== null) {
        window.clearTimeout(previewStopTimerRef.current);
      }
      if (previewCtxRef.current && previewCtxRef.current.state !== 'closed') {
        void previewCtxRef.current.close().catch(() => undefined);
      }
    };
  }, []);

  const stopPreview = () => {
    if (previewStopTimerRef.current !== null) {
      window.clearTimeout(previewStopTimerRef.current);
      previewStopTimerRef.current = null;
    }
    if (previewCtxRef.current && previewCtxRef.current.state !== 'closed') {
      void previewCtxRef.current.close().catch(() => undefined);
      previewCtxRef.current = null;
    }
    setIsPreviewing(false);
  };

  const applyCompiled = (chart: ChartDocument, nextWarnings: string[]) => {
    stopPreview();
    setActiveChart(chart);
    setWarnings(nextWarnings);
    setSelectedTrackIdx(0);
    setErrorMsg(null);
    setSaveNotice(null);
  };

  const handleFile = async (file: File) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const buffer = await file.arrayBuffer();
      const res = await compileChartFromBytes({
        fileName: file.name,
        bytes: new Uint8Array(buffer),
        defaultBpm,
      });
      applyCompiled(res.chart, res.warnings);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleFile(file);
    }
  };

  const handleCompilePaste = async () => {
    if (!pasteText.trim()) {
      setErrorMsg('请先粘贴 ASCII 六线谱或 ChordPro 文本。');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await compileChartFromText({
        fileName: pasteName.trim() || 'custom-tab.txt',
        text: pasteText,
        defaultBpm,
      });
      applyCompiled(res.chart, res.warnings);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleLoadDemo = async (presetId: string) => {
    const preset = DEMO_CHART_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await compileChartFromText({
        fileName: preset.fileName,
        text: preset.content,
        defaultBpm,
        formatOverride: preset.format,
      });
      applyCompiled(res.chart, res.warnings);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSaveCurrent = async () => {
    if (!activeChart) return;
    await saveChart(activeChart);
    await refreshSaved();
    setSaveNotice(`已保存到本地曲库（IndexedDB）：${activeChart.meta.title}`);
  };

  const handleExportJson = () => {
    if (!activeChart) return;
    const blob = new Blob([JSON.stringify(activeChart, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeChart.meta.title.replace(/[^\w-]+/g, '_')}.gchart.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleStartPreview = async () => {
    if (!activeChart) return;
    const track = activeChart.tracks[selectedTrackIdx];
    if (!track || track.notes.length === 0) return;

    stopPreview();
    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtxCtor();
    previewCtxRef.current = ctx;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    await realGuitarPlayer.prepareTone(ctx, guitarTone, false);

    // Compute start time strictly AFTER async SF3 decoding finishes so notes never land in the past
    const startAtSec = ctx.currentTime + 0.15;
    const maxPreviewMs = 16000;
    const scaledTotalMs = Math.min(maxPreviewMs, scaleMsBySpeed(getTotalDurationMs(track.notes), speed));

    // Schedule metronome clicks using base tempoMap scaled by speed
    const beatMsBase = 60000 / (activeChart.tempoMap[0]?.bpm ?? 100);
    const scaledBeatSec = scaleMsBySpeed(beatMsBase, speed) / 1000;
    const numClicks = Math.ceil(scaledTotalMs / 1000 / scaledBeatSec);
    const beatsPerBar = activeChart.timeSignatures[0]?.numerator ?? 4;
    for (let i = 0; i < numClicks; i += 1) {
      scheduleClick(ctx, startAtSec + i * scaledBeatSec, i % beatsPerBar === 0, 0.55);
    }

    // Schedule real SF2 guitar notes & strummed chords anchored directly to AudioContext.currentTime
    for (const note of track.notes) {
      const scaledStartMs = scaleMsBySpeed(note.startMs, speed);
      if (scaledStartMs > maxPreviewMs) break;
      const whenSec = startAtSec + scaledStartMs / 1000;
      const durSec = Math.max(0.25, Math.min(2.2, scaleMsBySpeed(note.durationMs, speed) / 1000));
      if (note.kind === 'single') {
        realGuitarPlayer.scheduleNote(ctx, note.midi, {
          tone: guitarTone,
          whenSec,
          durationSec: durSec,
          volume: 0.78,
        });
      } else {
        realGuitarPlayer.scheduleChordStrum(ctx, note.midiPitches, {
          tone: guitarTone,
          whenSec,
          durationSec: durSec,
          volume: 0.78,
          strumDir: note.strumDir,
        });
      }
    }

    setIsPreviewing(true);
    previewStopTimerRef.current = window.setTimeout(() => {
      stopPreview();
    }, scaledTotalMs + 600);
  };

  const activeTrack = activeChart?.tracks[selectedTrackIdx] ?? null;
  const scaledDurationMs = activeTrack
    ? scaleMsBySpeed(getTotalDurationMs(activeTrack.notes), speed)
    : 0;
  const previewNotes = activeTrack ? activeTrack.notes.slice(0, 32) : [];

  return (
    <div className="page-stack">
      <section className="panel">
        <div className="panel-header">
          <h2>导入乐谱并编译 BPM 节奏谱面</h2>
          <span className="pill-summary">支持 GP / MusicXML / MXL / MIDI / ASCII Tab / ChordPro</span>
        </div>

        <div
          className={`dropzone ${dragging ? 'dragging' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
        >
          <input
            ref={fileInputRef}
            type="file"
            hidden
            accept=".gp,.gpx,.gp5,.gp4,.gp3,.xml,.musicxml,.mxl,.mid,.midi,.txt,.tab,.cho,.chordpro"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFile(file);
              e.target.value = '';
            }}
          />
          <strong>{loading ? '正在解析与编译谱面…' : '拖拽乐谱文件到此处，或点击选择文件'}</strong>
          <span>
            Guitar Pro (.gp / .gpx / .gp5 / .gp4 / .gp3) · MusicXML (.xml / .mxl) · MIDI (.mid) ·
            ASCII 六线谱 (.txt) · ChordPro (.cho)
          </span>
        </div>

        <div className="import-toolbar">
          <label className="control-field">
            <span>默认 BPM（文本谱缺省时）</span>
            <input
              type="number"
              className="num-input"
              min={40}
              max={240}
              value={defaultBpm}
              onChange={(e) => setDefaultBpm(Number(e.target.value) || 100)}
            />
          </label>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setPasteOpen((prev) => !prev)}
          >
            {pasteOpen ? '收起文本粘贴导入' : '粘贴文本乐谱导入'}
          </button>
        </div>

        {pasteOpen && (
          <div className="paste-box">
            <div className="paste-head">
              <input
                type="text"
                className="text-input"
                value={pasteName}
                onChange={(e) => setPasteName(e.target.value)}
                placeholder="文件名（如 my-riff.txt 或 song.cho）"
              />
              <button type="button" className="btn-primary" onClick={() => void handleCompilePaste()}>
                编译文本谱面
              </button>
            </div>
            <textarea
              className="paste-textarea"
              rows={7}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="在此粘贴 ASCII 六线谱或 ChordPro 文本…"
            />
          </div>
        )}

        <div className="demo-strip">
          <span className="demo-label">内置示例谱一键加载：</span>
          {DEMO_CHART_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="demo-pill"
              onClick={() => void handleLoadDemo(preset.id)}
              title={preset.description}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {errorMsg && <div className="alert-banner">{errorMsg}</div>}
      </section>

      {activeChart && activeTrack && (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2 className="chart-title">
                {activeChart.meta.title}
                <span className="format-badge">{activeChart.meta.sourceFormat.toUpperCase()}</span>
              </h2>
              {activeChart.meta.artist && <p className="chart-artist">{activeChart.meta.artist}</p>}
            </div>
            <div className="chart-actions">
              {onSelectPlayChart && (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => onSelectPlayChart(activeChart)}
                >
                  <IconPlay size={15} />
                  开始演奏
                </button>
              )}
              <button type="button" className="btn-secondary" onClick={handleExportJson}>
                <IconUpload size={14} />
                导出 .gchart.json
              </button>
              <button type="button" className="btn-secondary" onClick={() => void handleSaveCurrent()}>
                <IconCheck size={14} />
                保存到本地曲库
              </button>
            </div>
          </div>

          {saveNotice && <div className="success-banner">{saveNotice}</div>}

          {warnings.length > 0 && (
            <div className="warn-banner">
              {warnings.map((w, i) => (
                <div key={i}>⚠ {w}</div>
              ))}
            </div>
          )}

          <div className="chart-stats-grid">
            <div className="stat-chip">
              <span>BPM（当前倍率 {Math.round(speed * 100)}%）</span>
              <strong>{formatTempoSummary(activeChart, speed)}</strong>
            </div>
            <div className="stat-chip">
              <span>拍号</span>
              <strong>{formatTimeSigSummary(activeChart)}</strong>
            </div>
            <div className="stat-chip">
              <span>音符 / 和弦数</span>
              <strong>{activeTrack.notes.length}</strong>
            </div>
            <div className="stat-chip">
              <span>谱面总时长（变速后）</span>
              <strong>{formatMs(scaledDurationMs)}</strong>
            </div>
            <div className="stat-chip">
              <span>调弦 / 变调夹</span>
              <strong>Capo {activeChart.capo} · 6 弦</strong>
            </div>
          </div>

          <div className="preview-controls">
            <label className="control-field">
              <span>主演奏音轨</span>
              <select
                value={selectedTrackIdx}
                onChange={(e) => {
                  stopPreview();
                  setSelectedTrackIdx(Number(e.target.value));
                }}
              >
                {activeChart.tracks.map((t, idx) => (
                  <option key={t.id} value={idx}>
                    {t.name}（{t.notes.length} · {t.mode}）
                  </option>
                ))}
              </select>
            </label>

            <label className="control-field speed-field">
              <span>BPM 变速预览：{Math.round(speed * 100)}%（不改变目标音高）</span>
              <input
                type="range"
                min={0.5}
                max={1.5}
                step={0.05}
                value={speed}
                onChange={(e) => {
                  stopPreview();
                  setSpeed(Number(e.target.value));
                }}
              />
            </label>

            <button
              type="button"
              className={`btn-primary ${isPreviewing ? 'btn-stop' : ''}`}
              onClick={() => (isPreviewing ? stopPreview() : void handleStartPreview())}
            >
              <IconVolume size={15} />
              {isPreviewing ? '停止试听' : '真实吉他试听（前 16s）'}
            </button>

            {onChangeTone && (
              <label className="control-field">
                <span>试听音色</span>
                <select
                  value={guitarTone}
                  onChange={(e) => onChangeTone(e.target.value as GuitarToneId)}
                >
                  {GUITAR_TONE_PRESETS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="timeline-scroll" aria-label="6 弦谱面时间轴预览">
            <div className="timeline-grid">
              <div className="timeline-label-col">
                <div className="timeline-chord-header">和弦</div>
                {STRING_LABELS.map((lbl) => (
                  <div key={lbl} className="timeline-string-label">
                    {lbl}
                  </div>
                ))}
                <div className="timeline-time-label">时间</div>
              </div>

              {previewNotes.map((note) => {
                const scaledTime = scaleMsBySpeed(note.startMs, speed);
                return (
                  <div key={note.id} className="timeline-col">
                    <div className="timeline-chord-cell">
                      {note.kind === 'chord' ? (
                        <span className="chord-chip">{note.chordName}</span>
                      ) : (
                        <span className="chord-spacer" />
                      )}
                    </div>
                    {[1, 2, 3, 4, 5, 6].map((stringNum) => {
                      let fretText: string | null = null;
                      if (note.kind === 'single' && note.string === stringNum) {
                        fretText = String(note.fret);
                      } else if (note.kind === 'chord' && note.voicing) {
                        const f = note.voicing[6 - stringNum];
                        if (f !== null && f !== undefined) fretText = String(f);
                      }
                      return (
                        <div key={stringNum} className="timeline-lane-cell">
                          {fretText !== null && (
                            <span className={`fret-dot ${note.kind === 'chord' ? 'is-chord' : ''}`}>
                              {fretText}
                            </span>
                          )}
                        </div>
                      );
                    })}
                    <div className="timeline-time-cell">{formatMs(scaledTime)}</div>
                  </div>
                );
              })}
            </div>
          </div>
          {activeTrack.notes.length > previewNotes.length && (
            <p className="timeline-foot">
              仅预览前 {previewNotes.length} 个事件（共 {activeTrack.notes.length} 个）。
            </p>
          )}
        </section>
      )}

      <section className="panel">
        <div className="panel-header">
          <h2>本地曲库（IndexedDB 离线保存）</h2>
          <span className="pill-summary">{savedCharts.length} 首已保存</span>
        </div>

        {savedCharts.length === 0 ? (
          <p className="empty-hint">暂无已保存乐谱。导入文件或加载示例谱后点击“保存到本地曲库”。</p>
        ) : (
          <div className="saved-list">
            {savedCharts.map((item) => {
              const best = chartBests.find((b) => b.chartTitle === item.meta.title);
              return (
              <div key={item.id} className="saved-card">
                <div>
                  <strong>{item.meta.title}</strong>
                  <div className="saved-meta">
                    <span>{item.meta.sourceFormat.toUpperCase()}</span>
                    <span>{formatTempoSummary(item, 1)}</span>
                    <span>{item.tracks[0]?.notes.length ?? 0} 事件</span>
                    {best && (
                      <span className="best-badge">
                        最佳 {best.bestScore.toLocaleString()} · {best.bestAccuracyPct.toFixed(1)}%
                      </span>
                    )}
                  </div>
                </div>
                <div className="saved-actions">
                  {onSelectPlayChart && (
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => onSelectPlayChart(item)}
                    >
                      <IconPlay size={14} />
                      演奏
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => applyCompiled(item, [])}
                  >
                    加载预览
                  </button>
                  <button
                    type="button"
                    className="btn-secondary btn-danger-outline"
                    onClick={() => {
                      void deleteChart(item.id).then(refreshSaved);
                    }}
                  >
                    <IconTrash size={14} />
                    删除
                  </button>
                </div>
              </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
