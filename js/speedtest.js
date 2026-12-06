// Built-in internet speed test using Cloudflare's speed test servers (speed.cloudflare.com),
// which allow direct use from any page. Measures ping + jitter at rest, download and upload,
// and keeps pinging during download/upload so lag spikes under load show up in the graph.

const BASE = 'https://speed.cloudflare.com';
const PHASE_MS = 8000;           // download and upload each run this long
const WARMUP_MS = 1000;          // ignored at the start of each phase (connection ramp-up)
const DOWN_STREAMS = 4;
const UP_STREAMS = 3;
const DOWN_CAP = 200e6;          // stop early after this many bytes (limits data use)
const UP_CAP = 100e6;
const DOWN_CHUNK = 25e6;
const UP_CHUNK = 4e6;
const PING_TIMEOUT = 2000;       // a ping slower than this counts as lost

const mbps = (bytes, ms) => (bytes * 8) / (ms / 1000) / 1e6;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const aborted = () => new DOMException('Stopped', 'AbortError');

export function median(list) {
  const v = list.filter((x) => x != null).sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length / 2)] : null;
}

// Measures throughput: total since warm-up (final value) and a live value over the last 1.5 s.
class Meter {
  constructor() { this.t0 = performance.now(); this.bytes = 0; this.samples = []; }
  add(n) {
    this.bytes += n;
    const now = performance.now();
    this.samples.push([now, this.bytes]);
    while (this.samples.length > 2 && now - this.samples[0][0] > 1500) this.samples.shift();
  }
  get elapsed() { return performance.now() - this.t0; }
  live() {
    const s = this.samples;
    if (s.length < 2) return 0;
    const [ta, ba] = s[0], [tb, bb] = s[s.length - 1];
    return tb > ta ? mbps(bb - ba, tb - ta) : 0;
  }
  final() {
    const w = this.warm;
    if (!w) return mbps(this.bytes, Math.max(1, this.elapsed));
    return mbps(this.bytes - w[1], Math.max(1, performance.now() - w[0]));
  }
  markWarm() { if (!this.warm) this.warm = [performance.now(), this.bytes]; }
}

// One ping. Uses the network round-trip time Cloudflare's server measured for the request
// (server-timing "cfL4 … rtt=<µs>"): that's the real network ping, without browser overhead.
// Returns ms, or null if it took longer than PING_TIMEOUT (counted as lost).
export async function pingOnce(signal) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), PING_TIMEOUT);
  const onAbort = () => ctl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const t = performance.now();
    const r = await fetch(`${BASE}/__down?bytes=0&r=${Math.random()}`, { cache: 'no-store', signal: ctl.signal });
    await r.arrayBuffer();
    const rtt = /rtt=(\d+)/.exec(r.headers.get('server-timing') || '');
    return rtt ? Number(rtt[1]) / 1000 : performance.now() - t;
  } catch {
    if (signal?.aborted) throw aborted();
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

// Keeps pinging (one at a time, with a short gap) until stop() is called.
function pinger(phase, st, signal, emit, gap = 250) {
  let running = true;
  const done = (async () => {
    while (running && !signal.aborted) {
      let ms;
      try { ms = await pingOnce(signal); } catch { return; }
      if (!running) return;
      record(st, ms, phase);
      emit();
      await sleep(gap);
    }
  })();
  return async () => { running = false; await done; };
}

function record(st, ms, phase) {
  st.sent++;
  if (ms == null) st.lost++;
  st.samples.push({ ms, phase });
}

async function measureDownload(signal, onLive) {
  const meter = new Meter();
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  signal.addEventListener('abort', stop, { once: true });
  const end = setTimeout(stop, PHASE_MS);
  const tick = setInterval(() => {
    if (meter.elapsed > WARMUP_MS) meter.markWarm();
    onLive(meter.live(), Math.min(1, meter.elapsed / PHASE_MS));
    if (meter.bytes > DOWN_CAP) stop();
  }, 200);

  // each stream keeps downloading until time is up; a dropped connection is retried after
  // a short pause instead of ending the test early. If Cloudflare refuses big requests
  // ("too many requests", 429), the chunk size steps down until it's accepted.
  let chunk = DOWN_CHUNK;
  const stream = async () => {
    while (!ctl.signal.aborted) {
      try {
        const r = await fetch(`${BASE}/__down?bytes=${Math.round(chunk)}&r=${Math.random()}`, { cache: 'no-store', signal: ctl.signal });
        if (!r.ok) {
          await r.body?.cancel();
          if (r.status === 429 && chunk > 1e6) { chunk = Math.max(1e6, chunk / 2.5); continue; }
          await sleep(500);
          continue;
        }
        const reader = r.body.getReader();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          meter.add(value.byteLength);
        }
      } catch {
        if (ctl.signal.aborted) return;
        // In the browser a refused ("too many requests") reply shows up as a plain network
        // error, so any failure also steps the size down before retrying.
        if (chunk > 1e6) { chunk = Math.max(1e6, chunk / 2.5); continue; }
        await sleep(500);
      }
    }
  };
  await Promise.allSettled(Array.from({ length: DOWN_STREAMS }, stream));
  clearTimeout(end); clearInterval(tick);
  signal.removeEventListener('abort', stop);
  if (signal.aborted) throw aborted();
  if (meter.bytes === 0) throw new Error('download');
  return meter.final();
}

