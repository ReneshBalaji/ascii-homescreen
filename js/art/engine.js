// Animated background. A theme draws a scene in screen pixels; a style turns that scene into
// the final look (pixel boxes or ASCII characters). Any theme works with any style.
//
// The scene is drawn into a small canvas with one pixel per grid cell. The same canvas,
// stretched and blurred by CSS, also forms the soft glow behind the art.

import { TAU, rand, pick } from './util.js';
import { butterfly } from './themes/butterfly.js';
import { koi } from './themes/koi.js';
import { pixel } from './styles/pixel.js';
import { ascii } from './styles/ascii.js';

export const THEMES = { butterfly, koi };
export const STYLES = { pixel, ascii };

const STILL_FRAMES = 90; // frames simulated before drawing a still image (animation off)

export class ArtEngine {
  // art: the canvas the style draws on. glow / soft: blurred copies of the scene (CSS does the blur).
  constructor({ art, glow, soft }) {
    this.art = art;
    this.artCtx = art.getContext('2d');
    this.scene = document.createElement('canvas');
    this.sceneCtx = this.scene.getContext('2d', { willReadFrequently: true });
    this.colorCanvas = document.createElement('canvas');
    this.layers = [glow, soft].filter(Boolean).map((canvas) => ({ canvas, ctx: canvas.getContext('2d') }));

    this.theme = butterfly;
    this.style = pixel;
    this.detail = 'high';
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
    document.addEventListener('visibilitychange', () => (document.hidden ? this.stop() : this.start()));
  }

  // { theme, style, detail, motion }; anything missing keeps its current value.
  configure(options) {
    const theme = THEMES[options.theme] || this.theme;
    const style = STYLES[options.style] || this.style;
    const detail = options.detail || this.detail;
    const needsResize = style !== this.style || detail !== this.detail || !this.cols;

    this.theme = theme;
    this.style = style;
    this.detail = detail;
    this.motion = options.motion || this.motion;

    if (needsResize) this.resize();
    else this.reset();
  }

  get effectiveMotion() {
    return this.motion === 'on' && this.reduceMotion ? 'reduced' : this.motion;
  }

  resize() {
    const dpr = (this.dpr = Math.min(window.devicePixelRatio || 1, 3));
    this.W = innerWidth;
    this.H = innerHeight;

    const grid = this.style.grid(this.detail, this.artCtx);
    Object.assign(this, grid);
    this.cols = Math.ceil(this.W / this.cellWidth);
    this.rows = Math.ceil(this.H / this.cellHeight);
    const cssWidth = this.cols * this.cellWidth;
    const cssHeight = this.rows * this.cellHeight;

    this.art.width = Math.round(cssWidth * dpr);
    this.art.height = Math.round(cssHeight * dpr);
    for (const canvas of [this.scene, this.colorCanvas, ...this.layers.map((l) => l.canvas)]) {
      canvas.width = this.cols;
      canvas.height = this.rows;
    }
    for (const canvas of [this.art, ...this.layers.map((l) => l.canvas)]) {
      canvas.style.width = `${cssWidth}px`;
      canvas.style.height = `${cssHeight}px`;
    }

    document.documentElement.style.setProperty('--cell', `${this.cellWidth}px`);
    document.body.dataset.style = this.style.id;

    this.style.setup(this);
    this.reset();
  }

  reset() {
    this.state = this.theme.init(this);
    this.time = 0;
    this.dust = this.createDust();

    if (this.effectiveMotion === 'off') {
      this.stop();
      for (let i = 0; i < STILL_FRAMES; i++) this.step(1 / 30);
      this.style.render(this);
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

  start() {
    if (this.running || this.effectiveMotion === 'off' || document.hidden) return;
    this.running = true;
    this.lastFrame = performance.now();

    const frame = (now) => {
      if (!this.running) return;
      const fps = this.effectiveMotion === 'reduced' ? 15 : this.style.fps;
      if (now - this.lastFrame >= 1000 / fps - 1) {
        const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
        this.lastFrame = now;
        this.step(dt);
        this.style.render(this);
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  stop() {
    this.running = false;
  }

  step(dt) {
    this.dt = dt;
    this.time += dt;
    this.theme.update(this.state, dt, this);
  }

  // Draws the theme into the one-pixel-per-cell scene canvas and returns its pixels.
  // `dim` fades the area behind the caption and search box so text stays readable.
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
        ctx.globalAlpha = d.alpha * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(this.time * d.speed + d.phase)));
        ctx.fillStyle = d.color;
        ctx.fillRect(d.x, d.y, cellWidth, cellHeight);
      }
      ctx.globalAlpha = 1;
    }

    this.theme.draw(this.state, ctx, this);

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
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    for (const layer of this.layers) {
      layer.ctx.clearRect(0, 0, cols, rows);
      layer.ctx.drawImage(this.scene, 0, 0);
    }
    return ctx.getImageData(0, 0, cols, rows).data;
  }

  clearArt() {
    const ctx = this.artCtx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, this.art.width, this.art.height);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }
}
