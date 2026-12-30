# 03 — 音频 DSP 识别与乐谱转 BPM 谱面规范

## 1. 实时吉他音频 DSP 管线

### 1.1 麦克风采集约束（关键）

浏览器默认为人声通话开启回声消除、降噪与自动增益控制，这些算法会严重破坏吉他泛音结构、截断长延音并吞掉拨弦瞬态。因此必须显式关闭：

```ts
const constraints: MediaStreamConstraints = {
  audio: {
    channelCount: 1,
    sampleRate: 48000,
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  },
};
```

`AudioContext` 创建时使用 `{ latencyHint: 'interactive', sampleRate: 48000 }`。

### 1.2 `AudioWorkletProcessor` 环形缓冲设计

- Web Audio API 每次渲染量子固定为 **128 samples**（48 kHz 下约 **2.67 ms**）。
- Worklet 内部维护一个固定容量（如 8192 samples）的环形缓冲区（Float32Array）：
  - **单音与起音通道**：窗长 `N = 2048`（约 42.7 ms，可覆盖低音 E2 ≈ 3.5 个周期），步长 `hop = 256` 或 `512`（5.3 ms / 10.7 ms）。
  - **和弦 Chroma 通道**：窗长 `N = 4096`（约 85.3 ms，频率分辨率 Δf ≈ 11.7 Hz，便于区分低音半音），步长 `hop = 1024`（21.3 ms）。

### 1.3 预处理与自适应噪声门

1. **带通滤波**：二阶 Butterworth 高通（截止 **65 Hz**，滤除空调/桌面低频震动，保留 E2=82.4 Hz）+ 低通（截止 **2500 Hz**，保留吉他基频与关键泛音，抑制环境高频噪声）。
2. **自适应底噪估计**：在无拨弦静默段使用慢速指数移动平均更新 `noiseFloorRms`，触发门限设为 `max(0.008, noiseFloorRms * 3.0)`。低于门限的帧直接标记为静音，避免虚警。

### 1.4 单音基频检测（MPM / `pitchy`）

- 使用 `pitchy` 实现的 **McLeod Pitch Method (MPM)**，在 Guitar 有效音域 **75 Hz – 1300 Hz**（略宽于 D2–E6）内提取 `(freqHz, clarity)`。
- **有效帧筛选**：`clarity >= 0.85` 且 `rms >= noiseGate`。
- **八度/泛音跳变防护**：
  - 当当前检测频率接近上一稳定帧的 `2x` 或 `0.5x` 且起音能量突变不显著时，优先保持上一八度。
  - 若目标谱面已知待判定音符频率 `f_target`，仅在明确存在基频分量能量支撑时允许辅助校验（禁止伪造命中）。
- **稳定度滤波**：使用长度为 3 帧的中值滤波消除单帧毛刺，输出浮点 MIDI 音高：
  `midiFloat = 69 + 12 * Math.log2(freqHz / 440)`。

### 1.5 拨弦起音检测（Onset Detection）

对于连续相同的音符（例如 120 BPM 连续拨 4 次空弦 E2），单纯看音高变化无法判断是否重新拨弦，必须依赖起音检测：

- **频谱通量（Spectral Flux）**：相邻帧正值幅度谱差之和。
- **高频内容（HFC）**：对高频 bin 加权求和，拨片/指甲触弦瞬间会产生显著尖峰。
- **RMS 包络差分**：`max(0, rms[t] - rms[t-1])`。
- **综合触发条件**：归一化加权得分 `S[t] = 0.45 * flux + 0.35 * hfc + 0.20 * rmsDelta` 超过局部自适应阈值（滑动中值 × 灵敏度系数），且距上次起音至少超过 **refractory = 60 ms**（防止一次拨弦二次触发）。

### 1.6 开放与基础和弦识别（Chroma 模板匹配）

