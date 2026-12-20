// Skyline Run renderer: a small software 3D pipeline on canvas 2D.
// Chase (or cockpit) camera over a heightfield island, box city, marked runway,
// glowing ring gates, clouds, and a lit instrument panel with tapes + minimap.
import { WORLD, COURSE, BUILDINGS, CLOUDS, terrainHeight, terrainColor, wrapAngle, bearingTo } from './world.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const KT = 1.944, FT = 3.281;

function makeCamera(f, cockpit) {
  const cp = Math.cos(f.pitch), sp = Math.sin(f.pitch);
  const fwd = [Math.sin(f.heading) * cp, sp, -Math.cos(f.heading) * cp];
  let right = [Math.cos(f.heading), 0, Math.sin(f.heading)];
  let up = [
    right[1] * fwd[2] - right[2] * fwd[1],
    right[2] * fwd[0] - right[0] * fwd[2],
    right[0] * fwd[1] - right[1] * fwd[0],
  ];
  // Camera follows part of the bank so the horizon tilts as you turn.
  const bank = cockpit ? f.roll * 0.85 : f.roll * 0.5;
  const cb = Math.cos(bank), sb = Math.sin(bank);
  const r2 = right.map((v, i) => v * cb + up[i] * sb);
  const u2 = up.map((v, i) => v * cb - right[i] * sb);
  right = r2; up = u2;
  const back = cockpit ? 2 : 34, lift = cockpit ? 2.2 : 11;
  const pos = [
    f.x - fwd[0] * back + up[0] * lift,
    f.y - fwd[1] * back + lift,
    f.z - fwd[2] * back + up[2] * lift,
  ];
  return { pos, fwd, right, up, cockpit };
}

function projector(cam, w, h) {
  const focal = h * 0.92;
  const cx = w / 2, cy = h * (cam.cockpit ? 0.46 : 0.44);
  return (x, y, z) => {
    const dx = x - cam.pos[0], dy = y - cam.pos[1], dz = z - cam.pos[2];
    const cz = dx * cam.fwd[0] + dy * cam.fwd[1] + dz * cam.fwd[2];
    if (cz < 4) return null;
    const cxr = dx * cam.right[0] + dy * cam.right[1] + dz * cam.right[2];
    const cyr = dx * cam.up[0] + dy * cam.up[1] + dz * cam.up[2];
    return { x: cx + (cxr / cz) * focal, y: cy - (cyr / cz) * focal, z: cz, s: focal / cz };
  };
}

function poly(ctx, pts, fill) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}
const rgb = (c, m = 1) => `rgb(${clamp(c[0] * m, 0, 255) | 0},${clamp(c[1] * m, 0, 255) | 0},${clamp(c[2] * m, 0, 255) | 0})`;
function fogged(c, dist, m = 1) {
  const t = clamp((dist - 900) / 4200, 0, 0.82);
  return rgb([lerp(c[0] * m, 178, t), lerp(c[1] * m, 205, t), lerp(c[2] * m, 228, t)]);
}

function drawSky(ctx, w, h, cam, f) {
  const horizonY = h * (cam.cockpit ? 0.46 : 0.44) + Math.tan(f.pitch) * h * 0.92;
  const sky = ctx.createLinearGradient(0, 0, 0, Math.max(horizonY, 1));
  sky.addColorStop(0, '#2e6fc4'); sky.addColorStop(0.55, '#6fa8dc'); sky.addColorStop(1, '#cfe6f5');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
  // Sun with a soft halo, fixed in the south-east sky.
  const sunDir = [0.55, 0.62, 0.45];
  const p = projector(cam, w, h)(
    cam.pos[0] + sunDir[0] * 8000, cam.pos[1] + sunDir[1] * 8000, cam.pos[2] + sunDir[2] * 8000);
  if (p) {
    const glow = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, h * 0.34);
    glow.addColorStop(0, 'rgba(255,244,200,0.95)'); glow.addColorStop(0.12, 'rgba(255,230,160,0.55)');
    glow.addColorStop(1, 'rgba(255,230,160,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fff7d6';
    ctx.beginPath(); ctx.arc(p.x, p.y, h * 0.032, 0, Math.PI * 2); ctx.fill();
  }
  // Sea below the horizon; the terrain mesh paints the island over it.
  const sea = ctx.createLinearGradient(0, horizonY, 0, h);
  sea.addColorStop(0, '#7fb2d4'); sea.addColorStop(0.25, '#3d7cae'); sea.addColorStop(1, '#20567f');
  ctx.fillStyle = sea;
  ctx.fillRect(0, Math.max(horizonY, 0), w, h - Math.max(horizonY, 0));
  return horizonY;
}

