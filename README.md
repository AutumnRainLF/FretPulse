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
- **真实吉他音频采样与洁净棚级混音（100% 离线 GeneralUser GS SF3）**：
  - 内置 `default.sf3`（GeneralUser GS 2.0.3，4.31 MB）及纯 TS SF2/SF3 解析器，支持 **力度层 (`velRange`) 过滤去重**，彻底消除尼龙/清音 4× 叠层相位噪点。
  - **洁净混音总线 (`GuitarMixerBus`)**：木吉他/电吉他低通抗嘶声整形、移除过载吉他二次 `WaveShaper` 硬削波；稀疏丝绒噪声 + 两极渐进低通阻尼木箱体卷积混响（`dry` / `wood` / `live` + 干湿比滑块）；禁用 SF3 有损短循环改用自然平滑衰减包络，加入拨弦微失谐/力度人性化。
  - **双模式节拍器**：支持清脆滴答声 (`click`) 与 GeneralUser GS **真实鼓组律动 (`drums`)**（底鼓/军鼓/闭镲 + 八分音符律动）。
- **Blender 离线烘焙 PBR 3D 引擎、高分文字铭牌、水晶音符与多视角预设**：
  - 无头 **Blender 4.5 LTS (`bpy` + `numpy`)** 烘焙并打包玫瑰木反照率/法线/粗糙度与拉丝金属粗糙度贴图至 `guitar_neck.glb`（823 KB）；升级 **3 层切面拨片水晶音符 `note_gem.glb`（12.3 KB）** 与 **双轨和弦光柱 `chord_bar.glb`（15.6 KB）**（含按弦指示点与平滑渐变长音拖尾）。
  - 柔化电影级三点布光（低曝光 `0.86`、克制环境反射 `0.34`、高阈值柔和 Bloom `0.90`），消除刺眼反光；支持 **标准斜视 / 俯视练琴 / 第一人称** 三档视角平滑切换与 **沉浸演奏模式**（开弹自动收起顶栏放大指板）。
  - 3D 空间排版与即时反馈升级：高 DPI（`256×256`）磨砂深色品格徽章（右上角集成 `H`/`P`/`S`/`B`/`PM` **演奏技巧微角标**）、`384×160` 宽幅和弦横幅（含 `↓`/`↑`/`↕` 扫弦箭头）、**击中扩散冲击波环**，以及随 Drop D / Eb / Capo 实时联动的 **6 枚轨道底部动态弦名铭牌**。
- **右侧可选和弦指法栏、指法号/横按提示与四主题自适应按键 (Scheme D)**：
  - 和弦切换时右侧 HUD 动态弹出紧凑和弦图与 **2–4 种可选按法切换芯片**（自动重算目标 MIDI 音高）；和弦图支持 **左手手指编号（1–4）** 与 **大横按胶囊弧线**，并可一键切换品格号 / 指法号显示。
  - 全站统一替换为精致线性 SVG 图标；按键造型随 4 套主题联动变形（Frosted 液态胶囊 / Acrylic 利落左竖条 / Neon 机甲切角 / Studio 拉丝金属效果器 + 发光 LED 开关灯），搭配入场淡入上浮、按钮光带扫过、悬停微浮起与判定色光脉冲等动态微交互。
  - 顶栏设置与演奏页「混音与练琴」全部收纳至 **二级毛玻璃弹出窗口**（支持 `Esc` 与遮罩关闭）；游玩时提供 **1 小节空白预备区**、顶部 **命中热力进度条** 与 **右侧实时判定/成绩栏**（`PERFECT` / `GREAT` / `GOOD` / `MISS` 大字弹跳 + 早/晚毫秒偏差 + Score/Combo/ACC + 计数）。
- **常用调弦预设、Capo 变调夹与 4 周练琴打卡日历**：
  - 内置 **Standard (EADGBE) / Drop D / Eb 降半音** 与 **Capo 0–7 品**，自动同步调音器目标音、谱面音高与实时和弦移调判定。
  - 「档案」页内置 **近 4 周练琴热力图日历**、连续练琴天数统计与可调每日目标进度条（15–60 分钟）。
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
