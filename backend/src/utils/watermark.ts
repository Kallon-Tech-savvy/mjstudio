/**
 * Generates a tamper-proof diagonal SVG watermark overlay scaled to the target
 * image dimensions so it cannot be removed by client-side inspection.
 */
export function createWatermarkSvg(width: number, height: number, text = 'MJ STUDIO'): Buffer {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const minDim = Math.min(safeW, safeH);
  const fontSize = Math.max(22, Math.round(minDim * 0.11));
  const smallSize = Math.max(14, Math.round(minDim * 0.055));

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${safeW}" height="${safeH}" viewBox="0 0 ${safeW} ${safeH}">
  <g transform="translate(${safeW / 2}, ${safeH / 2}) rotate(-30)">
    <text x="0" y="0" text-anchor="middle" dominant-baseline="central"
      font-family="Arial, Helvetica, sans-serif" font-weight="800" font-size="${fontSize}" letter-spacing="6"
      fill="rgba(255,255,255,0.42)" stroke="rgba(0,0,0,0.32)" stroke-width="2">${text}</text>
    <text x="0" y="${-Math.round(safeH * 0.42)}" text-anchor="middle" dominant-baseline="central"
      font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${smallSize}" letter-spacing="4"
      fill="rgba(255,255,255,0.32)" stroke="rgba(0,0,0,0.24)" stroke-width="1.5">${text}</text>
    <text x="0" y="${Math.round(safeH * 0.42)}" text-anchor="middle" dominant-baseline="central"
      font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${smallSize}" letter-spacing="4"
      fill="rgba(255,255,255,0.32)" stroke="rgba(0,0,0,0.24)" stroke-width="1.5">${text}</text>
  </g>
</svg>`;

  return Buffer.from(svg, 'utf8');
}
