import { useEffect, useState } from 'react';
import { Check, Palette, RotateCcw } from 'lucide-react';
import { activeAccent, palettes, defaultAccent, normalizeColor, themeStyle } from '../lib/appearance.js';

export function Appearance({ settings, onChange }) {
  const saved = normalizeColor(settings.customAccent) || defaultAccent;
  const custom = settings.appearance === 'custom';
  const current = activeAccent(settings);
  const [draft, setDraft] = useState(saved);
  const parsed = normalizeColor(draft);
  useEffect(() => setDraft(saved), [saved]);

  function choose(color) {
    onChange({ appearance: color });
    setDraft(saved);
  }
  function apply(color) {
    if (!color) return;
    setDraft(color);
    onChange({ appearance: 'custom', customAccent: color });
  }
  return (
    <section className="appearance">
      <div className="palette-heading">
        <strong>界面配色</strong>
        <button type="button" onClick={() => choose(defaultAccent)}><RotateCcw size={14}/>恢复默认</button>
      </div>
      <div className="palette-grid">
        {palettes.map(([name, color]) => (
          <button type="button" key={color} style={themeStyle(color)} aria-pressed={!custom && current === color}
            onClick={() => choose(color)}>
            <span className="palette-sample" aria-hidden="true"><i/><i/><i/></span>
            <span className="palette-name"><i/>{name}{!custom && current === color && <Check size={15}/>}</span>
          </button>
        ))}
      </div>
      <div className="color-editor">
        <div className="palette-heading"><strong><Palette size={16} />自定义主色</strong>
          {custom && <span>使用中</span>}
        </div>
        <div className="color-controls">
          <label title="打开取色器">
            <input type="color" aria-label="选择颜色" value={parsed || saved}
              onChange={(event) => setDraft(event.target.value.toUpperCase())} />
          </label>
          <input className="control input" aria-label="十六进制颜色" value={draft} maxLength={7}
            spellCheck={false} aria-invalid={!parsed} onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') apply(parsed); }} />
          <span className="color-proof" style={themeStyle(parsed || saved)}>按钮示例</span>
          <button type="button" className="btn btn-primary btn-sm" disabled={!parsed || (custom && parsed === saved)}
            onClick={() => apply(parsed)}>应用主色</button>
        </div>
        <p aria-live="polite">{!parsed ? '请输入六位十六进制色值，例如 #116BEC。' :
          '点击色块选色或输入色值。按钮会自动调整明暗，保证文字清晰。'}</p>
      </div>
      <p>配色自动保存在本机，主窗口与快捷打印同步。收款和警告提示保持原色，打印内容不受影响。</p>
    </section>
  );
}
