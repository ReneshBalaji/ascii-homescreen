// Draws the character grid. Each frame a style fills three small per-cell buffers:
//
//   fill   rgb + a   box colour; a > 0 draws a rounded box (pixel style)
//   ink    rgb + a   symbol colour and opacity
//   glyph  index     which symbol, from the atlas (0 = none)
//
// The GPU renderer uploads them as tiny textures and one shader draws the whole screen, so a
// frame costs about the same however many symbols are on it. Where WebGL 2 isn't available a
// slower canvas renderer draws the same buffers.

const VERTEX_SHADER = `#version 300 es
in vec2 position;
void main() {
  gl_Position = vec4(position, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform sampler2D fillTex;
uniform sampler2D inkTex;
uniform sampler2D glyphTex;
uniform sampler2D atlasTex;
uniform vec2 canvasSize;   // device pixels
uniform vec2 cellSize;     // device pixels, may be fractional
uniform vec2 slotSize;     // size of one atlas slot, device pixels
uniform float boxInset;    // half the gap between boxes
uniform float boxRadius;
uniform float brightness;
uniform float contrast;

out vec4 outColor;

void main() {
  vec2 p = vec2(gl_FragCoord.x, canvasSize.y - gl_FragCoord.y);
  ivec2 cell = ivec2(floor(p / cellSize));
  vec2 local = p - vec2(cell) * cellSize;

  vec4 fill = texelFetch(fillTex, cell, 0);
  vec4 ink = texelFetch(inkTex, cell, 0);
  float glyph = floor(texelFetch(glyphTex, cell, 0).r * 255.0 + 0.5);

  float box = 0.0;
  if (fill.a > 0.0) {
    vec2 halfSize = cellSize * 0.5 - boxInset;
    vec2 d = abs(local - cellSize * 0.5) - halfSize + boxRadius;
    float dist = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - boxRadius;
    box = clamp(0.5 - dist, 0.0, 1.0) * fill.a;
  }

  float symbol = 0.0;
  if (glyph > 0.0) {
    vec2 atlasPos = vec2(glyph * slotSize.x, 0.0) + local + (slotSize - cellSize) * 0.5;
    symbol = texture(atlasTex, atlasPos / vec2(textureSize(atlasTex, 0))).a * ink.a;
  }

  vec3 colour = mix(fill.rgb, ink.rgb, symbol / max(symbol + box * (1.0 - symbol), 0.001));
  colour = clamp((colour * brightness - 0.5) * contrast + 0.5, 0.0, 1.0);
  float alpha = symbol + box * (1.0 - symbol);
  outColor = vec4(colour * alpha, alpha);
}`;

// Symbols the atlas can hold: everything the styles and themes use.
const ATLAS_CHARS = ' .,:;-=+*#%&@ox0';

export class CellBuffers {
  constructor(cols, rows) {
    this.cols = cols;
    this.rows = rows;
    this.fill = new Uint8Array(cols * rows * 4);
    this.ink = new Uint8Array(cols * rows * 4);
    this.glyph = new Uint8Array(cols * rows);
  }

  clear() {
    this.fill.fill(0);
    this.ink.fill(0);
    this.glyph.fill(0);
  }
}

// Index of a character in the atlas (0 for unknown characters and spaces).
const GLYPH_INDEX = new Uint8Array(128);
[...ATLAS_CHARS].forEach((c, i) => (GLYPH_INDEX[c.charCodeAt(0)] = i));
export const glyphIndex = (char) => GLYPH_INDEX[char.charCodeAt(0) & 127];

// White symbols on a transparent strip, one slot per character, centred like the cells.
function buildAtlas({ cellWidth, cellHeight, font, dpr }) {
  const slotWidth = Math.ceil(cellWidth * dpr) + 2;
  const slotHeight = Math.ceil(cellHeight * dpr) + 2;
  const canvas = document.createElement('canvas');
  canvas.width = slotWidth * ATLAS_CHARS.length;
  canvas.height = slotHeight;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  [...ATLAS_CHARS].forEach((char, i) => {
    ctx.fillText(char, (i * slotWidth + slotWidth / 2) / dpr, slotHeight / 2 / dpr + 0.5);
  });
  return { canvas, slotWidth, slotHeight };
}

