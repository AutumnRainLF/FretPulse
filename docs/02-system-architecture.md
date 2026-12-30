# 02 — 系统架构与数据规范

## 1. 分层架构总览

系统遵循**音频实时路径与 UI 渲染解耦**原则：高优先级的音频采样、基频与起音特征提取运行在独立的 `AudioWorklet` 线程中，UI 层仅消费低频判定结果与可视化快照。

```mermaid
flowchart TD
    subgraph Input["输入与乐谱导入层"]
        MIC["真实吉他 / 麦克风\n(48kHz Mono, 禁用AGC/NS/AEC)"]
        FILES["乐谱文件导入\n(.gp* / .xml / .mxl / .mid / .txt / .cho)"]
    end

    subgraph AudioDSP["实时音频与 DSP 层 (AudioWorklet + Worker)"]
        AW["AudioWorkletProcessor\n环形缓冲 (128 -> 2048/4096)"]
        PRE["预处理\n带通滤波 (65-2500Hz) + 动态噪声门"]
        PITCH["单音基频检测\nMPM (pitchy) + 泛音校验"]
        ONSET["起音检测\nSpectral Flux + HFC + RMS delta"]
        CHORD["和弦识别\n4096 FFT -> 12维 Chroma 模板匹配"]
    end

    subgraph ChartLayer["乐谱编译层 (src/chart)"]
        ADAPTERS["格式适配器\nAlphaTab / Tone.js MIDI / ASCII & ChordPro"]
        TEMPO["TempoMap 引擎\n分段 Tick -> ms + BPM 缩放"]
        FINGER["DP 弦品指法优化器\n(针对 MIDI 缺失弦品信息)"]
        IR["统一谱面中间表示\nChartDocument v1"]
    end

    subgraph CoreGame["核心游戏与主时钟层 (src/game)"]
        CLOCK["主时钟\nAudioContext.currentTime\n+ calibratedOffsetMs"]
        JUDGE["判定状态机\nPerfect/Great/Good/Miss\n+ Wait Mode / A-B Loop"]
        SCORE["计分 / 连击 / 偏移统计"]
    end

    subgraph Present["渲染与存储层"]
        CANVAS["Canvas 2D 轨道渲染器\n60 FPS 六线谱轨道 & 粒子反馈"]
        UI["React UI 层\n曲库 / 调音器 / 校准向导 / 结算页"]
        IDB["IndexedDB 本地存储\n谱面缓存 / 成绩 / 校准参数"]
    end

    MIC --> AW --> PRE
    PRE --> PITCH
    PRE --> ONSET
    PRE --> CHORD
    PITCH --> JUDGE
    ONSET --> JUDGE
    CHORD --> JUDGE

    FILES --> ADAPTERS --> FINGER --> TEMPO --> IR
    IR --> IDB
    IR --> JUDGE
    IR --> CANVAS

    CLOCK --> JUDGE
    CLOCK --> CANVAS
    JUDGE --> SCORE --> UI
    JUDGE --> CANVAS
    IDB --> UI
```

## 2. 实时音频到判定的时序流

```mermaid
sequenceDiagram
    participant Player as 玩家 (真实吉他)
    participant Audio as AudioWorklet 线程
    participant DSP as DSP 分析器 (Pitch/Onset/Chroma)
    participant Judge as 主线程判定引擎
    participant Canvas as Canvas 60FPS 渲染

    Player->>Audio: 拨弦声波入麦 (48 kHz)
    Audio->>Audio: 写入无锁环形缓冲 (每 128 采样 / 2.67ms)
    Note over Audio,DSP: 每满 256~512 采样 (5.3~10.7ms) 触发一帧分析
    Audio->>DSP: 传递 PCM 帧 + captureAudioTime
    DSP->>DSP: 计算 RMS / Onset / 基频(Hz+clarity) / Chroma
    DSP-->>Judge: postMessage({ time, onset, freq, clarity, chord })
    Judge->>Judge: judgeTimeMs = (time - songStartTime)*1000*speed - offsetMs
    Judge->>Judge: 在活跃音符时间窗内匹配音高或和弦
    Judge->>Judge: 生成判定结果 (Perfect/Great/Good/Miss)
    Judge->>Canvas: 更新音符命中状态与粒子反馈队列
    Canvas->>Canvas: requestAnimationFrame 绘制最新轨道帧
```

## 3. 规划源码目录结构

