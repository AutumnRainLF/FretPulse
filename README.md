# 弦律 FretPulse — 现实吉他音游 App

> **代码仓库**：<https://github.com/AutumnRainLF/FretPulse>

**弦律 FretPulse** 是一款基于麦克风实时音频识别的跨端吉他音游应用（Web + Android）。玩家使用真实吉他（木吉他 / 电吉他不插电 / 声卡直连）演奏，系统通过低延迟 DSP 管线实时识别拨弦起音、单音音高与开放和弦，并与导入乐谱编译生成的 BPM 节奏谱面精准对齐判定。

## 核心特性

- **真实吉他麦克风识别（渐进式双模式）**：
  - MVP 阶段聚焦 **单音旋律 / Riff 精准识别**（基频检测 + 拨弦起音检测）与 **常用开放和弦识别**（12+ 核心和弦）。
  - 后续扩展多声部指弹、扫弦方向与击勾弦/滑音等技巧识别。
- **多格式乐谱导入与 BPM 谱面编译**：
  - **Guitar Pro**：`.gp` / `.gpx` / `.gp5` / `.gp4` / `.gp3`（保留六线谱弦品、调弦、Tempo Map 与拍号）。
  - **MusicXML / MIDI**：`.xml` / `.mxl` / `.mid`（通用乐谱与节拍标准，MIDI 自动通过动态规划优化弦品指法）。
  - **ASCII 六线谱 / ChordPro**：`.txt` / `.cho` / `.chordpro`（轻量文本吉他谱与和弦伴奏谱）。
- **真实吉他音频采样与棚级混音（100% 离线 GeneralUser GS SF3）**：
  - 内置 `default.sf3`（GeneralUser GS 2.0.3，4.31 MB，支持 Ogg Vorbis 立体声双区采样与鼓组）及纯 TS SF2/SF3 解析器。
  - **独立混音总线 (`GuitarMixerBus`)**：木吉他高通 + 480Hz 去闷 + 5kHz 空气感 + 压缩；电吉他非对称电子管软削波 + 4x12 箱体 EQ；程序化木箱体与房间立体声卷积混响（`dry` / `wood` / `live` 三档 + 干湿比滑块）；每弦立体声声像分布。
  - **双模式节拍器**：支持在清脆滴答声 (`click`) 与 GeneralUser GS **真实鼓组律动 (`drums`)**（底鼓/军鼓/闭镲 + 八分音符律动）间自由切换。
- **Blender PBR 3D 吉他指板引擎与 RenderEffect**：
  - 通过无头 **Blender 4.5 LTS (`bpy`)** 生成并导出轻量化 PBR `.glb` 资产：`guitar_neck.glb`（倒角玫瑰木指板、米色包边、骨质琴枕、珍珠贝梯形品记、双线圈拾音器与铬金属琴桥）、`note_gem.glb`（倒角六角拨片音符块）、`chord_bar.glb`（倒角和弦横条）。
  - Three.js 启用 `ACESFilmicToneMapping` + `RoomEnvironment` IBL 环境反射 + `EffectComposer` / `UnrealBloomPass` 发光后处理（省电模式自动旁路）；Android API 31+ 原生集成 `RenderEffectPlugin`（窗体背景模糊与内容模糊能力检测）。
- **竖屏移动端、差异化主题与底部椭圆胶囊 Dock**：
  - Android 端默认 **竖屏模式（`sensorPortrait`）**；桌面端与移动端统一移除顶部矩形标签栏，改为底部居中的 **椭圆胶囊悬浮 Dock**（带平滑滑动高亮指示器）。
  - 4 套主题不仅改配色，还改变模块结构外观：**毛玻璃 (Frosted)**（大圆角液态冰青玻璃）、**亚克力 (Acrylic)**（微噪点磨砂 + 左侧 Fluent 强调竖条）、**霓虹舞台 (Neon)**（机甲切角边框 + 发光 HUD）、**硬件音箱 (Studio)**（拉丝铝实体面板 + 内凹 LCD + 琥珀 LED，零模糊）。
- **丰富练琴内容与成绩档案**：
  - 6 套内置示例曲目（E 小调入门 Riff、1-2-3-4 爬格子热身、民谣分解和弦、摇滚强力和弦 Riff、C-G-Am-F 流行和弦、变速变拍 MusicXML）。
  - IndexedDB 本地记录每次练琴成绩，自动统计每首曲目的最高分、最佳准确率与最大连击纪录。
- **跨端交付**：
  - 同一套 TypeScript + Web Audio 代码先在桌面浏览器高效调试，再通过 **Capacitor** 打包为 Android APK。

## 确认技术栈

