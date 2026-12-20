// Skyline Run world: a deterministic island (mountains, coast, city, runway),
// the ring course over it, and the flight model that moves the plane through it.
// Coordinates: x east, z south, y up, metres. Heading 0 = north (-z), clockwise.

export const WORLD = {
  islandRadius: 3400,      // terrain fades into the sea beyond this
  seaLevel: 0,
  runway: { x: 0, z: 1150, length: 620, width: 46, heading: 0 }, // strip runs north-south
  city: { x: 520, z: 980, radius: 430 },
  ceiling: 1500,
};

export const DIFFICULTY = {
  calm:   { label: 'Calm morning', wind: 0.6, gust: 0.4, time: 300, ringRadius: 34 },
  breeze: { label: 'Sea breeze',   wind: 2.2, gust: 1.6, time: 270, ringRadius: 30 },
  storm:  { label: 'Storm front',  wind: 4.5, gust: 3.6, time: 240, ringRadius: 27 },
};

// ---- deterministic value noise ---------------------------------------------
function hash2(ix, iz) {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = (h ^ (h >> 13)) | 0;
  h = Math.imul(h, 1274126177);
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}
function smooth(t) { return t * t * (3 - 2 * t); }
function valueNoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  const u = smooth(fx), v = smooth(fz);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z, octaves) {
  let sum = 0, amp = 0.5, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(x * freq, z * freq);
    norm += amp; amp *= 0.5; freq *= 2.1;
  }
  return sum / norm;
}

/** Terrain height in metres at (x, z); negative under the sea. */
export function terrainHeight(x, z) {
  const d = Math.hypot(x, z) / WORLD.islandRadius;
  const island = Math.max(0, 1 - d * d * 1.15);            // radial falloff to the coast
  const ridge = Math.pow(fbm(x / 1500 + 7.3, z / 1500 + 2.9, 4), 1.6);
  const detail = fbm(x / 320 + 1.7, z / 320 + 8.4, 3);
  let h = -26 + island * island * (ridge * 1450 + detail * 150);
  // A broad northern massif so the skyline has a recognisable peak.
  const peak = Math.exp(-(((x + 900) / 900) ** 2 + ((z + 1500) / 800) ** 2));
  h += peak * 540 * island;
  // Flatten the airfield apron and the city plateau so both sit on level ground.
  h = flatten(h, x, z, WORLD.runway.x, WORLD.runway.z, 780, 14);
  h = flatten(h, x, z, WORLD.city.x, WORLD.city.z, 520, 22);
  h = flatten(h, x, z, 0, 1720, 500, 13); // clear final-approach valley south of the strip
  return h;
}
function flatten(h, x, z, cx, cz, radius, level) {
  const d = Math.hypot(x - cx, z - cz);
  if (d >= radius) return h;
  const t = smooth(Math.max(0, Math.min(1, (d / radius - 0.45) / 0.55))); // flat plateau inside, blend at rim
  return level + (h - level) * t;
}

/** Surface colour for a terrain vertex: sea, sand, grass, forest, rock, snow. */
export function terrainColor(x, z, h, slope) {
  if (h < 1.5) return [38, 96, 140];                        // shallow sea bed tint
  if (h < 7) return [222, 199, 148];                        // beach sand
  const forest = fbm(x / 260 + 4.1, z / 260 + 0.6, 3);
  if (h > 395) return [238, 242, 246];                      // snow cap
  if (h > 265 || slope > 0.85) return [128, 118, 108];      // bare rock
  if (forest > 0.56 && h < 260) return [46, 102, 58];       // pine forest
  const dry = fbm(x / 700 + 9.2, z / 700 + 3.3, 2);
  return dry > 0.55 ? [150, 160, 84] : [96, 152, 74];       // meadow / dry grass
}

// ---- city + runway furniture (fixed, seeded) --------------------------------
function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
export const BUILDINGS = (() => {
  const rnd = seeded(20261220);
  const list = [];
  for (let i = 0; i < 150; i++) {
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * WORLD.city.radius;
    const x = WORLD.city.x + Math.cos(a) * r, z = WORLD.city.z + Math.sin(a) * r * 0.82;
    if (Math.abs(x - WORLD.runway.x) < 190) continue;       // keep the approach clear
    const tall = Math.max(0, 1 - r / WORLD.city.radius);
    list.push({
      x, z, w: 26 + rnd() * 34, d: 26 + rnd() * 34,
      h: 18 + rnd() * 40 + tall * tall * 150,
      tone: 0.75 + rnd() * 0.45, lit: rnd(),
    });
  }
  return list;
})();
export const CLOUDS = (() => {
  const rnd = seeded(777001);
  return Array.from({ length: 46 }, () => ({
    x: (rnd() - 0.5) * 9000, z: (rnd() - 0.5) * 9000,
    y: 620 + rnd() * 420, r: 130 + rnd() * 260, puffs: 4 + (rnd() * 4 | 0), seed: rnd() * 10,
  }));
})();