```text
src/
├── audio/
│   ├── micCapture.ts          # 麦克风权限请求、约束配置与流生命周期管理
│   ├── audioClock.ts          # 基于 AudioContext.currentTime 的主时钟封装
│   ├── captureWorklet.ts      # AudioWorkletProcessor 环形缓冲与消息通道
│   ├── metronome.ts           # 高精度调度节拍器（基于 lookahead 队列）
│   └── latencyCalibration.ts  # 设备延迟校准向导算法
├── dsp/
│   ├── preprocess.ts          # 带通滤波、直流偏置消除、自适应噪声门
│   ├── pitchDetector.ts       # MPM/pitchy 基频检测、八度跳变防护、中值滤波
│   ├── onsetDetector.ts       # Spectral Flux + HFC + RMS delta 拨弦起音检测
│   ├── chordDetector.ts       # 4096 FFT Chroma 特征提取与和弦模板匹配
│   └── types.ts               # DspFrame / NoteEvent 类型定义
├── chart/
│   ├── types.ts               # ChartDocument v1 统一数据结构
│   ├── tempoMap.ts            # 分段 BPM / 拍号 / Tick↔ms 精确映射
│   ├── fingeringOptimizer.ts  # MIDI 音符转吉他 (string, fret) 动态规划算法
│   ├── adapters/
│   │   ├── alphaTabAdapter.ts # Guitar Pro (.gp*) 与 MusicXML (.xml/.mxl)
│   │   ├── midiAdapter.ts     # MIDI (.mid) 适配器
│   │   ├── asciiTabAdapter.ts # ASCII 六线谱 (.txt) 解析器
│   │   └── chordProAdapter.ts # ChordPro (.cho/.chordpro) 解析器
│   └── compiler.ts            # 格式自动识别与谱面校验编译入口
├── game/
│   ├── judgeEngine.ts         # 时间窗判定、音高容差、连击与偏移统计
│   ├── waitMode.ts            # 等待模式时间冻结与解冻控制器
│   ├── loopController.ts      # A-B 段落循环与变速协调器
│   └── sessionState.ts        # 游戏状态机 (idle/countdown/playing/paused/result)
├── render/
│   ├── highwayRenderer.ts     # 6 弦滚动/下落轨道 Canvas 2D 渲染
│   ├── fretOverlay.ts         # 当前/即将演奏和弦指法图绘制
│   └── feedbackEffects.ts     # 命中闪光、判定文字、偏移指示条
├── ui/
│   ├── LibraryPage.tsx        # 曲库与多格式乐谱导入界面
│   ├── PlayPage.tsx           # 演奏 HUD（变速、A-B 循环、等待模式、暂停）
│   ├── TunerPage.tsx          # 6 弦调音器与输入电平监控
│   ├── CalibrationModal.tsx   # 音频延迟校准向导弹窗
│   └── ResultPage.tsx         # 结算评分与早/晚偏移分布图
└── storage/
    └── db.ts                  # IndexedDB 封装（谱面、成绩、校准与偏好设置）
```

## 4. 主时钟与延迟补偿设计

游戏绝不使用 `Date.now()` 或 `performance.now()` 累加 `dt` 作为谱面时间源（容易受浏览器节流或掉帧漂移影响），而是统一以 `AudioContext.currentTime` 作为**单一时间源（Single Source of Truth）**：

- `rawSongTimeMs = (audioCtx.currentTime - songStartAudioTime) * 1000 * speedMultiplier`
- 判定补偿时间：
  `judgeTimeMs = rawSongTimeMs - calibratedOffsetMs`
  其中 `calibratedOffsetMs` 包含了麦克风硬件采集缓冲、AudioWorklet 帧积累延迟以及扬声器/视觉管线偏移，默认桌面端建议初值 `25 ms`、Android 建议初值 `45 ms`，并可通过校准向导实测覆盖。
- 变速（`0.5x – 1.5x`）或暂停恢复时，重锚定 `songStartAudioTime`，避免时间跳跃。
- **等待模式（Wait Mode）**：当存在到期未命中的目标音符且超过宽限窗口时，逻辑时钟冻结在 `target.startMs`，直到检测到匹配音高/和弦的稳定帧才解除冻结并推进 `songStartAudioTime`。

## 5. 统一谱面中间表示（`ChartDocument v1`）

所有外部乐谱格式（GP、MusicXML、MIDI、ASCII Tab、ChordPro）均在导入时编译为同一份 `ChartDocument v1` JSON，后续的渲染、变速、判定和存储均只依赖该 IR：

