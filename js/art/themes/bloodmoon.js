// Dark fantasy: a blood-red moon behind drifting mist, ruined spires lit from behind by distant
// fires, crows crossing the sky and embers rising into the dark.

import { TAU, rand, pick, clamp } from '../util.js';

const EMBER_COLORS = ['#ffb36b', '#ff7a3d', '#ffd9a0', '#e5502c'];
const MAX_EMBERS = 170;

// A slowly varying value in roughly -1..1, used for flicker and wind.
const wave = (t, seed) => Math.sin(t * 0.9 + seed) * 0.6 + Math.sin(t * 2.3 + seed * 1.7) * 0.3 + Math.sin(t * 5.1 + seed * 2.9) * 0.1;

// ---------------------------------------------------------------- the ruins

// The skyline is fixed for the size of the screen: rolling ground with a few broken towers.
function buildRuins(view) {
  const { W, H } = view;
  const ground = (x) => H * 0.875 + Math.sin(x * 0.004 + 1.3) * H * 0.02 + Math.sin(x * 0.011 + 4) * H * 0.008;
  const path = new Path2D();
  path.moveTo(-20, H + 20);
  for (let x = -20; x <= W + 20; x += 12) path.lineTo(x, ground(x));
  path.lineTo(W + 20, H + 20);
  path.closePath();

  const towers = [];
  const count = clamp(Math.round(W / 380), 3, 6);
  for (let i = 0; i < count; i++) {
    const x = (W * (i + 0.5)) / count + rand(-W / count / 3, W / count / 3);
    const width = rand(40, 86) * (W < 900 ? 0.7 : 1);
    const height = H * rand(0.12, 0.3);
    const base = ground(x) + 6;
    const top = base - height;
    const tower = new Path2D();
    tower.moveTo(x - width / 2, base);
    tower.lineTo(x - width / 2, top + rand(0, 20));
    // a broken, uneven top
    const notches = 4 + ((Math.random() * 3) | 0);
    for (let k = 1; k < notches; k++) {
      tower.lineTo(x - width / 2 + (width * k) / notches, top + (k % 2 ? rand(10, 34) : rand(-6, 10)));
    }
    tower.lineTo(x + width / 2, top + rand(0, 26));
    tower.lineTo(x + width / 2, base);
    tower.closePath();
    // some towers keep a thin spire
    if (Math.random() < 0.45) {
      tower.moveTo(x - width * 0.12, top + 8);
      tower.lineTo(x, top - height * rand(0.25, 0.45));
      tower.lineTo(x + width * 0.12, top + 8);
      tower.closePath();
    }
    towers.push(tower);
  }
  return { ground, shapes: [path, ...towers] };
}

// ---------------------------------------------------------------- crows

function spawnCrow(view, initial, flock) {
  const fromLeft = flock?.fromLeft ?? Math.random() < 0.5;
  const depth = flock ? clamp(flock.depth + rand(-0.12, 0.12), 0.5, 1.2) : rand(0.55, 1.15);
  const heading = flock ? flock.heading + rand(-0.08, 0.08) : (fromLeft ? 0 : Math.PI) + rand(-0.25, 0.15) * (fromLeft ? 1 : -1);
  const cruise = rand(70, 115) * (0.6 + depth * 0.5);
  const x = flock ? flock.x + rand(-140, 140) : initial ? rand(view.W) : fromLeft ? -120 : view.W + 120;
  const y = flock ? flock.y + rand(-70, 70) : rand(view.H * 0.08, view.H * 0.62);
  return {
    x, y, depth, heading, cruise, fromLeft,
    size: rand(70, 105) * depth * (view.W < 900 ? 0.75 : 1),
    vx: Math.cos(heading) * cruise,
    vy: Math.sin(heading) * cruise,
    phase: rand(TAU),
    beat: rand(7, 9.5),
    glide: 0,
    glideLeft: 0,
    nextGlide: rand(1, 3),
    fear: 0,
    seed: rand(100),
    age: 0,
  };
}

function spawnFlock(view, initial) {
  const leader = spawnCrow(view, initial);
  const size = 1 + ((Math.random() * 3) | 0);
  return [leader, ...Array.from({ length: size }, () => spawnCrow(view, initial, leader))];
}

