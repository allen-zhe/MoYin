export const palettes = [
  ['海湾蓝', '#116BEC'], ['松石绿', '#087E70'], ['鸢尾紫', '#784BCE'],
  ['玫瑰粉', '#BC3768'], ['琥珀橙', '#B65310'], ['石墨灰', '#485567'],
];
export const defaultAccent = palettes[0][1];

export function normalizeColor(value) {
  if (typeof value !== 'string' || !/^#?[0-9a-f]{6}$/i.test(value.trim())) return null;
  return '#' + value.trim().replace('#', '').toUpperCase();
}

export function activeAccent(settings) {
  const color = settings?.appearance;
  if (color === 'custom') return normalizeColor(settings.customAccent) || defaultAccent;
  return palettes.find(([, hex]) => hex === color)?.[1] || defaultAccent;
}

const hex = (rgb) => '#' + rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('').toUpperCase();
const mix = (a, b, t) => a.map((c, i) => c + (b[i] - c) * t);
const white = [255, 255, 255];
const black = [0, 0, 0];

export function luminance(rgb) {
  const [r, g, b] = rgb.map((c) => {
    const v = Math.round(c) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// 保存用户挑选的原色。实际用色只在渲染时派生，确保切换预设不会累积色差。
// 只影响应用界面，标签、文件预览、打印正文与业务状态色均不参与换肤。
export function themeStyle(value) {
  const raw = normalizeColor(value) || defaultAccent;
  let ink = raw.slice(1).match(/../g).map((v) => parseInt(v, 16));
  const neutrals = Math.max(...ink) - Math.min(...ink) < 10;
  if (neutrals && luminance(ink) > 0.18) ink = [83, 94, 110];
  if (Math.max(...ink) < 50) ink = mix(ink, [49, 57, 70], 0.72);
  if (Math.max(...ink) - Math.min(...ink) > 232) ink = mix(ink, [128, 128, 128], 0.14);
  // 白字按钮的对比度至少 4.5:1。按整数通道复核，避免临界值舍入后不达标。
  while (luminance(ink) > 0.18) ink = mix(ink, black, 0.025);
  const tint = (amount) => hex(mix(white, ink, amount));
  const accent = hex(ink);
  return {
    '--accent': accent,
    '--accent-dark': hex(mix(ink, black, 0.2)),
    '--accent-ink': hex(mix(ink, [16, 28, 47], 0.50)),
    '--accent-line': tint(0.35),
    '--accent-soft': tint(0.10),
    '--accent-light': tint(0.055),
    '--accent-mist': tint(0.025),
    '--accent-wash': tint(0.18),
    '--accent-glow': hex(mix(mix(white, ink, 0.105), raw === defaultAccent ? [230,219,255] : [243,241,253], 0.64)),
    '--accent-shadow': accent + '22',
  };
}
