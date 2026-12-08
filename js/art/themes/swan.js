// A moonlit lake: white swans glide across still water, each leaving a wake and a faint
// reflection under the moon.

import { TAU, rand, clamp } from '../util.js';

const wave = (t, seed) => Math.sin(t * 0.8 + seed) * 0.6 + Math.sin(t * 1.9 + seed * 1.7) * 0.4;

// ---------------------------------------------------------------- swans on the water

function spawnSwan(view, initial) {
  const horizon = view.H * 0.32;
  const depth = rand(0.55, 1.15);
  // nearer swans sit lower on the screen and look bigger
  const y = horizon + (view.H - horizon) * clamp((depth - 0.45) / 0.8, 0.12, 0.92);
  const dir = Math.random() < 0.5 ? 1 : -1;
  const size = rand(120, 165) * depth * (view.W < 900 ? 0.75 : 1);
  return {
    x: initial ? rand(view.W) : dir > 0 ? -size : view.W + size,
    y, baseY: y, depth, dir, size,
    facing: dir,              // eases between -1 and 1 when the swan turns
    cruise: rand(16, 30) * (0.6 + depth * 0.5),
    vx: 0,
    vy: 0,
    seed: rand(100),
    age: 0,
    wakeDue: 0,
    preen: 0,                 // 0..1, wings lifted when something comes close
  };
}

function glide(s, dt, view, state) {
  s.age += dt;
  let away = 0;
  let closeness = 0;
  if (view.mouse.active) {
    const dx = s.x - view.mouse.x;
    const dy = s.y - view.mouse.y;
    const dist = Math.hypot(dx, dy) || 1;
    const radius = 240;
    if (dist < radius) {
      closeness = 1 - dist / radius;
      away = (dx / dist) * closeness * 70;
    }
  }
  s.preen += (closeness - s.preen) * Math.min(1, dt * (closeness > s.preen ? 3 : 0.8));

  const target = s.dir * s.cruise * (1 + s.preen * 1.4) + away;
  s.vx += (target - s.vx) * Math.min(1, dt * 0.6);
  s.x += s.vx * dt;
  s.y = s.baseY + Math.sin(s.age * 0.9 + s.seed) * 2.5;
  s.facing += (Math.sign(s.vx || s.dir) - s.facing) * Math.min(1, dt * 2.2);

  // a V of ripples spreads out behind
  s.wakeDue += dt * (0.8 + Math.abs(s.vx) / 30);
  if (s.wakeDue >= 1) {
    s.wakeDue = 0;
    state.ripples.push({ x: s.x - Math.sign(s.facing) * s.size * 0.42, y: s.y + s.size * 0.06, dir: -Math.sign(s.facing), r: s.size * 0.08, age: 0, life: 3.2, depth: s.depth });
  }
}