```ts
export interface ChartDocument {
  schemaVersion: '1.0';
  id: string;
  meta: {
    title: string;
    artist?: string;
    sourceFormat: 'gp' | 'musicxml' | 'midi' | 'ascii_tab' | 'chordpro';
    createdAt: string;
  };
  ppq: number; // Pulses Per Quarter note，如 960
  tuning: number[]; // 低音弦到高音弦的 MIDI 音高，标准调弦: [40, 45, 50, 55, 59, 64]
  capo: number; // 变调夹品位，默认 0
  tempoMap: TempoEvent[];
  timeSignatures: TimeSignatureEvent[];
  sections: SectionMarker[];
  tracks: ChartTrack[];
}

export interface TempoEvent {
  tick: number;
  bpm: number; // 如 120
  startMs: number; // 预计算的 1.0x 起始毫秒数
}

export interface TimeSignatureEvent {
  tick: number;
  numerator: number; // 分子，如 4
  denominator: number; // 分母，如 4
}

export interface SectionMarker {
  label: string; // 如 "Intro", "Verse 1", "Chorus"
  startTick: number;
  startMs: number;
}

export interface ChartTrack {
  id: string;
  name: string;
  mode: 'single' | 'chord' | 'mixed';
  difficulty: 'easy' | 'normal' | 'hard' | 'expert';
  notes: ChartNote[];
}

export type ChartNote = SingleChartNote | ChordChartNote;

interface BaseChartNote {
  id: string;
  kind: 'single' | 'chord';
  startTick: number;
  durationTick: number;
  startMs: number; // 1.0x 速度下的基准毫秒时间
  durationMs: number;
  measureIndex: number; // 0-based 小节序号
  beatIndex: number; // 小节内拍位（浮点，如 0, 0.5, 1.0）
  isRest?: boolean;
}

export interface SingleChartNote extends BaseChartNote {
  kind: 'single';
  string: 1 | 2 | 3 | 4 | 5 | 6; // 1=高音e弦, 6=低音E弦
  fret: number; // 0-24
  midi: number; // tuning[6-string] + fret + capo
  technique?: 'normal' | 'hammer' | 'pull' | 'slide' | 'bend' | 'mute';
}

export interface ChordChartNote extends BaseChartNote {
  kind: 'chord';
  chordName: string; // 如 "Am", "G7", "C"
  rootPc: number; // 0=C .. 11=B
  midiPitches: number[]; // 该和弦的实际发声音高集合
  voicing?: Array<number | null>; // 6 弦到 1 弦品位，null 为不弹，如 [null, 3, 2, 0, 1, 0]
  strumDir?: 'down' | 'up' | 'auto';
}
```

### 最小示例（JSON）

```json
{
  "schemaVersion": "1.0",
  "id": "demo-riff-01",
  "meta": {
    "title": "Starter E Minor Riff",
    "artist": "FretPulse",
    "sourceFormat": "ascii_tab",
    "createdAt": "2026-12-30T12:00:00Z"
  },
  "ppq": 960,
  "tuning": [40, 45, 50, 55, 59, 64],
  "capo": 0,
  "tempoMap": [{ "tick": 0, "bpm": 100, "startMs": 0 }],
  "timeSignatures": [{ "tick": 0, "numerator": 4, "denominator": 4 }],
  "sections": [{ "label": "Main Riff", "startTick": 0, "startMs": 0 }],
  "tracks": [
    {
      "id": "track-guitar-1",
      "name": "Acoustic Guitar",
      "mode": "mixed",
      "difficulty": "easy",
      "notes": [
        {
          "id": "n1",
          "kind": "single",
          "startTick": 0,
          "durationTick": 480,
          "startMs": 0,
          "durationMs": 300,
          "measureIndex": 0,
          "beatIndex": 0,
          "string": 6,
          "fret": 0,
          "midi": 40
        },
        {
          "id": "n2",
          "kind": "chord",
          "startTick": 1920,
          "durationTick": 1920,
          "startMs": 1200,
          "durationMs": 1200,
          "measureIndex": 0,
          "beatIndex": 2,
          "chordName": "Em",
          "rootPc": 4,
          "midiPitches": [40, 47, 52, 55, 59, 64],
          "voicing": [0, 2, 2, 0, 0, 0],
          "strumDir": "down"
        }
      ]
    }
  ]
}
```

## 6. Web 与 Android (Capacitor) 跨端考量

- **录音权限**：
  - Web 端需在 **HTTPS 或 `localhost`** 上下文中调用 `navigator.mediaDevices.getUserMedia` 和加载 `AudioWorklet`。
  - Android 端必须在 `AndroidManifest.xml` 声明 `android.permission.RECORD_AUDIO` 与 `android.permission.MODIFY_AUDIO_SETTINGS`，并在运行时请求权限（处理用户拒绝/永久拒绝的引导）。
- **横屏与常亮**：演奏页建议锁定横屏以最大化 6 弦轨道视觉宽度，并启用 `Screen Wake Lock API`（Android 端结合 `FLAG_KEEP_SCREEN_ON`）防止练琴中途息屏。
- **离线数据存储**：已导入的 `ChartDocument v1` JSON、历史成绩、延迟校准偏移量均写入浏览器 / WebView 的 IndexedDB，应用重启零网络可用。
- **大文件解析隔离**：Guitar Pro / MusicXML 文件的 `@coderline/alphatab` 解析建议在 Web Worker 或异步任务中执行，避免阻塞主线程动画。