function drawTerrain(ctx, w, h, cam, project, f) {
  const N = 46, spacing = 115;
  const cx = Math.round(f.x / spacing) * spacing, cz = Math.round(f.z / spacing) * spacing;
  const half = (N * spacing) / 2;
  const heights = new Float32Array((N + 1) * (N + 1));
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    heights[j * (N + 1) + i] = terrainHeight(cx - half + i * spacing, cz - half + j * spacing);
  }
  const quads = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x0 = cx - half + i * spacing, z0 = cz - half + j * spacing;
    const h00 = heights[j * (N + 1) + i], h10 = heights[j * (N + 1) + i + 1];
    const h01 = heights[(j + 1) * (N + 1) + i], h11 = heights[(j + 1) * (N + 1) + i + 1];
    const mx = x0 + spacing / 2, mz = z0 + spacing / 2, mh = (h00 + h10 + h01 + h11) / 4;
    const dist = Math.hypot(mx - cam.pos[0], mz - cam.pos[2]);
    if (dist > 5600) continue;
    if (Math.max(h00,h10,h01,h11) < 0.4) continue; // open sea: gradient shows through
    // Skip quads wholly behind the camera.
    const rel = (mx - cam.pos[0]) * cam.fwd[0] + (mz - cam.pos[2]) * cam.fwd[2];
    if (rel < -spacing * 1.6) continue;
    const slope = Math.max(Math.abs(h10 - h00), Math.abs(h01 - h00)) / spacing;
    quads.push({ x0, z0, h00, h10, h01, h11, mx, mz, mh, dist, slope });
  }
  quads.sort((a, b) => b.dist - a.dist);
  for (const q of quads) {
    const p00 = project(q.x0, Math.max(q.h00, 0.4), q.z0);
    const p10 = project(q.x0 + spacing, Math.max(q.h10, 0.4), q.z0);
    const p01 = project(q.x0, Math.max(q.h01, 0.4), q.z0 + spacing);
    const p11 = project(q.x0 + spacing, Math.max(q.h11, 0.4), q.z0 + spacing);
    if (!p00 || !p10 || !p01 || !p11) continue;
    if (Math.max(p00.x, p10.x, p01.x, p11.x) < -80 || Math.min(p00.x, p10.x, p01.x, p11.x) > w + 80) continue;
    if (Math.max(p00.y, p10.y, p01.y, p11.y) < -80 || Math.min(p00.y, p10.y, p01.y, p11.y) > h + 80) continue;
    const base = terrainColor(q.mx, q.mz, q.mh, q.slope);
    // Cheap sun shading from the east-west height gradient.
    const shade = clamp(1 + ((q.h00 + q.h01) - (q.h10 + q.h11)) / spacing * 0.55, 0.62, 1.22);
    poly(ctx, [p00, p10, p11, p01], fogged(base, q.dist, shade));
  }
}

function drawRunway(ctx, project, f) {
  const rw = WORLD.runway, y = 14.7;
  const x0 = rw.x - rw.width / 2, x1 = rw.x + rw.width / 2;
  const z0 = rw.z - rw.length / 2, z1 = rw.z + rw.length / 2;
  const corner = (x, z, yy = y) => project(x, yy, z);
  const strip = [corner(x0, z0), corner(x1, z0), corner(x1, z1), corner(x0, z1)];
  if (strip.some((p) => !p)) return;
  poly(ctx, strip, '#3c4148');
  // Threshold piano keys + centreline dashes + touchdown marks.
  ctx.fillStyle = '#e8edf2';
  for (const zEdge of [z0 + 14, z1 - 44]) {
    for (let i = 0; i < 6; i++) {
      const bx = x0 + 4 + i * ((rw.width - 8) / 6);
      const pts = [corner(bx, zEdge), corner(bx + 4.4, zEdge), corner(bx + 4.4, zEdge + 30), corner(bx, zEdge + 30)];
      if (pts.every(Boolean)) poly(ctx, pts, '#e8edf2');
    }
  }
  for (let z = z0 + 70; z < z1 - 70; z += 62) {
    const pts = [corner(rw.x - 1.1, z), corner(rw.x + 1.1, z), corner(rw.x + 1.1, z + 34), corner(rw.x - 1.1, z + 34)];
    if (pts.every(Boolean)) poly(ctx, pts, '#f4f7fa');
  }
  // Edge lights and a small tower + hangars beside the strip.
  for (let z = z0; z <= z1; z += 52) {
    for (const x of [x0 - 3, x1 + 3]) {
      const p = corner(x, z, y + 1);
      if (!p) continue;
      ctx.fillStyle = 'rgba(255,214,120,0.9)';
      ctx.beginPath(); ctx.arc(p.x, p.y, clamp(p.s * 0.55, 1, 4), 0, Math.PI * 2); ctx.fill();
    }
  }
  const tower = { x: rw.x + 95, z: rw.z + 60 };
  drawBox(ctx, project, tower.x, 14, tower.z, 16, 16, 44, [196, 200, 206], f);
  const cab = project(tower.x, 62, tower.z);
  if (cab) { ctx.fillStyle = '#9fd4e8'; ctx.fillRect(cab.x - cab.s * 7, cab.y - cab.s * 4, cab.s * 14, cab.s * 7); }
  for (let i = 0; i < 3; i++) {
    drawBox(ctx, project, rw.x - 105, 14, rw.z - 140 + i * 130, 52, 70, 17, [168, 92, 70], f);
  }
}