function measureUpload(signal, onLive) {
  return new Promise((resolve, reject) => {
    const meter = new Meter();
    const body = new Blob([new Uint8Array(UP_CHUNK)]);
    const xhrs = new Set();
    let finished = false;
    const finish = (wasAborted) => {
      if (finished) return;
      finished = true;
      clearTimeout(end); clearInterval(tick);
      for (const x of xhrs) x.abort();
      if (wasAborted) reject(aborted());
      else if (meter.bytes === 0) reject(new Error('upload'));
      else resolve(meter.final());
    };
    const end = setTimeout(() => finish(false), PHASE_MS);
    const tick = setInterval(() => {
      if (meter.elapsed > WARMUP_MS) meter.markWarm();
      onLive(meter.live(), Math.min(1, meter.elapsed / PHASE_MS));
      if (meter.bytes > UP_CAP) finish(false);
    }, 200);
    signal.addEventListener('abort', () => finish(true), { once: true });

    const send = () => {
      if (finished) return;
      const x = new XMLHttpRequest();
      let last = 0;
      x.upload.onprogress = (e) => { meter.add(e.loaded - last); last = e.loaded; };
      x.onloadend = () => {
        xhrs.delete(x);
        if (x.status === 200) { if (last < UP_CHUNK) meter.add(UP_CHUNK - last); send(); }
        else setTimeout(send, 400); // failed request: don't retry in a tight loop
      };
      x.open('POST', `${BASE}/__up?r=${Math.random()}`);
      xhrs.add(x);
      x.send(body);
    };
    for (let i = 0; i < UP_STREAMS; i++) send();
  });
}

function jitterOf(samples) {
  const v = samples.map((s) => s.ms).filter((x) => x != null);
  let sum = 0;
  for (let i = 1; i < v.length; i++) sum += Math.abs(v[i] - v[i - 1]);
  return v.length > 1 ? sum / (v.length - 1) : null;
}

// Runs the whole test. onUpdate receives a copy of the state after every change.
export async function runSpeedTest({ signal, onUpdate }) {
  const st = {
    phase: 'ping', progress: 0, ping: null, jitter: null, down: null, up: null, downLive: 0, upLive: 0,
    loadedDown: null, loadedUp: null, samples: [], sent: 0, lost: 0,
  };
  const emit = () => onUpdate({ ...st, samples: st.samples.slice() });
  emit();

  // 1. ping at rest
  await pingOnce(signal); // sets up the connection; not counted
  for (let i = 0; i < 12; i++) {
    record(st, await pingOnce(signal), 'idle');
    const idle = st.samples.filter((s) => s.phase === 'idle');
    st.ping = median(idle.map((s) => s.ms));
    st.jitter = jitterOf(idle);
    st.progress = 0.08 * ((i + 1) / 12);
    emit();
  }

  // 2. download, pinging alongside to catch lag under load
  st.phase = 'download'; emit();
  let stopPing = pinger('download', st, signal, emit);
  try {
    st.down = await measureDownload(signal, (live, frac) => { st.downLive = live; st.progress = 0.08 + 0.46 * frac; emit(); });
  } finally { await stopPing(); }
  st.loadedDown = median(st.samples.filter((s) => s.phase === 'download').map((s) => s.ms));

  // 3. upload, same
  st.phase = 'upload'; emit();
  await sleep(150);
  stopPing = pinger('upload', st, signal, emit);
  try {
    st.up = await measureUpload(signal, (live, frac) => { st.upLive = live; st.progress = 0.54 + 0.46 * frac; emit(); });
  } finally { await stopPing(); }
  st.loadedUp = median(st.samples.filter((s) => s.phase === 'upload').map((s) => s.ms));

  st.phase = 'done'; st.progress = 1; emit();
  return st;
}

// Gaming rating from what matters for online games: ping, jitter (stability), extra lag when
// the connection is busy (bufferbloat) and lost pings. The overall rating is the worst part.
export function rateGaming({ ping, jitter, loadedDown, loadedUp, sent, lost }) {
  const grade = (v, good, avg) => (v == null ? 0 : v <= good ? 0 : v <= avg ? 1 : 2);
  const bloat = Math.max(loadedDown ?? 0, loadedUp ?? 0) - (ping ?? 0);
  const loss = sent ? (lost / sent) * 100 : 0;
  const parts = [
    { g: grade(ping, 30, 70), bad: `high ping (${Math.round(ping)} ms)` },
    { g: grade(jitter, 5, 15), bad: `unstable ping (jitter ${Math.round(jitter)} ms)` },
    { g: grade(bloat, 30, 100), bad: `lag spikes when the connection is busy (+${Math.round(bloat)} ms)` },
    { g: grade(loss, 0, 2), bad: `lost pings (${loss.toFixed(1)}%)` },
  ];
  const worst = Math.max(...parts.map((p) => p.g));
  const problems = parts.filter((p) => p.g === worst && worst > 0).map((p) => p.bad);
  const level = ['good', 'average', 'bad'][worst];
  const summary = {
    good: 'Low, steady ping. Great for online games.',
    average: `Playable, but expect some lag: ${problems.join(', ')}.`,
    bad: `Lag likely in online games: ${problems.join(', ')}.`,
  }[level];
  return { level, summary, bloat: Math.max(0, bloat), loss };
}
