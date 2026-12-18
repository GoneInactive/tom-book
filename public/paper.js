/* Draws the parchment and the title page. Written for Safari 12 and later. */
(function () {
  'use strict';
  function random(seed) {
    return function () {
      seed = (seed + 0x6D2B79F5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function drawPaper(canvas, w, h) {
    canvas.width = w; canvas.height = h;
    var ctx = canvas.getContext('2d');
    var rnd = random(1225);
    var big = Math.max(w, h);
    var i, g, x, y, r;
    ctx.fillStyle = '#e8d6b0';
    ctx.fillRect(0, 0, w, h);

    for (i = 0; i < 46; i++) { // uneven ageing
      x = rnd() * w; y = rnd() * h; r = big * (0.06 + rnd() * 0.22);
      g = ctx.createRadialGradient(x, y, 0, x, y, r);
      var tone = rnd() < 0.5 ? '255,244,214' : '176,132,78';
      g.addColorStop(0, 'rgba(' + tone + ',' + (0.05 + rnd() * 0.09).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(' + tone + ',0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }

    var tile = document.createElement('canvas'); // grain
    tile.width = tile.height = 256;
    var tctx = tile.getContext('2d');
    var img = tctx.createImageData(256, 256);
    for (i = 0; i < img.data.length; i += 4) {
      var dark = rnd() < 0.5;
      img.data[i] = dark ? 92 : 255; img.data[i + 1] = dark ? 62 : 248; img.data[i + 2] = dark ? 30 : 226;
      img.data[i + 3] = rnd() * 20;
    }
    tctx.putImageData(img, 0, 0);
    ctx.fillStyle = ctx.createPattern(tile, 'repeat');
    ctx.fillRect(0, 0, w, h);

    ctx.lineWidth = Math.max(1, big / 1800); // fibres
    for (i = 0; i < 240; i++) {
      x = rnd() * w; y = rnd() * h; r = big * (0.004 + rnd() * 0.016);
      var a = rnd() * Math.PI * 2;
      ctx.strokeStyle = 'rgba(110,76,40,' + (0.04 + rnd() * 0.1).toFixed(3) + ')';
      ctx.beginPath(); ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + Math.cos(a) * r, y + Math.sin(a) * r, x + Math.cos(a + 0.7) * r * 1.6, y + Math.sin(a + 0.7) * r * 1.6);
      ctx.stroke();
    }

    function edge(x0, y0, x1, y1, alpha) { // darkened edges, deepest at the spine
      g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, 'rgba(78,44,18,' + alpha + ')');
      g.addColorStop(0.35, 'rgba(98,60,26,' + alpha * 0.3 + ')');
      g.addColorStop(1, 'rgba(98,60,26,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    }
    var m = Math.min(w, h);
    edge(0, 0, m * 0.16, 0, 0.62);
    edge(w, 0, w - m * 0.09, 0, 0.34);
    edge(0, 0, 0, m * 0.09, 0.34);
    edge(0, h, 0, h - m * 0.09, 0.4);
  }

  function leaf(ctx, x, y, angle, size, color) {
    var tips = 4, i;
    ctx.save();
    ctx.translate(x, y); ctx.rotate(angle); ctx.scale(size, size);
    ctx.beginPath(); ctx.moveTo(0, 0);
    function side(s) {
      for (var k = 1; k <= tips; k++) {
        var u = s > 0 ? k / tips : 1 - k / tips;
        var mid = s > 0 ? (k - 0.5) / tips : 1 - (k - 0.5) / tips;
        var reach = u <= 0 || u >= 1 ? 0 : 0.3 * Math.sin(u * Math.PI) + 0.05;
        ctx.quadraticCurveTo(mid, s * 0.13 * Math.sin(mid * Math.PI), u, s * reach);
      }
    }
    side(1); side(-1);
    ctx.closePath(); ctx.fillStyle = color; ctx.fill();
    ctx.strokeStyle = 'rgba(236,220,184,.6)'; ctx.lineWidth = 0.022;
    ctx.beginPath(); ctx.moveTo(0.04, 0); ctx.lineTo(0.92, 0);
    for (i = 1; i < 4; i++) {
      ctx.moveTo(i * 0.22, 0); ctx.lineTo(i * 0.22 + 0.12, 0.13);
      ctx.moveTo(i * 0.22, 0); ctx.lineTo(i * 0.22 + 0.12, -0.13);
    }
    ctx.stroke(); ctx.restore();
  }

  function drawTitle(ctx, w, h, year) {
    ctx.save();
    var rnd = random(2027);
    var cx = w / 2, cy = h * 0.47, R = Math.min(w, h * 0.8) * 0.365;
    var greens = ['#39452a', '#46542f', '#2f3b27', '#525a33'];
    var n = 34, i, a, j;
    ctx.strokeStyle = '#4a3522'; ctx.lineWidth = R * 0.022;
    for (j = 0; j < 2; j++) {
      ctx.beginPath();
      for (i = 0; i <= 120; i++) {
        a = i / 120 * Math.PI * 2;
        var rr = R + Math.sin(a * 9 + j * Math.PI) * R * 0.028;
        ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      ctx.stroke();
    }
    for (i = 0; i < n; i++) {
      a = i / n * Math.PI * 2;
      var out = i % 2 ? 0.75 : -0.75;
      leaf(ctx, cx + Math.cos(a) * R, cy + Math.sin(a) * R,
        a + Math.PI / 2 - out + (rnd() - 0.5) * 0.3, R * (0.25 + rnd() * 0.06), greens[i % 4]);
    }
    for (i = 0; i < 11; i++) {
      a = i / 11 * Math.PI * 2 + 0.2;
      for (j = 0; j < 3; j++) {
        var b = j / 3 * Math.PI * 2 + i, br = R * 0.034;
        var bx = cx + Math.cos(a) * R + Math.cos(b) * br * 1.1, by = cy + Math.sin(a) * R + Math.sin(b) * br * 1.1;
        ctx.fillStyle = '#7d2024'; ctx.beginPath(); ctx.arc(bx, by, br, 0, 7); ctx.fill();
        ctx.fillStyle = 'rgba(245,220,190,.55)'; ctx.beginPath(); ctx.arc(bx - br * 0.3, by - br * 0.35, br * 0.22, 0, 7); ctx.fill();
      }
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#6d1f22';
    function line(text, size, dy) { ctx.font = '700 ' + R * size + 'px "Dancing Script"'; ctx.fillText(text, cx, cy + R * dy); }
    line('The', 0.2, -0.36);
    line('Spirit of', 0.35, -0.04);
    line('Christmas', 0.39, 0.34);
    ctx.fillStyle = '#4a3020';
    line(String(year), 0.15, 0.6);
    ctx.restore();
  }

  window.Paper = { drawPaper: drawPaper, drawTitle: drawTitle };
})();
