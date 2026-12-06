// ASCII style: tiny coloured characters whose density follows the scene's brightness
// (sparse "." in dark areas, dense "@" in bright ones).

import { clamp } from '../util.js';

const RAMP = ' .,:;-=+*#%&@';
const RAMP_CODES = [...RAMP].map((c) => c.charCodeAt(0));
const LEVELS = 6;            // brightness levels; each is drawn with its own opacity
const THRESHOLD = 0.045;     // darker cells stay empty
const FONT_FAMILY = '"Cascadia Mono", Consolas, monospace';

const SIZES = {
  normal: { font: 10, height: 11 },
  high: { font: 7, height: 8 },
  ultra: { font: 5.5, height: 6.2 },
};

export const ascii = {
  id: 'ascii',
  label: 'ascii',
  fps: 30,
  sceneDim: 0.35,

  grid(detail, measureCtx) {
    const size = SIZES[detail] || SIZES.high;
    const font = `${size.font}px ${FONT_FAMILY}`;
    measureCtx.font = font;
    const width = measureCtx.measureText('M').width || size.font * 0.6;
    return { cellWidth: width, cellHeight: size.height, fontSize: size.font, font };
  },

  setup(engine) {
    const { cols, dpr } = engine;
    this.colors = engine.colorCanvas.getContext('2d').createImageData(engine.cols, engine.rows);
    this.jitter = new Float32Array(engine.cols * engine.rows).map(() => Math.random() - 0.5);

    // One buffer of character codes per brightness level, reused for every row.
    this.rowBuffers = Array.from({ length: LEVELS }, () => new Uint16Array(cols).fill(32));
    this.touched = new Int32Array(cols);
    this.counts = new Int16Array(LEVELS);
    this.firstCol = new Int16Array(LEVELS);
    this.lastCol = new Int16Array(LEVELS);

    // Pre-rendered white glyphs, used for rows with only a few characters.
    this.glyphW = Math.ceil(engine.cellWidth * dpr);
    this.glyphH = Math.ceil(engine.cellHeight * dpr);
    this.atlas = document.createElement('canvas');
    this.atlas.width = this.glyphW * RAMP.length;
    this.atlas.height = this.glyphH;
    const g = this.atlas.getContext('2d');
    g.font = `${engine.fontSize * dpr}px ${FONT_FAMILY}`;
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    this.atlasIndex = new Int16Array(128);
    [...RAMP].forEach((c, i) => {
      g.fillText(c, i * this.glyphW, this.glyphH / 2);
      this.atlasIndex[c.charCodeAt(0)] = i;
    });
  },

  render(engine) {
    const { cols, rows, cellWidth: cw, cellHeight: ch, dpr } = engine;
    const src = engine.drawScene({ dust: true, dim: this.sceneDim });
    const out = this.colors.data;
    const top = RAMP.length - 1;
    const { rowBuffers, touched, counts, firstCol, lastCol, jitter, atlas, atlasIndex, glyphW, glyphH } = this;

    const ctx = engine.artCtx;
    engine.clearArt();
    ctx.font = engine.font;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';

    // 1. Draw every character in white. Rows with many characters are drawn as a few
    //    strings (one per brightness level); sparse rows are stamped from the atlas.
    for (let row = 0; row < rows; row++) {
      let levelsUsed = 0;
      let touchedCount = 0;
      counts.fill(0);
      firstCol.fill(cols);
      lastCol.fill(-1);

      for (let col = 0; col < cols; col++) {
        const i = row * cols + col;
        const p = i * 4;
        const alpha = src[p + 3];
        if (alpha < 6) continue;
        const r = src[p];
        const g = src[p + 1];
        const b = src[p + 2];
        const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
        const lum = (max / 255) * (alpha / 255);
        if (lum < THRESHOLD) continue;

        const level = Math.min(LEVELS - 1, (Math.pow(lum, 0.75) * LEVELS) | 0);
        rowBuffers[level][col] = RAMP_CODES[clamp(Math.round(lum * top * 1.12 + jitter[i] * 0.8), 1, top)];
        levelsUsed |= 1 << level;
        counts[level]++;
        if (col < firstCol[level]) firstCol[level] = col;
        lastCol[level] = col;
        touched[touchedCount++] = level * cols + col;

        // full-strength hue for this cell; the brightest cells lean toward white
        const scale = 255 / (max || 1);
        const white = lum > 0.82 ? (lum - 0.82) * 2.6 : 0;
        out[p] = r * scale + (255 - r * scale) * white;
        out[p + 1] = g * scale + (255 - g * scale) * white;
        out[p + 2] = b * scale + (255 - b * scale) * white;
        out[p + 3] = 255;
      }
      if (!levelsUsed) continue;

      for (let level = 0; level < LEVELS; level++) {
        if (!(levelsUsed & (1 << level))) continue;
        ctx.globalAlpha = 0.3 + (level / (LEVELS - 1)) * 0.7;
        const buffer = rowBuffers[level];
        if (counts[level] <= 10) {
          for (let col = firstCol[level]; col <= lastCol[level]; col++) {
            const code = buffer[col];
            if (code !== 32) {
              ctx.drawImage(atlas, atlasIndex[code] * glyphW, 0, glyphW, glyphH, col * cw, row * ch, glyphW / dpr, glyphH / dpr);
            }
          }
        } else {
          const text = String.fromCharCode.apply(null, buffer.subarray(firstCol[level], lastCol[level] + 1));
          ctx.fillText(text, firstCol[level] * cw, row * ch + ch / 2);
        }
      }
      for (let k = 0; k < touchedCount; k++) rowBuffers[(touched[k] / cols) | 0][touched[k] % cols] = 32;
    }

    // 2. Colour the white characters with the scene's hues.
    engine.colorCanvas.getContext('2d').putImageData(this.colors, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-in';
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(engine.colorCanvas, 0, 0, engine.art.width, engine.art.height);
    ctx.globalCompositeOperation = 'source-over';

    // 3. Loose symbols (trails) on top.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.textAlign = 'center';
    engine.theme.trail?.(engine.state, (x, y, char, color, alpha) => {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.fillText(char, Math.floor(x / cw) * cw + cw / 2, Math.floor(y / ch) * ch + ch / 2);
    });
    ctx.globalAlpha = 1;
    ctx.textAlign = 'start';
  },
};
