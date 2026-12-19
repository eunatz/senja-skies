// Senja Skies — an original sunset flight game.
// Chase view over a procedural archipelago: steer a little propeller plane through golden
// rings, mind your altitude, and land the score before the light runs out.
// Keyboard (arrows / WASD), mouse, and touch. No libraries, no network, all art drawn in code.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
window.addEventListener('resize', resize); resize();

// ---------- deterministic world ----------
function hash(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
function noise1(x) { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return hash(i) * (1 - u) + hash(i + 1) * u; }
function fbm(x) { return noise1(x) * 0.55 + noise1(x * 2.13) * 0.3 + noise1(x * 4.7) * 0.15; }

// Terrain height at world (x lateral, z forward). Islands rise from the sea.
function terrainH(x, z) {
  const ridge = fbm(z * 0.004 + 40);
  const side = Math.max(0, 1 - Math.abs(x) / 900);
  const h = Math.pow(fbm(x * 0.006 + z * 0.0035), 2.2) * 260 * (0.35 + ridge) * side;
  return h - 6;
}

// ---------- state ----------
const S = {
  mode: 'title', // title | play | over
  t: 0, last: 0,
  px: 0, py: 190, pz: 0,        // plane position (x lateral, y altitude, z forward)
  vx: 0, vy: 0, speed: 0, throttle: 0.55,
  bank: 0, pitch: 0, heading: 0,
  score: 0, rings: 0, ringsTotal: 0, streak: 0, best: 0,
  timeLeft: 90, level: 1, shake: 0, flash: 0, msg: '', msgT: 0,
  keys: {}, pointer: null, started: 0,
};
try { S.best = Number(localStorage.getItem('senja-skies-best') || 0) || 0; } catch (e) { /* private mode */ }

let rings = [];
function makeRings(fromZ) {
  rings = [];
  let z = fromZ + 420, x = 0, y = 190;
  for (let i = 0; i < 40; i++) {
    x = Math.max(-420, Math.min(420, x + (hash(i * 7 + fromZ) - 0.5) * 520));
    y = Math.max(90, Math.min(330, y + (hash(i * 13 + 5) - 0.5) * 190));
    rings.push({ x, y, z, r: 62, got: false, missed: false });
    z += 430 + hash(i * 3) * 160;
  }
  S.ringsTotal = rings.length;
}

function reset() {
  S.px = 0; S.py = 190; S.pz = 0; S.vx = 0; S.vy = 0; S.speed = 120; S.throttle = 0.55;
  S.bank = 0; S.pitch = 0; S.heading = 0; S.score = 0; S.rings = 0; S.streak = 0;
  S.timeLeft = 90; S.level = 1; S.shake = 0; S.flash = 0; S.msg = ''; S.started = S.t;
  makeRings(0);
}
reset();

// ---------- audio (all synthesized) ----------
let AC = null, engineOsc = null, engineGain = null;
function audio() {
  if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = AC.createOscillator(); engineOsc.type = 'sawtooth';
    const filt = AC.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 420;
    engineGain = AC.createGain(); engineGain.gain.value = 0;
    engineOsc.connect(filt).connect(engineGain).connect(AC.destination);
    engineOsc.start();
  } catch (e) { AC = null; }
}
function blip(freq, dur, type, vol, slideTo) {
  if (!AC) return;
  const o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime;
  o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(vol || 0.12, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(AC.destination); o.start(t); o.stop(t + dur + 0.02);
}
const sfx = {
  ring: () => { blip(880, 0.18, 'sine', 0.14); setTimeout(() => blip(1318, 0.28, 'sine', 0.12), 70); },
  miss: () => blip(220, 0.3, 'triangle', 0.1, 140),
  crash: () => blip(160, 0.7, 'sawtooth', 0.2, 40),
  warn: () => blip(1180, 0.09, 'square', 0.05),
  start: () => { blip(523, 0.15, 'sine', 0.12); setTimeout(() => blip(784, 0.22, 'sine', 0.12), 110); },
};

// ---------- input ----------
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  S.keys[e.key.toLowerCase()] = true;
  if (e.key === ' ' || e.key === 'Enter') advance();
  if (e.key.toLowerCase() === 'm' && engineGain) engineGain.gain.value = engineGain.gain.value > 0 ? 0 : 0.05;
});
window.addEventListener('keyup', (e) => { S.keys[e.key.toLowerCase()] = false; });
canvas.addEventListener('pointerdown', (e) => { audio(); S.pointer = { x: e.clientX, y: e.clientY }; if (S.mode !== 'play') advance(); });
canvas.addEventListener('pointermove', (e) => { if (S.pointer) { S.pointer.x = e.clientX; S.pointer.y = e.clientY; } });
window.addEventListener('pointerup', () => { S.pointer = null; });