function drawBox(ctx, project, x, baseY, z, wdt, dep, hgt, color, f) {
  const x0 = x - wdt / 2, x1 = x + wdt / 2, z0 = z - dep / 2, z1 = z + dep / 2, y1 = baseY + hgt;
  const c = {
    a: project(x0, baseY, z0), b: project(x1, baseY, z0), c: project(x1, baseY, z1), d: project(x0, baseY, z1),
    e: project(x0, y1, z0), g: project(x1, y1, z0), i: project(x1, y1, z1), k: project(x0, y1, z1),
  };
  if (Object.values(c).some((p) => !p)) return;
  const dist = Math.hypot(x - f.x, z - f.z);
  const faces = [
    { pts: [c.a, c.b, c.g, c.e], m: 0.78, show: f.z < z0 },
    { pts: [c.b, c.c, c.i, c.g], m: 0.95, show: f.x > x1 },
    { pts: [c.c, c.d, c.k, c.i], m: 0.66, show: f.z > z1 },
    { pts: [c.d, c.a, c.e, c.k], m: 0.86, show: f.x < x0 },
  ];
  for (const face of faces) if (face.show) poly(ctx, face.pts, fogged(color, dist, face.m));
  poly(ctx, [c.e, c.g, c.i, c.k], fogged(color, dist, 1.14));
  return c;
}

function drawCity(ctx, project, f) {
  const sorted = BUILDINGS
    .map((b) => ({ b, d: Math.hypot(b.x - f.x, b.z - f.z) }))
    .filter(({ d }) => d < 4200)
    .sort((a, b) => b.d - a.d);
  for (const { b, d } of sorted) {
    const base = Math.max(terrainHeight(b.x, b.z), 8);
    const tone = b.tone;
    const color = [Math.round(178 * tone), Math.round(172 * tone), Math.round(168 * tone)];
    const c = drawBox(ctx, project, b.x, base, b.z, b.w, b.d, b.h, color, f);
    // Lit windows on nearer towers: a sparse warm grid on the facing side.
    if (c && d < 1500 && b.h > 55) {
      ctx.fillStyle = 'rgba(255,205,110,0.75)';
      const top = Math.min(c.e.y, c.g.y, c.i.y, c.k.y), bot = Math.max(c.a.y, c.b.y, c.c.y, c.d.y);
      const left = Math.min(c.a.x, c.b.x, c.c.x, c.d.x), right = Math.max(c.a.x, c.b.x, c.c.x, c.d.x);
      const rows = Math.min(9, (bot - top) / 9 | 0), cols = Math.min(5, (right - left) / 8 | 0);
      for (let r = 0; r < rows; r++) for (let col = 0; col < cols; col++) {
        if ((r * 7 + col * 13 + (b.lit * 40 | 0)) % 3) continue;
        ctx.fillRect(left + 3 + col * 8, top + 5 + r * 9, 3.4, 4.6);
      }
    }
  }
}

function ringFrame(index) {
  const target = COURSE[index];
  const next = COURSE[index + 1] || { x: WORLD.runway.x, y: 40, z: WORLD.runway.z };
  const prev = COURSE[index - 1] || { x: 0, y: 310, z: 1500 };
  let n = [next.x - prev.x, next.y - prev.y, next.z - prev.z];
  const nl = Math.hypot(...n) || 1; n = n.map((v) => v / nl);
  let u = [n[2], 0, -n[0]];
  const ul = Math.hypot(...u) || 1; u = u.map((v) => v / ul);
  const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  return { target, u, v };
}

