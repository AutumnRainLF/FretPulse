import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MicCaptureController, type CaptureMode, type RawAudioFrame } from '../audio';
import type { ChartDocument } from '../chart';
import { STANDARD_STRING_SPECS } from '../dsp/musicTheory';
import { APP_VERSION } from '../game';
import { loadAudioSettings, saveAudioSettings } from '../storage';
import { CalibrationPanel } from './CalibrationPanel';
import { LibraryPage } from './LibraryPage';
import { PlayPage } from './PlayPage';
import { TunerPage } from './TunerPage';

type TabId = 'play' | 'tuner' | 'library' | 'calibration' | 'overview';

interface CapabilityCheck {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

interface MilestoneCard {
  id: string;
  title: string;
  status: 'done' | 'next' | 'planned';
  summary: string;
}

const REPO_URL = 'https://github.com/AutumnRainLF/FretPulse';

const MILESTONES: readonly MilestoneCard[] = [
  {
    id: 'M0',
    title: '项目脚手架与文档规范',
    status: 'done',
    summary: '完成 Vite + React + TS + Vitest + Capacitor 配置、Chart IR 与 TempoMap。',
  },
  {
    id: 'M1',
    title: '麦克风采集、调音器与延迟校准',
    status: 'done',
    summary: 'AudioWorklet 环形缓冲、MPM 基频检测、6 弦标准调音器与 8 拍延迟校准向导。',
  },
  {
    id: 'M2',
    title: '多格式乐谱导入与 BPM 编译',
    status: 'done',
    summary: '支持 Guitar Pro (.gp*)、MusicXML/MXL、MIDI 与 ASCII Tab / ChordPro。',
  },
  {
    id: 'M3',
    title: '6 弦滚动轨道与单音判定',
    status: 'done',
    summary: 'AudioContext 主时钟、拨弦起音检测、0.5x–1.5x 变速、A-B 循环与 Wait Mode。',
  },
  {
    id: 'M4',
    title: '和弦识别与双模式玩法',
    status: 'done',
    summary: '4096 点 FFT → 12 维 Chroma 模板匹配，覆盖 12+ 常用开放和弦与混合谱面。',
  },
  {
    id: 'M5',
    title: 'Android Capacitor 打包调优',
    status: 'done',
    summary: '配置 RECORD_AUDIO 权限、横屏常亮与真机 WebView 音频缓冲校准。',
  },
];

function detectCapabilities(): CapabilityCheck[] {
  const hasWindow = typeof window !== 'undefined';
  const hasAudioContext =
    hasWindow &&
    ('AudioContext' in window ||
      'webkitAudioContext' in (window as unknown as Record<string, unknown>));
  const hasAudioWorklet = hasWindow && 'AudioWorkletNode' in window;
  const hasGetUserMedia =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  const hasCanvas2d = (() => {
    if (typeof document === 'undefined') return false;
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext && canvas.getContext('2d'));
  })();
  const hasIndexedDb = hasWindow && 'indexedDB' in window;
  const isSecure = hasWindow && window.isSecureContext;
  const isCapacitorNative =
    hasWindow &&
    Boolean((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());

  return [
    {
      id: 'platform',
      label: '运行环境',
      ok: true,
      detail: isCapacitorNative ? 'Capacitor Android 原生容器' : 'Web 浏览器实时模式',
    },
    {
      id: 'secure',
      label: 'Secure Context',
      ok: isSecure,
      detail: isSecure ? 'HTTPS / localhost 安全上下文就绪' : '需要 HTTPS 或 localhost 才能采集麦克风',
    },
    {
      id: 'audio-ctx',
      label: 'AudioContext',
      ok: hasAudioContext,
      detail: hasAudioContext ? 'Web Audio API 主时钟可用' : '浏览器不支持 AudioContext',
    },
    {
      id: 'worklet',
      label: 'AudioWorklet',
      ok: hasAudioWorklet,
      detail: hasAudioWorklet ? '独立低延迟音频线程可用' : '不支持 AudioWorkletNode',
    },
    {
      id: 'gum',
      label: 'getUserMedia',
      ok: hasGetUserMedia,
      detail: hasGetUserMedia ? '可请求麦克风音频流' : '当前环境无法访问麦克风 API',
    },
    {
      id: 'canvas',
      label: 'Canvas 2D',
      ok: hasCanvas2d,
      detail: hasCanvas2d ? '6 弦滚动轨道渲染可用' : '不支持 Canvas 2D',
    },
    {
      id: 'idb',
      label: 'IndexedDB',
      ok: hasIndexedDb,
      detail: hasIndexedDb ? '本地离线曲库与成绩缓存可用' : '不支持 IndexedDB',
    },
  ];
}

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>('play');
  const [selectedPlayChart, setSelectedPlayChart] = useState<ChartDocument | null>(null);
  const [settings, setSettings] = useState(() => loadAudioSettings());
  const [isMicRunning, setIsMicRunning] = useState(false);
  const [captureMode, setCaptureMode] = useState<CaptureMode | null>(null);
  const [sampleRate, setSampleRate] = useState(48000);
  const [micError, setMicError] = useState<string | null>(null);

