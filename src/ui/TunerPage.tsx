import { useCallback, useEffect, useRef, useState } from 'react';
import {
  GUITAR_TONE_PRESETS,
  listAudioInputDevices,
  realGuitarPlayer,
  type AudioInputDeviceInfo,
  type CaptureMode,
  type GuitarToneId,
  type MicCaptureController,
  type RawAudioFrame,
} from '../audio';
import {
  buildGuitarStringSpecs,
  centsBetween,
  findNearestGuitarString,
  getTuningPreset,
  type TuningPresetId,
} from '../dsp/musicTheory';
import { AdaptiveNoiseGate, dbFsToRms, rmsToDbFs } from '../dsp/preprocess';
import { GuitarPitchDetector } from '../dsp/pitchDetector';
import type { GuitarStringSpec, PitchEstimate } from '../dsp/types';
import { IconMic, IconMicOff, IconVolume } from './Icons';
import { SignalMonitorCanvas } from './SignalMonitorCanvas';

export interface TunerPageProps {
  mic: MicCaptureController;
  isMicRunning: boolean;
  captureMode: CaptureMode | null;
  sampleRate: number;
  selectedDeviceId: string | null;
  a4Hz: number;
  noiseGateRms: number;
  guitarTone: GuitarToneId;
  tuningPreset: TuningPresetId;
  capoFret: number;
  onStartMic: (deviceId?: string | null) => Promise<void>;
  onStopMic: () => Promise<void>;
  onChangeDevice: (deviceId: string | null) => void;
  onChangeA4: (a4Hz: number) => void;
  onChangeNoiseGate: (rms: number) => void;
  onChangeTone: (tone: GuitarToneId) => void;
  subscribeFrames: (listener: (frame: RawAudioFrame) => void) => () => void;
  errorMsg: string | null;
}

const A4_OPTIONS = [432, 440, 442] as const;

