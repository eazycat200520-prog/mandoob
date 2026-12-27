/* «مندوب» — 3-lane perspective runner. All art drawn in code. */
(function () {
  'use strict';

  var W = 360, H = 780;
  var FOCAL = 340;          // focal length in px
  var HORIZON = 234;        // horizon line, set in fit()
  var CAM_Y = 3.7;         // camera height above the roof
  var LANE_W = 1.06;        // world units between lanes
  var PLAYER_Z = 4.25;      // where the runner stands in depth
  var SPAWN_Z = 62;

  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var stageEl = document.getElementById('stage');
  var view = { scale: 1, dpr: 1 };

  function fit() {
    var vw = stageEl.clientWidth || window.innerWidth;
    var vh = stageEl.clientHeight || window.innerHeight;
    if (!vw || !vh) return;
    view.dpr = Math.min(window.devicePixelRatio || 1, 2);
    var s = vw / W;
    H = Math.max(560, Math.min(920, Math.round(vh / s)));
    HORIZON = Math.round(H * 0.27);
    canvas.style.width = vw + 'px';
    canvas.style.height = Math.round(H * s) + 'px';
    canvas.width = Math.round(vw * view.dpr);
    canvas.height = Math.round(H * s * view.dpr);
    view.scale = s * view.dpr;
  }
  window.addEventListener('resize', fit);
  window.addEventListener('orientationchange', function () { setTimeout(fit, 120); });

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function hash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function store(k, v) {
    try {
      if (v === undefined) return localStorage.getItem(k);
      localStorage.setItem(k, v);
    } catch (e) { return null; }
  }

  /* world -> screen. Y is height above the roof, Z is depth ahead of the camera */
  function sx(X, Z) { return W / 2 + (X * FOCAL) / Math.max(0.5, Z); }
  function sy(Y, Z) { return HORIZON + ((CAM_Y - Y) * FOCAL) / Math.max(0.5, Z); }
  function zscale(Z) { return FOCAL / Math.max(0.5, Z); }

  /* ---------------- audio ---------------- */
  var A = {
    ctx: null, master: null, muted: false, timer: null, step: 0,
    init: function () {
      if (this.ctx) return;
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
    },
    resume: function () {
      this.init();
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    },
    setMuted: function (m) {
      this.muted = m;
      if (this.master) this.master.gain.value = m ? 0 : 0.5;
    },
    blip: function (f1, f2, dur, type, vol) {
      if (!this.ctx || this.muted) return;
      var t = this.ctx.currentTime;
      var o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(f1, t);
      o.frequency.exponentialRampToValueAtTime(Math.max(30, f2), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol || 0.22, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.master);
      o.start(t); o.stop(t + dur + 0.02);
    },
    noise: function (dur, vol) {
      if (!this.ctx || this.muted) return;
      var t = this.ctx.currentTime;
      var len = Math.floor(this.ctx.sampleRate * dur);
      var buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      var src = this.ctx.createBufferSource(); src.buffer = buf;
      var g = this.ctx.createGain(); g.gain.value = vol || 0.15;
      var f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1500;
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(t);
    },
    jump: function () { this.blip(400, 760, 0.15, 'triangle', 0.2); },
    djump: function () { this.noise(0.16, 0.09); this.blip(760, 1500, 0.2, 'square', 0.14); },
    slide: function () { this.noise(0.18, 0.1); },
    lane: function () { this.blip(520, 620, 0.07, 'sine', 0.1); },
    medal: function () { this.blip(980, 1340, 0.09, 'square', 0.12); var s = this; setTimeout(function () { s.blip(1340, 1580, 0.08, 'square', 0.09); }, 70); },
    deliver: function () {
      var s = this;
      this.blip(523, 523, 0.1, 'triangle', 0.18);
      setTimeout(function () { s.blip(659, 659, 0.1, 'triangle', 0.18); }, 90);
      setTimeout(function () { s.blip(784, 784, 0.15, 'triangle', 0.18); }, 180);
    },
    hit: function () { this.blip(240, 55, 0.38, 'sawtooth', 0.26); this.noise(0.3, 0.14); },
    tick: function () { this.blip(95, 60, 0.09, 'sine', 0.13); },
    music: function (on) {
      var self = this;
      if (this.timer) { clearInterval(this.timer); this.timer = null; }
      if (!on || this.muted) return;
      this.step = 0;
      this.timer = setInterval(function () {
        if (!self.ctx || self.muted) return;
        var s = self.step++ % 8;
        if (s % 4 === 0) self.tick();
        if (s === 2 || s === 6) self.blip(330, 330, 0.07, 'triangle', 0.05);
        if (s === 4) self.blip(440, 440, 0.07, 'triangle', 0.05);
      }, 260);
    }
  };

  /* ---------------- state ---------------- */
  var G = null;

  function newGame() {
    return {
      state: 'menu', t: 0, speed: 9.2, travelled: 0, dist: 0, stage: 0, stageEnd: 360, introT: 0,
      score: 0, medals: 0, deliveries: 0,
      best: parseInt(store('mandoob_best') || '0', 10) || 0,
      lane: 0, x: 0, targetX: 0,
      y: 0, vy: 0, air: false, jumps: 0,
      slide: 0, phase: 0, sq: 1, lean: 0, trail: [], medalPulse: 0,
      obstacles: [], medalsArr: [], balconies: [], particles: [], toasts: [],
      sinceObs: 0, sinceMedal: 0, sinceBalcony: 0,
      shake: 0, flash: 0, camOff: 0, speedLines: 0, time: 0
    };
  }
  G = newGame();

  /* ---------------- input: swipes + taps ---------------- */
  var touch = { active: false, x0: 0, y0: 0, t0: 0, moved: false };
  var tapLock = 0;

  function laneShift(dir) {
    if (G.state !== 'play') return;
    var nl = clamp(G.lane + dir, -1, 1);
    if (nl === G.lane) { G.camOff += dir * 0.06; return; }
    G.lane = nl;
    A.lane();
  }

  function doJump() {
    if (G.state !== 'play') return;
    if (!G.air) {
      G.vy = 7.3; G.air = true; G.jumps = 1; G.slide = 0; G.sq = 1.26;
      A.jump(); puff();
    } else if (G.jumps < 2) {
      G.vy = 6.2; G.jumps = 2; G.sq = 1.32;
      A.djump(); ring(); G.trail.length = 0;
    }
  }

  function doSlide() {
    if (G.state !== 'play') return;
    if (G.air) { G.vy = Math.min(G.vy, -9); return; }
    G.slide = 0.62;
    A.slide();
  }

  function onStart(e) {
    var p = e.touches ? e.touches[0] : e;
    touch.active = true; touch.moved = false;
    touch.x0 = p.clientX; touch.y0 = p.clientY; touch.t0 = performance.now();
  }

  function onMove(e) {
    if (!touch.active) return;
    var p = e.touches ? e.touches[0] : e;
    var dx = p.clientX - touch.x0, dy = p.clientY - touch.y0;
    var TH = 26;
    if (Math.abs(dx) > TH && Math.abs(dx) > Math.abs(dy)) {
      laneShift(dx > 0 ? 1 : -1);
      touch.x0 = p.clientX; touch.y0 = p.clientY; touch.moved = true;
    } else if (dy < -TH && Math.abs(dy) > Math.abs(dx)) {
      doJump();
      touch.y0 = p.clientY; touch.x0 = p.clientX; touch.moved = true;
    } else if (dy > TH && Math.abs(dy) > Math.abs(dx)) {
      doSlide();
      touch.y0 = p.clientY; touch.x0 = p.clientX; touch.moved = true;
    }
  }

  function onEnd(e) {
    if (!touch.active) return;
    touch.active = false;
    var dt = performance.now() - touch.t0;
    if (!touch.moved && dt < 260 && G.state === 'play') doJump();
  }

  canvas.addEventListener('touchstart', function (e) { e.preventDefault(); A.resume(); onStart(e); }, { passive: false });
  canvas.addEventListener('touchmove', function (e) { e.preventDefault(); onMove(e); }, { passive: false });
  canvas.addEventListener('touchend', function (e) { e.preventDefault(); onEnd(e); }, { passive: false });

  canvas.addEventListener('mousedown', function (e) { A.resume(); onStart(e); });
  window.addEventListener('mousemove', function (e) { if (touch.active) onMove(e); });
  window.addEventListener('mouseup', function (e) { onEnd(e); });

  document.addEventListener('keydown', function (e) {
    A.resume();
    if (e.key === 'ArrowLeft') { laneShift(-1); e.preventDefault(); }
    else if (e.key === 'ArrowRight') { laneShift(1); e.preventDefault(); }
    else if (e.key === 'ArrowUp' || e.key === ' ') { doJump(); e.preventDefault(); }
    else if (e.key === 'ArrowDown') { doSlide(); e.preventDefault(); }
  });

  /* ---------------- particles ---------------- */
  function puff() {
    var p = sx(G.x, PLAYER_Z), q = sy(0, PLAYER_Z);
    for (var i = 0; i < 6; i++) {
      G.particles.push({
        x: p + rnd(-14, 14), y: q + rnd(-4, 2),
        vx: rnd(-1.4, 1.4), vy: rnd(-1.6, -0.3),
        life: 1, size: rnd(3, 7), col: '222,208,180'
      });
    }
  }
  function ring() {
    var p = sx(G.x, PLAYER_Z), q = sy(G.y, PLAYER_Z);
    G.particles.push({ ring: true, x: p, y: q - 30, r: 6, life: 1, col: '160,220,255' });
  }
  function sparkle(x, y, col) {
    for (var i = 0; i < 9; i++) {
      var a = (Math.PI * 2 * i) / 9 + rnd(-0.2, 0.2);
      G.particles.push({
        x: x, y: y, vx: Math.cos(a) * rnd(1, 3), vy: Math.sin(a) * rnd(1, 3) - 0.8,
        life: 1, size: rnd(2, 4.5), col: col || '255,214,102'
      });
    }
  }
  function toast(text, x, y, col) {
    G.toasts.push({ text: text, x: x, y: y, life: 1, col: col || '#ffd166' });
  }

  /* ---------------- sky ---------------- */
  var stars = null;
  function drawSky() {
    var st = stage();
    var g = ctx.createLinearGradient(0, 0, 0, HORIZON + 60);
    g.addColorStop(0, st.sky[0]);
    g.addColorStop(0.45, st.sky[1]);
    g.addColorStop(0.8, st.sky[2]);
    g.addColorStop(1, st.sky[3]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, HORIZON + 60);

    if (!stars) {
      stars = [];
      for (var i = 0; i < 60; i++) {
        stars.push({ x: hash(i * 3.1) * W, y: hash(i * 7.7) * (HORIZON - 20) + 6, r: 0.5 + hash(i * 1.3) * 1.3, p: hash(i * 5.5) * 6.28 });
      }
    }
    for (var j = 0; j < stars.length; j++) {
      var s = stars[j];
      ctx.globalAlpha = 0.35 + 0.55 * Math.abs(Math.sin(G.time * 0.03 + s.p));
      ctx.fillStyle = '#fff8e1';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.3); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // city glow on the horizon
    var gg = ctx.createRadialGradient(W * 0.5, HORIZON, 10, W * 0.5, HORIZON, W * 0.85);
    gg.addColorStop(0, 'rgba(255,176,96,.34)');
    gg.addColorStop(0.5, 'rgba(255,140,80,.12)');
    gg.addColorStop(1, 'rgba(255,140,80,0)');
    ctx.fillStyle = gg;
    ctx.fillRect(0, HORIZON - 170, W, 260);

    // moon
    var mx = 78, my = 74;
    var halo = ctx.createRadialGradient(mx, my, 6, mx, my, 62);
    halo.addColorStop(0, 'rgba(255,236,190,.42)');
    halo.addColorStop(1, 'rgba(255,236,190,0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(mx, my, 62, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#ffeec2';
    ctx.beginPath(); ctx.arc(mx, my, 22, 0, 6.3); ctx.fill();
    ctx.fillStyle = 'rgba(226,198,152,.45)';
    ctx.beginPath(); ctx.arc(mx - 6, my - 5, 4.4, 0, 6.3); ctx.fill();
    ctx.beginPath(); ctx.arc(mx + 7, my + 6, 3.2, 0, 6.3); ctx.fill();
  }

  /* ---------------- far skyline ---------------- */
  function drawFar() {
    var off = (G.travelled * 0.6) % 900;
    var baseY = HORIZON + 6;
    var period = 150;
    var start = Math.floor(off / period) - 1;
    for (var k = start; k < start + Math.ceil(W / period) + 3; k++) {
      var seed = k * 13.7;
      var x = k * period - off;
      var w = 40 + hash(seed) * 46;
      var h = 26 + hash(seed + 1.3) * 74;
      ctx.fillStyle = '#0d182c';
      ctx.fillRect(x, baseY - h, w, h);
      if (hash(seed + 2.7) > 0.55) {
        ctx.beginPath();
        ctx.arc(x + w / 2, baseY - h, w * 0.4, Math.PI, 0);
        ctx.fill();
      }
      if (hash(seed + 4.1) > 0.7) {
        var mxx = x + w * 0.62, mh = h + 34;
        ctx.fillRect(mxx - 3, baseY - mh, 6, mh);
        ctx.beginPath();
        ctx.moveTo(mxx - 6, baseY - mh); ctx.lineTo(mxx, baseY - mh - 11); ctx.lineTo(mxx + 6, baseY - mh);
        ctx.closePath(); ctx.fill();
      }
      for (var r = 0; r < Math.floor(h / 14); r++) {
        for (var c = 0; c < Math.floor(w / 14); c++) {
          if (hash(seed + r * 5.1 + c * 3.3) > 0.72) {
            ctx.fillStyle = hash(seed + r + c) > 0.6 ? 'rgba(255,196,110,.55)' : 'rgba(46,196,182,.4)';
            ctx.fillRect(x + 5 + c * 14, baseY - h + 6 + r * 14, 4, 5);
          }
        }
      }
    }
  }

  /* ---------------- side buildings ---------------- */
  function faceQuad(x, z1, z2, yTop, yBot, fill, stroke) {
    ctx.beginPath();
    ctx.moveTo(sx(x, z1), sy(yTop, z1));
    ctx.lineTo(sx(x, z2), sy(yTop, z2));
    ctx.lineTo(sx(x, z2), sy(yBot, z2));
    ctx.lineTo(sx(x, z1), sy(yBot, z1));
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
  }

  var WALLS = ['#1e2b46', '#243452', '#1b2740', '#2a3a58', '#22304c', '#1d3048'];
  var LIGHTS = ['rgba(255,203,112,', 'rgba(255,236,190,', 'rgba(95,214,208,', 'rgba(255,170,120,'];

  function drawCitySides() {
    var travel = G.travelled;
    var SEG = 8;
    var first = Math.floor(travel / SEG);

    for (var side = -1; side <= 1; side += 2) {
      for (var n = 5; n >= 0; n--) {
        var idx = first + n;
        var z1 = idx * SEG - travel + 1.4;
        var z2 = z1 + SEG - 0.45;
        if (z2 < 1.2) continue;
        var zA = Math.max(1.2, z1);
        var seed = idx * 17.3 + (side > 0 ? 51.7 : 3.1);
        var height = 6.2 + hash(seed) * 11.5;
        var inset = 2.28 + hash(seed + 1.9) * 0.95;
        var xIn = side * inset;
        var style = Math.floor(hash(seed + 9.1) * 4);
        var wall = WALLS[Math.floor(hash(seed + 6.2) * WALLS.length)];

        // ---- wall ----
        faceQuad(xIn, zA, z2, height, -3, wall);

        // parapet band + gold rim light
        faceQuad(xIn, zA, z2, height + 0.45, height, '#131d31');
        ctx.strokeStyle = 'rgba(255,209,102,.6)';
        ctx.lineWidth = zscale(zA) > 30 ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(sx(xIn, zA), sy(height + 0.45, zA));
        ctx.lineTo(sx(xIn, z2), sy(height + 0.45, z2));
        ctx.stroke();

        // roof clutter on top
        var rc = hash(seed + 11.3);
        if (rc > 0.72) {
          var rz = zA + (z2 - zA) * 0.4;
          var rs = zscale(rz);
          ctx.fillStyle = '#16233c';
          ctx.fillRect(sx(xIn, rz) - side * rs * 0.28, sy(height + 1.5, rz), rs * 0.5, rs * 0.42);
          ctx.fillStyle = 'rgba(255,209,102,.25)';
          ctx.fillRect(sx(xIn, rz) - side * rs * 0.28, sy(height + 1.5, rz), rs * 0.5, 2);
        } else if (rc > 0.5) {
          var pz = zA + (z2 - zA) * 0.6;
          var ps = zscale(pz);
          for (var pl = 0; pl < 3; pl++) {
            ctx.strokeStyle = pl % 2 ? '#2f7a4e' : '#276a44';
            ctx.lineWidth = Math.max(1, ps * 0.03);
            ctx.beginPath();
            ctx.moveTo(sx(xIn, pz) - side * ps * 0.1, sy(height + 0.45, pz));
            ctx.lineTo(sx(xIn, pz) - side * ps * (0.15 + pl * 0.12), sy(height + 0.95 + pl * 0.12, pz));
            ctx.stroke();
          }
        }

        // floor bands + base band give the facade rhythm
        var bands = Math.floor(height / 1.85);
        for (var bi = 1; bi <= bands; bi++) {
          var by2 = bi * 1.85;
          ctx.strokeStyle = 'rgba(8,13,24,.55)';
          ctx.lineWidth = zscale(zA) > 26 ? 2 : 1;
          ctx.beginPath();
          ctx.moveTo(sx(xIn, zA), sy(by2, zA));
          ctx.lineTo(sx(xIn, z2), sy(by2, z2));
          ctx.stroke();
        }
        faceQuad(xIn, zA, z2, 1.05, -0.2, 'rgba(8,13,24,.45)');
        // lit edge down the near corner
        ctx.strokeStyle = 'rgba(255,209,102,.22)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(sx(xIn, zA), sy(height, zA));
        ctx.lineTo(sx(xIn, zA), sy(-0.2, zA));
        ctx.stroke();

        if (zA > 24) continue;

        // ---- windows ----
        var rows = Math.min(8, Math.floor((height - 1.6) / 1.85));
        var cols = Math.max(3, Math.floor((z2 - zA) / 1.8));
        for (var r = 0; r < rows; r++) {
          for (var c = 0; c < cols; c++) {
            var wz = zA + 0.8 + c * ((z2 - zA - 1.6) / cols);
            var wy = 1.5 + r * 1.85;
            if (wy + 1.0 > height - 0.4) continue;
            var litSeed = hash(seed + r * 3.7 + c * 7.1);
            var lit = litSeed > 0.4;
            var lightCol = LIGHTS[Math.floor(hash(seed + r * 1.7 + c * 2.9) * LIGHTS.length)];

            if (!lit) {
              faceQuad(xIn, wz, wz + 0.85, wy + 1.0, wy, 'rgba(8,13,24,.9)', 'rgba(255,209,102,.18)');
              continue;
            }

            var alpha = 0.65 + hash(seed + r + c) * 0.3;
            faceQuad(xIn, wz, wz + 0.85, wy + 1.0, wy, lightCol + alpha + ')', 'rgba(255,209,102,.55)');

            // window furniture varies: mashrabiya lattice / shutters / curtain
            var kindW = Math.floor(hash(seed + r * 5.3 + c * 9.7) * 3);
            if (kindW === 0) {
              // mashrabiya lattice
              ctx.strokeStyle = 'rgba(90,60,26,.6)';
              ctx.lineWidth = 1;
              for (var g2 = 1; g2 < 4; g2++) {
                var t2 = g2 / 4;
                ctx.beginPath();
                ctx.moveTo(sx(xIn, wz + t2 * 0.85), sy(wy + 1.0, wz + t2 * 0.85));
                ctx.lineTo(sx(xIn, wz + t2 * 0.85), sy(wy, wz + t2 * 0.85));
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(sx(xIn, wz), sy(wy + t2 * 1.0, wz));
                ctx.lineTo(sx(xIn, wz + 0.85), sy(wy + t2 * 1.0, wz + 0.85));
                ctx.stroke();
              }
            } else if (kindW === 1) {
              // half-open shutter
              faceQuad(xIn, wz, wz + 0.4, wy + 1.0, wy, 'rgba(20,28,44,.75)');
            } else {
              // curtain silhouette
              faceQuad(xIn, wz + 0.45, wz + 0.85, wy + 1.0, wy, 'rgba(20,28,44,.55)');
            }
          }
        }

        // ---- balconies with laundry ----
        if (hash(seed + 8.3) > 0.38 && height > 8) {
          var brow = 1 + Math.floor(hash(seed + 4.4) * Math.max(1, rows - 1));
          var bz1 = zA + 1.1, bz2 = bz1 + 2.6;
          if (bz2 < z2) {
            var by = 1.4 + brow * 1.85;
            faceQuad(xIn, bz1, bz2, by, by - 0.12, '#0e1728');
            ctx.strokeStyle = 'rgba(255,209,102,.35)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(sx(xIn, bz1), sy(by, bz1));
            ctx.lineTo(sx(xIn, bz2), sy(by, bz2));
            ctx.stroke();
            // rail
            ctx.strokeStyle = 'rgba(180,195,215,.35)';
            for (var rl = 0; rl < 4; rl++) {
              var rz2 = bz1 + 0.3 + rl * 0.7;
              ctx.beginPath();
              ctx.moveTo(sx(xIn, rz2), sy(by, rz2));
              ctx.lineTo(sx(xIn, rz2), sy(by + 0.55, rz2));
              ctx.stroke();
            }
            // laundry on the line
            var cloths = ['#e0554f', '#ffd166', '#2ec4b6', '#f5f2ea'];
            for (var q = 0; q < 3; q++) {
              var cz = bz1 + 0.5 + q * 0.75;
              var cs = zscale(cz);
              ctx.fillStyle = cloths[(q + idx) % 4];
              ctx.globalAlpha = 0.9;
              ctx.fillRect(sx(xIn, cz), sy(by + 0.55, cz), Math.max(2, cs * 0.3), Math.max(3, cs * 0.42));
              ctx.globalAlpha = 1;
            }
          }
        }

        // ---- air conditioners ----
        if (hash(seed + 3.3) > 0.45) {
          var acRow = Math.floor(hash(seed + 12.1) * Math.max(1, rows));
          var acz = zA + 0.6 + hash(seed + 14.7) * Math.max(0.4, (z2 - zA - 1.4));
          var acy = 1.2 + acRow * 1.85;
          if (acy < height - 0.6) {
            faceQuad(xIn, acz, acz + 0.55, acy + 0.35, acy, '#9aa6b4', 'rgba(30,40,55,.6)');
          }
        }

        // ---- ground floor: door or shop ----
        if (zA < 12) {
          if (style === 2) {
            // shop front with awning and sign
            var sz1 = zA + 0.5, sz2 = Math.min(z2 - 0.4, zA + 4.2);
            faceQuad(xIn, sz1, sz2, 2.5, 0.05, 'rgba(255,214,150,.22)');
            // awning stripes
            var stripes = Math.max(3, Math.floor((sz2 - sz1) / 0.55));
            for (var st2 = 0; st2 < stripes; st2++) {
              var sza = sz1 + st2 * ((sz2 - sz1) / stripes);
              var szb = sza + (sz2 - sz1) / stripes;
              faceQuad(xIn, sza, szb, 2.95, 2.45, st2 % 2 ? '#e0554f' : '#f5f0e3');
            }
            // sign board
            faceQuad(xIn, sz1, sz2, 3.35, 3.0, 'rgba(255,209,102,.85)');
            ctx.fillStyle = 'rgba(60,40,20,.85)';
            for (var ch = 0; ch < 3; ch++) {
              var chz = sz1 + 0.6 + ch * 0.9;
              var chs = zscale(chz);
              ctx.fillRect(sx(xIn, chz), sy(3.24, chz), Math.max(2, chs * 0.14), Math.max(2, chs * 0.1));
            }
            // warm light spilling out
            var lg2 = ctx.createLinearGradient(sx(xIn, sz1), sy(0, sz1), sx(xIn, sz1), sy(1.6, sz1));
            lg2.addColorStop(0, 'rgba(255,196,110,.35)');
            lg2.addColorStop(1, 'rgba(255,196,110,0)');
            ctx.fillStyle = lg2;
            ctx.fillRect(sx(xIn, sz1), sy(1.6, sz1), Math.max(2, zscale(sz1) * 1.2), zscale(sz1) * 1.6);
          } else {
            // doorway
            var dz = zA + 1.2 + hash(seed + 2.2) * 2;
            faceQuad(xIn, dz, dz + 0.95, 2.1, 0.02, '#0b1322', 'rgba(255,209,102,.45)');
            var dl = ctx.createLinearGradient(sx(xIn, dz), sy(0, dz), sx(xIn, dz), sy(1.2, dz));
            dl.addColorStop(0, 'rgba(255,186,96,.3)');
            dl.addColorStop(1, 'rgba(255,186,96,0)');
            ctx.fillStyle = dl;
            ctx.fillRect(sx(xIn, dz), sy(1.2, dz), Math.max(2, zscale(dz) * 0.95), zscale(dz) * 1.2);
          }
        }
      }
    }
  }

  /* ---------------- the roof plane ---------------- */
  function drawRoof() {
    var st = stage();
    var g = ctx.createLinearGradient(0, HORIZON, 0, H);
    g.addColorStop(0, st.ground[0]);
    g.addColorStop(0.22, st.ground[1]);
    g.addColorStop(0.6, st.ground[2]);
    g.addColorStop(1, st.ground[3]);
    ctx.fillStyle = g;
    ctx.fillRect(0, HORIZON, W, H - HORIZON);

    // lane divider lines converging to the vanishing point
    ctx.strokeStyle = 'rgba(255,209,102,.30)';
    ctx.lineWidth = 1.6;
    for (var d = -1; d <= 1; d += 2) {
      ctx.beginPath();
      ctx.moveTo(sx(d * LANE_W * 0.5, 1.6), sy(0, 1.6));
      ctx.lineTo(sx(d * LANE_W * 0.5, 80), sy(0, 80));
      ctx.stroke();
    }
    // outer edges
    ctx.strokeStyle = 'rgba(255,209,102,.55)';
    ctx.lineWidth = 2;
    for (var e = -1; e <= 1; e += 2) {
      ctx.beginPath();
      ctx.moveTo(sx(e * LANE_W * 1.5, 1.6), sy(0, 1.6));
      ctx.lineTo(sx(e * LANE_W * 1.5, 80), sy(0, 80));
      ctx.stroke();
    }

    // roof tiles scrolling with depth
    var band = 2.4;
    var off = G.travelled % band;
    ctx.strokeStyle = 'rgba(255,255,255,.055)';
    ctx.lineWidth = 1.2;
    for (var z = 1.6; z < 46; z += band) {
      var zz = z - off;
      if (zz < 1.5) continue;
      var y = sy(0, zz);
      if (y > H) break;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    // a few seams
    ctx.strokeStyle = 'rgba(255,255,255,.05)';
    for (var s3 = -3; s3 <= 3; s3++) {
      ctx.beginPath();
      ctx.moveTo(sx(s3 * 0.9, 2), sy(0, 2));
      ctx.lineTo(sx(s3 * 0.9, 40), sy(0, 40));
      ctx.stroke();
    }

    // low parapets framing the track
    for (var sp = -1; sp <= 1; sp += 2) {
      var xw = sp * (LANE_W * 1.5 + 0.16);
      var zNear = 1.3, zFar = 60;
      var pA = { x: sx(xw, zNear), y: sy(0, zNear) };
      var pB = { x: sx(xw, zFar), y: sy(0, zFar) };
      var pC = { x: sx(xw, zFar), y: sy(0.42, zFar) };
      var pD = { x: sx(xw, zNear), y: sy(0.42, zNear) };
      ctx.fillStyle = '#1b2437';
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y); ctx.lineTo(pB.x, pB.y);
      ctx.lineTo(pC.x, pC.y); ctx.lineTo(pD.x, pD.y);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,209,102,.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(pD.x, pD.y); ctx.lineTo(pC.x, pC.y);
      ctx.stroke();
    }

    // warm light pooling near the horizon
    var hg = ctx.createLinearGradient(0, HORIZON, 0, HORIZON + 120);
    hg.addColorStop(0, 'rgba(255,170,90,.18)');
    hg.addColorStop(1, 'rgba(255,170,90,0)');
    ctx.fillStyle = hg;
    ctx.fillRect(0, HORIZON, W, 120);
  }

  /* ---------------- decor: laundry lines, lights, pigeons ---------------- */
  function drawDecor() {
    var travel = G.travelled;
    // laundry lines strung across the alley
    var gap = 14;
    var first = Math.floor(travel / gap);
    for (var n = 0; n < 4; n++) {
      var idx = first + n;
      var z = idx * gap - travel + 6;
      if (z < 3 || z > 44) continue;
      var yTop = 4.4 + hash(idx * 3.7) * 1.2;
      var a = { x: sx(-2.6, z), y: sy(yTop, z) };
      var b = { x: sx(2.6, z), y: sy(yTop, z) };
      var mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + zscale(z) * 0.25 };
      ctx.strokeStyle = 'rgba(200,205,215,.5)';
      ctx.lineWidth = Math.max(1, zscale(z) * 0.02);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(mid.x, mid.y, b.x, b.y);
      ctx.stroke();
      var cols = ['#e0554f', '#ffd166', '#2ec4b6', '#f5f2ea'];
      for (var q = 0; q < 4; q++) {
        var t = 0.2 + q * 0.2;
        var px = a.x + (b.x - a.x) * t;
        var py = a.y + (mid.y - a.y) * 2 * t * (1 - t) + (b.y - a.y) * t * t;
        var s4 = zscale(z) * 0.9;
        ctx.fillStyle = cols[(q + idx) % 4];
        ctx.globalAlpha = 0.9;
        ctx.fillRect(px - s4 * 0.18, py, s4 * 0.36, s4 * 0.5);
        ctx.globalAlpha = 1;
      }
    }

    // pigeons drifting across
    for (var p = 0; p < 5; p++) {
      var t2 = (G.time * 0.4 + p * 137) % 520;
      var px2 = -40 + t2;
      var py2 = HORIZON - 40 - hash(p * 4.4) * 70 + Math.sin(G.time * 0.05 + p) * 6;
      var s5 = 0.7 + hash(p * 7.7) * 0.5;
      ctx.fillStyle = 'rgba(20,26,40,.85)';
      ctx.beginPath();
      ctx.moveTo(px2, py2);
      ctx.quadraticCurveTo(px2 + 4 * s5, py2 - 4 * s5, px2 + 8 * s5, py2);
      ctx.quadraticCurveTo(px2 + 4 * s5, py2 + 2 * s5, px2, py2);
      ctx.fill();
    }
  }

  /* ---------------- the runner (drawn in world units) ---------------- */
  function drawRunner() {
    var s = zscale(PLAYER_Z);
    var px = sx(G.x, PLAYER_Z);
    var py = sy(G.y, PLAYER_Z);
    var air = G.air;
    var swing = air ? 0.6 : Math.sin(G.phase);

    // shadow on the roof: tighter and darker on the ground, softer in the air
    var sh = clamp(1 - G.y / 2.6, 0.25, 1);
    ctx.save();
    ctx.globalAlpha = 0.42 * sh;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(sx(G.x, PLAYER_Z), sy(0, PLAYER_Z), s * 0.36 * sh, s * 0.11 * sh, 0, 0, 6.3);
    ctx.fill();
    ctx.restore();

    // motion trail while airborne
    for (var ti = G.trail.length - 1; ti >= 0; ti--) {
      var tr = G.trail[ti];
      var a0 = 0.13 * (1 - ti / (G.trail.length + 1));
      ctx.save();
      ctx.globalAlpha = a0;
      ctx.fillStyle = '#f0a13c';
      ctx.beginPath();
      ctx.ellipse(sx(tr.x, PLAYER_Z), sy(tr.y, PLAYER_Z) - s * 0.8, s * 0.18, s * 0.6, 0, 0, 6.3);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(px, py);
    ctx.scale(s, s);
    var sq = G.sq || 1;
    ctx.scale(1 / Math.sqrt(sq), sq);
    if (G.slide > 0) ctx.scale(1.14, 0.6);
    if (G.lean) ctx.rotate(G.lean);

    var skin = '#e6b184', skinD = '#c9905f';
    var vest = '#f0a13c', vestD = '#cf8125';
    var shorts = '#33486e';
    var cap = '#d94f4f', capD = '#a83a3a';

    var fA = air ? [0.2, -0.16] : [0.12 + swing * 0.2, -Math.max(0, swing) * 0.1];
    var fB = air ? [-0.2, -0.06] : [-0.12 - swing * 0.2, -Math.max(0, -swing) * 0.1];

    function leg(fx, fy, back) {
      ctx.strokeStyle = back ? '#1a2740' : shorts;
      ctx.lineWidth = 0.14;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -0.76);
      ctx.lineTo(fx * 0.6, -0.4);
      ctx.lineTo(fx, fy);
      ctx.stroke();
      ctx.fillStyle = back ? '#cfd6e0' : '#f2ede2';
      ctx.beginPath();
      ctx.ellipse(fx + 0.03, fy + 0.01, 0.095, 0.045, 0, 0, 6.3);
      ctx.fill();
    }

    leg(fB[0], fB[1], true);

    // torso
    ctx.fillStyle = vest;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(-0.22, -1.3, 0.46, 0.58, 0.12); else ctx.rect(-0.22, -1.3, 0.46, 0.58);
    ctx.fill();
    ctx.fillStyle = vestD;
    ctx.fillRect(-0.22, -0.86, 0.46, 0.08);
    ctx.fillStyle = 'rgba(255,255,255,.88)';
    ctx.fillRect(-0.22, -1.12, 0.46, 0.07);

    leg(fA[0], fA[1], false);

    // delivery box
    ctx.save();
    ctx.translate(0.06, -1.08);
    ctx.rotate(air ? -0.08 : Math.sin(G.phase) * 0.06);
    ctx.fillStyle = '#c08a52';
    ctx.fillRect(0, 0, 0.46, 0.38);
    ctx.fillStyle = '#a9743f';
    ctx.fillRect(0, 0.3, 0.46, 0.08);
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.fillRect(0.2, 0, 0.07, 0.38);
    ctx.fillStyle = '#2ec4b6';
    ctx.fillRect(0.33, 0.05, 0.1, 0.1);
    ctx.restore();

    // arms
    ctx.strokeStyle = skin;
    ctx.lineWidth = 0.1;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0.12, -1.16); ctx.lineTo(0.28, -0.86); ctx.stroke();
    ctx.strokeStyle = skinD;
    ctx.beginPath(); ctx.moveTo(-0.02, -1.12); ctx.lineTo(0.2, -0.72); ctx.stroke();

    // head
    var hy = -1.52;
    ctx.fillStyle = skin;
    ctx.beginPath(); ctx.arc(0, hy, 0.21, 0, 6.3); ctx.fill();
    ctx.fillStyle = skinD;
    ctx.beginPath(); ctx.arc(-0.17, hy + 0.03, 0.055, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#2a1d16';
    ctx.beginPath(); ctx.arc(0, hy - 0.02, 0.21, Math.PI * 1.05, Math.PI * 1.95); ctx.fill();
    // cap
    ctx.fillStyle = cap;
    ctx.beginPath(); ctx.arc(0, hy - 0.05, 0.22, Math.PI * 1.02, Math.PI * 1.98); ctx.fill();
    ctx.fillStyle = capD;
    ctx.beginPath(); ctx.ellipse(0.15, hy - 0.13, 0.15, 0.05, -0.1, 0, 6.3); ctx.fill();
    ctx.fillStyle = cap;
    ctx.beginPath(); ctx.arc(0, hy - 0.24, 0.055, 0, 6.3); ctx.fill();
    // face
    ctx.fillStyle = '#241a14';
    ctx.beginPath(); ctx.arc(0.11, hy + 0.03, 0.034, 0, 6.3); ctx.fill();
    ctx.strokeStyle = '#241a14';
    ctx.lineWidth = 0.028;
    ctx.beginPath(); ctx.moveTo(0.06, hy - 0.05); ctx.lineTo(0.15, hy - 0.04); ctx.stroke();
    ctx.beginPath(); ctx.arc(0.06, hy + 0.09, 0.065, 0.15 * Math.PI, 0.8 * Math.PI); ctx.stroke();

    ctx.restore();
  }

  /* ---------------- obstacles ---------------- */
  var OB_KINDS = ['cat', 'crate', 'hole', 'line', 'cart'];

  function spawnObstacle() {
    var maxTier = G.dist > 420 ? 5 : (G.dist > 160 ? 4 : 3);
    var kind = OB_KINDS[Math.floor(Math.random() * maxTier)] || 'cat';
    var lane = Math.floor(Math.random() * 3) - 1;
    G.obstacles.push({ kind: kind, lane: lane, z: SPAWN_Z, seed: Math.random() * 10 });
    // a second obstacle in another lane later on, so two lanes can be blocked
    if (G.dist > 200 && Math.random() < 0.34) {
      var other = lane === 0 ? (Math.random() < 0.5 ? -1 : 1) : 0;
      G.obstacles.push({ kind: OB_KINDS[Math.floor(Math.random() * maxTier)], lane: other, z: SPAWN_Z + rnd(2, 6), seed: Math.random() * 10 });
    }
  }

  function drawObstacle(o, x, y, s) {
    var t = G.time;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);

    if (o.kind === 'hole') {
      ctx.fillStyle = '#04070d';
      ctx.beginPath();
      ctx.ellipse(0, 0, 0.42, 0.16, 0, 0, 6.3);
      ctx.fill();
      var hg = ctx.createRadialGradient(0, 0, 0.02, 0, 0, 0.42);
      hg.addColorStop(0, 'rgba(255,170,90,.28)');
      hg.addColorStop(1, 'rgba(255,170,90,0)');
      ctx.fillStyle = hg;
      ctx.beginPath(); ctx.ellipse(0, 0, 0.42, 0.16, 0, 0, 6.3); ctx.fill();
      ctx.strokeStyle = 'rgba(255,209,102,.6)';
      ctx.lineWidth = 0.03;
      ctx.beginPath(); ctx.ellipse(0, -0.01, 0.42, 0.16, 0, 0, 6.3); ctx.stroke();
    } else if (o.kind === 'cat') {
      ctx.strokeStyle = '#3a3a46';
      ctx.lineWidth = 0.07;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-0.16, -0.12);
      ctx.quadraticCurveTo(-0.34, -0.2 + Math.sin(t * 0.12) * 0.05, -0.22, -0.34);
      ctx.stroke();
      ctx.fillStyle = '#4a4a58';
      ctx.beginPath(); ctx.ellipse(-0.02, -0.2, 0.26, 0.15, 0, 0, 6.3); ctx.fill();
      ctx.strokeStyle = '#4a4a58';
      ctx.lineWidth = 0.05;
      ctx.beginPath();
      ctx.moveTo(-0.12, -0.1); ctx.lineTo(-0.14, 0);
      ctx.moveTo(0.12, -0.1); ctx.lineTo(0.14, 0);
      ctx.stroke();
      // head turned toward the runner
      ctx.save();
      ctx.translate(0.2, -0.42);
      ctx.fillStyle = '#4a4a58';
      ctx.beginPath(); ctx.arc(0, 0, 0.15, 0, 6.3); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-0.11, -0.07); ctx.lineTo(-0.09, -0.2); ctx.lineTo(0.01, -0.09); ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0.08, -0.09); ctx.lineTo(0.14, -0.2); ctx.lineTo(0.19, -0.05); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffe680';
      ctx.beginPath(); ctx.arc(-0.08, -0.01, 0.036, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(0.01, -0.01, 0.036, 0, 6.3); ctx.fill();
      ctx.fillStyle = '#241a14';
      ctx.beginPath(); ctx.arc(-0.09, -0.01, 0.016, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(0.0, -0.01, 0.016, 0, 6.3); ctx.fill();
      ctx.restore();
    } else if (o.kind === 'crate') {
      ctx.fillStyle = '#8a5a33';
      ctx.fillRect(-0.3, -0.6, 0.6, 0.6);
      ctx.fillStyle = '#a9743f';
      ctx.fillRect(-0.27, -0.57, 0.54, 0.54);
      ctx.strokeStyle = '#5f3d22';
      ctx.lineWidth = 0.035;
      ctx.strokeRect(-0.29, -0.59, 0.58, 0.58);
      ctx.beginPath();
      ctx.moveTo(-0.27, -0.57); ctx.lineTo(0.27, -0.03);
      ctx.moveTo(0.27, -0.57); ctx.lineTo(-0.27, -0.03);
      ctx.stroke();
    } else if (o.kind === 'line') {
      // clothesline bar you slide under
      ctx.strokeStyle = '#6b4a2c';
      ctx.lineWidth = 0.07;
      ctx.beginPath();
      ctx.moveTo(-0.5, 0); ctx.lineTo(-0.5, -1.15);
      ctx.moveTo(0.5, 0); ctx.lineTo(0.5, -1.15);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(230,230,235,.8)';
      ctx.lineWidth = 0.03;
      ctx.beginPath();
      ctx.moveTo(-0.5, -1.0);
      ctx.quadraticCurveTo(0, -0.88, 0.5, -1.0);
      ctx.stroke();
      var cols = ['#e0554f', '#ffd166', '#2ec4b6'];
      for (var i = 0; i < 3; i++) {
        ctx.fillStyle = cols[i];
        var cx2 = -0.34 + i * 0.34;
        var cy2 = -0.96 + Math.sin(t * 0.06 + i) * 0.02;
        ctx.beginPath();
        ctx.moveTo(cx2, cy2);
        ctx.lineTo(cx2 + 0.24, cy2);
        ctx.lineTo(cx2 + 0.22, cy2 + 0.42);
        ctx.lineTo(cx2 + 0.02, cy2 + 0.42);
        ctx.closePath(); ctx.fill();
      }
    } else {
      // fuul cart
      ctx.fillStyle = '#1b2233';
      ctx.beginPath(); ctx.arc(-0.26, -0.11, 0.11, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(0.26, -0.11, 0.11, 0, 6.3); ctx.fill();
      ctx.fillStyle = '#8b96a6';
      ctx.beginPath(); ctx.arc(-0.26, -0.11, 0.04, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(0.26, -0.11, 0.04, 0, 6.3); ctx.fill();
      ctx.fillStyle = '#b8442c';
      ctx.fillRect(-0.45, -0.72, 0.9, 0.52);
      ctx.fillStyle = '#d1553a';
      ctx.fillRect(-0.4, -0.66, 0.8, 0.22);
      ctx.fillStyle = 'rgba(255,209,102,.8)';
      ctx.fillRect(-0.45, -0.26, 0.9, 0.05);
      ctx.fillStyle = '#9aa6b4';
      ctx.beginPath();
      ctx.moveTo(-0.3, -0.72); ctx.lineTo(0.3, -0.72);
      ctx.lineTo(0.22, -1.02); ctx.lineTo(-0.22, -1.02);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffd166';
      ctx.beginPath(); ctx.arc(0, -1.04, 0.07, 0, 6.3); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.4)';
      ctx.lineWidth = 0.04;
      ctx.beginPath();
      ctx.moveTo(-0.04, -1.1);
      ctx.quadraticCurveTo(-0.12 + Math.sin(t * 0.08) * 0.05, -1.2, -0.02, -1.32);
      ctx.stroke();
      ctx.fillStyle = '#f5f0e3';
      ctx.fillRect(0.2, -0.6, 0.2, 0.13);
      ctx.fillStyle = '#b8442c';
      ctx.fillRect(0.23, -0.56, 0.14, 0.06);
    }
    ctx.restore();
  }

  /* ---------------- medals ---------------- */
  function spawnMedals() {
    var lane = Math.floor(Math.random() * 3) - 1;
    var count = 4 + Math.floor(Math.random() * 3);
    var arc = Math.random() < 0.55;
    var z0 = 26 + Math.random() * 8;
    for (var i = 0; i < count; i++) {
      G.medalsArr.push({
        lane: lane, z: z0 + i * 2.0,
        y: arc ? 0.95 + Math.sin((i / (count - 1)) * Math.PI) * 0.75 : 0.95,
        taken: false, ph: Math.random() * 6.3
      });
    }
    // a second lane line of coins sometimes, so there is always something to chase
    if (Math.random() < 0.4) {
      var l2 = lane === 0 ? (Math.random() < 0.5 ? -1 : 1) : 0;
      for (var j = 0; j < 3; j++) {
        G.medalsArr.push({
          lane: l2, z: z0 + 6 + j * 2.0, y: 0.95,
          taken: false, ph: Math.random() * 6.3
        });
      }
    }
  }

  function drawMedal(m, x, y, s) {
    var bob = Math.sin(G.time * 0.08 + m.ph) * 0.06;
    var spin = Math.cos(G.time * 0.09 + m.ph);
    ctx.save();
    if (m.z < 3.2) ctx.globalAlpha = clamp((m.z - 1.6) / 1.6, 0, 1);
    ctx.translate(x, y + bob * s);
    ctx.scale(s * 0.045, s * 0.045);

    // glow
    var g = ctx.createRadialGradient(0, 0, 2, 0, 0, 46);
    g.addColorStop(0, 'rgba(255,214,102,.55)');
    g.addColorStop(0.55, 'rgba(255,190,80,.18)');
    g.addColorStop(1, 'rgba(255,190,80,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, 46, 0, 6.3); ctx.fill();

    // spinning coin
    ctx.scale(0.25 + Math.abs(spin) * 0.75, 1);
    ctx.fillStyle = '#ffd166';
    ctx.beginPath(); ctx.arc(0, 0, 17, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#e0a52a';
    ctx.beginPath(); ctx.arc(0, 0, 13, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath(); ctx.arc(0, 0, 11, 0, 6.3); ctx.fill();
    // star
    ctx.fillStyle = '#a9741a';
    ctx.beginPath();
    for (var i2 = 0; i2 < 5; i2++) {
      var a1 = -Math.PI / 2 + i2 * (Math.PI * 2 / 5);
      var a2 = a1 + Math.PI / 5;
      ctx.lineTo(Math.cos(a1) * 6.4, Math.sin(a1) * 6.4);
      ctx.lineTo(Math.cos(a2) * 2.8, Math.sin(a2) * 2.8);
    }
    ctx.closePath(); ctx.fill();
    // shine sweep
    var sh2 = ((G.time * 0.04 + m.ph) % 1);
    ctx.globalAlpha = 0.5 * (1 - Math.abs(sh2 * 2 - 1));
    ctx.fillStyle = '#fff8e1';
    ctx.beginPath();
    ctx.ellipse(-6 + sh2 * 12, -6, 3, 10, 0.5, 0, 6.3);
    ctx.fill();
    ctx.globalAlpha = 1;
    // rim
    ctx.strokeStyle = 'rgba(255,248,225,.8)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(0, 0, 17, 0, 6.3); ctx.stroke();
    ctx.restore();
  }

  /* ---------------- neighbours on the balconies ---------------- */
  var SHOUTS = ['شاي يا معلم!', 'وصلت!', 'إيه الحلاوة دي!', 'تسلم إيدك!', 'استنى يا فلفل!'];

  function spawnBalcony() {
    var side = Math.random() < 0.5 ? -1 : 1;
    G.balconies.push({
      side: side, z: SPAWN_Z, y: 1.9 + Math.random() * 0.5,
      delivered: false, shout: SHOUTS[Math.floor(Math.random() * SHOUTS.length)],
      ph: Math.random() * 6.3
    });
  }

  function drawBalcony(b, x, y, s) {
    var t = G.time * 0.08 + b.ph;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);

    // balcony slab and rail
    ctx.fillStyle = '#121c30';
    ctx.fillRect(-0.55, 0, 1.1, 0.09);
    ctx.strokeStyle = '#101a2e';
    ctx.lineWidth = 0.04;
    ctx.beginPath();
    ctx.moveTo(-0.55, 0); ctx.lineTo(-0.55, 0.42);
    ctx.moveTo(0.55, 0); ctx.lineTo(0.55, 0.42);
    ctx.moveTo(-0.55, 0.4); ctx.lineTo(0.55, 0.4);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,209,102,.5)';
    ctx.fillRect(-0.55, 0.39, 1.1, 0.02);

    // the neighbour
    ctx.fillStyle = b.delivered ? '#2f7d5c' : '#3b4a68';
    ctx.beginPath();
    ctx.moveTo(-0.26, 0.05); ctx.lineTo(-0.17, -0.5);
    ctx.lineTo(0.17, -0.5); ctx.lineTo(0.26, 0.05);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#d9a06b';
    ctx.beginPath(); ctx.arc(0, -0.66, 0.16, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#2a1d16';
    ctx.beginPath(); ctx.arc(0, -0.7, 0.16, Math.PI * 1.02, Math.PI * 1.98); ctx.fill();
    ctx.fillStyle = '#241a14';
    ctx.beginPath(); ctx.arc(-0.055, -0.65, 0.026, 0, 6.3); ctx.fill();
    ctx.beginPath(); ctx.arc(0.055, -0.65, 0.026, 0, 6.3); ctx.fill();
    ctx.strokeStyle = '#241a14';
    ctx.lineWidth = 0.024;
    ctx.beginPath(); ctx.arc(0, -0.62, 0.06, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();

    if (!b.delivered) {
      var a = Math.sin(t) * 0.5;
      ctx.save();
      ctx.translate(0.2, -0.42);
      ctx.rotate(-0.9 + a);
      ctx.strokeStyle = '#d9a06b';
      ctx.lineWidth = 0.07;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -0.28); ctx.stroke();
      ctx.fillStyle = '#d9a06b';
      ctx.beginPath(); ctx.arc(0, -0.31, 0.055, 0, 6.3); ctx.fill();
      ctx.restore();
      // tea glass
      ctx.fillStyle = 'rgba(255,236,190,.9)';
      ctx.fillRect(-0.32, -0.36, 0.11, 0.15);
      ctx.fillStyle = 'rgba(150,90,30,.9)';
      ctx.fillRect(-0.3, -0.29, 0.07, 0.07);

      // shout bubble
      ctx.font = 'bold 0.26px "Cairo",sans-serif';
      var tw = ctx.measureText(b.shout).width;
      var bw = tw + 0.34;
      var bx = -bw / 2, by = -1.16 + Math.sin(G.time * 0.09 + b.ph) * 0.03;
      ctx.fillStyle = 'rgba(253,246,230,.95)';
      if (ctx.roundRect) {
        ctx.beginPath(); ctx.roundRect(bx, by, bw, 0.4, 0.14); ctx.fill();
      } else ctx.fillRect(bx, by, bw, 0.4);
      ctx.beginPath();
      ctx.moveTo(-0.09, by + 0.4); ctx.lineTo(0, by + 0.52); ctx.lineTo(0.09, by + 0.4);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#3a2a1e';
      ctx.textAlign = 'center';
      ctx.fillText(b.shout, 0, by + 0.29);
    } else {
      ctx.fillStyle = '#7ef0b0';
      ctx.font = 'bold 0.34px "Cairo",sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('✓', 0, -0.9);
    }
    ctx.restore();
  }

  /* ---------------- stages ---------------- */
  var STAGES = [
    {
      key: 'city', name: 'وسط البلد', sub: 'أسطح وسط البلد بالليل',
      sky: ['#060d1e', '#12203b', '#2a2a49', '#5a3b4a'],
      ground: ['#4d576d', '#414b60', '#333d52', '#242c3d'],
      accent: '#ffd166', second: '#2ec4b6',
      obstacles: ['cat', 'crate', 'hole', 'line', 'cart'],
      base: 9.2, len: 360
    },
    {
      key: 'rock', name: 'المقطم', sub: 'صخور وجبل المقطم',
      sky: ['#0a0f1c', '#2a2030', '#4a3230', '#7a4a34'],
      ground: ['#6b5545', '#54412f', '#3d2f22', '#2a2018'],
      accent: '#ffb066', second: '#8fd0c0',
      obstacles: ['rock', 'crate', 'hole', 'line', 'cat'],
      base: 10.6, len: 380
    },
    {
      key: 'water', name: 'القناطر', sub: 'النيل والقناطر الخيرية',
      sky: ['#06121f', '#0e2438', '#1d3b4a', '#4a5a5a'],
      ground: ['#5a6470', '#454f5c', '#333c48', '#242c36'],
      accent: '#ffd166', second: '#5fd6d0',
      obstacles: ['pot', 'net', 'boat', 'water', 'crate'],
      base: 11.8, len: 400
    },
    {
      key: 'field', name: 'الأراضي الزراعية', sub: 'حقول وترع',
      sky: ['#08111c', '#16261f', '#2b3a26', '#4a4a2e'],
      ground: ['#5b6042', '#474c31', '#343824', '#242718'],
      accent: '#ffd166', second: '#8fd06a',
      obstacles: ['hay', 'scare', 'canal', 'cart', 'crate'],
      base: 13.0, len: 420
    },
    {
      key: 'dune', name: 'الصحراء', sub: 'رمال وكثبان',
      sky: ['#0b1220', '#242436', '#4a3a3a', '#7a5a44'],
      ground: ['#8a6f4e', '#6f5738', '#54402a', '#3a2c1c'],
      accent: '#ffcf7a', second: '#e0a52a',
      obstacles: ['dune', 'camel', 'rock', 'sand', 'crate'],
      base: 14.2, len: 440
    },
    {
      key: 'pyramid', name: 'الأهرامات', sub: 'الهرم وأبو الهول',
      sky: ['#0a1020', '#2a2434', '#5a4038', '#8a5a3a'],
      ground: ['#9a8058', '#7d6544', '#5e4c31', '#40331f'],
      accent: '#ffd166', second: '#ffb066',
      obstacles: ['stone', 'rope', 'sphinx', 'pit', 'rock'],
      base: 15.4, len: 460
    }
  ];

  function stage() {
    var i = Math.floor(G.stage);
    if (!isFinite(i) || i < 0) i = 0;
    return STAGES[Math.min(i, STAGES.length - 1)];
  }

  /* ---------------- side scenery per stage ---------------- */
  function drawSidesStage() {
    var st = stage();
    if (st.key === 'city') return drawCitySides();
    if (st.key === 'rock') return drawRockSides();
    if (st.key === 'water') return drawWaterSides();
    if (st.key === 'field') return drawFieldSides();
    if (st.key === 'dune') return drawDuneSides();
    return drawPyramidSides();
  }

  function drawRockSides() {
    var travel = G.travelled, SEG = 8;
    var first = Math.floor(travel / SEG);
    for (var side = -1; side <= 1; side += 2) {
      for (var n = 0; n < 6; n++) {
        var idx = first + n;
        var z1 = Math.max(1.2, idx * SEG - travel + 1.4);
        var z2 = z1 + SEG - 0.5;
        var seed = idx * 9.1 + (side > 0 ? 21.3 : 4.7);
        var h = 5 + hash(seed) * 9;
        var inset = 2.5 + hash(seed + 2.2) * 0.8;
        var xIn = side * inset;
        ctx.fillStyle = hash(seed + 3.3) > 0.5 ? '#4a3a2c' : '#3d3025';
        ctx.beginPath();
        ctx.moveTo(sx(xIn, z1), sy(h, z1));
        ctx.lineTo(sx(xIn, z2), sy(h * (0.7 + hash(seed + 5.1) * 0.5), z2));
        ctx.lineTo(sx(xIn, z2), sy(-2, z2));
        ctx.lineTo(sx(xIn, z1), sy(-2, z1));
        ctx.closePath();
        ctx.fill();
        // rock striations
        ctx.strokeStyle = 'rgba(255,180,110,.18)';
        ctx.lineWidth = 1;
        for (var r = 0; r < 3; r++) {
          var yy = h * (0.3 + r * 0.25);
          ctx.beginPath();
          ctx.moveTo(sx(xIn, z1), sy(yy, z1));
          ctx.lineTo(sx(xIn, z2), sy(yy * 0.9, z2));
          ctx.stroke();
        }
      }
    }
  }

  function drawWaterSides() {
    var travel = G.travelled;
    // water on both sides with shimmering reflections
    for (var side = -1; side <= 1; side += 2) {
      var xIn = side * 2.5;
      var g = ctx.createLinearGradient(0, HORIZON, 0, H);
      g.addColorStop(0, '#123040');
      g.addColorStop(1, '#0a1c28');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(sx(xIn, 1.2), sy(-0.2, 1.2));
      ctx.lineTo(sx(xIn, 70), sy(-0.2, 70));
      ctx.lineTo(sx(xIn * 3, 70), sy(-0.2, 70));
      ctx.lineTo(sx(xIn * 3, 1.2), sy(-0.2, 1.2));
      ctx.closePath();
      ctx.fill();
      // shimmer
      for (var i = 0; i < 14; i++) {
        var z = 2 + ((i * 4.7 + travel * 0.5) % 40);
        var a = 0.10 + hash(i + side * 3) * 0.18;
        ctx.fillStyle = 'rgba(120,220,220,' + a + ')';
        var px = sx(xIn + side * (0.3 + hash(i * 2.2) * 1.6), z);
        var py = sy(-0.2, z);
        var s = zscale(z);
        ctx.fillRect(px, py, s * 0.7, Math.max(1, s * 0.03));
      }
      // palms along the bank
      var first = Math.floor(travel / 11);
      for (var n = 0; n < 3; n++) {
        var idx = first + n;
        var z2 = idx * 11 - travel + 5;
        if (z2 < 2.5 || z2 > 34) continue;
        var s2 = zscale(z2);
        var bx = sx(side * 2.2, z2), by = sy(0, z2);
        ctx.strokeStyle = '#3a2c1c';
        ctx.lineWidth = Math.max(1, s2 * 0.06);
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.quadraticCurveTo(bx + side * s2 * 0.1, by - s2 * 1.6, bx + side * s2 * 0.05, by - s2 * 3.2);
        ctx.stroke();
        for (var f = 0; f < 5; f++) {
          var ang = -Math.PI / 2 + (f - 2) * 0.55;
          ctx.strokeStyle = f % 2 ? '#2f7a4e' : '#276a44';
          ctx.lineWidth = Math.max(1, s2 * 0.05);
          ctx.beginPath();
          ctx.moveTo(bx + side * s2 * 0.05, by - s2 * 3.2);
          ctx.quadraticCurveTo(
            bx + side * s2 * 0.05 + Math.cos(ang) * s2 * 0.9,
            by - s2 * 3.2 + Math.sin(ang) * s2 * 0.7,
            bx + side * s2 * 0.05 + Math.cos(ang) * s2 * 1.5,
            by - s2 * 3.2 + Math.sin(ang) * s2 * 0.7 + s2 * 0.4);
          ctx.stroke();
        }
      }
    }
  }

  function drawFieldSides() {
    var travel = G.travelled;
    for (var side = -1; side <= 1; side += 2) {
      var xIn = side * 2.4;
      // green field band
      var g = ctx.createLinearGradient(0, HORIZON, 0, H);
      g.addColorStop(0, '#2a3d22');
      g.addColorStop(1, '#16240f');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(sx(xIn, 1.2), sy(-0.3, 1.2));
      ctx.lineTo(sx(xIn, 70), sy(-0.3, 70));
      ctx.lineTo(sx(xIn * 4, 70), sy(-0.3, 70));
      ctx.lineTo(sx(xIn * 4, 1.2), sy(-0.3, 1.2));
      ctx.closePath();
      ctx.fill();
      // crop rows
      for (var i = 0; i < 18; i++) {
        var z = 2 + ((i * 2.4 + travel * 0.9) % 34);
        var s = zscale(z);
        var px = sx(xIn + side * 0.2, z);
        ctx.strokeStyle = 'rgba(143,208,106,.35)';
        ctx.lineWidth = Math.max(1, s * 0.05);
        ctx.beginPath();
        ctx.moveTo(px, sy(0, z));
        ctx.lineTo(px + side * s * 0.25, sy(0, z) - s * 0.5);
        ctx.stroke();
      }
      // palm clusters
      var first = Math.floor(travel / 13);
      for (var n = 0; n < 2; n++) {
        var idx = first + n;
        var z2 = idx * 13 - travel + 6;
        if (z2 < 3 || z2 > 30) continue;
        var s2 = zscale(z2);
        var bx = sx(side * 2.5, z2), by = sy(0, z2);
        ctx.strokeStyle = '#4a3a22';
        ctx.lineWidth = Math.max(1, s2 * 0.07);
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + side * s2 * 0.1, by - s2 * 2.8); ctx.stroke();
        for (var f = 0; f < 5; f++) {
          var ang = -Math.PI / 2 + (f - 2) * 0.5;
          ctx.strokeStyle = '#2f7a4e';
          ctx.lineWidth = Math.max(1, s2 * 0.06);
          ctx.beginPath();
          ctx.moveTo(bx + side * s2 * 0.1, by - s2 * 2.8);
          ctx.quadraticCurveTo(bx + side * s2 * 0.1 + Math.cos(ang) * s2 * 1.1,
            by - s2 * 2.8 + Math.sin(ang) * s2 * 0.8,
            bx + side * s2 * 0.1 + Math.cos(ang) * s2 * 1.7,
            by - s2 * 2.8 + Math.sin(ang) * s2 * 0.8 + s2 * 0.4);
          ctx.stroke();
        }
      }
    }
  }

  function drawDuneSides() {
    var travel = G.travelled;
    for (var side = -1; side <= 1; side += 2) {
      var first = Math.floor(travel / 14);
      for (var n = 0; n < 4; n++) {
        var idx = first + n;
        var z = idx * 14 - travel + 4;
        if (z < 2 || z > 50) continue;
        var s = zscale(z);
        var bx = sx(side * (2.6 + hash(idx + side) * 1.2), z);
        var by = sy(0, z);
        var h = (1.4 + hash(idx * 3.3) * 2.2) * s;
        var w = (3.4 + hash(idx * 5.1) * 2.4) * s;
        var g = ctx.createLinearGradient(bx, by - h, bx, by);
        g.addColorStop(0, '#c39a63');
        g.addColorStop(1, '#6f5738');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(bx - w / 2, by);
        ctx.quadraticCurveTo(bx - w * 0.2, by - h * 1.15, bx + w * 0.15, by - h * 0.72);
        ctx.quadraticCurveTo(bx + w * 0.45, by - h * 0.4, bx + w / 2, by);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,220,160,.25)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(bx - w * 0.2, by - h * 0.9);
        ctx.quadraticCurveTo(bx + w * 0.15, by - h * 0.7, bx + w * 0.42, by - h * 0.35);
        ctx.stroke();
      }
    }
  }

  function drawPyramidSides() {
    var travel = G.travelled;
    var baseY = HORIZON + 4;
    // three pyramids on the horizon, parallax
    var off = (travel * 0.25) % 420;
    for (var i = 0; i < 4; i++) {
      var px = -60 + i * 150 - off;
      var h = 70 + (i % 3) * 26;
      var w = h * 1.7;
      ctx.fillStyle = '#3a2c22';
      ctx.beginPath();
      ctx.moveTo(px, baseY);
      ctx.lineTo(px + w / 2, baseY - h);
      ctx.lineTo(px + w, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,209,102,.18)';
      ctx.beginPath();
      ctx.moveTo(px + w / 2, baseY - h);
      ctx.lineTo(px + w, baseY);
      ctx.lineTo(px + w * 0.62, baseY);
      ctx.closePath();
      ctx.fill();
    }
    // sphinx silhouette on the near left
    var s = 1;
    ctx.fillStyle = '#2e241c';
    ctx.beginPath();
    ctx.ellipse(W * 0.12, baseY - 14, 46, 16, 0, 0, 6.3);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(W * 0.12 + 40, baseY - 30, 12, 0, 6.3);
    ctx.fill();
    ctx.fillRect(W * 0.12 + 34, baseY - 30, 20, 14);
  }

  /* ---------------- stage obstacles ---------------- */
  var NEW_KINDS = { rock: 1, pot: 1, net: 1, boat: 1, water: 1, hay: 1, scare: 1, canal: 1, dune: 1, camel: 1, sand: 1, stone: 1, rope: 1, sphinx: 1, pit: 1 };

  function drawOb(o, x, y, s) {
    if (NEW_KINDS[o.kind]) drawObstacleNew(o, x, y, s);
    else drawObstacle(o, x, y, s);
  }

  function drawObstacleNew(o, x, y, s) {
    var t = G.time;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);

    if (o.kind === 'rock') {
      ctx.fillStyle = '#5a4a3c';
      ctx.beginPath();
      ctx.moveTo(-0.42, 0);
      ctx.lineTo(-0.3, -0.5);
      ctx.lineTo(-0.05, -0.68);
      ctx.lineTo(0.22, -0.52);
      ctx.lineTo(0.4, -0.18);
      ctx.lineTo(0.34, 0);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#6e5b49';
      ctx.beginPath();
      ctx.moveTo(-0.3, -0.5); ctx.lineTo(-0.05, -0.68); ctx.lineTo(0.1, -0.4);
      ctx.lineTo(-0.12, -0.28); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,180,110,.28)';
      ctx.lineWidth = 0.02;
      ctx.beginPath(); ctx.moveTo(-0.05, -0.66); ctx.lineTo(-0.02, -0.3); ctx.stroke();
    } else if (o.kind === 'pot') {
      ctx.fillStyle = '#a0522d';
      ctx.beginPath();
      ctx.moveTo(-0.24, 0); ctx.lineTo(0.24, 0);
      ctx.lineTo(0.18, -0.6); ctx.lineTo(-0.18, -0.6);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#8a4423';
      ctx.beginPath(); ctx.ellipse(0, -0.6, 0.18, 0.06, 0, 0, 6.3); ctx.fill();
      ctx.fillStyle = 'rgba(255,209,102,.5)';
      ctx.fillRect(-0.2, -0.34, 0.4, 0.04);
    } else if (o.kind === 'net') {
      ctx.strokeStyle = '#6b4a2c';
      ctx.lineWidth = 0.06;
      ctx.beginPath();
      ctx.moveTo(-0.5, 0); ctx.lineTo(-0.5, -1.1);
      ctx.moveTo(0.5, 0); ctx.lineTo(0.5, -1.1);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(210,230,230,.65)';
      ctx.lineWidth = 0.02;
      for (var i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(-0.5 + i * 0.2, -1.05);
        ctx.lineTo(-0.5 + i * 0.2 + 0.08, -0.55);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-0.55, -1.0 + (i + 2) * 0.1);
        ctx.lineTo(0.55, -1.0 + (i + 2) * 0.1);
        ctx.stroke();
      }
    } else if (o.kind === 'boat') {
      ctx.fillStyle = '#2a3a4a';
      ctx.beginPath();
      ctx.moveTo(-0.55, 0);
      ctx.quadraticCurveTo(-0.5, -0.5, 0, -0.55);
      ctx.quadraticCurveTo(0.5, -0.5, 0.55, 0);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#7a4a2c';
      ctx.fillRect(-0.03, -1.25, 0.06, 0.72);
      ctx.fillStyle = '#f5f0e3';
      ctx.beginPath();
      ctx.moveTo(0.03, -1.2); ctx.lineTo(0.42, -0.72); ctx.lineTo(0.03, -0.72);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,209,102,.35)';
      ctx.lineWidth = 0.02;
      ctx.beginPath(); ctx.moveTo(-0.5, -0.12); ctx.lineTo(0.5, -0.12); ctx.stroke();
    } else if (o.kind === 'water') {
      ctx.fillStyle = '#0b2230';
      ctx.beginPath(); ctx.ellipse(0, 0, 0.44, 0.17, 0, 0, 6.3); ctx.fill();
      ctx.strokeStyle = 'rgba(95,214,208,.55)';
      ctx.lineWidth = 0.025;
      for (var w = 0; w < 3; w++) {
        ctx.beginPath();
        ctx.ellipse(0, 0, 0.3 + w * 0.06, 0.11 + w * 0.025, 0, 0, 6.3);
        ctx.stroke();
      }
    } else if (o.kind === 'hay') {
      ctx.fillStyle = '#c9a24a';
      ctx.beginPath();
      ctx.moveTo(-0.36, 0); ctx.lineTo(-0.28, -0.62);
      ctx.lineTo(0.28, -0.62); ctx.lineTo(0.36, 0);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(120,90,30,.5)';
      ctx.lineWidth = 0.02;
      for (var h = 0; h < 5; h++) {
        ctx.beginPath();
        ctx.moveTo(-0.3 + h * 0.15, -0.6); ctx.lineTo(-0.32 + h * 0.15, -0.02);
        ctx.stroke();
      }
    } else if (o.kind === 'scare') {
      ctx.strokeStyle = '#5a4326';
      ctx.lineWidth = 0.07;
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(0, -1.25);
      ctx.moveTo(-0.45, -0.95); ctx.lineTo(0.45, -0.95);
      ctx.stroke();
      ctx.fillStyle = '#8a5a33';
      ctx.beginPath();
      ctx.moveTo(-0.2, -0.72); ctx.lineTo(0.2, -0.72);
      ctx.lineTo(0.16, -1.02); ctx.lineTo(-0.16, -1.02);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#d9c08a';
      ctx.beginPath(); ctx.arc(0, -1.12, 0.14, 0, 6.3); ctx.fill();
      ctx.fillStyle = '#3a2a1e';
      ctx.beginPath(); ctx.arc(-0.05, -1.13, 0.02, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(0.05, -1.13, 0.02, 0, 6.3); ctx.fill();
    } else if (o.kind === 'canal') {
      ctx.fillStyle = '#0e2a2a';
      ctx.beginPath(); ctx.ellipse(0, 0, 0.5, 0.2, 0, 0, 6.3); ctx.fill();
      ctx.strokeStyle = 'rgba(143,208,106,.45)';
      ctx.lineWidth = 0.03;
      ctx.beginPath(); ctx.ellipse(0, 0, 0.5, 0.2, 0, 0, 6.3); ctx.stroke();
    } else if (o.kind === 'dune' || o.kind === 'sand') {
      var g2 = ctx.createLinearGradient(0, -0.4, 0, 0);
      g2.addColorStop(0, '#d8b075');
      g2.addColorStop(1, '#8a6a44');
      ctx.fillStyle = g2;
      ctx.beginPath();
      ctx.moveTo(-0.5, 0);
      ctx.quadraticCurveTo(-0.1, -0.5, 0.5, 0);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,230,180,.4)';
      ctx.lineWidth = 0.02;
      ctx.beginPath();
      ctx.moveTo(-0.3, -0.12);
      ctx.quadraticCurveTo(0, -0.36, 0.3, -0.1);
      ctx.stroke();
    } else if (o.kind === 'camel') {
      ctx.fillStyle = '#8a6a44';
      ctx.beginPath(); ctx.ellipse(0, -0.62, 0.36, 0.2, 0, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.ellipse(-0.1, -0.78, 0.16, 0.12, 0, 0, 6.3); ctx.fill();
      ctx.strokeStyle = '#8a6a44';
      ctx.lineWidth = 0.08;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-0.28, -0.5); ctx.lineTo(-0.3, 0);
      ctx.moveTo(-0.05, -0.5); ctx.lineTo(-0.03, 0);
      ctx.moveTo(0.2, -0.52); ctx.lineTo(0.22, 0);
      ctx.moveTo(0.3, -0.52); ctx.lineTo(0.32, 0);
      ctx.stroke();
      // neck + head
      ctx.lineWidth = 0.1;
      ctx.beginPath();
      ctx.moveTo(0.3, -0.66);
      ctx.quadraticCurveTo(0.48, -0.8, 0.42, -1.05);
      ctx.stroke();
      ctx.fillStyle = '#8a6a44';
      ctx.beginPath(); ctx.ellipse(0.46, -1.1, 0.12, 0.07, 0.2, 0, 6.3); ctx.fill();
      ctx.strokeStyle = '#6b4a2c';
      ctx.lineWidth = 0.03;
      ctx.beginPath(); ctx.moveTo(-0.36, -0.7); ctx.lineTo(-0.46, -0.55); ctx.stroke();
    } else if (o.kind === 'stone') {
      ctx.fillStyle = '#9a8560';
      ctx.fillRect(-0.4, -0.62, 0.8, 0.62);
      ctx.fillStyle = '#b09a72';
      ctx.fillRect(-0.37, -0.58, 0.74, 0.16);
      ctx.strokeStyle = 'rgba(60,45,25,.5)';
      ctx.lineWidth = 0.025;
      for (var b = 1; b < 3; b++) {
        ctx.beginPath(); ctx.moveTo(-0.4, -0.62 + b * 0.2); ctx.lineTo(0.4, -0.62 + b * 0.2); ctx.stroke();
      }
      ctx.beginPath(); ctx.moveTo(0, -0.62); ctx.lineTo(0, 0); ctx.stroke();
    } else if (o.kind === 'rope') {
      ctx.strokeStyle = '#6b4a2c';
      ctx.lineWidth = 0.07;
      ctx.beginPath();
      ctx.moveTo(-0.5, 0); ctx.lineTo(-0.5, -1.1);
      ctx.moveTo(0.5, 0); ctx.lineTo(0.5, -1.1);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(230,220,190,.7)';
      ctx.lineWidth = 0.03;
      ctx.beginPath();
      ctx.moveTo(-0.5, -1.0);
      ctx.quadraticCurveTo(0, -0.86, 0.5, -1.0);
      ctx.stroke();
      ctx.fillStyle = '#e0554f';
      for (var f2 = 0; f2 < 3; f2++) {
        ctx.fillRect(-0.36 + f2 * 0.24, -0.95, 0.16, 0.3);
      }
    } else if (o.kind === 'sphinx') {
      ctx.fillStyle = '#7d6544';
      ctx.beginPath(); ctx.ellipse(0, -0.5, 0.5, 0.22, 0, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.ellipse(0.34, -0.78, 0.2, 0.18, 0, 0, 6.3); ctx.fill();
      ctx.fillStyle = '#6b563a';
      ctx.beginPath();
      ctx.moveTo(0.2, -0.95); ctx.lineTo(0.56, -0.95);
      ctx.lineTo(0.52, -0.72); ctx.lineTo(0.24, -0.72);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#4a3a26';
      ctx.beginPath(); ctx.arc(0.38, -0.8, 0.03, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(0.48, -0.8, 0.03, 0, 6.3); ctx.fill();
    } else {
      // pit
      ctx.fillStyle = '#04070d';
      ctx.beginPath(); ctx.ellipse(0, 0, 0.46, 0.17, 0, 0, 6.3); ctx.fill();
      ctx.strokeStyle = 'rgba(255,209,102,.45)';
      ctx.lineWidth = 0.03;
      ctx.beginPath(); ctx.ellipse(0, -0.01, 0.46, 0.17, 0, 0, 6.3); ctx.stroke();
    }
    ctx.restore();
  }

  /* ---------------- particles + toasts ---------------- */
  function drawParticles() {
    for (var i = 0; i < G.particles.length; i++) {
      var p = G.particles[i];
      ctx.save();
      if (p.ring) {
        ctx.globalAlpha = p.life * 0.7;
        ctx.strokeStyle = 'rgba(' + p.col + ',' + (p.life * 0.8) + ')';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.3); ctx.stroke();
      } else {
        ctx.globalAlpha = p.life;
        ctx.fillStyle = 'rgba(' + p.col + ',' + p.life + ')';
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * p.life, 0, 6.3); ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawToasts() {
    for (var i = 0; i < G.toasts.length; i++) {
      var t = G.toasts[i];
      ctx.save();
      ctx.globalAlpha = Math.min(1, t.life * 1.6);
      ctx.font = 'bold 18px "Cairo",sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(20,20,30,.55)';
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.col;
      ctx.fillText(t.text, t.x, t.y);
      ctx.restore();
    }
  }

  /* ---------------- HUD ---------------- */
  function drawHUD() {
    var st = stage();
    ctx.save();
    // distance, gold, big
    ctx.fillStyle = 'rgba(8,14,26,.42)';
    if (ctx.roundRect) {
      ctx.beginPath(); ctx.roundRect(W - 16 - 132, 12, 132, 46, 16); ctx.fill();
    } else ctx.fillRect(W - 148, 12, 132, 46);
    ctx.textAlign = 'right';
    ctx.font = '800 30px "Cairo",sans-serif';
    ctx.fillStyle = st.accent;
    ctx.shadowColor = 'rgba(255,180,60,.55)';
    ctx.shadowBlur = 12;
    ctx.fillText(String(Math.floor(G.dist)), W - 16 - 46, 46);
    ctx.shadowBlur = 0;
    ctx.font = '700 13px "Cairo",sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,.72)';
    ctx.fillText('متر', W - 28, 46);

    // medals
    ctx.fillStyle = 'rgba(8,14,26,.42)';
    if (ctx.roundRect) {
      ctx.beginPath(); ctx.roundRect(16, 12, 84, 46, 16); ctx.fill();
    } else ctx.fillRect(16, 12, 84, 46);
    ctx.save();
    ctx.translate(38, 35);
    ctx.fillStyle = '#ffd166';
    ctx.beginPath(); ctx.arc(0, 0, 10, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#e0a52a';
    ctx.beginPath(); ctx.arc(0, 0, 7.4, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#fff0b8';
    ctx.beginPath(); ctx.arc(-2.6, -2.6, 2.2, 0, 6.3); ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(56, 44);
    var pulse = 1 + Math.max(0, G.medalPulse) * 0.35;
    ctx.scale(pulse, pulse);
    ctx.textAlign = 'left';
    ctx.font = '800 22px "Cairo",sans-serif';
    ctx.fillStyle = G.medalPulse > 0.15 ? '#fff8e1' : st.accent;
    ctx.fillText(String(G.medals), 0, 0);
    ctx.restore();

    ctx.restore();
  }

  /* ---------------- update ---------------- */
  function update() {
    G.time++;
    var st = stage();
    var dt = 1 / 60;

    if (G.state === 'menu') {
      G.travelled += 3;
      G.phase += 0.2;
      return;
    }

    if (G.state === 'intro') {
      G.introT -= dt;
      G.travelled += G.speed * 0.35;
      G.phase += 0.15;
      if (G.introT <= 0) {
        G.state = 'play';
        var el = document.getElementById('stageIntro');
        if (el) el.classList.add('hidden');
      }
      return;
    }

    if (G.state !== 'play') {
      G.travelled += G.speed * 0.2;
      return;
    }

    // speed: base per stage, ramps inside the stage
    var base = st.base + G.stage * 0.9;
    var ramp = Math.min(6.5, G.dist * 0.012);
    G.speed = base + ramp;
    G.travelled += G.speed * dt * 6;
    G.dist = G.travelled / 6;
    G.score = G.dist + G.medals * 6 + G.deliveries * 30;

    // lane easing
    G.targetX = G.lane * LANE_W;
    G.x += (G.targetX - G.x) * 0.28;
    G.camOff += ((G.x * -0.5) - G.camOff) * 0.1;

    // jump physics
    if (G.air) {
      G.vy -= 22 * dt;
      G.y += G.vy * dt;
      if (G.y <= 0) {
        G.y = 0; G.vy = 0; G.air = false; G.jumps = 0; G.sq = 0.74;
        puff();
      }
    }
    if (G.slide > 0) G.slide = Math.max(0, G.slide - dt);
    G.phase += (0.32 * G.speed) / 9;

    // squash & stretch easing
    G.sq += (1 - G.sq) * 0.18;
    G.lean = G.air ? clamp(-G.vy * 0.02, -0.16, 0.2) : 0;
    if (G.medalPulse > 0) G.medalPulse -= 0.06;

    // motion trail
    if (G.air) {
      G.trail.unshift({ x: G.x, y: G.y, sq: G.sq });
      if (G.trail.length > 5) G.trail.pop();
    } else if (G.trail.length) {
      G.trail.pop();
    }

    // spawns
    var gap = Math.max(7.5, 17 - G.dist * 0.012 - G.stage * 1.1);
    G.sinceObs += G.speed * dt;
    if (G.sinceObs > gap) { G.sinceObs = 0; spawnObstacle(); }
    G.sinceMedal += G.speed * dt;
    if (G.sinceMedal > 13) { G.sinceMedal = 0; spawnMedals(); }
    G.sinceBalcony += G.speed * dt;
    if (G.sinceBalcony > 26) { G.sinceBalcony = 0; spawnBalcony(); }

    // move everything toward the camera
    var dz = G.speed * dt;
    var i, o;
    for (i = G.obstacles.length - 1; i >= 0; i--) {
      o = G.obstacles[i];
      o.z -= dz;
      if (o.z < 0.9) { G.obstacles.splice(i, 1); continue; }
      if (Math.abs(o.z - PLAYER_Z) < 0.55 && o.lane === G.lane) {
        if (!clears(o)) { crash(); return; }
      }
    }
    for (i = G.medalsArr.length - 1; i >= 0; i--) {
      var m = G.medalsArr[i];
      m.z -= dz;
      if (m.z < 0.9) { G.medalsArr.splice(i, 1); continue; }
      if (!m.taken && Math.abs(m.z - PLAYER_Z) < 0.55 && m.lane === G.lane) {
        if (Math.abs(G.y - m.y) < 0.85) {
          m.taken = true;
          G.medals++;
          G.medalPulse = 1;
          G.score += 6;
          var px = sx(m.lane * LANE_W, m.z), py = sy(m.y, m.z);
          sparkle(px, py);
          A.medal();
          G.medalsArr.splice(i, 1);
        }
      }
    }
    for (i = G.balconies.length - 1; i >= 0; i--) {
      var b = G.balconies[i];
      b.z -= dz;
      if (b.z < 0.9) { G.balconies.splice(i, 1); continue; }
      if (!b.delivered && Math.abs(b.z - PLAYER_Z) < 0.8 && G.lane === b.side && G.air) {
        b.delivered = true;
        G.deliveries++;
        G.score += 30;
        var bx = sx(b.side * (LANE_W * 1.5 + 0.5), b.z), by = sy(b.y, b.z);
        sparkle(bx, by, '150,240,180');
        A.deliver();
        toast('تسليم', bx, by - 46, '#7ef0b0');
      }
    }

    // stage progression
    if (G.dist >= G.stageEnd) {
      if (G.stage < STAGES.length - 1) {
        G.stage++;
        G.stageEnd = G.dist + STAGES[G.stage].len;
        G.sinceObs = 0;
        showStageIntro(G.stage);
      } else {
        G.stageEnd = G.dist + 500;
      }
      var bestStage = parseInt(store('mandoob_stage') || '0', 10) || 0;
      if (G.stage > bestStage) store('mandoob_stage', String(G.stage));
    }

    // particles
    var alive = [];
    for (var j = 0; j < G.particles.length; j++) {
      var q = G.particles[j];
      q.life -= 0.028;
      if (q.ring) q.r += 2.4;
      else { q.x += q.vx; q.y += q.vy; q.vy += 0.06; q.vx *= 0.985; }
      if (q.life > 0) alive.push(q);
    }
    G.particles = alive;

    var at = [];
    for (var k = 0; k < G.toasts.length; k++) {
      var t = G.toasts[k];
      t.life -= 0.016; t.y -= 0.5;
      if (t.life > 0) at.push(t);
    }
    G.toasts = at;

    if (G.shake > 0) G.shake *= 0.87;
    if (G.flash > 0) G.flash -= 0.05;
  }

  function clears(o) {
    var k = o.kind;
    if (k === 'hole' || k === 'water' || k === 'canal' || k === 'pit') return G.y > 0.18;
    if (k === 'line' || k === 'net' || k === 'rope' || k === 'scare') return G.slide > 0;
    if (k === 'cart' || k === 'boat' || k === 'camel' || k === 'sphinx' || k === 'stone') return false;
    return G.y > 0.6;
  }

  /* ---------------- render ---------------- */
  function render() {
    ctx.setTransform(view.scale, 0, 0, view.scale, 0, 0);
    ctx.clearRect(0, 0, W, H);

    ctx.save();
    if (G.shake > 0.4) ctx.translate(rnd(-G.shake, G.shake) * 0.5, rnd(-G.shake, G.shake) * 0.5);
    ctx.translate(G.camOff, 0);

    drawSky();
    drawFar();
    drawRoof();
    drawSidesStage();
    if (stage().key === 'city') drawDecor();

    var items = [];
    var i;
    for (i = 0; i < G.obstacles.length; i++) items.push({ z: G.obstacles[i].z, t: 'o', d: G.obstacles[i] });
    for (i = 0; i < G.medalsArr.length; i++) items.push({ z: G.medalsArr[i].z, t: 'm', d: G.medalsArr[i] });
    for (i = 0; i < G.balconies.length; i++) items.push({ z: G.balconies[i].z, t: 'b', d: G.balconies[i] });
    items.sort(function (a, b) { return b.z - a.z; });

    for (i = 0; i < items.length; i++) {
      var it = items[i], d = it.d;
      if (it.z < 1.0) continue;
      if (it.t === 'o') {
        drawOb(d, sx(d.lane * LANE_W, d.z), sy(0, d.z), zscale(d.z));
      } else if (it.t === 'm') {
        drawMedal(d, sx(d.lane * LANE_W, d.z), sy(d.y, d.z), zscale(d.z));
      } else {
        drawBalcony(d, sx(d.side * (LANE_W * 1.5 + 0.55), d.z), sy(d.y, d.z), zscale(d.z));
      }
    }

    drawRunner();
    drawParticles();
    drawToasts();
    ctx.restore();

    if (G.state === 'play' || G.state === 'intro' || G.state === 'over') drawHUD();

    if (G.flash > 0) {
      ctx.fillStyle = 'rgba(220,60,40,' + (G.flash * 0.35) + ')';
      ctx.fillRect(0, 0, W, H);
    }
  }

  /* ---------------- flow ---------------- */
  var elMenu = document.getElementById('menu');
  var elOver = document.getElementById('over');
  var elIntro = document.getElementById('stageIntro');
  var elMenuBest = document.getElementById('menuBest');
  var elOverScore = document.getElementById('overScore');
  var elOverDist = document.getElementById('overDist');
  var elOverDeliv = document.getElementById('overDeliv');
  var elOverBest = document.getElementById('overBest');
  var elOverStage = document.getElementById('overStage');
  var elMute = document.getElementById('mute');
  var elMuteIcon = document.getElementById('muteIcon');

  function refreshBest() {
    if (elMenuBest) elMenuBest.textContent = G.best;
    if (elOverBest) elOverBest.textContent = G.best;
  }

  function startGame() {
    var best = G.best, bestDist = G.bestDist;
    G = newGame();
    G.best = best; G.bestDist = bestDist;
    G.state = 'play';
    G.stage = 0;
    G.stageEnd = STAGES[0].len;
    if (elMenu) elMenu.classList.add('hidden');
    if (elOver) elOver.classList.add('hidden');
    if (elIntro) elIntro.classList.add('hidden');
    A.resume();
    A.music(true);
  }

  function showStageIntro(idx) {
    var st = STAGES[idx];
    G.state = 'intro';
    G.introT = 2.1;
    if (elIntro) {
      var num = document.getElementById('stageNum');
      var nm = document.getElementById('stageName');
      var sb = document.getElementById('stageSub');
      var nums = ['المرحلة الأولى', 'المرحلة التانية', 'المرحلة التالتة', 'المرحلة الرابعة', 'المرحلة الخامسة', 'المرحلة السادسة'];
      if (num) num.textContent = nums[idx] || ('المرحلة ' + (idx + 1));
      if (nm) nm.textContent = st.name;
      if (sb) sb.textContent = st.sub;
      elIntro.classList.remove('hidden');
      elIntro.classList.remove('pop');
      void elIntro.offsetWidth;
      elIntro.classList.add('pop');
    }
  }

  function crash() {
    if (G.state !== 'play') return;
    G.state = 'over';
    G.shake = 16;
    G.flash = 1;
    A.hit();
    A.music(false);
    var sc = Math.floor(G.score);
    if (sc > G.best) { G.best = sc; store('mandoob_best', String(sc)); }
    if (G.dist > G.bestDist) { G.bestDist = Math.floor(G.dist); store('mandoob_bestdist', String(G.bestDist)); }
    if (elOverScore) elOverScore.textContent = sc;
    if (elOverDist) elOverDist.textContent = Math.floor(G.dist) + ' م';
    if (elOverDeliv) elOverDeliv.textContent = G.deliveries;
    if (elOverStage) elOverStage.textContent = STAGES[G.stage].name;
    refreshBest();
    setTimeout(function () {
      if (G.state === 'over' && elOver) elOver.classList.remove('hidden');
    }, 400);
  }

  var b1 = document.getElementById('startBtn');
  var b2 = document.getElementById('againBtn');
  if (b1) b1.addEventListener('click', function (e) { e.stopPropagation(); startGame(); });
  if (b2) b2.addEventListener('click', function (e) { e.stopPropagation(); startGame(); });
  if (elMute) elMute.addEventListener('click', function (e) {
    e.stopPropagation();
    A.resume();
    var m = !A.muted;
    A.setMuted(m);
    if (elMuteIcon) elMuteIcon.textContent = m ? '🔇' : '🔊';
    if (m) A.music(false);
    else if (G.state === 'play') A.music(true);
  });

  /* ---------------- loop ---------------- */
  var lastTs = 0, acc = 0, STEP = 1000 / 60;
  function frame(ts) {
    requestAnimationFrame(frame);
    if (!lastTs) lastTs = ts;
    var dt = Math.min(60, ts - lastTs);
    lastTs = ts;
    acc += dt;
    var guard = 0;
    while (acc >= STEP && guard++ < 6) { update(); acc -= STEP; }
    render();
  }

  document.addEventListener('visibilitychange', function () {
    lastTs = 0; acc = 0;
  });

  fit();
  refreshBest();
  requestAnimationFrame(frame);

  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { });
    });
  }
})();