function flyCrow(c, dt, view) {
  c.age += dt;
  let pushX = 0;
  let pushY = 0;
  let closeness = 0;
  if (view.mouse.active) {
    const dx = c.x - view.mouse.x;
    const dy = c.y - view.mouse.y;
    const dist = Math.hypot(dx, dy) || 1;
    const radius = 220;
    if (dist < radius) {
      closeness = 1 - dist / radius;
      const push = closeness * closeness * 420;
      pushX = (dx / dist) * push;
      pushY = (dy / dist) * push - push * 0.4; // startled crows climb
    }
  }
  c.fear += (closeness - c.fear) * Math.min(1, dt * (closeness > c.fear ? 6 : 0.8));

  const angle = c.heading + 0.18 * wave(c.age * 0.4, c.seed);
  const speed = c.cruise * (1 + c.fear * 1.1);
  const ease = Math.min(1, dt * (0.9 + c.fear * 3));
  c.vx += (Math.cos(angle) * speed + pushX - c.vx) * ease;
  c.vy += (Math.sin(angle) * speed + pushY - c.vy) * ease;
  c.x += c.vx * dt;
  c.y += c.vy * dt;

  if (c.glideLeft > 0) c.glideLeft -= dt;
  else if ((c.nextGlide -= dt) <= 0) {
    c.nextGlide = rand(2, 5);
    if (c.fear < 0.1) c.glideLeft = rand(0.6, 1.6);
  }
  const gliding = c.glideLeft > 0 && c.fear < 0.2 ? 1 : 0;
  c.glide += (gliding - c.glide) * Math.min(1, dt * 3);
  c.phase += (c.beat + c.fear * 6) * (1 - c.glide * 0.92) * dt;
}

// A crow seen from the side: body along the flight direction, two wings sweeping up and down.
function drawCrow(ctx, c) {
  const s = c.size;
  const facing = c.vx >= 0 ? 1 : -1;
  const flap = Math.sin(c.phase) * (1 - c.glide) + 0.15 * c.glide; // 1 = wings up
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.scale(facing, 1);
  ctx.rotate(clamp(Math.atan2(c.vy, Math.abs(c.vx)), -0.5, 0.5));

  const wing = (span, lift, shoulderX) => {
    const tipAngle = -Math.PI / 2 * lift;          // up when lift > 0, down when < 0
    const tipX = shoulderX - span * 0.35;
    const tipY = Math.sin(tipAngle) * span;
    ctx.beginPath();
    ctx.moveTo(shoulderX + s * 0.1, 0);
    ctx.quadraticCurveTo(shoulderX + s * 0.05, tipY * 0.55, tipX, tipY);
    ctx.quadraticCurveTo(shoulderX - s * 0.12, tipY * 0.35, shoulderX - s * 0.16, 0);
    ctx.closePath();
    ctx.fill();
  };

  ctx.fillStyle = '#4a0d14';
  wing(s * 0.62, flap * 0.85 + 0.1, -s * 0.02);    // far wing, a little shorter

  ctx.fillStyle = '#6a1420';
  ctx.beginPath();                                  // body
  ctx.ellipse(0, 0, s * 0.3, s * 0.085, 0, 0, TAU);
  ctx.fill();
  ctx.beginPath();                                  // head and beak
  ctx.arc(s * 0.3, -s * 0.02, s * 0.07, 0, TAU);
  ctx.moveTo(s * 0.35, -s * 0.04);
  ctx.lineTo(s * 0.47, s * 0.0);
  ctx.lineTo(s * 0.35, s * 0.03);
  ctx.fill();
  ctx.beginPath();                                  // fanned tail
  ctx.moveTo(-s * 0.24, -s * 0.03);
  ctx.lineTo(-s * 0.46, -s * 0.1);
  ctx.lineTo(-s * 0.46, s * 0.08);
  ctx.lineTo(-s * 0.24, s * 0.04);
  ctx.fill();

  ctx.fillStyle = '#82192a';
  wing(s * 0.8, flap, 0);                           // near wing
  ctx.restore();
}

// ---------------------------------------------------------------- embers

