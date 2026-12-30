import { GUITAR_TONE_PRESETS, type GuitarToneId, type ReverbPresetId } from '../audio';
import { TUNING_PRESETS, type TuningPresetId } from '../dsp/musicTheory';
import type { MetronomeStyle } from '../game';
import type { CameraAnglePreset } from '../render';
import type { GraphicsQuality, RenderEngineMode, ThemeId } from '../storage';
import {
  IconCamera,
  IconCube,
  IconDrum,
  IconLayers,
  IconMaximize,
  IconMetronome,
  IconMinimize,
  IconSpark,
  IconTuning,
} from './Icons';
import { ModalDialog } from './ModalDialog';

export interface AppearanceDrawerProps {
  open: boolean;
  theme: ThemeId;
  glassBlurPx: number;
  glassOpacity: number;
  guitarTone: GuitarToneId;
  reverbPreset: ReverbPresetId;
  reverbMix: number;
  metronomeStyle: MetronomeStyle;
  renderEngine: RenderEngineMode;
  graphicsQuality: GraphicsQuality;
  cameraPreset: CameraAnglePreset;
  immersivePlay: boolean;
  tuningPreset: TuningPresetId;
  capoFret: number;
  dailyGoalMin: number;
  onChangeTheme: (theme: ThemeId) => void;
  onChangeBlur: (blurPx: number) => void;
  onChangeOpacity: (opacity: number) => void;
  onChangeTone: (tone: GuitarToneId) => void;
  onChangeReverbPreset: (preset: ReverbPresetId) => void;
  onChangeReverbMix: (mix: number) => void;
  onChangeMetronomeStyle: (style: MetronomeStyle) => void;
  onChangeEngine: (engine: RenderEngineMode) => void;
  onChangeQuality: (quality: GraphicsQuality) => void;
  onChangeCameraPreset: (preset: CameraAnglePreset) => void;
  onChangeImmersivePlay: (enabled: boolean) => void;
  onChangeTuningPreset: (tuning: TuningPresetId) => void;
  onChangeCapoFret: (capo: number) => void;
  onChangeDailyGoalMin: (minutes: number) => void;
  onClose: () => void;
}

const THEME_CARDS: ReadonlyArray<{ id: ThemeId; name: string; desc: string }> = [
  { id: 'frosted', name: '毛玻璃 Frosted', desc: '液态圆润胶囊 · 柔和折射光晕' },
  { id: 'acrylic', name: '亚克力 Acrylic', desc: '微噪点磨砂 · 左侧 Fluent 竖条' },
  { id: 'neon', name: '霓虹舞台 Neon', desc: '机甲切角边框 · 柔和粉青发光' },
  { id: 'studio', name: '硬件音箱 Studio', desc: '拉丝铝效果器 · LED 指示灯按键' },
];

const REVERB_PRESETS: ReadonlyArray<{ id: ReverbPresetId; label: string }> = [
  { id: 'dry', label: '干声近场' },
  { id: 'wood', label: '木箱体房' },
  { id: 'live', label: 'Live 厅堂' },
];

const CAMERA_PRESETS: ReadonlyArray<{ id: CameraAnglePreset; label: string }> = [
  { id: 'standard', label: '标准斜视' },
  { id: 'overhead', label: '俯视练琴' },
  { id: 'pov', label: '第一人称' },
];

const CAPO_OPTIONS = [0, 1, 2, 3, 4, 5, 6, 7] as const;
const GOAL_OPTIONS = [15, 20, 30, 45, 60] as const;

