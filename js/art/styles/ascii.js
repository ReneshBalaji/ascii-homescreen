// ASCII style: tiny coloured characters whose density follows the scene's brightness
// (sparse "." in dark areas, dense "@" in bright ones).

import { clamp, rgbOf } from '../util.js';
import { glyphIndex } from '../renderer.js';

const RAMP = ' .,:;-=+*#%&@';
const RAMP_GLYPHS = [...RAMP].map(glyphIndex);
const LEVELS = 6;            // brightness levels, each with its own opacity
const THRESHOLD = 0.045;     // darker cells stay empty
const FONT_FAMILY = '"Cascadia Mono", Consolas, monospace';

export const ascii = {
  id: 'ascii',
  label: 'ascii',
  sceneDim: 0.35,
  sceneDust: true, // dust is part of the scene, so it turns into characters too
  glow: { blur: 48, saturate: 1.6, brightness: 1.35 },
  soft: { blur: 3, saturate: 1.25 },   // a lightly blurred copy, so ASCII shapes read smoothly

  // detail 0–100: font size from 11.5px down to 3.2px
  grid(detail, measureCtx) {
    const fontSize = 11.5 - 8.3 * (clamp(detail, 0, 100) / 100);
    const font = `${fontSize.toFixed(2)}px ${FONT_FAMILY}`;
    measureCtx.font = font;
    const width = measureCtx.measureText('M').width || fontSize * 0.6;
    return { cellWidth: width, cellHeight: fontSize * 1.13, font };
  },

  look() {
    return { brightness: 1.2, contrast: 1.05 };
  },

  setup(engine) {
    this.jitter = new Float32Array(engine.cols * engine.rows).map(() => Math.random() - 0.5);
  },

  encode(engine, src, cells) {
    const { cols, rows, cellWidth: cw, cellHeight: ch } = engine;
    const { ink, glyph } = cells;
    const top = RAMP.length - 1;
    const jitter = this.jitter;

    for (let i = 0, p = 0; i < cols * rows; i++, p += 4) {
      const alpha = src[p + 3];
      if (alpha < 6) continue;
      const r = src[p];
      const g = src[p + 1];
      const b = src[p + 2];
      const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
      const lum = (max / 255) * (alpha / 255);
      if (lum < THRESHOLD) continue;

      const level = Math.min(LEVELS - 1, (Math.pow(lum, 0.75) * LEVELS) | 0);
      glyph[i] = RAMP_GLYPHS[clamp(Math.round(lum * top * 1.12 + jitter[i] * 0.8), 1, top)];

      // full-strength hue for this cell; the brightest cells lean toward white
      const scale = 255 / (max || 1);
      const white = lum > 0.82 ? (lum - 0.82) * 2.6 : 0;
      ink[p] = r * scale + (255 - r * scale) * white;
      ink[p + 1] = g * scale + (255 - g * scale) * white;
      ink[p + 2] = b * scale + (255 - b * scale) * white;
      ink[p + 3] = (0.3 + (level / (LEVELS - 1)) * 0.7) * 255;
    }

    // loose symbols (trails) on top
    engine.theme.trail?.(engine.state, (x, y, char, colour, opacity) => {
      const col = Math.floor(x / cw);
      const row = Math.floor(y / ch);
      if (col < 0 || row < 0 || col >= cols || row >= rows) return;
      const i = row * cols + col;
      const [r, g, b] = rgbOf(colour);
      ink.set([r, g, b, opacity * 255], i * 4);
      glyph[i] = glyphIndex(char);
    });
  },
};
