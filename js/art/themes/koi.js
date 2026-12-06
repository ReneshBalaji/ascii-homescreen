// A koi pond: patterned koi swimming under drifting lily pads and sakura petals.

import { TAU, rand, pick, clamp } from '../util.js';

const RED = '#ea3f22';
const WHITE = '#f7f2e8';

// Common koi varieties: body colour, fin colour and pattern spots ([colour, count]).
const VARIETIES = [
  { base: WHITE, fin: '#fff7ec', spots: [[RED, 7]] },                      // kohaku
  { base: WHITE, fin: '#fff7ec', spots: [[RED, 6], ['#141414', 4]] },      // sanke
  { base: '#191717', fin: '#f2ece2', spots: [[RED, 6], [WHITE, 4]] },      // showa
  { base: '#ffc84a', fin: '#ffe9a8', spots: [['#fff3c4', 3]] },            // ogon
  { base: '#ff8a2b', fin: '#ffc08a', spots: [['#ffb15e', 3]] },            // chagoi
  { base: '#8fb3d9', fin: '#d8e6f4', spots: [['#ff7a3d', 4]] },            // asagi
  { base: WHITE, fin: '#fff7ec', spots: [], crown: true },                 // tancho
];

const SPINE_POINTS = 22;
const EDGE_MARGIN = 140;
const CURSOR_RADIUS = 160;

// Body half-width along the spine (0 = head, 1 = tail).
function widthAt(s, maxWidth) {
  if (s < 0.2) return maxWidth * (0.6 + 0.4 * Math.sin((s / 0.2) * (Math.PI / 2)));
  return maxWidth * (1 - Math.pow((s - 0.2) / 0.8, 1.35) * 0.86);
}

function createFish(view) {
  const depth = rand(0.7, 1.15);
  const length = rand(140, 210) * depth * (view.W < 900 ? 0.75 : 1);
  const width = length * 0.13;
  const variety = pick(VARIETIES);

  const spots = [];
  for (const [color, count] of variety.spots) {
    for (let i = 0; i < count; i++) {
      spots.push({ s: rand(0.06, 0.86), v: rand(-0.95, 0.95), r: rand(0.5, 1.15) * width, color });
    }
  }

  const fish = {
    depth, length, width, variety, spots,
    x: rand(view.W),
    y: rand(view.H),
    heading: rand(TAU),
    turn: 0,
    speed: rand(38, 62) * (0.6 + depth * 0.5),
    age: rand(10),
    swim: rand(4.5, 6.5),
    path: [],   // where the head has been; the body follows it
    spine: [],
    normals: [],
    widths: [],
  };
  for (let d = 0; d <= length * 1.2; d += 3) {
    fish.path.push([fish.x - Math.cos(fish.heading) * d, fish.y - Math.sin(fish.heading) * d]);
  }
  return fish;
}

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function steer(fish, dt, view) {
  let want = (Math.random() - 0.5) * 2.4;

  const nearEdge = fish.x < EDGE_MARGIN || fish.x > view.W - EDGE_MARGIN
    || fish.y < EDGE_MARGIN || fish.y > view.H - EDGE_MARGIN;
  if (nearEdge) {
    const toCentre = Math.atan2(view.H / 2 - fish.y, view.W / 2 - fish.x);
    want += wrapAngle(toCentre - fish.heading) * 2.2;
  }

  if (view.mouse.active) {
    const dx = fish.x - view.mouse.x;
    const dy = fish.y - view.mouse.y;
    const dist = Math.hypot(dx, dy);
    if (dist < CURSOR_RADIUS) want += wrapAngle(Math.atan2(dy, dx) - fish.heading) * 3 * (1 - dist / CURSOR_RADIUS);
  }

  fish.turn += (want - fish.turn) * Math.min(1, dt * 1.6);
  fish.turn = clamp(fish.turn, -0.85, 0.85);
  fish.heading += fish.turn * dt;
  fish.x += Math.cos(fish.heading) * fish.speed * dt;
  fish.y += Math.sin(fish.heading) * fish.speed * dt;
}