| 层级 | 技术选型 | 说明 |
| --- | --- | --- |
| 前端与 UI | TypeScript + Vite + React | 开发效率高、热更新快、生态成熟 |
| 轨道渲染 | HTML5 Canvas 2D | 60 FPS 轻量稳定，帧耗时 < 8 ms |
| 音频采集与主时钟 | Web Audio API (`AudioWorklet`) | `AudioContext.currentTime` 单一时间源，低延迟音频线程 |
| 实时 DSP 识别 | `pitchy` (MPM 基频) + `meyda` (频谱/起音) + 自研 Chroma 和弦 | 针对吉他频段与拨弦瞬态优化 |
| 乐谱解析 | `@coderline/alphatab` + `@tonejs/midi` + `fflate` + 自研 ASCII/ChordPro 解析器 | 覆盖 GP、MusicXML/MXL、MIDI、TXT/ChordPro |
| 跨端打包 | Capacitor (`@capacitor/core` / `cli` / `android`) | 打包 Android APK，统一管理录音权限 |
| 单元测试 | Vitest | 测试 TempoMap、谱面编译与判定状态机 |
| 离线 DSP 验证 | Python 3.12 (`numpy` / `scipy` / `soundfile` / `mido`) | 合成测试音频与识别准确率回归测试 |

## 规划中的仓库目录结构

```text
e:/Agy/Project/guitar/
├── README.md                              # 项目总览与快速开始
├── docs/                                  # 开发文档与环境报告
│   ├── 01-project-goals-and-roadmap.md    # 开发目标、量化 KPI 与里程碑
│   ├── 02-system-architecture.md          # 系统架构、主时钟与统一谱面 IR
│   ├── 03-audio-dsp-and-chart-spec.md     # DSP 识别算法与乐谱转 BPM 谱面规范
│   └── 04-environment-setup-report.md     # 开发环境检查与安装报告
├── src/                                   # （M0 脚手架阶段创建）应用源码
│   ├── audio/                             # 麦克风采集、AudioWorklet、延迟校准
│   ├── dsp/                               # 基频检测、起音检测、Chroma 和弦识别
│   ├── chart/                             # 乐谱适配器、TempoMap、指法优化、IR 编译
│   ├── game/                              # 主循环、判定器、Wait Mode、评分与连击
│   ├── render/                            # Canvas 6 弦轨道、反馈粒子、节拍线
│   ├── ui/                                # 曲库、导入器、调音器、设置与结算界面
│   └── storage/                           # IndexedDB 谱面与成绩本地持久化
├── tools/
│   └── dsp-bench/                         # Python 离线 DSP 回归测试脚本
└── android/                               # （M5 阶段生成）Capacitor Android 工程
```

## 开发环境快速开始

所有新安装的开发工具、Android SDK、Python DSP 虚拟环境以及 npm/pip/Gradle 缓存均集中配置在 `E:/Agy/Environment`，避免占用空间紧张的 `C:` 盘。

在 PowerShell 中激活开发环境（点源加载，更新当前会话 `PATH` 与环境变量并输出健康检查表）：

```powershell
. "E:\Agy\Environment\guitar-env.ps1"
```

仅执行环境健康检查（不修改当前会话）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "E:\Agy\Environment\guitar-env.ps1"
```

> 详细组件清单、版本号与故障排查说明请查看 [04-environment-setup-report.md](file:///e:/Agy/Project/guitar/docs/04-environment-setup-report.md)。

## 常用开发命令（M0 起可用）

```powershell
. "E:\Agy\Environment\guitar-env.ps1"
npm install          # 安装依赖（缓存自动路由至 E:\Agy\Environment\npm-cache）
npm run dev          # 启动 Vite 开发服务器 (http://127.0.0.1:5173)
npm run typecheck    # TypeScript 严格类型检查
npm test             # 运行 Vitest 单元测试
npm run build        # 类型检查并构建生产包到 dist/
npm run preview      # 预览 dist/ 构建产物
npm run cap:sync     # 构建 Web 包并同步到 Capacitor Android 工程
npm run android:debug # 构建 Android Debug APK（自动重定向 Gradle 缓存至 E 盘）
```

## 文档导航

| 文档 | 内容摘要 |
| --- | --- |
| [01-project-goals-and-roadmap.md](file:///e:/Agy/Project/guitar/docs/01-project-goals-and-roadmap.md) | 产品定位、用户场景、量化技术/玩法 KPI、M0–M5 里程碑与风险应对 |
| [02-system-architecture.md](file:///e:/Agy/Project/guitar/docs/02-system-architecture.md) | 分层架构图、音频到判定时序图、主时钟补偿、ChartDocument v1 规范与跨端考量 |
| [03-audio-dsp-and-chart-spec.md](file:///e:/Agy/Project/guitar/docs/03-audio-dsp-and-chart-spec.md) | 实时 DSP 识别管线、判定规则、TempoMap 数学公式及各乐谱格式解析规范 |
| [04-environment-setup-report.md](file:///e:/Agy/Project/guitar/docs/04-environment-setup-report.md) | 环境实测报告、目录布局、磁盘空间校验、激活方法与常见问题排查 |
| [05-android-build-and-device-guide.md](file:///e:/Agy/Project/guitar/docs/05-android-build-and-device-guide.md) | Capacitor Android Debug APK 校验结果、一键打包命令、ADB 安装与真机调优指南 |
