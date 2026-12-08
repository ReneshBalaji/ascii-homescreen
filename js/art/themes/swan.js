// A quiet pond seen from the bank: white swans roam the water, leaving wakes and faint
// reflections, between lily pads, reeds and the odd ripple. They paddle away from the cursor,
// and a click drops a pebble that sends nearby swans off.

import { TAU, rand, pick, clamp } from '../util.js';

const PETAL = '#f3a7c4';
const MAX_RINGS = 24;

const approach = (rate, dt) => 1 - Math.exp(-rate * dt);
const angleTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

// nearer the bottom of the screen is nearer the viewer, so things there look bigger
const depthAt = (y, H) => 0.55 + 0.6 * clamp(y / H, 0, 1);

// ---------------------------------------------------------------- swans on the water

function spawnSwan(view) {
  const { W, H } = view;
  const heading = rand(TAU);
  const facing = Math.cos(heading) < 0 ? -1 : 1;
  return {
    x: rand(W * 0.1, W * 0.9),
    y: rand(H * 0.15, H * 0.9),
    base: rand(115, 150) * (W < 900 ? 0.75 : 1),
    size: 0,
    heading,
    turn: 0,
    turnGoal: rand(-0.3, 0.3),
    cruise: rand(12, 24),
    speed: 0,
    timer: rand(3, 8),
    vx: 0,
    vy: 0,
    fx: 0,                    // paddling away from the cursor
    fy: 0,
    kx: 0,                    // push from a pebble, fading out
    ky: 0,
    px: 0,                    // nudges from neighbours
    py: 0,
    facing,                   // eases between -1 and 1 when the swan turns
    facingGoal: facing,
    seed: rand(100),
    age: 0,
    bob: 0,
    wakeDue: 0,
    preen: 0,                 // 0..1, wings lifted when something comes close
  };
}

function glide(s, dt, view, state) {
  const { W, H, mouse } = view;
  s.age += dt;
  s.size = s.base * depthAt(s.y, H);

  // drift along in long, lazy curves
  if ((s.timer -= dt) <= 0) {
    s.timer = rand(3, 8);
    s.turnGoal = rand(-0.35, 0.35);
    s.cruise = rand(10, 26);
  }
  s.turn += (s.turnGoal - s.turn) * approach(0.8, dt);
  s.heading += s.turn * dt;
  if (s.x < W * 0.08 || s.x > W * 0.92 || s.y < H * 0.12 || s.y > H * 0.93) {
    s.heading += angleTo(s.heading, Math.atan2(H * 0.55 - s.y, W / 2 - s.x)) * approach(1.2, dt);
  }

  // keep clear of the cursor, wings lifted
  let ax = 0;
  let ay = 0;
  let closeness = 0;
  if (mouse.active) {
    const dx = s.x - mouse.x;
    const dy = s.y - mouse.y;
    const dist = Math.hypot(dx, dy) || 1;
    const radius = 230;
    if (dist < radius) {
      closeness = 1 - dist / radius;
      ax = (dx / dist) * closeness * 70;
      ay = (dy / dist) * closeness * 35;
    }
  }
  s.preen += (closeness - s.preen) * approach(closeness > s.preen ? 3 : 0.8, dt);
  s.fx += (ax - s.fx) * approach(2, dt);
  s.fy += (ay - s.fy) * approach(2, dt);
  const fade = approach(1.4, dt);
  s.kx -= s.kx * fade;
  s.ky -= s.ky * fade;

  s.speed += (s.cruise * (1 + s.preen) - s.speed) * approach(1, dt);
  const vx = Math.cos(s.heading) * s.speed + s.fx + s.kx + s.px;
  const vy = Math.sin(s.heading) * s.speed * 0.45 + s.fy + s.ky + s.py;   // flatter in depth
  s.vx += (vx - s.vx) * approach(3, dt);
  s.vy += (vy - s.vy) * approach(3, dt);
  s.x = clamp(s.x + s.vx * dt, -s.size * 0.3, W + s.size * 0.3);
  s.y = clamp(s.y + s.vy * dt, H * 0.08, H * 0.97);
  s.bob = Math.sin(s.age * 0.9 + s.seed) * 2.5;
  // only turn round once clearly heading the other way, so a swan drifting up or down
  // doesn't keep flicking back and forth; the turn itself takes a couple of seconds
  if (Math.abs(s.vx) > 6) s.facingGoal = Math.sign(s.vx);
  s.facing += (s.facingGoal - s.facing) * approach(1.1, dt);

  // a V of ripples spreads out behind
  s.wakeDue += dt * (0.5 + Math.hypot(s.vx, s.vy) / 30);
  if (s.wakeDue >= 1) {
    s.wakeDue = 0;
    const back = -Math.sign(s.facing || 1);
    state.ripples.push({ x: s.x + back * s.size * 0.42, y: s.y + s.size * 0.06, dir: back, r: s.size * 0.08, age: 0, life: 3.2, depth: depthAt(s.y, H) });
  }
}