export function TunerPage({
  mic,
  isMicRunning,
  captureMode,
  sampleRate,
  selectedDeviceId,
  a4Hz,
  noiseGateRms,
  guitarTone,
  tuningPreset,
  capoFret,
  onStartMic,
  onStopMic,
  onChangeDevice,
  onChangeA4,
  onChangeNoiseGate,
  onChangeTone,
  subscribeFrames,
  errorMsg,
}: TunerPageProps) {
  const [devices, setDevices] = useState<AudioInputDeviceInfo[]>([]);
  const [lockedStringNum, setLockedStringNum] = useState<number | null>(null);
  const [autoGate, setAutoGate] = useState(true);
  const [pitch, setPitch] = useState<PitchEstimate | null>(null);
  const [activeString, setActiveString] = useState<GuitarStringSpec | null>(null);
  const [centsOff, setCentsOff] = useState(0);
  const [rms, setRms] = useState(0);
  const [dbFs, setDbFs] = useState(-96);
  const [gateThresholdRms, setGateThresholdRms] = useState(noiseGateRms);

  const detectorRef = useRef<GuitarPitchDetector | null>(null);
  const gateRef = useRef<AdaptiveNoiseGate | null>(null);
  const refAudioCtxRef = useRef<AudioContext | null>(null);
  const lastUiPushRef = useRef(0);
  const activeStrings = buildGuitarStringSpecs(tuningPreset, capoFret, a4Hz);
  const activeTuningSpec = getTuningPreset(tuningPreset);
  const lockedStringRef = useRef<number | null>(lockedStringNum);
  const stringsRef = useRef(activeStrings);

  lockedStringRef.current = lockedStringNum;
  stringsRef.current = activeStrings;

  if (!detectorRef.current) {
    detectorRef.current = new GuitarPitchDetector({
      frameSize: 2048,
      minFreqHz: 70,
      maxFreqHz: 1350,
      clarityThreshold: 0.85,
      minRms: noiseGateRms,
      medianWindow: 3,
      a4Hz,
    });
  }
  if (!gateRef.current) {
    gateRef.current = new AdaptiveNoiseGate({
      minGateRms: noiseGateRms,
      manualGateRms: autoGate ? null : noiseGateRms,
    });
  }

  useEffect(() => {
    detectorRef.current?.setA4Hz(a4Hz);
  }, [a4Hz]);

  useEffect(() => {
    detectorRef.current?.setMinRms(noiseGateRms);
    gateRef.current?.setManualGateRms(autoGate ? null : noiseGateRms);
    setGateThresholdRms(noiseGateRms);
  }, [noiseGateRms, autoGate]);

  const refreshDevices = useCallback(async () => {
    const list = await listAudioInputDevices().catch(() => []);
    setDevices(list);
  }, []);

  useEffect(() => {
    void refreshDevices();
  }, [isMicRunning, refreshDevices]);

  useEffect(() => {
    if (!isMicRunning) {
      detectorRef.current?.reset();
      setPitch(null);
      setActiveString(null);
      setCentsOff(0);
      setRms(0);
      setDbFs(-96);
      return;
    }

    const unsubscribe = subscribeFrames((frame) => {
      const gate = gateRef.current!;
      const detector = detectorRef.current!;
      const gateRes = gate.evaluate(frame.rms);
      detector.setMinRms(gateRes.thresholdRms);

      const est = gateRes.isSilent
        ? null
        : detector.detect(frame.samples, frame.sampleRate, frame.rms);

      // Throttle React state updates to ~30 Hz for smooth rendering without overhead.
      const now = performance.now();
      if (now - lastUiPushRef.current < 32 && est !== null) {
        return;
      }
      lastUiPushRef.current = now;

      setRms(frame.rms);
      setDbFs(gateRes.dbFs);
      setGateThresholdRms(gateRes.thresholdRms);

      if (!est) {
        setPitch(null);
        setActiveString(null);
        return;
      }

      const specs = stringsRef.current;

      const locked = lockedStringRef.current;
      let target: GuitarStringSpec;
      let cents: number;

      if (locked !== null) {
        target = specs.find((s) => s.stringNumber === locked) ?? specs[0];
        cents = centsBetween(est.freqHz, target.freqHz);
      } else {
        const nearest = findNearestGuitarString(est.freqHz, specs);
        target = nearest.string;
        cents = nearest.centsOff;
      }

      setPitch(est);
      setActiveString(target);
      setCentsOff(cents);
    });

    return unsubscribe;
  }, [isMicRunning, subscribeFrames]);

  useEffect(() => {
    return () => {
      if (refAudioCtxRef.current && refAudioCtxRef.current.state !== 'closed') {
        void refAudioCtxRef.current.close().catch(() => undefined);
      }
    };
  }, []);

  const handlePlayReference = async (midi: number) => {
    let ctx = mic.getAudioContext();
    if (!ctx || ctx.state === 'closed') {
      if (!refAudioCtxRef.current || refAudioCtxRef.current.state === 'closed') {
        const AudioCtxCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        refAudioCtxRef.current = new AudioCtxCtor();
      }
      ctx = refAudioCtxRef.current;
    }
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    await realGuitarPlayer.prepareTone(ctx, guitarTone, false);
    realGuitarPlayer.scheduleNote(ctx, midi, {
      tone: guitarTone,
      durationSec: 1.5,
      volume: 0.85,
    });
  };

  const gateDb = Math.round(rmsToDbFs(noiseGateRms));
  const clampedCents = Math.max(-50, Math.min(50, centsOff));
  const needleLeftPct = 50 + clampedCents;
  const inTune = pitch !== null && Math.abs(centsOff) <= 5;
  const tuneState = !pitch
    ? 'idle'
    : inTune
      ? 'in-tune'
      : centsOff < 0
        ? 'flat'
        : 'sharp';

  const tuneLabel = !pitch
    ? isMicRunning
      ? '请拨动任意琴弦'
      : '尚未开启监听'
    : inTune
      ? '准音 IN TUNE'
      : centsOff < 0
        ? '偏低 · 请拧紧琴弦'
        : '偏高 · 请放松琴弦';

  return (
    <div className="page-stack">
      <section className="panel controls-panel">
        <div className="controls-row">
          <button
            type="button"
            className={`btn-primary ${isMicRunning ? 'btn-stop' : ''}`}
            onClick={() => (isMicRunning ? void onStopMic() : void onStartMic(selectedDeviceId))}
          >
            {isMicRunning ? <IconMicOff size={15} /> : <IconMic size={15} />}
            {isMicRunning ? '停止麦克风监听' : '开始麦克风监听'}
          </button>

          <label className="control-field">
            <span>输入设备</span>
            <select
              value={selectedDeviceId ?? ''}
              onChange={(e) => {
                const nextId = e.target.value || null;
                onChangeDevice(nextId);
                if (isMicRunning) {
                  void onStartMic(nextId);
                }
              }}
            >
              <option value="">默认麦克风</option>
              {devices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>

          <label className="control-field">
            <span>A4 基准</span>
            <select value={a4Hz} onChange={(e) => onChangeA4(Number(e.target.value))}>
              {A4_OPTIONS.map((hz) => (
                <option key={hz} value={hz}>
                  {hz} Hz
                </option>
              ))}
            </select>
          </label>

          <label className="control-field">
            <span>参考音色</span>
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

          <label className="control-field gate-field">
            <span>
              噪声门限 ({autoGate ? '自动' : '手动'} {gateDb} dB)
            </span>
            <div className="gate-controls">
              <input
                type="checkbox"
                checked={autoGate}
                onChange={(e) => setAutoGate(e.target.checked)}
                title="自动底噪跟踪"
              />
              <input
                type="range"
                min={-54}
                max={-20}
                step={1}
                value={gateDb}
                onChange={(e) => {
                  setAutoGate(false);
                  onChangeNoiseGate(dbFsToRms(Number(e.target.value)));
                }}
              />
            </div>
          </label>

          {isMicRunning && (
            <span className="pill-summary mode-pill">
              {captureMode === 'worklet' ? 'AudioWorklet' : 'Fallback'} · {sampleRate} Hz
            </span>
          )}
        </div>

        {errorMsg && <div className="alert-banner">{errorMsg}</div>}
      </section>

      <section className={`panel tuner-hero state-${tuneState}`}>
        <div className="tuner-readout">
          <div className="note-display">{pitch ? pitch.noteName : '--'}</div>
          <div className="readout-meta">
            <span className={`tune-badge badge-${tuneState}`}>{tuneLabel}</span>
            <div className="meta-numbers">
              <span>{pitch ? `${pitch.freqHz.toFixed(2)} Hz` : '0.00 Hz'}</span>
              <span>
                {pitch ? `${centsOff >= 0 ? '+' : ''}${centsOff.toFixed(1)} cents` : '±0.0 cents'}
              </span>
              <span>{pitch ? `清晰度 ${Math.round(pitch.clarity * 100)}%` : '清晰度 --'}</span>
            </div>
          </div>
        </div>

        <div className="gauge-wrap" aria-label="音分偏差表盘">
          <div className="gauge-labels">
            <span>-50c</span>
            <span>-25c</span>
            <span className="center-mark">0</span>
            <span>+25c</span>
            <span>+50c</span>
          </div>
          <div className="gauge-track">
            <div className="gauge-sweet-spot" />
            <div className="gauge-center-line" />
            <div
              className={`gauge-needle ${pitch ? 'visible' : ''} state-${tuneState}`}
              style={{ left: `${needleLeftPct}%` }}
            />
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>
            6 弦调弦 · {activeTuningSpec.shortLabel}
            {capoFret > 0 ? ` · Capo ${capoFret}` : ''}
          </h2>
          <span className="pill-summary">
            {lockedStringNum ? `已锁定 ${lockedStringNum} 弦` : '自动识别最近琴弦'}
          </span>
        </div>
        <div className="string-grid">
          {activeStrings.map((s) => {
            const targetFreq = s.freqHz;
            const isLocked = lockedStringNum === s.stringNumber;
            const isActive = activeString?.stringNumber === s.stringNumber;
            const isTuned = isActive && inTune;
            return (
              <div
                key={s.stringNumber}
                className={`tuner-string-card ${isLocked ? 'locked' : ''} ${isActive ? 'active' : ''} ${isTuned ? 'tuned' : ''}`}
              >
                <button
                  type="button"
                  className="string-lock-btn"
                  onClick={() =>
                    setLockedStringNum((prev) => (prev === s.stringNumber ? null : s.stringNumber))
                  }
                >
                  <span className="string-idx">{s.label}</span>
                  <span className="string-note">{s.noteName}</span>
                  <span className="string-freq">{targetFreq.toFixed(2)} Hz</span>
                  <span className="lock-hint">{isLocked ? '已锁定 · 点击解除' : '点击锁定目标弦'}</span>
                </button>
                <button
                  type="button"
                  className="tone-btn"
                  onClick={() => void handlePlayReference(s.midi)}
                >
                  <IconVolume size={13} />
                  试听标准音
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>实时波形、频谱与输入电平</h2>
          <span className="pill-summary">{isMicRunning ? '60 FPS 实时监测' : '待机中'}</span>
        </div>
        <SignalMonitorCanvas
          analyser={mic.getAnalyser()}
          isRunning={isMicRunning}
          rms={rms}
          gateThresholdRms={gateThresholdRms}
          dbFs={dbFs}
        />
      </section>
    </div>
  );
}
