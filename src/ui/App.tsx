import { type ComponentType, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MicCaptureController,
  realGuitarPlayer,
  type CaptureMode,
  type RawAudioFrame,
} from '../audio';
import type { ChartDocument } from '../chart';
import { buildGuitarStringSpecs, getTuningPreset } from '../dsp/musicTheory';
import { APP_VERSION } from '../game';
import {
  applyThemeRenderEffect,
  getNativeRenderEffectCapabilities,
  type RenderEffectCapabilities,
} from '../native/renderEffect';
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
import {
  IconBook,
  IconExternal,
  IconGauge,
  IconGuitar,
  IconPalette,
  IconTimer,
  IconTrash,
  IconTrophy,
  type IconProps,
} from './Icons';
import { LibraryPage } from './LibraryPage';
import { PlayPage } from './PlayPage';
import { PracticeCalendarCard } from './PracticeCalendarCard';
import { TunerPage } from './TunerPage';

type TabId = 'play' | 'library' | 'tuner' | 'calibration' | 'overview';

interface CapabilityCheck {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

const REPO_URL = 'https://github.com/AutumnRainLF/FretPulse';

const NAV_ITEMS: ReadonlyArray<{
  id: TabId;
  label: string;
  shortLabel: string;
  Icon: ComponentType<IconProps>;
}> = [
  { id: 'play', label: '演奏', shortLabel: '演奏', Icon: IconGuitar },
  { id: 'library', label: '曲库', shortLabel: '曲库', Icon: IconBook },
  { id: 'tuner', label: '调音', shortLabel: '调音', Icon: IconGauge },
  { id: 'calibration', label: '校准', shortLabel: '校准', Icon: IconTimer },
  { id: 'overview', label: '档案', shortLabel: '档案', Icon: IconTrophy },
];

function detectCapabilities(renderEffectCaps: RenderEffectCapabilities | null): CapabilityCheck[] {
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

  const reDetail = renderEffectCaps?.available
    ? `API ${renderEffectCaps.sdkInt} 原生 RenderEffect 已启用（跨窗模糊 ${renderEffectCaps.crossWindowBlurEnabled ? 'ON' : '系统关闭'}）`
    : isCapacitorNative
      ? 'Android API < 31，自动回退至 CSS backdrop-filter'
      : 'Web 模式使用 Three.js 柔光 Bloom + CSS RenderEffect 滤镜';

  return [
    {
      id: 'platform',
      label: '运行环境',
      ok: true,
      detail: isCapacitorNative ? 'Capacitor Android 竖屏原生容器' : 'Web 浏览器实时模式',
    },
    {
      id: 'render-effect',
      label: 'RenderEffect',
      ok: true,
      detail: reDetail,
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
      detail: hasWebGL ? 'Three.js + Blender PBR 贴图 + 柔光 Bloom 可用' : '将自动降级为 2D Canvas 轨道',
    },
    {
      id: 'audio-ctx',
      label: 'AudioContext',
      ok: hasAudioContext,
      detail: hasAudioContext ? 'Web Audio + GeneralUser GS SF3 洁净混音可用' : '浏览器不支持 AudioContext',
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
  const [isPlayingActive, setIsPlayingActive] = useState(false);
  const [captureMode, setCaptureMode] = useState<CaptureMode | null>(null);
  const [sampleRate, setSampleRate] = useState(48000);
  const [micError, setMicError] = useState<string | null>(null);
  const [records, setRecords] = useState<PracticeRecord[]>([]);
  const [renderEffectCaps, setRenderEffectCaps] = useState<RenderEffectCapabilities | null>(null);

  const micRef = useRef<MicCaptureController | null>(null);
  if (!micRef.current) {
    micRef.current = new MicCaptureController();
  }
  const frameListenersRef = useRef(new Set<(frame: RawAudioFrame) => void>());

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = settings.theme;
    root.style.setProperty('--glass-blur', `${settings.glassBlurPx}px`);
    root.style.setProperty('--glass-opacity', String(settings.glassOpacity));
    void applyThemeRenderEffect(settings.theme, settings.glassBlurPx);
  }, [settings.theme, settings.glassBlurPx, settings.glassOpacity]);

  useEffect(() => {
    realGuitarPlayer.setMixOptions({
      reverbPreset: settings.reverbPreset,
      reverbMix: settings.reverbMix,
    });
  }, [settings.reverbPreset, settings.reverbMix]);

  useEffect(() => {
    void getNativeRenderEffectCapabilities().then(setRenderEffectCaps);
  }, []);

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
  const activeStringSpecs = useMemo(
    () => buildGuitarStringSpecs(settings.tuningPreset, settings.capoFret, settings.a4Hz),
    [settings.tuningPreset, settings.capoFret, settings.a4Hz],
  );
  const activeTuningSpec = useMemo(
    () => getTuningPreset(settings.tuningPreset),
    [settings.tuningPreset],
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

  const capabilities = useMemo(
    () => detectCapabilities(renderEffectCaps),
    [renderEffectCaps],
  );
  const passedCount = capabilities.filter((c) => c.ok).length;
  const activeTabIndex = Math.max(
    0,
    NAV_ITEMS.findIndex((item) => item.id === activeTab),
  );
  const immersiveActive = activeTab === 'play' && isPlayingActive && settings.immersivePlay;

  return (
    <div className={`app-root ${immersiveActive ? 'immersive-active' : ''}`}>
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
              <p className="subtitle">
                {activeTuningSpec.shortLabel}
                {settings.capoFret > 0 ? ` · Capo ${settings.capoFret}` : ''} · 洁净 SF3 混音 · 柔光 PBR 3D
              </p>
            </div>
          </div>
          <div className="top-actions">
            <button
              type="button"
              className={`chip-toggle appearance-btn ${appearanceOpen ? 'active' : ''}`}
              onClick={() => setAppearanceOpen(true)}
            >
              <span className="status-led" aria-hidden="true" />
              <IconPalette size={15} />
              设置
            </button>
            <span className="badge badge-offset">
              延迟 {Math.round(settings.calibratedOffsetMs)} ms
            </span>
            <a className="repo-link" href={REPO_URL} target="_blank" rel="noreferrer">
              <IconExternal size={14} />
              GitHub
            </a>
          </div>
        </header>

        <main className="main-content">
          <div key={activeTab} className="tab-view-enter">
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
                reverbPreset={settings.reverbPreset}
                reverbMix={settings.reverbMix}
                metronomeStyle={settings.metronomeStyle}
                backingEnabled={settings.backingEnabled}
                backingVolume={settings.backingVolume}
                metronomeVolume={settings.metronomeVolume}
                sfxVolume={settings.sfxVolume}
                renderEngine={settings.renderEngine}
                graphicsQuality={settings.graphicsQuality}
                cameraPreset={settings.cameraPreset}
                immersivePlay={settings.immersivePlay}
                tuningPreset={settings.tuningPreset}
                capoFret={settings.capoFret}
                theme={settings.theme}
                onStartMic={handleStartMic}
                subscribeFrames={subscribeFrames}
                onBackToLibrary={() => setActiveTab('library')}
                onGoToCalibration={() => setActiveTab('calibration')}
                onChartLoaded={(c) => setSelectedPlayChart(c)}
                onChangeReverbPreset={(reverbPreset) => updateSettings({ reverbPreset })}
                onChangeReverbMix={(reverbMix) => updateSettings({ reverbMix })}
                onChangeMetronomeStyle={(metronomeStyle) => updateSettings({ metronomeStyle })}
                onChangeBackingEnabled={(backingEnabled) => updateSettings({ backingEnabled })}
                onChangeBackingVolume={(backingVolume) => updateSettings({ backingVolume })}
                onChangeMetronomeVolume={(metronomeVolume) => updateSettings({ metronomeVolume })}
                onChangeSfxVolume={(sfxVolume) => updateSettings({ sfxVolume })}
                onChangeRenderEngine={(renderEngine) => updateSettings({ renderEngine })}
                onChangeQuality={(graphicsQuality) => updateSettings({ graphicsQuality })}
                onChangeCameraPreset={(cameraPreset) => updateSettings({ cameraPreset })}
                onChangeImmersivePlay={(immersivePlay) => updateSettings({ immersivePlay })}
                onPlayingStateChange={setIsPlayingActive}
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
                tuningPreset={settings.tuningPreset}
                capoFret={settings.capoFret}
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
                <PracticeCalendarCard
                  records={records}
                  dailyGoalMin={settings.dailyGoalMin}
                  onChangeDailyGoalMin={(dailyGoalMin) => updateSettings({ dailyGoalMin })}
                />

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
                          <IconTrash size={14} />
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
                    <h2>
                      当前调弦参考 · {activeTuningSpec.shortLabel}
                      {settings.capoFret > 0 ? ` · Capo ${settings.capoFret}` : ''}
                    </h2>
                    <span className="pill-summary">A4 = {settings.a4Hz} Hz</span>
                  </div>
                  <div className="tuning-strip">
                    {activeStringSpecs.map((s) => (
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
          </div>
        </main>
      </div>

      {/* Secondary Modal Dialog for Theme / Studio Audio / Tuning / Goal Settings */}
      <AppearanceDrawer
        open={appearanceOpen}
        theme={settings.theme}
        glassBlurPx={settings.glassBlurPx}
        glassOpacity={settings.glassOpacity}
        guitarTone={settings.guitarTone}
        reverbPreset={settings.reverbPreset}
        reverbMix={settings.reverbMix}
        metronomeStyle={settings.metronomeStyle}
        renderEngine={settings.renderEngine}
        graphicsQuality={settings.graphicsQuality}
        cameraPreset={settings.cameraPreset}
        immersivePlay={settings.immersivePlay}
        tuningPreset={settings.tuningPreset}
        capoFret={settings.capoFret}
        dailyGoalMin={settings.dailyGoalMin}
        onChangeTheme={(theme) => updateSettings({ theme })}
        onChangeBlur={(glassBlurPx) => updateSettings({ glassBlurPx })}
        onChangeOpacity={(glassOpacity) => updateSettings({ glassOpacity })}
        onChangeTone={(guitarTone) => updateSettings({ guitarTone })}
        onChangeReverbPreset={(reverbPreset) => updateSettings({ reverbPreset })}
        onChangeReverbMix={(reverbMix) => updateSettings({ reverbMix })}
        onChangeMetronomeStyle={(metronomeStyle) => updateSettings({ metronomeStyle })}
        onChangeEngine={(renderEngine) => updateSettings({ renderEngine })}
        onChangeQuality={(graphicsQuality) => updateSettings({ graphicsQuality })}
        onChangeCameraPreset={(cameraPreset) => updateSettings({ cameraPreset })}
        onChangeImmersivePlay={(immersivePlay) => updateSettings({ immersivePlay })}
        onChangeTuningPreset={(tuningPreset) => updateSettings({ tuningPreset })}
        onChangeCapoFret={(capoFret) => updateSettings({ capoFret })}
        onChangeDailyGoalMin={(dailyGoalMin) => updateSettings({ dailyGoalMin })}
        onClose={() => setAppearanceOpen(false)}
      />

      {/* Unified Floating Elliptical Capsule Dock (Desktop & Mobile) with crisp SVG Icons */}
      <nav className="pill-dock" role="tablist" aria-label="页面切换导航">
        <div
          className="pill-dock-indicator"
          aria-hidden="true"
          style={{
            transform: `translate3d(${activeTabIndex * 100}%, 0, 0)`,
          }}
        />
        {NAV_ITEMS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            className={`pill-dock-btn ${activeTab === id ? 'active' : ''}`}
            onClick={() => setActiveTab(id)}
          >
            <Icon size={17} className="pill-dock-icon" />
            <span className="pill-dock-label">{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
