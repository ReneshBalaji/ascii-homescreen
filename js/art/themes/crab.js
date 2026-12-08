// A beach at dusk: little crabs scuttle sideways over the sand, stop to wave their claws or
// blow a bubble, and leave rows of tiny footprints while waves wash in along the top.
// Click near a crab and it scurries away with its claws up.

import { TAU, rand, pick, clamp } from '../util.js';

const SHELLS = [['#ff7a45', '#c8401f'], ['#ff9150', '#d24f22'], ['#f45b3e', '#ab2d1b']]; // light, dark
const SAND = '#c9a57a';
const FLEE_RADIUS = 240;
const MAX_TRACKS = 300;
const MAX_BUBBLES = 30;

// where the waves reach, moving slowly in and out
const shoreAt = (t, H) => H * 0.18 + Math.sin(t * 0.45) * H * 0.018;

// ---------------------------------------------------------------- crabs

function spawnCrab(view) {
  const { W, H } = view;
  const size = rand(56, 92) * (W < 900 ? 0.75 : 1);
  const [light, dark] = pick(SHELLS);
  return {
    x: rand(size, W - size),
    y: rand(H * 0.32, H - size * 0.5),
    size, light, dark,
    vx: 0,
    vy: 0,
    mode: 'rest',
    timer: rand(0.3, 2.5),
    dir: 1,
    speed: 0,
    drift: 0,
    legs: rand(TAU),   // walk cycle
    clock: rand(10),
    scare: 0,          // 0..1, claws up after a fright
    waving: false,
    stepDue: 0,
    side: 1,           // which side the next footprint goes on
  };
}

function scuttle(c, dt, view, state) {
  const { W, H } = view;
  c.clock += dt;
  c.timer -= dt;
  if (c.timer <= 0) {
    if (c.mode === 'rest') {
      // crabs walk sideways, so most of the movement is left or right
      c.mode = 'walk';
      c.timer = rand(1.2, 3.5);
      c.dir = Math.random() < 0.5 ? 1 : -1;
      c.speed = rand(30, 65);
      c.drift = rand(-12, 12);
    } else {
      c.mode = 'rest';
      c.timer = rand(0.8, 3);
      c.waving = Math.random() < 0.35;
    }
  }

  // stay on the sand and on screen
  const top = shoreAt(state.time, H) + c.size * 0.7;
  const bottom = H - c.size * 0.35;
  const margin = c.size * 0.6;
  if (c.x < margin) c.dir = 1;
  else if (c.x > W - margin) c.dir = -1;
  if (c.y < top + 20) c.drift = Math.abs(c.drift) + 6;
  else if (c.y > bottom - 20) c.drift = -Math.abs(c.drift) - 6;

  const walking = c.mode === 'walk';
  const ease = Math.min(1, dt * (c.scare > 0.3 ? 1.8 : 4));
  c.vx += ((walking ? c.dir * c.speed : 0) - c.vx) * ease;
  c.vy += ((walking ? c.drift : 0) - c.vy) * ease;
  c.x = clamp(c.x + c.vx * dt, margin * 0.5, W - margin * 0.5);
  c.y = clamp(c.y + c.vy * dt, top, bottom);
  c.scare = Math.max(0, c.scare - dt * 0.55);

  const moved = Math.hypot(c.vx, c.vy) * dt;
  c.legs += moved * 0.32;

  // footprints, alternating sides
  c.stepDue += moved;
  if (c.stepDue > c.size * 0.2) {
    c.stepDue = 0;
    c.side = -c.side;
    if (state.tracks.length < MAX_TRACKS) {
      state.tracks.push({ x: c.x + c.side * c.size * rand(0.5, 0.7), y: c.y + c.size * rand(0.18, 0.3), age: 0, life: rand(4, 6) });
    }
  }

  // a resting crab blows the odd bubble
  if (!walking && c.scare < 0.2 && Math.random() < dt * 0.25 && state.bubbles.length < MAX_BUBBLES) {
    state.bubbles.push({ x: c.x + rand(-4, 4), y: c.y - c.size * 0.12, age: 0, life: rand(1.2, 2), seed: rand(100), char: pick('oo0.') });
  }
}

