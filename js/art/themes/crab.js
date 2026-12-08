// Crabs all over a dark beach: they wander about, pause to wave their claws or blow a
// bubble, and leave rows of tiny footprints. Click near some and they scurry away.

import { TAU, rand, pick, clamp } from '../util.js';

const SHELLS = [['#ff7a45', '#c8401f'], ['#ff9150', '#d24f22'], ['#f45b3e', '#ab2d1b']]; // light, dark
const SAND = '#c9a57a';
const FLEE_RADIUS = 200;
const MAX_TRACKS = 700;
const MAX_BUBBLES = 40;

// Share of the way to move toward a target this frame. Being based on time rather than
// frames, every change eases out the same way at any frame rate.
const approach = (rate, dt) => 1 - Math.exp(-rate * dt);

// smallest signed difference between two angles
const angleTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

// ---------------------------------------------------------------- crabs

function spawnCrab(view) {
  const { W, H } = view;
  const [light, dark] = pick(SHELLS);
  return {
    x: rand(W),
    y: rand(H),
    size: rand(30, 50) * (W < 900 ? 0.8 : 1),
    light, dark,
    // crabs walk mostly sideways, so headings start near left or right
    heading: (Math.random() < 0.5 ? 0 : Math.PI) + rand(-0.5, 0.5),
    turn: 0,
    turnGoal: 0,
    goal: 0,           // speed it's heading for: 0 while resting
    want: 0,           // eases toward goal, so starting and stopping is gradual
    speed: 0,
    timer: rand(0.3, 3),
    fx: 0,             // push from a click, fading out
    fy: 0,
    px: 0,             // push from crowding neighbours
    py: 0,
    vx: 0,
    vy: 0,
    legs: rand(TAU),   // walk cycle
    clock: rand(10),
    scare: 0,          // 0..1, claws up after a fright
    waving: false,
    stepDue: 0,
    side: 1,           // which side the next footprint goes on
  };
}

function wander(c, dt, view, state) {
  const { W, H } = view;
  c.clock += dt;

  // take turns walking and resting
  if ((c.timer -= dt) <= 0) {
    const startWalking = c.goal === 0;
    c.goal = startWalking ? rand(22, 48) : 0;
    c.timer = startWalking ? rand(1.5, 4) : rand(0.8, 3);
    c.turnGoal = rand(-0.7, 0.7);
    c.waving = !startWalking && Math.random() < 0.3;
  }
  c.want += (c.goal - c.want) * approach(1.6, dt);
  c.speed += (c.want - c.speed) * approach(4, dt);
  c.turn += (c.turnGoal - c.turn) * approach(1.2, dt);
  c.heading += c.turn * dt * Math.min(1, c.speed / 30);

  // near an edge, curve back toward the middle instead of bumping into it
  const margin = c.size * 1.5;
  if (c.x < margin || c.x > W - margin || c.y < margin || c.y > H - margin) {
    const inward = Math.atan2(H / 2 - c.y, W / 2 - c.x);
    c.heading += angleTo(c.heading, inward) * approach(2, dt);
  }

  // a click's push fades smoothly
  const fade = approach(2.4, dt);
  c.fx -= c.fx * fade;
  c.fy -= c.fy * fade;
  c.scare = Math.max(0, c.scare - dt * 0.5);

  const vx = Math.cos(c.heading) * c.speed + c.fx + c.px;
  const vy = Math.sin(c.heading) * c.speed * 0.7 + c.fy + c.py;
  c.vx += (vx - c.vx) * approach(10, dt);
  c.vy += (vy - c.vy) * approach(10, dt);
  c.x = clamp(c.x + c.vx * dt, c.size * 0.4, W - c.size * 0.4);
  c.y = clamp(c.y + c.vy * dt, c.size * 0.5, H - c.size * 0.3);

  const moved = Math.hypot(c.vx, c.vy) * dt;
  c.legs += (moved / c.size) * 9;

  // footprints, alternating sides
  c.stepDue += moved;
  if (c.stepDue > c.size * 0.3) {
    c.stepDue = 0;
    c.side = -c.side;
    if (state.tracks.length < MAX_TRACKS) {
      state.tracks.push({ x: c.x + c.side * c.size * rand(0.5, 0.7), y: c.y + c.size * rand(0.18, 0.3), age: 0, life: rand(3.5, 5.5) });
    }
  }

  // a resting crab blows the odd bubble
  if (c.speed < 3 && c.scare < 0.2 && Math.random() < dt * 0.12 && state.bubbles.length < MAX_BUBBLES) {
    state.bubbles.push({ x: c.x + rand(-3, 3), y: c.y - c.size * 0.12, age: 0, life: rand(1.2, 2), seed: rand(100), char: pick('oo0.') });
  }
}

