// Blur style: no grid at all. The scene is drawn smoothly at screen resolution and then
// softened, like looking at it through frosted glass. Detail sets how strong the blur is.

import { clamp } from '../util.js';

export const blur = {
  id: 'blur',
  label: 'blur',
  direct: true,     // drawn straight onto a 2D canvas instead of through the cell grid
  sceneDim: 0.4,
  glow: { blur: 44, saturate: 1.3, brightness: 1.25 },
  soft: null,

  // no visible grid; this only spaces the background dust and sizes the glow layer
  grid() {
    return { cellWidth: 4, cellHeight: 4, font: '11px "Cascadia Mono", Consolas, monospace' };
  },

  // detail 0–100: blur from 10px down to 1px
  look(grid, detail) {
    return { blur: 10 - 9 * (clamp(detail, 0, 100) / 100) };
  },

  setup() {},
};