// Front view: legs, two raised claws, a round shell and eyes on stalks.
// `cell` keeps legs and eyes at least about a grid cell thick, so they don't break up.
function crabShape(ctx, c, cell, look) {
  const z = c.size;
  const walking = Math.hypot(c.vx, c.vy) > 6;
  const bob = walking ? Math.abs(Math.sin(c.legs)) * z * 0.035 : 0;
  const thick = Math.max(z * 0.07, cell * 0.6);
  ctx.save();
  ctx.translate(c.x, c.y - bob);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // three legs a side, stepping in turn
  ctx.strokeStyle = c.dark;
  ctx.lineWidth = thick;
  ctx.beginPath();
  for (const side of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const swing = Math.sin(c.legs * 2 + k * 2.1 + (side > 0 ? Math.PI : 0)) * z * (walking ? 0.07 : 0.01);
      ctx.moveTo(side * z * 0.34, -z * 0.02 + k * z * 0.1);
      ctx.lineTo(side * z * (0.62 + k * 0.03), -z * 0.14 + k * z * 0.15 + swing);
      ctx.lineTo(side * z * (0.76 - k * 0.05), z * 0.16 + k * z * 0.1 + swing * 0.5);
    }
  }
  ctx.stroke();

  // arms and claws: raised high after a fright, waved now and then while resting
  for (const side of [-1, 1]) {
    const wave = c.waving && c.mode === 'rest' ? Math.max(0, Math.sin(c.clock * 5 + (side > 0 ? 0 : 1.6))) * 0.12 : 0;
    const lift = c.scare * 0.2 + wave;
    const wristX = side * z * 0.46;
    const wristY = -z * (0.44 + lift);
    ctx.strokeStyle = c.dark;
    ctx.lineWidth = thick * 1.2;
    ctx.beginPath();
    ctx.moveTo(side * z * 0.28, -z * 0.14);
    ctx.lineTo(side * z * 0.52, -z * (0.28 + lift * 0.5));
    ctx.lineTo(wristX, wristY);
    ctx.stroke();

    const open = 0.15 + 0.35 * Math.max(c.scare, wave * 6) * Math.abs(Math.sin(c.clock * 9 + side));
    ctx.save();
    ctx.translate(wristX, wristY);
    ctx.rotate(-side * 0.25);
    ctx.fillStyle = c.light;
    ctx.beginPath();                                           // palm
    ctx.ellipse(0, -z * 0.06, z * 0.12, z * 0.12, 0, 0, TAU);
    ctx.fill();
    ctx.save();                                                // outer finger
    ctx.rotate(side * open);
    ctx.beginPath();
    ctx.ellipse(side * z * 0.04, -z * 0.2, z * 0.065, z * 0.13, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    ctx.save();                                                // inner finger
    ctx.rotate(-side * open * 0.8);
    ctx.fillStyle = c.dark;
    ctx.beginPath();
    ctx.ellipse(-side * z * 0.05, -z * 0.17, z * 0.05, z * 0.11, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    ctx.restore();
  }

  // eye stalks
  ctx.strokeStyle = c.dark;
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
  for (const [sx, sy, sr] of [[-0.16, -0.1, 0.05], [0.12, -0.13, 0.04], [0.2, 0.02, 0.035], [-0.04, -0.02, 0.03]]) {
    ctx.beginPath();
    ctx.arc(sx * z, sy * z, sr * z, 0, TAU);
    ctx.fill();
  }

  // eyes that follow the cursor (or look where the crab is going)
  const eye = Math.max(z * 0.065, cell * 0.5);
  for (const side of [-1, 1]) {
    const ex = side * z * 0.14;
    const ey = -z * 0.42;
    let lx = look ? look.x - (c.x + ex) : c.vx;
    let ly = look ? look.y - (c.y + ey) : c.vy;
    const len = Math.hypot(lx, ly);
    lx = len > 1 ? lx / len : 0;
    ly = len > 1 ? ly / len : 0;
    ctx.fillStyle = '#fff4e6';
    ctx.beginPath();
    ctx.arc(ex, ey, eye, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#17110c';
    ctx.beginPath();
    ctx.arc(ex + lx * eye * 0.4, ey + ly * eye * 0.4, eye * 0.55, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- things on the sand

function scatterDecor(view, crowd) {
  const { W, H } = view;
  const scale = W < 900 ? 0.75 : 1;
  const spot = () => ({ x: rand(W * 0.03, W * 0.97), y: rand(H * 0.3, H * 0.97), turn: rand(TAU) });
  return [
    ...Array.from({ length: Math.round(2 * crowd) }, () => ({ kind: 'star', size: rand(44, 60) * scale, ...spot() })),
    ...Array.from({ length: Math.round(3 * crowd) }, () => ({ kind: 'shell', size: rand(30, 40) * scale, ...spot() })),
    ...Array.from({ length: Math.round(3 * crowd) }, () => ({ kind: 'pebble', size: rand(16, 24) * scale, ...spot() })),
  ];
}

function drawDecor(ctx, d) {
  ctx.save();
  ctx.translate(d.x, d.y);
  ctx.rotate(d.turn);
  const z = d.size;
  if (d.kind === 'star') {
    ctx.fillStyle = '#e8775a';
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const r = k % 2 ? z * 0.2 : z * 0.5;
      const a = (k / 10) * TAU;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
  } else if (d.kind === 'shell') {
    // a scallop: a ribbed fan
    ctx.fillStyle = '#e6d2b8';
    ctx.beginPath();
    ctx.moveTo(0, z * 0.35);
    ctx.arc(0, z * 0.35, z * 0.6, -Math.PI * 0.85, -Math.PI * 0.15);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#a88f72';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let k = 1; k < 5; k++) {
      const a = -Math.PI * (0.85 - k * 0.14);
      ctx.moveTo(0, z * 0.35);
      ctx.lineTo(Math.cos(a) * z * 0.6, z * 0.35 + Math.sin(a) * z * 0.6);
    }
    ctx.stroke();
  } else {
    ctx.fillStyle = '#7a6f66';
    ctx.beginPath();
    ctx.ellipse(0, 0, z * 0.6, z * 0.42, 0, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- theme

export const crab = {
  id: 'crab',
  label: 'crab beach',
  swatch: '#ff7a45',
  // no palette: the pixel style uses the scene's own colours, so the sea stays blue and the crabs orange
  dust: { density: 0.012, colors: ['#b08a5e', '#8c6b48', '#cfae84'], alpha: [0.12, 0.35], twinkle: 0.4, chars: '.,.:' },

  init(view) {
    const { W, H } = view;
    const crowd = clamp((W * H) / 1400000, 0.6, 1.4);
    return {
      crabs: Array.from({ length: clamp(Math.round((W * H) / 110000), 6, 16) }, () => spawnCrab(view)),
      decor: scatterDecor(view, crowd),
      tracks: [],
      bubbles: [],
      rings: [],
      time: 0,
    };
  },

  update(state, dt, view) {
    state.time += dt;
    for (const c of state.crabs) scuttle(c, dt, view, state);
    state.crabs.sort((a, b) => a.y - b.y);   // nearer (lower) crabs drawn on top

    // waves wash away footprints near the water
    const wet = shoreAt(state.time, view.H) + view.H * 0.03;
    state.tracks = state.tracks.filter((p) => (p.age += dt) < p.life && p.y > wet);
    state.bubbles = state.bubbles.filter((b) => {
      b.age += dt;
      b.y -= dt * 22;
      b.x += Math.sin(b.age * 6 + b.seed) * dt * 12;
      return b.age < b.life;
    });
    state.rings = state.rings.filter((r) => (r.age += dt) < 0.7);
  },

  // crabs near the click scurry away, mostly sideways
  click(state, x, y) {
    for (const c of state.crabs) {
      const dx = c.x - x;
      const dy = c.y - y;
      const dist = Math.hypot(dx, dy) || 1;
      if (dist > FLEE_RADIUS) continue;
      const push = 110 + 240 * (1 - dist / FLEE_RADIUS);
      c.vx = (dx / dist) * push * 1.3 || push;
      c.vy = (dy / dist) * push * 0.7;
      c.scare = 1;
      c.mode = 'rest';
      c.waving = false;
      c.timer = rand(1.4, 2.4);
    }
    state.rings.push({ x, y, age: 0 });
  },

  draw(state, ctx, view) {
    const { W, H } = view;
    const t = state.time;
    const shore = shoreAt(t, H);

    // the sea, darker further out, with slow swells
    const sea = ctx.createLinearGradient(0, 0, 0, shore);
    sea.addColorStop(0, 'rgba(10, 45, 62, 0.18)');
    sea.addColorStop(1, 'rgba(24, 104, 128, 0.38)');
    ctx.fillStyle = sea;
    ctx.fillRect(0, 0, W, shore + 4);
    ctx.strokeStyle = 'rgba(110, 190, 210, 0.22)';
    ctx.lineWidth = Math.max(2, view.cellHeight * 0.5);
    for (let k = 0; k < 4; k++) {
      const y = shore * (0.2 + k * 0.2);
      ctx.beginPath();
      for (let x = 0; x <= W; x += 24) {
        ctx.lineTo(x, y + Math.sin(x * 0.01 + t * (0.6 + k * 0.15) + k * 2) * 5);
      }
      ctx.stroke();
    }

    // damp sand just behind the waterline
    ctx.fillStyle = 'rgba(110, 88, 62, 0.22)';
    ctx.fillRect(0, shore, W, H * 0.05);

    // foam along the edge, with a fainter lace line trailing behind it
    const edge = (x, lag) => shore + Math.sin(x * 0.012 + t * 1.3 - lag) * 6 + Math.sin(x * 0.031 - t * 0.8) * 3;
    ctx.lineWidth = Math.max(3, view.cellHeight * 0.9);
    ctx.strokeStyle = 'rgba(235, 248, 250, 0.75)';
    ctx.beginPath();
    for (let x = 0; x <= W; x += 16) ctx.lineTo(x, edge(x, 0));
    ctx.stroke();
    ctx.lineWidth = Math.max(2, view.cellHeight * 0.5);
    ctx.strokeStyle = `rgba(220, 240, 245, ${0.25 + 0.15 * Math.sin(t * 0.9)})`;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 16) ctx.lineTo(x, edge(x, 1.2) + H * 0.02);
    ctx.stroke();

    for (const d of state.decor) drawDecor(ctx, d);

    // a puff of sand where you clicked
    ctx.strokeStyle = SAND;
    ctx.lineWidth = Math.max(2, view.cellWidth * 0.6);
    for (const r of state.rings) {
      ctx.globalAlpha = (1 - r.age / 0.7) * 0.6;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 12 + r.age * 90, 0, TAU);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    const look = view.mouse.active ? view.mouse : null;
    for (const c of state.crabs) crabShape(ctx, c, view.cellWidth, look);
  },

  // footprints and bubbles as loose symbols on top
  trail(state, put) {
    for (const p of state.tracks) put(p.x, p.y, '.', SAND, (1 - p.age / p.life) * 0.6);
    for (const b of state.bubbles) put(b.x, b.y, b.char, '#bfe6f2', Math.min(1, (1 - b.age / b.life) * 1.5) * 0.8);
  },
};
