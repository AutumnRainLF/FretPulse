# 04 — 开发环境检查与安装报告

> **实测时间**：2026-12-30  
> **环境根目录**：`E:\Agy\Environment`  
> **激活与健康检查脚本**：[guitar-env.ps1](file:///E:/Agy/Environment/guitar-env.ps1)

## 1. 环境检查结论

所有吉他音游（Web + Android Capacitor + 离线 DSP 验证）所需的开发工具链已全部就绪，执行 `guitar-env.ps1` 的 **30 项检测全部为 `OK`**。

### 关键系统约束与处理

1. **C 盘空间保护**：检查时 `C:` 盘剩余空间紧张（初始约 1.43 GB，安装后为 **2.26 GB**），因此本次所有新增下载、SDK、虚拟环境与构建缓存（`TEMP`/`TMP`/`NPM_CONFIG_CACHE`/`PIP_CACHE_DIR`/`GRADLE_USER_HOME`/`ANDROID_USER_HOME`）均严格部署和重定向到 `E:\Agy\Environment`（剩余 **240.98 GB**）。
2. **Java 21 与 Java 25 冲突隔离**：系统默认 `PATH` 解析 `java` 为 Java 25，与 Android `sdkmanager` / AGP 不兼容。`guitar-env.ps1` 将 `JAVA_HOME` 设为 `D:\Program Files\jdk-21` 并置顶 `PATH`，确保调用 `JDK 21.0.9 LTS`。
3. **原有环境零破坏**：原有的 `E:\Agy\Environment\env.ps1`、`toolchain`、`wechat-devtools`、`ffmpeg`、`Token-monitor` 均未改动（已核实 `env.ps1` 修改时间保持 `2026/12/25 12:33:45`）。
4. **Capacitor 9 / Android API 版本匹配**：检查到安装的 `@capacitor/android 9.2.1` 默认要求 `compileSdkVersion = 37`、`minSdkVersion = 26`、`JavaVersion.VERSION_21` 及 `com.android.tools.build:gradle:9.4.1`，因此同时安装了 Android SDK `platforms;android-36`、`platforms;android-37.0` 及对应的 `build-tools;36.0.0`、`build-tools;37.0.0`。

## 2. 完整组件清单（实测）

| 组件 | 状态 | 来源 | 版本 | 路径 |
| --- | --- | --- | --- | --- |
| `node` | OK | 已有 | `v24.14.0` | `D:\Program Files\nodejs\node.exe` |
| `npm` | OK | 已有 | `11.9.0` | `D:\Program Files\nodejs\npm.ps1` |
| `git` | OK | 已有 | `2.50.0.windows.2` | `D:\Program Files\Git\cmd\git.exe` |
| `java` | OK | 已有（脚本置顶） | `21.0.9 LTS` | `D:\Program Files\jdk-21\bin\java.exe` |
| `gradle` | OK | 已有 | `8.14.2` | `D:\Gradle\bin\gradle.bat` |
| `ffmpeg` / `ffprobe` | OK | 已有 | `9.1-essentials_build` | `E:\Agy\Environment\ffmpeg\bin` |
| `sdkmanager` | OK | **新装** | `19.0` | `E:\Agy\Environment\android-sdk\cmdline-tools\latest\bin\sdkmanager.bat` |
| `adb` (`platform-tools`) | OK | **新装** | `1.0.41` (`37.0.3-16887417`) | `E:\Agy\Environment\android-sdk\platform-tools\adb.exe` |
| `android-platforms` | OK | **新装** | `android-36, android-37.0` | `E:\Agy\Environment\android-sdk\platforms` |
| `android-build-tools` | OK | **新装** | `36.0.0, 37.0.0` | `E:\Agy\Environment\android-sdk\build-tools` |
| `vite` | OK | **新装** | `8.4.6` | `E:\Agy\Environment\guitar-toolchain\node_modules\.bin` |
| `tsc` (TypeScript) | OK | **新装** | `7.1.2` | `E:\Agy\Environment\guitar-toolchain\node_modules\.bin` |
| `vitest` | OK | **新装** | `5.1.2` | `E:\Agy\Environment\guitar-toolchain\node_modules\.bin` |
| `eslint` / `prettier` | OK | **新装** | `v10.17.0` / `3.10.3` | `E:\Agy\Environment\guitar-toolchain\node_modules\.bin` |
| `@capacitor/core` | OK | **新装** | `9.2.1` | `E:\Agy\Environment\guitar-toolchain\node_modules\@capacitor\core` |
| `@capacitor/cli` (`cap`) | OK | **新装** | `9.2.1` | `E:\Agy\Environment\guitar-toolchain\node_modules\@capacitor\cli` |
| `@capacitor/android` | OK | **新装** | `9.2.1` | `E:\Agy\Environment\guitar-toolchain\node_modules\@capacitor\android` |
| `@coderline/alphatab` | OK | **新装** | `1.10.0` | `E:\Agy\Environment\guitar-toolchain\node_modules\@coderline\alphatab` |
| `@tonejs/midi` | OK | **新装** | `2.0.28` | `E:\Agy\Environment\guitar-toolchain\node_modules\@tonejs\midi` |
| `fflate` | OK | **新装** | `0.8.4` | `E:\Agy\Environment\guitar-toolchain\node_modules\fflate` |
| `pitchy` | OK | **新装** | `4.1.0` | `E:\Agy\Environment\guitar-toolchain\node_modules\pitchy` |
| `meyda` | OK | **新装** | `5.6.3` | `E:\Agy\Environment\guitar-toolchain\node_modules\meyda` |
| `python (venv)` | OK | **新装** | `Python 3.12.6` | `E:\Agy\Environment\python-dsp\Scripts\python.exe` |
| `numpy` | OK | **新装** | `2.6.0` | `E:\Agy\Environment\python-dsp` |
| `scipy` | OK | **新装** | `1.18.1` | `E:\Agy\Environment\python-dsp` |
| `soundfile` | OK | **新装** | `0.14.0` | `E:\Agy\Environment\python-dsp` |
| `mido` | OK | **新装** | `1.3.3` | `E:\Agy\Environment\python-dsp` |

## 3. `E:\Agy\Environment` 目录结构

```text
E:\Agy\Environment\
├── android-sdk\           # 新建：Android SDK (cmdline-tools/latest, platform-tools, platforms 36/37.0, build-tools 36/37)
├── android-user-home\     # 新建：Android 用户配置与缓存目录
├── gradle-home\           # 新建：GRADLE_USER_HOME 重定向目录
├── guitar-toolchain\      # 新建：Vite/TS/Vitest/Capacitor/AlphaTab/MIDI/DSP 共享工具链 (235 packages)
├── python-dsp\            # 新建：Python 3.12 离线 DSP 验证虚拟环境
├── pip-cache\             # 新建：pip 缓存重定向目录
├── tmp\                   # 新建：TEMP/TMP 临时目录
├── downloads\             # 安装包缓存（已新增 commandlinetools-win-13114758_latest.zip）
├── npm-cache\             # npm 缓存目录（共用）
├── ffmpeg\                # 已有：FFmpeg 9.1
├── toolchain\             # 已有：微信小游戏工具链（未改动）
├── wechat-devtools\       # 已有：微信开发者工具（未改动）
├── Token-monitor\         # 已有（未改动）
├── env.ps1                # 已有：微信小游戏环境脚本（未改动）
└── guitar-env.ps1         # 新建：吉他音游环境激活与健康检查脚本
```

## 4. 磁盘空间与冒烟验证

- **磁盘空间（安装后实测）**：
  - `C:` **2.26 GB 可用** / 150 GB 总计（未因安装膨胀）
  - `E:` **240.98 GB 可用** / 476.94 GB 总计
- **Node ESM 冒烟验证**：`@coderline/alphatab`、`@tonejs/midi`、`pitchy`、`meyda`、`fflate` 均在 Node.js v24.14.0 下成功加载（注：`@tonejs/midi` 为 CommonJS 模块，在原生 Node ESM 下需使用默认导入 `import toneMidiPkg from '@tonejs/midi'; const { Midi } = toneMidiPkg;`；Vite 打包会自动处理）。
- **Python DSP 冒烟验证**：`numpy 2.6.0`、`scipy 1.18.1`、`soundfile 0.14.0`、`mido 1.3.3` 导入全部正常。

## 5. 环境激活与环境变量说明

在新的 PowerShell 会话中运行：

```powershell
. "E:\Agy\Environment\guitar-env.ps1"
```

脚本会自动导出以下环境变量并按优先级更新 `PATH`：

- `JAVA_HOME = D:\Program Files\jdk-21`
- `ANDROID_HOME = E:\Agy\Environment\android-sdk`
- `ANDROID_SDK_ROOT = E:\Agy\Environment\android-sdk`
- `ANDROID_USER_HOME = E:\Agy\Environment\android-user-home`
- `GRADLE_USER_HOME = E:\Agy\Environment\gradle-home`
- `NPM_CONFIG_CACHE = E:\Agy\Environment\npm-cache`
- `PIP_CACHE_DIR = E:\Agy\Environment\pip-cache`
- `FFMPEG_HOME = E:\Agy\Environment\ffmpeg`
- `GUITAR_TOOLCHAIN_HOME = E:\Agy\Environment\guitar-toolchain`
- `GUITAR_PYTHON_VENV = E:\Agy\Environment\python-dsp`
- `GUITAR_TMP_DIR = E:\Agy\Environment\tmp`
- `TEMP` / `TMP = E:\Agy\Environment\tmp`

## 6. 常见问题排查

1. **Windows 麦克风隐私权限**：浏览器测试前，确保“设置 → 隐私和安全性 → 麦克风”已允许桌面应用和浏览器访问麦克风。
2. **HTTPS / `localhost` 限制**：`getUserMedia` 和 `AudioWorklet` 仅在 `https://` 或 `http://localhost` 安全上下文可用，请通过 `vite` 开发服务器访问，不要直接双击打开 HTML 文件。
3. **Java 版本报不兼容**：若未执行 `. "E:\Agy\Environment\guitar-env.ps1"`，新终端默认会调用 Java 25。执行激活脚本后 `java -version` 应显示 `"21.0.9"`。
4. **Android Gradle 构建提示版本不匹配**：Capacitor 9 生成的 `android/` 工程自带 Gradle Wrapper（`./gradlew`）以匹配 AGP `9.4.1`，建议优先使用工程内的 `./gradlew assembleDebug` 而不是全局 `gradle 8.14.2`。
5. **未安装的音频硬件提醒**：当前检测到的音频设备包含 `Realtek High Definition Audio`（板载声卡）等；实际测试木吉他或电吉他时建议将麦克风靠近音孔/箱体约 15–30 cm，或使用 USB 声卡直连以降低底噪与串音。
