// Skyline Run — main loop, screens, input and the staged screenshot scenes.
// Fly the twelve-ring course over the island, then land back on the runway.
// Keyboard and mouse: arrows/WASD fly, Shift/Ctrl (or R/F) work the throttle,
// the mouse acts as a stick while held, C swaps chase/cockpit camera.
import { COURSE, WORLD, DIFFICULTY, newFlight, stepFlight, wrapAngle, bearingTo } from './world.js';
import { drawScene } from './render.js';
import { FlightAudio } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const status = document.getElementById('status');
const audio = new FlightAudio();

let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
window.addEventListener('resize', resize);
resize();

const game = {
  screen: 'title',           // title | help | flying | paused | over
  difficulty: 'breeze',
  flight: newFlight('breeze'),
  cockpit: false,
  best: Number(localStorage.getItem('skyline-run-best') || 0),
  buttons: [],
  time: 0,
  scenic: true,
};

// ---- input --------------------------------------------------------------------
const keys = new Set();
const mouse = { down: false, x: 0, y: 0, movedAt: -9 };
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  audio.ensure();
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'KeyM') audio.toggleMute();
  if (e.code === 'KeyC' && game.screen === 'flying') game.cockpit = !game.cockpit;
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (game.screen === 'flying') game.screen = 'paused';
    else if (game.screen === 'paused') game.screen = 'flying';
    else if (game.screen === 'help') game.screen = 'title';
  }
  if (e.code === 'KeyH') {
    if (game.screen === 'title' || game.screen === 'flying' || game.screen === 'paused') {
      game.returnTo = game.screen === 'title' ? 'title' : 'paused';
      game.screen = 'help';
    } else if (game.screen === 'help') game.screen = game.returnTo || 'title';
  }
  if (e.code === 'Enter' || e.code === 'Space') {
    if (game.screen === 'title' || game.screen === 'over') startFlight();
    else if (game.screen === 'paused') game.screen = 'flying';
  }
  if (game.screen === 'title') {
    if (e.code === 'Digit1') game.difficulty = 'calm';
    if (e.code === 'Digit2') game.difficulty = 'breeze';
    if (e.code === 'Digit3') game.difficulty = 'storm';
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
canvas.addEventListener('pointerdown', (e) => {
  audio.ensure();
  mouse.down = true; mouse.x = e.clientX; mouse.y = e.clientY; mouse.movedAt = game.time;
  for (const b of game.buttons) {
    if (e.clientX >= b.x && e.clientX <= b.x + b.w && e.clientY >= b.y && e.clientY <= b.y + b.h) {
      audio.click(); b.action(); return;
    }
  }
});
window.addEventListener('pointerup', () => { mouse.down = false; });
canvas.addEventListener('pointermove', (e) => {
  mouse.x = e.clientX; mouse.y = e.clientY; mouse.movedAt = game.time;
});
canvas.addEventListener('wheel', (e) => {
  if (game.screen === 'flying') {
    game.flight.throttle = Math.max(0, Math.min(1, game.flight.throttle - Math.sign(e.deltaY) * 0.06));
  }
}, { passive: true });

function readInput() {
  let pitch = 0, roll = 0, throttleDelta = 0;
  if (keys.has('ArrowUp') || keys.has('KeyW')) pitch += 1;
  if (keys.has('ArrowDown') || keys.has('KeyS')) pitch -= 1;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) roll -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) roll += 1;
  if (keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyR')) throttleDelta += 0.55;
  if (keys.has('ControlLeft') || keys.has('ControlRight') || keys.has('KeyF')) throttleDelta -= 0.55;
  if (mouse.down && game.screen === 'flying') {
    roll += Math.max(-1, Math.min(1, (mouse.x - W / 2) / (W * 0.28)));
    pitch += Math.max(-1, Math.min(1, (H * 0.52 - mouse.y) / (H * 0.30)));
  }
  return {
    pitch: Math.max(-1, Math.min(1, pitch)),
    roll: Math.max(-1, Math.min(1, roll)),
    throttleDelta,
  };
}

