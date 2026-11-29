// Gravity Yard — a 2D physics sandbox (matter.js, no network, no build step).
// Build towers, bridges and machines from crates, planks, balls and wheels,
// then knock them down with the cannon, a quake, or a change of gravity.
(function () {
  'use strict';
  var M = window.Matter;
  var Engine = M.Engine, Bodies = M.Bodies, Body = M.Body;
  var Composite = M.Composite, Constraint = M.Constraint, Query = M.Query;

  var W = 1280, H = 720, GROUND_Y = 680;
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var params = new URLSearchParams(window.location.search);
  var shotName = params.get('shot');
  var seed = parseInt(params.get('seed') || '1', 10) || 1;

  // --- deterministic random (seeded, so screenshots reproduce) ---
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var rng = mulberry32(seed);

  // --- engine / world ---
  var engine = Engine.create({ enableSleeping: false });
  engine.gravity.y = 1;
  var world = engine.world;

  var statics = [];
  function addStatic(body) { body.isStatic = true; Composite.add(world, body); statics.push(body); return body; }

  // ground, walls, platforms
  addStatic(Bodies.rectangle(W / 2, GROUND_Y + 20, W + 80, 40, { label: 'ground', friction: 0.9 }));
  addStatic(Bodies.rectangle(-20, H / 2, 40, H * 2, { label: 'wall' }));
  addStatic(Bodies.rectangle(W + 20, H / 2, 40, H * 2, { label: 'wall' }));
  var platL = addStatic(Bodies.rectangle(180, 560, 260, 18, { label: 'platform', friction: 0.8 }));
  var platR = addStatic(Bodies.rectangle(1100, 470, 260, 18, { label: 'platform', friction: 0.8 }));
  var perch = { x: 1100, y: 440 }; // target crate sits here

  var dynamic = [];   // player-placed parts (and demo parts)
  var target = null;   // the red target crate
  var cannonBall = null;

  // --- state ---
  var state = {
    tool: 'block',
    gravity: 1, wind: 0,
    paused: false, started: false,
    score: 0, parts: 0, targets: 0,
    bestTower: 0, shake: 0,
    muted: false,
  };
  var mouse = { x: W / 2, y: 300, down: false };
  var drag = null; // { body, dx, dy }
  var lastFire = 0;
  var cannon = { x: 70, y: GROUND_Y - 26, angle: -0.5 };

  // --- tiny synth (WebAudio, created on first gesture) ---
  var audio = null;
  function blip(freq, dur, vol, type) {
    if (state.muted) return;
    try {
      if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      var o = audio.createOscillator(), g = audio.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(vol || 0.04, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + (dur || 0.08));
      o.connect(g); g.connect(audio.destination);
      o.start(); o.stop(audio.currentTime + (dur || 0.08));
    } catch (e) { /* audio is decoration; never break the game */ }
  }

  // --- spawning ---
  function kindOf(body) { return body.plugin && body.plugin.kind; }
  function spawnBlock(x, y, angle) {
    var b = Bodies.rectangle(x, y, 56, 56, { angle: angle || 0, friction: 0.6, restitution: 0.1, density: 0.0012 });
    b.plugin = { kind: 'block' }; Composite.add(world, b); dynamic.push(b); return b;
  }
  function spawnBeam(x, y, angle) {
    var b = Bodies.rectangle(x, y, 150, 18, { angle: (angle === undefined ? (rng() - 0.5) * 0.3 : angle), friction: 0.7, restitution: 0.05, density: 0.0009 });
    b.plugin = { kind: 'beam' }; Composite.add(world, b); dynamic.push(b); return b;
  }
  function spawnBall(x, y) {
    var b = Bodies.circle(x, y, 22, { friction: 0.3, frictionAir: 0.002, restitution: 0.55, density: 0.002 });
    b.plugin = { kind: 'ball' }; Composite.add(world, b); dynamic.push(b); return b;
  }
  function spawnWheel(x, y) {
    var b = Bodies.circle(x, y, 30, { friction: 0.9, frictionAir: 0.004, restitution: 0.25, density: 0.0016 });
    b.plugin = { kind: 'wheel' }; Composite.add(world, b); dynamic.push(b); return b;
  }
  function spawnTarget(x, y) {
    if (target) Composite.remove(world, target);
    target = Bodies.rectangle(x, y, 52, 52, { friction: 0.5, restitution: 0.1, density: 0.001 });
    target.plugin = { kind: 'target' }; Composite.add(world, target); return target;
  }
  function spawnCannonBall(x, y, vx, vy) {
    var b = Bodies.circle(x, y, 16, { friction: 0.2, frictionAir: 0.001, restitution: 0.4, density: 0.004, label: 'cannonball' });
    b.plugin = { kind: 'cannonball' };
    Body.setVelocity(b, { x: vx, y: vy });
    Composite.add(world, b); dynamic.push(b); return b;
  }
  function removeBody(b) {
    Composite.remove(world, b);
    var i = dynamic.indexOf(b); if (i >= 0) dynamic.splice(i, 1);
    if (b === target) target = null;
  }
  function clearDynamic() {
    dynamic.slice().forEach(function (b) { Composite.remove(world, b); });
    dynamic.length = 0;
    if (target) { Composite.remove(world, target); target = null; }
    if (cannonBall) { cannonBall = null; }
  }

  // --- cannon ---
  function muzzle() {
    return { x: cannon.x + Math.cos(cannon.angle) * 52, y: cannon.y + Math.sin(cannon.angle) * 52 };
  }
  function fireCannon(tx, ty) {
    var now = performance.now();
    if (now - lastFire < 320) return;
    lastFire = now;
    var m = muzzle();
    var dx = tx - m.x, dy = ty - m.y;
    var len = Math.max(1, Math.hypot(dx, dy));
    var speed = 26;
    spawnCannonBall(m.x, m.y, (dx / len) * speed, (dy / len) * speed);
    state.shake = 6;
    blip(140, 0.15, 0.06, 'square');
    toast('BOOM!');
  }

  function quake() {
    dynamic.forEach(function (b) {
      Body.setVelocity(b, { x: (rng() - 0.5) * 16, y: -6 - rng() * 10 });
      Body.setAngularVelocity(b, (rng() - 0.5) * 0.5);
    });
    if (target) Body.setVelocity(target, { x: (rng() - 0.5) * 10, y: -8 });
    state.shake = 14;
    blip(70, 0.3, 0.07, 'sawtooth');
    toast('🌋 QUAKE!');
  }

  function demoTower() {
    clearDynamic();
    var x = 640, y = GROUND_Y - 28;
    for (var row = 0; row < 6; row++) {
      var n = row % 2 === 0 ? 3 : 2;
      for (var i = 0; i < n; i++) {
        var bx = x + (i - (n - 1) / 2) * 58 + (row % 2 ? 0 : 0);
        spawnBlock(bx, y - row * 57, 0);
      }
      if (row === 2) spawnBeam(x, y - row * 57 - 40, 0);
    }
    spawnBeam(x, y - 6 * 57 - 8, 0);
    // wrecking ball on a rope, swinging in from the left
    var pivot = { x: 640, y: 90 };
    var ball = Bodies.circle(430, 300, 34, { friction: 0.2, restitution: 0.3, density: 0.004 });
    ball.plugin = { kind: 'wreck' };
    Composite.add(world, ball); dynamic.push(ball);
    Composite.add(world, Constraint.create({ pointA: pivot, bodyB: ball, length: 260, stiffness: 1 }));
    Body.setVelocity(ball, { x: 14, y: 0 });
    state.score += 0;
    toast('Demo tower built — fire the cannon!');
    blip(520, 0.1, 0.05, 'triangle');
  }

  // --- toast ---
  var toastEl = document.getElementById('toast');
  var toastTimer = 0;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.style.display = 'block';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.style.display = 'none'; }, 1400);
  }

  // --- input: place / erase / drag ---
  function canvasPos(e) {
    var r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function bodyAt(p) {
    var found = Query.point(Composite.allBodies(world), p);
    for (var i = found.length - 1; i >= 0; i--) {
      var b = found[i];
      if (b.isStatic) continue;
      return b;
    }
    return null;
  }

  canvas.addEventListener('pointerdown', function (e) {
    var p = canvasPos(e);
    mouse.x = p.x; mouse.y = p.y; mouse.down = true;
    startAudio();
    if (state.tool === 'cannon') { fireCannon(p.x, p.y); return; }
    if (state.tool === 'erase') {
      var victim = bodyAt(p);
      if (victim) { removeBody(victim); blip(220, 0.06, 0.04, 'square'); }
      return;
    }
    // try to grab a part first; empty space places a new part
    var grabbed = bodyAt(p);
    if (grabbed && grabbed !== target) {
      drag = { body: grabbed, dx: grabbed.position.x - p.x, dy: grabbed.position.y - p.y };
      Body.setVelocity(grabbed, { x: 0, y: 0 });
      Body.setAngularVelocity(grabbed, 0);
      return;
    }
    if (grabbed === target) {
      drag = { body: grabbed, dx: grabbed.position.x - p.x, dy: grabbed.position.y - p.y };
      return;
    }
    var placed = null;
    if (state.tool === 'block') placed = spawnBlock(p.x, p.y, 0);
    else if (state.tool === 'beam') placed = spawnBeam(p.x, p.y);
    else if (state.tool === 'ball') placed = spawnBall(p.x, p.y);
    else if (state.tool === 'wheel') placed = spawnWheel(p.x, p.y);
    if (placed) {
      state.parts++;
      state.score += 1;
      blip(440 + Math.random() * 120, 0.05, 0.035, 'triangle');
    }
  });
  canvas.addEventListener('pointermove', function (e) {
    var p = canvasPos(e);
    mouse.x = p.x; mouse.y = p.y;
    cannon.angle = Math.atan2(p.y - cannon.y, p.x - cannon.x);
    if (cannon.angle > 0.35) cannon.angle = 0.35;
    if (cannon.angle < -1.45) cannon.angle = -1.45;
  });
  window.addEventListener('pointerup', function () { mouse.down = false; drag = null; });
  function startAudio() { try { blip(660, 0.03, 0.015, 'sine'); } catch (e) {} }

  // --- toolbar wiring ---
  var toolButtons = Array.prototype.slice.call(document.querySelectorAll('#tools .tool'));
  function setTool(t) {
    state.tool = t;
    toolButtons.forEach(function (b) { b.classList.toggle('active', b.dataset.tool === t); });
  }
  toolButtons.forEach(function (b) {
    b.addEventListener('click', function () { setTool(b.dataset.tool); blip(500, 0.04, 0.03, 'sine'); });
  });
  var gravityInput = document.getElementById('gravity');
  var gravityVal = document.getElementById('gravityVal');
  gravityInput.addEventListener('input', function () {
    state.gravity = gravityInput.value / 100;
    engine.gravity.y = state.gravity;
    gravityVal.textContent = state.gravity.toFixed(1) + '×';
  });
  var windInput = document.getElementById('wind');
  var windVal = document.getElementById('windVal');
  windInput.addEventListener('input', function () {
    state.wind = windInput.value / 100;
    windVal.textContent = (state.wind > 0 ? '+' : '') + state.wind.toFixed(1);
  });
  document.getElementById('btnDemo').addEventListener('click', demoTower);
  document.getElementById('btnQuake').addEventListener('click', quake);
  document.getElementById('btnClear').addEventListener('click', function () {
    clearDynamic(); spawnTarget(perch.x, perch.y); toast('Yard cleared'); blip(300, 0.08, 0.04, 'sine');
  });
  var pauseBtn = document.getElementById('btnPause');
  function togglePause() {
    state.paused = !state.paused;
    pauseBtn.textContent = state.paused ? '▶ Resume' : '⏸ Pause';
  }
  pauseBtn.addEventListener('click', togglePause);

  window.addEventListener('keydown', function (e) {
    if (e.repeat) return;
    var k = e.key.toLowerCase();
    if (k === '1') setTool('block');
    else if (k === '2') setTool('beam');
    else if (k === '3') setTool('ball');
    else if (k === '4') setTool('wheel');
    else if (k === '5') setTool('cannon');
    else if (k === '6') setTool('erase');
    else if (k === ' ') { e.preventDefault(); fireCannon(mouse.x, mouse.y); }
    else if (k === 'g') { state.gravity = state.gravity === 1 ? 2 : 1; engine.gravity.y = state.gravity; gravityInput.value = state.gravity * 100; gravityVal.textContent = state.gravity.toFixed(1) + '×'; toast('Gravity ' + state.gravity.toFixed(1) + '×'); }
    else if (k === 'q') quake();
    else if (k === 'p') togglePause();
    else if (k === 'c') { clearDynamic(); spawnTarget(perch.x, perch.y); }
  });

  // --- title overlay ---
  var titleEl = document.getElementById('title');
  function startGame() {
    if (state.started) return;
    state.started = true;
    titleEl.style.display = 'none';
  }
  titleEl.addEventListener('click', startGame);

  // --- HUD ---
  var hudScore = document.getElementById('hudScore');
  var hudParts = document.getElementById('hudParts');
  var hudTower = document.getElementById('hudTower');
  var hudTargets = document.getElementById('hudTargets');
  var hudTumble = document.getElementById('hudTumble');
  function updateHUD(tumbling) {
    hudScore.textContent = state.score;
    hudParts.textContent = dynamic.length;
    hudTower.textContent = state.bestTower.toFixed(1) + ' m';
    hudTargets.textContent = state.targets;
    hudTumble.textContent = tumbling;
  }

  // --- simulation step ---
  var targetGoneAt = 0;
  function step(dt) {
    if (state.paused) return;
    // wind: gentle horizontal push on everything dynamic
    if (state.wind !== 0) {
      var f = state.wind * 0.00003;
      dynamic.forEach(function (b) { Body.applyForce(b, b.position, { x: f * b.mass, y: 0 }); });
      if (target) Body.applyForce(target, target.position, { x: f * target.mass, y: 0 });
    }
    // drag: pull the grabbed part toward the pointer
    if (drag) {
      var tx = mouse.x + drag.dx, ty = mouse.y + drag.dy;
      var b = drag.body;
      Body.setPosition(b, { x: tx, y: ty });
      Body.setVelocity(b, { x: 0, y: 0 });
      Body.setAngularVelocity(b, 0);
    }
    Engine.update(engine, dt);
    // tower height: highest top edge among stackable parts
    var top = GROUND_Y;
    dynamic.forEach(function (b) {
      var k = kindOf(b);
      if (k === 'block' || k === 'beam') {
        var t = b.bounds.min.y;
        if (t < top) top = t;
      }
    });
    var h = (GROUND_Y - top) / 56;
    if (h > state.bestTower) state.bestTower = h;
    // target crate knocked off its perch?
    if (target && !targetGoneAt) {
      if (target.position.y > 520 || target.position.x < 950 || target.position.x > 1260) {
        targetGoneAt = performance.now();
        state.targets++;
        state.score += 50;
        toast('🎯 TARGET DOWN! +50');
        blip(880, 0.2, 0.06, 'triangle');
        setTimeout(function () { blip(660, 0.1, 0.05, 'triangle'); }, 160);
      }
    }
    if (targetGoneAt && performance.now() - targetGoneAt > 1500) {
      spawnTarget(perch.x, perch.y);
      targetGoneAt = 0;
    }
    // clean up parts that fell out of the world
    dynamic.slice().forEach(function (b) {
      if (b.position.y > H + 120 || b.position.x < -120 || b.position.x > W + 120) removeBody(b);
    });
    if (state.shake > 0) state.shake = Math.max(0, state.shake - 0.6);
  }

  function tumblingCount() {
    var n = 0;
    dynamic.forEach(function (b) { if (b.speed > 7) n++; });
    return n;
  }

  // --- rendering ---
  var clouds = [];
  for (var ci = 0; ci < 5; ci++) clouds.push({ x: rng() * W, y: 40 + rng() * 110, s: 0.6 + rng() * 0.9, v: 0.08 + rng() * 0.15 });

  function drawBody(b) {
    var k = kindOf(b);
    var p = b.position;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(b.angle);
    if (k === 'block') {
      ctx.fillStyle = '#c68b4a'; ctx.strokeStyle = '#7a4a1d'; ctx.lineWidth = 3;
      ctx.fillRect(-28, -28, 56, 56); ctx.strokeRect(-28, -28, 56, 56);
      ctx.beginPath(); ctx.moveTo(-28, -28); ctx.lineTo(28, 28); ctx.moveTo(28, -28); ctx.lineTo(-28, 28);
      ctx.strokeStyle = 'rgba(122,74,29,.55)'; ctx.lineWidth = 2; ctx.stroke();
    } else if (k === 'beam') {
      ctx.fillStyle = '#b5773a'; ctx.strokeStyle = '#7a4a1d'; ctx.lineWidth = 3;
      ctx.fillRect(-75, -9, 150, 18); ctx.strokeRect(-75, -9, 150, 18);
      ctx.beginPath(); ctx.moveTo(-70, 0); ctx.lineTo(70, 0);
      ctx.strokeStyle = 'rgba(122,74,29,.5)'; ctx.lineWidth = 1.5; ctx.stroke();
    } else if (k === 'ball') {
      var g = ctx.createRadialGradient(-7, -8, 4, 0, 0, 24);
      g.addColorStop(0, '#eef4f6'); g.addColorStop(0.5, '#9fb2bd'); g.addColorStop(1, '#546e7a');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 22, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#37474f'; ctx.lineWidth = 2; ctx.stroke();
    } else if (k === 'wheel') {
      ctx.fillStyle = '#263238'; ctx.beginPath(); ctx.arc(0, 0, 30, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#90a4ae'; ctx.beginPath(); ctx.arc(0, 0, 13, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#eceff1'; ctx.lineWidth = 3;
      for (var s = 0; s < 3; s++) {
        var a = (s * Math.PI * 2) / 3;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * 26, Math.sin(a) * 26); ctx.stroke();
      }
    } else if (k === 'target') {
      ctx.fillStyle = '#d32f2f'; ctx.strokeStyle = '#7f0000'; ctx.lineWidth = 3;
      ctx.fillRect(-26, -26, 52, 52); ctx.strokeRect(-26, -26, 52, 52);
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      var cx = 0, cy = -2, R = 15, r = 6;
      for (var i = 0; i < 10; i++) {
        var rr = i % 2 === 0 ? R : r, aa = (i * Math.PI) / 5 - Math.PI / 2;
        ctx[i === 0 ? 'moveTo' : 'lineTo'](cx + rr * Math.cos(aa), cy + rr * Math.sin(aa));
      }
      ctx.closePath(); ctx.fill();
    } else if (k === 'wreck') {
      var gg = ctx.createRadialGradient(-10, -10, 4, 0, 0, 36);
      gg.addColorStop(0, '#666'); gg.addColorStop(1, '#111');
      ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(0, 0, 34, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#000'; ctx.lineWidth = 3; ctx.stroke();
    } else if (k === 'cannonball') {
      ctx.fillStyle = '#37474f'; ctx.beginPath(); ctx.arc(0, 0, 16, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#78909c'; ctx.beginPath(); ctx.arc(-4, -5, 5, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = '#90a4ae';
      ctx.beginPath();
      b.vertices.forEach(function (v, i) { ctx[i === 0 ? 'moveTo' : 'lineTo'](v.x - p.x, v.y - p.y); });
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  function render(t) {
    ctx.save();
    if (state.shake > 0) ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
    // sky
    var sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#79b8e8'); sky.addColorStop(0.7, '#bfe3f7'); sky.addColorStop(1, '#e8f6fd');
    ctx.fillStyle = sky; ctx.fillRect(-20, -20, W + 40, H + 40);
    // sun
    ctx.fillStyle = '#ffdf4d'; ctx.beginPath(); ctx.arc(1150, 90, 42, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,223,77,.5)'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(1150, 90, 56, 0, Math.PI * 2); ctx.stroke();
    // clouds
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    clouds.forEach(function (c) {
      var x = ((c.x + t * 0.01 * c.v) % (W + 200)) - 100;
      ctx.beginPath();
      ctx.ellipse(x, c.y, 52 * c.s, 18 * c.s, 0, 0, Math.PI * 2);
      ctx.ellipse(x + 34 * c.s, c.y + 6, 38 * c.s, 14 * c.s, 0, 0, Math.PI * 2);
      ctx.ellipse(x - 36 * c.s, c.y + 7, 34 * c.s, 13 * c.s, 0, 0, Math.PI * 2);
      ctx.fill();
    });
    // hills
    ctx.fillStyle = '#8fbf7f';
    ctx.beginPath(); ctx.moveTo(0, GROUND_Y);
    for (var hx = 0; hx <= W; hx += 20) ctx.lineTo(hx, GROUND_Y - 46 - Math.sin(hx / 260) * 26);
    ctx.lineTo(W, GROUND_Y); ctx.closePath(); ctx.fill();
    // platforms
    ctx.fillStyle = '#a9743f'; ctx.strokeStyle = '#6d4423'; ctx.lineWidth = 3;
    ctx.fillRect(50, 560, 260, 18); ctx.strokeRect(50, 560, 260, 18);
    ctx.fillRect(970, 470, 260, 18); ctx.strokeRect(970, 470, 260, 18);
    ctx.fillRect(70, 578, 12, 102); ctx.fillRect(278, 578, 12, 102);
    ctx.fillRect(990, 488, 12, 192); ctx.fillRect(1198, 488, 12, 192);
    // perch flag
    ctx.strokeStyle = '#37474f'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(1215, 470); ctx.lineTo(1215, 420); ctx.stroke();
    ctx.fillStyle = '#e53935';
    ctx.beginPath(); ctx.moveTo(1215, 420); ctx.lineTo(1252, 430); ctx.lineTo(1215, 442); ctx.closePath(); ctx.fill();
    // ground
    ctx.fillStyle = '#8a5a2b'; ctx.fillRect(-20, GROUND_Y, W + 40, H - GROUND_Y);
    ctx.fillStyle = '#5da24a'; ctx.fillRect(-20, GROUND_Y, W + 40, 12);
    ctx.fillStyle = 'rgba(0,0,0,.15)';
    for (var gx = 20; gx < W; gx += 90) { ctx.fillRect(gx, GROUND_Y + 22, 26, 5); ctx.fillRect(gx + 40, GROUND_Y + 32, 18, 4); }
    // wrecking-ball rope (world-anchored constraints) / axle pins (body-anchored)
    Composite.allConstraints(world).forEach(function (c) {
      if (!c.bodyB) return;
      // pointA is an offset from bodyA's position when bodyA exists,
      // otherwise it is already a world point (the wrecking-ball pivot).
      var ax = c.bodyA ? c.bodyA.position.x + c.pointA.x : c.pointA.x;
      var ay = c.bodyA ? c.bodyA.position.y + c.pointA.y : c.pointA.y;
      ctx.strokeStyle = '#4e342e'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(c.bodyB.position.x, c.bodyB.position.y); ctx.stroke();
      ctx.fillStyle = '#4e342e'; ctx.beginPath(); ctx.arc(ax, ay, 6, 0, Math.PI * 2); ctx.fill();
    });
    // bodies
    Composite.allBodies(world).forEach(function (b) {
      if (b.isStatic || b.label === 'ground' || b.label === 'wall' || b.label === 'platform') return;
      drawBody(b);
    });
    // cannon
    ctx.save();
    ctx.translate(cannon.x, cannon.y);
    ctx.fillStyle = '#37474f';
    ctx.beginPath(); ctx.arc(0, 0, 26, 0, Math.PI * 2); ctx.fill();
    ctx.rotate(cannon.angle);
    ctx.fillStyle = '#546e7a'; ctx.fillRect(0, -11, 52, 22);
    ctx.fillStyle = '#b08d3e'; ctx.fillRect(46, -14, 10, 28);
    ctx.restore();
    // aim line when cannon tool is active
    if (state.tool === 'cannon' && state.started) {
      var m = muzzle();
      ctx.strokeStyle = 'rgba(255,210,63,.8)'; ctx.lineWidth = 2; ctx.setLineDash([8, 8]);
      ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(mouse.x, mouse.y); ctx.stroke();
      ctx.setLineDash([]);
    }
    // drag line
    if (drag) {
      ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(drag.body.position.x, drag.body.position.y); ctx.lineTo(mouse.x, mouse.y); ctx.stroke();
    }
    ctx.restore();
  }

  // --- main loop ---
  var last = performance.now();
  var hudTimer = 0;
  function frame(now) {
    var dt = Math.min(33, now - last);
    last = now;
    step(dt);
    render(now);
    if (now - hudTimer > 200) { hudTimer = now; updateHUD(tumblingCount()); }
    requestAnimationFrame(frame);
  }

  // --- API for the screenshot scenes (shots.js) ---
  window.GravityYard = {
    engine: engine, world: world,
    spawnBlock: spawnBlock, spawnBeam: spawnBeam, spawnBall: spawnBall,
    spawnWheel: spawnWheel, spawnTarget: spawnTarget, spawnCannonBall: spawnCannonBall,
    clearDynamic: clearDynamic, demoTower: demoTower, fireCannon: fireCannon, quake: quake,
    setGravity: function (g) { state.gravity = g; engine.gravity.y = g; },
    hideTitle: function () { titleEl.style.display = 'none'; state.started = true; },
    step: function (n) { for (var i = 0; i < n; i++) step(1000 / 60); },
    render: function () { render(performance.now()); updateHUD(tumblingCount()); },
    toast: toast,
    perch: perch, groundY: GROUND_Y,
  };

  // --- boot ---
  spawnTarget(perch.x, perch.y);
  if (shotName && window.GravityShots && window.GravityShots[shotName]) {
    // deterministic screenshot scene: build, step the physics a fixed amount, freeze
    titleEl.style.display = 'none';
    state.started = true;
    window.GravityShots[shotName](window.GravityYard, seed);
    window.GravityYard.render();
    window.__shotReady = true;
  } else {
    requestAnimationFrame(frame);
  }
})();