function drawRings(ctx, project, f, time) {
  const order = COURSE.map((_, i) => i)
    .sort((a, b) => Math.hypot(COURSE[b].x - f.x, COURSE[b].z - f.z) - Math.hypot(COURSE[a].x - f.x, COURSE[a].z - f.z));
  for (const i of order) {
    const { target, u, v } = ringFrame(i);
    const radius = f.diff.ringRadius;
    const isNext = i === f.ring, done = i < f.ring;
    const pts = [];
    for (let s = 0; s <= 36; s++) {
      const a = (s / 36) * Math.PI * 2, ca = Math.cos(a) * radius, sa = Math.sin(a) * radius;
      pts.push(project(
        target.x + u[0] * ca + v[0] * sa,
        target.y + u[1] * ca + v[1] * sa,
        target.z + u[2] * ca + v[2] * sa));
    }
    if (pts.some((p) => !p)) continue;
    const dist = Math.hypot(target.x - f.x, target.z - f.z);
    const width = clamp(900 / Math.max(dist, 60), 2, 13) * (isNext ? 1.25 : 1);
    ctx.lineJoin = 'round';
    const stroke = (style, wdt) => {
      ctx.beginPath();
      pts.forEach((p, j) => (j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.strokeStyle = style; ctx.lineWidth = wdt; ctx.stroke();
    };
    if (isNext) {
      const pulse = 0.75 + 0.25 * Math.sin(time * 5);
      stroke(`rgba(255,176,32,${0.35 * pulse})`, width * 2.6);
      stroke('#ffb020', width);
      stroke('#fff3d0', width * 0.38);
    } else if (done) {
      stroke('rgba(90,220,140,0.5)', width * 0.8);
    } else {
      stroke('rgba(64,200,220,0.75)', width * 0.85);
      stroke('rgba(220,250,255,0.8)', width * 0.3);
    }
    if (isNext && dist < 2600) {
      const c = project(target.x, target.y + radius + 16, target.z);
      if (c) {
        ctx.font = `700 ${clamp(c.s * 11, 13, 30)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(20,30,45,0.55)';
        const label = `RING ${i + 1}`;
        const tw = ctx.measureText(label).width;
        ctx.fillRect(c.x - tw / 2 - 8, c.y - clamp(c.s * 11, 13, 30), tw + 16, clamp(c.s * 11, 13, 30) * 1.35);
        ctx.fillStyle = '#ffd76a';
        ctx.fillText(label, c.x, c.y);
      }
    }
  }
}

function drawClouds(ctx, project, f, time) {
  const sorted = CLOUDS
    .map((c) => ({ c, d: Math.hypot(c.x - f.x, c.z - f.z) }))
    .filter(({ d }) => d < 6500)
    .sort((a, b) => b.d - a.d);
  for (const { c } of sorted) {
    const drift = (time * 6) % 9000;
    const p = project(c.x + drift * 0.12, c.y, c.z);
    if (!p) continue;
    const r = c.r * p.s;
    if (r < 6) continue;
    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    for (let i = 0; i < c.puffs; i++) {
      const off = (i / (c.puffs - 1) - 0.5) * r * 1.5;
      const rr = r * (0.42 + 0.3 * Math.sin(c.seed + i * 2.1) ** 2);
      ctx.beginPath();
      ctx.ellipse(p.x + off, p.y + Math.sin(c.seed * 3 + i) * r * 0.08, rr, rr * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(190,205,225,0.35)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + r * 0.16, r * 0.95, r * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ---- the aircraft -------------------------------------------------------------
function drawPlane(ctx, w, h, f, time, cockpit) {
  const cx = w / 2;
  const cy = h * (cockpit ? 0.86 : 0.575) + Math.sin(time * 2.1) * 2 - f.pitch * h * 0.05;
  const S = Math.min(w, h) * (cockpit ? 0.62 : 0.335);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-f.roll * (cockpit ? 0.12 : 0.55));
  if (cockpit) {
    // Nose, cowling and a blurred propeller disc ahead of the panel.
    const grad = ctx.createLinearGradient(0, -S * 0.3, 0, S * 0.25);
    grad.addColorStop(0, '#d94f3d'); grad.addColorStop(1, '#8f2b1f');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-S * 0.30, S * 0.28); ctx.quadraticCurveTo(-S * 0.16, -S * 0.22, 0, -S * 0.26);
    ctx.quadraticCurveTo(S * 0.16, -S * 0.22, S * 0.30, S * 0.28);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(30,34,40,0.20)';
    ctx.beginPath(); ctx.ellipse(0, -S * 0.27, S * 0.52, S * 0.50, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(240,244,248,0.35)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(0, -S * 0.27, S * 0.52, S * 0.50, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#22262c';
    ctx.beginPath(); ctx.arc(0, -S * 0.27, S * 0.045, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    return;
  }
  // Wings (slight dihedral), tailplane, fin.
  const wing = (side) => {
    const g = ctx.createLinearGradient(0, -S * 0.1, 0, S * 0.16);
    g.addColorStop(0, '#e85a44'); g.addColorStop(1, '#b23a2a');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(side * S * 0.05, -S * 0.015);
    ctx.lineTo(side * S * 0.98, -S * 0.115);
    ctx.lineTo(side * S * 1.0, -S * 0.045);
    ctx.lineTo(side * S * 0.07, S * 0.105);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f6f1e7';
    ctx.beginPath();
    ctx.moveTo(side * S * 0.78, -S * 0.095); ctx.lineTo(side * S * 0.98, -S * 0.115);
    ctx.lineTo(side * S * 1.0, -S * 0.045); ctx.lineTo(side * S * 0.79, -S * 0.028);
    ctx.closePath(); ctx.fill();
  };
  wing(-1); wing(1);
  ctx.fillStyle = '#c94532';
  ctx.beginPath(); // tailplane
  ctx.moveTo(-S * 0.34, S * 0.30); ctx.lineTo(S * 0.34, S * 0.30);
  ctx.lineTo(S * 0.30, S * 0.37); ctx.lineTo(-S * 0.30, S * 0.37);
  ctx.closePath(); ctx.fill();
  // Fuselage from tail (near camera) to nose.
  const body = ctx.createLinearGradient(-S * 0.14, 0, S * 0.14, 0);
  body.addColorStop(0, '#a93424'); body.addColorStop(0.5, '#e85a44'); body.addColorStop(1, '#a93424');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(0, -S * 0.34);
  ctx.quadraticCurveTo(S * 0.13, -S * 0.30, S * 0.115, -S * 0.05);
  ctx.quadraticCurveTo(S * 0.09, S * 0.22, S * 0.045, S * 0.38);
  ctx.lineTo(-S * 0.045, S * 0.38);
  ctx.quadraticCurveTo(-S * 0.09, S * 0.22, -S * 0.115, -S * 0.05);
  ctx.quadraticCurveTo(-S * 0.13, -S * 0.30, 0, -S * 0.34);
  ctx.fill();
  ctx.fillStyle = '#f6f1e7'; // cheatline
  ctx.fillRect(-S * 0.105, S * 0.10, S * 0.21, S * 0.035);
  // Canopy glass with a sky reflection.
  const glass = ctx.createLinearGradient(0, -S * 0.24, 0, S * 0.02);
  glass.addColorStop(0, '#bfe6f7'); glass.addColorStop(0.6, '#4d84a8'); glass.addColorStop(1, '#2c5878');
  ctx.fillStyle = glass;
  ctx.beginPath();
  ctx.moveTo(0, -S * 0.25);
  ctx.quadraticCurveTo(S * 0.085, -S * 0.22, S * 0.08, -S * 0.06);
  ctx.quadraticCurveTo(S * 0.06, S * 0.03, 0, S * 0.04);
  ctx.quadraticCurveTo(-S * 0.06, S * 0.03, -S * 0.08, -S * 0.06);
  ctx.quadraticCurveTo(-S * 0.085, -S * 0.22, 0, -S * 0.25);
  ctx.fill();
  // Fin with a sun-roundel.
  ctx.fillStyle = '#b23a2a';
  ctx.beginPath();
  ctx.moveTo(-S * 0.018, S * 0.16); ctx.lineTo(S * 0.018, S * 0.16);
  ctx.lineTo(S * 0.055, S * 0.40); ctx.lineTo(-S * 0.055, S * 0.40);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffd76a';
  ctx.beginPath(); ctx.arc(0, S * 0.30, S * 0.032, 0, Math.PI * 2); ctx.fill();
  // Propeller blur at the nose.
  ctx.fillStyle = 'rgba(28,32,38,0.22)';
  ctx.beginPath(); ctx.ellipse(0, -S * 0.345, S * 0.34, S * 0.055, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(245,248,250,0.4)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(0, -S * 0.345, S * 0.34, S * 0.055, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#22262c';
  ctx.beginPath(); ctx.arc(0, -S * 0.345, S * 0.03, 0, Math.PI * 2); ctx.fill();
  // Navigation lights: red port, green starboard, blinking white tail strobe.
  const light = (x, y, color, r) => {
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  };
  light(-S * 0.99, -S * 0.08, '#ff3b30', S * 0.018);
  light(S * 0.99, -S * 0.08, '#2ee66b', S * 0.018);
  if (time % 1.1 < 0.12) light(0, S * 0.40, '#ffffff', S * 0.02);
  ctx.restore();
}

// ---- HUD ----------------------------------------------------------------------
function gauge(ctx, x, y, r, label, valueText, frac, warn) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = '#141a22'; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = warn ? '#ff5147' : '#5b6b7c'; ctx.stroke();
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
  for (let i = 0; i <= 10; i++) {
    const a = a0 + (a1 - a0) * (i / 10);
    ctx.strokeStyle = i % 5 === 0 ? '#dfe9f2' : '#7d8fa3';
    ctx.lineWidth = i % 5 === 0 ? 2.4 : 1.2;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * r * 0.78, y + Math.sin(a) * r * 0.78);
    ctx.lineTo(x + Math.cos(a) * r * 0.92, y + Math.sin(a) * r * 0.92);
    ctx.stroke();
  }
  const na = a0 + (a1 - a0) * clamp(frac, 0, 1);
  ctx.strokeStyle = warn ? '#ff5147' : '#ffb020'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - Math.cos(na) * r * 0.18, y - Math.sin(na) * r * 0.18);
  ctx.lineTo(x + Math.cos(na) * r * 0.8, y + Math.sin(na) * r * 0.8);
  ctx.stroke();
  ctx.fillStyle = '#e8f0f7';
  ctx.beginPath(); ctx.arc(x, y, r * 0.09, 0, Math.PI * 2); ctx.fill();
  ctx.textAlign = 'center';
  ctx.font = `700 ${Math.max(11, r * 0.34)}px system-ui, sans-serif`;
  ctx.fillStyle = warn ? '#ff7a70' : '#ffd76a';
  ctx.fillText(valueText, x, y + r * 0.58);
  ctx.font = `600 ${Math.max(8, r * 0.22)}px system-ui, sans-serif`;
  ctx.fillStyle = '#9fb4c8';
  ctx.fillText(label, x, y - r * 0.42);
}

function drawPanel(ctx, w, h, f) {
  const panelH = clamp(h * 0.185, 96, 168);
  const panelW = Math.min(w * 0.72, 880);
  const x = (w - panelW) / 2, y = h - panelH - 10;
  ctx.fillStyle = 'rgba(16,22,30,0.88)';
  ctx.strokeStyle = 'rgba(140,165,190,0.5)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.roundRect(x, y, panelW, panelH, 16); ctx.fill(); ctx.stroke();
  const r = panelH * 0.36, cy = y + panelH * 0.52;
  const slots = 5, step = panelW / slots;
  const gx = (i) => x + step * (i + 0.5);
  const headingDeg = ((f.heading * 180 / Math.PI) % 360 + 360) % 360;
  gauge(ctx, gx(0), cy, r, 'AIRSPEED KT', `${Math.round(f.speed * KT)}`, f.speed * KT / 200, f.stalled);
  gauge(ctx, gx(1), cy, r, 'ALTITUDE FT', `${Math.round(f.y * FT)}`, f.y * FT / 5000, false);
  // Heading gyro: rotating card with a fixed plane symbol.
  ctx.save();
  ctx.beginPath(); ctx.arc(gx(2), cy, r, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = '#10161f'; ctx.fillRect(gx(2) - r, cy - r, r * 2, r * 2);
  ctx.translate(gx(2), cy); ctx.rotate(-f.heading);
  ctx.fillStyle = '#dfe9f2'; ctx.font = `700 ${r * 0.34}px system-ui, sans-serif`; ctx.textAlign = 'center';
  for (const [deg, txt] of [[0, 'N'], [90, 'E'], [180, 'S'], [270, 'W']]) {
    const a = deg * Math.PI / 180;
    ctx.fillText(txt, Math.sin(a) * r * 0.68, -Math.cos(a) * r * 0.68 + r * 0.12);
  }
  for (let deg = 0; deg < 360; deg += 30) {
    const a = deg * Math.PI / 180;
    ctx.strokeStyle = '#7d8fa3'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(Math.sin(a) * r * 0.86, -Math.cos(a) * r * 0.86);
    ctx.lineTo(Math.sin(a) * r * 0.97, -Math.cos(a) * r * 0.97);
    ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(gx(2), cy, r, 0, Math.PI * 2);
  ctx.lineWidth = 2; ctx.strokeStyle = '#5b6b7c'; ctx.stroke();
  ctx.strokeStyle = '#ffb020'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(gx(2) - r * 0.55, cy + r * 0.18); ctx.lineTo(gx(2) - r * 0.12, cy + r * 0.18);
  ctx.lineTo(gx(2), cy - r * 0.1); ctx.lineTo(gx(2) + r * 0.12, cy + r * 0.18);
  ctx.lineTo(gx(2) + r * 0.55, cy + r * 0.18);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.font = `700 ${Math.max(11, r * 0.34)}px system-ui, sans-serif`;
  ctx.fillStyle = '#ffd76a';
  ctx.fillText(`${String(Math.round(headingDeg)).padStart(3, '0')}°`, gx(2), cy + r * 0.62);
  ctx.font = `600 ${Math.max(8, r * 0.22)}px system-ui, sans-serif`;
  ctx.fillStyle = '#9fb4c8';
  ctx.fillText('HEADING', gx(2), cy - r * 0.62);
  gauge(ctx, gx(3), cy, r, 'VERT FPM', `${Math.round(f.vspeed * FT * 60 / 100) * 100}`,
    0.5 + f.vspeed * FT * 60 / 4000, f.vspeed < -9);
  // Throttle quadrant.
  const tx = gx(4) - r * 0.55, tw = r * 1.1, ty = cy - r * 0.85, th = r * 1.7;
  ctx.fillStyle = '#0d1219';
  ctx.beginPath(); ctx.roundRect(tx, ty, tw, th, 8); ctx.fill();
  ctx.strokeStyle = '#5b6b7c'; ctx.stroke();
  const fillH = th * f.throttle;
  const tg = ctx.createLinearGradient(0, ty + th, 0, ty);
  tg.addColorStop(0, '#2e9e5b'); tg.addColorStop(0.75, '#ffb020'); tg.addColorStop(1, '#ff5147');
  ctx.fillStyle = tg;
  ctx.beginPath(); ctx.roundRect(tx + 4, ty + th - fillH, tw - 8, Math.max(fillH - 3, 2), 5); ctx.fill();
  ctx.textAlign = 'center';
  ctx.font = `700 ${Math.max(11, r * 0.34)}px system-ui, sans-serif`;
  ctx.fillStyle = '#ffd76a';
  ctx.fillText(`${Math.round(f.throttle * 100)}%`, gx(4), cy + r * 0.62);
  ctx.font = `600 ${Math.max(8, r * 0.22)}px system-ui, sans-serif`;
  ctx.fillStyle = '#9fb4c8';
  ctx.fillText('THROTTLE', gx(4), ty - 5);
}

function drawCompassTape(ctx, w, f) {
  const tapeW = Math.min(w * 0.44, 520), x = (w - tapeW) / 2, y = 14, tapeH = 34;
  ctx.fillStyle = 'rgba(16,22,30,0.72)';
  ctx.beginPath(); ctx.roundRect(x, y, tapeW, tapeH, 9); ctx.fill();
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, tapeW, tapeH, 9); ctx.clip();
  const headingDeg = ((f.heading * 180 / Math.PI) % 360 + 360) % 360;
  const pxPerDeg = tapeW / 90;
  ctx.textAlign = 'center';
  for (let deg = Math.floor((headingDeg - 50) / 10) * 10; deg <= headingDeg + 50; deg += 10) {
    const shown = ((deg % 360) + 360) % 360;
    const tx = w / 2 + (deg - headingDeg) * pxPerDeg;
    const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[shown] || `${shown / 10}`;
    ctx.fillStyle = shown % 90 === 0 ? '#ffd76a' : '#c9d8e6';
    ctx.font = `700 ${shown % 90 === 0 ? 17 : 13}px system-ui, sans-serif`;
    ctx.fillText(label, tx, y + 21);
    ctx.fillRect(tx - 1, y + 25, 2, 6);
  }
  ctx.restore();
  ctx.fillStyle = '#ffb020';
  ctx.beginPath();
  ctx.moveTo(w / 2 - 7, y + tapeH + 1); ctx.lineTo(w / 2 + 7, y + tapeH + 1); ctx.lineTo(w / 2, y + tapeH + 10);
  ctx.closePath(); ctx.fill();
  // Next-ring bearing bug on the tape.
  const target = COURSE[f.ring];
  if (target) {
    const { bearing } = bearingTo(f, target.x, target.z);
    const rel = wrapAngle(bearing - f.heading) * 180 / Math.PI;
    if (Math.abs(rel) < 46) {
      const bx = w / 2 + rel * (tapeW / 90);
      ctx.fillStyle = '#2ee6c8';
      ctx.beginPath();
      ctx.moveTo(bx, y + 3); ctx.lineTo(bx - 6, y + 12); ctx.lineTo(bx + 6, y + 12);
      ctx.closePath(); ctx.fill();
    }
  }
}

function drawTapes(ctx, w, h, f) {
  const tape = (x, value, step, fmt, label, warn) => {
    const th = clamp(h * 0.38, 180, 300), ty = h * 0.345;
    ctx.fillStyle = 'rgba(16,22,30,0.66)';
    ctx.beginPath(); ctx.roundRect(x, ty, 74, th, 10); ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.roundRect(x, ty, 74, th, 10); ctx.clip();
    const pxPer = th / (step * 6);
    ctx.textAlign = 'center';
    for (let v = Math.floor((value - step * 3.4) / step) * step; v <= value + step * 3.4; v += step) {
      if (v < 0) continue;
      const yy = ty + th / 2 - (v - value) * pxPer;
      ctx.fillStyle = '#c9d8e6';
      ctx.font = '600 13px system-ui, sans-serif';
      ctx.fillText(fmt(v), x + 37, yy + 4);
      ctx.fillRect(x + 62, yy - 1, 9, 2);
    }
    ctx.restore();
    ctx.fillStyle = warn ? '#ff5147' : '#ffb020';
    ctx.beginPath(); ctx.roundRect(x - 4, ty + th / 2 - 15, 82, 30, 7); ctx.fill();
    ctx.fillStyle = '#141a22';
    ctx.font = '800 17px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(fmt(Math.round(value)), x + 37, ty + th / 2 + 6);
    ctx.fillStyle = '#dfe9f2';
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.fillText(label, x + 37, ty - 8);
  };
  tape(16, f.speed * KT, 20, (v) => `${v}`, 'KT', f.stalled);
  const agl = Math.max(0, f.y - Math.max(terrainHeight(f.x, f.z), 0));
  tape(w - 90, f.y * FT, 500, (v) => `${v}`, `FT · AGL ${Math.round(agl * FT)}`, agl < 60 && !f.onGround);
}

function drawMinimap(ctx, w, h, f) {
  const size = clamp(Math.min(w, h) * 0.21, 128, 190);
  const x = w - size - 16, y = 62;
  ctx.fillStyle = 'rgba(13,26,40,0.78)';
  ctx.beginPath(); ctx.roundRect(x, y, size, size, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(140,165,190,0.55)'; ctx.lineWidth = 1.5; ctx.stroke();
  const scale = size / 8200;
  const map = (wx, wz) => [x + size / 2 + wx * scale, y + size / 2 + wz * scale];
  // Island blob + city + runway.
  ctx.fillStyle = '#3f7d4e';
  ctx.beginPath(); ctx.ellipse(x + size / 2, y + size / 2, 3400 * scale, 3400 * scale, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#8a94a0';
  const [cityX, cityY] = map(WORLD.city.x, WORLD.city.z);
  ctx.beginPath(); ctx.arc(cityX, cityY, WORLD.city.radius * scale, 0, Math.PI * 2); ctx.fill();
  const [rwX, rwY] = map(WORLD.runway.x, WORLD.runway.z);
  ctx.strokeStyle = '#f4f7fa'; ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(rwX, rwY - WORLD.runway.length / 2 * scale);
  ctx.lineTo(rwX, rwY + WORLD.runway.length / 2 * scale);
  ctx.stroke();
  COURSE.forEach((ring, i) => {
    const [rx, ry] = map(ring.x, ring.z);
    ctx.fillStyle = i < f.ring ? '#2ee66b' : i === f.ring ? '#ffb020' : 'rgba(64,200,220,0.85)';
    ctx.beginPath(); ctx.arc(rx, ry, i === f.ring ? 5 : 3.2, 0, Math.PI * 2); ctx.fill();
  });
  const [px, py] = map(f.x, f.z);
  ctx.save();
  ctx.translate(px, py); ctx.rotate(f.heading);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, -8); ctx.lineTo(5.5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5.5, 6);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#dfe9f2'; ctx.font = '700 11px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('N', x + size / 2, y + 14);
}

function drawHud(ctx, w, h, f, time) {
  drawCompassTape(ctx, w, f);
  drawTapes(ctx, w, h, f);
  drawMinimap(ctx, w, h, f);
  drawPanel(ctx, w, h, f);
  // Score block, top-left.
  const mins = Math.max(0, Math.floor(f.timeLeft / 60)), secs = Math.max(0, Math.floor(f.timeLeft % 60));
  ctx.fillStyle = 'rgba(16,22,30,0.72)';
  ctx.beginPath(); ctx.roundRect(16, 14, 212, 86, 12); ctx.fill();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd76a'; ctx.font = '800 26px system-ui, sans-serif';
  ctx.fillText(`${f.score}`, 30, 48);
  ctx.fillStyle = '#9fb4c8'; ctx.font = '700 11px system-ui, sans-serif';
  ctx.fillText('SCORE', 30, 64);
  ctx.fillStyle = f.timeLeft < 30 ? '#ff7a70' : '#e8f0f7';
  ctx.font = '800 22px system-ui, sans-serif';
  ctx.fillText(`${mins}:${String(secs).padStart(2, '0')}`, 118, 48);
  ctx.fillStyle = '#9fb4c8'; ctx.font = '700 11px system-ui, sans-serif';
  ctx.fillText('TIME LEFT', 118, 64);
  ctx.fillStyle = '#e8f0f7'; ctx.font = '700 14px system-ui, sans-serif';
  ctx.fillText(f.ring >= COURSE.length ? 'Rings clear — land!' : `Ring ${f.ring + 1} of ${COURSE.length}`, 30, 90);
  // Next-ring marker with distance, clamped to the screen.
  const target = COURSE[f.ring] || { x: WORLD.runway.x, y: 20, z: WORLD.runway.z };
  const { bearing, distance } = bearingTo(f, target.x, target.z);
  const rel = wrapAngle(bearing - f.heading);
  const mx = clamp(w / 2 + Math.tan(clamp(rel, -1.2, 1.2)) * h * 0.92, 110, w - 110);
  const my = clamp(h * 0.44 - (target.y - f.y) / Math.max(distance, 1) * h * 0.92, 90, h - 230);
  ctx.save();
  ctx.translate(mx, my); ctx.rotate(rel > 0.15 ? Math.PI / 2 : rel < -0.15 ? -Math.PI / 2 : 0);
  ctx.fillStyle = '#ffb020';
  ctx.beginPath();
  ctx.moveTo(0, -13); ctx.lineTo(9, 7); ctx.lineTo(0, 2); ctx.lineTo(-9, 7);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.textAlign = 'center';
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.fillStyle = '#ffd76a';
  ctx.fillText(f.ring >= COURSE.length ? `RUNWAY ${(distance / 1000).toFixed(1)} km` : `${Math.round(distance)} m`,
    mx, my + 30);
  // Flight-path marker + pitch ladder ticks at centre.
  ctx.strokeStyle = 'rgba(120,255,190,0.9)'; ctx.lineWidth = 2.4;
  const fpmY = h * 0.44 - Math.tan(f.pitch) * h * 0.35;
  ctx.beginPath(); ctx.arc(w / 2, fpmY, 11, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(w / 2 - 30, fpmY); ctx.lineTo(w / 2 - 13, fpmY);
  ctx.moveTo(w / 2 + 13, fpmY); ctx.lineTo(w / 2 + 30, fpmY);
  ctx.stroke();
  if (f.stalled && time % 0.7 < 0.45) {
    ctx.fillStyle = 'rgba(180,30,25,0.88)';
    ctx.beginPath(); ctx.roundRect(w / 2 - 105, h * 0.24, 210, 44, 10); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '900 26px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('⚠ STALL', w / 2, h * 0.24 + 31);
  }
  if (f.messageTime > 0 && f.message) {
    ctx.font = '800 24px system-ui, sans-serif';
    const tw = ctx.measureText(f.message).width;
    ctx.fillStyle = 'rgba(16,22,30,0.78)';
    ctx.beginPath(); ctx.roundRect(w / 2 - tw / 2 - 20, h * 0.16, tw + 40, 46, 12); ctx.fill();
    ctx.fillStyle = '#ffd76a'; ctx.textAlign = 'center';
    ctx.fillText(f.message, w / 2, h * 0.16 + 31);
  }
  ctx.fillStyle = 'rgba(230,240,248,0.75)';
  ctx.font = '600 12.5px system-ui, sans-serif'; ctx.textAlign = 'left';
  ctx.fillText('Arrows / WASD — fly', 16, h - 62);
  ctx.fillText('Shift / Ctrl — throttle', 16, h - 40);
  ctx.fillText('C camera · P pause · H help', 16, h - 18);
}

/** Draw one full frame: world, aircraft, and (unless bare) the HUD. */
export function drawScene(ctx, w, h, f, time, opts = {}) {
  const cam = makeCamera(f, !!opts.cockpit);
  const project = projector(cam, w, h);
  drawSky(ctx, w, h, cam, f);
  drawTerrain(ctx, w, h, cam, project, f);
  drawRunway(ctx, project, f);
  drawCity(ctx, project, f);
  drawClouds(ctx, project, f, time);
  drawRings(ctx, project, f, time);
  drawPlane(ctx, w, h, f, time, !!opts.cockpit);
  if (!opts.bare) drawHud(ctx, w, h, f, time);
}
