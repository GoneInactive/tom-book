/* Words turn to snow. The ink is cut into small squares; each one lifts off in
   turn, sweeping across the page, pales into a snowflake and drifts away on
   the wind. Played backwards, snow blows in and settles into words. */
(function () {
  'use strict';
  var MOST = 9000, SWEEP = 0.85, PALE = 0.35;

  function random(seed) {
    return function () {
      seed = (seed + 0x6D2B79F5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // wind: 1 blows to the right and sweeps from the left, -1 the other way.
  function flakes(canvas, wind) {
    var w = canvas.width, h = canvas.height;
    var data = canvas.getContext('2d').getImageData(0, 0, w, h).data;
    var inked = 0, i;
    for (i = 3; i < data.length; i += 32) if (data[i] > 40) inked += 8;
    var cell = Math.max(4, Math.ceil(Math.sqrt(inked / MOST)));
    var k = w / 1000, rnd = random(7), out = [];
    for (var y = 0; y < h; y += cell) for (var x = 0; x < w; x += cell) {
      var a = 0, r = 0, g = 0, b = 0;
      for (var yy = y; yy < Math.min(h, y + cell); yy++) for (var xx = x; xx < Math.min(w, x + cell); xx++) {
        var o = (yy * w + xx) * 4, al = data[o + 3];
        if (al) { a += al; r += data[o] * al; g += data[o + 1] * al; b += data[o + 2] * al; }
      }
      if (a < 200) continue;
      var across = wind > 0 ? x / w : 1 - x / w;
      out.push({
        x: x, y: y, start: across * SWEEP + rnd() * 0.2, life: 0.9 + rnd() * 0.7,
        vx: wind * (70 + rnd() * 170) * k, vy: (-55 + rnd() * 70) * k, fall: (35 + rnd() * 50) * k,
        sway: (4 + rnd() * 10) * k, phase: rnd() * 6.3, grow: 1 + rnd() * 1.4,
        // the ink's colour, as one of 64, so flakes can be drawn in batches
        tint: (Math.min(3, (r / a) >> 6) << 4) | (Math.min(3, (g / a) >> 6) << 2) | Math.min(3, (b / a) >> 6),
        alpha: Math.min(1, a / (255 * cell * cell) * 2.2)
      });
    }
    return { cell: cell, list: out, k: k };
  }

  var styles = {};
  function style(tint, pale, alpha) { // 64 tints x 4 shades x 5 alphas
    var id = tint * 20 + pale * 5 + alpha;
    if (!styles[id]) {
      var c = [tint >> 4, (tint >> 2) & 3, tint & 3].map(function (v) { return v * 64 + 32; });
      var mix = pale / 3;
      styles[id] = 'rgba(' + c.map(function (v) { return Math.round(v + (255 - v) * mix); }).join(',') + ',' + ((alpha + 1) / 5).toFixed(2) + ')';
    }
    return styles[id];
  }

  // Draws every flake in the air at time t on the overlay.
  function drawAir(sky, f, t) {
    sky.clearRect(0, 0, sky.canvas.width, sky.canvas.height);
    var groups = {}, keys = [];
    f.list.forEach(function (p) {
      var age = t - p.start;
      if (age < 0 || age > p.life) return;
      var pale = Math.min(3, Math.floor(age / PALE * 3));
      var fade = 1 - Math.pow(age / p.life, 2);
      var alpha = Math.max(0, Math.min(4, Math.round(p.alpha * fade * 4)));
      var id = (p.tint * 4 + pale) * 5 + alpha;
      if (!groups[id]) { groups[id] = []; keys.push(id); }
      var size = age < PALE ? f.cell * (1 - 0.4 * age / PALE) : Math.max(2, f.cell * 0.5) * p.grow * f.k * 1.4;
      groups[id].push(
        p.x + p.vx * age + Math.sin(age * 3 + p.phase) * p.sway,
        p.y + p.vy * age + 0.5 * p.fall * age * age, size);
    });
    keys.forEach(function (id) {
      var g = groups[id];
      sky.fillStyle = style(Math.floor(id / 20), Math.floor(id / 5) % 4, id % 5);
      var round = Math.floor(id / 5) % 4 === 3; // white flakes are round, crumbs of ink square
      sky.beginPath();
      for (var i = 0; i < g.length; i += 3) {
        if (round) { sky.moveTo(g[i] + g[i + 2], g[i + 1]); sky.arc(g[i], g[i + 1], g[i + 2] * 0.6, 0, 6.283); } else sky.rect(g[i], g[i + 1], g[i + 2], g[i + 2]);
      }
      sky.fill();
    });
  }

  function run(overlay, f, onFrame) {
    var sky = overlay.getContext('2d'), longest = 0, start = 0;
    f.list.forEach(function (p) { longest = Math.max(longest, p.start + p.life); });
    overlay.style.display = 'block';
    return new Promise(function (resolve) {
      requestAnimationFrame(function frame(now) {
        if (!start) start = now;
        var t = (now - start) / 1000;
        onFrame(Math.min(t, longest), longest);
        if (t < longest) requestAnimationFrame(frame);
        else { sky.clearRect(0, 0, overlay.width, overlay.height); overlay.style.display = 'none'; resolve(); }
      });
    });
  }
  function fit(overlay, ink) {
    if (overlay.width !== ink.width || overlay.height !== ink.height) { overlay.width = ink.width; overlay.height = ink.height; }
  }

  // The words on `ink` blow away.
  function disperse(ink, overlay, wind) {
    fit(overlay, ink);
    var f = flakes(ink, wind), ctx = ink.getContext('2d'), sky = overlay.getContext('2d'), gone = 0;
    f.list.sort(function (a, b) { return a.start - b.start; });
    return run(overlay, f, function (t) {
      while (gone < f.list.length && f.list[gone].start <= t) {
        ctx.clearRect(f.list[gone].x, f.list[gone].y, f.cell, f.cell);
        gone++;
      }
      drawAir(sky, f, t);
    }).then(function () { ctx.clearRect(0, 0, ink.width, ink.height); });
  }

  // Snow blows in on `wind` and settles into the page drawn on `page`.
  function assemble(ink, overlay, page, wind) {
    fit(overlay, ink);
    var f = flakes(page, -wind), ctx = ink.getContext('2d'), sky = overlay.getContext('2d');
    f.list.sort(function (a, b) { return b.start - a.start; });
    var landed = 0;
    ctx.clearRect(0, 0, ink.width, ink.height);
    return run(overlay, f, function (t, longest) {
      var back = longest - t;
      while (landed < f.list.length && f.list[landed].start >= back) {
        var p = f.list[landed++];
        ctx.drawImage(page, p.x, p.y, f.cell, f.cell, p.x, p.y, f.cell, f.cell);
      }
      drawAir(sky, f, back);
    }).then(function () {
      ctx.clearRect(0, 0, ink.width, ink.height);
      ctx.drawImage(page, 0, 0);
    });
  }

  window.Snow = { disperse: disperse, assemble: assemble };
})();
