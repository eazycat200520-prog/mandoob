/* «مندوب» — endless runner. All art drawn in code. */
(function () {
  'use strict';

  var W = 360, H = 640;
  var GROUND = 508;            // ground line (player feet)
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var stage = document.getElementById('stage');

  var view = { scale: 1, dpr: 1, w: W, h: H };

  function fit() {
    var vw = stage.clientWidth || window.innerWidth;
    var vh = stage.clientHeight || window.innerHeight;
    var s = Math.min(vw / W, vh / H);
    var cw = Math.round(W * s), ch = Math.round(H * s);
    view.dpr = Math.min(window.devicePixelRatio || 1, 2);
    view.scale = (cw / W) * view.dpr;
    canvas.style.width = cw + 'px';
    canvas.style.height = ch + 'px';
    canvas.width = Math.round(cw * view.dpr);
    canvas.height = Math.round(ch * view.dpr);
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

  var SKY = [
    { top: [110, 197, 245], mid: [178, 224, 250], low: [240, 226, 197], sun: [255, 244, 214], night: 0 },
    { top: [54, 76, 138], mid: [214, 118, 96], low: [255, 176, 96], sun: [255, 222, 150], night: 0.15 },
    { top: [10, 22, 44], mid: [26, 42, 78], low: [58, 62, 96], sun: [238, 240, 255], night: 1 }
  ];

  function skyPhase(d) {
    var cycle = (d / 900) % 3;           // day -> sunset -> night, ~900m each
    var i = Math.floor(cycle), t = cycle - i;
    var a = SKY[i], b = SKY[(i + 1) % 3];
    return { a: a, b: b, t: t };
  }

  function drawSky(d) {
    var ph = skyPhase(d);
    var g = ctx.createLinearGradient(0, 0, 0, GROUND + 40);
    g.addColorStop(0, mix(ph.a.top, ph.b.top, ph.t));
    g.addColorStop(0.52, mix(ph.a.mid, ph.b.mid, ph.t));
    g.addColorStop(1, mix(ph.a.low, ph.b.low, ph.t));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, GROUND + 40);

    var night = lerp(ph.a.night, ph.b.night, ph.t);
    if (night > 0.05) drawStars(night);

    // sun / moon
    var sunX = 268, sunY = 96;
    var sunCol = mix(ph.a.sun, ph.b.sun, ph.t);
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = sunCol;
    if (night > 0.55) {
      ctx.beginPath(); ctx.arc(sunX, sunY, 21, 0, Math.PI * 2); ctx.fill();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath(); ctx.arc(sunX - 10, sunY - 7, 19, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.beginPath(); ctx.arc(sunX, sunY, 26, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.16;
      ctx.beginPath(); ctx.arc(sunX, sunY, 46, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  var stars = null;
  function drawStars(alpha) {
    if (!stars) {
      stars = [];
      for (var i = 0; i < 46; i++) {
        stars.push({ x: hash(i * 3.1) * W, y: hash(i * 7.7) * 330 + 8, r: 0.5 + hash(i * 1.3) * 1.3, p: hash(i * 5.5) * 6.28 });
      }
    }
    ctx.save();
    for (var j = 0; j < stars.length; j++) {
      var s = stars[j];
      var tw = 0.55 + 0.45 * Math.sin(G.time * 0.06 + s.p);
      ctx.globalAlpha = alpha * tw;
      ctx.fillStyle = '#fff8e1';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  /* ---------------- far skyline (domes + minarets) ---------------- */
  function drawFar(off, d) {
    var ph = skyPhase(d);
    var night = lerp(ph.a.night, ph.b.night, ph.t);
    var col = mix([58, 82, 116], [12, 20, 38], night);
    ctx.save();
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.55;
    var baseY = GROUND - 18;
    var period = 760;
    var start = Math.floor(off / period) - 1;
    for (var k = start; k < start + 4; k++) {
      var bx = k * period - off;
      var seed = k * 13.7;
      var x = bx;
      for (var i = 0; i < 6; i++) {
        var h = 60 + hash(seed + i) * 90;
        var w = 46 + hash(seed + i * 2.3) * 40;
        var y = baseY - h;
        ctx.fillRect(x, y, w, h);
        if (hash(seed + i * 4.1) > 0.62) {
          // dome
          ctx.beginPath();
          ctx.arc(x + w / 2, y, w * 0.42, Math.PI, 0);
          ctx.fill();
        }
        if (hash(seed + i * 6.7) > 0.78) {
          // minaret
          var mx = x + w * 0.5, mh = h + 46;
          ctx.fillRect(mx - 4, baseY - mh, 8, mh);
          ctx.beginPath();
          ctx.moveTo(mx - 6, baseY - mh);
          ctx.lineTo(mx, baseY - mh - 13);
          ctx.lineTo(mx + 6, baseY - mh);
          ctx.closePath(); ctx.fill();
        }
        x += w + 4 + hash(seed + i * 9.9) * 14;
      }
    }
    ctx.restore();
  }

  /* ---------------- mid buildings with mashrabiya ---------------- */
  function drawMid(off, d) {
    var ph = skyPhase(d);
    var night = lerp(ph.a.night, ph.b.night, ph.t);
    var baseY = GROUND - 4;
    var period = 560;
    var start = Math.floor(off / period) - 1;

    for (var k = start; k < start + 4; k++) {
      var bx = k * period - off;
      var seed = k * 31.3;
      var x = bx;
      for (var i = 0; i < 4; i++) {
        var w = 84 + hash(seed + i) * 46;
        var h = 118 + hash(seed + i * 3.7) * 96;
        var y = baseY - h;
        var tone = hash(seed + i * 5.1);
        var wallDay = tone > 0.5 ? [216, 176, 132] : (tone > 0.25 ? [190, 156, 122] : [206, 190, 166]);
        var wallNight = [40, 46, 66];
        ctx.fillStyle = mix(wallDay, wallNight, night * 0.88);
        ctx.fillRect(x, y, w, h);
        // roof lip
        ctx.fillStyle = 'rgba(0,0,0,.13)';
        ctx.fillRect(x - 3, y - 5, w + 6, 6);

        // windows (mashrabiya)
        var cols = 2, rows = Math.max(2, Math.floor(h / 46));
        for (var c = 0; c < cols; c++) {
          for (var r = 0; r < rows; r++) {
            var wx = x + 12 + c * (w - 34) / 1 + (c === 0 ? 0 : (w - 24) - 12 - (w - 34));
            wx = x + 12 + c * (w - 40) + c * 4;
            var wy = y + 16 + r * 44;
            if (wy + 30 > baseY - 8) continue;
            var ww = 22, wh = 30;
            var lit = hash(seed + i * 7 + c * 3 + r * 11);
            if (night > 0.45 && lit > 0.45) {
              ctx.fillStyle = 'rgba(255,206,120,' + (0.55 + lit * 0.35) + ')';
            } else {
              ctx.fillStyle = 'rgba(46,34,26,' + (0.55 + night * 0.3) + ')';
            }
            ctx.fillRect(wx, wy, ww, wh);
            // lattice
            ctx.strokeStyle = night > 0.45 && lit > 0.45 ? 'rgba(120,70,20,.55)' : 'rgba(90,66,44,.75)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(wx, wy + wh / 2); ctx.lineTo(wx + ww, wy + wh / 2);
            ctx.moveTo(wx + ww / 2, wy); ctx.lineTo(wx + ww / 2, wy + wh);
            ctx.moveTo(wx, wy); ctx.lineTo(wx + ww, wy + wh);
            ctx.moveTo(wx + ww, wy); ctx.lineTo(wx, wy + wh);
            ctx.stroke();
            // frame
            ctx.strokeStyle = 'rgba(60,40,28,.65)';
            ctx.strokeRect(wx + 0.5, wy + 0.5, ww - 1, wh - 1);
          }
        }

        // balcony with laundry
        if (hash(seed + i * 2.9) > 0.45 && h > 150) {
          var by = y + 54;
          ctx.fillStyle = mix([150, 116, 84], [30, 34, 50], night * 0.85);
          ctx.fillRect(x + 8, by, w - 16, 5);
          ctx.fillRect(x + 10, by + 5, 3, 12);
          ctx.fillRect(x + w - 13, by + 5, 3, 12);
          // laundry
          var cloths = ['#e0554f', '#f2c14e', '#6bb7d6', '#f5f2ea'];
          for (var q = 0; q < 3; q++) {
            ctx.fillStyle = cloths[(q + i) % 4];
            ctx.globalAlpha = night > 0.5 ? 0.5 : 0.95;
            ctx.fillRect(x + 16 + q * 18, by + 6, 9, 11 + (q % 2) * 3);
            ctx.globalAlpha = 1;
          }
        }
        x += w + 8 + hash(seed + i * 8.3) * 20;
      }
    }
  }

  /* ---------------- near props: palms, lamps, kiosk ---------------- */
  function palm(x, baseY, h, flip) {
    ctx.save();
    ctx.translate(x, baseY);
    if (flip) ctx.scale(-1, 1);
    ctx.strokeStyle = '#8a6a45';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(6, -h * 0.55, 2, -h);
    ctx.stroke();
    ctx.strokeStyle = '#6f5334';
    ctx.lineWidth = 2;
    for (var i = 1; i < 6; i++) {
      var ty = -h * (i / 6);
      ctx.beginPath(); ctx.moveTo(-3, ty); ctx.lineTo(4, ty - 2); ctx.stroke();
    }
    // fronds
    var f = 6;
    for (var j = 0; j < f; j++) {
      var a = -Math.PI / 2 + (j - (f - 1) / 2) * 0.46;
      var len = h * 0.42;
      ctx.strokeStyle = j % 2 ? '#2f7a4e' : '#276a44';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(2, -h);
      ctx.quadraticCurveTo(2 + Math.cos(a) * len * 0.6, -h + Math.sin(a) * len * 0.8,
        2 + Math.cos(a) * len, -h + Math.sin(a) * len * 0.9 + 16);
      ctx.stroke();
    }
    ctx.restore();
  }

  function lamp(x, baseY, lit) {
    ctx.save();
    ctx.strokeStyle = '#3f4752';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x, baseY);
    ctx.lineTo(x, baseY - 104);
    ctx.quadraticCurveTo(x, baseY - 118, x + 16, baseY - 118);
    ctx.stroke();
    ctx.fillStyle = lit ? '#ffd98a' : '#5a6472';
    ctx.beginPath();
    ctx.ellipse(x + 18, baseY - 112, 6, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    if (lit) {
      var g = ctx.createRadialGradient(x + 18, baseY - 112, 2, x + 18, baseY - 112, 40);
      g.addColorStop(0, 'rgba(255,220,140,.42)');
      g.addColorStop(1, 'rgba(255,220,140,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x + 18, baseY - 112, 40, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function kiosk(x, baseY) {
    ctx.save();
    // body
    ctx.fillStyle = '#2f7f8f';
    ctx.fillRect(x, baseY - 62, 66, 62);
    ctx.fillStyle = '#1f5f6b';
    ctx.fillRect(x, baseY - 62, 66, 10);
    // awning stripes
    for (var i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? '#f5f0e3' : '#d94f4f';
      ctx.fillRect(x + i * 11, baseY - 78, 11, 16);
    }
    // window
    ctx.fillStyle = 'rgba(255,238,190,.92)';
    ctx.fillRect(x + 8, baseY - 54, 26, 20);
    ctx.fillStyle = 'rgba(120,80,30,.35)';
    ctx.fillRect(x + 20, baseY - 54, 2, 20);
    // shelf bottles
    ctx.fillStyle = '#8fd0c0';
    ctx.fillRect(x + 42, baseY - 52, 6, 14);
    ctx.fillRect(x + 52, baseY - 48, 5, 10);
    ctx.restore();
  }

  function drawNear(off, d) {
    var ph = skyPhase(d);
    var night = lerp(ph.a.night, ph.b.night, ph.t);
    var baseY = GROUND - 2;
    var period = 300;
    var start = Math.floor(off / period) - 1;
    for (var k = start; k < start + 4; k++) {
      var seed = k * 17.1;
      var x = k * period - off + hash(seed) * 60;
      var kind = hash(seed + 2.2);
      if (kind < 0.42) palm(x, baseY, 118 + hash(seed + 4) * 46, hash(seed + 5) > 0.5);
      else if (kind < 0.74) lamp(x, baseY, night > 0.35);
      else kiosk(x, baseY);
    }
  }

  /* ---------------- ground ---------------- */
  function drawGround(off, d) {
    var ph = skyPhase(d);
    var night = lerp(ph.a.night, ph.b.night, ph.t);

    // sidewalk
    var walkDay = [232, 216, 186], walkNight = [58, 58, 72];
    ctx.fillStyle = mix(walkDay, walkNight, night * 0.82);
    ctx.fillRect(0, GROUND, W, 56);
    // tiles
    ctx.strokeStyle = 'rgba(120,100,74,' + (0.45 - night * 0.2) + ')';
    ctx.lineWidth = 1;
    var tile = 40, to = off % tile;
    for (var x = -to; x < W + tile; x += tile) {
      ctx.beginPath(); ctx.moveTo(x, GROUND); ctx.lineTo(x - 10, GROUND + 56); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(0, GROUND + 28); ctx.lineTo(W, GROUND + 28); ctx.stroke();

    // curb
    ctx.fillStyle = mix([196, 178, 148], [44, 46, 58], night * 0.82);
    ctx.fillRect(0, GROUND + 56, W, 12);
    ctx.fillStyle = 'rgba(255,255,255,.12)';
    ctx.fillRect(0, GROUND + 56, W, 3);

    // road
    ctx.fillStyle = mix([62, 66, 76], [20, 22, 30], night * 0.85);
    ctx.fillRect(0, GROUND + 68, W, H - GROUND - 68);
    // dashes
    ctx.fillStyle = 'rgba(240,235,220,' + (0.5 - night * 0.18) + ')';
    var dsp = 56, doff = off % dsp;
    for (var dx = -doff; dx < W + dsp; dx += dsp) {
      ctx.fillRect(dx, GROUND + 96, 26, 5);
    }
    // kerb shadow
    var g = ctx.createLinearGradient(0, GROUND + 68, 0, GROUND + 92);
    g.addColorStop(0, 'rgba(0,0,0,.28)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, GROUND + 68, W, 24);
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
    ctx.globalAlpha = 0.28 * sh;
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
    var shorts = '#2b3a55';
    var cap = '#d94f4f', capDark = '#a83a3a';

    // ---- back leg ----
    var fA = air ? [10, -8] : [6 + swing * 10, -Math.max(0, swing) * 5];
    var fB = air ? [-9, -3] : [-6 - swing * 10, -Math.max(0, -swing) * 5];

    function leg(fx, fy, shade) {
      ctx.strokeStyle = shade ? '#22304a' : shorts;
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -24);
      ctx.lineTo(fx * 0.6, -13);
      ctx.lineTo(fx, fy);
      ctx.stroke();
      // shoe
      ctx.fillStyle = shade ? '#d8d2c6' : '#f2ede2';
      ctx.beginPath();
      ctx.ellipse(fx + 2, fy + 1, 6, 3.6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    leg(fB[0], fB[1], true);

    // ---- satchel on the back ----
    ctx.fillStyle = '#8a5a33';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(-21, -46, 15, 22, 4) : ctx.rect(-21, -46, 15, 22);
    ctx.fill();
    ctx.fillStyle = '#6f4527';
    ctx.fillRect(-21, -46, 15, 5);
    // letters poking out
    ctx.save();
    ctx.translate(-17, -50);
    ctx.rotate(-0.25);
    ctx.fillStyle = '#fdf6e6';
    ctx.fillRect(-5, -7, 11, 8);
    ctx.strokeStyle = '#c9b48a';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(-5, -7, 11, 8);
    ctx.restore();

    // ---- torso ----
    ctx.fillStyle = vest;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(-11, -50, 23, 28, 6); else ctx.rect(-11, -50, 23, 28);
    ctx.fill();
    ctx.fillStyle = vestDark;
    ctx.fillRect(-11, -30, 23, 4);
    // reflective band
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.fillRect(-11, -42, 23, 3.5);
    // badge
    ctx.fillStyle = '#ffd166';
    ctx.beginPath(); ctx.arc(6, -35, 3, 0, Math.PI * 2); ctx.fill();

    // ---- front leg ----
    leg(fA[0], fA[1], false);

    // ---- head ----
    var hy = -62;
    ctx.fillStyle = skin;
    ctx.beginPath(); ctx.arc(1, hy, 11.5, 0, Math.PI * 2); ctx.fill();
    // ear
    ctx.fillStyle = skinDark;
    ctx.beginPath(); ctx.arc(-8, hy + 2, 3, 0, Math.PI * 2); ctx.fill();
    // hair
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
    // smile
    ctx.beginPath();
    ctx.arc(5, hy + 3, 4, 0.15 * Math.PI, 0.75 * Math.PI);
    ctx.stroke();

    // ---- front arm with an envelope ----
    var armA = air ? -1.1 : Math.sin(ph + Math.PI) * 0.9;
    ctx.save();
    ctx.translate(7, -45);
    ctx.rotate(armA * 0.7 - 0.2);
    ctx.strokeStyle = skin;
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(0, 15);
    ctx.stroke();
    // envelope in hand
    ctx.translate(0, 17);
    ctx.rotate(0.18);
    ctx.fillStyle = '#fdf6e6';
    ctx.fillRect(-6, -4, 13, 9);
    ctx.strokeStyle = '#c9b48a';
    ctx.lineWidth = 0.9;
    ctx.strokeRect(-6, -4, 13, 9);
    ctx.beginPath(); ctx.moveTo(-6, -4); ctx.lineTo(0.5, 0.5); ctx.lineTo(7, -4); ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  /* ---------------- obstacles ---------------- */
  var OB_TYPES = ['crate', 'cat', 'bin', 'cart', 'tires'];

  function spawnObstacle(wx) {
    var maxTier = G.dist > 260 ? 5 : (G.dist > 110 ? 4 : 3);
    var type = OB_TYPES[Math.floor(Math.random() * maxTier)] || 'crate';
    var o = { type: type, x: wx, hit: false, seed: Math.random() * 10 };
    if (type === 'crate') { o.w = 34; o.h = 36; }
    else if (type === 'cat') { o.w = 30; o.h = 26; }
    else if (type === 'bin') { o.w = 26; o.h = 36; }
    else if (type === 'cart') { o.w = 60; o.h = 54; }
    else { o.w = 40; o.h = 30; }
    o.y = GROUND - o.h;
    G.obstacles.push(o);
  }

  function drawObstacle(o, x) {
    var y = o.y;
    ctx.save();
    // contact shadow
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(x + o.w / 2, GROUND + 3, o.w * 0.55, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    if (o.type === 'crate') {
      ctx.fillStyle = '#a9793f';
      ctx.fillRect(x, y, o.w, o.h);
      ctx.fillStyle = '#c08c4c';
      ctx.fillRect(x + 2, y + 2, o.w - 4, o.h - 4);
      ctx.strokeStyle = '#7d5729';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(x + 1, y + 1, o.w - 2, o.h - 2);
      ctx.beginPath();
      ctx.moveTo(x + 3, y + 3); ctx.lineTo(x + o.w - 3, y + o.h - 3);
      ctx.moveTo(x + o.w - 3, y + 3); ctx.lineTo(x + 3, y + o.h - 3);
      ctx.stroke();
    } else if (o.type === 'cat') {
      ctx.fillStyle = '#4a4a55';
      ctx.beginPath();
      ctx.ellipse(x + 15, y + 20, 13, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath(); ctx.arc(x + 22, y + 9, 8, 0, Math.PI * 2); ctx.fill();
      // ears
      ctx.beginPath();
      ctx.moveTo(x + 17, y + 3); ctx.lineTo(x + 19, y - 4); ctx.lineTo(x + 23, y + 2);
      ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x + 25, y + 2); ctx.lineTo(x + 29, y - 4); ctx.lineTo(x + 31, y + 4);
      ctx.closePath(); ctx.fill();
      // eyes
      ctx.fillStyle = '#ffe680';
      ctx.beginPath(); ctx.arc(x + 20, y + 9, 1.7, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(x + 26, y + 9, 1.7, 0, 6.3); ctx.fill();
      // tail
      ctx.strokeStyle = '#4a4a55';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + 3, y + 22);
      ctx.quadraticCurveTo(x - 6, y + 14, x + 2, y + 6);
      ctx.stroke();
    } else if (o.type === 'bin') {
      ctx.fillStyle = '#2f7d5c';
      ctx.fillRect(x + 1, y + 6, o.w - 2, o.h - 6);
      ctx.fillStyle = '#3d9c74';
      ctx.fillRect(x + 4, y + 10, o.w - 8, o.h - 14);
      ctx.fillStyle = '#26664b';
      ctx.fillRect(x - 2, y, o.w + 4, 8);
      ctx.fillStyle = '#1d4f3a';
      ctx.fillRect(x + o.w / 2 - 3, y - 3, 6, 4);
    } else if (o.type === 'cart') {
      // wheels
      ctx.fillStyle = '#2c2c33';
      ctx.beginPath(); ctx.arc(x + 14, GROUND - 6, 8, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(x + 46, GROUND - 6, 8, 0, 6.3); ctx.fill();
      ctx.fillStyle = '#6b6b76';
      ctx.beginPath(); ctx.arc(x + 14, GROUND - 6, 3, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(x + 46, GROUND - 6, 3, 0, 6.3); ctx.fill();
      // body
      ctx.fillStyle = '#c1502e';
      ctx.fillRect(x + 2, y + 16, o.w - 4, 30);
      ctx.fillStyle = '#e0673f';
      ctx.fillRect(x + 5, y + 20, o.w - 10, 12);
      // pot
      ctx.fillStyle = '#8f9aa8';
      ctx.beginPath();
      ctx.moveTo(x + 18, y + 20); ctx.lineTo(x + 42, y + 20);
      ctx.lineTo(x + 38, y + 8); ctx.lineTo(x + 22, y + 8);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffd166';
      ctx.beginPath(); ctx.arc(x + 30, y + 6, 4, 0, 6.3); ctx.fill();
      // steam
      ctx.strokeStyle = 'rgba(255,255,255,.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + 27, y + 2);
      ctx.quadraticCurveTo(x + 24, y - 4, x + 28, y - 9);
      ctx.stroke();
    } else {
      // tires
      ctx.fillStyle = '#2b2b31';
      ctx.beginPath(); ctx.arc(x + 12, y + 20, 12, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(x + 30, y + 20, 12, 0, 6.3); ctx.fill();
      ctx.fillStyle = '#3d3d45';
      ctx.beginPath(); ctx.arc(x + 12, y + 20, 5, 0, 6.3); ctx.fill();
      ctx.beginPath(); ctx.arc(x + 30, y + 20, 5, 0, 6.3); ctx.fill();
      ctx.fillStyle = '#2b2b31';
      ctx.beginPath(); ctx.arc(x + 21, y + 8, 11, 0, 6.3); ctx.fill();
      ctx.fillStyle = '#3d3d45';
      ctx.beginPath(); ctx.arc(x + 21, y + 8, 4.5, 0, 6.3); ctx.fill();
    }
    ctx.restore();
  }

  /* ---------------- pickups ---------------- */
  function spawnPickup(wx) {
    var r = Math.random();
    var baseY = GROUND - rnd(46, 96);
    if (r < 0.34) {
      // arc of letters over a jump
      for (var i = 0; i < 3; i++) {
        G.pickups.push({
          kind: 'letter', x: wx + i * 42, y: baseY - Math.sin((i / 2) * Math.PI) * 42,
          w: 22, h: 15, taken: false, ph: Math.random() * 6.3
        });
      }
    } else if (r < 0.62) {
      for (var j = 0; j < 4; j++) {
        G.pickups.push({ kind: 'coin', x: wx + j * 34, y: baseY, w: 18, h: 18, taken: false, ph: Math.random() * 6.3 });
      }
    } else {
      G.pickups.push({ kind: 'letter', x: wx, y: GROUND - 150, w: 22, h: 15, taken: false, ph: Math.random() * 6.3 });
    }
  }

  function drawPickup(p, x) {
    var bob = Math.sin(G.time * 0.09 + p.ph) * 3;
    var y = p.y + bob;
    ctx.save();
    ctx.translate(x + p.w / 2, y + p.h / 2);
    // glow
    var g = ctx.createRadialGradient(0, 0, 1, 0, 0, 22);
    g.addColorStop(0, p.kind === 'coin' ? 'rgba(255,214,102,.42)' : 'rgba(180,230,255,.34)');
    g.addColorStop(1, 'rgba(255,214,102,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, 22, 0, 6.3); ctx.fill();

    if (p.kind === 'coin') {
      var sc = Math.abs(Math.cos(G.time * 0.06 + p.ph));
      ctx.scale(0.35 + sc * 0.65, 1);
      ctx.fillStyle = '#ffd166';
      ctx.beginPath(); ctx.arc(0, 0, 9, 0, 6.3); ctx.fill();
      ctx.fillStyle = '#e0a52a';
      ctx.beginPath(); ctx.arc(0, 0, 6.2, 0, 6.3); ctx.fill();
      ctx.fillStyle = '#fff0b8';
      ctx.beginPath(); ctx.arc(-1.6, -1.6, 2, 0, 6.3); ctx.fill();
    } else {
      ctx.rotate(-0.12);
      ctx.fillStyle = '#fdf6e6';
      ctx.fillRect(-11, -7.5, 22, 15);
      ctx.strokeStyle = '#c9b48a';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(-11, -7.5, 22, 15);
      ctx.beginPath();
      ctx.moveTo(-11, -7.5); ctx.lineTo(0, 1); ctx.lineTo(11, -7.5);
      ctx.stroke();
      // wax seal
      ctx.fillStyle = '#d94f4f';
      ctx.beginPath(); ctx.arc(0, 1.5, 3.2, 0, 6.3); ctx.fill();
    }
    ctx.restore();
  }

  /* ---------------- delivery windows ---------------- */
  function spawnWindow(wx) {
    // keep clear of obstacles
    for (var i = 0; i < G.obstacles.length; i++) {
      var o = G.obstacles[i];
      if (Math.abs(o.x - wx) < 90) return false;
    }
    G.windows.push({
      x: wx, y: GROUND - rnd(178, 226), w: 52, h: 52,
      delivered: false, missed: false, ph: Math.random() * 6.3
    });
    return true;
  }

  function drawWindow(wn, x) {
    var y = wn.y;
    var ph = G.time * 0.08 + wn.ph;
    ctx.save();
    // sill
    ctx.fillStyle = 'rgba(0,0,0,.16)';
    ctx.fillRect(x - 4, y + wn.h, wn.w + 8, 5);
    // frame
    ctx.fillStyle = '#8a5a33';
    ctx.fillRect(x - 4, y - 4, wn.w + 8, wn.h + 8);
    ctx.fillStyle = wn.delivered ? 'rgba(190,235,190,.95)' : 'rgba(255,222,150,.92)';
    ctx.fillRect(x, y, wn.w, wn.h);
    // lattice
    ctx.strokeStyle = 'rgba(120,74,36,.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y + wn.h / 2); ctx.lineTo(x + wn.w, y + wn.h / 2);
    ctx.moveTo(x + wn.w / 2, y); ctx.lineTo(x + wn.w / 2, y + wn.h);
    ctx.stroke();
    // resident
    var cx = x + wn.w / 2, cy = y + wn.h - 8;
    ctx.fillStyle = wn.delivered ? '#3f8a5a' : '#4b6b8f';
    ctx.beginPath();
    ctx.moveTo(cx - 13, y + wn.h); ctx.lineTo(cx - 9, cy - 4);
    ctx.lineTo(cx + 9, cy - 4); ctx.lineTo(cx + 13, y + wn.h);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e0ac7e';
    ctx.beginPath(); ctx.arc(cx, cy - 12, 7.5, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#2a1d16';
    ctx.beginPath(); ctx.arc(cx, cy - 14, 7.5, Math.PI * 1.02, Math.PI * 1.98); ctx.fill();
    // eyes + smile
    ctx.fillStyle = '#241a14';
    ctx.beginPath(); ctx.arc(cx - 2.6, cy - 12, 1.2, 0, 6.3); ctx.fill();
    ctx.beginPath(); ctx.arc(cx + 2.6, cy - 12, 1.2, 0, 6.3); ctx.fill();
    ctx.strokeStyle = '#241a14';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(cx, cy - 10, 3, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    // waving arm
    if (!wn.delivered) {
      var a = Math.sin(ph) * 0.5;
      ctx.save();
      ctx.translate(cx + 11, cy - 4);
      ctx.rotate(-0.9 + a);
      ctx.strokeStyle = '#e0ac7e';
      ctx.lineWidth = 3.6;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -13); ctx.stroke();
      ctx.fillStyle = '#e0ac7e';
      ctx.beginPath(); ctx.arc(0, -15, 3, 0, 6.3); ctx.fill();
      ctx.restore();
    }
    // little sign / door number
    ctx.fillStyle = 'rgba(90,60,34,.85)';
    ctx.fillRect(x + wn.w / 2 - 8, y - 14, 16, 9);
    ctx.fillStyle = '#ffe9b0';
    ctx.font = 'bold 7px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(wn.delivered ? '✓' : '★', x + wn.w / 2, y - 6.6);
    if (wn.delivered) {
      ctx.fillStyle = '#2f7d4f';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText('✓', x + wn.w - 9, y + 14);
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
    // score pill
    ctx.fillStyle = 'rgba(10,20,34,.42)';
    var pw = 116, phh = 34;
    if (ctx.roundRect) {
      ctx.beginPath(); ctx.roundRect(W - pad - pw, pad, pw, phh, 17); ctx.fill();
    } else ctx.fillRect(W - pad - pw, pad, pw, phh);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 20px "Cairo",sans-serif';
    ctx.fillText(String(Math.floor(G.score)), W - pad - 12, pad + 24);
    ctx.font = 'bold 11px "Cairo",sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,.7)';
    ctx.fillText('نقطة', W - pad - 12 - ctx.measureText(String(Math.floor(G.score))).width - 42, pad + 23);

    // distance pill (left)
    var dw = 96;
    ctx.fillStyle = 'rgba(10,20,34,.42)';
    if (ctx.roundRect) {
      ctx.beginPath(); ctx.roundRect(pad + 46, pad, dw, phh, 17); ctx.fill();
    } else ctx.fillRect(pad + 46, pad, dw, phh);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 18px "Cairo",sans-serif';
    ctx.fillText(Math.floor(G.dist) + ' م', pad + 58, pad + 24);

    // letters counter
    ctx.save();
    ctx.translate(pad + 22, pad + 17);
    ctx.fillStyle = '#fdf6e6';
    ctx.fillRect(-11, -7, 22, 14);
    ctx.strokeStyle = '#c9b48a';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(-11, -7, 22, 14);
    ctx.beginPath(); ctx.moveTo(-11, -7); ctx.lineTo(0, 1); ctx.lineTo(11, -7); ctx.stroke();
    ctx.fillStyle = '#ffd166';
    ctx.font = 'bold 13px "Cairo",sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(G.letters), 0, 22);
    ctx.restore();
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
      G.score = G.dist + G.letters * 4 + G.deliveries * 30;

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
        if (boxHit(pl - 4, pt - 4, pw + 8, phh + 8, sx, pu.y - 4, pu.w, pu.h + 8)) {
          pu.taken = true;
          if (pu.kind === 'coin') {
            G.letters += 0; G.score += 0;
            G.dist += 0;
            G.bonusCoin = (G.bonusCoin || 0) + 3;
            G.score += 3;
            sparkle(sx + pu.w / 2, pu.y + pu.h / 2, 'rgba(255,214,102,');
            Audio_.coin();
          } else {
            G.letters += 1;
            G.score += 4;
            sparkle(sx + pu.w / 2, pu.y + pu.h / 2, 'rgba(190,235,255,');
            Audio_.coin();
            toast('+جواب', sx + pu.w / 2, pu.y - 8, '#bde8ff');
          }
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
          toast('تسليم! +٣٠', sx + wn.w / 2, wn.y - 18, '#9df0b4');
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

    drawHUD();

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

  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { });
    });
  }
})();
