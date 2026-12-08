// Animated background. A theme draws a scene in screen pixels; a style turns that scene into
// the final look (pixel boxes, ASCII characters or a smooth blur). Any theme works with any style.
//
// Grid styles: the scene is drawn into a small canvas with one pixel per grid cell. The style
// reads it back and fills per-cell buffers, which the renderer draws on the GPU.
// Direct styles (blur): the scene is drawn straight onto a 2D canvas and softened there.
// Either way a small copy of the scene, blurred inside its own little canvas, forms the glow
// behind the art (blurring it there is far cheaper than a full-screen CSS blur every frame).

import { TAU, rand, pick, clamp } from './util.js';
import { createRenderer, CellBuffers } from './renderer.js';
import { THEMES, DEFAULT_THEME } from './themes/index.js';
import { pixel } from './styles/pixel.js';
import { ascii } from './styles/ascii.js';
import { blur } from './styles/blur.js';

export { THEMES };
export const STYLES = { pixel, ascii, blur };

const STILL_FRAMES = 90;       // frames simulated before drawing a still image (animation off)
const REDUCED_FPS = 15;
const SLOW_FRAME_MS = 14;      // above this average cost per frame, drop to 30 fps
const FAST_FRAME_MS = 8;       // below it, go back to every display frame
const SMOOTHING_FRAMES = 4;    // frame times averaged for each step, so one late frame can't jolt
const MAX_DPR = 2;             // sharper screens gain nothing visible but cost far more memory
const CONTROLS = 'a, button, input, textarea, select, label, form, .drawer, .chat, .speed';

