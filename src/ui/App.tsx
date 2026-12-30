import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MicCaptureController, type CaptureMode, type RawAudioFrame } from '../audio';
import type { ChartDocument } from '../chart';
import { STANDARD_STRING_SPECS } from '../dsp/musicTheory';
import { APP_VERSION } from '../game';
import {
  clearPracticeRecords,
  computeChartBests,
  listPracticeRecords,
  loadAudioSettings,
  saveAudioSettings,
  type PracticeRecord,
} from '../storage';
import { AppearanceDrawer } from './AppearanceDrawer';
import { CalibrationPanel } from './CalibrationPanel';
import { LibraryPage } from './LibraryPage';
import { PlayPage } from './PlayPage';
import { TunerPage } from './TunerPage';

type TabId = 'play' | 'library' | 'tuner' | 'calibration' | 'overview';

interface CapabilityCheck {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

const REPO_URL = 'https://github.com/AutumnRainLF/FretPulse';

const NAV_ITEMS: ReadonlyArray<{ id: TabId; label: string; shortLabel: string; icon: string }> = [
  { id: 'play', label: '演奏 (Play)', shortLabel: '演奏', icon: '🎸' },
  { id: 'library', label: '曲库与导入 (Library)', shortLabel: '曲库', icon: '🎼' },
  { id: 'tuner', label: '调音器 (Tuner)', shortLabel: '调音', icon: '🎛' },
  { id: 'calibration', label: '延迟校准 (Calibration)', shortLabel: '校准', icon: '⏱' },
  { id: 'overview', label: '档案与概览 (Records)', shortLabel: '档案', icon: '🏆' },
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
  const hasWebGL = (() => {
    if (typeof document === 'undefined') return false;
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  })();
  const hasIndexedDb = hasWindow && 'indexedDB' in window;
  const isSecure = hasWindow && window.isSecureContext;
  const isCapacitorNative =
    hasWindow &&
    Boolean(
      (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor
        ?.isNativePlatform?.(),
    );

  return [
    {
      id: 'platform',
      label: '运行环境',
      ok: true,
      detail: isCapacitorNative ? 'Capacitor Android 竖屏原生容器' : 'Web 浏览器实时模式',
    },
    {
      id: 'secure',
      label: 'Secure Context',
      ok: isSecure,
      detail: isSecure ? 'HTTPS / localhost 安全上下文就绪' : '需要 HTTPS 或 localhost 才能采集麦克风',
    },
    {
      id: 'webgl',
      label: 'WebGL 3D',
      ok: hasWebGL,
      detail: hasWebGL ? 'Three.js 3D 指板引擎可用' : '将自动降级为 2D Canvas 轨道',
    },
    {
      id: 'audio-ctx',
      label: 'AudioContext',
      ok: hasAudioContext,
      detail: hasAudioContext ? 'Web Audio + 离线 SF2 吉他采样可用' : '浏览器不支持 AudioContext',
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
      id: 'idb',
      label: 'IndexedDB',
      ok: hasIndexedDb,
      detail: hasIndexedDb ? '离线曲库与练琴档案可用' : '不支持 IndexedDB',
    },
  ];
}

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>('play');
  const [selectedPlayChart, setSelectedPlayChart] = useState<ChartDocument | null>(null);
  const [settings, setSettings] = useState(() => loadAudioSettings());
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [isMicRunning, setIsMicRunning] = useState(false);
  const [captureMode, setCaptureMode] = useState<CaptureMode | null>(null);
  const [sampleRate, setSampleRate] = useState(48000);
  const [micError, setMicError] = useState<string | null>(null);
  const [records, setRecords] = useState<PracticeRecord[]>([]);

  const micRef = useRef<MicCaptureController | null>(null);
  if (!micRef.current) {
    micRef.current = new MicCaptureController();
  }
  const frameListenersRef = useRef(new Set<(frame: RawAudioFrame) => void>());

  // Apply theme & glass CSS variables globally
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = settings.theme;
    root.style.setProperty('--glass-blur', `${settings.glassBlurPx}px`);
    root.style.setProperty('--glass-opacity', String(settings.glassOpacity));
  }, [settings.theme, settings.glassBlurPx, settings.glassOpacity]);

  const refreshRecords = useCallback(async () => {
    const list = await listPracticeRecords().catch(() => []);
    setRecords(list);
    return list;
  }, []);

  useEffect(() => {
    void refreshRecords();
  }, [refreshRecords]);

  const chartBests = useMemo(() => computeChartBests(records), [records]);
  const totalPracticeMin = useMemo(
    () => Math.round(records.reduce((acc, r) => acc + r.durationSec, 0) / 60),
    [records],
  );

  const handleRecordSaved = useCallback(
    async (chartTitle: string, score: number) => {
      const existingBest = chartBests.find((b) => b.chartTitle === chartTitle)?.bestScore ?? 0;
      const isNewBest = score > existingBest;
      window.setTimeout(() => {
        void refreshRecords();
      }, 150);
      return isNewBest;
    },
    [chartBests, refreshRecords],
  );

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
    <div className="app-root">
      {/* Ambient aurora backdrop so Frosted Glass & Acrylic panels visibly refract light */}
      <div className="ambient-bg" aria-hidden="true">
        <div className="orb orb-1" />
        <div className="orb orb-2" />
        <div className="orb orb-3" />
      </div>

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
              <p className="subtitle">3D 真实吉他音游 · 离线 SF2 采样 · 毛玻璃/亚克力主题</p>
            </div>
          </div>
          <div className="top-actions">
            <button
              type="button"
              className={`chip-toggle appearance-btn ${appearanceOpen ? 'active' : ''}`}
              onClick={() => setAppearanceOpen((v) => !v)}
            >
              🎨 外观与音色
            </button>
            <span className="badge badge-offset">
              延迟 {Math.round(settings.calibratedOffsetMs)} ms
            </span>
            <a className="repo-link" href={REPO_URL} target="_blank" rel="noreferrer">
              GitHub
            </a>
          </div>
        </header>

        {appearanceOpen && (
          <AppearanceDrawer
            theme={settings.theme}
            glassBlurPx={settings.glassBlurPx}
            glassOpacity={settings.glassOpacity}
            guitarTone={settings.guitarTone}
            renderEngine={settings.renderEngine}
            graphicsQuality={settings.graphicsQuality}
            onChangeTheme={(theme) => updateSettings({ theme })}
            onChangeBlur={(glassBlurPx) => updateSettings({ glassBlurPx })}
            onChangeOpacity={(glassOpacity) => updateSettings({ glassOpacity })}
            onChangeTone={(guitarTone) => updateSettings({ guitarTone })}
            onChangeEngine={(renderEngine) => updateSettings({ renderEngine })}
            onChangeQuality={(graphicsQuality) => updateSettings({ graphicsQuality })}
            onClose={() => setAppearanceOpen(false)}
          />
        )}

        {/* Desktop top tab bar */}
        <nav className="tab-bar desktop-tabs" role="tablist" aria-label="功能导航">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={activeTab === item.id}
              className={`tab-btn ${activeTab === item.id ? 'active' : ''}`}
              onClick={() => setActiveTab(item.id)}
            >
              {item.label}
            </button>
          ))}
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
              guitarTone={settings.guitarTone}
              backingEnabled={settings.backingEnabled}
              backingVolume={settings.backingVolume}
              metronomeVolume={settings.metronomeVolume}
              sfxVolume={settings.sfxVolume}
              renderEngine={settings.renderEngine}
              graphicsQuality={settings.graphicsQuality}
              theme={settings.theme}
              onStartMic={handleStartMic}
              subscribeFrames={subscribeFrames}
              onBackToLibrary={() => setActiveTab('library')}
              onGoToCalibration={() => setActiveTab('calibration')}
              onChartLoaded={(c) => setSelectedPlayChart(c)}
              onChangeBackingEnabled={(backingEnabled) => updateSettings({ backingEnabled })}
              onChangeBackingVolume={(backingVolume) => updateSettings({ backingVolume })}
              onChangeMetronomeVolume={(metronomeVolume) => updateSettings({ metronomeVolume })}
              onChangeSfxVolume={(sfxVolume) => updateSettings({ sfxVolume })}
              onChangeRenderEngine={(renderEngine) => updateSettings({ renderEngine })}
              onChangeQuality={(graphicsQuality) => updateSettings({ graphicsQuality })}
              onRecordSaved={handleRecordSaved}
              errorMsg={micError}
            />
          )}

          {activeTab === 'library' && (
            <LibraryPage
              guitarTone={settings.guitarTone}
              chartBests={chartBests}
              onChangeTone={(guitarTone) => updateSettings({ guitarTone })}
              onSelectPlayChart={(c) => {
                setSelectedPlayChart(c);
                setActiveTab('play');
              }}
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
              guitarTone={settings.guitarTone}
              onStartMic={handleStartMic}
              onStopMic={handleStopMic}
              onChangeDevice={(preferredDeviceId) => updateSettings({ preferredDeviceId })}
              onChangeA4={(a4Hz) => updateSettings({ a4Hz })}
              onChangeNoiseGate={(noiseGateRms) => updateSettings({ noiseGateRms })}
              onChangeTone={(guitarTone) => updateSettings({ guitarTone })}
              subscribeFrames={subscribeFrames}
              errorMsg={micError}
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
                  <h2>练琴成绩档案（IndexedDB 本地保存）</h2>
                  <div className="chart-actions">
                    <span className="pill-summary">
                      共 {records.length} 次 · 累计 {totalPracticeMin} 分钟
                    </span>
                    {records.length > 0 && (
                      <button
                        type="button"
                        className="btn-secondary btn-danger-outline"
                        onClick={() => void clearPracticeRecords().then(refreshRecords)}
                      >
                        清空档案
                      </button>
                    )}
                  </div>
                </div>

                {chartBests.length === 0 ? (
                  <p className="empty-hint">还没有演奏记录，去「演奏」页完成一首曲目吧。</p>
                ) : (
                  <div className="records-list">
                    {chartBests.map((b) => (
                      <div key={b.chartTitle} className="saved-card">
                        <div>
                          <strong>{b.chartTitle}</strong>
                          <div className="saved-meta">
                            <span>最高分 {b.bestScore.toLocaleString()}</span>
                            <span>最佳准确率 {b.bestAccuracyPct.toFixed(1)}%</span>
                            <span>最大连击 {b.bestCombo}</span>
                            <span>练习 {b.playCount} 次</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="panel">
                <div className="panel-header">
                  <h2>设备能力自检</h2>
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
            </div>
          )}
        </main>
      </div>

      {/* Mobile portrait fixed bottom glass navigation bar */}
      <nav className="bottom-nav" aria-label="移动端底部导航">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`bottom-nav-btn ${activeTab === item.id ? 'active' : ''}`}
            onClick={() => setActiveTab(item.id)}
          >
            <span className="bottom-nav-icon" aria-hidden="true">
              {item.icon}
            </span>
            <span>{item.shortLabel}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