function spawnEmber(state, view) {
  const x = rand(view.W);
  return {
    x,
    y: state.ruins.ground(x) - rand(0, 40),
    vx: rand(-8, 8),
    vy: -rand(22, 60),
    seed: rand(100),
    age: 0,
    life: rand(3, 7),
    char: pick('..*+o,'),
    color: pick(EMBER_COLORS),
  };
}

// ---------------------------------------------------------------- theme

export const bloodmoon = {
  id: 'bloodmoon',
  label: 'blood moon',
  swatch: '#d4321f',
  // Pixel style shades, dark to light.
  palette: ['#2a0508', '#4a0a0e', '#701016', '#9c1a1c', '#c62a22', '#e5502c', '#ff8a45', '#ffd2a0'],
  dust: { density: 0.008, colors: ['#5a1418', '#7a1d1a', '#3d0d10'], alpha: [0.12, 0.4], twinkle: 0.8, chars: '.:' },

  init(view) {
    const { W, H } = view;
    const r = Math.min(W, H) * 0.15;
    const flocks = clamp(Math.round((W * H) / 450000), 2, 4);
    return {
      moon: {
        x: W * 0.76, y: H * 0.27, r,
        craters: Array.from({ length: 9 }, () => ({ a: rand(TAU), d: rand(0.1, 0.75), r: rand(0.08, 0.22), shade: rand(0.25, 0.5) })),
      },
      mist: Array.from({ length: 5 }, (_, i) => ({
        y: H * (0.16 + i * 0.09) + rand(-20, 20),
        x: rand(W),
        speed: rand(5, 14) * (i % 2 ? 1 : 0.7),
        length: rand(W * 0.35, W * 0.6),
        thickness: rand(14, 30),
        puffs: Array.from({ length: 9 }, () => ({ dx: rand(-0.5, 0.5), dy: rand(-0.6, 0.6), r: rand(0.6, 1.3) })),
      })),
      ruins: buildRuins(view),
      fires: Array.from({ length: clamp(Math.round(W / 320), 3, 7) }, () => ({ x: rand(W), seed: rand(100), size: rand(0.7, 1.3) })),
      crows: Array.from({ length: flocks }, () => spawnFlock(view, true)).flat(),
      embers: [],
      emberDue: 0,
      time: 0,
    };
  },

  update(state, dt, view) {
    state.time += dt;

    for (const band of state.mist) {
      band.x += band.speed * dt;
      if (band.x - band.length > view.W) band.x = -band.length * 0.5;
    }

    for (let i = 0; i < state.crows.length; i++) {
      const c = state.crows[i];
      flyCrow(c, dt, view);
      const gone = c.x < -220 || c.x > view.W + 220 || c.y < -220 || c.y > view.H + 120;
      if (gone && c.age > 1) state.crows[i] = null;
    }
    state.crows = state.crows.filter(Boolean);
    const wanted = clamp(Math.round((view.W * view.H) / 160000), 5, 12);
    if (state.crows.length < wanted - 2) state.crows.push(...spawnFlock(view, false));
    state.crows.sort((a, b) => a.depth - b.depth);

    // embers rise from the fires, sway in the wind and shy away from the cursor
    state.emberDue += dt * 26;
    for (; state.emberDue >= 1; state.emberDue--) {
      if (state.embers.length < MAX_EMBERS) state.embers.push(spawnEmber(state, view));
    }
    const wind = wave(state.time * 0.3, 7) * 14;
    state.embers = state.embers.filter((e) => {
      e.age += dt;
      let push = 0;
      if (view.mouse.active) {
        const dx = e.x - view.mouse.x;
        const dy = e.y - view.mouse.y;
        const dist = Math.hypot(dx, dy) || 1;
        if (dist < 140) {
          push = (1 - dist / 140) * 260;
          e.vx += (dx / dist) * push * dt;
          e.vy += (dy / dist) * push * dt;
        }
      }
      e.vx += (wind + wave(e.age, e.seed) * 22 - e.vx) * Math.min(1, dt * 0.8);
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      return e.age < e.life && e.y > -20;
    });
  },

  draw(state, ctx, view) {
    const { W, H } = view;
    const { moon, ruins } = state;
    const t = state.time;

    // a faint red haze over the sky, strongest around the moon
    const haze = ctx.createRadialGradient(moon.x, moon.y, moon.r * 0.9, moon.x, moon.y, moon.r * 2.4);
    haze.addColorStop(0, `rgba(150, 20, 18, ${0.2 + 0.03 * wave(t * 0.4, 1)})`);
    haze.addColorStop(1, 'rgba(60, 6, 8, 0)');
    ctx.fillStyle = haze;
    ctx.fillRect(moon.x - moon.r * 2.4, moon.y - moon.r * 2.4, moon.r * 4.8, moon.r * 4.8);

    // the moon, darker toward its edge, with shadowed craters
    const face = ctx.createRadialGradient(moon.x - moon.r * 0.3, moon.y - moon.r * 0.3, moon.r * 0.1, moon.x, moon.y, moon.r);
    face.addColorStop(0, '#ffb07a');
    face.addColorStop(0.35, '#f0542e');
    face.addColorStop(0.8, '#b3201b');
    face.addColorStop(1, '#6e0c10');
    ctx.fillStyle = face;
    ctx.beginPath();
    ctx.arc(moon.x, moon.y, moon.r, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#5a0a0e';
    for (const c of moon.craters) {
      ctx.globalAlpha = c.shade;
      ctx.beginPath();
      ctx.arc(moon.x + Math.cos(c.a) * c.d * moon.r, moon.y + Math.sin(c.a) * c.d * moon.r, c.r * moon.r, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // mist drifting across, darkening the moon where it passes
    for (const band of state.mist) {
      for (const p of band.puffs) {
        const x = band.x + p.dx * band.length;
        const y = band.y + p.dy * band.thickness;
        const rx = band.length * 0.16 * p.r;
        const ry = band.thickness * p.r;
        ctx.globalCompositeOperation = 'destination-out';
        ctx.globalAlpha = 0.45;
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    ctx.globalAlpha = 1;

    // crows, far ones first
    for (const c of state.crows) {
      ctx.globalAlpha = clamp(0.55 + c.depth * 0.45, 0, 1);
      drawCrow(ctx, c);
    }
    ctx.globalAlpha = 1;

    // fires glowing beyond the ruins
    const flicker = 0.06 * wave(t * 0.5, 3);
    const horizon = ctx.createLinearGradient(0, H * 0.5, 0, H * 0.9);
    horizon.addColorStop(0, 'rgba(90, 10, 10, 0)');
    horizon.addColorStop(0.35, `rgba(130, 18, 14, ${0.1 + flicker * 0.5})`);
    horizon.addColorStop(0.7, `rgba(200, 40, 22, ${0.38 + flicker})`);
    horizon.addColorStop(1, 'rgba(255, 110, 50, 0.6)');
    ctx.fillStyle = horizon;
    ctx.fillRect(0, H * 0.5, W, H * 0.5);
    for (const f of state.fires) {
      const y = ruins.ground(f.x);
      const r = H * 0.17 * f.size * (0.85 + 0.15 * wave(t * 1.4, f.seed));
      const fire = ctx.createRadialGradient(f.x, y, 0, f.x, y, r);
      fire.addColorStop(0, 'rgba(255, 150, 70, 0.75)');
      fire.addColorStop(0.4, 'rgba(230, 60, 30, 0.35)');
      fire.addColorStop(1, 'rgba(120, 14, 12, 0)');
      ctx.fillStyle = fire;
      ctx.save();                     // taller than wide, like light thrown up into smoke
      ctx.translate(f.x, y);
      ctx.scale(1.2, 1.5);
      ctx.translate(-f.x, -y);
      ctx.fillRect(f.x - r, y - r, r * 2, r * 2);
      ctx.restore();
    }

    // the ruins cut out of the glow as a dark silhouette
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000';
    for (const shape of ruins.shapes) ctx.fill(shape);
    ctx.globalCompositeOperation = 'source-over';
  },

  // embers as loose symbols on top
  trail(state, put) {
    for (const e of state.embers) {
      const fade = 1 - e.age / e.life;
      const flicker = 0.75 + 0.25 * Math.sin(e.age * 13 + e.seed);
      put(e.x, e.y, e.char, e.color, Math.min(1, fade * 1.3) * flicker);
    }
  },
};
