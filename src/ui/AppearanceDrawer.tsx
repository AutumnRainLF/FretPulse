import { GUITAR_TONE_PRESETS, type GuitarToneId } from '../audio';
import type { GraphicsQuality, RenderEngineMode, ThemeId } from '../storage';

export interface AppearanceDrawerProps {
  theme: ThemeId;
  glassBlurPx: number;
  glassOpacity: number;
  guitarTone: GuitarToneId;
  renderEngine: RenderEngineMode;
  graphicsQuality: GraphicsQuality;
  onChangeTheme: (theme: ThemeId) => void;
  onChangeBlur: (blurPx: number) => void;
  onChangeOpacity: (opacity: number) => void;
  onChangeTone: (tone: GuitarToneId) => void;
  onChangeEngine: (engine: RenderEngineMode) => void;
  onChangeQuality: (quality: GraphicsQuality) => void;
  onClose: () => void;
}

const THEME_CARDS: ReadonlyArray<{ id: ThemeId; name: string; desc: string }> = [
  { id: 'frosted', name: '毛玻璃 Frosted', desc: '通透冰青玻璃与柔光极光背景' },
  { id: 'acrylic', name: '亚克力 Acrylic', desc: '微噪点磨砂质感与高光边框' },
  { id: 'neon', name: '霓虹舞台玻璃', desc: '洋红与青蓝双色舞台折射' },
  { id: 'studio', name: '深色录音室', desc: '低干扰护眼纯色专业面板' },
];

export function AppearanceDrawer({
  theme,
  glassBlurPx,
  glassOpacity,
  guitarTone,
  renderEngine,
  graphicsQuality,
  onChangeTheme,
  onChangeBlur,
  onChangeOpacity,
  onChangeTone,
  onChangeEngine,
  onChangeQuality,
  onClose,
}: AppearanceDrawerProps) {
  return (
    <section className="panel appearance-drawer" aria-label="外观与音色设置">
      <div className="panel-header">
        <h2>外观主题、3D 画质与真实吉他音色</h2>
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
          <span>真实吉他采样音色（离线 SF2）</span>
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
          <span>游玩引擎与画质</span>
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
              {graphicsQuality === 'high' ? '高画质' : '省电模式'}
            </button>
          </div>
        </label>
      </div>
    </section>
  );
}