export function AppearanceDrawer({
  open,
  theme,
  glassBlurPx,
  glassOpacity,
  guitarTone,
  reverbPreset,
  reverbMix,
  metronomeStyle,
  renderEngine,
  graphicsQuality,
  cameraPreset,
  immersivePlay,
  tuningPreset,
  capoFret,
  dailyGoalMin,
  onChangeTheme,
  onChangeBlur,
  onChangeOpacity,
  onChangeTone,
  onChangeReverbPreset,
  onChangeReverbMix,
  onChangeMetronomeStyle,
  onChangeEngine,
  onChangeQuality,
  onChangeCameraPreset,
  onChangeImmersivePlay,
  onChangeTuningPreset,
  onChangeCapoFret,
  onChangeDailyGoalMin,
  onClose,
}: AppearanceDrawerProps) {
  return (
    <ModalDialog
      open={open}
      title="外观、混音与调弦设置"
      subtitle="按 Esc 或点击空白区域即可关闭，所有设置自动本地保存"
      onClose={onClose}
      maxWidthPx={820}
    >
      <div className="modal-section-stack">
        <div className="theme-grid">
          {THEME_CARDS.map((card) => (
            <button
              key={card.id}
              type="button"
              className={`theme-card preview-${card.id} ${theme === card.id ? 'active' : ''}`}
              onClick={() => onChangeTheme(card.id)}
            >
              <strong>{card.name}</strong>
              <span>{card.desc}</span>
            </button>
          ))}
        </div>

        <div className="appearance-controls">
          <label className="control-field">
            <span>模糊强度：{glassBlurPx} px</span>
            <input
              type="range"
              min={4}
              max={32}
              step={1}
              value={glassBlurPx}
              onChange={(e) => onChangeBlur(Number(e.target.value))}
            />
          </label>

          <label className="control-field">
            <span>面板不透明度：{Math.round(glassOpacity * 100)}%</span>
            <input
              type="range"
              min={0.35}
              max={0.92}
              step={0.02}
              value={glassOpacity}
              onChange={(e) => onChangeOpacity(Number(e.target.value))}
            />
          </label>

          <label className="control-field">
            <span>真实吉他采样（GeneralUser GS SF3）</span>
            <select
              value={guitarTone}
              onChange={(e) => onChangeTone(e.target.value as GuitarToneId)}
            >
              {GUITAR_TONE_PRESETS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label} — {t.description}
                </option>
              ))}
            </select>
          </label>

          <label className="control-field">
            <span>箱体空间混响预设</span>
            <div className="inline-toggle-pair">
              {REVERB_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={`chip-toggle ${reverbPreset === preset.id ? 'active' : ''}`}
                  onClick={() => onChangeReverbPreset(preset.id)}
                >
                  <span className="status-led" aria-hidden="true" />
                  {preset.label}
                </button>
              ))}
            </div>
          </label>

          <label className="control-field">
            <span>混响干湿比：{Math.round(reverbMix * 100)}%</span>
            <input
              type="range"
              min={0}
              max={0.85}
              step={0.02}
              value={reverbMix}
              onChange={(e) => onChangeReverbMix(Number(e.target.value))}
            />
          </label>

          <label className="control-field">
            <span>节拍律动模式</span>
            <div className="inline-toggle-pair">
              <button
                type="button"
                className={`chip-toggle ${metronomeStyle === 'drums' ? 'active' : ''}`}
                onClick={() => onChangeMetronomeStyle('drums')}
              >
                <span className="status-led" aria-hidden="true" />
                <IconDrum size={14} />
                真实鼓组
              </button>
              <button
                type="button"
                className={`chip-toggle ${metronomeStyle === 'click' ? 'active' : ''}`}
                onClick={() => onChangeMetronomeStyle('click')}
              >
                <span className="status-led" aria-hidden="true" />
                <IconMetronome size={14} />
                清脆节拍
              </button>
            </div>
          </label>

          <label className="control-field">
            <span>吉他调弦预设（同步调音器与判定）</span>
            <div className="inline-toggle-pair">
              {TUNING_PRESETS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`chip-toggle ${tuningPreset === t.id ? 'active' : ''}`}
                  onClick={() => onChangeTuningPreset(t.id)}
                >
                  <span className="status-led" aria-hidden="true" />
                  <IconTuning size={14} />
                  {t.shortLabel}
                </button>
              ))}
            </div>
          </label>

          <label className="control-field">
            <span>变调夹 Capo：{capoFret === 0 ? '不使用' : `第 ${capoFret} 品`}</span>
            <div className="inline-toggle-pair">
              {CAPO_OPTIONS.map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`chip-toggle capo-chip ${capoFret === f ? 'active' : ''}`}
                  onClick={() => onChangeCapoFret(f)}
                >
                  {f}
                </button>
              ))}
            </div>
          </label>

          <label className="control-field">
            <span>3D 指板视角预设</span>
            <div className="inline-toggle-pair">
              {CAMERA_PRESETS.map((cam) => (
                <button
                  key={cam.id}
                  type="button"
                  className={`chip-toggle ${cameraPreset === cam.id ? 'active' : ''}`}
                  onClick={() => onChangeCameraPreset(cam.id)}
                >
                  <span className="status-led" aria-hidden="true" />
                  <IconCamera size={14} />
                  {cam.label}
                </button>
              ))}
            </div>
          </label>

          <label className="control-field">
            <span>游玩引擎、画质与沉浸模式</span>
            <div className="inline-toggle-pair">
              <button
                type="button"
                className={`chip-toggle ${renderEngine === '3d' ? 'active' : ''}`}
                onClick={() => onChangeEngine('3d')}
              >
                <span className="status-led" aria-hidden="true" />
                <IconCube size={14} />
                3D 指板
              </button>
              <button
                type="button"
                className={`chip-toggle ${renderEngine === '2d' ? 'active' : ''}`}
                onClick={() => onChangeEngine('2d')}
              >
                <span className="status-led" aria-hidden="true" />
                <IconLayers size={14} />
                2D 轨道
              </button>
              <button
                type="button"
                className={`chip-toggle ${graphicsQuality === 'high' ? 'active' : ''}`}
                onClick={() => onChangeQuality(graphicsQuality === 'high' ? 'eco' : 'high')}
              >
                <span className="status-led" aria-hidden="true" />
                <IconSpark size={14} />
                {graphicsQuality === 'high' ? '柔光高画质' : '省电模式'}
              </button>
              <button
                type="button"
                className={`chip-toggle ${immersivePlay ? 'active' : ''}`}
                onClick={() => onChangeImmersivePlay(!immersivePlay)}
              >
                <span className="status-led" aria-hidden="true" />
                {immersivePlay ? <IconMaximize size={14} /> : <IconMinimize size={14} />}
                沉浸演奏
              </button>
            </div>
          </label>

          <label className="control-field">
            <span>每日练琴目标</span>
            <div className="inline-toggle-pair">
              {GOAL_OPTIONS.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`chip-toggle ${dailyGoalMin === m ? 'active' : ''}`}
                  onClick={() => onChangeDailyGoalMin(m)}
                >
                  {m} 分
                </button>
              ))}
            </div>
          </label>
        </div>
      </div>
    </ModalDialog>
  );
}
