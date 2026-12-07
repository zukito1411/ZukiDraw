const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const byte = value => Math.round(clamp(value, 0, 255));
const channelHex = value => byte(value).toString(16).padStart(2, '0');

export function parseColor(value, defaultAlpha = 255) {
  if (typeof value !== 'string') return null;
  let hex = value.trim().replace(/^#/, '');
  if (!/^(?:[a-f0-9]{3}|[a-f0-9]{4}|[a-f0-9]{6}|[a-f0-9]{8})$/i.test(hex)) return null;
  if (hex.length < 5) hex = [...hex].map(char => char + char).join('');
  return {
    hex: '#' + hex.slice(0, 6).toLowerCase(),
    alpha: hex.length === 8 ? parseInt(hex.slice(6), 16) : byte(defaultAlpha)
  };
}

export function colorHex(color) {
  return color.hex + (color.alpha === 255 ? '' : channelHex(color.alpha));
}

export function rgbValues(hex) {
  return [1, 3, 5].map(start => parseInt(hex.slice(start, start + 2), 16));
}

export function colorFromRgb(rgb, alpha = 255) {
  return {hex: '#' + rgb.map(channelHex).join(''), alpha: byte(alpha)};
}

export function toHsv(color, lastHue = 0) {
  const [r, g, b] = rgbValues(color.hex).map(value => value / 255);
  const value = Math.max(r, g, b);
  const chroma = value - Math.min(r, g, b);
  const saturation = value ? chroma / value : 0;
  let hue = lastHue;
  if (chroma) {
    if (value === r) hue = 60 * ((g - b) / chroma);
    else if (value === g) hue = 60 * ((b - r) / chroma + 2);
    else hue = 60 * ((r - g) / chroma + 4);
    if (hue < 0) hue += 360;
  }
  return {hue, saturation, value};
}

export function fromHsv({hue, saturation, value}, alpha = 255) {
  const step = ((hue % 360 + 360) % 360) / 60;
  const chroma = clamp(saturation, 0, 1) * clamp(value, 0, 1);
  const cross = chroma * (1 - Math.abs(step % 2 - 1));
  const offset = clamp(value, 0, 1) - chroma;
  const sectors = [[chroma, cross, 0], [cross, chroma, 0], [0, chroma, cross],
    [0, cross, chroma], [cross, 0, chroma], [chroma, 0, cross]];
  return colorFromRgb(sectors[Math.floor(step)].map(channel => (channel + offset) * 255), alpha);
}

export function mixColors(first, second, weight) {
  const amount = clamp(weight, 0, 1);
  const blend = (a, b) => a + (b - a) * amount;
  const right = rgbValues(second.hex);
  return colorFromRgb(rgbValues(first.hex).map((channel, index) => blend(channel, right[index])),
    blend(first.alpha, second.alpha));
}

export function colorList(values, limit = Infinity) {
  if (!Array.isArray(values)) return [];
  const found = new Set();
  const colors = [];
  for (const value of values) {
    if (colors.length >= limit) break;
    if (!value || !Number.isInteger(value.alpha) || value.alpha < 0 || value.alpha > 255) continue;
    const color = parseColor(value.hex, value.alpha);
    if (!color) continue;
    const key = colorHex(color);
    if (found.has(key)) continue;
    found.add(key);
    colors.push(color);
  }
  return colors;
}