function advance() {
  audio();
  if (S.mode === 'title' || S.mode === 'over') { reset(); S.mode = 'play'; sfx.start(); announce('Flight started. Fly through the golden rings.'); }
}
function announce(text) { statusEl.textContent = text; }

// ---------- particles & clouds ----------
const particles = [];
function puff(x, y, z, color, n, spread) {
  for (let i = 0; i < n; i++) particles.push({
    x, y, z, vx: (Math.random() - 0.5) * spread, vy: (Math.random() - 0.5) * spread,
    vz: (Math.random() - 0.5) * spread, life: 1, color, size: 2 + Math.random() * 4,
  });
}
const clouds = [];
for (let i = 0; i < 46; i++) clouds.push({
  x: (hash(i * 31) - 0.5) * 2600, y: 300 + hash(i * 17) * 260, z: hash(i * 7) * 6000,
  s: 90 + hash(i * 3) * 190, drift: 2 + hash(i) * 5,
});

// ---------- projection ----------
const FOV = 620;
function project(x, y, z) {
  const dz = z - S.pz;
  if (dz < 4) return null;
  const k = FOV / dz;
  return { x: W / 2 + (x - S.px) * k, y: H * 0.52 - (y - S.py) * k, k, dz };
}

// ---------- update ----------
function update(dt) {
  S.t += dt;
  if (S.msgT > 0) S.msgT -= dt;
  if (S.shake > 0) S.shake = Math.max(0, S.shake - dt * 2.2);
  if (S.flash > 0) S.flash = Math.max(0, S.flash - dt * 2.6);
  for (const c of clouds) { c.x += c.drift * dt; if (c.z < S.pz - 300) { c.z += 6000; c.x = S.px + (Math.random() - 0.5) * 2600; } }
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.life -= dt * 0.9;
    if (p.life <= 0) particles.splice(i, 1);
  }
  if (S.mode !== 'play') {
    // Gentle autopilot drift behind the title / game-over screens.
    S.pz += 55 * dt; S.py = 200 + Math.sin(S.t * 0.35) * 26; S.px = Math.sin(S.t * 0.18) * 130;
    S.bank = Math.cos(S.t * 0.18) * 0.24; S.speed = 120;
    if (engineGain) engineGain.gain.value *= 0.96;
    return;
  }

  const k = S.keys;
  let steerX = (k['arrowright'] || k['d'] ? 1 : 0) - (k['arrowleft'] || k['a'] ? 1 : 0);
  let steerY = (k['arrowup'] || k['w'] ? 1 : 0) - (k['arrowdown'] || k['s'] ? 1 : 0);
  if (S.pointer) {
    steerX = Math.max(-1, Math.min(1, (S.pointer.x - W / 2) / (W * 0.28)));
    steerY = Math.max(-1, Math.min(1, (H / 2 - S.pointer.y) / (H * 0.28)));
  }
  if (k['shift']) S.throttle = Math.min(1, S.throttle + dt * 0.7);
  if (k['control']) S.throttle = Math.max(0.15, S.throttle - dt * 0.7);

  const targetSpeed = 85 + S.throttle * 165 + (S.level - 1) * 12;
  S.speed += (targetSpeed - S.speed) * Math.min(1, dt * 1.4);
  S.vx += (steerX * 265 - S.vx) * Math.min(1, dt * 3.2);
  S.vy += (steerY * 185 - S.vy) * Math.min(1, dt * 3.2);
  S.bank += ((-steerX * 0.85) - S.bank) * Math.min(1, dt * 5);
  S.pitch += ((steerY * 0.34) - S.pitch) * Math.min(1, dt * 5);
  S.heading = ((S.heading + steerX * dt * 14) % 360 + 360) % 360;
  S.px = Math.max(-780, Math.min(780, S.px + S.vx * dt));
  S.py += S.vy * dt;
  S.pz += S.speed * dt;
  S.timeLeft -= dt;
  S.level = 1 + Math.floor(S.rings / 6);

  // Exhaust / wingtip trail
  if (Math.random() < 0.75) puff(S.px - 26, S.py - 4, S.pz - 6, 'rgba(255,220,190,', 1, 14);
  if (Math.random() < 0.75) puff(S.px + 26, S.py - 4, S.pz - 6, 'rgba(255,220,190,', 1, 14);

  // Rings
  for (const r of rings) {
    if (r.got || r.missed) continue;
    if (S.pz >= r.z) {
      const d = Math.hypot(S.px - r.x, S.py - r.y);
      if (d < r.r) {
        r.got = true; S.rings++; S.streak++;
        const gained = 100 + S.streak * 25 + Math.round(S.speed / 4);
        S.score += gained; S.timeLeft += 4; S.flash = 0.55;
        S.msg = `+${gained}  ring ${S.rings}` + (S.streak > 2 ? `  streak ×${S.streak}` : ''); S.msgT = 1.6;
        puff(r.x, r.y, r.z, 'rgba(255,205,80,', 42, 130); sfx.ring();
        announce(`Ring ${S.rings}. Score ${S.score}.`);
      } else {
        r.missed = true; S.streak = 0; S.msg = 'missed the ring'; S.msgT = 1.2; sfx.miss();
      }
    }
  }
  if (rings.every((r) => r.got || r.missed)) makeRings(S.pz);

  // Terrain / ceiling
  const ground = terrainH(S.px, S.pz + 30);
  if (S.py < ground + 16 || S.py < 14) return gameOver('You clipped the island.');
  if (S.py > 460) { S.py = 460; S.vy = Math.min(S.vy, 0); }
  if (S.py < ground + 85 && Math.floor(S.t * 2) !== Math.floor((S.t - dt) * 2)) sfx.warn();
  if (S.timeLeft <= 0) return gameOver('The sun set on your flight.');

  if (engineOsc) {
    engineOsc.frequency.value = 62 + S.throttle * 85 + Math.sin(S.t * 31) * 3;
    engineGain.gain.value += ((0.028 + S.throttle * 0.03) - engineGain.gain.value) * dt * 3;
  }
}

