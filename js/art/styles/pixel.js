// Pixel style: the screen is a grid of small rounded boxes. Every box the scene covers is
// filled with a colour and most carry a small symbol, like pixel art made of characters.
// A theme can supply its own palette (dark to light); otherwise the scene's colours are used.

import { clamp } from '../util.js';

const GLYPHS = '%#+o0x*=:%#+o';
const PLAIN_SHARE = 0.22;   // share of boxes without a symbol
const THRESHOLD = 0.12;     // darker cells stay empty
const COLOUR_LEVELS = 6;    // brightness steps when using the scene's colours
const FONT_FAMILY = '"Cascadia Mono", Consolas, monospace';

const SIZES = { normal: 13, high: 10, ultra: 8 };

const randomGlyph = () => (Math.random() < PLAIN_SHARE ? 0 : GLYPHS.charCodeAt((Math.random() * GLYPHS.length) | 0));

const mix = (from, to, amount) => (from + (to - from) * amount) | 0;

function paletteGroup(palette, step) {
  return {
    fill: palette[step],
    // lighter symbols on dark boxes, darker ones on light boxes
    ink: step >= palette.length - 2 ? palette[2] : palette[Math.min(palette.length - 1, step + 2)],
    cells: [],
  };
}

function colourGroup(r, g, b, step) {
  const target = step < COLOUR_LEVELS - 2 ? 255 : 0;
  const amount = target ? 0.4 : 0.45;
  return {
    fill: `rgb(${r}, ${g}, ${b})`,
    ink: `rgb(${mix(r, target, amount)}, ${mix(g, target, amount)}, ${mix(b, target, amount)})`,
    cells: [],
  };
}

export const pixel = {
  id: 'pixel',
  label: 'pixel',
  fps: 60,
  sceneDim: 0.45,

  grid(detail) {
    const size = SIZES[detail] || SIZES.high;
    const fontSize = Math.round(size * 0.66);
    return { cellWidth: size, cellHeight: size, fontSize, font: `600 ${fontSize}px ${FONT_FAMILY}` };
  },

  setup(engine) {
    this.glyphs = new Uint16Array(engine.cols * engine.rows).map(randomGlyph);
  },

  // Groups covered cells by fill colour so each colour is one path.
  groupCells(src, engine) {
    const palette = engine.theme.palette;
    const groups = new Map();
    const { cols, rows } = engine;

    for (let i = 0, p = 0; i < cols * rows; i++, p += 4) {
      const alpha = src[p + 3];
      if (alpha < 20) continue;
      const r = src[p];
      const g = src[p + 1];
      const b = src[p + 2];
      const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
      const lum = (max / 255) * (alpha / 255);
      if (lum < THRESHOLD) continue;

      let group;
      if (palette) {
        const step = clamp((Math.pow(lum, 0.9) * palette.length) | 0, 0, palette.length - 1);
        group = groups.get(step);
        if (!group) groups.set(step, (group = paletteGroup(palette, step)));
      } else {
        // the cell's hue at one of a few brightness steps, rounded so similar colours share a path
        const step = clamp((Math.pow(lum, 0.9) * COLOUR_LEVELS) | 0, 0, COLOUR_LEVELS - 1);
        const shade = (0.3 + (0.7 * (step + 1)) / COLOUR_LEVELS) * (255 / (max || 1));
        const fr = (r * shade) & 0xf8;
        const fg = (g * shade) & 0xf8;
        const fb = (b * shade) & 0xf8;
        const key = (fr << 16) | (fg << 8) | fb;
        group = groups.get(key);
        if (!group) groups.set(key, (group = colourGroup(fr, fg, fb, step)));
      }
      group.cells.push(i);
    }
    return groups;
  },

  render(engine) {
    const { cols, cellWidth: size } = engine;
    const src = engine.drawScene({ dust: false, dim: this.sceneDim });
    const groups = this.groupCells(src, engine);

    // a few boxes change symbol each frame so the texture shimmers slightly
    for (let k = 0; k < 8; k++) this.glyphs[(Math.random() * this.glyphs.length) | 0] = randomGlyph();

    const ctx = engine.artCtx;
    engine.clearArt();

    const gap = Math.max(1, size * 0.12);
    const inner = size - gap;
    const radius = size * 0.18;
    for (const group of groups.values()) {
      ctx.fillStyle = group.fill;
      ctx.beginPath();
      for (const i of group.cells) ctx.roundRect((i % cols) * size + gap / 2, ((i / cols) | 0) * size + gap / 2, inner, inner, radius);
      ctx.fill();
    }

    ctx.font = engine.font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = 0.9;
    for (const group of groups.values()) {
      ctx.fillStyle = group.ink;
      for (const i of group.cells) {
        const code = this.glyphs[i];
        if (code) ctx.fillText(String.fromCharCode(code), (i % cols) * size + size / 2, ((i / cols) | 0) * size + size / 2 + 0.5);
      }
    }

    // twinkling background symbols and the theme's trails, without boxes
    const t = engine.time;
    for (const d of engine.dust) {
      ctx.globalAlpha = d.alpha * (0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t * d.speed + d.phase)));
      ctx.fillStyle = d.color;
      ctx.fillText(d.char, d.x + size / 2, d.y + size / 2);
    }
    engine.theme.trail?.(engine.state, (x, y, char, color, alpha) => {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.fillText(char, Math.floor(x / size) * size + size / 2, Math.floor(y / size) * size + size / 2 + 0.5);
    });
    ctx.globalAlpha = 1;
    ctx.textAlign = 'start';
  },
};
