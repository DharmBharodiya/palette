// WCAG 2.x AA minimum for normal-size text.
export const MIN_CONTRAST = 4.5;

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(first, second) {
  const [darker, lighter] = [luminance(first), luminance(second)].sort((a, b) => a - b);
  return (lighter + 0.05) / (darker + 0.05);
}

// The better of black and white is always at least 4.58:1, so it always meets MIN_CONTRAST.
export function readableText(background) {
  const white = { name: 'White', color: '#FFFFFF', ratio: contrastRatio(background, '#FFFFFF') };
  const black = { name: 'Black', color: '#000000', ratio: contrastRatio(background, '#000000') };
  return white.ratio > black.ratio ? white : black;
}