// ---- autopilot (title backdrop + screenshot staging) ---------------------------
function autopilotInput(f, target) {
  const { bearing } = bearingTo(f, target.x, target.z);
  const rel = wrapAngle(bearing - f.heading);
  const roll = Math.max(-1, Math.min(1, rel * 1.6));
  const dist = Math.max(60, Math.hypot(target.x - f.x, target.z - f.z));
  const wantPitch = Math.atan2(target.y - f.y, dist);
  const pitch = Math.max(-1, Math.min(1, (wantPitch - f.pitch) * 3.2));
  const wantThrottle = f.speed < 50 ? 0.85 : f.speed > 66 ? 0.35 : 0.6;
  return { pitch, roll, throttleDelta: (wantThrottle - f.throttle) * 2 };
}

function startFlight() {
  game.flight = newFlight(game.difficulty);
  game.screen = 'flying';
  game.scenic = false;
  status.textContent = 'Flight started. Fly through the gold ring.';
}

function onEvent(event) {
  const f = game.flight;
  if (event === 'ring') { audio.ring(); status.textContent = f.message; }
  if (event === 'missed') audio.missed();
  if (event === 'crash') { audio.crash(); finish(); }
  if (event === 'finished') { audio.landed(); finish(); }
  if (event === 'timeout') finish();
}
function finish() {
  game.screen = 'over';
  if (game.flight.score > game.best) {
    game.best = game.flight.score;
    localStorage.setItem('skyline-run-best', String(game.best));
  }
  status.textContent = game.flight.result;
}