function gameOver(reason) {
  S.mode = 'over'; S.shake = 1; sfx.crash();
  puff(S.px, S.py, S.pz + 20, 'rgba(255,150,90,', 60, 170);
  if (S.score > S.best) { S.best = S.score; try { localStorage.setItem('senja-skies-best', String(S.best)); } catch (e) { /* ignore */ } }
  S.msg = reason; announce(`Game over. ${reason} Score ${S.score}, rings ${S.rings}.`);
}

// ---------- drawing ----------
function sky() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#241448'); g.addColorStop(0.38, '#5b2a6e');
  g.addColorStop(0.62, '#c94f6d'); g.addColorStop(0.8, '#f59e5c'); g.addColorStop(1, '#ffd29a');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // Sun low on the horizon, drifting slightly against heading.
  const sx = W / 2 - Math.sin(S.heading * Math.PI / 180) * W * 0.22, sy = H * 0.56;
  const sg = ctx.createRadialGradient(sx, sy, 8, sx, sy, H * 0.42);
  sg.addColorStop(0, 'rgba(255,236,190,0.95)'); sg.addColorStop(0.14, 'rgba(255,190,110,0.55)');
  sg.addColorStop(1, 'rgba(255,160,90,0)');
  ctx.fillStyle = sg; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#fff3d6';
  ctx.beginPath(); ctx.arc(sx, sy, Math.min(W, H) * 0.055, 0, Math.PI * 2); ctx.fill();
  // Early stars up top.
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (let i = 0; i < 90; i++) {
    const x = hash(i * 3.7) * W, y = hash(i * 9.1) * H * 0.34;
    const tw = 0.4 + 0.6 * Math.abs(Math.sin(S.t * 1.4 + i));
    ctx.globalAlpha = tw * (1 - y / (H * 0.4));
    ctx.fillRect(x, y, 1.6, 1.6);
  }
  ctx.globalAlpha = 1;
}

