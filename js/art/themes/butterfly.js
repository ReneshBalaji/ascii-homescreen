// Blue butterflies drifting up and across the screen, leaving a trail of small symbols.

import { TAU, rand, pick, clamp } from '../util.js';

const WING_COLORS = [
  { light: '#d4eeff', main: '#2c84ff', dark: '#0b1f6b', vein: '#06123d' },
  { light: '#c8f1ff', main: '#22b0ff', dark: '#0a2a75', vein: '#061740' },
  { light: '#dfe8ff', main: '#3d6bff', dark: '#101c66', vein: '#080f3a' },
];

const TRAIL_COLORS = ['#ffffff', '#d4eeff', '#9fd0ff'];
const MAX_TRAIL = 400;

// Wing shapes in a unit box; mirrored for the left side.
const WINGS = (() => {
  const upper = new Path2D();
  upper.moveTo(0, -0.04);
  upper.bezierCurveTo(0.18, -0.88, 1.06, -1.18, 1.1, -0.56);
  upper.bezierCurveTo(1.12, -0.14, 0.56, 0.04, 0, 0.03);

  const lower = new Path2D();
  lower.moveTo(0, 0.04);
  lower.bezierCurveTo(0.62, 0.0, 0.95, 0.46, 0.72, 0.82);
  lower.bezierCurveTo(0.5, 1.06, 0.12, 0.72, 0, 0.2);

  const veins = new Path2D();
  for (const [x, y] of [[0.95, -0.85], [1.05, -0.5], [0.8, -0.15], [0.75, 0.6], [0.45, 0.85]]) {
    veins.moveTo(0.02, 0);
    veins.quadraticCurveTo(x * 0.45, y * 0.25, x * 0.92, y * 0.92);
  }
  return { upper, lower, veins };
})();

const SPOTS = [[0.98, -0.72, 0.05], [1.05, -0.5, 0.045], [0.72, -0.6, 0.1], [0.5, 0.52, 0.08]];

function spawn(view, initial) {
  const depth = rand(0.55, 1.15);
  const fromLeft = Math.random() < 0.6;
  const heading = rand(-0.95, -0.4); // up and to the right
  const cruise = rand(42, 70) * (0.5 + depth * 0.6);
  const flapPhase = rand(TAU);

  let x, y;
  if (initial) {
    x = rand(-100, view.W);
    y = rand(0, view.H + 80);
  } else if (fromLeft) {
    x = -160;
    y = rand(view.H * 0.25, view.H + 60);
  } else {
    x = rand(-100, view.W * 0.7);
    y = view.H + 160;
  }

  return {
    x, y, depth, heading, cruise,
    size: rand(105, 140) * depth * (view.W < 900 ? 0.7 : 1),
    vx: Math.cos(heading) * cruise,
    vy: Math.sin(heading) * cruise,
    wander: [rand(TAU), rand(TAU), rand(TAU)],
    flapSpeed: rand(9, 12.5),
    flapPhase,
    open: 0.5 + 0.5 * Math.cos(flapPhase),
    glide: 0,
    glideLeft: 0,
    nextGlide: rand(1, 4),
    fear: 0,
    lean: 0,
    bob: 0,
    age: rand(10),
    trailDue: 0,
    color: pick(WING_COLORS),
  };
}

function fly(b, dt, view) {
  b.age += dt;

  // The cursor pushes harder the closer it gets; fear rises fast and settles slowly.
  let pushX = 0;
  let pushY = 0;
  let closeness = 0;
  if (view.mouse.active) {
    const dx = b.x - view.mouse.x;
    const dy = b.y - view.mouse.y;
    const dist = Math.hypot(dx, dy) || 1;
    const radius = 230;
    if (dist < radius) {
      closeness = 1 - dist / radius;
      const push = closeness * closeness * 380;
      pushX = (dx / dist) * push;
      pushY = (dy / dist) * push;
    }
  }
  b.fear += (closeness - b.fear) * Math.min(1, dt * (closeness > b.fear ? 5 : 0.7));

  // Layered slow waves make the heading wander without jitter, and easing the velocity
  // toward the target turns every change of direction into a curve.
  const [w1, w2, w3] = b.wander;
  const angle = b.heading
    + 0.55 * Math.sin(b.age * 0.29 + w1)
    + 0.3 * Math.sin(b.age * 0.71 + w2)
    + 0.12 * Math.sin(b.age * 1.6 + w3);
  const speed = b.cruise * (1 + b.fear * 0.9);
  const ease = Math.min(1, dt * (1.1 + b.fear * 2.5));
  b.vx += (Math.cos(angle) * speed + pushX - b.vx) * ease;
  b.vy += (Math.sin(angle) * speed + pushY - b.vy) * ease;
  b.x += b.vx * dt;
  b.y += b.vy * dt;

  // Smooth wingbeats with the occasional glide (never while startled).
  if (b.glideLeft > 0) {
    b.glideLeft -= dt;
  } else if ((b.nextGlide -= dt) <= 0) {
    b.nextGlide = rand(2.5, 6);
    if (b.fear < 0.15) b.glideLeft = rand(0.5, 1.3);
  }
  const gliding = b.glideLeft > 0 && b.fear < 0.3 ? 1 : 0;
  b.glide += (gliding - b.glide) * Math.min(1, dt * 3.5);
  b.flapPhase += (b.flapSpeed + b.fear * 8) * (1 - b.glide * 0.9) * dt;

  const beat = 0.5 + 0.5 * Math.cos(b.flapPhase);
  const glideOpen = 0.9 + 0.04 * Math.sin(b.age * 2.5);
  b.open = beat * (1 - b.glide) + glideOpen * b.glide;
  b.bob = Math.sin(b.flapPhase) * b.size * 0.045 * (1 - b.glide); // each downstroke lifts a little

  const leanTarget = clamp((b.vx / (b.cruise * 2.2)) * 0.45, -0.32, 0.32);
  b.lean += (leanTarget - b.lean) * Math.min(1, dt * 2.5);
}