export class ArtEngine {
  // art: the canvas the art is drawn on. glow / soft: blurred copies of the scene.
  constructor({ art, glow, soft }) {
    this.renderer = createRenderer(art);
    this.art = this.renderer.canvas;
    this.measureCtx = document.createElement('canvas').getContext('2d');
    this.scene = document.createElement('canvas');
    this.sceneCtx = this.scene.getContext('2d', { willReadFrequently: true });
    this.layers = [['glow', glow], ['soft', soft]]
      .filter(([, canvas]) => canvas)
      .map(([name, canvas]) => ({ name, canvas, ctx: canvas.getContext('2d'), filter: '' }));

    // the direct styles draw here: a hidden working canvas, softened onto the visible one
    this.flat = document.createElement('canvas');
    this.flat.className = 'art-flat';
    this.flat.setAttribute('aria-hidden', 'true');
    this.flat.style.display = 'none';
    this.art.after(this.flat);
    this.flatCtx = this.flat.getContext('2d');
    this.sharp = document.createElement('canvas');
    this.sharpCtx = this.sharp.getContext('2d');

    this.theme = null;           // loaded by configure()
    this.themeId = null;
    this.style = pixel;
    this.detail = 65;
    this.motion = 'on';
    this.mouse = { x: 0, y: 0, active: false };
    this.running = false;
    this.reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

    let resizeTimer;
    addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => this.resize(), 120);
    });
    addEventListener('mousemove', (e) => {
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
      this.mouse.active = true;
    });
    document.addEventListener('mouseleave', () => (this.mouse.active = false));
    // a click on the background (not on a control or panel) lets the theme react, if it wants to
    addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !this.state || e.target.closest(CONTROLS)) return;
      this.theme.click?.(this.state, e.clientX, e.clientY, this);
    });
    document.addEventListener('visibilitychange', () => (document.hidden ? this.stop() : this.start()));
  }

  // { theme, style, detail, motion }; anything missing keeps its current value.
  // A new theme is loaded first; if another change comes in meanwhile, the newest one wins.
  async configure(options) {
    const request = (this.request = (this.request || 0) + 1);
    const entry = THEMES[options.theme] || (!this.theme && THEMES[DEFAULT_THEME]);
    let theme = this.theme;
    if (entry && entry.id !== this.themeId) {
      // drop the current theme's scene straight away, then load the new theme
      this.stop();
      this.state = this.dust = null;
      try {
        theme = await entry.load();
      } catch (error) {
        console.warn(`Couldn't load the ${entry.id} theme`, error);
        return;
      }
      if (request !== this.request) return;
      this.themeId = entry.id;
    }
    const style = STYLES[options.style] || this.style;
    const detail = options.detail ?? this.detail;
    const needsResize = style !== this.style || detail !== this.detail || !this.cols;
    // a new style or detail level redraws the same scene; only a new theme starts over
    const keepScene = theme === this.theme && Boolean(this.state);

    this.theme = theme;
    this.style = style;
    this.detail = detail;
    this.motion = options.motion || this.motion;

    if (needsResize) this.resize({ keepScene });
    else this.reset();
  }

  get effectiveMotion() {
    return this.motion === 'on' && this.reduceMotion ? 'reduced' : this.motion;
  }

  resize({ keepScene = false } = {}) {
    const dpr = (this.dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR));
    keepScene &&= this.W === innerWidth && this.H === innerHeight;
    this.W = innerWidth;
    this.H = innerHeight;

    const grid = this.style.grid(this.detail, this.measureCtx);
    const look = this.style.look(grid, this.detail);
    Object.assign(this, grid);
    this.cols = Math.ceil(this.W / this.cellWidth);
    this.rows = Math.ceil(this.H / this.cellHeight);
    const cssWidth = this.cols * this.cellWidth;
    const cssHeight = this.rows * this.cellHeight;

    for (const layer of this.layers) {
      layer.canvas.width = this.cols;
      layer.canvas.height = this.rows;
      layer.canvas.style.width = `${cssWidth}px`;
      layer.canvas.style.height = `${cssHeight}px`;
      layer.filter = layerFilter(this.style[layer.name], this.cellWidth, this.cellHeight);
    }

    if (this.style.direct) {
      // Softened anyway, so it's drawn at a resolution matched to the blur: the stronger the
      // blur, the fewer pixels it needs, with no visible difference.
      const res = (this.flatRes = dpr * clamp(2 / look.blur, 0.3, 1));
      for (const canvas of [this.flat, this.sharp]) {
        canvas.width = Math.round(this.W * res);
        canvas.height = Math.round(this.H * res);
      }
      this.flat.style.width = `${this.W}px`;
      this.flat.style.height = `${this.H}px`;
      this.flatBlur = `blur(${(look.blur * res).toFixed(2)}px)`;
      this.flat.style.display = '';
      this.art.style.display = 'none';
      this.art.width = this.art.height = 1;    // free the grid's buffers while unused
      this.scene.width = this.scene.height = 1;
      this.cells = null;
    } else {
      for (const canvas of [this.flat, this.sharp]) canvas.width = canvas.height = 0;
      this.flat.style.display = 'none';
      this.art.style.display = '';
      this.art.width = Math.round(cssWidth * dpr);
      this.art.height = Math.round(cssHeight * dpr);
      this.art.style.width = `${cssWidth}px`;
      this.art.style.height = `${cssHeight}px`;
      this.scene.width = this.cols;
      this.scene.height = this.rows;
      this.cells = new CellBuffers(this.cols, this.rows);
      this.renderer.configure({ ...grid, cols: this.cols, rows: this.rows, dpr }, look);
    }
    document.documentElement.style.setProperty('--cell', `${this.cellWidth}px`);
    document.body.dataset.style = this.style.id;
    this.style.setup(this);

    if (keepScene) {
      this.dust = this.createDust();
      if (this.effectiveMotion === 'off') this.render();
    } else {
      this.reset();
    }
  }

  reset() {
    if (!this.theme) return;
    this.state = this.theme.init(this);
    this.time = 0;
    this.dust = this.createDust();

    if (this.effectiveMotion === 'off') {
      this.stop();
      for (let i = 0; i < STILL_FRAMES; i++) this.step(1 / 30);
      this.render();
    } else {
      this.start();
    }
  }

  // faint twinkling symbols scattered over the background
  createDust() {
    const d = this.theme.dust;
    // ASCII cells are much smaller than pixel boxes, so there it scales with screen area
    const count = Math.round(this.style === pixel
      ? this.cols * this.rows * d.density
      : ((this.W * this.H) / 60) * d.density * 0.55);
    return Array.from({ length: count }, () => ({
      x: Math.floor(rand(this.cols)) * this.cellWidth,
      y: Math.floor(rand(this.rows)) * this.cellHeight,
      alpha: rand(d.alpha[0], d.alpha[1]),
      color: pick(d.colors),
      phase: rand(TAU),
      speed: rand(0.3, 1.4) * d.twinkle,
      char: pick(d.chars),
    }));
  }

  // Draws on every display frame. Each step moves things by the average of the last few frame
  // times, so the odd late frame doesn't make everything lurch. If frames keep taking too long
  // on this machine it settles at 30 fps, which looks steadier than a frame rate that dips.
  start() {
    if (this.running || !this.state || this.effectiveMotion === 'off' || document.hidden) return;
    this.running = true;
    this.lastFrame = performance.now();
    this.frameCost = 0;
    this.slow = false;
    this.recent = [];

    const frame = (now) => {
      this.frameRequest = requestAnimationFrame(frame);

      const fps = this.effectiveMotion === 'reduced' ? REDUCED_FPS : this.slow ? 30 : 0;
      const elapsed = now - this.lastFrame;
      if (fps && elapsed < 1000 / fps - 2) return;
      this.lastFrame = now;

      this.recent.push(Math.min(100, elapsed));
      if (this.recent.length > SMOOTHING_FRAMES) this.recent.shift();
      const average = this.recent.reduce((sum, ms) => sum + ms, 0) / this.recent.length;

      const started = performance.now();
      this.step(Math.min(0.05, average / 1000));
      this.render();
      this.frameCost = this.frameCost * 0.95 + (performance.now() - started) * 0.05;
      if (this.frameCost > SLOW_FRAME_MS) this.slow = true;
      else if (this.frameCost < FAST_FRAME_MS) this.slow = false;
    };
    this.frameRequest = requestAnimationFrame(frame);
  }

  // Cancels the pending frame too, so a quick stop and start never leaves two loops running.
  stop() {
    this.running = false;
    cancelAnimationFrame(this.frameRequest);
  }

  step(dt) {
    this.dt = dt;
    this.time += dt;
    this.theme.update(this.state, dt, this);
  }

  render() {
    if (this.style.direct) {
      this.drawDirect();
      return;
    }
    const src = this.drawScene({ dust: this.style.sceneDust, dim: this.style.sceneDim });
    this.cells.clear();
    this.style.encode(this, src, this.cells);
    this.renderer.draw(this.cells);
  }

  // Draws the theme into the one-pixel-per-cell scene canvas and returns its pixels.
  drawScene({ dust, dim }) {
    const ctx = this.sceneCtx;
    const { cols, rows, cellWidth, cellHeight } = this;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, cols, rows);
    ctx.setTransform(1 / cellWidth, 0, 0, 1 / cellHeight, 0, 0);

    if (dust) {
      for (const d of this.dust) {
        ctx.globalAlpha = this.twinkle(d);
        ctx.fillStyle = d.color;
        ctx.fillRect(d.x, d.y, cellWidth, cellHeight);
      }
      ctx.globalAlpha = 1;
    }

    this.theme.draw(this.state, ctx, this);
    this.fadeCentre(ctx, dim);
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    this.drawLayers(this.scene);
    return ctx.getImageData(0, 0, cols, rows).data;
  }

  // The blur style: the scene drawn smoothly at screen resolution, then softened.
  drawDirect() {
    const ctx = this.sharpCtx;
    const res = this.flatRes;
    const { cellWidth, cellHeight } = this;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, this.sharp.width, this.sharp.height);
    ctx.setTransform(res, 0, 0, res, 0, 0);

    for (const d of this.dust) {
      ctx.globalAlpha = this.twinkle(d);
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.arc(d.x + cellWidth / 2, d.y + cellHeight / 2, 1.4, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    this.theme.draw(this.state, ctx, this);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (this.theme.trail) {
      // Dots are drawn as tiny squares: there can be hundreds of footprints, and a square
      // is far quicker than a text glyph and looks the same once blurred.
      const dot = Math.max(1.5, cellWidth * 0.45);
      ctx.font = this.font;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      this.theme.trail(this.state, (x, y, char, colour, opacity) => {
        ctx.globalAlpha = opacity;
        ctx.fillStyle = colour;
        if (char === '.' || char === ',') ctx.fillRect(x - dot / 2, y - dot / 2, dot, dot);
        else if (char === ':') {
          ctx.fillRect(x - dot / 2, y - dot * 1.5, dot, dot);
          ctx.fillRect(x - dot / 2, y + dot / 2, dot, dot);
        } else ctx.fillText(char, x, y);
      });
      ctx.globalAlpha = 1;
    }
    this.fadeCentre(ctx, this.style.sceneDim);

    const out = this.flatCtx;
    out.clearRect(0, 0, this.flat.width, this.flat.height);
    out.filter = this.flatBlur;
    out.drawImage(this.sharp, 0, 0);
    out.filter = 'none';
    this.drawLayers(this.sharp);
  }

  twinkle(d) {
    return d.alpha * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(this.time * d.speed + d.phase)));
  }

  // Fades the area behind the caption and search box so text stays readable.
  // Expects the context to be drawing in screen pixels.
  fadeCentre(ctx, dim) {
    const cx = this.W / 2;
    const cy = this.H * 0.47;
    const radius = Math.min(this.W, this.H) * 0.42;
    const fade = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    fade.addColorStop(0, `rgba(0, 0, 0, ${dim})`);
    fade.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = fade;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    ctx.globalCompositeOperation = 'source-over';
  }

  // the glow layers: a small copy of the scene, blurred inside its own little canvas
  drawLayers(source) {
    for (const layer of this.layers) {
      layer.ctx.clearRect(0, 0, this.cols, this.rows);
      if (!layer.filter) continue;
      layer.ctx.filter = layer.filter;
      layer.ctx.drawImage(source, 0, 0, this.cols, this.rows);
      layer.ctx.filter = 'none';
    }
  }
}

// A style's glow settings ({ blur, saturate, brightness }, blur in screen px) as a canvas
// filter for a layer with one pixel per cell; '' when the style has no such layer.
function layerFilter(glow, cellWidth, cellHeight) {
  if (!glow) return '';
  const blur = glow.blur / Math.sqrt(cellWidth * cellHeight);
  return `blur(${blur.toFixed(2)}px) saturate(${glow.saturate ?? 1}) brightness(${glow.brightness ?? 1})`;
}
