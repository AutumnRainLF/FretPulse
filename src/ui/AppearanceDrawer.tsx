import { GUITAR_TONE_PRESETS, type GuitarToneId, type ReverbPresetId } from '../audio';
import type { MetronomeStyle } from '../game';
import type { GraphicsQuality, RenderEngineMode, ThemeId } from '../storage';

export interface AppearanceDrawerProps {
  theme: ThemeId;
  glassBlurPx: number;
  glassOpacity: number;
  guitarTone: GuitarToneId;
  reverbPreset: ReverbPresetId;
  reverbMix: number;
  metronomeStyle: MetronomeStyle;
  renderEngine: RenderEngineMode;
  graphicsQuality: GraphicsQuality;
  onChangeTheme: (theme: ThemeId) => void;
  onChangeBlur: (blurPx: number) => void;
  onChangeOpacity: (opacity: number) => void;
  onChangeTone: (tone: GuitarToneId) => void;
  onChangeReverbPreset: (preset: ReverbPresetId) => void;
  onChangeReverbMix: (mix: number) => void;
  onChangeMetronomeStyle: (style: MetronomeStyle) => void;
  onChangeEngine: (engine: RenderEngineMode) => void;
  onChangeQuality: (quality: GraphicsQuality) => void;
  onClose: () => void;
}

const THEME_CARDS: ReadonlyArray<{ id: ThemeId; name: string; desc: string }> = [
  { id: 'frosted', name: '毛玻璃 Frosted', desc: '大圆角液态冰青玻璃 · 柔和折射光晕' },
  { id: 'acrylic', name: '亚克力 Acrylic', desc: '利落微噪点磨砂 · 左侧 Fluent 强调竖条' },
  { id: 'neon', name: '霓虹舞台 Neon', desc: '机甲切角科技边框 · 洋红青蓝发光 HUD' },
  { id: 'studio', name: '硬件音箱 Studio', desc: '拉丝铝实体面板 · 内凹 LCD 与琥珀指示灯' },
];

const REVERB_PRESETS: ReadonlyArray<{ id: ReverbPresetId; label: string }> = [
  { id: 'dry', label: '干声近场' },
  { id: 'wood', label: '木箱体房' },
  { id: 'live', label: 'Live 厅堂' },
];

export function AppearanceDrawer({
  theme,
  glassBlurPx,
  glassOpacity,
  guitarTone,
  reverbPreset,
  reverbMix,
  metronomeStyle,
  renderEngine,
  graphicsQuality,
  onChangeTheme,
  onChangeBlur,
  onChangeOpacity,
  onChangeTone,
  onChangeReverbPreset,
  onChangeReverbMix,
  onChangeMetronomeStyle,
  onChangeEngine,
  onChangeQuality,
  onClose,
}: AppearanceDrawerProps) {
  return (
    <section className="panel appearance-drawer" aria-label="外观与音色设置">
      <div className="panel-header">
        <h2>外观主题、3D RenderEffect 与棚级混音台</h2>
        <button type="button" className="btn-secondary" onClick={onClose}>
          收起
        </button>
      </div>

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
              真实鼓组
            </button>
            <button
              type="button"
              className={`chip-toggle ${metronomeStyle === 'click' ? 'active' : ''}`}
              onClick={() => onChangeMetronomeStyle('click')}
            >
              清脆节拍
            </button>
          </div>
        </label>

        <label className="control-field">
          <span>游玩引擎与后处理画质</span>
          <div className="inline-toggle-pair">
            <button
              type="button"
              className={`chip-toggle ${renderEngine === '3d' ? 'active' : ''}`}
              onClick={() => onChangeEngine('3d')}
            >
              3D 指板
            </button>
            <button
              type="button"
              className={`chip-toggle ${renderEngine === '2d' ? 'active' : ''}`}
              onClick={() => onChangeEngine('2d')}
            >
              2D 轨道
            </button>
            <button
              type="button"
              className={`chip-toggle ${graphicsQuality === 'high' ? 'active' : ''}`}
              onClick={() => onChangeQuality(graphicsQuality === 'high' ? 'eco' : 'high')}
            >
              {graphicsQuality === 'high' ? '高画质 Bloom' : '省电模式'}
            </button>
          </div>
        </label>
      </div>
    </section>
  );
}
