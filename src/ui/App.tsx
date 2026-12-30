import { useMemo } from 'react';
import { STANDARD_STRING_SPECS } from '../dsp/musicTheory';
import { APP_VERSION } from '../game';

interface CapabilityCheck {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

interface MilestoneCard {
  id: string;
  title: string;
  status: 'ready' | 'next' | 'planned';
  summary: string;
}

const REPO_URL = 'https://github.com/AutumnRainLF/guitar-rhythm';

const MILESTONES: readonly MilestoneCard[] = [
  {
    id: 'M1',
    title: '麦克风采集、调音器与延迟校准',
    status: 'next',
    summary: 'AudioWorklet 环形缓冲、MPM 基频检测、6 弦标准调音器与延迟校准向导。',
  },
  {
    id: 'M2',
    title: '多格式乐谱导入与 BPM 编译',
    status: 'planned',
    summary: '支持 Guitar Pro (.gp*)、MusicXML/MXL、MIDI 与 ASCII Tab / ChordPro。',
  },
  {
    id: 'M3',
    title: '6 弦滚动轨道与单音判定',
    status: 'planned',
    summary: 'AudioContext 主时钟、拨弦起音检测、0.5x–1.5x 变速、A-B 循环与 Wait Mode。',
  },
  {
    id: 'M4',
    title: '和弦识别与双模式玩法',
    status: 'planned',
    summary: '4096 点 FFT → 12 维 Chroma 模板匹配，覆盖 12+ 常用开放和弦与混合谱面。',
  },
  {
    id: 'M5',
    title: 'Android Capacitor 打包调优',
    status: 'planned',
    summary: '配置 RECORD_AUDIO 权限、横屏常亮与真机 WebView 音频缓冲校准。',
  },
];

function detectCapabilities(): CapabilityCheck[] {
  const hasWindow = typeof window !== 'undefined';
  const hasAudioContext =
    hasWindow &&
    ('AudioContext' in window || 'webkitAudioContext' in (window as unknown as Record<string, unknown>));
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

  return [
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
          <span className="badge badge-ready">M0 Ready</span>
          <a className="repo-link" href={REPO_URL} target="_blank" rel="noreferrer">
            GitHub 仓库
          </a>
        </div>
      </header>

      <main className="main-grid">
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
            <span className="pill-summary">A4 = 440 Hz</span>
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
            <h2>后续里程碑路线（M1 – M5）</h2>
            <span className="pill-summary">M0 骨架已就绪</span>
          </div>
          <div className="milestone-grid">
            {MILESTONES.map((m) => (
              <article key={m.id} className={`milestone-card status-${m.status}`}>
                <div className="milestone-head">
                  <span className="milestone-id">{m.id}</span>
                  <span className="milestone-tag">{m.status === 'next' ? '下一步' : '规划中'}</span>
                </div>
                <h3>{m.title}</h3>
                <p>{m.summary}</p>
              </article>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
