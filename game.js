/* «مندوب» — endless runner. All art drawn in code. */
(function () {
  'use strict';

  var W = 360, H = 640;
  var GROUND = 508;            // ground line (player feet), recomputed in fit()
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var stage = document.getElementById('stage');

  var view = { scale: 1, dpr: 1, w: W, h: H };

  function fit() {
    var vw = stage.clientWidth || window.innerWidth;
    var vh = stage.clientHeight || window.innerHeight;
    if (!vw || !vh) return;
    view.dpr = Math.min(window.devicePixelRatio || 1, 2);
    var s = vw / W;
    H = Math.max(600, Math.min(920, Math.round(vh / s)));
    GROUND = H - 132;
    canvas.style.width = vw + 'px';
    canvas.style.height = Math.round(H * s) + 'px';
    canvas.width = Math.round(vw * view.dpr);
    canvas.height = Math.round(H * s * view.dpr);
    view.scale = s * view.dpr;
    if (G && G.player && !G.player.air) G.player.y = GROUND;
  }
  window.addEventListener('resize', fit);
  window.addEventListener('orientationchange', function () { setTimeout(fit, 120); });

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function pick(arr) { return arr[(Math.random() * arr.length) | 0]; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function hash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

  function store(key, val) {
    try {
      if (val === undefined) return localStorage.getItem(key);
      localStorage.setItem(key, val);
    } catch (e) { return null; }
  }

  /* ---------------- audio ---------------- */
  var Audio_ = {
    ctx: null, master: null, muted: false, musicTimer: null, step: 0,
    init: function () {
      if (this.ctx) return;
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      this.master.connect(this.ctx.destination);
    },
    resume: function () {
      this.init();
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    },
    setMuted: function (m) {
      this.muted = m;
      if (this.master) this.master.gain.value = m ? 0 : 0.55;
    },
    blip: function (f1, f2, dur, type, vol) {
      if (!this.ctx || this.muted) return;
      var t = this.ctx.currentTime;
      var o = this.ctx.createOscillator();
      var g = this.ctx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(f1, t);
      o.frequency.exponentialRampToValueAtTime(Math.max(30, f2), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol || 0.25, t + 0.012);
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
      var g = this.ctx.createGain(); g.gain.value = vol || 0.18;
      var f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1400;
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(t);
    },
    jump: function () { this.blip(380, 720, 0.16, 'triangle', 0.22); },
    djump: function () { this.blip(620, 1040, 0.16, 'triangle', 0.2); },
    coin: function () { this.blip(980, 1320, 0.09, 'square', 0.13); var s = this; setTimeout(function () { s.blip(1320, 1560, 0.08, 'square', 0.1); }, 70); },
    deliver: function () {
      var s = this;
      this.blip(523, 523, 0.1, 'triangle', 0.2);
      setTimeout(function () { s.blip(659, 659, 0.1, 'triangle', 0.2); }, 90);
      setTimeout(function () { s.blip(784, 784, 0.16, 'triangle', 0.2); }, 180);
    },
    hit: function () { this.blip(240, 60, 0.36, 'sawtooth', 0.28); this.noise(0.3, 0.16); },
    tick: function () { this.blip(90, 60, 0.09, 'sine', 0.16); },
    music: function (on) {
      var self = this;
      if (this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = null; }
      if (!on || this.muted) return;
      this.step = 0;
      this.musicTimer = setInterval(function () {
        if (!self.ctx || self.muted) return;
        var s = self.step++ % 8;
        if (s % 4 === 0) self.tick();
        if (s === 2 || s === 6) self.blip(330, 330, 0.07, 'triangle', 0.06);
        if (s === 4) self.blip(440, 440, 0.07, 'triangle', 0.06);
      }, 300);
    }
  };

  /* ---------------- state ---------------- */
  var G = null;

  function newGame() {
    return {
      state: 'menu',
      worldX: 0,
      speed: 4.3,
      dist: 0,
      score: 0,
      letters: 0,
      deliveries: 0,
      best: parseInt(store('mandoob_best') || '0', 10) || 0,
      bestDist: parseInt(store('mandoob_bestdist') || '0', 10) || 0,
      obstacles: [],
      pickups: [],
      windows: [],
      particles: [],
      toasts: [],
      nextObs: 620,
      nextPick: 420,
      nextWin: 780,
      shake: 0,
      flash: 0,
      time: 0,
      player: {
        x: 96, y: GROUND, vy: 0, jumps: 0, air: false,
        phase: 0, squash: 1, tilt: 0, carrying: 3
      }
    };
  }
  G = newGame();

  /* ---------------- input ---------------- */
  var tapLock = 0;

  function jump() {
    if (G.state !== 'play') return;
    var p = G.player;
    if (!p.air) {
      p.vy = -14.6; p.air = true; p.jumps = 1; p.squash = 0.82;
      Audio_.jump();
      puff(p.x, GROUND, 5);
    } else if (p.jumps < 2) {
      p.vy = -12.4; p.jumps = 2; p.squash = 0.86;
      Audio_.djump();
      ring(p.x, p.y - 24);
    }
  }

  function onDown(e) {
    if (e && e.cancelable) e.preventDefault();
    Audio_.resume();
    var now = performance.now();
    if (now - tapLock < 80) return;
    tapLock = now;
    if (G.state === 'play') jump();
  }

  canvas.addEventListener('pointerdown', onDown, { passive: false });
  canvas.addEventListener('touchstart', function (e) { e.preventDefault(); }, { passive: false });
  document.addEventListener('keydown', function (e) {
    if (e.code === 'Space' || e.code === 'ArrowUp' || e.key === ' ') {
      e.preventDefault(); Audio_.resume();
      if (G.state === 'play') jump();
    }
  });

  /* ---------------- particles ---------------- */
  function puff(x, y, n) {
    for (var i = 0; i < n; i++) {
      G.particles.push({
        x: x + rnd(-8, 8), y: y - rnd(0, 6),
        vx: rnd(-1.4, -0.2), vy: rnd(-1.1, -0.2),
        life: 1, size: rnd(3, 6), color: 'rgba(222,208,180,'
      });
    }
  }
  function ring(x, y) {
    G.particles.push({ ring: true, x: x, y: y, r: 4, life: 1, color: 'rgba(160,220,255,' });
  }
  function sparkle(x, y, color) {
    for (var i = 0; i < 8; i++) {
      var a = (Math.PI * 2 * i) / 8 + rnd(-0.2, 0.2);
      G.particles.push({
        x: x, y: y, vx: Math.cos(a) * rnd(1, 2.6), vy: Math.sin(a) * rnd(1, 2.6) - 0.6,
        life: 1, size: rnd(2, 4), color: color || 'rgba(255,214,102,'
      });
    }
  }
  function toast(text, x, y, color) {
    G.toasts.push({ text: text, x: x, y: y, life: 1, color: color || '#ffd166' });
  }

  /* ---------------- palette / sky ---------------- */
  function lerp(a, b, t) { return a + (b - a) * t; }
  function mix(c1, c2, t) {
    return 'rgb(' + Math.round(lerp(c1[0], c2[0], t)) + ',' +
      Math.round(lerp(c1[1], c2[1], t)) + ',' + Math.round(lerp(c1[2], c2[2], t)) + ')';
  }

  var GOLD = '#ffd166', GOLD_D = '#e0a52a', TURQ = '#2ec4b6';

  function drawSky(d) {
    var g = ctx.createLinearGradient(0, 0, 0, GROUND + 40);
    g.addColorStop(0, '#070f22');
    g.addColorStop(0.42, '#152340');
    g.addColorStop(0.74, '#2a2a49');
    g.addColorStop(1, '#4b3446');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, GROUND + 40);

    drawStars(1);

    // warm city glow on the horizon
    var gg = ctx.createRadialGradient(W * 0.5, GROUND - 6, 8, W * 0.5, GROUND - 6, 250);
    gg.addColorStop(0, 'rgba(255,176,96,.30)');
    gg.addColorStop(0.6, 'rgba(255,150,80,.12)');
    gg.addColorStop(1, 'rgba(255,150,80,0)');
    ctx.fillStyle = gg;
    ctx.fillRect(0, GROUND - 250, W, 260);

    // moon
    var mx = 286, my = 92;
    var halo = ctx.createRadialGradient(mx, my, 6, mx, my, 72);
    halo.addColorStop(0, 'rgba(255,236,190,.45)');
    halo.addColorStop(1, 'rgba(255,236,190,0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(mx, my, 72, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#ffeec2';
    ctx.beginPath(); ctx.arc(mx, my, 25, 0, 6.3); ctx.fill();
    ctx.fillStyle = 'rgba(226,198,152,.5)';
    ctx.beginPath(); ctx.arc(mx - 7, my - 6, 5, 0, 6.3); ctx.fill();
    ctx.beginPath(); ctx.arc(mx + 8, my + 7, 3.6, 0, 6.3); ctx.fill();
    ctx.beginPath(); ctx.arc(mx + 2, my - 12, 2.6, 0, 6.3); ctx.fill();
  }

  var stars = null;
  function drawStars(alpha) {
    if (!stars) {
      stars = [];
      for (var i = 0; i < 54; i++) {
        stars.push({ x: hash(i * 3.1) * W, y: hash(i * 7.7) * 300 + 6, r: 0.5 + hash(i * 1.3) * 1.3, p: hash(i * 5.5) * 6.28 });
      }
    }
    ctx.save();
    for (var j = 0; j < stars.length; j++) {
      var s = stars[j];
      var tw = 0.5 + 0.5 * Math.sin(G.time * 0.05 + s.p);
      ctx.globalAlpha = alpha * tw * 0.9;
      ctx.fillStyle = '#fff8e1';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  /* ---------------- far skyline (domes + minarets) ---------------- */
  function drawFar(off, d) {
    var baseY = GROUND - 8;
    var period = 780;
    var start = Math.floor(off / period) - 1;
    ctx.save();
    for (var k = start; k < start + 4; k++) {
      var seed = k * 13.7, x = k * period - off;
      for (var i = 0; i < 7; i++) {
        var w = 44 + hash(seed + i) * 46;
        var h = 54 + hash(seed + i * 2.3) * 118;
        var y = baseY - h;
        ctx.fillStyle = '#101c33';
        ctx.fillRect(x, y, w, h);
        if (hash(seed + i * 4.1) > 0.6) {
          ctx.beginPath();
          ctx.arc(x + w / 2, y, w * 0.42, Math.PI, 0);
          ctx.fill();
        }
        if (hash(seed + i * 6.7) > 0.7) {
          var mx = x + w * 0.5, mh = h + 52;
          ctx.fillRect(mx - 4, baseY - mh, 8, mh);
          ctx.beginPath();
          ctx.moveTo(mx - 7, baseY - mh); ctx.lineTo(mx, baseY - mh - 14); ctx.lineTo(mx + 7, baseY - mh);
          ctx.closePath(); ctx.fill();
          ctx.fillStyle = 'rgba(255,209,102,.8)';
          ctx.fillRect(mx - 1.5, baseY - mh + 7, 3, 3);
        }
        // lit windows
        for (var r = 0; r < Math.floor(h / 22); r++) {
          for (var c = 0; c < Math.floor(w / 16); c++) {
            if (hash(seed + i * 3 + r * 7 + c * 11) > 0.63) {
              ctx.fillStyle = hash(seed + i + r + c * 3) > 0.7 ? 'rgba(255,196,110,.8)' : 'rgba(46,196,182,.5)';
              ctx.fillRect(x + 6 + c * 16, y + 8 + r * 22, 5, 7);
            }
          }
        }
        x += w + 6 + hash(seed + i * 9.9) * 16;
      }
    }
    ctx.restore();
  }

  /* ---------------- mid buildings with mashrabiya ---------------- */
  function drawMid(off, d) {
    var period = 540;
    var start = Math.floor(off / period) - 1;
    var baseY = GROUND + 26;

    for (var k = start; k < start + 4; k++) {
      var bx = k * period - off;
      var seed = k * 31.3;
      var x = bx;
      for (var i = 0; i < 4; i++) {
        var w = 96 + hash(seed + i) * 54;
        var h = 150 + hash(seed + i * 3.7) * 110;
        var top = baseY - h;
        var tone = hash(seed + i * 5.1);
        ctx.fillStyle = tone > 0.55 ? '#2b3d5e' : (tone > 0.28 ? '#33456a' : '#3a4a6d');
        ctx.fillRect(x, top, w, h);

        // parapet cap with gold rim light
        ctx.fillStyle = '#1b2942';
        ctx.fillRect(x - 4, top - 8, w + 8, 10);
        ctx.fillStyle = 'rgba(255,209,102,.6)';
        ctx.fillRect(x - 4, top - 8, w + 8, 2.5);

        // mashrabiya windows
        var cols = Math.max(2, Math.floor(w / 42));
        var rows = Math.max(2, Math.floor(h / 52));
        for (var c = 0; c < cols; c++) {
          for (var r = 0; r < rows; r++) {
            var ww = 24, wh = 30;
            var wx = x + 12 + c * ((w - 24) / cols);
            var wy = top + 18 + r * 50;
            if (wy + wh > baseY - 14) continue;
            var lit = hash(seed + i * 7 + c * 3 + r * 11);
            if (lit > 0.34) {
              ctx.fillStyle = lit > 0.72 ? 'rgba(255,203,112,.92)' : 'rgba(46,196,182,.55)';
            } else {
              ctx.fillStyle = 'rgba(12,20,36,.9)';
            }
            ctx.fillRect(wx, wy, ww, wh);
            // lattice
            ctx.strokeStyle = lit > 0.42 ? 'rgba(120,70,20,.55)' : 'rgba(120,140,170,.35)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(wx, wy + wh / 2); ctx.lineTo(wx + ww, wy + wh / 2);
            ctx.moveTo(wx + ww / 2, wy); ctx.lineTo(wx + ww / 2, wy + wh);
            ctx.moveTo(wx, wy); ctx.lineTo(wx + ww, wy + wh);
            ctx.moveTo(wx + ww, wy); ctx.lineTo(wx, wy + wh);
            ctx.stroke();
            ctx.strokeStyle = 'rgba(255,209,102,.45)';
            ctx.strokeRect(wx - 1.5, wy - 1.5, ww + 3, wh + 3);
          }
        }

        // balcony + laundry
        if (hash(seed + i * 2.9) > 0.4 && h > 180) {
          var by = top + 62;
          ctx.fillStyle = '#101a2e';
          ctx.fillRect(x + 6, by, w - 12, 5);
          ctx.fillRect(x + 8, by + 5, 3, 14);
          ctx.fillRect(x + w - 11, by + 5, 3, 14);
          var cloths = ['#e0554f', '#ffd166', '#2ec4b6', '#f5f2ea'];
          for (var q = 0; q < 3; q++) {
            ctx.fillStyle = cloths[(q + i) % 4];
            ctx.globalAlpha = 0.9;
            ctx.fillRect(x + 16 + q * 20, by + 6, 10, 12 + (q % 2) * 4);
            ctx.globalAlpha = 1;
          }
        }

        // rooftop clutter on their parapet: dish or water tank
        if (hash(seed + i * 8.3) > 0.55) {
          var dx = x + w * 0.62, dy = top - 8;
          ctx.fillStyle = '#cfd6e0';
          ctx.beginPath();
          ctx.ellipse(dx, dy - 12, 11, 7, -0.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#8b96a6';
          ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.moveTo(dx, dy - 6); ctx.lineTo(dx + 3, dy + 4); ctx.stroke();
        } else if (hash(seed + i * 4.4) > 0.6) {
          var tx = x + w * 0.25;
          ctx.fillStyle = '#16233c';
          ctx.fillRect(tx, top - 34, 22, 26);
          ctx.beginPath();
          ctx.ellipse(tx + 11, top - 34, 11, 4, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        x += w + 10 + hash(seed + i * 8.3) * 18;
      }
    }
  }

  /* ---------------- near props: rooftop clutter ---------------- */
  function waterTank(x, baseY) {
    ctx.save();
    ctx.fillStyle = '#1a2740';
    ctx.fillRect(x + 4, baseY - 62, 34, 62);
    ctx.fillStyle = '#243352';
    ctx.fillRect(x + 4, baseY - 62, 34, 10);
    ctx.beginPath();
    ctx.ellipse(x + 21, baseY - 62, 17, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    // rim light
    ctx.fillStyle = 'rgba(255,209,102,.28)';
    ctx.fillRect(x + 4, baseY - 62, 34, 2);
    ctx.fillStyle = 'rgba(46,196,182,.25)';
    ctx.fillRect(x + 4, baseY - 52, 34, 2);
    ctx.restore();
  }

  function roofDish(x, baseY) {
    ctx.save();
    ctx.strokeStyle = '#16233c';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(x + 14, baseY); ctx.lineTo(x + 14, baseY - 30); ctx.stroke();
    ctx.fillStyle = '#c9d2de';
    ctx.beginPath();
    ctx.ellipse(x + 16, baseY - 40, 15, 9, -0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#8b96a6';
    ctx.beginPath();
    ctx.ellipse(x + 16, baseY - 40, 6, 3.4, -0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0e1728';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x + 16, baseY - 40); ctx.lineTo(x + 27, baseY - 34); ctx.stroke();
    ctx.restore();
  }

  function pigeonCoop(x, baseY) {
    ctx.save();
    ctx.fillStyle = '#241a14';
    ctx.fillRect(x, baseY - 46, 44, 46);
    ctx.fillStyle = '#3a2a1e';
    for (var i = 0; i < 3; i++) {
      for (var j = 0; j < 3; j++) {
        ctx.fillRect(x + 6 + i * 13, baseY - 40 + j * 13, 8, 8);
      }
    }
    ctx.fillStyle = '#2b1f16';
    ctx.beginPath();
    ctx.arc(x + 22, baseY - 46, 22, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,209,102,.2)';
    ctx.beginPath();
    ctx.arc(x + 22, baseY - 46, 22, Math.PI * 1.1, Math.PI * 1.5);
    ctx.lineTo(x + 22, baseY - 46);
    ctx.fill();
    ctx.restore();
  }

  function stringLights(x, baseY, w) {
    ctx.save();
    ctx.strokeStyle = 'rgba(20,28,44,.9)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x, baseY - 96);
    ctx.quadraticCurveTo(x + w / 2, baseY - 74, x + w, baseY - 96);
    ctx.stroke();
    var n = Math.floor(w / 22);
    for (var i = 1; i < n; i++) {
      var t = i / n;
      var bx2 = x + w * t;
      var by2 = baseY - 96 + Math.sin(Math.PI * t) * 22;
      var col = i % 3 === 0 ? '46,196,182' : '255,196,110';
      var gg = ctx.createRadialGradient(bx2, by2 + 4, 0.5, bx2, by2 + 4, 11);
      gg.addColorStop(0, 'rgba(' + col + ',.85)');
      gg.addColorStop(1, 'rgba(' + col + ',0)');
      ctx.fillStyle = gg;
      ctx.beginPath(); ctx.arc(bx2, by2 + 4, 11, 0, 6.3); ctx.fill();
      ctx.fillStyle = 'rgb(' + col + ')';
      ctx.beginPath(); ctx.arc(bx2, by2 + 4, 2.2, 0, 6.3); ctx.fill();
    }
    ctx.restore();
  }

  function pot(x, baseY) {
    ctx.save();
    ctx.fillStyle = '#7a4a2c';
    ctx.beginPath();
    ctx.moveTo(x, baseY); ctx.lineTo(x + 20, baseY);
    ctx.lineTo(x + 16, baseY - 14); ctx.lineTo(x + 4, baseY - 14);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#2f7a4e';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    for (var i = 0; i < 4; i++) {
      var a = -Math.PI / 2 + (i - 1.5) * 0.5;
      ctx.beginPath();
      ctx.moveTo(x + 10, baseY - 14);
      ctx.quadraticCurveTo(x + 10 + Math.cos(a) * 10, baseY - 22 + Math.sin(a) * 10,
        x + 10 + Math.cos(a) * 18, baseY - 26 + Math.sin(a) * 16);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawNear(off, d) {
    var baseY = GROUND;
    var period = 320;
    var start = Math.floor(off / period) - 1;
    for (var k = start; k < start + 4; k++) {
      var seed = k * 17.1;
      var x = k * period - off + hash(seed) * 70;
      var kind = hash(seed + 2.2);
      if (kind < 0.28) waterTank(x, baseY);
      else if (kind < 0.5) roofDish(x, baseY);
      else if (kind < 0.66) pigeonCoop(x, baseY);
      else if (kind < 0.82) pot(x, baseY);
      else stringLights(x, baseY, 120);
    }
  }

  /* ---------------- the roof we run on ---------------- */
  function drawGround(off, d) {
    // roof slab
    var g = ctx.createLinearGradient(0, GROUND, 0, GROUND + 60);
    g.addColorStop(0, '#556076');
    g.addColorStop(0.4, '#3d485f');
    g.addColorStop(1, '#2b3448');
    ctx.fillStyle = g;
    ctx.fillRect(0, GROUND, W, 60);

    // gold rim light on the running edge
    ctx.fillStyle = 'rgba(255,209,102,.7)';
    ctx.fillRect(0, GROUND, W, 2.5);

    // concrete tile joints
    ctx.strokeStyle = 'rgba(14,20,34,.5)';
    ctx.lineWidth = 1.4;
    var tile = 52, to = off % tile;
    for (var x = -to; x < W + tile; x += tile) {
      ctx.beginPath(); ctx.moveTo(x, GROUND + 3); ctx.lineTo(x - 9, GROUND + 60); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(0, GROUND + 31); ctx.lineTo(W, GROUND + 31); ctx.stroke();

    // pebbles
    for (var i2 = 0; i2 < 12; i2++) {
      var px = ((i2 * 97 - off) % (W + 60) + W + 60) % (W + 60) - 30;
      ctx.fillStyle = 'rgba(255,255,255,.07)';
      ctx.fillRect(px, GROUND + 12 + (i2 % 3) * 13, 8, 2);
    }

    // parapet wall at the edge of the roof
    var py = GROUND + 60;
    ctx.fillStyle = '#1e2639';
    ctx.fillRect(0, py, W, 32);
    ctx.fillStyle = 'rgba(255,209,102,.45)';
    ctx.fillRect(0, py, W, 2);
    // parapet blocks
    var bo = off % 64;
    ctx.strokeStyle = 'rgba(8,12,22,.65)';
    for (var bx = -bo; bx < W + 64; bx += 64) {
      ctx.beginPath(); ctx.moveTo(bx, py + 2); ctx.lineTo(bx, py + 32); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(46,196,182,.16)';
    ctx.fillRect(0, py + 30, W, 2);

    // the drop: downtown rooftops far below
    var dy = py + 32;
    var dg = ctx.createLinearGradient(0, dy, 0, H);
    dg.addColorStop(0, '#0b1326');
    dg.addColorStop(0.5, '#080f1e');
    dg.addColorStop(1, '#04080f');
    ctx.fillStyle = dg;
    ctx.fillRect(0, dy, W, H - dy);

    // distant rooftops with lit windows
    var period = 92;
    var startK = Math.floor((off * 0.55) / period) - 1;
    for (var k = startK; k < startK + Math.ceil(W / period) + 3; k++) {
      var seed = k * 7.3;
      var rx = k * period - off * 0.55;
      var rh = 14 + hash(seed) * 26;
      var rw = 26 + hash(seed + 1.7) * 26;
      ctx.fillStyle = '#0d1626';
      ctx.fillRect(rx, dy + 8 - rh, rw, rh + 20);
      for (var wr = 0; wr < 3; wr++) {
        for (var wc = 0; wc < 3; wc++) {
          if (hash(seed + wr * 3.1 + wc * 5.7) > 0.62) {
            ctx.fillStyle = hash(seed + wr + wc) > 0.65 ? 'rgba(255,196,110,.55)' : 'rgba(46,196,182,.35)';
            ctx.fillRect(rx + 5 + wc * 8, dy + 6 - rh + wr * 8, 4, 5);
          }
        }
      }
    }
  }

  /* ---------------- the runner ---------------- */
  function drawRunner(p) {
    var air = p.air;
    var ph = p.phase;
    var swing = air ? 0.55 : Math.sin(ph);
    var bounce = air ? 0 : Math.abs(Math.sin(ph)) * 2.4;

    // ground shadow
    var sh = clamp(1 - (GROUND - p.y) / 220, 0.35, 1);
    ctx.save();
    ctx.globalAlpha = 0.3 * sh;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(p.x, GROUND + 4, 20 * sh, 5.5 * sh, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(p.x, p.y - bounce);
    var sq = p.squash || 1;
    ctx.scale(1 / Math.sqrt(sq), sq);
    if (air) ctx.rotate(clamp(p.vy * 0.012, -0.12, 0.16));

    var skin = '#e6b184', skinDark = '#c9905f';
    var vest = '#f0a13c', vestDark = '#cf8125';
    var shorts = '#22304a';
    var cap = '#d94f4f', capDark = '#a83a3a';

    var fA = air ? [10, -8] : [6 + swing * 10, -Math.max(0, swing) * 5];
    var fB = air ? [-9, -3] : [-6 - swing * 10, -Math.max(0, -swing) * 5];

    function leg(fx, fy, back) {
      ctx.strokeStyle = back ? '#1a2740' : shorts;
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -24);
      ctx.lineTo(fx * 0.6, -13);
      ctx.lineTo(fx, fy);
      ctx.stroke();
      ctx.fillStyle = back ? '#cfd6e0' : '#f2ede2';
      ctx.beginPath();
      ctx.ellipse(fx + 2, fy + 1, 6, 3.6, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    leg(fB[0], fB[1], true);

    // torso
    ctx.fillStyle = vest;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(-11, -50, 23, 28, 6); else ctx.rect(-11, -50, 23, 28);
    ctx.fill();
    ctx.fillStyle = vestDark;
    ctx.fillRect(-11, -30, 23, 4);
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.fillRect(-11, -42, 23, 3.5);

    leg(fA[0], fA[1], false);

    // delivery box held in front
    var boxX = 4, boxY = -40, bw = 22, bh = 18;
    ctx.save();
    ctx.translate(boxX, boxY);
    ctx.rotate(air ? -0.06 : Math.sin(ph) * 0.05);
    ctx.fillStyle = '#c08a52';
    ctx.fillRect(0, 0, bw, bh);
    ctx.fillStyle = '#a9743f';
    ctx.fillRect(0, bh - 5, bw, 5);
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.fillRect(bw * 0.44, 0, 3.5, bh);
    ctx.fillStyle = TURQ;
    ctx.fillRect(bw - 9, 3, 7, 7);
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.fillRect(bw - 7.8, 5.6, 4.4, 1.8);
    ctx.restore();

    // arms reaching to the box
    ctx.strokeStyle = skin;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(6, -44); ctx.lineTo(15, -33); ctx.stroke();
    ctx.strokeStyle = skinDark;
    ctx.beginPath();
    ctx.moveTo(2, -43); ctx.lineTo(11, -26); ctx.stroke();

    // head
    var hy = -62;
    ctx.fillStyle = skin;
    ctx.beginPath(); ctx.arc(1, hy, 11.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = skinDark;
    ctx.beginPath(); ctx.arc(-8, hy + 2, 3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2a1d16';
    ctx.beginPath();
    ctx.arc(1, hy - 1, 11.5, Math.PI * 1.05, Math.PI * 1.95);
    ctx.fill();
    // cap
    ctx.fillStyle = cap;
    ctx.beginPath();
    ctx.arc(1, hy - 3, 12, Math.PI * 1.02, Math.PI * 1.98);
    ctx.fill();
    ctx.fillStyle = capDark;
    ctx.beginPath();
    ctx.ellipse(9, hy - 4, 8, 3.2, -0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = cap;
    ctx.beginPath(); ctx.arc(1, hy - 13, 3.2, 0, Math.PI * 2); ctx.fill();
    // face
    ctx.fillStyle = '#241a14';
    ctx.beginPath(); ctx.arc(7.5, hy - 1, 1.8, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#241a14';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(4.5, hy - 5.5); ctx.lineTo(10, hy - 5.2); ctx.stroke();
    ctx.beginPath();
    ctx.arc(5, hy + 3, 4, 0.15 * Math.PI, 0.75 * Math.PI);
    ctx.stroke();

    ctx.restore();
  }

  /* ---------------- obstacles ---------------- */
  var OB_TYPES = ['cat', 'hole', 'crate', 'line', 'cart'];

  function spawnObstacle(wx) {
    var maxTier = G.dist > 300 ? 5 : (G.dist > 120 ? 4 : 3);
    var type = OB_TYPES[Math.floor(Math.random() * maxTier)] || 'cat';
    var o = { type: type, x: wx, seed: Math.random() * 10 };
    if (type === 'cat') { o.w = 34; o.h = 26; }
    else if (type === 'hole') { o.w = 46; o.h = 12; }
    else if (type === 'crate') { o.w = 34; o.h = 34; }
    else if (type === 'line') { o.w = 48; o.h = 30; }
    else { o.w = 62; o.h = 56; }
    o.y = GROUND - o.h;
    G.obstacles.push(o);
  }

  function drawObstacle(o, x) {
    var y = o.y;
    var t = G.time;

    if (o.type === 'hole') {
      ctx.save();
      // the gap
      ctx.fillStyle = '#04070d';
      ctx.beginPath();
      ctx.moveTo(x - 2, GROUND + 1);
      ctx.lineTo(x + 8, GROUND - 4);
      ctx.lineTo(x + o.w - 8, GROUND - 4);
      ctx.lineTo(x + o.w + 2, GROUND + 1);
      ctx.lineTo(x + o.w - 6, GROUND + 22);
      ctx.lineTo(x + 6, GROUND + 22);
      ctx.closePath();
      ctx.fill();
      // warm light leaking up from the flat below
      var hg = ctx.createLinearGradient(0, GROUND + 2, 0, GROUND + 20);
      hg.addColorStop(0, 'rgba(255,170,90,.06)');
      hg.addColorStop(1, 'rgba(255,170,90,.34)');
      ctx.fillStyle = hg;
      ctx.fillRect(x + 5, GROUND + 2, o.w - 10, 20);
      // broken concrete edges
      ctx.strokeStyle = 'rgba(255,209,102,.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - 2, GROUND + 1); ctx.lineTo(x + 8, GROUND - 4);
      ctx.moveTo(x + o.w + 2, GROUND + 1); ctx.lineTo(x + o.w - 8, GROUND - 4);
      ctx.stroke();
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(x + o.w / 2, GROUND + 3, o.w * 0.55, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    if (o.type === 'cat') {
      var look = Math.sin(t * 0.09 + o.seed) * 0.12;
      // tail sway
      ctx.strokeStyle = '#3a3a46';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + 4, y + 20);
      ctx.quadraticCurveTo(x - 8, y + 12 + Math.sin(t * 0.14) * 4, x + 2, y + 4 + Math.sin(t * 0.14) * 3);
      ctx.stroke();
      // body
      ctx.fillStyle = '#4a4a58';
      ctx.beginPath();
      ctx.ellipse(x + 16, y + 19, 14, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      // legs
      ctx.strokeStyle = '#4a4a58';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(x + 10, y + 26); ctx.lineTo(x + 9, y + 30);
      ctx.moveTo(x + 22, y + 26); ctx.lineTo(x + 23, y + 30);
      ctx.stroke();
      // head, turned toward the runner
      ctx.save();
      ctx.translate(x + 24, y + 9);
      ctx.rotate(look);
      ctx.fillStyle = '#4a4a58';
      ctx.beginPath(); ctx.arc(0, 0, 8.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-6, -4); ctx.lineTo(-5, -12); ctx.lineTo(1, -5); ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(5, -5); ctx.lineTo(8, -12); ctx.lineTo(11, -3); ctx.closePath(); ctx.fill();
      // eyes looking left at him
      ctx.fillStyle = '#ffe680';
      ctx.beginPath(); ctx.arc(-4.5, -1, 2, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(0.5, -1, 2, 0, 6.3); ctx.fill();
      ctx.fillStyle = '#241a14';
      ctx.beginPath(); ctx.arc(-5.2, -1, 0.9, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(-0.2, -1, 0.9, 0, 6.3); ctx.fill();
      // whiskers
      ctx.strokeStyle = 'rgba(255,255,255,.5)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-7, 2); ctx.lineTo(-13, 1);
      ctx.moveTo(-7, 4); ctx.lineTo(-13, 6);
      ctx.stroke();
      ctx.restore();
    } else if (o.type === 'crate') {
      ctx.fillStyle = '#8a5a33';
      ctx.fillRect(x, y, o.w, o.h);
      ctx.fillStyle = '#a9743f';
      ctx.fillRect(x + 2, y + 2, o.w - 4, o.h - 4);
      ctx.strokeStyle = '#5f3d22';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(x + 1, y + 1, o.w - 2, o.h - 2);
      ctx.beginPath();
      ctx.moveTo(x + 3, y + 3); ctx.lineTo(x + o.w - 3, y + o.h - 3);
      ctx.moveTo(x + o.w - 3, y + 3); ctx.lineTo(x + 3, y + o.h - 3);
      ctx.stroke();
    } else if (o.type === 'line') {
      // two short posts and a line of washing
      ctx.strokeStyle = '#6b4a2c';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x + 2, GROUND); ctx.lineTo(x + 2, y - 6);
      ctx.moveTo(x + o.w - 2, GROUND); ctx.lineTo(x + o.w - 2, y - 6);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(230,230,235,.75)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x + 2, y - 2);
      ctx.quadraticCurveTo(x + o.w / 2, y + 5, x + o.w - 2, y - 2);
      ctx.stroke();
      // clothes
      var cols = ['#e0554f', '#ffd166', '#2ec4b6'];
      for (var i = 0; i < 3; i++) {
        ctx.fillStyle = cols[i];
        var cw = 12, chh = 16;
        var cx = x + 6 + i * 14;
        var cy = y + 1 + Math.sin(t * 0.07 + i) * 1.5;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + cw, cy);
        ctx.lineTo(cx + cw - 1, cy + chh);
        ctx.lineTo(cx + 1, cy + chh);
        ctx.closePath();
        ctx.fill();
      }
    } else {
      // fuul cart
      ctx.fillStyle = '#1b2233';
      ctx.beginPath(); ctx.arc(x + 14, GROUND - 6, 8, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(x + 48, GROUND - 6, 8, 0, 6.3); ctx.fill();
      ctx.fillStyle = '#8b96a6';
      ctx.beginPath(); ctx.arc(x + 14, GROUND - 6, 3, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(x + 48, GROUND - 6, 3, 0, 6.3); ctx.fill();
      // body
      ctx.fillStyle = '#b8442c';
      ctx.fillRect(x + 2, y + 18, o.w - 4, 30);
      ctx.fillStyle = '#d1553a';
      ctx.fillRect(x + 5, y + 22, o.w - 10, 12);
      // gold trim
      ctx.fillStyle = 'rgba(255,209,102,.75)';
      ctx.fillRect(x + 2, y + 40, o.w - 4, 2.5);
      // big pot
      ctx.fillStyle = '#9aa6b4';
      ctx.beginPath();
      ctx.moveTo(x + 16, y + 20); ctx.lineTo(x + 46, y + 20);
      ctx.lineTo(x + 41, y + 6); ctx.lineTo(x + 21, y + 6);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffd166';
      ctx.beginPath(); ctx.arc(x + 31, y + 4, 4, 0, 6.3); ctx.fill();
      // steam
      ctx.strokeStyle = 'rgba(255,255,255,.4)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + 28, y + 1);
      ctx.quadraticCurveTo(x + 24 + Math.sin(t * 0.1) * 3, y - 6, x + 29, y - 12);
      ctx.stroke();
      // little sign
      ctx.fillStyle = '#f5f0e3';
      ctx.fillRect(x + 44, y + 24, 12, 8);
      ctx.fillStyle = '#b8442c';
      ctx.fillRect(x + 46, y + 26, 8, 4);
    }
    ctx.restore();
  }

  /* ---------------- pickups: gold medals ---------------- */
  function spawnPickup(wx) {
    var baseY = GROUND - rnd(52, 104);
    if (Math.random() < 0.5) {
      for (var i = 0; i < 3; i++) {
        G.pickups.push({
          kind: 'medal', x: wx + i * 44, y: baseY - Math.sin((i / 2) * Math.PI) * 46,
          w: 22, h: 22, taken: false, ph: Math.random() * 6.3
        });
      }
    } else {
      for (var j = 0; j < 4; j++) {
        G.pickups.push({ kind: 'medal', x: wx + j * 36, y: baseY, w: 22, h: 22, taken: false, ph: Math.random() * 6.3 });
      }
    }
  }

  function drawPickup(p, x) {
    var bob = Math.sin(G.time * 0.09 + p.ph) * 3;
    var y = p.y + bob;
    ctx.save();
    ctx.translate(x + p.w / 2, y + p.h / 2);

    var g = ctx.createRadialGradient(0, 0, 1, 0, 0, 24);
    g.addColorStop(0, 'rgba(255,214,102,.45)');
    g.addColorStop(1, 'rgba(255,214,102,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, 24, 0, 6.3); ctx.fill();

    // ribbon
    ctx.fillStyle = '#e0554f';
    ctx.beginPath();
    ctx.moveTo(-6, -11); ctx.lineTo(-1, -1); ctx.lineTo(-7, -1);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#2ec4b6';
    ctx.beginPath();
    ctx.moveTo(6, -11); ctx.lineTo(1, -1); ctx.lineTo(7, -1);
    ctx.closePath(); ctx.fill();

    // medal disc
    var sc = 0.9 + Math.abs(Math.cos(G.time * 0.05 + p.ph)) * 0.1;
    ctx.scale(sc, sc);
    ctx.fillStyle = GOLD;
    ctx.beginPath(); ctx.arc(0, 1, 10, 0, 6.3); ctx.fill();
    ctx.fillStyle = GOLD_D;
    ctx.beginPath(); ctx.arc(0, 1, 7.6, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#fff0b8';
    ctx.beginPath(); ctx.arc(-2.6, -1.6, 2.4, 0, 6.3); ctx.fill();
    // star
    ctx.fillStyle = '#8a5f10';
    ctx.beginPath();
    for (var i = 0; i < 5; i++) {
      var a = -Math.PI / 2 + i * (Math.PI * 2 / 5);
      var a2 = a + Math.PI / 5;
      ctx.lineTo(Math.cos(a) * 4.4, 1 + Math.sin(a) * 4.4);
      ctx.lineTo(Math.cos(a2) * 2, 1 + Math.sin(a2) * 2);
    }
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  /* ---------------- neighbours to deliver to ---------------- */
  var SHOUTS = ['شاي يا معلم!', 'وصلت!', 'إيه الحلاوة دي!', 'تسلم إيدك!'];

  function spawnWindow(wx) {
    for (var i = 0; i < G.obstacles.length; i++) {
      var o = G.obstacles[i];
      if (Math.abs(o.x - wx) < 100) return false;
    }
    G.windows.push({
      x: wx, y: GROUND - rnd(158, 208), w: 56, h: 62,
      delivered: false, missed: false, ph: Math.random() * 6.3,
      shout: SHOUTS[Math.floor(Math.random() * SHOUTS.length)]
    });
    return true;
  }

  function drawWindow(wn, x) {
    var y = wn.y;
    var ph = G.time * 0.08 + wn.ph;
    ctx.save();

    // doorway behind
    ctx.fillStyle = '#16233c';
    ctx.fillRect(x + 12, y - 6, wn.w - 24, wn.h + 8);
    ctx.fillStyle = wn.delivered ? 'rgba(120,240,180,.85)' : 'rgba(255,196,110,.9)';
    ctx.fillRect(x + 16, y, wn.w - 32, wn.h - 4);

    // balcony floor + rail
    ctx.fillStyle = '#0e1728';
    ctx.fillRect(x - 6, y + wn.h - 6, wn.w + 12, 7);
    ctx.strokeStyle = '#101a2e';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(x - 4, y + wn.h - 6); ctx.lineTo(x - 4, y + wn.h - 22);
    ctx.moveTo(x + wn.w + 4, y + wn.h - 6); ctx.lineTo(x + wn.w + 4, y + wn.h - 22);
    ctx.moveTo(x - 4, y + wn.h - 20); ctx.lineTo(x + wn.w + 4, y + wn.h - 20);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,209,102,.5)';
    ctx.fillRect(x - 4, y + wn.h - 21, wn.w + 8, 1.6);

    // the neighbour
    var cx = x + wn.w / 2, cy = y + wn.h - 16;
    ctx.fillStyle = wn.delivered ? '#2f7d5c' : '#3b4a68';
    ctx.beginPath();
    ctx.moveTo(cx - 14, y + wn.h - 6);
    ctx.lineTo(cx - 9, cy - 6);
    ctx.lineTo(cx + 9, cy - 6);
    ctx.lineTo(cx + 14, y + wn.h - 6);
    ctx.closePath(); ctx.fill();
    // head
    ctx.fillStyle = '#d9a06b';
    ctx.beginPath(); ctx.arc(cx, cy - 14, 8, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#2a1d16';
    ctx.beginPath(); ctx.arc(cx, cy - 16, 8, Math.PI * 1.02, Math.PI * 1.98); ctx.fill();
    ctx.fillStyle = '#241a14';
    ctx.beginPath(); ctx.arc(cx - 2.8, cy - 14, 1.3, 0, 6.3); ctx.fill();
    ctx.beginPath(); ctx.arc(cx + 2.8, cy - 14, 1.3, 0, 6.3); ctx.fill();
    ctx.strokeStyle = '#241a14';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(cx, cy - 12, 3, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();

    if (!wn.delivered) {
      // waving arm
      var a = Math.sin(ph) * 0.5;
      ctx.save();
      ctx.translate(cx + 11, cy - 5);
      ctx.rotate(-0.9 + a);
      ctx.strokeStyle = '#d9a06b';
      ctx.lineWidth = 3.6;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -14); ctx.stroke();
      ctx.fillStyle = '#d9a06b';
      ctx.beginPath(); ctx.arc(0, -16, 3, 0, 6.3); ctx.fill();
      ctx.restore();
      // tea glass in the other hand
      ctx.fillStyle = 'rgba(255,236,190,.9)';
      ctx.fillRect(cx - 16, cy - 8, 6, 8);
      ctx.fillStyle = 'rgba(150,90,30,.9)';
      ctx.fillRect(cx - 15, cy - 4, 4, 4);

      // shout bubble
      var bw = ctx.measureText(wn.shout).width;
      ctx.font = 'bold 11px "Cairo",sans-serif';
      bw = ctx.measureText(wn.shout).width + 16;
      var bx = cx - bw / 2, by = y - 26 + Math.sin(G.time * 0.1 + wn.ph) * 2;
      ctx.fillStyle = 'rgba(253,246,230,.95)';
      if (ctx.roundRect) {
        ctx.beginPath(); ctx.roundRect(bx, by, bw, 20, 8); ctx.fill();
      } else ctx.fillRect(bx, by, bw, 20);
      ctx.beginPath();
      ctx.moveTo(cx - 5, by + 20); ctx.lineTo(cx, by + 26); ctx.lineTo(cx + 5, by + 20);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#3a2a1e';
      ctx.textAlign = 'center';
      ctx.fillText(wn.shout, cx, by + 14);
    } else {
      ctx.fillStyle = '#7ef0b0';
      ctx.font = 'bold 16px "Cairo",sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('✓', cx, y - 8);
    }
    ctx.restore();
  }

  /* ---------------- particles + toasts ---------------- */
  function drawParticles() {
    for (var i = 0; i < G.particles.length; i++) {
      var p = G.particles[i];
      if (p.ring) {
        ctx.save();
        ctx.globalAlpha = p.life * 0.7;
        ctx.strokeStyle = p.color + (p.life * 0.8) + ')';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.3); ctx.stroke();
        ctx.restore();
      } else {
        ctx.save();
        ctx.globalAlpha = p.life;
        ctx.fillStyle = p.color + p.life + ')';
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * p.life, 0, 6.3); ctx.fill();
        ctx.restore();
      }
    }
  }

  function drawToasts() {
    for (var i = 0; i < G.toasts.length; i++) {
      var t = G.toasts[i];
      ctx.save();
      ctx.globalAlpha = Math.min(1, t.life * 1.6);
      ctx.font = 'bold 17px "Cairo",sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(20,20,30,.55)';
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
      ctx.restore();
    }
  }

  /* ---------------- HUD ---------------- */
  function drawHUD() {
    var pad = 16;
    ctx.save();

    // distance (gold, big, right side)
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(8,14,26,.42)';
    if (ctx.roundRect) {
      ctx.beginPath(); ctx.roundRect(W - pad - 132, pad - 4, 132, 46, 16); ctx.fill();
    } else ctx.fillRect(W - pad - 132, pad - 4, 132, 46);

    ctx.font = '800 30px "Cairo",sans-serif';
    var distTxt = Math.floor(G.dist) + '';
    ctx.fillStyle = GOLD;
    ctx.shadowColor = 'rgba(255,180,60,.55)';
    ctx.shadowBlur = 12;
    ctx.fillText(distTxt, W - pad - 46, pad + 30);
    ctx.shadowBlur = 0;
    ctx.font = '700 13px "Cairo",sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,.72)';
    ctx.fillText('متر', W - pad - 12, pad + 30);

    // medals (left)
    ctx.fillStyle = 'rgba(8,14,26,.42)';
    if (ctx.roundRect) {
      ctx.beginPath(); ctx.roundRect(pad, pad - 4, 84, 46, 16); ctx.fill();
    } else ctx.fillRect(pad, pad - 4, 84, 46);

    ctx.save();
    ctx.translate(pad + 22, pad + 19);
    ctx.fillStyle = GOLD;
    ctx.beginPath(); ctx.arc(0, 0, 10, 0, 6.3); ctx.fill();
    ctx.fillStyle = GOLD_D;
    ctx.beginPath(); ctx.arc(0, 0, 7.4, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#fff0b8';
    ctx.beginPath(); ctx.arc(-2.6, -2.6, 2.2, 0, 6.3); ctx.fill();
    ctx.restore();

    ctx.textAlign = 'left';
    ctx.font = '800 22px "Cairo",sans-serif';
    ctx.fillStyle = GOLD;
    ctx.fillText(String(G.letters), pad + 40, pad + 28);
    ctx.restore();
  }

  /* ---------------- game flow ---------------- */
  var elMenu = document.getElementById('menu');
  var elOver = document.getElementById('over');
  var elMenuBest = document.getElementById('menuBest');
  var elOverScore = document.getElementById('overScore');
  var elOverDist = document.getElementById('overDist');
  var elOverDeliv = document.getElementById('overDeliv');
  var elOverBest = document.getElementById('overBest');
  var elMute = document.getElementById('mute');
  var elMuteIcon = document.getElementById('muteIcon');

  function refreshBest() {
    elMenuBest.textContent = G.best;
    elOverBest.textContent = G.best;
  }

  function startGame() {
    var best = G.best, bestDist = G.bestDist;
    G = newGame();
    G.best = best; G.bestDist = bestDist;
    G.state = 'play';
    elMenu.classList.add('hidden');
    elOver.classList.add('hidden');
    Audio_.resume();
    Audio_.music(true);
  }

  function endGame() {
    if (G.state !== 'play') return;
    G.state = 'over';
    G.shake = 15;
    G.flash = 1;
    Audio_.hit();
    Audio_.music(false);
    var sc = Math.floor(G.score);
    if (sc > G.best) { G.best = sc; store('mandoob_best', String(sc)); }
    if (G.dist > G.bestDist) { G.bestDist = Math.floor(G.dist); store('mandoob_bestdist', String(G.bestDist)); }
    elOverScore.textContent = sc;
    elOverDist.textContent = Math.floor(G.dist) + ' م';
    elOverDeliv.textContent = G.deliveries;
    refreshBest();
    setTimeout(function () {
      if (G.state === 'over') elOver.classList.remove('hidden');
    }, 420);
  }

  document.getElementById('startBtn').addEventListener('click', function (e) { e.stopPropagation(); startGame(); });
  document.getElementById('againBtn').addEventListener('click', function (e) { e.stopPropagation(); startGame(); });
  elMute.addEventListener('click', function (e) {
    e.stopPropagation();
    Audio_.resume();
    var m = !Audio_.muted;
    Audio_.setMuted(m);
    elMuteIcon.textContent = m ? '🔇' : '🔊';
    if (m) Audio_.music(false);
    else if (G.state === 'play') Audio_.music(true);
  });

  /* ---------------- update ---------------- */
  function boxHit(ax, ay, aw, ah, bx, by, bw, bh) {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  }

  function update() {
    G.time++;
    var p = G.player;

    if (G.state === 'menu') {
      G.worldX += 1.7;
      p.phase += 0.24;
      if (G.time % 130 === 0) puff(p.x, GROUND, 2);
    }

    if (G.state === 'play') {
      G.speed = 4.3 + Math.min(4.9, G.dist * 0.0042);
      G.worldX += G.speed;
      G.dist = G.worldX / 10;
      G.score = G.dist + G.letters * 6 + G.deliveries * 30;

      // physics
      if (p.air) {
        p.vy += 0.86;
        p.y += p.vy;
        if (p.y >= GROUND) {
          p.y = GROUND; p.vy = 0; p.air = false; p.jumps = 0; p.squash = 1.14;
          puff(p.x, GROUND, 4);
        }
      }
      p.phase += 0.30 * (G.speed / 5);
      p.squash += (1 - p.squash) * 0.16;

      // spawn
      if (G.worldX + W + 40 >= G.nextObs) {
        spawnObstacle(G.nextObs);
        G.nextObs += G.speed * 60 * rnd(1.15, 1.95) + 30;
      }
      if (G.worldX + W + 40 >= G.nextPick) {
        spawnPickup(G.nextPick);
        G.nextPick += G.speed * 60 * rnd(0.9, 1.6) + 120;
      }
      if (G.worldX + W + 40 >= G.nextWin) {
        if (spawnWindow(G.nextWin)) G.nextWin += G.speed * 60 * rnd(2.2, 3.4) + 260;
        else G.nextWin += 120;
      }

      // collisions
      var pl = p.x - 12, pt = p.y - 49, pw = 24, phh = 49;
      var i, o, sx;
      for (i = 0; i < G.obstacles.length; i++) {
        o = G.obstacles[i];
        sx = o.x - G.worldX;
        if (sx > W + 60 || sx < -120) continue;
        if (boxHit(pl, pt, pw, phh, sx + 3, o.y + 3, o.w - 6, o.h - 3)) {
          endGame();
          return;
        }
      }
      for (i = 0; i < G.pickups.length; i++) {
        var pu = G.pickups[i];
        if (pu.taken) continue;
        sx = pu.x - G.worldX;
        if (sx > W + 60 || sx < -60) continue;
        if (boxHit(pl - 6, pt - 6, pw + 12, phh + 12, sx - 2, pu.y - 2, pu.w + 4, pu.h + 4)) {
          pu.taken = true;
          G.letters += 1;
          G.score += 6;
          sparkle(sx + pu.w / 2, pu.y + pu.h / 2, 'rgba(255,214,102,');
          Audio_.coin();
        }
      }
      for (i = 0; i < G.windows.length; i++) {
        var wn = G.windows[i];
        if (wn.delivered) continue;
        sx = wn.x - G.worldX;
        if (sx > W + 80 || sx < -80) continue;
        if (p.air && boxHit(pl, pt, pw, phh, sx, wn.y, wn.w, wn.h)) {
          wn.delivered = true;
          G.deliveries++;
          G.score += 30;
          sparkle(sx + wn.w / 2, wn.y + wn.h / 2, 'rgba(150,240,180,');
          Audio_.deliver();
          toast('تسليم', sx + wn.w / 2, wn.y - 40, '#7ef0b0');
        }
      }

      // cleanup
      if (G.obstacles.length > 24) G.obstacles = G.obstacles.filter(function (o) { return o.x - G.worldX > -140; });
      if (G.pickups.length > 60) G.pickups = G.pickups.filter(function (q) { return q.x - G.worldX > -80; });
      if (G.windows.length > 12) G.windows = G.windows.filter(function (q) { return q.x - G.worldX > -100; });
    }

    // particles / toasts / effects (all states)
    var alive = [];
    for (var j = 0; j < G.particles.length; j++) {
      var q = G.particles[j];
      q.life -= 0.028;
      if (q.ring) { q.r += 2.2; }
      else { q.x += q.vx; q.y += q.vy; q.vy += 0.06; q.vx *= 0.985; }
      if (q.life > 0) alive.push(q);
    }
    G.particles = alive;

    var at = [];
    for (var k = 0; k < G.toasts.length; k++) {
      var t = G.toasts[k];
      t.life -= 0.018; t.y -= 0.55;
      if (t.life > 0) at.push(t);
    }
    G.toasts = at;

    if (G.shake > 0) G.shake *= 0.86;
    if (G.flash > 0) G.flash -= 0.05;
  }

  /* ---------------- render ---------------- */
  function render() {
    ctx.setTransform(view.scale, 0, 0, view.scale, 0, 0);
    ctx.clearRect(0, 0, W, H);

    ctx.save();
    if (G.shake > 0.4) {
      ctx.translate(rnd(-G.shake, G.shake) * 0.5, rnd(-G.shake, G.shake) * 0.5);
    }

    drawSky(G.dist);
    drawFar(G.worldX * 0.10, G.dist);
    drawMid(G.worldX * 0.34, G.dist);

    // delivery windows sit on the buildings
    for (var i = 0; i < G.windows.length; i++) {
      var wn = G.windows[i];
      var wx = wn.x - G.worldX;
      if (wx > -90 && wx < W + 90) drawWindow(wn, wx);
    }

    drawNear(G.worldX * 0.62, G.dist);
    drawGround(G.worldX, G.dist);

    for (var j = 0; j < G.pickups.length; j++) {
      var pu = G.pickups[j];
      if (pu.taken) continue;
      var px = pu.x - G.worldX;
      if (px > -40 && px < W + 40) drawPickup(pu, px);
    }
    for (var k = 0; k < G.obstacles.length; k++) {
      var o = G.obstacles[k];
      var ox = o.x - G.worldX;
      if (ox > -90 && ox < W + 90) drawObstacle(o, ox);
    }

    drawRunner(G.player);
    drawParticles();
    drawToasts();
    ctx.restore();

    if (G.state === 'play' || G.state === 'over') drawHUD();

    if (G.flash > 0) {
      ctx.fillStyle = 'rgba(220,60,40,' + (G.flash * 0.35) + ')';
      ctx.fillRect(0, 0, W, H);
    }
  }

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
    if (document.hidden) { lastTs = 0; acc = 0; }
    else { lastTs = 0; }
  });

  fit();
  refreshBest();
  requestAnimationFrame(frame);

  if (location.search.indexOf('dev=1') > -1) {
    window.__mandoob = { get state() { return G; }, jump: jump, start: startGame };
  }

  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { });
    });
  }
})();
