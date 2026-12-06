// Speed test panel.
//
// The "speed test" button opens the full panel and starts a test. Clicking anywhere else
// shrinks it into the button ("speed test | ↓ … ↑ … ms") while the test keeps running;
// clicking the button opens it again, and ✕ closes it and stops everything.
//
// With live ping on (Settings), the full panel keeps pinging once a second after the test
// so the graph keeps moving. It never pings while shrunk or closed.

import { runSpeedTest, rateGaming, median, pingOnce } from './speedtest.js';

const $ = (id) => document.getElementById(id);

const PHASE_LABELS = { ping: 'measuring ping…', download: 'testing download…', upload: 'testing upload…', done: 'done' };
const LINE_COLORS = { idle: '#8ccbff', download: '#5fd38d', upload: '#f0a75a', live: '#c9b8ff' };
const GRAPH_POINTS = 90;
const MAX_SAMPLES = 400;
const LIVE_INTERVAL = 1000;
const LAST_RESULT_KEY = 'lastSpeedTest';

const formatSpeed = (v) => (v == null || !Number.isFinite(v) ? '–' : v >= 100 ? v.toFixed(0) : v.toFixed(1));
const formatMs = (v) => (v == null || !Number.isFinite(v) ? '–' : String(Math.round(v)));

export function setupSpeedTest({ livePing }) {
  const panel = $('speed');
  const button = $('speedBtn');

  let view = 'closed';     // closed | mini | full
  let test = null;         // AbortController of the running test
  let state = null;        // latest state reported by the test
  let samples = [];        // ping samples for the graph
  let live = null;         // AbortController of the live ping loop
  let liveEnabled = livePing();

  // ---------------------------------------------------------------- views

  function setView(next) {
    view = next;
    panel.hidden = view !== 'full';
    button.classList.toggle('has-info', view === 'mini');
    document.body.classList.toggle('speed-open', view === 'full');
    placePanel();
    if (view === 'full') drawGraph();
    if (view === 'full' && canRunLive()) startLive();
    else stopLive();
  }

  // under the button, right-aligned to it
  function placePanel() {
    if (panel.hidden) return;
    const anchor = button.getBoundingClientRect();
    const width = panel.offsetWidth;
    panel.style.top = `${Math.round(anchor.bottom + 10)}px`;
    panel.style.left = `${Math.round(Math.max(12, Math.min(innerWidth - width - 12, anchor.right - width)))}px`;
  }

  // ---------------------------------------------------------------- test

  async function start() {
    test?.abort();
    stopLive();
    const controller = (test = new AbortController());
    samples = [];
    $('spAgain').disabled = true;
    $('spGame').hidden = true;
    render({ phase: 'ping', progress: 0, samples: [] });

    try {
      const result = await runSpeedTest({ signal: controller.signal, onUpdate: (s) => test === controller && render(s) });
      rememberResult(result);
    } catch (error) {
      if (error.name !== 'AbortError' && test === controller) showError(error);
    } finally {
      if (test === controller) {
        test = null;
        $('spAgain').disabled = false;
        if (view === 'full' && canRunLive()) startLive();
      }
    }
  }

  function showError(error) {
    const stage = error.message === 'download' || error.message === 'upload' ? error.message : '';
    $('spPhase').textContent = stage
      ? `the ${stage} test didn't get through. Press run again.`
      : "couldn't reach the test server. Check your connection.";
    panel.dataset.phase = 'error';
    button.dataset.phase = 'error';
  }

  function render(s) {
    state = s;
    samples = s.samples.slice();

    const down = s.phase === 'download' ? s.downLive : s.down;
    const up = s.phase === 'upload' ? s.upLive : s.up;
    $('spDown').textContent = $('spMiniDown').textContent = formatSpeed(down);
    $('spUp').textContent = $('spMiniUp').textContent = formatSpeed(up);
    $('spPing').textContent = $('spMiniPing').textContent = formatMs(s.ping);
    $('spJitter').textContent = formatMs(s.jitter);
    const loaded = Math.max(s.loadedDown ?? -1, s.loadedUp ?? -1);
    $('spLoaded').textContent = loaded < 0 ? '–' : formatMs(loaded);
    $('spLoss').textContent = s.sent ? `${((s.lost / s.sent) * 100).toFixed(s.lost ? 1 : 0)}%` : '–';
    $('spBar').style.width = $('spMiniBar').style.width = `${Math.round((s.progress || 0) * 100)}%`;
    $('spPhase').textContent = PHASE_LABELS[s.phase] || '';
    panel.dataset.phase = s.phase;
    button.dataset.phase = s.phase;

    if (s.phase === 'done') {
      const rating = rateGaming(s);
      $('spGame').hidden = false;
      $('spGame').dataset.level = rating.level;
      $('spGrade').textContent = `gaming: ${rating.level}`;
      $('spGameText').textContent = rating.summary;
    }
    drawGraph();
  }

  function rememberResult(result) {
    try {
      localStorage.setItem(LAST_RESULT_KEY, JSON.stringify({ down: result.down, up: result.up, ping: result.ping }));
    } catch {
      // storage unavailable
    }
    updateButtonTitle();
  }

  function updateButtonTitle() {
    let last = null;
    try {
      last = JSON.parse(localStorage.getItem(LAST_RESULT_KEY) || 'null');
    } catch {
      // storage unavailable
    }
    button.title = last
      ? `Last test: ${formatSpeed(last.down)} Mbps down, ${formatSpeed(last.up)} Mbps up, ${formatMs(last.ping)} ms ping`
      : 'Test your internet speed';
  }

  // ---------------------------------------------------------------- live ping

  const canRunLive = () => liveEnabled && !test && state?.phase === 'done';

  async function startLive() {
    if (live || view !== 'full' || !canRunLive()) return;
    const controller = (live = new AbortController());
    while (live === controller) {
      let ms;
      try {
        ms = await pingOnce(controller.signal);
      } catch {
        return; // stopped
      }
      if (live !== controller) return;
      samples.push({ ms, phase: 'live' });
      if (samples.length > MAX_SAMPLES) samples.splice(0, samples.length - MAX_SAMPLES);
      $('spNote').textContent = ms == null ? 'now: lost' : `now ${Math.round(ms)} ms`;
      drawGraph();
      await new Promise((resolve) => setTimeout(resolve, LIVE_INTERVAL));
    }
  }

  function stopLive() {
    live?.abort();
    live = null;
    $('spNote').textContent = '';
  }

  // ---------------------------------------------------------------- ping graph

  function drawGraph() {
    if (view !== 'full') return;
    const W = 440;
    const H = 70;
    const top = 6;
    const bottom = 4;
    const points = samples.slice(-GRAPH_POINTS);
    if (points.length < 2) {
      $('spGraph').innerHTML = `<svg viewBox="0 0 ${W} ${H}"></svg>`;
      return;
    }

    const values = points.map((p) => p.ms).filter((v) => v != null);
    const max = Math.max(40, ...values) * 1.15;
    const x = (i) => (i / (GRAPH_POINTS - 1)) * W;
    const y = (v) => top + (1 - v / max) * (H - top - bottom);

    let svg = '';
    const step = [10, 20, 25, 50, 100, 200, 250, 500, 1000].find((s) => max / s <= 4) || 1000;
    for (let g = step; g < max; g += step) {
      svg += `<line x1="0" x2="${W}" y1="${y(g)}" y2="${y(g)}" class="g"/><text x="${W - 2}" y="${y(g) - 2}" class="gl">${g} ms</text>`;
    }

    // one line per stage, each starting where the previous one ended
    const typical = median(values) ?? 0;
    let line = [];
    let stage = null;
    let previous = null;
    const flush = () => {
      if (line.length > 1) svg += `<polyline points="${line.join(' ')}" fill="none" stroke="${LINE_COLORS[stage]}" stroke-width="1.6" stroke-linejoin="round"/>`;
    };
    points.forEach((p, i) => {
      if (p.ms == null) {
        svg += `<line x1="${x(i)}" x2="${x(i)}" y1="${top}" y2="${top + 8}" class="lost"/>`;
        return;
      }
      const point = `${x(i).toFixed(1)},${y(p.ms).toFixed(1)}`;
      if (p.phase !== stage) {
        flush();
        line = previous ? [previous] : [];
        stage = p.phase;
      }
      line.push(point);
      previous = point;
      if (p.ms > Math.max(typical * 2, typical + 40)) svg += `<circle cx="${x(i)}" cy="${y(p.ms)}" r="2.4" class="spike"/>`;
    });
    flush();
    $('spGraph').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Ping over time">${svg}</svg>`;
  }

  // ---------------------------------------------------------------- events

  button.addEventListener('click', () => {
    if (view === 'closed') {
      setView('full');
      start();
    } else {
      setView(view === 'full' ? 'mini' : 'full');
    }
  });
  $('spClose').addEventListener('click', () => {
    test?.abort();
    test = null;
    $('spAgain').disabled = false;
    setView('closed');
  });
  $('spAgain').addEventListener('click', start);
  document.addEventListener('mousedown', (e) => {
    if (view === 'full' && !panel.contains(e.target) && !button.contains(e.target)) setView('mini');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && view === 'full') {
      setView('mini');
      e.stopPropagation();
      e.preventDefault();
    }
  }, true);
  addEventListener('resize', placePanel);
  updateButtonTitle();

  return {
    setLive(enabled) {
      liveEnabled = enabled;
      if (enabled && view === 'full') startLive();
      else if (!enabled) stopLive();
    },
    // runs a test quietly with the results shown in the button
    runInBackground() {
      if (test || view !== 'closed') return;
      setView('mini');
      start();
    },
  };
}
