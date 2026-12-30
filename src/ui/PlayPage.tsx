import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioClock, type MicCaptureController, type RawAudioFrame } from '../audio';
import { DEMO_CHART_PRESETS, compileChartFromText, type ChartDocument, type GuitarStringNumber } from '../chart';
import { findNearestGuitarString, midiToFreq } from '../dsp/musicTheory';
import { PluckOnsetDetector } from '../dsp/onsetDetector';
import { GuitarPitchDetector } from '../dsp/pitchDetector';
import { AdaptiveNoiseGate } from '../dsp/preprocess';
import type { DspFrame } from '../dsp/types';
import {
  MetronomeScheduler,
  RhythmJudgeEngine,
  buildBeatGrid,
  buildLoopBounds,
  buildMeasureTimeline,
  type GameStatsSnapshot,
  type JudgePreset,
} from '../game';
import {
  DEFAULT_HIGHWAY_CONFIG,
  renderHighway,
  type HighwayViewMode,
  type HitEffect,
} from '../render';
import { ResultPage } from './ResultPage';

export interface PlayPageProps {
  chart: ChartDocument | null;
  mic: MicCaptureController;
  isMicRunning: boolean;
  calibratedOffsetMs: number;
  noiseGateRms: number;
  a4Hz: number;
  selectedDeviceId: string | null;
  onStartMic: (deviceId?: string | null) => Promise<void>;
  subscribeFrames: (listener: (frame: RawAudioFrame) => void) => () => void;
  onBackToLibrary: () => void;
  onGoToCalibration: () => void;
  onChartLoaded: (chart: ChartDocument) => void;
  errorMsg: string | null;
}

type SessionMode = 'idle' | 'playing' | 'paused' | 'result';

