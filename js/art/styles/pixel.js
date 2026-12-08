// Pixel style: the screen is a grid of small rounded boxes. Every box the scene covers is
// filled with a colour and most carry a small symbol, like pixel art made of characters.
// A theme can supply its own palette (dark to light); otherwise the scene's colours are used.

import { clamp, rgbOf } from '../util.js';
import { glyphIndex } from '../renderer.js';

const GLYPHS = [...'%#+o0x*=:%#+o'].map(glyphIndex);
const PLAIN_SHARE = 0.22;   // share of boxes without a symbol
const THRESHOLD = 0.12;     // darker cells stay empty
const COLOUR_LEVELS = 6;    // brightness steps when using the scene's colours
const INK_OPACITY = 230;
const FONT_FAMILY = '"Cascadia Mono", Consolas, monospace';

const randomGlyph = () => (Math.random() < PLAIN_SHARE ? 0 : GLYPHS[(Math.random() * GLYPHS.length) | 0]);

const mix = (from, to, amount) => from + (to - from) * amount;

// A palette as [fill, ink] colour pairs: lighter symbols on dark boxes, darker on light ones.
const palettes = new WeakMap();
function paletteColours(palette) {
  let pairs = palettes.get(palette);
  if (!pairs) {
    const rgb = palette.map(rgbOf);
    pairs = rgb.map((fill, step) => [fill, step >= rgb.length - 2 ? rgb[2] : rgb[Math.min(rgb.length - 1, step + 2)]]);
    palettes.set(palette, pairs);
  }
  return pairs;
}

export const pixel = {
  id: 'pixel',
  label: 'pixel',
  sceneDim: 0.45,
  sceneDust: false, // dust is drawn as loose symbols between the boxes
  glow: { blur: 50, saturate: 1.1, brightness: 1.25 },
  soft: null,

  // detail 0–100: boxes from 16px down to 4px
  grid(detail) {
    const size = Math.round(15.5 - 11.5 * (clamp(detail, 0, 100) / 100));
    return { cellWidth: size, cellHeight: size, font: `600 ${Math.round(size * 0.66)}px ${FONT_FAMILY}` };
  },

  look({ cellWidth: size }) {
    return { boxGap: Math.max(1, size * 0.12), boxRadius: size * 0.18 };
  },

  setup(engine) {
    this.glyphs = new Uint8Array(engine.cols * engine.rows).map(randomGlyph);
  },

  encode(engine, src, cells) {
    const { cols, rows, cellWidth: size } = engine;
    const { fill, ink, glyph } = cells;
    const palette = engine.theme.palette && paletteColours(engine.theme.palette);

    // a few boxes change symbol each frame so the texture shimmers slightly
    for (let k = 0; k < 8; k++) this.glyphs[(Math.random() * this.glyphs.length) | 0] = randomGlyph();

    for (let i = 0, p = 0; i < cols * rows; i++, p += 4) {
      const alpha = src[p + 3];
      if (alpha < 20) continue;
      const r = src[p];
      const g = src[p + 1];
      const b = src[p + 2];
      const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
      const lum = (max / 255) * (alpha / 255);
      if (lum < THRESHOLD) continue;

      if (palette) {
        const [boxColour, inkColour] = palette[clamp((Math.pow(lum, 0.9) * palette.length) | 0, 0, palette.length - 1)];
        fill.set(boxColour, p);
        ink.set(inkColour, p);
      } else {
        // the cell's hue at one of a few brightness steps
        const step = clamp((Math.pow(lum, 0.9) * COLOUR_LEVELS) | 0, 0, COLOUR_LEVELS - 1);
        const shade = (0.3 + (0.7 * (step + 1)) / COLOUR_LEVELS) * (255 / (max || 1));
        const target = step < COLOUR_LEVELS - 2 ? 255 : 0;
        const amount = target ? 0.4 : 0.45;
        fill[p] = r * shade;
        fill[p + 1] = g * shade;
        fill[p + 2] = b * shade;
        ink[p] = mix(fill[p], target, amount);
        ink[p + 1] = mix(fill[p + 1], target, amount);
        ink[p + 2] = mix(fill[p + 2], target, amount);
      }
      fill[p + 3] = 255;
      ink[p + 3] = INK_OPACITY;
      glyph[i] = this.glyphs[i];
    }

    // twinkling background symbols between the boxes, then the theme's trails on top
    const t = engine.time;
    for (const d of engine.dust) {
      const i = (d.y / size) * cols + d.x / size;
      if (fill[i * 4 + 3]) continue;
      const [r, g, b] = rgbOf(d.color);
      ink.set([r, g, b, d.alpha * (0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t * d.speed + d.phase))) * 255], i * 4);
      glyph[i] = glyphIndex(d.char);
    }
    engine.theme.trail?.(engine.state, (x, y, char, colour, opacity) => {
      const col = Math.floor(x / size);
      const row = Math.floor(y / size);
      if (col < 0 || row < 0 || col >= cols || row >= rows) return;
      const i = row * cols + col;
      const [r, g, b] = rgbOf(colour);
      ink.set([r, g, b, opacity * 255], i * 4);
      glyph[i] = glyphIndex(char);
    });
  },
};
