import { useEffect, useRef, useState } from 'react';
import {
  CALIBRATION_BPM,
  CALIBRATION_COUNT_IN_BEATS,
  CALIBRATION_MEASURED_BEATS,
  CALIBRATION_TOTAL_BEATS,
  CalibrationSession,
  type CalibrationBeatResult,
  type CalibrationSummary,
  type MicCaptureController,
  type RawAudioFrame,
} from '../audio';
import { getDefaultOffsetMs } from '../storage';
import { IconCheck, IconMic, IconMicOff, IconRestart } from './Icons';

export interface CalibrationPanelProps {
  mic: MicCaptureController;
  isMicRunning: boolean;
  savedOffsetMs: number;
  noiseGateRms: number;
  selectedDeviceId: string | null;
  onStartMic: (deviceId?: string | null) => Promise<void>;
  onSaveOffsetMs: (offsetMs: number) => void;
  subscribeFrames: (listener: (frame: RawAudioFrame) => void) => () => void;
  errorMsg: string | null;
}

const QUALITY_LABELS: Record<CalibrationSummary['quality'], string> = {
  excellent: '极佳（稳定）',
  good: '良好（可用）',
  noisy: '抖动较大（建议重测）',
};

export function CalibrationPanel({
  mic,
  isMicRunning,
  savedOffsetMs,
  noiseGateRms,
  selectedDeviceId,
  onStartMic,
  onSaveOffsetMs,
  subscribeFrames,
  errorMsg,
}: CalibrationPanelProps) {
  const sessionRef = useRef<CalibrationSession | null>(null);
  if (!sessionRef.current) {
    sessionRef.current = new CalibrationSession();
  }

  const [calibrating, setCalibrating] = useState(false);
  const [currentBeat, setCurrentBeat] = useState(0);
  const [isCountIn, setIsCountIn] = useState(true);
  const [samples, setSamples] = useState<Record<number, CalibrationBeatResult>>({});
  const [summary, setSummary] = useState<CalibrationSummary | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [completedWithoutEnough, setCompletedWithoutEnough] = useState(false);

  useEffect(() => {
    const unsubscribe = subscribeFrames((frame) => {
      sessionRef.current?.feedFrame(frame);
    });
    return () => {
      unsubscribe();
      sessionRef.current?.cancel();
    };
  }, [subscribeFrames]);

  const handleStartCalibration = async () => {
    setLocalError(null);
    setSummary(null);
    setSamples({});
    setCurrentBeat(0);
    setIsCountIn(true);
    setCompletedWithoutEnough(false);

    if (!isMicRunning || !mic.getAudioContext()) {
      await onStartMic(selectedDeviceId);
    }

    const ctx = mic.getAudioContext();
    if (!ctx) {
      setLocalError('无法获取 AudioContext，请检查麦克风权限后重试。');
      return;
    }

    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    setCalibrating(true);
    sessionRef.current!.start(
      ctx,
      {
        onBeatProgress: (beat, _total, countIn) => {
          setCurrentBeat(beat);
          setIsCountIn(countIn);
        },
        onSampleCaptured: (result) => {
          setSamples((prev) => ({ ...prev, [result.beatIndex]: result }));
        },
        onComplete: (resultSummary, allBeats) => {
          setCalibrating(false);
          const map: Record<number, CalibrationBeatResult> = {};
          for (const b of allBeats) {
            map[b.beatIndex] = b;
          }
          setSamples(map);
          setSummary(resultSummary);
          setCompletedWithoutEnough(resultSummary === null);
        },
      },
      noiseGateRms,
    );
  };

  const handleCancel = () => {
    sessionRef.current?.cancel();
    setCalibrating(false);
    setCurrentBeat(0);
  };

  const hardwareLatencyMs = mic.getEstimatedHardwareLatencyMs();
  const defaultOffsetMs = getDefaultOffsetMs();

  return (
    <div className="page-stack">
      <section className="panel">
        <div className="panel-header">
          <h2>当前音频延迟补偿</h2>
          <span className="pill-summary">
            {hardwareLatencyMs !== null ? `估算硬件延迟 ${hardwareLatencyMs} ms` : '开启监听后可查看估算延迟'}
          </span>
        </div>

        <div className="offset-hero">
          <div className="offset-value">
            {savedOffsetMs >= 0 ? '+' : ''}
            {Math.round(savedOffsetMs)} <span>ms</span>
          </div>
          <p className="offset-desc">
            判定时钟公式：<code>judgeTimeMs = rawSongTimeMs - calibratedOffsetMs</code>。正值表示补偿麦克风采集、
            AudioWorklet 帧缓冲与扬声器播放之间的整体延迟。
          </p>
        </div>

        <div className="manual-offset-row">
          <label className="slider-label" htmlFor="manual-offset-slider">
            手动微调（-100 ms 至 +250 ms）
          </label>
          <div className="slider-controls">
            <input
              id="manual-offset-slider"
              type="range"
              min={-100}
              max={250}
              step={1}
              value={Math.round(savedOffsetMs)}
              onChange={(e) => onSaveOffsetMs(Number(e.target.value))}
            />
            <button
              type="button"
              className="btn-secondary"
              onClick={() => onSaveOffsetMs(defaultOffsetMs)}
            >
              <IconRestart size={14} />
              恢复默认 ({defaultOffsetMs} ms)
            </button>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <h2>8 拍延迟校准向导（{CALIBRATION_BPM} BPM）</h2>
          <span className="pill-summary">
            {CALIBRATION_COUNT_IN_BEATS} 拍预备 + {CALIBRATION_MEASURED_BEATS} 拍采样
          </span>
        </div>

        <p className="wizard-tip">
          点击开始后将播放 8 声节拍点击音。请在前 <strong>2 拍预备</strong> 时听准节奏，并在后{' '}
          <strong>6 拍</strong> 每次听到点击音时在麦克风附近<strong>轻拍手或闷音拨弦</strong>。
        </p>

        <div className="beat-stepper" aria-label="校准节拍进度">
          {Array.from({ length: CALIBRATION_TOTAL_BEATS }, (_, i) => {
            const beatNum = i + 1;
            const countInBeat = i < CALIBRATION_COUNT_IN_BEATS;
            const measuredIdx = i - CALIBRATION_COUNT_IN_BEATS;
            const sample = !countInBeat ? samples[measuredIdx] : undefined;
            const isCurrent = calibrating && currentBeat === beatNum;
            const isPast = calibrating ? currentBeat > beatNum : Boolean(sample);

            return (
              <div
                key={beatNum}
                className={`beat-cell ${countInBeat ? 'count-in' : 'measure'} ${isCurrent ? 'current' : ''} ${isPast ? 'past' : ''} ${sample?.deltaMs !== null && sample?.deltaMs !== undefined ? 'captured' : ''}`}
              >
                <span className="beat-index">{countInBeat ? `预备${beatNum}` : `第${measuredIdx + 1}拍`}</span>
                <span className="beat-delta">
                  {countInBeat
                    ? '听节奏'
                    : sample?.deltaMs !== null && sample?.deltaMs !== undefined
                      ? `${sample.deltaMs >= 0 ? '+' : ''}${sample.deltaMs.toFixed(0)}ms`
                      : '--'}
                </span>
              </div>
            );
          })}
        </div>

        <div className="wizard-actions">
          {!calibrating ? (
            <button type="button" className="btn-primary" onClick={() => void handleStartCalibration()}>
              <IconMic size={15} />
              开始 8 拍校准
            </button>
          ) : (
            <button type="button" className="btn-primary btn-stop" onClick={handleCancel}>
              <IconMicOff size={15} />
              取消校准（{isCountIn ? '预备拍' : '采样中'} {currentBeat}/{CALIBRATION_TOTAL_BEATS}）
            </button>
          )}
        </div>

        {(localError || errorMsg) && <div className="alert-banner">{localError || errorMsg}</div>}

        {completedWithoutEnough && (
          <div className="alert-banner">
            有效采样不足 3 拍。请提高拍手/闷音拨弦音量，或在调音器页适当调低噪声门限后重试。
          </div>
        )}

        {summary && (
          <div className={`summary-card quality-${summary.quality}`}>
            <div className="summary-grid">
              <div>
                <span className="summary-label">建议偏移</span>
                <strong className="summary-big">
                  {summary.offsetMs >= 0 ? '+' : ''}
                  {summary.offsetMs} ms
                </strong>
              </div>
              <div>
                <span className="summary-label">时间抖动</span>
                <strong>±{summary.jitterMs.toFixed(1)} ms</strong>
              </div>
              <div>
                <span className="summary-label">采样质量</span>
                <strong>{QUALITY_LABELS[summary.quality]}</strong>
              </div>
              <div>
                <span className="summary-label">有效 / 剔除</span>
                <strong>
                  {summary.usedCount} / {summary.discardedCount}
                </strong>
              </div>
            </div>
            <button
              type="button"
              className="btn-primary"
              onClick={() => onSaveOffsetMs(summary.offsetMs)}
            >
              <IconCheck size={15} />
              保存校准结果（{summary.offsetMs} ms）
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