export function PlayPage({
  chart,
  mic,
  isMicRunning,
  calibratedOffsetMs,
  noiseGateRms,
  a4Hz,
  selectedDeviceId,
  onStartMic,
  subscribeFrames,
  onBackToLibrary,
  onGoToCalibration,
  onChartLoaded,
  errorMsg,
}: PlayPageProps) {
  const [selectedTrackIdx, setSelectedTrackIdx] = useState(0);
  const [sessionMode, setSessionMode] = useState<SessionMode>('idle');
  const [speed, setSpeed] = useState(1.0);
  const [waitMode, setWaitMode] = useState(false);
  const [metronomeOn, setMetronomeOn] = useState(true);
  const [viewMode, setViewMode] = useState<HighwayViewMode>('horizontal');
  const [judgePreset, setJudgePreset] = useState<JudgePreset>('standard');
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [loopStartMeasure, setLoopStartMeasure] = useState(0);
  const [loopEndMeasure, setLoopEndMeasure] = useState(0);
  const [keyboardSim, setKeyboardSim] = useState(false);
  const [liveNoteLabel, setLiveNoteLabel] = useState<string>('--');
  const [stats, setStats] = useState<GameStatsSnapshot | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const clockRef = useRef(new AudioClock(calibratedOffsetMs));
  const simCtxRef = useRef<AudioContext | null>(null);
  const engineRef = useRef<RhythmJudgeEngine | null>(null);
  const metronomeRef = useRef(new MetronomeScheduler());
  const pitchDetectorRef = useRef<GuitarPitchDetector | null>(null);
  const onsetDetectorRef = useRef<PluckOnsetDetector | null>(null);
  const gateRef = useRef<AdaptiveNoiseGate | null>(null);
  const hitEffectsRef = useRef<HitEffect[]>([]);
  const livePitchRef = useRef<{ string: GuitarStringNumber | null; noteName: string | null }>({
    string: null,
    noteName: null,
  });
  const frozenRef = useRef<{ isFrozen: boolean; frozenMs: number | null; activeId: string | null }>({
    isFrozen: false,
    frozenMs: null,
    activeId: null,
  });

  const activeTrack = chart?.tracks[selectedTrackIdx] ?? chart?.tracks[0] ?? null;

  const totalMeasures = useMemo(() => {
    if (!activeTrack || activeTrack.notes.length === 0) return 1;
    return Math.max(...activeTrack.notes.map((n) => n.measureIndex)) + 1;
  }, [activeTrack]);

  const measures = useMemo(() => {
    if (!chart) return [];
    return buildMeasureTimeline(chart.ppq, chart.tempoMap, chart.timeSignatures, totalMeasures);
  }, [chart, totalMeasures]);

  const maxSongMs = useMemo(() => {
    if (!activeTrack || activeTrack.notes.length === 0) return 4000;
    return Math.max(...activeTrack.notes.map((n) => n.startMs + n.durationMs)) + 1200;
  }, [activeTrack]);

  const loopBounds = useMemo(
    () => buildLoopBounds(measures, loopStartMeasure, loopEndMeasure, loopEnabled),
    [measures, loopStartMeasure, loopEndMeasure, loopEnabled],
  );

  // Auto-load demo ASCII riff if no chart has been selected yet.
  useEffect(() => {
    if (chart) return;
    const preset = DEMO_CHART_PRESETS[0];
    void compileChartFromText({
      fileName: preset.fileName,
      text: preset.content,
      formatOverride: preset.format,
    }).then((res) => onChartLoaded(res.chart));
  }, [chart, onChartLoaded]);

  // Reset track & loop range when chart changes.
  useEffect(() => {
    setSelectedTrackIdx(0);
    setLoopStartMeasure(0);
    setLoopEndMeasure(Math.max(0, totalMeasures - 1));
    setSessionMode('idle');
    setStats(null);
  }, [chart?.id]);

  // Keep loop end valid when track changes.
  useEffect(() => {
    setLoopEndMeasure((prev) => Math.min(Math.max(0, totalMeasures - 1), Math.max(prev, 0)));
  }, [totalMeasures]);

  // Rebuild judge engine & metronome beat grid when active track changes.
  useEffect(() => {
    if (!chart || !activeTrack) {
      engineRef.current = null;
      return;
    }
    engineRef.current = new RhythmJudgeEngine(activeTrack.notes, judgePreset, waitMode);
    metronomeRef.current.setBeats(
      buildBeatGrid(chart.ppq, chart.tempoMap, chart.timeSignatures, maxSongMs),
    );
    metronomeRef.current.setEnabled(metronomeOn);
    hitEffectsRef.current = [];
    frozenRef.current = { isFrozen: false, frozenMs: null, activeId: null };
    setStats(engineRef.current.getSnapshot());
  }, [chart, activeTrack, maxSongMs]);

  useEffect(() => {
    clockRef.current.setOffsetMs(calibratedOffsetMs);
  }, [calibratedOffsetMs]);

  useEffect(() => {
    engineRef.current?.setWaitMode(waitMode);
    if (!waitMode) {
      frozenRef.current = { isFrozen: false, frozenMs: null, activeId: null };
    }
  }, [waitMode]);

  useEffect(() => {
    engineRef.current?.setPreset(judgePreset);
  }, [judgePreset]);

  useEffect(() => {
    metronomeRef.current.setEnabled(metronomeOn);
  }, [metronomeOn]);

  useEffect(() => {
    if (!pitchDetectorRef.current) {
      pitchDetectorRef.current = new GuitarPitchDetector({
        frameSize: 2048,
        minRms: noiseGateRms,
        a4Hz,
      });
    } else {
      pitchDetectorRef.current.setA4Hz(a4Hz);
      pitchDetectorRef.current.setMinRms(noiseGateRms);
    }
    if (!onsetDetectorRef.current) {
      onsetDetectorRef.current = new PluckOnsetDetector({ fftSize: 1024, minRms: noiseGateRms });
    } else {
      onsetDetectorRef.current.setMinRms(noiseGateRms);
    }
    if (!gateRef.current) {
      gateRef.current = new AdaptiveNoiseGate({ minGateRms: noiseGateRms });
    }
  }, [a4Hz, noiseGateRms]);

  const getActiveAudioCtx = useCallback((): AudioContext => {
    const micCtx = mic.getAudioContext();
    if (micCtx && micCtx.state !== 'closed') return micCtx;
    if (!simCtxRef.current || simCtxRef.current.state === 'closed') {
      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      simCtxRef.current = new AudioCtxCtor();
    }
    return simCtxRef.current;
  }, [mic]);

  const handleJudgeEvents = useCallback((events: ReturnType<RhythmJudgeEngine['processFrame']>['events']) => {
    if (events.length === 0) return;
    const nowMs = performance.now();
    for (const ev of events) {
      hitEffectsRef.current.push({
        string: ev.string,
        grade: ev.grade,
        label: ev.label,
        deltaMs: ev.deltaMs,
        createdAtMs: nowMs,
      });
    }
    if (hitEffectsRef.current.length > 24) {
      hitEffectsRef.current = hitEffectsRef.current.slice(-24);
    }
  }, []);

  // Process incoming real mic frames
  useEffect(() => {
    const unsubscribe = subscribeFrames((frame) => {
      const gate = gateRef.current!;
      const pitchDetector = pitchDetectorRef.current!;
      const onsetDetector = onsetDetectorRef.current!;

      const gateRes = gate.evaluate(frame.rms);
      pitchDetector.setMinRms(gateRes.thresholdRms);
      onsetDetector.setMinRms(gateRes.thresholdRms);

      const onset = gateRes.isSilent
        ? null
        : onsetDetector.detect(frame.samples, frame.audioTimeSec, frame.rms);
      const pitch = gateRes.isSilent
        ? null
        : pitchDetector.detect(frame.samples, frame.sampleRate, frame.rms);

      if (pitch) {
        const nearest = findNearestGuitarString(pitch.freqHz);
        livePitchRef.current = { string: nearest.string.stringNumber, noteName: pitch.noteName };
        setLiveNoteLabel(`${pitch.noteName} · ${pitch.freqHz.toFixed(0)}Hz`);
      } else {
        livePitchRef.current = { string: null, noteName: null };
      }

      if (sessionMode !== 'playing' || !engineRef.current || keyboardSim) return;

      const dspFrame: DspFrame = {
        audioTimeSec: frame.audioTimeSec,
        rms: frame.rms,
        isSilent: gateRes.isSilent,
        pitch,
        onset,
        chord: null,
      };

      const judgeTimeMs = frozenRef.current.isFrozen && frozenRef.current.frozenMs !== null
        ? frozenRef.current.frozenMs
        : clockRef.current.getJudgeTimeMs(frame.audioTimeSec);

      const res = engineRef.current.processFrame(dspFrame, judgeTimeMs, speed);
      handleJudgeEvents(res.events);

      const ctx = mic.getAudioContext();
      if (ctx) {
        if (res.shouldFreezeClock && !frozenRef.current.isFrozen) {
          clockRef.current.pause(ctx.currentTime);
        } else if (!res.shouldFreezeClock && frozenRef.current.isFrozen) {
          clockRef.current.resume(ctx.currentTime);
        }
      }
      frozenRef.current = {
        isFrozen: res.shouldFreezeClock,
        frozenMs: res.frozenAtSongMs,
        activeId: res.activeTargetNoteId,
      };
    });

    return unsubscribe;
  }, [subscribeFrames, sessionMode, keyboardSim, speed, mic, handleJudgeEvents]);

  // Keyboard simulation mode (keys 1-6 or Space trigger a simulated matching note for guitar-free testing)
  useEffect(() => {
    if (!keyboardSim || sessionMode !== 'playing') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || !engineRef.current) return;
      const key = e.key;
      if (key !== ' ' && !['1', '2', '3', '4', '5', '6'].includes(key)) return;
      e.preventDefault();

      const ctx = getActiveAudioCtx();
      const judgeTimeMs =
        frozenRef.current.isFrozen && frozenRef.current.frozenMs !== null
          ? frozenRef.current.frozenMs
          : clockRef.current.getJudgeTimeMs(ctx.currentTime);
      const snap = engineRef.current.getSnapshot();
      const target = snap.noteStates.find(
        (s) => s.status === 'upcoming' && Math.abs(s.note.startMs - judgeTimeMs) <= 220,
      ) ?? snap.noteStates.find((s) => s.status === 'upcoming');

      if (!target) return;
      const midi = target.note.kind === 'single' ? target.note.midi : (target.note.midiPitches[0] ?? 40);
      const dspFrame: DspFrame = {
        audioTimeSec: ctx.currentTime,
        rms: 0.25,
        isSilent: false,
        pitch: { freqHz: midiToFreq(midi), clarity: 0.99, midiFloat: midi, noteName: 'SIM' },
        onset: { strength: 1, spectralFlux: 2, hfc: 2, rmsDelta: 0.2 },
        chord: null,
      };

      const res1 = engineRef.current.processFrame(dspFrame, judgeTimeMs, speed);
      handleJudgeEvents(res1.events);
      if (waitMode && res1.events.length === 0) {
        const res2 = engineRef.current.processFrame(dspFrame, judgeTimeMs, speed);
        handleJudgeEvents(res2.events);
        if (!res2.shouldFreezeClock && frozenRef.current.isFrozen) {
          clockRef.current.resume(ctx.currentTime);
        }
        frozenRef.current = {
          isFrozen: res2.shouldFreezeClock,
          frozenMs: res2.frozenAtSongMs,
          activeId: res2.activeTargetNoteId,
        };
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [keyboardSim, sessionMode, getActiveAudioCtx, speed, waitMode, handleJudgeEvents]);

  // 60 FPS Canvas & clock loop
  useEffect(() => {
    let rafId = 0;
    let lastHudUpdate = 0;

    const tick = () => {
      const canvas = canvasRef.current;
      const engine = engineRef.current;

      if (canvas && engine) {
        const ctx2d = canvas.getContext('2d');
        if (ctx2d) {
          const dpr = window.devicePixelRatio || 1;
          const cssW = canvas.clientWidth || 800;
          const cssH = canvas.clientHeight || 340;
          if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
            canvas.width = Math.round(cssW * dpr);
            canvas.height = Math.round(cssH * dpr);
          }
          ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);

          const audioCtx = mic.getAudioContext() ?? simCtxRef.current;
          const nowAudioSec = audioCtx?.currentTime ?? 0;

          let songTimeMs = frozenRef.current.isFrozen && frozenRef.current.frozenMs !== null
            ? frozenRef.current.frozenMs
            : clockRef.current.getRawSongTimeMs(nowAudioSec);

          if (sessionMode === 'playing' && audioCtx) {
            if (!frozenRef.current.isFrozen) {
              metronomeRef.current.update(audioCtx, songTimeMs, speed, 150);

              // Run idle miss-check tick even during silent mic frames
              const idleFrame: DspFrame = {
                audioTimeSec: nowAudioSec,
                rms: 0,
                isSilent: true,
                pitch: null,
                onset: null,
                chord: null,
              };
              const idleRes = engine.processFrame(
                idleFrame,
                clockRef.current.getJudgeTimeMs(nowAudioSec),
                speed,
              );
              handleJudgeEvents(idleRes.events);
              if (idleRes.shouldFreezeClock && !frozenRef.current.isFrozen) {
                clockRef.current.pause(nowAudioSec);
                frozenRef.current = {
                  isFrozen: true,
                  frozenMs: idleRes.frozenAtSongMs,
                  activeId: idleRes.activeTargetNoteId,
                };
              } else {
                frozenRef.current.activeId = idleRes.activeTargetNoteId;
              }
            }

            // A-B Loop wrap-around
            if (loopBounds.enabled && songTimeMs >= loopBounds.endMs) {
              engine.resetRange(loopBounds.startMs, loopBounds.endMs);
              clockRef.current.start(nowAudioSec, loopBounds.startMs);
              metronomeRef.current.resetToSongMs(loopBounds.startMs);
              frozenRef.current = { isFrozen: false, frozenMs: null, activeId: null };
              songTimeMs = loopBounds.startMs;
            } else if (!loopBounds.enabled && songTimeMs >= maxSongMs) {
              clockRef.current.pause(nowAudioSec);
              setStats(engine.getSnapshot());
              setSessionMode('result');
            }
          }

          const nowMs = performance.now();
          hitEffectsRef.current = hitEffectsRef.current.filter((fx) => nowMs - fx.createdAtMs <= 550);

          const snap = engine.getSnapshot();
          renderHighway({
            ctx: ctx2d,
            width: cssW,
            height: cssH,
            viewMode,
            songTimeMs,
            speed,
            lookaheadMs: DEFAULT_HIGHWAY_CONFIG.lookaheadMs,
            noteStates: snap.noteStates,
            measures,
            loopBounds,
            livePitchString: livePitchRef.current.string,
            livePitchNoteName: livePitchRef.current.noteName,
            activeTargetNoteId: frozenRef.current.activeId,
            isFrozen: frozenRef.current.isFrozen,
            hitEffects: hitEffectsRef.current,
            nowMs,
          });

          if (nowMs - lastHudUpdate >= 80) {
            lastHudUpdate = nowMs;
            setStats(snap);
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [mic, sessionMode, speed, viewMode, measures, loopBounds, maxSongMs, handleJudgeEvents]);

  useEffect(() => {
    return () => {
      if (simCtxRef.current && simCtxRef.current.state !== 'closed') {
        void simCtxRef.current.close().catch(() => undefined);
      }
    };
  }, []);

  const startPlay = async () => {
    if (!engineRef.current) return;
    if (!keyboardSim && !isMicRunning) {
      await onStartMic(selectedDeviceId);
    }
    const ctx = getActiveAudioCtx();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const startMs = loopBounds.enabled ? loopBounds.startMs : 0;
    engineRef.current.resetAll();
    if (loopBounds.enabled) {
      engineRef.current.resetRange(loopBounds.startMs, loopBounds.endMs);
    }
    clockRef.current.setSpeed(ctx.currentTime, speed);
    clockRef.current.setOffsetMs(calibratedOffsetMs);
    clockRef.current.start(ctx.currentTime, startMs);
    metronomeRef.current.resetToSongMs(startMs);
    pitchDetectorRef.current?.reset();
    onsetDetectorRef.current?.reset();
    hitEffectsRef.current = [];
    frozenRef.current = { isFrozen: false, frozenMs: null, activeId: null };
    setSessionMode('playing');
  };

  const togglePause = () => {
    const ctx = getActiveAudioCtx();
    if (sessionMode === 'playing') {
      clockRef.current.pause(ctx.currentTime);
      setSessionMode('paused');
    } else if (sessionMode === 'paused') {
      clockRef.current.resume(ctx.currentTime);
      metronomeRef.current.resetToSongMs(clockRef.current.getRawSongTimeMs(ctx.currentTime));
      setSessionMode('playing');
    }
  };

  const handleSpeedChange = (nextSpeed: number) => {
    const ctx = getActiveAudioCtx();
    clockRef.current.setSpeed(ctx.currentTime, nextSpeed);
    setSpeed(nextSpeed);
  };

  const handleFinishEarly = () => {
    const ctx = getActiveAudioCtx();
    clockRef.current.pause(ctx.currentTime);
    if (engineRef.current) {
      setStats(engineRef.current.getSnapshot());
    }
    setSessionMode('result');
  };

  if (sessionMode === 'result' && chart && activeTrack && stats) {
    return (
      <ResultPage
        title={chart.meta.title}
        trackName={activeTrack.name}
        speed={speed}
        stats={stats}
        onRetry={() => void startPlay()}
        onBackToLibrary={onBackToLibrary}
        onGoToCalibration={onGoToCalibration}
      />
    );
  }

  return (
    <div className="page-stack">
      <section className="panel play-hud">
        <div className="play-hud-top">
          <div>
            <h2 className="chart-title">
              {chart?.meta.title ?? '加载示例谱中…'}
              {activeTrack && <span className="format-badge">{activeTrack.mode.toUpperCase()}</span>}
            </h2>
            <p className="chart-artist">
              主时钟补偿 {Math.round(calibratedOffsetMs)} ms · 实时识别：{liveNoteLabel}
            </p>
          </div>
          <div className="hud-scores">
            <div className="hud-stat">
              <span>SCORE</span>
              <strong>{(stats?.score ?? 0).toLocaleString()}</strong>
            </div>
            <div className="hud-stat">
              <span>COMBO</span>
              <strong>{stats?.combo ?? 0}</strong>
            </div>
            <div className="hud-stat">
              <span>ACC</span>
              <strong>{(stats?.accuracyPct ?? 100).toFixed(1)}%</strong>
            </div>
          </div>
        </div>

        <div className="play-toolbar">
          {sessionMode === 'idle' ? (
            <button type="button" className="btn-primary" onClick={() => void startPlay()}>
              开始演奏 ▶
            </button>
          ) : (
            <>
              <button type="button" className="btn-primary" onClick={togglePause}>
                {sessionMode === 'playing' ? '暂停 ⏸' : '继续 ▶'}
              </button>
              <button type="button" className="btn-secondary" onClick={() => void startPlay()}>
                重开
              </button>
              <button type="button" className="btn-secondary" onClick={handleFinishEarly}>
                结束结算
              </button>
            </>
          )}

          {chart && chart.tracks.length > 1 && (
            <label className="control-field">
              <span>音轨</span>
              <select
                value={selectedTrackIdx}
                onChange={(e) => setSelectedTrackIdx(Number(e.target.value))}
              >
                {chart.tracks.map((t, i) => (
                  <option key={t.id} value={i}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="control-field">
            <span>速度 {Math.round(speed * 100)}%</span>
            <input
              type="range"
              min={0.5}
              max={1.5}
              step={0.05}
              value={speed}
              onChange={(e) => handleSpeedChange(Number(e.target.value))}
            />
          </label>

          <label className="control-field">
            <span>判定</span>
            <select
              value={judgePreset}
              onChange={(e) => setJudgePreset(e.target.value as JudgePreset)}
            >
              <option value="lenient">宽松 (±65ms)</option>
              <option value="standard">标准 (±45ms)</option>
              <option value="strict">严格 (±30ms)</option>
            </select>
          </label>

          <div className="toggle-chips">
            <button
              type="button"
              className={`chip-toggle ${waitMode ? 'active' : ''}`}
              onClick={() => setWaitMode((v) => !v)}
            >
              等待模式
            </button>
            <button
              type="button"
              className={`chip-toggle ${metronomeOn ? 'active' : ''}`}
              onClick={() => setMetronomeOn((v) => !v)}
            >
              节拍器
            </button>
            <button
              type="button"
              className={`chip-toggle ${viewMode === 'vertical' ? 'active' : ''}`}
              onClick={() => setViewMode((m) => (m === 'horizontal' ? 'vertical' : 'horizontal'))}
            >
              {viewMode === 'horizontal' ? '横向六线谱' : '下落式轨道'}
            </button>
            <button
              type="button"
              className={`chip-toggle ${keyboardSim ? 'active' : ''}`}
              onClick={() => setKeyboardSim((v) => !v)}
              title="无吉他时可使用键盘 Space / 1-6 模拟击弦测试判定"
            >
              键盘模拟
            </button>
          </div>
        </div>

        <div className="loop-bar">
          <button
            type="button"
            className={`chip-toggle ${loopEnabled ? 'active' : ''}`}
            onClick={() => setLoopEnabled((v) => !v)}
          >
            A-B 段落循环 {loopEnabled ? 'ON' : 'OFF'}
          </button>
          <label className="loop-select">
            <span>A 小节</span>
            <select
              value={loopStartMeasure}
              onChange={(e) => {
                const v = Number(e.target.value);
                setLoopStartMeasure(v);
                if (v > loopEndMeasure) setLoopEndMeasure(v);
              }}
            >
              {Array.from({ length: totalMeasures }, (_, i) => (
                <option key={i} value={i}>
                  第 {i + 1} 小节
                </option>
              ))}
            </select>
          </label>
          <label className="loop-select">
            <span>B 小节</span>
            <select
              value={loopEndMeasure}
              onChange={(e) => setLoopEndMeasure(Math.max(loopStartMeasure, Number(e.target.value)))}
            >
              {Array.from({ length: totalMeasures }, (_, i) => (
                <option key={i} value={i} disabled={i < loopStartMeasure}>
                  第 {i + 1} 小节
                </option>
              ))}
            </select>
          </label>
          {keyboardSim && (
            <span className="pill-summary">测试模式已开启：按空格键或 1–6 模拟击中音符</span>
          )}
        </div>

        {errorMsg && <div className="alert-banner">{errorMsg}</div>}
      </section>

      <section className="panel highway-panel">
        <canvas ref={canvasRef} className="highway-canvas" />
      </section>
    </div>
  );
}