// ---- screens ---------------------------------------------------------------------
function panel(x, y, w, h) {
  ctx.fillStyle = 'rgba(13,22,34,0.86)';
  ctx.strokeStyle = 'rgba(150,180,210,0.55)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 20); ctx.fill(); ctx.stroke();
}
function button(x, y, w, h, label, action, primary = false, selected = false) {
  ctx.fillStyle = primary ? '#ffb020' : selected ? 'rgba(255,176,32,0.28)' : 'rgba(40,58,80,0.9)';
  ctx.strokeStyle = selected || primary ? '#ffb020' : 'rgba(150,180,210,0.6)';
  ctx.lineWidth = selected ? 2.5 : 1.5;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 12); ctx.fill(); ctx.stroke();
  ctx.fillStyle = primary ? '#1c1408' : '#e8f0f7';
  ctx.font = `800 ${Math.min(21, h * 0.42)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(label, x + w / 2, y + h / 2 + Math.min(21, h * 0.42) * 0.36);
  game.buttons.push({ x, y, w, h, action });
}

function drawTitle() {
  const pw = Math.min(W * 0.86, 760), ph = Math.min(H * 0.84, 600);
  const x = (W - pw) / 2, y = (H - ph) / 2;
  panel(x, y, pw, ph);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd76a';
  ctx.font = `900 ${Math.min(64, pw * 0.095)}px system-ui, sans-serif`;
  ctx.fillText('SKYLINE RUN', W / 2, y + ph * 0.16);
  ctx.fillStyle = '#c9d8e6';
  ctx.font = `600 ${Math.min(19, pw * 0.027)}px system-ui, sans-serif`;
  ctx.fillText('Twelve glowing rings over the island — then bring her home to the runway.', W / 2, y + ph * 0.225);
  ctx.fillStyle = '#e8f0f7';
  ctx.font = `600 ${Math.min(17.5, pw * 0.025)}px system-ui, sans-serif`;
  const lines = [
    '↑ ↓  or W / S — pitch        ← →  or A / D — bank & turn',
    'Shift / Ctrl (or R / F, mouse wheel) — throttle',
    'Hold the mouse to steer with it · C — cockpit view · P — pause',
    'Mind the stall horn: slow + nose-high = falling. Land slow, flat and straight.',
  ];
  lines.forEach((line, i) => ctx.fillText(line, W / 2, y + ph * (0.32 + i * 0.062)));
  // Difficulty picker.
  const bw = Math.min(200, pw * 0.27), bh = 54, gap = 16;
  const totalW = bw * 3 + gap * 2, bx = W / 2 - totalW / 2, by = y + ph * 0.60;
  Object.entries(DIFFICULTY).forEach(([key, diff], i) => {
    button(bx + i * (bw + gap), by, bw, bh, `${i + 1} · ${diff.label}`,
      () => { game.difficulty = key; }, false, game.difficulty === key);
  });
  ctx.fillStyle = '#9fb4c8';
  ctx.font = '600 14px system-ui, sans-serif';
  const d = DIFFICULTY[game.difficulty];
  ctx.fillText(`Wind ${d.wind} m/s · ${Math.floor(d.time / 60)}:${String(d.time % 60).padStart(2, '0')} on the clock · ring radius ${d.ringRadius} m`,
    W / 2, by + bh + 26);
  button(W / 2 - 150, y + ph * 0.80, 300, 62, '✈  TAKE OFF', startFlight, true);
  if (game.best > 0) {
    ctx.fillStyle = '#ffd76a';
    ctx.font = '700 16px system-ui, sans-serif';
    ctx.fillText(`Best score so far: ${game.best}`, W / 2, y + ph * 0.80 - 16);
  }
}

function drawHelp() {
  const pw = Math.min(W * 0.86, 720), ph = Math.min(H * 0.86, 580);
  const x = (W - pw) / 2, y = (H - ph) / 2;
  panel(x, y, pw, ph);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd76a';
  ctx.font = '900 34px system-ui, sans-serif';
  ctx.fillText('How to fly', x + 44, y + 58);
  ctx.fillStyle = '#e8f0f7';
  ctx.font = '600 17px system-ui, sans-serif';
  const lines = [
    'Goal — thread all 12 rings in order (gold is next), then land',
    'on the runway before the clock runs out. Centre hits score more.',
    '',
    'Pitch: ↑/W climbs, ↓/S descends. Bank with ←/→ or A/D to turn.',
    'Throttle: Shift/Ctrl, R/F or the mouse wheel. Hold the mouse',
    'button and move it like a stick if you prefer.',
    '',
    'Watch airspeed: below about 47 kt the wing stalls, the horn',
    'sounds and the nose drops — push down and add power to recover.',
    'Gusts shove you sideways on the harder settings; crab into them.',
    '',
    'Landing: line up on runway 36, under 110 kt, gentle sink, wings',
    'level. The minimap (top right) shows rings, city and the strip.',
    'C swaps chase/cockpit camera · P pauses · M mutes · H this page.',
  ];
  lines.forEach((line, i) => ctx.fillText(line, x + 44, y + 104 + i * 27));
  button(W / 2 - 110, y + ph - 76, 220, 52, 'Back', () => { game.screen = game.returnTo || 'title'; }, true);
}

function drawOver() {
  const f = game.flight;
  const pw = Math.min(W * 0.86, 680), ph = Math.min(H * 0.8, 500);
  const x = (W - pw) / 2, y = (H - ph) / 2;
  panel(x, y, pw, ph);
  ctx.textAlign = 'center';
  ctx.fillStyle = f.crashed ? '#ff7a70' : '#ffd76a';
  ctx.font = `900 ${Math.min(48, pw * 0.075)}px system-ui, sans-serif`;
  ctx.fillText(f.crashed ? 'DOWN IN ONE PIECE?' : f.landed ? 'HOME SAFE' : 'TIME UP', W / 2, y + 78);
  ctx.fillStyle = '#e8f0f7';
  ctx.font = '600 18px system-ui, sans-serif';
  wrapText(f.result, W / 2, y + 124, pw - 90, 26);
  ctx.font = '800 30px system-ui, sans-serif';
  ctx.fillStyle = '#ffd76a';
  ctx.fillText(`Score ${f.score}`, W / 2, y + ph * 0.52);
  ctx.font = '600 17px system-ui, sans-serif';
  ctx.fillStyle = '#c9d8e6';
  const mins = Math.floor(f.elapsed / 60), secs = Math.floor(f.elapsed % 60);
  ctx.fillText(`Rings ${f.ring} of ${COURSE.length} · flown in ${mins}:${String(secs).padStart(2, '0')} · ${DIFFICULTY[f.difficulty].label}`,
    W / 2, y + ph * 0.52 + 36);
  ctx.fillText(`Best score: ${game.best}`, W / 2, y + ph * 0.52 + 66);
  button(W / 2 - 150, y + ph - 96, 300, 60, '↻  FLY AGAIN', startFlight, true);
  button(W / 2 - 150, y + ph - 96 + 0, 0, 0, '', () => {}); // keeps button list shape stable
  game.buttons.pop();
}

function wrapText(text, cx, y, maxWidth, lineHeight) {
  const words = text.split(' ');
  let line = '', yy = y;
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && line) {
      ctx.fillText(line, cx, yy); line = word; yy += lineHeight;
    } else line = trial;
  }
  if (line) ctx.fillText(line, cx, yy);
}

// ---- screenshot staging (?shot=cover|city|rings|title) ---------------------------
// Each scene flies the real model with the autopilot to a photogenic moment,
// then holds that frame. Same seed-free deterministic world every time.
function stageShot(name) {
  const f = newFlight('breeze');
  game.flight = f;
  const step = 1 / 60;
  const flyToward = (target, seconds, stopWhen) => {
    for (let t = 0; t < seconds; t += step) {
      const ev = stepFlight(f, autopilotInput(f, target()), step);
      if (ev === 'ring') { /* keep going */ }
      if (stopWhen && stopWhen()) break;
      if (f.finished) break;
    }
  };
  if (name === 'title') {
    game.screen = 'title'; game.scenic = true;
    flyToward(() => COURSE[0], 6);
    f.message = ''; f.messageTime = 0;
    return;
  }
  game.screen = 'flying'; game.scenic = false;
  if (name === 'city') {
    // Low pass over the harbour city, runway and ring 12 ahead-left.
    Object.assign(f, { x: 880, y: 165, z: 1420, heading: -0.62, pitch: -0.02, roll: -0.28, speed: 56, ring: 11 });
    flyToward(() => COURSE[11], 3.2);
  } else if (name === 'rings') {
    // Banked around the peak, threading the high rings with snow behind.
    f.ring = 4;
    Object.assign(f, { x: -500, y: 485, z: -1400, heading: -0.83, pitch: 0.05, roll: -0.45, speed: 58 });
    flyToward(() => COURSE[f.ring] || COURSE[4], 1.7);
  } else { // cover: chase view, first gold ring ahead, city + coast in frame
    flyToward(() => COURSE[f.ring] || COURSE[0], 30,
      () => Math.hypot(COURSE[0].x - f.x, COURSE[0].z - f.z) < 330);
    f.roll = 0.18;
  }
  f.message = ''; f.messageTime = 0;
  f.score = Math.max(f.score, f.ring * 380);
  game.frozen = true;
}

// ---- main loop ---------------------------------------------------------------------
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
if (shot) stageShot(shot);

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  game.time += dt;
  game.buttons = [];
  const f = game.flight;

  if (!game.frozen) {
    if (game.screen === 'flying') {
      // Two physics substeps keep ring-gate crossing detection tight.
      for (let i = 0; i < 2; i++) onEvent(stepFlight(f, readInput(), dt / 2));
    } else if (game.screen === 'title') {
      // Scenic autopilot circuit behind the title panel.
      const target = COURSE[f.ring] || { x: WORLD.runway.x, y: 160, z: WORLD.runway.z };
      stepFlight(f, autopilotInput(f, target), dt);
      if (f.finished || f.ring >= COURSE.length) game.flight = newFlight(game.difficulty);
      f.message = ''; f.messageTime = 0; f.timeLeft = f.diff.time;
    }
  }
  audio.update(f, game.screen === 'flying' && !game.frozen);

  drawScene(ctx, W, H, f, game.time, { cockpit: game.cockpit, bare: game.screen === 'title' || game.screen === 'help' });
  if (game.screen === 'title') drawTitle();
  else if (game.screen === 'help') drawHelp();
  else if (game.screen === 'paused') {
    ctx.fillStyle = 'rgba(10,16,26,0.55)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd76a';
    ctx.font = '900 52px system-ui, sans-serif';
    ctx.fillText('PAUSED', W / 2, H * 0.42);
    ctx.fillStyle = '#e8f0f7';
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillText('P or Enter to resume · H for help', W / 2, H * 0.42 + 44);
    button(W / 2 - 130, H * 0.52, 260, 56, 'Resume', () => { game.screen = 'flying'; }, true);
    button(W / 2 - 130, H * 0.52 + 72, 260, 56, 'Restart flight', startFlight);
  } else if (game.screen === 'over') drawOver();
}
requestAnimationFrame(frame);