// Swans that drift too close ease apart rather than overlapping.
function spreadOut(swans) {
  for (const s of swans) s.px = s.py = 0;
  for (let i = 0; i < swans.length; i++) {
    for (let j = i + 1; j < swans.length; j++) {
      const a = swans[i];
      const b = swans[j];
      const dx = b.x - a.x;
      const dy = (b.y - a.y) * 2.2;            // depth looks compressed, so weigh it more
      const room = (a.size + b.size) * 0.5;
      if (dx * dx + dy * dy >= room * room) continue;
      const dist = Math.hypot(dx, dy) || 1;
      const push = ((room - dist) / room) * 30;
      a.px -= (dx / dist) * push;
      a.py -= (dy / dist) * push * 0.5;
      b.px += (dx / dist) * push;
      b.py += (dy / dist) * push * 0.5;
    }
  }
}

// Body, folded wing, S-shaped neck and head, facing +x in a box `size` wide.
// `cell` keeps the neck at least one grid cell thick, so it never breaks up into gaps.
//
// Turning: `facing` runs from 1 (side view, facing right) through 0 (facing the viewer) to -1.
// As it nears 0 the body shortens into a rounder oval, the neck swings up over the middle and
// the beak points out at you, so the swan comes round instead of flipping like a card.
function swanShape(ctx, s, cell) {
  const z = s.size;
  const lift = s.preen;
  const side = Math.min(1, Math.abs(s.facing));   // 1 side on, 0 head on
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.scale(s.facing < 0 ? -1 : 1, 1);

  const bodyShade = ctx.createLinearGradient(0, -z * 0.25, 0, z * 0.1);
  bodyShade.addColorStop(0, '#ffffff');
  bodyShade.addColorStop(0.65, '#e3ebf8');
  bodyShade.addColorStop(1, '#8fa3c6');

  // body and wing, foreshortened (and centred) as the swan turns toward you
  ctx.save();
  ctx.translate(z * 0.06 * (1 - side), 0);
  ctx.scale(0.42 + 0.58 * side, 1);
  const tail = -z * (0.06 + 0.1 * side);          // the upturned tail flattens head on

  ctx.fillStyle = bodyShade;
  ctx.beginPath();
  ctx.moveTo(-z * 0.52, tail);                                         // tail tip
  ctx.quadraticCurveTo(-z * 0.4, -z * 0.12, -z * 0.3, -z * 0.15);
  ctx.bezierCurveTo(-z * 0.05, -z * 0.27, z * 0.22, -z * 0.24, z * 0.33, -z * 0.12);  // back to chest
  ctx.quadraticCurveTo(z * 0.4, -z * 0.02, z * 0.34, z * 0.06);      // chest down to the water
  ctx.lineTo(-z * 0.36, z * 0.06);                                     // waterline
  ctx.quadraticCurveTo(-z * 0.48, z * 0.0, -z * 0.52, tail);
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
  ctx.restore();

  // the S-curved neck; seen head on it straightens up over the middle of the body
  const sway = Math.sin(s.age * 0.7 + s.seed) * z * 0.02;
  const nx = (x) => x * side + sway * (1 - side) * 0.5;
  const headX = nx(z * 0.4) + sway * side;
  const headY = -z * 0.74;
  ctx.strokeStyle = '#f6f9ff';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(z * 0.085, cell * 0.95);
  ctx.beginPath();
  ctx.moveTo(nx(z * 0.26), -z * 0.16);
  ctx.bezierCurveTo(nx(z * 0.46), -z * 0.32, nx(z * 0.12), -z * 0.5, nx(z * 0.24) + sway * side, -z * 0.66);
  ctx.quadraticCurveTo(nx(z * 0.3) + sway * side, -z * 0.76, headX, headY);
  ctx.stroke();

  // head, dark eye patch and orange beak, the beak shortening as it points at you
  const beak = Math.max(side, 0.3);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(headX + z * 0.03 * side, headY + z * 0.01, z * 0.075 * (0.65 + 0.35 * side), z * 0.05, 0.15 * side, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#1a1d2b';
  ctx.beginPath();
  ctx.ellipse(headX + z * 0.075 * side, headY + z * 0.01, z * 0.028, z * 0.022, 0.3 * side, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#ff8a3a';
  ctx.beginPath();
  ctx.moveTo(headX + z * 0.085 * side - z * 0.02 * (1 - side), headY - z * 0.005);
  ctx.lineTo(headX + z * (0.085 * side + 0.115 * beak), headY + z * 0.04);
  ctx.lineTo(headX + z * 0.085 * side - z * 0.02 * (1 - side), headY + z * 0.035);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------- the pond

function scatterPond(W, H) {
  const small = W < 900 ? 0.75 : 1;
  const pads = Array.from({ length: Math.round(clamp((W * H) / 220000, 5, 10)) }, () => {
    const y = rand(H * 0.12, H * 0.95);
    return {
      x: rand(W * 0.04, W * 0.96), y,
      r: rand(22, 38) * small * depthAt(y, H),
      notch: rand(TAU),
      seed: rand(100),
      flower: Math.random() < 0.35,
    };
  });
  const reeds = [];
  for (const [from, to] of [[0, W * 0.1], [W * 0.9, W]]) {
    for (let x = from; x < to; x += rand(7, 14) * small) {
      reeds.push({ x, h: H * rand(0.1, 0.24), lean: rand(-0.12, 0.12), seed: rand(100), head: Math.random() < 0.3 });
    }
  }
  return {
    pads,
    reeds,
    streaks: Array.from({ length: Math.round((W * H) / 9000) }, () => ({
      x: rand(W), y: rand(H), w: rand(14, 46), phase: rand(TAU), speed: rand(0.4, 1.1),
    })),
  };
}

function drawPad(ctx, p, t) {
  const y = p.y + Math.sin(t * 0.6 + p.seed) * 1.5;
  ctx.save();
  ctx.translate(p.x, y);
  ctx.scale(1, 0.42);                          // seen at a low angle
  ctx.fillStyle = '#2d6a4f';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, p.r, p.notch + 0.3, p.notch - 0.3 + TAU);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(120, 190, 140, 0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let k = 1; k < 6; k++) {
    const a = p.notch + (k / 6) * TAU;
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * p.r * 0.85, Math.sin(a) * p.r * 0.85);
  }
  ctx.stroke();
  ctx.restore();

  if (p.flower) {
    const z = p.r * 0.32;
    ctx.fillStyle = PETAL;
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU + p.seed;
      ctx.beginPath();
      ctx.ellipse(p.x + Math.cos(a) * z * 0.6, y - z * 0.5 + Math.sin(a) * z * 0.3, z * 0.55, z * 0.3, a, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = '#ffe08a';
    ctx.beginPath();
    ctx.arc(p.x, y - z * 0.5, z * 0.28, 0, TAU);
    ctx.fill();
  }
}

// ---------------------------------------------------------------- theme

export const swan = {
  id: 'swan',
  // no palette: the pixel style keeps the scene's colours (white swans, green pads, pink lilies)
  dust: { density: 0.005, colors: ['#6f8fb8', '#8eb3cf', '#4d7497'], alpha: [0.12, 0.38], twinkle: 0.9, chars: '+.:.' },

  init(view) {
    const { W, H } = view;
    return {
      swans: Array.from({ length: clamp(Math.round((W * H) / 240000), 5, 8) }, () => spawnSwan(view)),
      pond: scatterPond(W, H),
      ripples: [],
      rings: [],
      nextRing: rand(1, 3),
      petals: Array.from({ length: 7 }, () => ({ x: rand(W), y: rand(H), seed: rand(100), char: pick('.*.'), drift: rand(4, 9) })),
      time: 0,
    };
  },

  update(state, dt, view) {
    const { W, H } = view;
    state.time += dt;

    spreadOut(state.swans);
    for (const s of state.swans) glide(s, dt, view, state);
    state.swans.sort((a, b) => a.y - b.y);   // nearer swans drawn on top

    state.ripples = state.ripples.filter((r) => {
      r.age += dt;
      r.r += dt * 18 * r.depth;
      return r.age < r.life;
    });

    // now and then a fish rises somewhere and leaves a ring
    if ((state.nextRing -= dt) <= 0 && state.rings.length < MAX_RINGS) {
      state.nextRing = rand(1.5, 4);
      state.rings.push({ x: rand(W * 0.05, W * 0.95), y: rand(H * 0.1, H * 0.95), age: 0, life: 2.6, grow: 22 });
    }
    state.rings = state.rings.filter((r) => (r.age += dt) < r.life);

    // a few lily petals float on the current
    for (const p of state.petals) {
      p.x += (p.drift + Math.sin(state.time * 0.3 + p.seed) * 4) * dt;
      p.y += Math.sin(state.time * 0.2 + p.seed * 2) * 3 * dt;
      if (p.x > W + 10) {
        p.x = -10;
        p.y = rand(H);
      }
    }
  },

  // a pebble: rings on the water, and nearby swans paddle off
  click(state, x, y) {
    state.rings.push({ x, y, age: 0, life: 2.2, grow: 45 });
    for (const s of state.swans) {
      const dx = s.x - x;
      const dy = s.y - y;
      const dist = Math.hypot(dx, dy) || 1;
      if (dist > 260) continue;
      const push = 60 + 120 * (1 - dist / 260);
      s.kx += (dx / dist) * push;
      s.ky += (dy / dist) * push * 0.5;
      s.preen = 1;
      s.heading = Math.atan2(dy, dx);
    }
  },

  draw(state, ctx, view) {
    const { H, cellWidth: cell, cellHeight } = view;
    const { pond } = state;
    const t = state.time;

    // light catching small waves
    ctx.fillStyle = '#7fa6c9';
    for (const s of pond.streaks) {
      ctx.globalAlpha = 0.06 + 0.12 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase));
      ctx.fillRect(s.x + Math.sin(t * 0.3 + s.phase) * 6, s.y, s.w * (0.7 + 0.3 * Math.sin(t * 0.5 + s.phase)), Math.max(2, cellHeight * 0.6));
    }
    ctx.globalAlpha = 1;

    // rings from fish and pebbles
    ctx.strokeStyle = '#9fc3e6';
    ctx.lineWidth = Math.max(1.6, cell * 0.45);
    for (const r of state.rings) {
      const k = r.age / r.life;
      ctx.globalAlpha = (1 - k) * 0.45;
      for (const scale of [1, 0.6]) {
        ctx.beginPath();
        ctx.ellipse(r.x, r.y, (4 + r.age * r.grow) * scale, (4 + r.age * r.grow) * scale * 0.4, 0, 0, TAU);
        ctx.stroke();
      }
    }

    // wakes
    ctx.strokeStyle = '#a9bde4';
    ctx.lineWidth = 1.6;
    for (const r of state.ripples) {
      ctx.globalAlpha = (1 - r.age / r.life) * 0.45 * r.depth;
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, r.r * 1.6, r.r * 0.35, 0, r.dir > 0 ? -0.9 : Math.PI - 0.6, r.dir > 0 ? 0.6 : Math.PI + 0.9);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    for (const p of pond.pads) drawPad(ctx, p, t);

    // swans with their reflections, far ones first
    for (const s of state.swans) {
      const depth = depthAt(s.y, H);
      const waterline = s.y + s.bob + s.size * 0.06;
      ctx.save();
      ctx.globalAlpha = 0.18 * depth;
      ctx.translate(0, waterline * 1.6);
      ctx.scale(1, -0.6);
      ctx.translate(0, s.bob);
      swanShape(ctx, s, cell);
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = clamp(0.6 + depth * 0.4, 0, 1);
      ctx.translate(0, s.bob);
      swanShape(ctx, s, cell);
      ctx.restore();
    }

    // reeds in the near corners, swaying
    ctx.lineCap = 'round';
    for (const r of pond.reeds) {
      const sway = Math.sin(t * 0.7 + r.seed) * 0.05 + r.lean;
      const tipX = r.x + Math.sin(sway) * r.h;
      const tipY = H - Math.cos(sway) * r.h;
      ctx.strokeStyle = '#3d6b4c';
      ctx.lineWidth = Math.max(2, cell * 0.55);
      ctx.beginPath();
      ctx.moveTo(r.x, H + 2);
      ctx.quadraticCurveTo(r.x + Math.sin(sway) * r.h * 0.4, H - r.h * 0.5, tipX, tipY);
      ctx.stroke();
      if (r.head) {
        ctx.strokeStyle = '#7a5434';
        ctx.lineWidth = Math.max(5, cell * 0.9);
        ctx.beginPath();
        ctx.moveTo(r.x + Math.sin(sway) * r.h * 0.82, H - Math.cos(sway) * r.h * 0.82);
        ctx.lineTo(r.x + Math.sin(sway) * r.h * 0.95, H - Math.cos(sway) * r.h * 0.95);
        ctx.stroke();
      }
    }
  },

  // floating petals as loose symbols on top
  trail(state, put) {
    for (const p of state.petals) put(p.x, p.y, p.char, PETAL, 0.75);
  },
};