// Crabs that overlap nudge each other apart, so they don't pile up into one blob.
function spreadOut(crabs) {
  for (const c of crabs) c.px = c.py = 0;
  for (let i = 0; i < crabs.length; i++) {
    const a = crabs[i];
    for (let j = i + 1; j < crabs.length; j++) {
      const b = crabs[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const room = (a.size + b.size) * 0.55;
      if (dx * dx + dy * dy >= room * room) continue;
      const dist = Math.hypot(dx, dy) || 1;
      const push = ((room - dist) / room) * 45;
      a.px -= (dx / dist) * push;
      a.py -= (dy / dist) * push;
      b.px += (dx / dist) * push;
      b.py += (dy / dist) * push;
    }
  }
}

// Front view: legs, two raised claws, a round shell and eyes on stalks.
// `cell` keeps legs and eyes at least about a grid cell thick, so they don't break up.
function crabShape(ctx, c, cell, look) {
  const z = c.size;
  const stride = clamp(Math.hypot(c.vx, c.vy) / 25, 0, 1);   // legs swing more the faster it goes
  const thick = Math.max(z * 0.07, cell * 0.6);
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // three legs a side, stepping in turn
  ctx.strokeStyle = c.dark;
  ctx.lineWidth = thick;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const swing = Math.sin(c.legs + k * 2.1 + (side > 0 ? Math.PI : 0)) * z * (0.01 + 0.06 * stride);
      ctx.moveTo(side * z * 0.34, -z * 0.02 + k * z * 0.1);
      ctx.lineTo(side * z * (0.62 + k * 0.03), -z * 0.14 + k * z * 0.15 + swing);
      ctx.lineTo(side * z * (0.76 - k * 0.05), z * 0.16 + k * z * 0.1 + swing * 0.5);
    }
  }
  ctx.stroke();

  // Arms and claws: raised high after a fright, waved now and then while resting.
  // Shapes of one colour share a path, so a crab is only a few draw calls.
  const claws = [];
  ctx.lineWidth = thick * 1.2;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    const wave = c.waving ? Math.max(0, Math.sin(c.clock * 4 + (side > 0 ? 0 : 1.6))) * 0.12 * clamp(1 - c.speed / 10, 0, 1) : 0;
    const lift = c.scare * 0.2 + wave;
    const x = side * z * 0.46;
    const y = -z * (0.44 + lift);
    ctx.moveTo(side * z * 0.28, -z * 0.14);
    ctx.lineTo(side * z * 0.52, -z * (0.28 + lift * 0.5));
    ctx.lineTo(x, y);
    const open = 0.15 + 0.35 * Math.max(c.scare, wave * 6) * Math.abs(Math.sin(c.clock * 8 + side));
    claws.push({ side, x, y, tilt: -side * 0.25, open });
  }
  ctx.stroke();

  ctx.fillStyle = c.light;                                     // palms and outer fingers
  ctx.beginPath();
  for (const w of claws) {
    addEllipse(ctx, w, w.tilt, 0, -z * 0.06, z * 0.12, z * 0.12);
    addEllipse(ctx, w, w.tilt + w.side * w.open, w.side * z * 0.04, -z * 0.2, z * 0.065, z * 0.13);
  }
  ctx.fill();
  ctx.fillStyle = c.dark;                                      // inner fingers
  ctx.beginPath();
  for (const w of claws) addEllipse(ctx, w, w.tilt - w.side * w.open * 0.8, -w.side * z * 0.05, -z * 0.17, z * 0.05, z * 0.11);
  ctx.fill();

  // eye stalks
  ctx.lineWidth = thick * 0.85;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    ctx.moveTo(side * z * 0.1, -z * 0.2);
    ctx.lineTo(side * z * 0.14, -z * 0.4);
  }
  ctx.stroke();

  // the shell, lit from above, with a few pale spots
  const shell = ctx.createLinearGradient(0, -z * 0.3, 0, z * 0.28);
  shell.addColorStop(0, c.light);
  shell.addColorStop(1, c.dark);
  ctx.fillStyle = shell;
  ctx.beginPath();
  ctx.ellipse(0, 0, z * 0.42, z * 0.29, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 225, 190, 0.35)';
  ctx.beginPath();
  for (const [sx, sy, sr] of SPOTS) {
    ctx.moveTo((sx + sr) * z, sy * z);
    ctx.arc(sx * z, sy * z, sr * z, 0, TAU);
  }
  ctx.fill();

  // eyes that follow the cursor (or look where the crab is going)
  const eye = Math.max(z * 0.065, cell * 0.5);
  const pupils = [];
  ctx.fillStyle = '#fff4e6';
  ctx.beginPath();
  for (const side of [-1, 1]) {
    const ex = side * z * 0.14;
    const ey = -z * 0.42;
    let lx = look ? look.x - (c.x + ex) : c.vx;
    let ly = look ? look.y - (c.y + ey) : c.vy;
    const len = Math.hypot(lx, ly);
    lx = len > 1 ? lx / len : 0;
    ly = len > 1 ? ly / len : 0;
    ctx.moveTo(ex + eye, ey);
    ctx.arc(ex, ey, eye, 0, TAU);
    pupils.push(ex + lx * eye * 0.4, ey + ly * eye * 0.4);
  }
  ctx.fill();
  ctx.fillStyle = '#17110c';
  ctx.beginPath();
  for (let i = 0; i < pupils.length; i += 2) {
    ctx.moveTo(pupils[i] + eye * 0.55, pupils[i + 1]);
    ctx.arc(pupils[i], pupils[i + 1], eye * 0.55, 0, TAU);
  }
  ctx.fill();
  ctx.restore();
}

