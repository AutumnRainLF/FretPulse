import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioClock,
  BackingTrackScheduler,
  ScreenWakeLockController,
  playJudgeFeedbackSfx,
  realGuitarPlayer,
  type GuitarToneId,
  type MicCaptureController,
  type RawAudioFrame,
  type ReverbPresetId,
} from '../audio';
import {
  DEMO_CHART_PRESETS,
  compileChartFromText,
  computeVoicingMidiPitches,
  lookupChordVoicingOptions,
  type ChartDocument,
  type ChordChartNote,
  type GuitarStringNumber,
} from '../chart';
import { CORE_CHORD_NAMES, GuitarChordDetector } from '../dsp/chordDetector';
import {
  applyTuningAndCapoToNotes,
  buildGuitarStringSpecs,
  findNearestGuitarString,
  getTuningPreset,
  midiToFreq,
  type TuningPresetId,
} from '../dsp/musicTheory';
import { PluckOnsetDetector } from '../dsp/onsetDetector';
import { GuitarPitchDetector } from '../dsp/pitchDetector';
import { AdaptiveNoiseGate } from '../dsp/preprocess';
import type { ChordEstimate, DspFrame } from '../dsp/types';
import {
  MetronomeScheduler,
  RhythmJudgeEngine,
  buildBeatGrid,
  buildLoopBounds,
  buildLoopRenderSlice,
  buildMeasureTimeline,
  type GameStatsSnapshot,
  type JudgeGrade,
  type JudgePreset,
  type MetronomeStyle,
} from '../game';
import {
  DEFAULT_HIGHWAY_CONFIG,
  Highway3DRenderer,
  renderHighway,
  type CameraAnglePreset,
  type HighwayViewMode,
  type HitEffect,
} from '../render';
import {
  savePracticeRecord,
  type GraphicsQuality,
  type RenderEngineMode,
  type ThemeId,
} from '../storage';
import { ChordDiagramCard, ChordSvg } from './ChordDiagramCard';
import {
  IconCamera,
  IconCube,
  IconDrum,
  IconFlag,
  IconLayers,
  IconMaximize,
  IconMetronome,
  IconMinimize,
  IconPause,
  IconPlay,
  IconRestart,
  IconSliders,
  IconSpark,
} from './Icons';
import { ModalDialog } from './ModalDialog';
import { ResultPage } from './ResultPage';

export interface PlayPageProps {
  chart: ChartDocument | null;
  mic: MicCaptureController;
  isMicRunning: boolean;
  calibratedOffsetMs: number;
  noiseGateRms: number;
  a4Hz: number;
  selectedDeviceId: string | null;
  guitarTone: GuitarToneId;
  reverbPreset: ReverbPresetId;
  reverbMix: number;
  metronomeStyle: MetronomeStyle;
  backingEnabled: boolean;
  backingVolume: number;
  metronomeVolume: number;
  sfxVolume: number;
  renderEngine: RenderEngineMode;
  graphicsQuality: GraphicsQuality;
  cameraPreset: CameraAnglePreset;
  immersivePlay: boolean;
  tuningPreset: TuningPresetId;
  capoFret: number;
  theme: ThemeId;
  onStartMic: (deviceId?: string | null) => Promise<void>;
  subscribeFrames: (listener: (frame: RawAudioFrame) => void) => () => void;
  onBackToLibrary: () => void;
  onGoToCalibration: () => void;
  onChartLoaded: (chart: ChartDocument) => void;
  onChangeReverbPreset: (preset: ReverbPresetId) => void;
  onChangeReverbMix: (mix: number) => void;
  onChangeMetronomeStyle: (style: MetronomeStyle) => void;
  onChangeBackingEnabled: (enabled: boolean) => void;
  onChangeBackingVolume: (vol: number) => void;
  onChangeMetronomeVolume: (vol: number) => void;
  onChangeSfxVolume: (vol: number) => void;
  onChangeRenderEngine: (engine: RenderEngineMode) => void;
  onChangeQuality: (quality: GraphicsQuality) => void;
  onChangeCameraPreset: (preset: CameraAnglePreset) => void;
  onChangeImmersivePlay: (enabled: boolean) => void;
  onPlayingStateChange?: (isPlaying: boolean) => void;
  onRecordSaved: (chartTitle: string, score: number) => Promise<boolean>;
  errorMsg: string | null;
}

type SessionMode = 'idle' | 'playing' | 'paused' | 'result';
type PracticeFilter = 'all' | 'single' | 'chord';

const LEAD_IN_MEASURES = 1;

function computeRank(accuracyPct: number): 'S' | 'A' | 'B' | 'C' | 'D' {
  if (accuracyPct >= 95) return 'S';
  if (accuracyPct >= 88) return 'A';
  if (accuracyPct >= 78) return 'B';
  if (accuracyPct >= 65) return 'C';
  return 'D';
}