// Body, folded wing, S-shaped neck and head, facing +x in a box `size` wide.
// `cell` keeps the neck at least one grid cell thick, so it never breaks up into gaps.
function swanShape(ctx, s, cell) {
  const z = s.size;
  const lift = s.preen;
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.scale(s.facing, 1);

  const bodyShade = ctx.createLinearGradient(0, -z * 0.25, 0, z * 0.1);
  bodyShade.addColorStop(0, '#ffffff');
  bodyShade.addColorStop(0.65, '#e3ebf8');
  bodyShade.addColorStop(1, '#8fa3c6');

  // body: a long teardrop with an upturned tail
  ctx.fillStyle = bodyShade;
  ctx.beginPath();
  ctx.moveTo(-z * 0.52, -z * 0.16);                                   // tail tip
  ctx.quadraticCurveTo(-z * 0.4, -z * 0.12, -z * 0.3, -z * 0.15);
  ctx.bezierCurveTo(-z * 0.05, -z * 0.27, z * 0.22, -z * 0.24, z * 0.33, -z * 0.12);  // back to chest
  ctx.quadraticCurveTo(z * 0.4, -z * 0.02, z * 0.34, z * 0.06);      // chest down to the water
  ctx.lineTo(-z * 0.36, z * 0.06);                                     // waterline
  ctx.quadraticCurveTo(-z * 0.48, z * 0.0, -z * 0.52, -z * 0.16);
  ctx.fill();

  // folded wing, raised into an arch when the swan is wary
  ctx.fillStyle = '#d8e3f5';
  ctx.beginPath();
  ctx.moveTo(-z * 0.4, -z * (0.16 + lift * 0.12));
  ctx.bezierCurveTo(-z * 0.2, -z * (0.34 + lift * 0.3), z * 0.12, -z * (0.32 + lift * 0.26), z * 0.2, -z * 0.15);
  ctx.quadraticCurveTo(z * 0.02, -z * 0.08, -z * 0.4, -z * (0.16 + lift * 0.12));
  ctx.fill();
  ctx.strokeStyle = 'rgba(120, 140, 180, 0.45)';
  ctx.lineWidth = z * 0.012;
  ctx.beginPath();                                                     // a few feather lines
  for (let k = 0; k < 4; k++) {
    const fx = -z * (0.32 - k * 0.12);
    ctx.moveTo(fx, -z * (0.2 + lift * 0.14));
    ctx.quadraticCurveTo(fx + z * 0.06, -z * 0.18, fx + z * 0.12, -z * 0.14);
  }
  ctx.stroke();

  // the S-curved neck
  const sway = Math.sin(s.age * 0.7 + s.seed) * z * 0.02;
  const headX = z * 0.4 + sway;
  const headY = -z * 0.74;
  ctx.strokeStyle = '#f6f9ff';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(z * 0.085, cell * 0.95);
  ctx.beginPath();
  ctx.moveTo(z * 0.26, -z * 0.16);
  ctx.bezierCurveTo(z * 0.46, -z * 0.32, z * 0.12, -z * 0.5, z * 0.24 + sway, -z * 0.66);
  ctx.quadraticCurveTo(z * 0.3 + sway, -z * 0.76, headX, headY);
  ctx.stroke();

  // head, dark eye patch and orange beak
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(headX + z * 0.03, headY + z * 0.01, z * 0.075, z * 0.05, 0.15, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#1a1d2b';
  ctx.beginPath();
  ctx.ellipse(headX + z * 0.075, headY + z * 0.01, z * 0.028, z * 0.022, 0.3, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#ff8a3a';
  ctx.beginPath();
  ctx.moveTo(headX + z * 0.085, headY - z * 0.005);
  ctx.lineTo(headX + z * 0.2, headY + z * 0.04);
  ctx.lineTo(headX + z * 0.085, headY + z * 0.035);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------- theme

export const swan = {
  id: 'swan',
  // Pixel style shades, dark to light.
  palette: ['#0d1834', '#17284f', '#243a6c', '#3a5590', '#6a86b8', '#a5badb', '#d8e3f3', '#ffffff'],
  dust: { density: 0.006, colors: ['#6f86b8', '#8ea3cf', '#4d6497'], alpha: [0.15, 0.45], twinkle: 1.1, chars: '+.:.' },

  init(view) {
    const { W, H } = view;
    const count = clamp(Math.round((W * H) / 380000), 3, 5);
    const swans = Array.from({ length: count }, () => spawnSwan(view, true));
    return {
      moon: { x: W * 0.2, y: H * 0.14, r: Math.min(W, H) * 0.055 },
      swans,
      ripples: [],
      time: 0,
    };
  },

  update(state, dt, view) {
    state.time += dt;

    for (let i = 0; i < state.swans.length; i++) {
      const s = state.swans[i];
      glide(s, dt, view, state);
      if (s.x < -s.size * 1.4 || s.x > view.W + s.size * 1.4) state.swans[i] = spawnSwan(view, false);
    }
    state.swans.sort((a, b) => a.depth - b.depth);

    state.ripples = state.ripples.filter((r) => {
      r.age += dt;
      r.r += dt * 18 * r.depth;
      return r.age < r.life;
    });
  },

  draw(state, ctx, view) {
    const { W, H } = view;
    const { moon } = state;
    const t = state.time;
    const horizon = H * 0.32;

    // the moon with a soft halo
    const halo = ctx.createRadialGradient(moon.x, moon.y, moon.r, moon.x, moon.y, moon.r * 3.2);
    halo.addColorStop(0, 'rgba(170, 195, 240, 0.28)');
    halo.addColorStop(1, 'rgba(40, 60, 110, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(moon.x - moon.r * 3.2, moon.y - moon.r * 3.2, moon.r * 6.4, moon.r * 6.4);
    const face = ctx.createRadialGradient(moon.x - moon.r * 0.3, moon.y - moon.r * 0.3, moon.r * 0.1, moon.x, moon.y, moon.r);
    face.addColorStop(0, '#ffffff');
    face.addColorStop(1, '#c6d4ee');
    ctx.fillStyle = face;
    ctx.beginPath();
    ctx.arc(moon.x, moon.y, moon.r, 0, TAU);
    ctx.fill();

    // a thin band of mist along the far shore
    const mist = ctx.createLinearGradient(0, horizon - H * 0.04, 0, horizon + H * 0.04);
    mist.addColorStop(0, 'rgba(60, 85, 140, 0)');
    mist.addColorStop(0.5, `rgba(90, 115, 170, ${0.22 + 0.03 * wave(t * 0.3, 2)})`);
    mist.addColorStop(1, 'rgba(60, 85, 140, 0)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, horizon - H * 0.04, W, H * 0.08);

    // the moon's reflection: short glints that widen toward the viewer and shimmer
    ctx.fillStyle = '#c9d8f5';
    for (let y = horizon + 6, k = 0; y < H; y += 9, k++) {
      const near = (y - horizon) / (H - horizon);
      const width = moon.r * (0.6 + near * 2.4) * (0.6 + 0.4 * Math.sin(t * 1.3 + k * 1.7));
      const shift = Math.sin(t * 0.9 + k * 0.8) * moon.r * 0.5 * near;
      ctx.globalAlpha = (0.32 - near * 0.18) * (0.6 + 0.4 * Math.sin(t * 2.1 + k * 2.3));
      ctx.fillRect(moon.x - width / 2 + shift, y, width, 2.5);
    }
    ctx.globalAlpha = 1;

    // wakes
    ctx.strokeStyle = '#a9bde4';
    for (const r of state.ripples) {
      const fade = 1 - r.age / r.life;
      ctx.globalAlpha = fade * 0.45 * r.depth;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, r.r * 1.6, r.r * 0.35, 0, r.dir > 0 ? -0.9 : Math.PI - 0.6, r.dir > 0 ? 0.6 : Math.PI + 0.9);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // swans with their reflections, far ones first
    for (const s of state.swans) {
      // the reflection: mirrored at the waterline and squashed
      const waterline = s.y + s.size * 0.06;
      ctx.globalAlpha = 0.18 * s.depth;
      ctx.save();
      ctx.translate(0, waterline * 1.6);
      ctx.scale(1, -0.6);
      swanShape(ctx, s, view.cellWidth);
      ctx.restore();
      ctx.globalAlpha = clamp(0.6 + s.depth * 0.4, 0, 1);
      swanShape(ctx, s, view.cellWidth);
    }
    ctx.globalAlpha = 1;
  },
};