function computeNormals(points, out) {
  const last = points.length - 1;
  for (let i = 0; i <= last; i++) {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(last, i + 1)];
    const tx = a[0] - b[0];
    const ty = a[1] - b[1];
    const len = Math.hypot(tx, ty) || 1;
    out[i] = [-ty / len, tx / len];
  }
}

// Places the spine along the path the head actually swam, then adds the swimming wiggle.
function updateSpine(fish) {
  const path = fish.path;
  if (Math.hypot(fish.x - path[1][0], fish.y - path[1][1]) >= 3) path.unshift([fish.x, fish.y]);
  else path[0] = [fish.x, fish.y];

  const base = [];
  let seg = 0;
  let travelled = 0;
  for (let i = 0; i <= SPINE_POINTS; i++) {
    const target = (i / SPINE_POINTS) * fish.length;
    while (seg < path.length - 2) {
      const step = Math.hypot(path[seg + 1][0] - path[seg][0], path[seg + 1][1] - path[seg][1]);
      if (travelled + step >= target) break;
      travelled += step;
      seg++;
    }
    const a = path[seg];
    const b = path[Math.min(seg + 1, path.length - 1)];
    const step = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const t = clamp((target - travelled) / step, 0, 1);
    base[i] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }

  // keep only as much path as the body needs
  let total = 0;
  for (let i = 0; i < path.length - 1; i++) {
    total += Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]);
    if (total > fish.length * 1.3) {
      path.length = i + 2;
      break;
    }
  }

  const baseNormals = [];
  computeNormals(base, baseNormals);
  for (let i = 0; i <= SPINE_POINTS; i++) {
    const s = i / SPINE_POINTS;
    const wiggle = Math.sin(fish.age * fish.swim - s * 4.2) * fish.length * 0.05 * (0.15 + s);
    fish.spine[i] = [base[i][0] + baseNormals[i][0] * wiggle, base[i][1] + baseNormals[i][1] * wiggle];
    fish.widths[i] = widthAt(s, fish.width);
  }
  computeNormals(fish.spine, fish.normals);
}

// A point on the body: s along the spine (0..1), v across it (-1..1 = edge to edge).
function bodyPoint(fish, s, v) {
  const last = fish.spine.length - 1;
  const f = clamp(s, 0, 1) * last;
  const i = Math.min(last - 1, f | 0);
  const t = f - i;
  const p = fish.spine[i];
  const q = fish.spine[i + 1];
  const n = fish.normals[i];
  const w = fish.widths[i] * (1 - t) + fish.widths[i + 1] * t;
  return [p[0] + (q[0] - p[0]) * t + n[0] * v * w, p[1] + (q[1] - p[1]) * t + n[1] * v * w];
}

function drawFins(ctx, fish) {
  const { spine, width, length, variety } = fish;
  const last = spine.length - 1;
  const tail = spine[last];
  const beforeTail = spine[last - 2];
  const len = Math.hypot(tail[0] - beforeTail[0], tail[1] - beforeTail[1]) || 1;
  const bx = (tail[0] - beforeTail[0]) / len;
  const by = (tail[1] - beforeTail[1]) / len;
  const sway = Math.sin(fish.age * fish.swim - 4.2) * width * 0.9;
  const at = (u, v) => [tail[0] + bx * u - by * v, tail[1] + by * u + bx * v];

  ctx.globalAlpha *= 0.62;
  ctx.fillStyle = variety.fin;

  // tail fin
  ctx.beginPath();
  ctx.moveTo(...at(0, width * 0.18));
  ctx.quadraticCurveTo(...at(length * 0.12, width * 1.1 + sway * 0.6), ...at(length * 0.3, width * 1.7 + sway));
  ctx.quadraticCurveTo(...at(length * 0.2, sway * 0.7), ...at(length * 0.3, -width * 1.7 + sway));
  ctx.quadraticCurveTo(...at(length * 0.12, -width * 1.1 + sway * 0.6), ...at(0, -width * 0.18));
  ctx.fill();

  // pectoral and pelvic fins
  const flap = Math.sin(fish.age * 3) * 0.35;
  for (const [s, size] of [[0.24, 1], [0.55, 0.6]]) {
    const n = fish.normals[Math.round(s * last)];
    for (const side of [-1, 1]) {
      const [px, py] = bodyPoint(fish, s, side * 1.05);
      const angle = Math.atan2(n[1] * side, n[0] * side) + side * (0.9 + flap);
      ctx.beginPath();
      ctx.ellipse(px, py, width * 1.05 * size, width * 0.42 * size, angle, 0, TAU);
      ctx.fill();
    }
  }
  ctx.globalAlpha /= 0.62;
}

