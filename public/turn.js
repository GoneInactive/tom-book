/* Turns a page: the sheet is cut into thin strips that follow a bending curve
   around the spine, which is the left edge of the screen. */
(function () {
  'use strict';
  var STRIPS = 72, LAG = 0.55, VIEW = 2.6;
  function smooth(t) { return t * t * (3 - 2 * t); }

  function drawSheet(ctx, front, back, w, h, t) {
    var x = 0, z = 0, reach = 0, parts = [], i;
    for (i = 0; i < STRIPS; i++) {
      var u = (i + 0.5) / STRIPS;
      var angle = Math.PI * smooth(Math.max(0, Math.min(1, t * (1 + LAG) - LAG * (1 - u))));
      var nx = x + Math.cos(angle) / STRIPS, nz = z + Math.sin(angle) / STRIPS;
      var s0 = VIEW / (VIEW - z), s1 = VIEW / (VIEW - nz);
      parts.push({ a: w * (0.5 + (x - 0.5) * s0), b: w * (0.5 + (nx - 0.5) * s1), s: (s0 + s1) / 2, lift: Math.sin(angle), i: i });
      x = nx; z = nz;
      reach = Math.max(reach, parts[i].b);
    }
    ctx.clearRect(0, 0, w, h);
    if (reach > 0) { // shadow falling on the page below
      var soft = w * (0.04 + 0.14 * Math.sin(Math.PI * t));
      var g = ctx.createLinearGradient(reach - 2, 0, reach + soft, 0);
      g.addColorStop(0, 'rgba(40,20,6,' + (0.42 * Math.sin(Math.PI * Math.min(1, t * 1.1 + 0.05))).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(40,20,6,0)');
      ctx.fillStyle = g; ctx.fillRect(reach - 2, 0, soft + 2, h);
    }
    parts.forEach(function (p) {
      var isFront = p.b > p.a, left = Math.round(Math.min(p.a, p.b)), wide = Math.round(Math.max(p.a, p.b)) - left;
      if (!wide || left > w || left + wide < 0) return;
      var sx = isFront ? p.i / STRIPS * w : (STRIPS - 1 - p.i) / STRIPS * w;
      var top = h * (0.5 - 0.5 * p.s), tall = h * p.s;
      ctx.drawImage(isFront ? front : back, sx, 0, w / STRIPS, h, left, top, wide, tall);
      ctx.fillStyle = isFront ? 'rgba(58,32,10,' + (0.4 * p.lift).toFixed(3) + ')' : 'rgba(58,32,10,' + (0.1 + 0.3 * p.lift).toFixed(3) + ')';
      ctx.fillRect(left, top, wide, tall);
    });
  }

  // reverse: the sheet comes back from the left and settles on top.
  function play(canvas, front, back, reverse) {
    var w = front.width, h = front.height, ctx = canvas.getContext('2d'), start = 0, ms = 1150;
    canvas.width = w; canvas.height = h;
    drawSheet(ctx, front, back, w, h, reverse ? 1 : 0);
    canvas.style.display = 'block';
    return new Promise(function (resolve) {
      requestAnimationFrame(function frame(now) {
        if (!start) start = now;
        var t = Math.min(1, (now - start) / ms);
        drawSheet(ctx, front, back, w, h, reverse ? 1 - t : t);
        if (t < 1) requestAnimationFrame(frame); else resolve();
      });
    });
  }
  function hide(canvas) { canvas.style.display = 'none'; canvas.width = canvas.height = 1; }
  window.Turn = { play: play, hide: hide };
})();