const SPOTS = [[-0.16, -0.1, 0.05], [0.12, -0.13, 0.04], [0.2, 0.02, 0.035], [-0.04, -0.02, 0.03]];

// Adds an ellipse to the current path: centred at (lx, ly) in a frame that is turned by
// `angle` around the wrist `w`. Same as translate + rotate + ellipse, without changing the
// canvas state, so several can go into one path.
function addEllipse(ctx, w, angle, lx, ly, rx, ry) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const cx = w.x + lx * cos - ly * sin;
  const cy = w.y + lx * sin + ly * cos;
  ctx.moveTo(cx + rx * cos, cy + rx * sin);
  ctx.ellipse(cx, cy, rx, ry, angle, 0, TAU);
}

// ---------------------------------------------------------------- theme

export const crab = {
  id: 'crab',
  // no palette: the pixel style keeps the scene's own colours
  dust: { density: 0.012, colors: ['#b08a5e', '#8c6b48', '#cfae84'], alpha: [0.12, 0.35], twinkle: 0.4, chars: '.,.:' },

  init(view) {
    const { W, H } = view;
    return {
      crabs: Array.from({ length: clamp(Math.round((W * H) / 34000), 14, 60) }, () => spawnCrab(view)),
      tracks: [],
      bubbles: [],
      rings: [],
    };
  },

  update(state, dt, view) {
    spreadOut(state.crabs);
    for (const c of state.crabs) wander(c, dt, view, state);
    state.crabs.sort((a, b) => a.y - b.y);   // lower crabs are drawn on top

    state.tracks = state.tracks.filter((p) => (p.age += dt) < p.life);
    state.bubbles = state.bubbles.filter((b) => {
      b.age += dt;
      b.y -= dt * 22;
      b.x += Math.sin(b.age * 6 + b.seed) * dt * 12;
      return b.age < b.life;
    });
    state.rings = state.rings.filter((r) => (r.age += dt) < 0.7);
  },

  // crabs near the click scurry a little way off, mostly sideways
  click(state, x, y) {
    for (const c of state.crabs) {
      const dx = c.x - x;
      const dy = c.y - y;
      const dist = Math.hypot(dx, dy) || 1;
      if (dist > FLEE_RADIUS) continue;
      const push = 90 + 170 * (1 - dist / FLEE_RADIUS);
      c.fx += (dx / dist) * push * 1.2;
      c.fy += (dy / dist) * push * 0.8;
      c.scare = 1;
      c.goal = c.want = 0;      // stop wandering for a moment, then carry on
      c.timer = rand(1.2, 2.2);
      c.waving = false;
      c.heading = dx > 0 ? 0 : Math.PI;
    }
    state.rings.push({ x, y, age: 0 });
  },

  draw(state, ctx, view) {
    // a puff of sand where you clicked
    ctx.strokeStyle = SAND;
    ctx.lineWidth = Math.max(2, view.cellWidth * 0.6);
    for (const r of state.rings) {
      ctx.globalAlpha = (1 - r.age / 0.7) * 0.6;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 10 + r.age * 80, 0, TAU);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    const look = view.mouse.active ? view.mouse : null;
    for (const c of state.crabs) crabShape(ctx, c, view.cellWidth, look);
  },

  // footprints and bubbles as loose symbols on top
  trail(state, put) {
    for (const p of state.tracks) put(p.x, p.y, '.', SAND, (1 - p.age / p.life) * 0.55);
    for (const b of state.bubbles) put(b.x, b.y, b.char, '#bfe6f2', Math.min(1, (1 - b.age / b.life) * 1.5) * 0.8);
  },
};