export function PlayPage({
  chart,
  mic,
  isMicRunning,
  calibratedOffsetMs,
  noiseGateRms,
  a4Hz,
  selectedDeviceId,
  guitarTone,
  reverbPreset,
  reverbMix,
  metronomeStyle,
  backingEnabled,
  backingVolume,
  metronomeVolume,
  sfxVolume,
  renderEngine,
  graphicsQuality,
  cameraPreset,
  immersivePlay,
  tuningPreset,
  capoFret,
  theme,
  onStartMic,
  subscribeFrames,
  onBackToLibrary,
  onGoToCalibration,
  onChartLoaded,
  onChangeReverbPreset,
  onChangeReverbMix,
  onChangeMetronomeStyle,
  onChangeBackingEnabled,
  onChangeBackingVolume,
  onChangeMetronomeVolume,
  onChangeSfxVolume,
  onChangeRenderEngine,
  onChangeQuality,
  onChangeCameraPreset,
  onChangeImmersivePlay,
  onPlayingStateChange,
  onRecordSaved,
  errorMsg,
}: PlayPageProps) {
  const [selectedTrackIdx, setSelectedTrackIdx] = useState(0);
  const [practiceFilter, setPracticeFilter] = useState<PracticeFilter>('all');
  const [sessionMode, setSessionMode] = useState<SessionMode>('idle');
  const [speed, setSpeed] = useState(1.0);
  const [waitMode, setWaitMode] = useState(false);
  const [metronomeOn, setMetronomeOn] = useState(true);
  const [viewMode, setViewMode] = useState<HighwayViewMode>('vertical');
  const [judgePreset, setJudgePreset] = useState<JudgePreset>('standard');
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [loopStartMeasure, setLoopStartMeasure] = useState(0);
  const [loopEndMeasure, setLoopEndMeasure] = useState(0);
  const [keyboardSim, setKeyboardSim] = useState(false);
  const [showMixer, setShowMixer] = useState(false);
  const [liveNoteLabel, setLiveNoteLabel] = useState<string>('--');
  const [liveChord, setLiveChord] = useState<ChordEstimate | null>(null);
  const [liveChroma, setLiveChroma] = useState<Float32Array>(() => new Float32Array(12));
  const [stats, setStats] = useState<GameStatsSnapshot | null>(null);
  const [isNewBest, setIsNewBest] = useState(false);
  const [webglError, setWebglError] = useState(false);
  const [countInBanner, setCountInBanner] = useState<{
    bar: number;
    totalBars: number;
    beat: number;
  } | null>(null);
  const [progressSongMs, setProgressSongMs] = useState(0);
  const [lastJudgeDisplay, setLastJudgeDisplay] = useState<{
    id: number;
    grade: JudgeGrade;
    deltaMs: number;
    label: string;
  } | null>(null);
  const judgeSeqRef = useRef(0);
  const judgeClearTimerRef = useRef<number | null>(null);
  const [selectedVoicings, setSelectedVoicings] = useState<Record<string, string>>({});
  const [showFingers, setShowFingers] = useState(true);

  const canvas2dRef = useRef<HTMLCanvasElement | null>(null);
  const canvas3dRef = useRef<HTMLCanvasElement | null>(null);
  const renderer3dRef = useRef<Highway3DRenderer | null>(null);

  const clockRef = useRef(new AudioClock(calibratedOffsetMs));
  const simCtxRef = useRef<AudioContext | null>(null);
  const engineRef = useRef<RhythmJudgeEngine | null>(null);
  const engineKeyRef = useRef<string | null>(null);
  const metronomeRef = useRef(new MetronomeScheduler());
  const backingRef = useRef(new BackingTrackScheduler());
  const pitchDetectorRef = useRef<GuitarPitchDetector | null>(null);
  const onsetDetectorRef = useRef<PluckOnsetDetector | null>(null);
  const chordDetectorRef = useRef<GuitarChordDetector | null>(null);
  const gateRef = useRef<AdaptiveNoiseGate | null>(null);
  const wakeLockRef = useRef<ScreenWakeLockController | null>(null);
  const hitEffectsRef = useRef<HitEffect[]>([]);
  const lastLiveUiRef = useRef(0);
  const recordSavedForRunRef = useRef(false);
  const playStartWallRef = useRef(0);
  const sfxVolRef = useRef(sfxVolume);
  const metroVolRef = useRef(metronomeVolume);
  sfxVolRef.current = sfxVolume;
  metroVolRef.current = metronomeVolume;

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
  const effectiveEngine: RenderEngineMode = renderEngine === '3d' && !webglError ? '3d' : '2d';

  const filteredNotes = useMemo(() => {
    if (!activeTrack) return [];
    if (practiceFilter === 'single') return activeTrack.notes.filter((n) => n.kind === 'single');
    if (practiceFilter === 'chord') return activeTrack.notes.filter((n) => n.kind === 'chord');
    return activeTrack.notes;
  }, [activeTrack, practiceFilter]);

  const activeTuningSpec = useMemo(() => getTuningPreset(tuningPreset), [tuningPreset]);

  const effectiveNotes = useMemo(() => {
    const transposed = applyTuningAndCapoToNotes(filteredNotes, tuningPreset, capoFret);
    if (Object.keys(selectedVoicings).length === 0) return transposed;
    return transposed.map((note) => {
      if (note.kind !== 'chord') return note;
      const chosenId = selectedVoicings[note.chordName];
      if (!chosenId) return note;
      const opts = lookupChordVoicingOptions(note.chordName, activeTuningSpec.midi);
      const chosen = opts.find((o) => o.id === chosenId);
      if (!chosen) return note;
      return {
        ...note,
        voicing: chosen.voicing,
        midiPitches: computeVoicingMidiPitches(chosen.voicing, activeTuningSpec.midi, capoFret),
      };
    });
  }, [filteredNotes, tuningPreset, capoFret, selectedVoicings, activeTuningSpec.midi]);

  const activeStringSpecs = useMemo(
    () => buildGuitarStringSpecs(tuningPreset, capoFret, a4Hz),
    [tuningPreset, capoFret, a4Hz],
  );
  const activeStringSpecsRef = useRef(activeStringSpecs);
  activeStringSpecsRef.current = activeStringSpecs;
  const activeStringLabels = useMemo(
    () =>
      activeStringSpecs.map(
        (s) => `${s.stringNumber}${s.stringNumber === 1 ? s.noteName.replace(/\d+$/, '').toLowerCase() : s.noteName.replace(/\d+$/, '')}`,
      ),
    [activeStringSpecs],
  );

  const hasChords = useMemo(
    () => filteredNotes.some((n) => n.kind === 'chord'),
    [filteredNotes],
  );
  const hasMixed = useMemo(
    () =>
      Boolean(
        activeTrack &&
          activeTrack.notes.some((n) => n.kind === 'single') &&
          activeTrack.notes.some((n) => n.kind === 'chord'),
      ),
    [activeTrack],
  );

  const totalMeasures = useMemo(() => {
    if (!activeTrack || activeTrack.notes.length === 0) return 1;
    return Math.max(...activeTrack.notes.map((n) => n.measureIndex)) + 1;
  }, [activeTrack]);

  const measures = useMemo(() => {
    if (!chart) return [];
    return buildMeasureTimeline(chart.ppq, chart.tempoMap, chart.timeSignatures, totalMeasures);
  }, [chart, totalMeasures]);

  const loopBounds = useMemo(
    () => buildLoopBounds(measures, loopStartMeasure, loopEndMeasure, loopEnabled),
    [measures, loopStartMeasure, loopEndMeasure, loopEnabled],
  );

  const leadInInfo = useMemo(() => {
    const firstBpm = chart?.tempoMap[0]?.bpm ?? 100;
    const firstTs = chart?.timeSignatures[0] ?? { tick: 0, numerator: 4, denominator: 4 };
    const beatsPerBar = Math.max(1, firstTs.numerator);
    const beatMs = (60000 / Math.max(20, firstBpm)) * (4 / Math.max(1, firstTs.denominator));
    const measureMs = beatsPerBar * beatMs;
    return {
      beatsPerBar,
      beatMs,
      measureMs,
      totalMs: LEAD_IN_MEASURES * measureMs,
    };
  }, [chart]);

  const loopLeadIn = useMemo(() => {
    if (loopBounds.enabled && loopBounds.startMeasure > 0 && measures[loopBounds.startMeasure - 1]) {
      const prev = measures[loopBounds.startMeasure - 1];
      const measureMs = Math.max(100, loopBounds.startMs - prev.startMs);
      const beatsPerBar = Math.max(1, prev.numerator);
      return {
        startMs: prev.startMs,
        beatsPerBar,
        beatMs: measureMs / beatsPerBar,
        measureMs,
        totalMs: measureMs,
      };
    }
    return {
      startMs: -leadInInfo.totalMs,
      beatsPerBar: leadInInfo.beatsPerBar,
      beatMs: leadInInfo.beatMs,
      measureMs: leadInInfo.measureMs,
      totalMs: leadInInfo.totalMs,
    };
  }, [loopBounds, measures, leadInInfo]);

  const displayMeasures = useMemo(() => {
    if (!chart) return measures;
    const firstTs = chart.timeSignatures[0] ?? { tick: 0, numerator: 4, denominator: 4 };
    if (loopBounds.enabled && loopBounds.startMeasure > 0) {
      const leadBar = {
        measureIndex: -1,
        startTick: -1,
        endTick: 0,
        startMs: loopLeadIn.startMs,
        endMs: loopBounds.startMs,
        numerator: loopLeadIn.beatsPerBar,
        denominator: firstTs.denominator,
      };
      return [leadBar, ...measures];
    }
    const measureTicks = Math.round(chart.ppq * leadInInfo.beatsPerBar * (4 / Math.max(1, firstTs.denominator)));
    const leadInBars = Array.from({ length: LEAD_IN_MEASURES }, (_, i) => {
      const idx = -LEAD_IN_MEASURES + i; // -1
      return {
        measureIndex: idx,
        startTick: idx * measureTicks,
        endTick: (idx + 1) * measureTicks,
        startMs: idx * leadInInfo.measureMs,
        endMs: (idx + 1) * leadInInfo.measureMs,
        numerator: firstTs.numerator,
        denominator: firstTs.denominator,
      };
    });
    return [...leadInBars, ...measures];
  }, [chart, measures, leadInInfo, loopBounds, loopLeadIn]);

  const maxSongMs = useMemo(() => {
    if (filteredNotes.length === 0) return 4000;
    return Math.max(...filteredNotes.map((n) => n.startMs + n.durationMs)) + 1200;
  }, [filteredNotes]);

  // Auto-load demo ASCII riff if none selected yet.
  useEffect(() => {
    if (chart) return;
    const preset = DEMO_CHART_PRESETS[0];
    void compileChartFromText({
      fileName: preset.fileName,
      text: preset.content,
      formatOverride: preset.format,
    }).then((res) => onChartLoaded(res.chart));
  }, [chart, onChartLoaded]);

  useEffect(() => {
    setSelectedTrackIdx(0);
    setPracticeFilter('all');
    setLoopStartMeasure(0);
    setLoopEndMeasure(Math.max(0, totalMeasures - 1));
    setSessionMode('idle');
    setStats(null);
    setIsNewBest(false);
  }, [chart?.id]);

  useEffect(() => {
    const maxIdx = Math.max(0, totalMeasures - 1);
    setLoopStartMeasure((prev) => Math.min(maxIdx, Math.max(prev, 0)));
    setLoopEndMeasure((prev) => Math.min(maxIdx, Math.max(prev, 0)));
  }, [totalMeasures]);

  useEffect(() => {
    if (!chart || !activeTrack) {
      engineRef.current = null;
      engineKeyRef.current = null;
      return;
    }
    const nextKey = `${chart.id}|${activeTrack.id}|${practiceFilter}|${tuningPreset}|${capoFret}`;
    if (
      engineRef.current &&
      engineKeyRef.current === nextKey &&
      engineRef.current.updateNotesInPlace(effectiveNotes)
    ) {
      backingRef.current.setNotes(effectiveNotes);
      setStats(engineRef.current.getSnapshot());
      return;
    }

    const engine = new RhythmJudgeEngine(effectiveNotes, judgePreset, waitMode);
    const range = loopBounds.enabled
      ? { startMs: loopBounds.startMs, endMs: loopBounds.endMs }
      : null;
    engine.setActiveRange(range);
    engineRef.current = engine;
    engineKeyRef.current = nextKey;

    metronomeRef.current.setBeats(
      buildBeatGrid(
        chart.ppq,
        chart.tempoMap,
        chart.timeSignatures,
        maxSongMs,
        LEAD_IN_MEASURES,
      ),
    );
    metronomeRef.current.setEnabled(metronomeOn);
    metronomeRef.current.setLoopEndMs(loopBounds.enabled ? loopBounds.endMs : null);
    backingRef.current.setNotes(effectiveNotes);
    backingRef.current.setActiveRange(range);
    backingRef.current.setEnabled(backingEnabled);
    backingRef.current.setTone(guitarTone);
    backingRef.current.setVolume(backingVolume);
    hitEffectsRef.current = [];
    frozenRef.current = { isFrozen: false, frozenMs: null, activeId: null };
    setStats(engine.getSnapshot());
  }, [chart, activeTrack, effectiveNotes, maxSongMs, practiceFilter, tuningPreset, capoFret]);

  useEffect(() => {
    const range = loopBounds.enabled
      ? { startMs: loopBounds.startMs, endMs: loopBounds.endMs }
      : null;
    engineRef.current?.setActiveRange(range);
    backingRef.current.setActiveRange(range);
    metronomeRef.current.setLoopEndMs(loopBounds.enabled ? loopBounds.endMs : null);

    if (sessionMode === 'idle') {
      const previewMs = loopBounds.enabled ? loopBounds.startMs : 0;
      clockRef.current.seekPaused(previewMs);
      setProgressSongMs(previewMs);
      if (engineRef.current) {
        setStats(engineRef.current.getSnapshot());
      }
      return;
    }

    if ((sessionMode === 'playing' || sessionMode === 'paused') && loopBounds.enabled) {
      const audioCtx = mic.getAudioContext() ?? simCtxRef.current;
      const nowSec = audioCtx?.currentTime ?? 0;
      const curMs = clockRef.current.getRawSongTimeMs(nowSec);
      if (curMs < loopLeadIn.startMs || curMs >= loopBounds.endMs) {
        if (sessionMode === 'playing') {
          clockRef.current.start(nowSec, loopBounds.startMs);
        } else {
          clockRef.current.seekPaused(loopBounds.startMs);
        }
        engineRef.current?.resetRange(loopBounds.startMs, loopBounds.endMs);
        metronomeRef.current.resetToSongMs(loopBounds.startMs);
        backingRef.current.resetToSongMs(loopBounds.startMs);
        frozenRef.current = { isFrozen: false, frozenMs: null, activeId: null };
        setProgressSongMs(loopBounds.startMs);
        if (engineRef.current) {
          setStats(engineRef.current.getSnapshot());
        }
      }
    }
  }, [loopBounds, loopLeadIn, sessionMode, mic]);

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
    metronomeRef.current.setStyle(metronomeStyle);
  }, [metronomeOn, metronomeStyle]);

  useEffect(() => {
    const ctx = mic.getAudioContext() ?? simCtxRef.current ?? undefined;
    realGuitarPlayer.setMixOptions({ reverbPreset, reverbMix }, ctx ?? undefined);
  }, [reverbPreset, reverbMix, mic]);

  useEffect(() => {
    backingRef.current.setEnabled(backingEnabled);
    backingRef.current.setTone(guitarTone);
    backingRef.current.setVolume(backingVolume);
  }, [backingEnabled, guitarTone, backingVolume]);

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
    if (!chordDetectorRef.current) {
      chordDetectorRef.current = new GuitarChordDetector({
        fftSize: 4096,
        a4Hz,
        minRms: noiseGateRms,
        evalHop: 512,
      });
    } else {
      chordDetectorRef.current.setA4Hz(a4Hz);
      chordDetectorRef.current.setMinRms(noiseGateRms);
    }
    if (!gateRef.current) {
      gateRef.current = new AdaptiveNoiseGate({ minGateRms: noiseGateRms, noiseMultiplier: 2.2 });
    }
  }, [a4Hz, noiseGateRms]);

  // Dynamically merge chart-specific chord symbols with core templates so imported/transposed chords always match
  useEffect(() => {
    const detector = chordDetectorRef.current;
    if (!detector) return;
    const chartChords = effectiveNotes
      .filter((n): n is ChordChartNote => n.kind === 'chord')
      .map((n) => n.chordName);
    detector.setChordNames([...CORE_CHORD_NAMES, ...chartChords]);
  }, [effectiveNotes]);

  // Mount / dispose Three.js 3D renderer cleanly when switching 3D/2D or exiting result screen.
  useEffect(() => {
    if (effectiveEngine !== '3d' || sessionMode === 'result') {
      renderer3dRef.current?.dispose();
      renderer3dRef.current = null;
      return;
    }
    const canvas = canvas3dRef.current;
    if (!canvas) return;
    try {
      const r = new Highway3DRenderer(canvas, graphicsQuality, theme, cameraPreset);
      r.resize(canvas.clientWidth || 720, canvas.clientHeight || 400);
      renderer3dRef.current = r;
    } catch (err) {
      console.warn('WebGL 3D init failed, falling back to 2D canvas:', err);
      setWebglError(true);
    }
    return () => {
      renderer3dRef.current?.dispose();
      renderer3dRef.current = null;
    };
  }, [effectiveEngine, sessionMode]);

  useEffect(() => {
    renderer3dRef.current?.setQuality(graphicsQuality);
  }, [graphicsQuality]);

  useEffect(() => {
    renderer3dRef.current?.setTheme(theme);
  }, [theme]);

  useEffect(() => {
    renderer3dRef.current?.setCameraPreset(cameraPreset);
  }, [cameraPreset]);

  useEffect(() => {
    renderer3dRef.current?.setStringLabels(activeStringLabels);
  }, [activeStringLabels, effectiveEngine, sessionMode]);

  useEffect(() => {
    onPlayingStateChange?.(sessionMode === 'playing');
    return () => {
      onPlayingStateChange?.(false);
    };
  }, [sessionMode, onPlayingStateChange]);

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

  const finalizeAndSaveRecord = useCallback(
    async (snap: GameStatsSnapshot) => {
      if (!chart || !activeTrack || recordSavedForRunRef.current || snap.completedCount === 0) {
        return;
      }
      recordSavedForRunRef.current = true;
      const durationSec = Math.max(
        1,
        Math.round((performance.now() - playStartWallRef.current) / 1000),
      );
      const isBest = await onRecordSaved(chart.meta.title, snap.score);
      setIsNewBest(isBest);
      await savePracticeRecord({
        id: `rec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        chartId: chart.id,
        chartTitle: chart.meta.title,
        trackName: activeTrack.name,
        score: snap.score,
        accuracyPct: snap.accuracyPct,
        maxCombo: snap.maxCombo,
        speed,
        rank: computeRank(snap.accuracyPct),
        durationSec,
        playedAt: new Date().toISOString(),
      }).catch(() => undefined);
    },
    [chart, activeTrack, speed, onRecordSaved],
  );

  const handleJudgeEvents = useCallback(
    (events: ReturnType<RhythmJudgeEngine['processFrame']>['events']) => {
      if (events.length === 0) return;
      const nowMs = performance.now();
      const ctx = mic.getAudioContext() ?? simCtxRef.current;
      for (const ev of events) {
        hitEffectsRef.current.push({
          string: ev.string,
          grade: ev.grade,
          label: ev.label,
          deltaMs: ev.deltaMs,
          createdAtMs: nowMs,
        });
        renderer3dRef.current?.triggerHit(ev.string, ev.grade);
        if (ctx && ctx.state === 'running') {
          playJudgeFeedbackSfx(ctx, ev.grade, sfxVolRef.current);
        }
      }
      const lastEv = events[events.length - 1];
      judgeSeqRef.current += 1;
      setLastJudgeDisplay({
        id: judgeSeqRef.current,
        grade: lastEv.grade,
        deltaMs: lastEv.deltaMs,
        label: lastEv.label,
      });
      if (judgeClearTimerRef.current !== null) {
        window.clearTimeout(judgeClearTimerRef.current);
      }
      judgeClearTimerRef.current = window.setTimeout(() => {
        setLastJudgeDisplay(null);
      }, 1150);

      if (hitEffectsRef.current.length > 24) {
        hitEffectsRef.current = hitEffectsRef.current.slice(-24);
      }
    },
    [mic],
  );

  // Process incoming real mic frames
  useEffect(() => {
    const unsubscribe = subscribeFrames((frame) => {
      const gate = gateRef.current!;
      const pitchDetector = pitchDetectorRef.current!;
      const onsetDetector = onsetDetectorRef.current!;
      const chordDetector = chordDetectorRef.current!;

      const gateRes = gate.evaluate(frame.rms);
      pitchDetector.setMinRms(gateRes.thresholdRms);
      onsetDetector.setMinRms(gateRes.thresholdRms);
      chordDetector.setMinRms(Math.min(gateRes.thresholdRms, Math.max(noiseGateRms * 1.6, 0.012)));

      const onset = gateRes.isSilent
        ? null
        : onsetDetector.detect(frame.samples, frame.audioTimeSec, frame.rms);
      const pitch = gateRes.isSilent
        ? null
        : pitchDetector.detect(frame.samples, frame.sampleRate, frame.rms);
      const chord = chordDetector.pushFrame(
        frame.samples,
        512,
        frame.sampleRate,
        frame.rms,
        Boolean(onset),
      );

      if (pitch) {
        const nearest = findNearestGuitarString(pitch.freqHz, activeStringSpecsRef.current);
        livePitchRef.current = { string: nearest.string.stringNumber, noteName: pitch.noteName };
      } else {
        livePitchRef.current = { string: null, noteName: null };
      }

      const nowMs = performance.now();
      if (nowMs - lastLiveUiRef.current >= 70) {
        lastLiveUiRef.current = nowMs;
        const pText = pitch ? `${pitch.noteName} ${pitch.freqHz.toFixed(0)}Hz` : '--';
        const cText = chord ? `${chord.chordName} ${Math.round(chord.confidence * 100)}%` : '--';
        setLiveNoteLabel(`单音 ${pText} | 和弦 ${cText}`);
        setLiveChord(chord);
        setLiveChroma(chordDetector.getLastChroma());
      }

      if (sessionMode !== 'playing' || !engineRef.current || keyboardSim) return;

      const dspFrame: DspFrame = {
        audioTimeSec: frame.audioTimeSec,
        rms: frame.rms,
        isSilent: gateRes.isSilent,
        pitch,
        onset,
        chord,
      };

      const judgeTimeMs =
        frozenRef.current.isFrozen && frozenRef.current.frozenMs !== null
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

  // Keyboard simulation mode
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
      const inRange = (ms: number) =>
        !loopBounds.enabled || (ms >= loopBounds.startMs - 1 && ms < loopBounds.endMs - 1);
      const target =
        snap.noteStates.find(
          (s) =>
            s.status === 'upcoming' &&
            inRange(s.note.startMs) &&
            Math.abs(s.note.startMs - judgeTimeMs) <= 220,
        ) ?? snap.noteStates.find((s) => s.status === 'upcoming' && inRange(s.note.startMs));

      if (!target) return;

      const dspFrame: DspFrame =
        target.note.kind === 'single'
          ? {
              audioTimeSec: ctx.currentTime,
              rms: 0.25,
              isSilent: false,
              pitch: {
                freqHz: midiToFreq(target.note.midi),
                clarity: 0.99,
                midiFloat: target.note.midi,
                noteName: 'SIM',
              },
              onset: { strength: 1, spectralFlux: 2, hfc: 2, rmsDelta: 0.2 },
              chord: null,
            }
          : {
              audioTimeSec: ctx.currentTime,
              rms: 0.28,
              isSilent: false,
              pitch: null,
              onset: { strength: 1, spectralFlux: 2, hfc: 2, rmsDelta: 0.2 },
              chord: {
                chordName: target.note.chordName,
                rootPc: target.note.rootPc,
                confidence: 0.95,
                candidates: [{ chordName: target.note.chordName, score: 0.95 }],
              },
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
  }, [keyboardSim, sessionMode, getActiveAudioCtx, speed, waitMode, loopBounds, handleJudgeEvents]);

  // 60 FPS animation loop (drives either 3D Three.js WebGL or 2D Canvas)
  useEffect(() => {
    let rafId = 0;
    let lastHudUpdate = 0;

    const tick = () => {
      const engine = engineRef.current;
      if (engine && sessionMode !== 'result') {
        const audioCtx = mic.getAudioContext() ?? simCtxRef.current;
        const nowAudioSec = audioCtx?.currentTime ?? 0;

        let songTimeMs =
          frozenRef.current.isFrozen && frozenRef.current.frozenMs !== null
            ? frozenRef.current.frozenMs
            : clockRef.current.getRawSongTimeMs(nowAudioSec);

        if (sessionMode === 'playing' && audioCtx) {
          if (!frozenRef.current.isFrozen) {
            metronomeRef.current.update(audioCtx, songTimeMs, speed, 150, metroVolRef.current);
            backingRef.current.update(audioCtx, songTimeMs, speed, 180);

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

          if (loopBounds.enabled && songTimeMs >= loopBounds.endMs) {
            const loopLen = Math.max(100, loopBounds.endMs - loopBounds.startMs);
            const overshoot = (songTimeMs - loopBounds.endMs) % loopLen;
            const wrappedMs = loopBounds.startMs + overshoot;
            engine.resetRange(loopBounds.startMs, loopBounds.endMs);
            clockRef.current.start(nowAudioSec, wrappedMs);
            metronomeRef.current.resetToSongMs(loopBounds.startMs);
            backingRef.current.resetToSongMs(loopBounds.startMs);
            frozenRef.current = { isFrozen: false, frozenMs: null, activeId: null };
            songTimeMs = wrappedMs;
            setStats(engine.getSnapshot());
          } else if (!loopBounds.enabled && songTimeMs >= maxSongMs) {
            clockRef.current.pause(nowAudioSec);
            const finalSnap = engine.getSnapshot();
            setStats(finalSnap);
            void finalizeAndSaveRecord(finalSnap);
            setSessionMode('result');
          }
        }

        const nowMs = performance.now();
        hitEffectsRef.current = hitEffectsRef.current.filter((fx) => nowMs - fx.createdAtMs <= 550);
        const safeSpeed = Math.max(0.5, Math.min(1.5, speed));
        const renderSlice = buildLoopRenderSlice(
          engine.getNoteStates(),
          displayMeasures,
          loopBounds,
          songTimeMs,
          DEFAULT_HIGHWAY_CONFIG.lookaheadMs * safeSpeed,
          400 * safeSpeed,
        );

        if (effectiveEngine === '3d' && renderer3dRef.current && canvas3dRef.current) {
          const cssW = canvas3dRef.current.clientWidth || 720;
          const cssH = canvas3dRef.current.clientHeight || 400;
          renderer3dRef.current.resize(cssW, cssH);
          renderer3dRef.current.render({
            songTimeMs,
            speed,
            lookaheadMs: DEFAULT_HIGHWAY_CONFIG.lookaheadMs,
            noteStates: renderSlice.noteStates,
            measures: renderSlice.measures,
            loopBounds,
            livePitchString: livePitchRef.current.string,
            activeTargetNoteId: frozenRef.current.activeId,
            isFrozen: frozenRef.current.isFrozen,
            nowMs,
          });
        } else if (canvas2dRef.current) {
          const canvas = canvas2dRef.current;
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
            renderHighway({
              ctx: ctx2d,
              width: cssW,
              height: cssH,
              viewMode,
              songTimeMs,
              speed,
              lookaheadMs: DEFAULT_HIGHWAY_CONFIG.lookaheadMs,
              noteStates: renderSlice.noteStates,
              measures: renderSlice.measures,
              loopBounds,
              livePitchString: livePitchRef.current.string,
              livePitchNoteName: livePitchRef.current.noteName,
              activeTargetNoteId: frozenRef.current.activeId,
              isFrozen: frozenRef.current.isFrozen,
              hitEffects: hitEffectsRef.current,
              nowMs,
            });
          }
        }

        if (nowMs - lastHudUpdate >= 80) {
          lastHudUpdate = nowMs;
          setStats(engine.getSnapshot());
          setProgressSongMs(songTimeMs);
          const targetStartMs = loopBounds.enabled ? loopBounds.startMs : 0;
          if (sessionMode === 'playing' && songTimeMs < targetStartMs) {
            const elapsedLead = Math.max(0, songTimeMs - loopLeadIn.startMs);
            const bar = Math.min(
              LEAD_IN_MEASURES,
              Math.floor(elapsedLead / Math.max(1, loopLeadIn.measureMs)) + 1,
            );
            const inBarMs = elapsedLead % Math.max(1, loopLeadIn.measureMs);
            const beat = Math.min(
              loopLeadIn.beatsPerBar,
              Math.floor(inBarMs / Math.max(1, loopLeadIn.beatMs)) + 1,
            );
            setCountInBanner({ bar, totalBars: LEAD_IN_MEASURES, beat });
          } else {
            setCountInBanner(null);
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    mic,
    sessionMode,
    speed,
    viewMode,
    displayMeasures,
    loopLeadIn,
    loopBounds,
    maxSongMs,
    effectiveEngine,
    handleJudgeEvents,
    finalizeAndSaveRecord,
  ]);

  useEffect(() => {
    if (!wakeLockRef.current) {
      wakeLockRef.current = new ScreenWakeLockController();
    }
    if (sessionMode === 'playing') {
      void wakeLockRef.current.acquire();
    } else {
      void wakeLockRef.current.release();
    }
  }, [sessionMode]);

  useEffect(() => {
    return () => {
      if (judgeClearTimerRef.current !== null) {
        window.clearTimeout(judgeClearTimerRef.current);
      }
      void wakeLockRef.current?.release();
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
    if (backingEnabled || metronomeStyle === 'drums') {
      await realGuitarPlayer.prepareTone(ctx, guitarTone, metronomeStyle === 'drums');
    }

    const startMs = loopBounds.enabled ? loopLeadIn.startMs : -leadInInfo.totalMs;
    const range = loopBounds.enabled
      ? { startMs: loopBounds.startMs, endMs: loopBounds.endMs }
      : null;
    engineRef.current.setActiveRange(range);
    engineRef.current.resetAll();
    backingRef.current.setActiveRange(range);
    metronomeRef.current.setLoopEndMs(loopBounds.enabled ? loopBounds.endMs : null);
    clockRef.current.setSpeed(ctx.currentTime, speed);
    clockRef.current.setOffsetMs(calibratedOffsetMs);
    clockRef.current.start(ctx.currentTime, startMs);
    metronomeRef.current.resetToSongMs(startMs);
    backingRef.current.resetToSongMs(loopBounds.enabled ? loopBounds.startMs : startMs);
    setStats(engineRef.current.getSnapshot());
    pitchDetectorRef.current?.reset();
    onsetDetectorRef.current?.reset();
    chordDetectorRef.current?.reset();
    hitEffectsRef.current = [];
    frozenRef.current = { isFrozen: false, frozenMs: null, activeId: null };
    setCountInBanner({ bar: 1, totalBars: LEAD_IN_MEASURES, beat: 1 });
    recordSavedForRunRef.current = false;
    setIsNewBest(false);
    setLastJudgeDisplay(null);
    setProgressSongMs(startMs);
    playStartWallRef.current = performance.now();
    setSessionMode('playing');
  };

  const togglePause = () => {
    const ctx = getActiveAudioCtx();
    if (sessionMode === 'playing') {
      clockRef.current.pause(ctx.currentTime);
      setSessionMode('paused');
    } else if (sessionMode === 'paused') {
      clockRef.current.resume(ctx.currentTime);
      const curMs = clockRef.current.getRawSongTimeMs(ctx.currentTime);
      metronomeRef.current.resetToSongMs(curMs);
      backingRef.current.resetToSongMs(curMs);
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
      const finalSnap = engineRef.current.getSnapshot();
      setStats(finalSnap);
      void finalizeAndSaveRecord(finalSnap);
    }
    setSessionMode('result');
  };

  const { activeTargetChord, nextTargetChord } = useMemo(() => {
    const states = stats?.noteStates ?? [];
    const chordStates = states.filter(
      (s): s is typeof s & { note: ChordChartNote } =>
        s.note.kind === 'chord' &&
        (!loopBounds.enabled ||
          (s.note.startMs >= loopBounds.startMs - 1 && s.note.startMs < loopBounds.endMs - 1)),
    );
    if (chordStates.length === 0) {
      return { activeTargetChord: null, nextTargetChord: null };
    }
    const activeIdx = chordStates.findIndex((s) => s.status === 'upcoming');
    const activeChord =
      activeIdx >= 0
        ? chordStates[activeIdx].note
        : loopBounds.enabled
          ? chordStates[0].note
          : chordStates[chordStates.length - 1].note;

    let nextChord: ChordChartNote | null = null;
    const scanStart = activeIdx >= 0 ? activeIdx + 1 : 0;
    for (let i = scanStart; i < chordStates.length; i += 1) {
      if (chordStates[i].note.chordName !== activeChord.chordName) {
        nextChord = chordStates[i].note;
        break;
      }
    }
    if (!nextChord && loopBounds.enabled && activeIdx > 0) {
      for (let i = 0; i < activeIdx; i += 1) {
        if (chordStates[i].note.chordName !== activeChord.chordName) {
          nextChord = chordStates[i].note;
          break;
        }
      }
    }
    if (!nextChord && activeIdx >= 0 && activeIdx + 1 < chordStates.length) {
      nextChord = chordStates[activeIdx + 1].note;
    }

    return { activeTargetChord: activeChord, nextTargetChord: nextChord };
  }, [stats?.noteStates, loopBounds.enabled, loopBounds.startMs, loopBounds.endMs]);
  const activeVoicingOptions = useMemo(() => {
    if (!activeTargetChord) return [];
    return lookupChordVoicingOptions(activeTargetChord.chordName, activeTuningSpec.midi);
  }, [activeTargetChord?.chordName, activeTuningSpec.midi]);

  const activeSelectedVoicingId = activeTargetChord
    ? selectedVoicings[activeTargetChord.chordName] ?? activeVoicingOptions[0]?.id
    : undefined;
  const activeVoicingOption =
    activeVoicingOptions.find((o) => o.id === activeSelectedVoicingId) ?? activeVoicingOptions[0];

  const handleSelectVoicing = useCallback((chordName: string, voicingId: string) => {
    setSelectedVoicings((prev) => ({ ...prev, [chordName]: voicingId }));
  }, []);

  if (sessionMode === 'result' && chart && activeTrack && stats) {
    return (
      <ResultPage
        title={chart.meta.title}
        trackName={activeTrack.name}
        speed={speed}
        stats={stats}
        isNewBest={isNewBest}
        onRetry={() => void startPlay()}
        onBackToLibrary={onBackToLibrary}
        onGoToCalibration={onGoToCalibration}
      />
    );
  }

  const progressPct = Math.max(0, Math.min(100, (progressSongMs / Math.max(1, maxSongMs)) * 100));
  const judgePulseClass = lastJudgeDisplay ? `judge-pulse-${lastJudgeDisplay.grade}` : '';

  return (
    <div className="page-stack">
      <section className={`panel highway-panel ${judgePulseClass}`}>
        <div className="highway-overlay-hud">
          <div className="hud-overlay-left">
            <strong>{chart?.meta.title ?? '加载示例谱中…'}</strong>
            <span className="hud-live-sub">
              {activeTuningSpec.shortLabel}
              {capoFret > 0 ? ` · Capo ${capoFret}` : ''} · {liveNoteLabel}
            </span>
          </div>
          <div className="hud-mini-meta">
            {loopBounds.enabled && (
              <span className="pill-summary">
                循环 M{loopBounds.startMeasure + 1}–M{loopBounds.endMeasure + 1}
              </span>
            )}
            <span className="pill-summary">
              {sessionMode === 'playing' ? '演奏中' : sessionMode === 'paused' ? '已暂停' : '待机'}
            </span>
          </div>
        </div>

        {/* Song Timeline Progress & Color-Coded Hit Map */}
        <div className="song-hitmap-bar" aria-label="乐曲进度与命中热力刻度">
          {loopBounds.enabled && (
            <div
              className="hitmap-loop-range"
              style={{
                left: `${Math.max(0, Math.min(100, (loopBounds.startMs / Math.max(1, maxSongMs)) * 100))}%`,
                width: `${Math.max(1, Math.min(100, ((loopBounds.endMs - loopBounds.startMs) / Math.max(1, maxSongMs)) * 100))}%`,
              }}
            />
          )}
          <div className="hitmap-fill" style={{ width: `${progressPct}%` }} />
          {(stats?.noteStates ?? []).map((st) => {
            const leftPct = Math.max(0, Math.min(100, (st.note.startMs / Math.max(1, maxSongMs)) * 100));
            const outOfLoop =
              loopBounds.enabled &&
              (st.note.startMs < loopBounds.startMs - 1 || st.note.startMs >= loopBounds.endMs - 1);
            const tickCls =
              st.status === 'missed'
                ? 'grade-miss'
                : st.status === 'hit'
                  ? `grade-${st.grade ?? 'good'}`
                  : 'upcoming';
            return (
              <span
                key={st.note.id}
                className={`hitmap-tick ${tickCls}${outOfLoop ? ' out-of-loop' : ''}`}
                style={{ left: `${leftPct}%` }}
              />
            );
          })}
          <span className="hitmap-head" style={{ left: `${progressPct}%` }} />
        </div>

        <div className={`highway-stage-layout ${hasChords ? 'has-chord-rail' : ''}`}>
          <div className="highway-stage">
            {effectiveEngine === '3d' ? (
              <canvas
                key="highway-canvas-3d"
                ref={canvas3dRef}
                className="highway-canvas highway-canvas-3d"
              />
            ) : (
              <canvas key="highway-canvas-2d" ref={canvas2dRef} className="highway-canvas" />
            )}
            {countInBanner && sessionMode === 'playing' && (
              <div className="count-in-badge" aria-live="polite">
                <span>预备小节</span>
                <span className="count-in-beat">第 {countInBanner.beat} 拍</span>
              </div>
            )}
          </div>

          {/* Right-Side Live Judgment Callout & Score HUD */}
          <aside className="play-right-hud" aria-label="实时判定与成绩">
            <div className="judge-callout-box">
              {lastJudgeDisplay ? (
                <div
                  key={lastJudgeDisplay.id}
                  className={`judge-callout grade-${lastJudgeDisplay.grade}`}
                >
                  <span className="judge-word">{lastJudgeDisplay.grade.toUpperCase()}</span>
                  <span className="judge-delta">
                    {lastJudgeDisplay.grade === 'miss'
                      ? 'MISSED'
                      : Math.abs(lastJudgeDisplay.deltaMs) < 10
                        ? 'ON TIME'
                        : lastJudgeDisplay.deltaMs < 0
                          ? `FAST ${Math.round(lastJudgeDisplay.deltaMs)}ms`
                          : `LATE +${Math.round(lastJudgeDisplay.deltaMs)}ms`}
                  </span>
                </div>
              ) : (
                <div className="judge-callout idle">
                  <span className="judge-word">READY</span>
                  <span className="judge-delta">等待拨弦</span>
                </div>
              )}
            </div>

            <div className="right-hud-stats">
              <div className="hud-stat">
                <span>SCORE</span>
                <strong>{(stats?.score ?? 0).toLocaleString()}</strong>
              </div>
              <div className="hud-stat">
                <span>COMBO</span>
                <strong key={`cb-${stats?.combo ?? 0}`} className="combo-pop">
                  {stats?.combo ?? 0}
                </strong>
              </div>
              <div className="hud-stat">
                <span>ACC</span>
                <strong>{(stats?.accuracyPct ?? 100).toFixed(1)}%</strong>
              </div>
            </div>

            <div className="right-hud-counts">
              <span className="rc-pill g-perfect">P {stats?.counts.perfect ?? 0}</span>
              <span className="rc-pill g-great">Gr {stats?.counts.great ?? 0}</span>
              <span className="rc-pill g-good">Gd {stats?.counts.good ?? 0}</span>
              <span className="rc-pill g-miss">M {stats?.counts.miss ?? 0}</span>
            </div>

            {hasChords && activeTargetChord && (
              <div key={activeTargetChord.chordName} className="right-chord-card">
                <div className="right-chord-head">
                  <strong>{activeTargetChord.chordName}</strong>
                  <span className="right-chord-arrow">
                    {activeTargetChord.strumDir === 'up'
                      ? '↑'
                      : activeTargetChord.strumDir === 'down'
                        ? '↓'
                        : '↕'}
                  </span>
                  {nextTargetChord && (
                    <span className="right-chord-next">→ {nextTargetChord.chordName}</span>
                  )}
                </div>
                <ChordSvg
                  voicing={activeVoicingOption?.voicing ?? activeTargetChord.voicing}
                  fingers={activeVoicingOption?.fingers}
                  barre={activeVoicingOption?.barre}
                  showFingers={showFingers}
                  compact
                />
                <div className="voicing-chips-row compact">
                  {activeVoicingOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`voicing-chip ${activeVoicingOption?.id === opt.id ? 'active' : ''}`}
                      onClick={() => handleSelectVoicing(activeTargetChord.chordName, opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="voicing-chip voicing-mode-chip"
                    onClick={() => setShowFingers((v) => !v)}
                    title="切换显示手指编号 / 品位数字"
                  >
                    {showFingers ? '指' : '品'}
                  </button>
                </div>
              </div>
            )}
          </aside>
        </div>

        <div className="highway-transport-bar">
          {sessionMode === 'idle' ? (
            <button type="button" className="btn-primary" onClick={() => void startPlay()}>
              <IconPlay size={15} />
              开始演奏
            </button>
          ) : (
            <>
              <button type="button" className="btn-primary" onClick={togglePause}>
                {sessionMode === 'playing' ? <IconPause size={15} /> : <IconPlay size={15} />}
                {sessionMode === 'playing' ? '暂停' : '继续'}
              </button>
              <button type="button" className="btn-secondary" onClick={() => void startPlay()}>
                <IconRestart size={14} />
                重开
              </button>
              <button type="button" className="btn-secondary" onClick={handleFinishEarly}>
                <IconFlag size={14} />
                结算
              </button>
            </>
          )}

          <button
            type="button"
            className={`chip-toggle ${effectiveEngine === '3d' ? 'active' : ''}`}
            onClick={() => {
              const nextEngine = effectiveEngine === '3d' ? '2d' : '3d';
              if (nextEngine === '3d') setWebglError(false);
              onChangeRenderEngine(nextEngine);
            }}
          >
            <span className="status-led" aria-hidden="true" />
            {effectiveEngine === '3d' ? <IconCube size={14} /> : <IconLayers size={14} />}
            {effectiveEngine === '3d' ? '3D 指板' : '2D 轨道'}
          </button>

          {effectiveEngine === '3d' && (
            <>
              <button
                type="button"
                className={`chip-toggle ${cameraPreset !== 'standard' ? 'active' : ''}`}
                onClick={() => {
                  const order: CameraAnglePreset[] = ['standard', 'overhead', 'pov'];
                  const next = order[(order.indexOf(cameraPreset) + 1) % order.length];
                  onChangeCameraPreset(next);
                }}
              >
                <span className="status-led" aria-hidden="true" />
                <IconCamera size={14} />
                {cameraPreset === 'standard'
                  ? '视角·标准'
                  : cameraPreset === 'overhead'
                    ? '视角·俯视'
                    : '视角·第一人称'}
              </button>
              <button
                type="button"
                className={`chip-toggle ${graphicsQuality === 'eco' ? 'active' : ''}`}
                onClick={() => onChangeQuality(graphicsQuality === 'high' ? 'eco' : 'high')}
              >
                <span className="status-led" aria-hidden="true" />
                <IconSpark size={14} />
                {graphicsQuality === 'high' ? '柔光高画质' : '省电模式'}
              </button>
            </>
          )}

          <button
            type="button"
            className={`chip-toggle ${immersivePlay ? 'active' : ''}`}
            onClick={() => onChangeImmersivePlay(!immersivePlay)}
            title="演奏时自动收起顶栏，放大指板视野"
          >
            <span className="status-led" aria-hidden="true" />
            {immersivePlay ? <IconMaximize size={14} /> : <IconMinimize size={14} />}
            沉浸
          </button>

          <button
            type="button"
            className={`chip-toggle ${showMixer ? 'active' : ''}`}
            onClick={() => setShowMixer((v) => !v)}
          >
            <span className="status-led" aria-hidden="true" />
            <IconSliders size={14} />
            混音与练琴
          </button>
        </div>
      </section>

      <ModalDialog
        open={showMixer}
        title="混音与练琴选项"
        subtitle={`当前调弦：${activeTuningSpec.shortLabel}${capoFret > 0 ? ` · Capo ${capoFret}` : ''}`}
        onClose={() => setShowMixer(false)}
        maxWidthPx={760}
      >
        <div className="play-hud">
          <div className="play-toolbar">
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

            {hasMixed && (
              <label className="control-field">
                <span>模式过滤</span>
                <select
                  value={practiceFilter}
                  onChange={(e) => setPracticeFilter(e.target.value as PracticeFilter)}
                >
                  <option value="all">双模式（全部）</option>
                  <option value="single">仅单音</option>
                  <option value="chord">仅和弦</option>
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

            <label className="control-field">
              <span>真实吉他示范音量 {Math.round(backingVolume * 100)}%</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={backingVolume}
                onChange={(e) => onChangeBackingVolume(Number(e.target.value))}
              />
            </label>

            <label className="control-field">
              <span>节拍器音量 {Math.round(metronomeVolume * 100)}%</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={metronomeVolume}
                onChange={(e) => onChangeMetronomeVolume(Number(e.target.value))}
              />
            </label>

            <label className="control-field">
              <span>箱体空间混响 {Math.round(reverbMix * 100)}%</span>
              <input
                type="range"
                min={0}
                max={0.85}
                step={0.02}
                value={reverbMix}
                onChange={(e) => onChangeReverbMix(Number(e.target.value))}
              />
            </label>

            <label className="control-field">
              <span>混响空间预设</span>
              <select
                value={reverbPreset}
                onChange={(e) => onChangeReverbPreset(e.target.value as ReverbPresetId)}
              >
                <option value="dry">干声近场 (Dry)</option>
                <option value="wood">木箱体录音房 (Wood)</option>
                <option value="live">Live 厅堂 (Live)</option>
              </select>
            </label>

            <label className="control-field">
              <span>判定音效音量 {Math.round(sfxVolume * 100)}%</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={sfxVolume}
                onChange={(e) => onChangeSfxVolume(Number(e.target.value))}
              />
            </label>
          </div>

          <div className="toggle-chips">
            <button
              type="button"
              className={`chip-toggle ${backingEnabled ? 'active' : ''}`}
              onClick={() => onChangeBackingEnabled(!backingEnabled)}
            >
              示范伴奏 {backingEnabled ? 'ON' : 'OFF'}
            </button>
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
              <span className="status-led" aria-hidden="true" />
              <IconMetronome size={14} />
              节拍器
            </button>
            <button
              type="button"
              className={`chip-toggle ${metronomeStyle === 'drums' ? 'active' : ''}`}
              onClick={() => onChangeMetronomeStyle(metronomeStyle === 'drums' ? 'click' : 'drums')}
            >
              <span className="status-led" aria-hidden="true" />
              {metronomeStyle === 'drums' ? <IconDrum size={14} /> : <IconMetronome size={14} />}
              {metronomeStyle === 'drums' ? '鼓组伴拍' : '清脆滴答'}
            </button>
            {effectiveEngine === '2d' && (
              <button
                type="button"
                className={`chip-toggle ${viewMode === 'vertical' ? 'active' : ''}`}
                onClick={() => setViewMode((m) => (m === 'horizontal' ? 'vertical' : 'horizontal'))}
              >
                {viewMode === 'horizontal' ? '横向六线谱' : '下落式轨道'}
              </button>
            )}
            <button
              type="button"
              className={`chip-toggle ${keyboardSim ? 'active' : ''}`}
              onClick={() => setKeyboardSim((v) => !v)}
            >
              键盘模拟
            </button>
          </div>

          <div className="loop-bar">
            <button
              type="button"
              className={`chip-toggle ${loopEnabled ? 'active' : ''}`}
              onClick={() => setLoopEnabled((v) => !v)}
            >
              A-B 循环 {loopEnabled ? 'ON' : 'OFF'}
            </button>
            <label className="loop-select">
              <span>A</span>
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
              <span>B</span>
              <select
                value={loopEndMeasure}
                onChange={(e) =>
                  setLoopEndMeasure(Math.max(loopStartMeasure, Number(e.target.value)))
                }
              >
                {Array.from({ length: totalMeasures }, (_, i) => (
                  <option key={i} value={i} disabled={i < loopStartMeasure}>
                    第 {i + 1} 小节
                  </option>
                ))}
              </select>
            </label>
            {keyboardSim && (
              <span className="pill-summary">按空格或 1–6 模拟击中音符/和弦</span>
            )}
          </div>
        </div>
      </ModalDialog>

      {errorMsg && <div className="alert-banner">{errorMsg}</div>}
      {webglError && (
        <div className="warn-banner">WebGL 不可用，已自动切换至 2D Canvas 轨道模式。</div>
      )}

      {hasChords && (
        <ChordDiagramCard
          targetChord={activeTargetChord}
          nextChord={nextTargetChord}
          liveChord={liveChord}
          chroma={liveChroma}
          voicingOptions={activeVoicingOptions}
          selectedVoicingId={activeSelectedVoicingId}
          showFingers={showFingers}
          onSelectVoicing={handleSelectVoicing}
          onToggleShowFingers={() => setShowFingers((v) => !v)}
        />
      )}
    </div>
  );
}
