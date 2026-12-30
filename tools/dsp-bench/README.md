# Offline DSP Benchmark (`tools/dsp-bench`)

本目录用于存放基于 Python 3.12 离线 DSP 环境的合成测试音频生成与识别准确率回归测试脚本（M1 – M4 阶段逐步补充）。

## 使用环境

请先激活共享环境并确认 `E:\Agy\Environment\python-dsp` 可用：

```powershell
. "E:\Agy\Environment\guitar-env.ps1"
python --version
```

已预装的核心库：

- `numpy` — 信号合成、FFT 与数值计算
- `scipy` — 滤波器设计与频谱分析
- `soundfile` — 48 kHz `.wav` 读写
- `mido` — 测试用 MIDI 文件生成与校验

## 后续规划

- **M1**：使用 Karplus-Strong 拨弦建模生成 6 根空弦及单音音阶 `.wav` 样本，校验 `pitchy` 基频精度与八度跳变率。
- **M3**：合成同音连续八分音符 Riff 并叠加不同信噪比（SNR 30dB / 20dB / 10dB）噪声，评估起音检测 F1 分数。
- **M4**：合成 12+ 开放和弦扫弦样本，输出 Chroma 模板匹配混淆矩阵。