  const micRef = useRef<MicCaptureController | null>(null);
  if (!micRef.current) {
    micRef.current = new MicCaptureController();
  }
  const frameListenersRef = useRef(new Set<(frame: RawAudioFrame) => void>());

  const subscribeFrames = useCallback((listener: (frame: RawAudioFrame) => void) => {
    frameListenersRef.current.add(listener);
    return () => {
      frameListenersRef.current.delete(listener);
    };
  }, []);

  const handleStartMic = useCallback(async (deviceId?: string | null) => {
    setMicError(null);
    try {
      const res = await micRef.current!.start({
        deviceId: deviceId ?? null,
        frameSize: 2048,
        hopSize: 512,
        onFrame: (frame) => {
          for (const listener of frameListenersRef.current) {
            listener(frame);
          }
        },
        onError: (err) => setMicError(err.message),
      });
      setCaptureMode(res.mode);
      setSampleRate(res.sampleRate);
      setIsMicRunning(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setMicError(`麦克风启动失败：${msg}`);
      setIsMicRunning(false);
    }
  }, []);

  const handleStopMic = useCallback(async () => {
    await micRef.current!.stop();
    setIsMicRunning(false);
    setCaptureMode(null);
  }, []);

  useEffect(() => {
    return () => {
      void micRef.current?.stop();
    };
  }, []);

  const updateSettings = useCallback((partial: Partial<typeof settings>) => {
    const next = saveAudioSettings(partial);
    setSettings(next);
  }, []);

  const capabilities = useMemo(() => detectCapabilities(), []);
  const passedCount = capabilities.filter((c) => c.ok).length;

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            FP
          </div>
          <div>
            <h1>
              弦律 FretPulse <span className="version">v{APP_VERSION}</span>
            </h1>
            <p className="subtitle">基于麦克风音频识别的现实吉他音游 · Web &amp; Android</p>
          </div>
        </div>
        <div className="top-actions">
          <span className="badge badge-offset">延迟补偿 {Math.round(settings.calibratedOffsetMs)} ms</span>
          <span className="badge badge-ready">M5 Ready</span>
          <a className="repo-link" href={REPO_URL} target="_blank" rel="noreferrer">
            GitHub 仓库
          </a>
        </div>
      </header>

      <nav className="tab-bar" role="tablist" aria-label="功能导航">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'play'}
          className={`tab-btn ${activeTab === 'play' ? 'active' : ''}`}
          onClick={() => setActiveTab('play')}
        >
          演奏 (Play)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'tuner'}
          className={`tab-btn ${activeTab === 'tuner' ? 'active' : ''}`}
          onClick={() => setActiveTab('tuner')}
        >
          调音器 (Tuner)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'library'}
          className={`tab-btn ${activeTab === 'library' ? 'active' : ''}`}
          onClick={() => setActiveTab('library')}
        >
          曲库与导入 (Library)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'calibration'}
          className={`tab-btn ${activeTab === 'calibration' ? 'active' : ''}`}
          onClick={() => setActiveTab('calibration')}
        >
          延迟校准 (Calibration)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'overview'}
          className={`tab-btn ${activeTab === 'overview' ? 'active' : ''}`}
          onClick={() => setActiveTab('overview')}
        >
          系统概览 (Overview)
        </button>
      </nav>

      <main className="main-content">
        {activeTab === 'play' && (
          <PlayPage
            chart={selectedPlayChart}
            mic={micRef.current}
            isMicRunning={isMicRunning}
            calibratedOffsetMs={settings.calibratedOffsetMs}
            noiseGateRms={settings.noiseGateRms}
            a4Hz={settings.a4Hz}
            selectedDeviceId={settings.preferredDeviceId}
            onStartMic={handleStartMic}
            subscribeFrames={subscribeFrames}
            onBackToLibrary={() => setActiveTab('library')}
            onGoToCalibration={() => setActiveTab('calibration')}
            onChartLoaded={(c) => setSelectedPlayChart(c)}
            errorMsg={micError}
          />
        )}

        {activeTab === 'tuner' && (
          <TunerPage
            mic={micRef.current}
            isMicRunning={isMicRunning}
            captureMode={captureMode}
            sampleRate={sampleRate}
            selectedDeviceId={settings.preferredDeviceId}
            a4Hz={settings.a4Hz}
            noiseGateRms={settings.noiseGateRms}
            onStartMic={handleStartMic}
            onStopMic={handleStopMic}
            onChangeDevice={(preferredDeviceId) => updateSettings({ preferredDeviceId })}
            onChangeA4={(a4Hz) => updateSettings({ a4Hz })}
            onChangeNoiseGate={(noiseGateRms) => updateSettings({ noiseGateRms })}
            subscribeFrames={subscribeFrames}
            errorMsg={micError}
          />
        )}

        {activeTab === 'library' && (
          <LibraryPage
            onSelectPlayChart={(c) => {
              setSelectedPlayChart(c);
              setActiveTab('play');
            }}
          />
        )}

        {activeTab === 'calibration' && (
          <CalibrationPanel
            mic={micRef.current}
            isMicRunning={isMicRunning}
            savedOffsetMs={settings.calibratedOffsetMs}
            noiseGateRms={settings.noiseGateRms}
            selectedDeviceId={settings.preferredDeviceId}
            onStartMic={handleStartMic}
            onSaveOffsetMs={(calibratedOffsetMs) => updateSettings({ calibratedOffsetMs })}
            subscribeFrames={subscribeFrames}
            errorMsg={micError}
          />
        )}

        {activeTab === 'overview' && (
          <div className="page-stack">
            <section className="panel">
              <div className="panel-header">
                <h2>浏览器实时音频能力自检</h2>
                <span className="pill-summary">
                  {passedCount} / {capabilities.length} 项通过
                </span>
              </div>
              <div className="capability-grid">
                {capabilities.map((cap) => (
                  <div key={cap.id} className={`cap-card ${cap.ok ? 'cap-ok' : 'cap-warn'}`}>
                    <div className="cap-row">
                      <span className="cap-name">{cap.label}</span>
                      <span className={`cap-badge ${cap.ok ? 'ok' : 'warn'}`}>
                        {cap.ok ? 'OK' : 'WARN'}
                      </span>
                    </div>
                    <p className="cap-detail">{cap.detail}</p>
                  </div>
                ))}
              </div>
            </section>

            <section className="panel">
              <div className="panel-header">
                <h2>标准调弦参考（EADGBE）</h2>
                <span className="pill-summary">A4 = {settings.a4Hz} Hz</span>
              </div>
              <div className="tuning-strip">
                {STANDARD_STRING_SPECS.map((s) => (
                  <div key={s.stringNumber} className="string-chip">
                    <span className="string-idx">{s.label}</span>
                    <span className="string-note">{s.noteName}</span>
                    <span className="string-freq">{s.freqHz.toFixed(2)} Hz</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="panel">
              <div className="panel-header">
                <h2>里程碑进度（M0 – M5）</h2>
                <span className="pill-summary">M0–M5 全部完成</span>
              </div>
              <div className="milestone-grid">
                {MILESTONES.map((m) => (
                  <article key={m.id} className={`milestone-card status-${m.status}`}>
                    <div className="milestone-head">
                      <span className="milestone-id">{m.id}</span>
                      <span className="milestone-tag">
                        {m.status === 'done' ? '已完成' : m.status === 'next' ? '下一步' : '规划中'}
                      </span>
                    </div>
                    <h3>{m.title}</h3>
                    <p>{m.summary}</p>
                  </article>
                ))}
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