1. 对 4096-sample 帧施加 **Hann 窗** 并执行 FFT，获取功率谱 `P[k]`。
2. 仅聚合吉他有效频段（**E2 82.4 Hz – B5 987.8 Hz**）的谱峰能量，按半音映射到 **12 维 Chroma 向量** `c[0..11]`（`0=C, 1=C#, ..., 11=B`），执行 L2 归一化。
3. **吉他根音加权余弦相似度**：为常见 12+ 个和弦（C, G, D, A, E, F, Am, Em, Dm, Bm, G7, E7 等，后续可扩展小七/大七/挂四/强力和弦）构建模板向量 `T_chord`：
   - 根音权重：`1.0`
   - 三音权重：`0.85`
   - 五音权重：`0.75`
   - 七音权重（如属七/小七）：`0.65`
   - 额外检查低频段（80–220 Hz）是否出现和弦根音（区分 C 与 Am、G 与 Em 等共享音较多的和弦）。
4. **时序平滑**：对连续 3 帧的相似度向量取指数平滑，仅在起音后 `30 ms – 220 ms` 稳态窗口内执行最终和弦分类判定。

### 1.7 音游判定规则

考虑现实吉他的物理起音和麦克风响应特性，判定窗口比触屏音游略宽，但仍保持节奏区分度：

| 判定等级 | 时间偏移 `|Δt|` | 音准/匹配要求 | 得分权重 |
| --- | --- | --- | --- |
| **Perfect** | ≤ 45 ms | 单音偏差 ≤ ±35 cents / 和弦 Top-1 命中且相似度 ≥ 0.80 | 100% |
| **Great** | 45 – 90 ms | 单音偏差 ≤ ±45 cents / 和弦 Top-1 命中 | 75% |
| **Good** | 90 – 150 ms | 单音偏差 ≤ ±50 cents / 和弦 Top-2 且根音匹配 | 45% |
| **Miss** | > 150 ms 或未匹配 | 超时未触发或持续弹错 | 0%（断连击） |

- **等待模式（Wait Mode）**：关闭时间流逝 Miss 判定，音符停留在判定线上，直到玩家连续检测到目标音高（允许 ±45 cents）或目标和弦 ≥ 2 帧后自动推进并计为通关命中。
- **A-B 段落循环与变速**：支持任意选定起止小节，按 `0.5x – 1.5x` 缩放时间轴，目标音高与指法图不变。

### 1.8 离线 DSP 基准测试方法

使用 `E:/Agy/Environment/python-dsp` 环境（`numpy` / `scipy` / `soundfile` / `mido`）构建自动化测试集：

1. 使用 **Karplus-Strong 拨弦物理建模算法** 批量合成标准音阶、同音连续八分音符 Riff 及 12+ 开放和弦音频（`.wav`，48 kHz）。
2. 叠加不同信噪比（SNR = 30dB / 20dB / 10dB）的粉红噪声与轻微房间脉冲响应（RIR），模拟真实卧室环境。
3. 导出对应标准标注 JSON，定期回归评估单音准确率、八度跳变率、起音 F1 分数与和弦混淆矩阵。

---

## 2. 乐谱导入与 BPM 谱面转换规范

### 2.1 分段 `TempoMap` 精确时间换算

对于包含任意次中途变速（如 96 BPM → 120 BPM → 108 BPM）的乐谱，设每四分音符 tick 数为 `ppq`，变速事件按 `tick` 升序排列为 `e[0], e[1], ..., e[n-1]`（默认首项 `e[0] = { tick: 0, bpm: 120, startMs: 0 }`）：

相邻变速段之间的持续毫秒数：

$$
\Delta t_i = \frac{e[i+1].\text{tick} - e[i].\text{tick}}{\text{ppq}} \times \frac{60000}{e[i].\text{bpm}}
$$

任意音符位于第 `k` 个变速段（`e[k].tick <= note.tick < e[k+1].tick`）时，其 `1.0x` 基准起始时间与用户倍率 `speed` 下的实时时间为：

$$
t_{\text{base}}(\text{tick}) = e[k].\text{startMs} + \frac{\text{tick} - e[k].\text{tick}}{\text{ppq}} \times \frac{60000}{e[k].\text{bpm}}
$$

$$
t_{\text{play}}(\text{tick}, \text{speed}) = \frac{t_{\text{base}}(\text{tick})}{\text{speed}}
$$

> **注意**：`durationMs` 必须用 `t_base(startTick + durationTick) - t_base(startTick)` 计算，以确保跨变速点的长音符持续时长依然精确。