class GLRenderer {
  constructor(canvas, gl) {
    this.canvas = canvas;
    this.gl = gl;
    this.program = this.createProgram();
    gl.useProgram(this.program);

    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(this.program, 'position');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    this.uniforms = {};
    for (const name of ['fillTex', 'inkTex', 'glyphTex', 'atlasTex', 'canvasSize', 'cellSize', 'slotSize', 'boxInset', 'boxRadius', 'brightness', 'contrast']) {
      this.uniforms[name] = gl.getUniformLocation(this.program, name);
    }
    this.textures = ['fillTex', 'inkTex', 'glyphTex', 'atlasTex'].map((name, unit) => {
      const texture = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      const filter = name === 'atlasTex' ? gl.LINEAR : gl.NEAREST;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.uniform1i(this.uniforms[name], unit);
      return texture;
    });
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  }

  createProgram() {
    const gl = this.gl;
    const compile = (type, source) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      return shader;
    };
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX_SHADER));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    return program;
  }

  // grid: { cols, rows, cellWidth, cellHeight, font, dpr }; look: { boxGap, boxRadius, brightness, contrast }
  configure(grid, look) {
    const gl = this.gl;
    const { dpr } = grid;
    this.grid = grid;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);

    const atlas = buildAtlas(grid);
    gl.activeTexture(gl.TEXTURE3);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas.canvas);

    const u = this.uniforms;
    gl.uniform2f(u.canvasSize, this.canvas.width, this.canvas.height);
    gl.uniform2f(u.cellSize, grid.cellWidth * dpr, grid.cellHeight * dpr);
    gl.uniform2f(u.slotSize, atlas.slotWidth, atlas.slotHeight);
    gl.uniform1f(u.boxInset, ((look.boxGap || 0) * dpr) / 2);
    gl.uniform1f(u.boxRadius, (look.boxRadius || 0) * dpr);
    gl.uniform1f(u.brightness, look.brightness ?? 1);
    gl.uniform1f(u.contrast, look.contrast ?? 1);
  }

  draw(cells) {
    const gl = this.gl;
    const { cols, rows } = cells;
    gl.activeTexture(gl.TEXTURE0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, cells.fill);
    gl.activeTexture(gl.TEXTURE1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, cells.ink);
    gl.activeTexture(gl.TEXTURE2);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, cols, rows, 0, gl.RED, gl.UNSIGNED_BYTE, cells.glyph);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}

// Fallback: draws each cell with the 2D canvas API. Slower, but it looks the same.
class CanvasRenderer {
  constructor(canvas, ctx) {
    this.canvas = canvas;
    this.ctx = ctx;
  }

  configure(grid, look) {
    this.grid = grid;
    this.look = look;
    this.canvas.style.filter = look.brightness && look.brightness !== 1
      ? `brightness(${look.brightness}) contrast(${look.contrast ?? 1})`
      : '';
  }

  draw(cells) {
    const { ctx } = this;
    const { cellWidth: cw, cellHeight: ch, font, dpr } = this.grid;
    const { boxGap = 0, boxRadius = 0 } = this.look;
    const rgb = (data, p) => `rgb(${data[p]}, ${data[p + 1]}, ${data[p + 2]})`;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < cells.glyph.length; i++) {
      const p = i * 4;
      const x = (i % cells.cols) * cw;
      const y = ((i / cells.cols) | 0) * ch;
      if (cells.fill[p + 3]) {
        ctx.globalAlpha = cells.fill[p + 3] / 255;
        ctx.fillStyle = rgb(cells.fill, p);
        ctx.beginPath();
        ctx.roundRect(x + boxGap / 2, y + boxGap / 2, cw - boxGap, ch - boxGap, boxRadius);
        ctx.fill();
      }
      if (cells.glyph[i] && cells.ink[p + 3]) {
        ctx.globalAlpha = cells.ink[p + 3] / 255;
        ctx.fillStyle = rgb(cells.ink, p);
        ctx.fillText(ATLAS_CHARS[cells.glyph[i]], x + cw / 2, y + ch / 2 + 0.5);
      }
    }
    ctx.globalAlpha = 1;
  }
}

// Returns a renderer for the canvas. Its `canvas` may be a replacement: a canvas that already
// tried WebGL can't switch to 2D, so the fallback swaps in a fresh one.
export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: true,
    // one flat full-screen quad: no smoothing, depth or stencil buffers needed, which saves
    // several full-screen buffers of GPU memory; the integrated GPU is plenty
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'low-power',
  });
  if (gl) {
    try {
      return new GLRenderer(canvas, gl);
    } catch (error) {
      console.warn('WebGL renderer unavailable, using canvas', error);
    }
    const fresh = canvas.cloneNode();
    canvas.replaceWith(fresh);
    canvas = fresh;
  }
  return new CanvasRenderer(canvas, canvas.getContext('2d'));
}