function seaAndTerrain() {
  const horizon = H * 0.52 + (S.py - 190) * 0.14;
  const g = ctx.createLinearGradient(0, horizon, 0, H);
  g.addColorStop(0, '#e8836b'); g.addColorStop(0.25, '#8e4a72'); g.addColorStop(1, '#2c2150');
  ctx.fillStyle = g; ctx.fillRect(0, horizon, W, H - horizon);
  // Sun glitter path on the water.
  ctx.fillStyle = 'rgba(255,214,150,0.30)';
  for (let i = 0; i < 70; i++) {
    const z = S.pz + ((i * 173 + (S.t * 60) % 173) % 2600) + 60;
    const p = project(Math.sin(S.heading * Math.PI / 180) * -140 + (hash(i * 13) - 0.5) * 260, 0, z);
    if (!p) continue;
    const w = Math.max(2, 90 * p.k * (0.4 + hash(i * 7)));
    ctx.globalAlpha = Math.min(0.5, p.k * 1.6);
    ctx.fillRect(p.x - w / 2, p.y, w, Math.max(1, 3 * p.k));
  }
  ctx.globalAlpha = 1;

  // Terrain strips, far to near, shaded by height and distance haze.
  const step = 95, cols = 26, span = 1150;
  for (let zi = 30; zi >= 1; zi--) {
    const z0 = S.pz + zi * step, z1 = z0 + step;
    for (let ci = 0; ci < cols; ci++) {
      const x0 = -span + (2 * span * ci) / cols, x1 = -span + (2 * span * (ci + 1)) / cols;
      const h00 = terrainH(x0, z0), h10 = terrainH(x1, z0), h11 = terrainH(x1, z1), h01 = terrainH(x0, z1);
      const hMax = Math.max(h00, h10, h11, h01);
      if (hMax < 2) continue;
      const a = project(x0, Math.max(h00, 0), z0), b = project(x1, Math.max(h10, 0), z0);
      const c = project(x1, Math.max(h11, 0), z1), d = project(x0, Math.max(h01, 0), z1);
      if (!a || !b || !c || !d) continue;
      const haze = Math.min(1, zi / 30);
      const warm = Math.min(1, hMax / 210);
      const rC = Math.round(52 + warm * 128 + haze * 90);
      const gC = Math.round(38 + warm * 66 + haze * 42);
      const bC = Math.round(74 + warm * 26 + haze * 66);
      ctx.fillStyle = `rgb(${rC},${gC},${bC})`;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y);
      ctx.closePath(); ctx.fill();
      // Lit ridge line on high ground.
      if (hMax > 120 && zi < 16) {
        ctx.strokeStyle = 'rgba(255,205,150,0.35)'; ctx.lineWidth = Math.max(1, a.k * 2);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
  }
}

function drawClouds() {
  const sorted = [...clouds].sort((a, b) => b.z - a.z);
  for (const c of sorted) {
    const p = project(c.x, c.y, c.z);
    if (!p || p.dz > 5200) continue;
    const s = c.s * p.k;
    if (s < 3) continue;
    ctx.fillStyle = 'rgba(255,196,170,0.34)';
    for (let i = 0; i < 5; i++) {
      const ox = (hash(c.z + i) - 0.5) * s * 1.7, oy = (hash(c.z * 2 + i) - 0.5) * s * 0.34;
      ctx.beginPath();
      ctx.ellipse(p.x + ox, p.y + oy, s * (0.55 - i * 0.06), s * 0.2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(120,70,120,0.20)';
    ctx.beginPath(); ctx.ellipse(p.x, p.y + s * 0.16, s * 0.95, s * 0.16, 0, 0, Math.PI * 2); ctx.fill();
  }
}

function drawRings() {
  const sorted = [...rings].sort((a, b) => b.z - a.z);
  let nextMarked = false;
  for (const r of sorted) {
    if (r.got || r.missed) continue;
    const p = project(r.x, r.y, r.z);
    if (!p || p.dz > 4200) continue;
    const rad = r.r * p.k;
    if (rad < 2) continue;
    const isNext = !nextMarked && p.dz > 0; nextMarked = true;
    const pulse = 1 + Math.sin(S.t * 4 + r.z * 0.01) * 0.045;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.strokeStyle = 'rgba(255,170,60,0.28)';
    ctx.lineWidth = Math.max(2, rad * 0.34);
    ctx.beginPath(); ctx.arc(0, 0, rad * pulse, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = isNext ? '#ffe9a8' : '#ffc65c';
    ctx.lineWidth = Math.max(1.5, rad * 0.13);
    ctx.beginPath(); ctx.arc(0, 0, rad * pulse, 0, Math.PI * 2); ctx.stroke();
    // Rotating sparkle beads on the rim.
    ctx.fillStyle = '#fff6da';
    for (let i = 0; i < 8; i++) {
      const a = S.t * 1.8 + (i * Math.PI) / 4;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * rad * pulse, Math.sin(a) * rad * pulse, Math.max(1, rad * 0.045), 0, Math.PI * 2);
      ctx.fill();
    }
    if (isNext && p.dz > 240) {
      ctx.fillStyle = 'rgba(255,240,205,0.92)';
      ctx.font = `600 ${Math.max(12, Math.min(20, rad * 0.4))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(`${Math.round(p.dz)} m`, 0, -rad * pulse - 12);
    }
    ctx.restore();
  }
  // Guide arrow toward the next ring when it is off-centre.
  const next = rings.find((r) => !r.got && !r.missed && r.z > S.pz);
  if (next && S.mode === 'play') {
    const p = project(next.x, next.y, next.z);
    if (p) {
      const dx = p.x - W / 2, dy = p.y - H * 0.52;
      if (Math.hypot(dx, dy) > Math.min(W, H) * 0.3) {
        const a = Math.atan2(dy, dx), R = Math.min(W, H) * 0.3;
        ctx.save();
        ctx.translate(W / 2 + Math.cos(a) * R, H * 0.52 + Math.sin(a) * R);
        ctx.rotate(a);
        ctx.fillStyle = 'rgba(255,220,140,0.9)';
        ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-10, -9); ctx.lineTo(-5, 0); ctx.lineTo(-10, 9);
        ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    }
  }
}

function drawParticles() {
  for (const p of particles) {
    const q = project(p.x, p.y, p.z);
    if (!q) continue;
    ctx.fillStyle = p.color + Math.max(0, p.life * 0.75) + ')';
    ctx.beginPath(); ctx.arc(q.x, q.y, Math.max(0.7, p.size * q.k * 2.2), 0, Math.PI * 2); ctx.fill();
  }
}

function drawPlane() {
  const bob = Math.sin(S.t * 2.1) * 4;
  const cx = W / 2 + S.vx * 0.16, cy = H * 0.66 + bob - S.vy * 0.1;
  const s = Math.min(W, H) / 720;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(S.bank * 0.72);
  ctx.scale(s, s * (1 - Math.abs(S.pitch) * 0.24));
  // Shadow-side wing, then lit wing.
  const wing = (dir, fill) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(dir * 14, 6); ctx.lineTo(dir * 168, -16 - Math.abs(S.bank) * dir * 10);
    ctx.lineTo(dir * 178, 2); ctx.lineTo(dir * 30, 26); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,214,150,0.85)';
    ctx.beginPath();
    ctx.moveTo(dir * 150, -13); ctx.lineTo(dir * 168, -16); ctx.lineTo(dir * 178, 2); ctx.lineTo(dir * 158, 4);
    ctx.closePath(); ctx.fill();
  };
  wing(-1, '#7c3f63'); wing(1, '#9c4a6e');
  // Tail.
  ctx.fillStyle = '#8a4468';
  ctx.beginPath(); ctx.moveTo(-52, 44); ctx.lineTo(52, 44); ctx.lineTo(38, 60); ctx.lineTo(-38, 60); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#a34f72';
  ctx.beginPath(); ctx.moveTo(-7, 18); ctx.lineTo(0, -34); ctx.lineTo(9, 20); ctx.closePath(); ctx.fill();
  // Fuselage.
  const fg = ctx.createLinearGradient(-30, 0, 30, 0);
  fg.addColorStop(0, '#5e2f52'); fg.addColorStop(0.45, '#c25e74'); fg.addColorStop(0.62, '#f2a56b'); fg.addColorStop(1, '#7c3f63');
  ctx.fillStyle = fg;
  ctx.beginPath();
  ctx.moveTo(0, -58);
  ctx.bezierCurveTo(26, -46, 30, -6, 24, 34);
  ctx.bezierCurveTo(18, 62, 8, 76, 0, 78);
  ctx.bezierCurveTo(-8, 76, -18, 62, -24, 34);
  ctx.bezierCurveTo(-30, -6, -26, -46, 0, -58);
  ctx.fill();
  // Canopy glass with sunset glint.
  const cg = ctx.createLinearGradient(-14, -40, 14, 6);
  cg.addColorStop(0, '#ffe3b0'); cg.addColorStop(0.5, '#7fb6c9'); cg.addColorStop(1, '#2c4a6e');
  ctx.fillStyle = cg;
  ctx.beginPath(); ctx.ellipse(0, -18, 15, 27, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath(); ctx.ellipse(-5, -30, 4.5, 10, -0.4, 0, Math.PI * 2); ctx.fill();
  // Propeller blur at the nose.
  ctx.fillStyle = 'rgba(255,240,220,0.20)';
  ctx.beginPath(); ctx.ellipse(0, -62, 46, 9, Math.sin(S.t * 46) * 0.12, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#3a2140';
  ctx.beginPath(); ctx.arc(0, -60, 6, 0, Math.PI * 2); ctx.fill();
  // Wingtip lights.
  const blink = Math.sin(S.t * 6) > 0;
  ctx.fillStyle = blink ? '#ff5a5a' : '#8a2f3a';
  ctx.beginPath(); ctx.arc(-174, -6, 5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = blink ? '#57ffa8' : '#2f7a52';
  ctx.beginPath(); ctx.arc(174, -6, 5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function gauge(x, y, label, value, frac, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(24,14,44,0.55)';
  ctx.beginPath(); ctx.arc(0, 0, 44, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,220,180,0.5)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.strokeStyle = color; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(0, 0, 36, Math.PI * 0.75, Math.PI * 0.75 + Math.PI * 1.5 * Math.max(0, Math.min(1, frac))); ctx.stroke();
  ctx.fillStyle = '#fff2dc'; ctx.textAlign = 'center';
  ctx.font = '700 19px system-ui, sans-serif'; ctx.fillText(value, 0, 4);
  ctx.font = '600 10px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,226,190,0.85)';
  ctx.fillText(label, 0, 20);
  ctx.restore();
}

function hud() {
  if (S.mode === 'title') return;
  const pad = 18;
  // Score block.
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(24,14,44,0.45)';
  roundRect(pad, pad, 218, 86, 14); ctx.fill();
  ctx.fillStyle = '#ffe9c4'; ctx.font = '600 12px system-ui, sans-serif';
  ctx.fillText('SCORE', pad + 16, pad + 24);
  ctx.font = '800 34px system-ui, sans-serif'; ctx.fillStyle = '#ffffff';
  ctx.fillText(String(S.score), pad + 16, pad + 60);
  ctx.font = '600 13px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,226,190,0.9)';
  ctx.fillText(`rings ${S.rings} · level ${S.level}` + (S.streak > 1 ? ` · streak ×${S.streak}` : ''), pad + 118, pad + 60);
  // Timer bar.
  const tw = Math.min(340, W * 0.34), tx = W / 2 - tw / 2;
  ctx.fillStyle = 'rgba(24,14,44,0.45)'; roundRect(tx, pad, tw, 30, 15); ctx.fill();
  const frac = Math.max(0, Math.min(1, S.timeLeft / 90));
  ctx.fillStyle = S.timeLeft < 12 ? '#ff6b6b' : '#ffc65c';
  roundRect(tx + 4, pad + 4, (tw - 8) * frac, 22, 11); ctx.fill();
  ctx.fillStyle = '#2c1836'; ctx.textAlign = 'center'; ctx.font = '800 15px system-ui, sans-serif';
  ctx.fillText(`${Math.ceil(Math.max(0, S.timeLeft))}s of light`, W / 2, pad + 21);
  // Compass tape.
  const cw = 300, cx0 = W / 2 - cw / 2, cy0 = pad + 44;
  ctx.fillStyle = 'rgba(24,14,44,0.45)'; roundRect(cx0, cy0, cw, 34, 10); ctx.fill();
  ctx.font = '700 13px system-ui, sans-serif';
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let d = -60; d <= 60; d += 15) {
    const hd = ((Math.round((S.heading + d) / 15) * 15) % 360 + 360) % 360;
    const x = W / 2 + (hd - S.heading + (hd - S.heading > 180 ? -360 : hd - S.heading < -180 ? 360 : 0)) * (cw / 130);
    if (x < cx0 + 14 || x > cx0 + cw - 14) continue;
    ctx.fillStyle = names[hd] ? '#ffe9a8' : 'rgba(255,226,190,0.65)';
    ctx.fillText(names[hd] || String(hd), x, cy0 + 22);
  }
  ctx.fillStyle = '#ff8f6b';
  ctx.beginPath(); ctx.moveTo(W / 2 - 6, cy0 + 2); ctx.lineTo(W / 2 + 6, cy0 + 2); ctx.lineTo(W / 2, cy0 + 11); ctx.closePath(); ctx.fill();
  // Gauges: altitude, speed, throttle.
  gauge(W - 64, H - 64, 'ALT m', String(Math.max(0, Math.round(S.py))), S.py / 460, '#7fd4c1');
  gauge(W - 164, H - 64, 'SPEED', String(Math.round(S.speed * 1.94)), S.speed / 290, '#ffc65c');
  gauge(64, H - 64, 'THROTTLE', `${Math.round(S.throttle * 100)}%`, S.throttle, '#ff8f6b');
  // Artificial horizon mini.
  ctx.save();
  ctx.translate(164, H - 64);
  ctx.beginPath(); ctx.arc(0, 0, 44, 0, Math.PI * 2); ctx.clip();
  ctx.rotate(S.bank * 0.8);
  ctx.fillStyle = '#7fb6c9'; ctx.fillRect(-60, -60 + S.pitch * 60, 120, 60);
  ctx.fillStyle = '#8a5a44'; ctx.fillRect(-60, S.pitch * 60, 120, 60);
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,220,180,0.6)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(164, H - 64, 44, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = '#ffe9a8'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(164 - 22, H - 64); ctx.lineTo(164 - 7, H - 64); ctx.moveTo(164 + 7, H - 64); ctx.lineTo(164 + 22, H - 64); ctx.stroke();
  // Low-altitude warning.
  const ground = terrainH(S.px, S.pz + 30);
  if (S.mode === 'play' && S.py < ground + 85) {
    ctx.fillStyle = Math.sin(S.t * 9) > 0 ? '#ff5a5a' : 'rgba(255,90,90,0.35)';
    ctx.font = '800 21px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('⚠ PULL UP', W / 2, H * 0.3);
  }
  if (S.msgT > 0 && S.mode === 'play') {
    ctx.globalAlpha = Math.min(1, S.msgT);
    ctx.fillStyle = '#fff3da'; ctx.font = '800 27px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(S.msg, W / 2, H * 0.24);
    ctx.globalAlpha = 1;
  }
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function titleScreen() {
  ctx.fillStyle = 'rgba(20,10,40,0.34)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  const titleSize = Math.min(92, W * 0.11);
  ctx.font = `800 ${titleSize}px Georgia, 'Times New Roman', serif`;
  const tg = ctx.createLinearGradient(0, H * 0.16, 0, H * 0.16 + titleSize);
  tg.addColorStop(0, '#fff6da'); tg.addColorStop(1, '#ffb26b');
  ctx.fillStyle = tg;
  ctx.fillText('Senja Skies', W / 2, H * 0.24);
  ctx.font = '600 19px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,238,214,0.95)';
  ctx.fillText('Fly the last light through the golden rings', W / 2, H * 0.24 + 40);
  ctx.font = '500 16px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,226,190,0.88)';
  const lines = [
    'Steer with arrow keys / WASD, mouse, or touch',
    'Shift / Ctrl for throttle · each ring adds 4 seconds of light',
    'Mind the islands — the altimeter is not decoration',
  ];
  lines.forEach((l, i) => ctx.fillText(l, W / 2, H * 0.24 + 84 + i * 27));
  const pulse = 0.72 + Math.sin(S.t * 3.2) * 0.28;
  ctx.globalAlpha = pulse;
  ctx.font = '800 24px system-ui, sans-serif'; ctx.fillStyle = '#ffe9a8';
  ctx.fillText('Press SPACE or tap to take off', W / 2, H * 0.86);
  ctx.globalAlpha = 1;
  if (S.best > 0) {
    ctx.font = '600 15px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,226,190,0.8)';
    ctx.fillText(`best score ${S.best}`, W / 2, H * 0.86 + 34);
  }
}

function overScreen() {
  ctx.fillStyle = 'rgba(20,10,40,0.42)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.font = `800 ${Math.min(64, W * 0.08)}px Georgia, serif`; ctx.fillStyle = '#ffe9c4';
  ctx.fillText('Flight over', W / 2, H * 0.3);
  ctx.font = '600 20px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,238,214,0.95)';
  ctx.fillText(S.msg, W / 2, H * 0.3 + 42);
  ctx.font = '800 44px system-ui, sans-serif'; ctx.fillStyle = '#ffffff';
  ctx.fillText(String(S.score), W / 2, H * 0.3 + 108);
  ctx.font = '600 17px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,226,190,0.9)';
  ctx.fillText(`rings ${S.rings} · level ${S.level} · best ${S.best}`, W / 2, H * 0.3 + 142);
  const pulse = 0.72 + Math.sin(S.t * 3.2) * 0.28;
  ctx.globalAlpha = pulse;
  ctx.font = '800 23px system-ui, sans-serif'; ctx.fillStyle = '#ffe9a8';
  ctx.fillText('Press SPACE or tap to fly again', W / 2, H * 0.84);
  ctx.globalAlpha = 1;
}

function draw() {
  ctx.save();
  if (S.shake > 0) ctx.translate((Math.random() - 0.5) * S.shake * 22, (Math.random() - 0.5) * S.shake * 22);
  sky();
  seaAndTerrain();
  drawClouds();
  drawRings();
  drawParticles();
  drawPlane();
  ctx.restore();
  if (S.flash > 0) { ctx.fillStyle = `rgba(255,214,130,${S.flash * 0.24})`; ctx.fillRect(0, 0, W, H); }
  // Vignette.
  const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.max(W, H) * 0.78);
  vg.addColorStop(0, 'rgba(10,4,26,0)'); vg.addColorStop(1, 'rgba(10,4,26,0.42)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  hud();
  if (S.mode === 'title') titleScreen();
  if (S.mode === 'over') overScreen();
}

function frame(ts) {
  const dt = Math.min(0.05, S.last ? (ts - S.last) / 1000 : 0.016);
  S.last = ts;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Screenshot helper for the maker: ?shot=title|play|over poses the game deterministically.
const shot = new URLSearchParams(location.search).get('shot');
if (shot) {
  S.t = 12.5;
  if (shot === 'play') {
    reset(); S.mode = 'play'; S.score = 1450; S.rings = 7; S.streak = 4; S.level = 2;
    S.timeLeft = 63; S.pz = 1500; S.px = 40; S.py = 215; S.speed = 205; S.bank = -0.3;
    S.msg = '+275  ring 7  streak ×4'; S.msgT = 1.4;
    for (const r of rings) if (r.z < S.pz) r.got = true;
  } else if (shot === 'over') {
    reset(); S.mode = 'over'; S.score = 2875; S.rings = 13; S.level = 3; S.best = Math.max(S.best, 2875);
    S.msg = 'The sun set on your flight.'; S.pz = 4200;
  }
  draw();
}