// ---- the ring course ---------------------------------------------------------
// Twelve rings: out over the bay, along the coast, through the city gap, up
// around the peak and back down final approach to the runway.
export const COURSE = [
  { x: 0,     y: 330, z: 420 },
  { x: -420,  y: 450, z: -60 },
  { x: -980,  y: 420, z: -520 },
  { x: -1420, y: 440, z: -1180 },
  { x: -900,  y: 520, z: -1750 },
  { x: -80,   y: 600, z: -1980 },
  { x: 760,   y: 500, z: -1620 },
  { x: 1350,  y: 360, z: -950 },
  { x: 1480,  y: 250, z: -180 },
  { x: 1080,  y: 200, z: 420 },
  { x: 560,   y: 170, z: 760 },
  { x: 120,   y: 120, z: 980 },
];

// ---- flight model -------------------------------------------------------------
export const PLANE = {
  minSpeed: 24,        // m/s, below this the wing stalls
  maxSpeed: 92,
  cruiseThrottle: 0.62,
};

export function newFlight(difficultyKey) {
  const diff = DIFFICULTY[difficultyKey] || DIFFICULTY.breeze;
  return {
    difficulty: difficultyKey, diff,
    x: 0, y: 310, z: 1500,          // airborne on a long final, heading north
    heading: 0, pitch: 0.02, roll: 0,
    speed: 52, throttle: PLANE.cruiseThrottle,
    vspeed: 0, stalled: false, onGround: false,
    ring: 0, score: 0, timeLeft: diff.time, elapsed: 0,
    windPhase: 0, gust: 0, message: '', messageTime: 0,
    finished: false, crashed: false, landed: false, result: '',
    prevRingSide: null,
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Advance the flight one step. input: {pitch:-1..1, roll:-1..1, throttleDelta}
 * Returns an event string ('ring', 'crash', 'landed', 'finished', 'timeout') or ''.
 */
export function stepFlight(f, input, dt) {
  if (f.finished) return '';
  f.elapsed += dt;
  f.timeLeft -= dt;
  if (f.messageTime > 0) f.messageTime -= dt;
  if (f.timeLeft <= 0) { f.finished = true; f.result = 'Out of time — the course wins this round.'; return 'timeout'; }

  f.throttle = clamp(f.throttle + (input.throttleDelta || 0) * dt, 0, 1);
  // Controls: roll banks the plane, bank turns it; pitch trades speed for height.
  const authority = clamp(f.speed / 45, 0.35, 1.15);
  f.roll += ((input.roll * 0.95) - f.roll) * Math.min(1, dt * 3.2);
  f.pitch = clamp(f.pitch + input.pitch * dt * 0.85 * authority, -0.62, 0.55);
  if (!input.pitch) f.pitch += (0.02 - f.pitch) * dt * 0.7;      // gentle self-level
  f.heading = wrapAngle(f.heading + Math.sin(f.roll) * dt * 0.85 * authority);

  // Energy: engine pushes, drag and climbing bleed speed, diving gains it.
  const thrust = f.throttle * 26;
  const drag = 0.0038 * f.speed * f.speed + 2.2;
  f.speed = clamp(f.speed + (thrust - drag - Math.sin(f.pitch) * 22) * dt, f.onGround ? 0 : 8, PLANE.maxSpeed + 18);
  f.stalled = f.speed < PLANE.minSpeed && !f.onGround;
  if (f.stalled) f.pitch = clamp(f.pitch - dt * 0.9, -0.62, 0.55); // nose drops in a stall

  // Wind: steady push plus slow gusts that shove the plane sideways.
  f.windPhase += dt;
  f.gust = Math.sin(f.windPhase * 0.7) * 0.6 + Math.sin(f.windPhase * 1.9 + 1.3) * 0.4;
  const windScale = f.onGround ? 0 : clamp(f.speed / 30, 0, 1);
  const windX = (f.diff.wind + f.gust * f.diff.gust) * windScale;
  const windZ = f.diff.wind * 0.35 * windScale;

  const lift = f.stalled ? 0.35 : 1;
  const vx = Math.sin(f.heading) * Math.cos(f.pitch) * f.speed + windX;
  const vz = -Math.cos(f.heading) * Math.cos(f.pitch) * f.speed + windZ;
  f.vspeed = Math.sin(f.pitch) * f.speed * lift - (f.stalled ? 9 : 0);
  f.x += vx * dt; f.z += vz * dt; f.y += f.vspeed * dt;
  if (f.y > WORLD.ceiling) { f.y = WORLD.ceiling; f.pitch = Math.min(f.pitch, 0); }

  // Ring gate: crossing the ring's plane inside its radius scores.
  let event = '';
  const target = COURSE[f.ring];
  if (target) {
    const next = COURSE[f.ring + 1] || { x: WORLD.runway.x, y: 40, z: WORLD.runway.z };
    const prev = COURSE[f.ring - 1] || { x: 0, y: 310, z: 1500 };
    let nx = next.x - prev.x, ny = next.y - prev.y, nz = next.z - prev.z;
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    const side = (f.x - target.x) * nx + (f.y - target.y) * ny + (f.z - target.z) * nz;
    if (f.prevRingSide !== null && Math.sign(side) !== Math.sign(f.prevRingSide) && Math.abs(side) < 60) {
      const dx = f.x - target.x, dy = f.y - target.y, dz = f.z - target.z;
      const along = dx * nx + dy * ny + dz * nz;
      const radial = Math.hypot(dx - along * nx, dy - along * ny, dz - along * nz);
      if (radial <= f.diff.ringRadius) {
        const centreBonus = Math.round(120 * (1 - radial / f.diff.ringRadius));
        f.score += 300 + centreBonus;
        f.ring += 1; f.prevRingSide = null; event = 'ring';
        f.message = f.ring >= COURSE.length
          ? 'Course clear! Bring her home — land on the runway.'
          : `Ring ${f.ring} of ${COURSE.length}  +${300 + centreBonus}`;
        f.messageTime = 2.6;
      } else if (radial <= f.diff.ringRadius * 2.4) {
        f.message = 'So close — that ring still counts as missed. Loop back!';
        f.messageTime = 2.2; event = 'missed';
      }
    }
    if (event !== 'ring') f.prevRingSide = side;
  }

  // Ground contact: a gentle touchdown on the strip is a landing, else a crash.
  const ground = Math.max(terrainHeight(f.x, f.z), WORLD.seaLevel);
  const rw = WORLD.runway;
  const onStrip = Math.abs(f.x - rw.x) < rw.width / 2 + 6 && Math.abs(f.z - rw.z) < rw.length / 2;
  // Ground-effect settle: floating a few metres over the strip on low power
  // bleeds height until the wheels kiss, instead of sailing past the far end.
  if (onStrip && f.y - ground < 13 && f.throttle < 0.45 && f.speed < 64) {
    f.y -= dt * 2.8 * (1 - Math.max(0, f.y - ground - 2.2) / 11);
  }
  if (f.y <= ground + 2.2) {
    const gentle = f.vspeed > -9.5 && Math.abs(f.roll) < 0.4 && f.speed < 64;
    if (onStrip && gentle && Math.abs(wrapAngle(f.heading)) < 0.5) {
      f.y = ground + 2.2; f.onGround = true; f.pitch *= 0.8;
      f.speed = Math.max(0, f.speed - dt * 14);
      if (f.speed < 4 && !f.landed) {
        f.landed = true; f.finished = true;
        const timeBonus = Math.max(0, Math.round(f.timeLeft)) * 4;
        const ringBonus = f.ring >= COURSE.length ? 1000 : 0;
        f.score += 500 + timeBonus + ringBonus;
        f.result = f.ring >= COURSE.length
          ? `Full course and a clean landing. Time bonus +${timeBonus}, course bonus +1000.`
          : `Landed safely with ${f.ring} of ${COURSE.length} rings. Time bonus +${timeBonus}.`;
        return 'finished';
      }
      return event;
    }
    f.crashed = true; f.finished = true;
    f.result = ground <= WORLD.seaLevel + 0.5
      ? 'Ditched in the bay. The harbour launch fishes you out, soggy but fine.'
      : onStrip
        ? 'Too fast, too steep or too sideways — the strip wins.'
        : 'Into the hillside. Watch the altimeter and the stall warning.';
    return 'crash';
  }
  f.onGround = false;
  return event;
}

/** Bearing (radians, 0=north) and distance from the plane to a point. */
export function bearingTo(f, x, z) {
  return { bearing: Math.atan2(x - f.x, -(z - f.z)), distance: Math.hypot(x - f.x, z - f.z) };
}