### 2.2 各格式适配器转换规范

#### A. Guitar Pro（`.gp` / `.gpx` / `.gp5` / `.gp4` / `.gp3`）与 MusicXML（`.xml` / `.mxl`）

- **解析库**：`@coderline/alphatab`（`.mxl` 压缩包先用 `fflate` 解压出 `.xml` 或直接交由 AlphaTab 识别）。
- **音轨筛选**：优先列出弦数为 6 或 General MIDI 音色编号位于 `24–31`（木吉他/电吉他家族）的音轨，供玩家选择主音轨。
- **调弦与变调夹**：直接读取 `track.tuning.tunings` 与 `track.capo` 写入 `ChartDocument`。
- **数据提取**：
  - 从 `score.masterBars` 提取每小节的拍号与 `tempoAutomation` 汇总生成 `tempoMap`。
  - 从选中音轨的 `voices[0].beats` 提取音符：
    - 单个音符 → `SingleChartNote`（完整保留 `string`、`fret`、`midi` 及滑音/击勾弦/闷音技巧标记）。
    - 同拍多音且可映射为和弦名称（或标记了 `beat.chord`）→ `ChordChartNote`。

#### B. MIDI（`.mid`）

- **解析库**：`@tonejs/midi`。
- **时间与拍号**：从 `midi.header.tempos` 与 `midi.header.timeSignatures` 直接生成 `tempoMap` 与 `timeSignatures`。
- **音轨选择**：过滤鼓轨（channel 9 / 10），优先推荐吉他音色轨（program 24–31）。
- **动态规划（DP）弦品指法优化器**：由于 MIDI 不含吉他弦品信息，针对每个音高 `m`，先枚举所有满足 `0 <= m - tuning[s] <= 20` 的候选 `(string, fret)`，使用 Viterbi/DP 求全局最小演奏代价路径：
  - 状态转移代价 = `w_fret * |fret_t - fret_{t-1}| + w_string * |string_t - string_{t-1}| + w_open * (fret_t === 0 ? -0.5 : 0) + w_stretch * stretchPenalty`。
  - 将相邻 `Δt <= 35 ms` 且同时发声 ≥ 3 个不同音高的音符聚合成潜在和弦事件，尝试匹配和弦库转为 `ChordChartNote`（或保留在指弹模式中）。

#### C. ASCII 六线谱（`.txt`）与 ChordPro（`.cho` / `.chordpro`）

- **ASCII 六线谱确定性解析**：
  1. 识别连续 6 行且每行以弦名标记（如 `e|`, `B|`, `G|`, `D|`, `A|`, `E|` 或小写 `e/b/g/d/a/e`）开头的谱块。
  2. 按小节线 `|` 切分小节；若未提供 BPM 头信息（如 `BPM: 100` 或 `Tempo = 100`），默认使用 `100 BPM` 并允许用户在导入弹窗手动覆盖。
  3. 对小节内每个字符列（处理两位数品位如 `12`，避免拆成 `1` 和 `2`）按列索引均匀映射到小节内的 `beatIndex`（`beatIndex = (col / totalCols) * numerator`）。
- **ChordPro 解析**：
  1. 解析元数据指令：`{title: ...}`, `{artist: ...}`, `{tempo: 112}`, `{time: 4/4}`, `{capo: 2}`。
  2. 按行提取 `[Am]`, `[G7]` 等和弦标记并保留小节划分；若无显式节拍位置，将小节内各和弦均分拍位生成 `ChordChartNote` 序列，并支持用户调整扫弦节奏型（如每拍一扫 / 下-下-上-上-下-上）。

### 2.3 导入校验清单

每次编译完成后执行统一校验，防止脏数据进入游戏循环：

1. 所有 `startTick >= 0` 且按时间严格非递减排序。
2. `tempoMap` 首项必须从 `tick = 0` 开始且 `bpm` 位于 `[20, 300]` 合理区间。
3. 单音 `midi` 处于有效吉他音域 `[36, 92]`（涵盖 Drop 调弦至高把位）。
4. 若同一时间点出现重复完全相同的音符则去重并记录警告提示。