function bodyOutline(fish) {
  const { spine, normals, widths } = fish;
  const path = new Path2D();
  spine.forEach((p, i) => {
    const x = p[0] + normals[i][0] * widths[i];
    const y = p[1] + normals[i][1] * widths[i];
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  });
  for (let i = spine.length - 1; i >= 0; i--) {
    path.lineTo(spine[i][0] - normals[i][0] * widths[i], spine[i][1] - normals[i][1] * widths[i]);
  }
  path.closePath();
  const head = spine[0];
  path.moveTo(head[0] + widths[0], head[1]);
  path.arc(head[0], head[1], widths[0], 0, TAU);
  return path;
}

function drawFish(ctx, fish) {
  drawFins(ctx, fish);

  const body = bodyOutline(fish);
  ctx.fillStyle = fish.variety.base;
  ctx.fill(body);

  ctx.save();
  ctx.clip(body);
  for (const spot of fish.spots) {
    const [x, y] = bodyPoint(fish, spot.s, spot.v);
    ctx.fillStyle = spot.color;
    ctx.beginPath();
    ctx.arc(x, y, spot.r, 0, TAU);
    ctx.fill();
  }
  if (fish.variety.crown) {
    const [x, y] = bodyPoint(fish, 0.06, 0);
    ctx.fillStyle = RED;
    ctx.beginPath();
    ctx.arc(x, y, fish.width * 0.62, 0, TAU);
    ctx.fill();
  }

  // a darker rim and a lighter ridge along the back make the body look rounded
  ctx.lineJoin = 'round';
  ctx.lineWidth = fish.width * 0.45;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
  ctx.stroke(body);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.beginPath();
  for (let i = 1; i < fish.spine.length - 3; i++) {
    const [x, y] = fish.spine[i];
    if (i === 1) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

function drawLilyPad(ctx, pad) {
  ctx.save();
  ctx.translate(pad.x, pad.y);
  ctx.rotate(pad.angle);

  const leaf = ctx.createRadialGradient(-pad.r * 0.2, -pad.r * 0.2, 0, 0, 0, pad.r);
  leaf.addColorStop(0, '#6fcf83');
  leaf.addColorStop(0.7, '#2f8a4c');
  leaf.addColorStop(1, '#1d5c33');
  ctx.fillStyle = leaf;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, pad.r, pad.notch, TAU - 0.05);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(190, 255, 200, 0.35)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (let k = 0; k < 7; k++) {
    const a = pad.notch + (k + 0.5) * ((TAU - pad.notch) / 7);
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * pad.r * 0.92, Math.sin(a) * pad.r * 0.92);
  }
  ctx.stroke();

  if (pad.flower) {
    for (let k = 0; k < 10; k++) {
      ctx.rotate(TAU / 10);
      ctx.fillStyle = k % 2 ? '#ffc4d8' : '#ff8fb5';
      ctx.beginPath();
      ctx.ellipse(pad.r * 0.2, 0, pad.r * 0.24, pad.r * 0.09, 0, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = '#ffe066';
    ctx.beginPath();
    ctx.arc(0, 0, pad.r * 0.11, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function wrap(item, view, margin) {
  if (item.x < -margin) item.x = view.W + margin;
  if (item.x > view.W + margin) item.x = -margin;
  if (item.y < -margin) item.y = view.H + margin;
  if (item.y > view.H + margin) item.y = -margin;
}

export const koi = {
  id: 'koi',
  label: 'koi',
  swatch: '#ff7a45',
  dust: { density: 0.02, colors: ['#2b6f80', '#3a8a8f', '#245a6e'], alpha: [0.06, 0.24], twinkle: 0.7, chars: '.:' },

  init(view) {
    const fishCount = clamp(Math.round((view.W * view.H) / 150000), 5, 11);
    const padCount = clamp(Math.round(view.W / 300), 3, 7);
    return {
      fish: Array.from({ length: fishCount }, () => createFish(view)),
      pads: Array.from({ length: padCount }, () => ({
        x: rand(view.W), y: rand(view.H), r: rand(34, 62),
        angle: rand(TAU), spin: rand(-0.04, 0.04),
        vx: rand(-3, 3), vy: rand(-2, 2),
        flower: Math.random() < 0.45, notch: rand(0.35, 0.55),
      })),
      petals: Array.from({ length: 26 }, () => ({
        x: rand(view.W), y: rand(view.H), size: rand(4, 7),
        angle: rand(TAU), spin: rand(-1.2, 1.2), flip: rand(TAU),
        vx: rand(6, 20), vy: rand(4, 14),
      })),
      ripples: [],
      nextRipple: rand(0.5, 2),
    };
  },

  update(state, dt, view) {
    for (const fish of state.fish) {
      fish.age += dt;
      steer(fish, dt, view);
      updateSpine(fish);
    }
    state.fish.sort((a, b) => a.depth - b.depth);

    for (const pad of state.pads) {
      pad.x += pad.vx * dt;
      pad.y += pad.vy * dt;
      pad.angle += pad.spin * dt;
      wrap(pad, view, 80);
    }
    for (const petal of state.petals) {
      petal.x += (petal.vx + Math.sin(petal.flip + petal.y * 0.01) * 6) * dt;
      petal.y += petal.vy * dt;
      petal.angle += petal.spin * dt;
      petal.flip += dt;
      wrap(petal, view, 20);
    }

    state.nextRipple -= dt;
    if (state.nextRipple <= 0) {
      state.nextRipple = rand(0.8, 2.6);
      const at = Math.random() < 0.6 ? pick(state.fish) : { x: rand(view.W), y: rand(view.H) };
      state.ripples.push({ x: at.x, y: at.y, r: 4, age: 0, life: rand(2.2, 3.4) });
    }
    state.ripples = state.ripples.filter((r) => {
      r.age += dt;
      r.r += dt * 42;
      return r.age < r.life;
    });
  },

  draw(state, ctx) {
    ctx.strokeStyle = '#9fdcff';
    ctx.lineWidth = 2.2;
    for (const r of state.ripples) {
      const fade = 1 - r.age / r.life;
      ctx.globalAlpha = fade * 0.45;
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, r.r, r.r * 0.8, 0, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = fade * 0.25;
      ctx.beginPath();
      ctx.ellipse(r.x, r.y, r.r * 0.65, r.r * 0.52, 0, 0, TAU);
      ctx.stroke();
    }

    for (const fish of state.fish) {
      ctx.globalAlpha = clamp(0.25 + fish.depth * 0.7, 0, 1);
      drawFish(ctx, fish);
    }
    ctx.globalAlpha = 1;

    for (const pad of state.pads) drawLilyPad(ctx, pad);

    ctx.fillStyle = '#ffb7cf';
    ctx.globalAlpha = 0.9;
    for (const petal of state.petals) {
      ctx.save();
      ctx.translate(petal.x, petal.y);
      ctx.rotate(petal.angle);
      ctx.scale(1, 0.35 + 0.65 * Math.abs(Math.cos(petal.flip)));
      ctx.beginPath();
      ctx.ellipse(0, 0, petal.size, petal.size * 0.6, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  },
};