function emitTrail(b, dt, trail) {
  const speed = Math.hypot(b.vx, b.vy) || 1;
  b.trailDue += dt * 14 * b.depth * (0.6 + (speed / b.cruise) * 0.4);
  for (; b.trailDue >= 1; b.trailDue--) {
    if (trail.length > MAX_TRAIL) break;
    trail.push({
      x: b.x - (b.vx / speed) * b.size * 0.35 + rand(-0.15, 0.15) * b.size,
      y: b.y + b.bob - (b.vy / speed) * b.size * 0.35 + rand(-0.15, 0.15) * b.size,
      vx: b.vx * 0.08 + rand(-6, 6),
      vy: b.vy * 0.08 + rand(2, 10),
      age: 0,
      life: rand(1.4, 3),
      char: pick('oo0+*-.o'),
      color: pick(TRAIL_COLORS),
    });
  }
}

function drawButterfly(ctx, b) {
  const c = b.color;
  ctx.save();
  ctx.translate(b.x, b.y + b.bob);
  ctx.rotate(b.lean);
  ctx.scale(b.size, b.size);

  const wingWidth = 0.2 + 0.8 * b.open;
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(side * 0.05, 0);
    ctx.scale(side * wingWidth, 1);

    const shade = ctx.createRadialGradient(0.1, -0.05, 0.02, 0.25, -0.1, 1.1);
    shade.addColorStop(0, c.light);
    shade.addColorStop(0.3, c.main);
    shade.addColorStop(0.68, c.main);
    shade.addColorStop(0.9, c.dark);
    shade.addColorStop(1, 'rgba(5, 10, 40, 0.9)');
    ctx.fillStyle = shade;
    ctx.fill(WINGS.upper);
    ctx.fill(WINGS.lower);

    ctx.strokeStyle = c.vein;
    ctx.lineWidth = 0.035;
    ctx.globalAlpha *= 0.8;
    ctx.stroke(WINGS.veins);

    ctx.fillStyle = c.light;
    for (const [x, y, r] of SPOTS) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  ctx.fillStyle = '#eaf6ff';
  ctx.beginPath();
  ctx.ellipse(0, 0.05, 0.06, 0.38, 0, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = '#d4eeff';
  ctx.lineWidth = 0.045;
  ctx.beginPath();
  ctx.moveTo(0, -0.28);
  ctx.quadraticCurveTo(-0.08, -0.5, -0.22, -0.64);
  ctx.moveTo(0, -0.28);
  ctx.quadraticCurveTo(0.08, -0.5, 0.22, -0.64);
  ctx.stroke();
  ctx.restore();
}

export const butterfly = {
  id: 'butterfly',
  label: 'butterfly',
  swatch: '#4fa3ff',
  // Pixel style shades, dark to light. Without this the pixel style uses the scene's colours.
  palette: ['#0a1a4d', '#0f2f86', '#1546bb', '#1d62e0', '#2c84ff', '#53a6ff', '#8ccbff', '#d4eeff'],
  dust: { density: 0.006, colors: ['#3d5a9e', '#5873b8', '#2f4a8a'], alpha: [0.18, 0.5], twinkle: 1, chars: '+.:+' },

  init(view) {
    const count = clamp(Math.round((view.W * view.H) / 230000), 4, 8);
    return { butterflies: Array.from({ length: count }, () => spawn(view, true)), trail: [] };
  },

  update(state, dt, view) {
    const { butterflies } = state;
    for (let i = 0; i < butterflies.length; i++) {
      const b = butterflies[i];
      fly(b, dt, view);
      emitTrail(b, dt, state.trail);
      const offscreen = b.x > view.W + 200 || b.y < -200 || b.x < -260 || b.y > view.H + 260;
      if (offscreen) butterflies[i] = spawn(view, false);
    }

    state.trail = state.trail.filter((p) => {
      p.age += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      return p.age < p.life;
    });
    butterflies.sort((a, b) => a.depth - b.depth); // far ones first
  },

  draw(state, ctx) {
    for (const b of state.butterflies) {
      ctx.globalAlpha = clamp(0.5 + b.depth * 0.45, 0, 1);
      drawButterfly(ctx, b);
    }
    ctx.globalAlpha = 1;
  },

  // Loose symbols drawn on top of the art (not part of the scene).
  trail(state, put) {
    for (const p of state.trail) {
      const fade = 1 - p.age / p.life;
      put(p.x, p.y, p.char, p.color, fade * fade * 0.95);
    }
  },
};
