/* Handwriting. Each letter is drawn from the font, thinned to the path a pen
   would take (Zhang-Suen), and traced into strokes. Every pixel of the letter
   then appears when the pen passes the nearest point of that path, so the full
   shape of the letter flows out of the nib.
   The thin-and-trace approach comes from riddle by Maxime Rivest (MIT). */
(function () {
  'use strict';
  var FONT = '"Dancing Script"';
  var INK = [43, 26, 18];
  var DX = [0, 1, 1, 1, 0, -1, -1, -1], DY = [-1, -1, 0, 1, 1, 1, 0, -1];
  var cache = {};
  var scratch = document.createElement('canvas');
  var sctx = scratch.getContext('2d', { willReadFrequently: true });

  function fontOf(size) { return '500 ' + size + 'px ' + FONT; }

  function thin(mask, w, h) {
    var step = DX.map(function (dx, i) { return DY[i] * w + dx; });
    var p = new Uint8Array(8), changed = true;
    while (changed) {
      changed = false;
      for (var phase = 0; phase < 2; phase++) {
        var clear = [];
        for (var y = 1; y < h - 1; y++) for (var x = 1; x < w - 1; x++) {
          var at = y * w + x;
          if (!mask[at]) continue;
          var b = 0, a = 0, i;
          for (i = 0; i < 8; i++) { p[i] = mask[at + step[i]]; b += p[i]; }
          if (b < 2 || b > 6) continue;
          for (i = 0; i < 8; i++) if (!p[i] && p[(i + 1) & 7]) a++;
          if (a !== 1) continue;
          if (phase === 0 ? !(p[0] && p[2] && p[4]) && !(p[2] && p[4] && p[6])
            : !(p[0] && p[2] && p[6]) && !(p[0] && p[4] && p[6])) clear.push(at);
        }
        for (var k = 0; k < clear.length; k++) mask[clear[k]] = 0;
        if (clear.length) changed = true;
      }
    }
  }

  function trace(mask, w) {
    var step = DX.map(function (dx, i) { return DY[i] * w + dx; });
    var left = mask.slice(), starts = [], loops = [], strokes = [], i;
    for (i = 0; i < mask.length; i++) {
      if (!mask[i]) continue;
      var n = 0;
      for (var k = 0; k < 8; k++) n += mask[i + step[k]];
      (n <= 1 ? starts : loops).push(i);
    }
    starts.sort(function (a, b) { return a % w - b % w; });
    starts.concat(loops).forEach(function (at) {
      if (!left[at]) return;
      var path = [at], dir = -1;
      left[at] = 0;
      for (;;) { // keep going as straight as possible, as a hand does
        var best = -1, bestTurn = 9;
        for (var d = 0; d < 8; d++) {
          if (!left[at + step[d]]) continue;
          var turn = dir < 0 ? (d & 1) : Math.min((d - dir + 8) & 7, (dir - d + 8) & 7);
          if (turn < bestTurn) { bestTurn = turn; best = d; }
        }
        if (best < 0) break;
        dir = best; at += step[best]; left[at] = 0; path.push(at);
      }
      strokes.push(path);
    });
    // Left to right, with dots and other small marks added at the end.
    function key(s) {
      var min = w;
      for (var j = 0; j < s.length; j++) min = Math.min(min, s[j] % w);
      return min + (s.length < 8 ? 2 * w : 0);
    }
    return strokes.map(function (s) { return [key(s), s]; })
      .sort(function (a, b) { return a[0] - b[0]; }).map(function (s) { return s[1]; });
  }

  function glyph(ch, size) {
    var id = size + ch;
    if (cache[id]) return cache[id];
    sctx.font = fontOf(size);
    var pad = Math.ceil(size * 0.55);
    var w = Math.ceil(sctx.measureText(ch).width) + pad * 2, h = Math.ceil(size * 1.9), base = Math.ceil(size * 1.2);
    scratch.width = w; scratch.height = h;
    sctx.font = fontOf(size); sctx.textBaseline = 'alphabetic'; sctx.fillStyle = '#000';
    sctx.fillText(ch, pad, base);
    var px = sctx.getImageData(0, 0, w, h).data;
    var alpha = new Uint8Array(w * h), mask = new Uint8Array(w * h), x, y, i;
    for (y = 1; y < h - 1; y++) for (x = 1; x < w - 1; x++) {
      i = y * w + x; alpha[i] = px[i * 4 + 3]; mask[i] = alpha[i] > 127 ? 1 : 0;
    }
    thin(mask, w, h);
    var rank = new Int32Array(w * h).fill(-1), queue = [], count = 0;
    trace(mask, w).forEach(function (s) { s.forEach(function (at) { rank[at] = count++; queue.push(at); }); });
    for (var q = 0; q < queue.length; q++) { // spread each pen position out to the edge of the letter
      for (var d = 0; d < 8; d++) {
        var to = queue[q] + DY[d] * w + DX[d];
        if (alpha[to] && rank[to] < 0) { rank[to] = rank[queue[q]]; queue.push(to); }
      }
    }
    for (i = 0; i < alpha.length; i++) if (alpha[i] && rank[i] < 0) { rank[i] = count; queue.push(i); }
    queue.sort(function (a, b) { return rank[a] - rank[b]; });
    return (cache[id] = { w: w, h: h, pad: pad, base: base, alpha: alpha, rank: rank, pixels: queue, length: count + 1 });
  }

  function layout(text, w, h) {
    var maxW = w * 0.76, maxH = h * 0.74, size = Math.round(Math.min(w * 0.088, h * 0.085)), lines;
    function breakUp(para, limit) {
      var out = [], cur = '';
      para.split(/\s+/).forEach(function (word) {
        var next = cur ? cur + ' ' + word : word;
        if (cur && sctx.measureText(next).width > limit) { out.push(cur); cur = word; } else cur = next;
      });
      out.push(cur);
      return out;
    }
    function wrap() {
      sctx.font = fontOf(size);
      lines = [];
      text.split('\n').forEach(function (para) {
        var best = breakUp(para, maxW), count = best.length;
        // Even out the lines, so that no word is left alone on the last one.
        for (var limit = maxW * 0.95; count > 1 && limit > maxW * 0.4; limit *= 0.95) {
          var tighter = breakUp(para, limit);
          if (tighter.length > count) break;
          best = tighter;
        }
        lines = lines.concat(best);
      });
      return lines.every(function (l) { return sctx.measureText(l).width <= maxW; });
    }
    // A verse keeps its own line breaks if somewhat smaller writing allows it.
    if (/\S\n\S/.test(text)) {
      sctx.font = fontOf(size);
      var widest = Math.max.apply(null, text.split('\n').map(function (l) { return sctx.measureText(l).width; }));
      var snug = Math.floor(size * maxW / widest * 0.98);
      if (snug < size && snug > size * 0.6) size = snug;
    }
    function height() { return lines.reduce(function (s, l) { return s + (l ? 1.36 : 0.7); }, 0) * size; }
    while ((!wrap() || height() > maxH) && size > 14) size = Math.floor(size * 0.94);
    var y = (h - height()) / 2 + size * 0.98, marks = [];
    lines.forEach(function (line) {
      var x0 = w * 0.515 - sctx.measureText(line).width / 2, before = '';
      Array.from(line).forEach(function (ch) {
        before += ch;
        if (ch !== ' ') {
          var x = x0 + sctx.measureText(before).width - sctx.measureText(ch).width;
          marks.push({ ch: ch, x: Math.round(x), y: Math.round(y), pause: /[.!?]/.test(ch) ? 0.42 : /[,;:]/.test(ch) ? 0.2 : 0.012 });
        } else if (marks.length) marks[marks.length - 1].pause += 0.05;
      });
      if (marks.length) marks[marks.length - 1].pause += line ? 0.16 : 0.4;
      y += size * (line ? 1.36 : 0.7);
    });
    return { size: size, marks: marks };
  }

  // Puts the pixels of g between two points in time onto the page, once each.
  function lay(ctx, g, mark, from, until) {
    var i = from;
    if (i >= g.pixels.length || g.rank[g.pixels[i]] > until) return i;
    var img = sctx.createImageData(g.w, g.h), out = img.data;
    for (; i < g.pixels.length && g.rank[g.pixels[i]] <= until; i++) {
      var at = g.pixels[i], o = at * 4;
      out[o] = INK[0]; out[o + 1] = INK[1]; out[o + 2] = INK[2]; out[o + 3] = g.alpha[at] * 0.93;
    }
    if (scratch.width !== g.w || scratch.height !== g.h) { scratch.width = g.w; scratch.height = g.h; }
    sctx.putImageData(img, 0, 0);
    ctx.drawImage(scratch, mark.x - g.pad, mark.y - g.base);
    return i;
  }

  function draw(ctx, text, w, h) {
    var l = layout(text, w, h);
    l.marks.forEach(function (m) { lay(ctx, glyph(m.ch, l.size), m, 0, Infinity); });
  }

  // Returns { done: Promise, hurry(), cancel() }.
  function write(ctx, text, w, h) {
    var l = layout(text, w, h), n = 0, pixel = 0, pen = 0, rest = 0.35, last = 0, rate = 1, stopped = false;
    var speed = l.size * (l.marks.length > 140 ? 34 : 25); // pen travel per second
    var finish;
    var done = new Promise(function (resolve) { finish = resolve; });
    function frame(now) {
      if (stopped) return;
      var time = Math.min(0.05, last ? (now - last) / 1000 : 0) * rate;
      last = now;
      while (time > 0 && n < l.marks.length) {
        if (rest > 0) { var r = Math.min(rest, time); rest -= r; time -= r; continue; }
        var g = glyph(l.marks[n].ch, l.size);
        pen += time * speed;
        time = Math.max(0, pen - g.length) / speed;
        pixel = lay(ctx, g, l.marks[n], pixel, pen >= g.length ? Infinity : pen);
        if (pen >= g.length) { rest = l.marks[n].pause; pen = 0; pixel = 0; n++; }
      }
      if (n >= l.marks.length) finish(true); else requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    return {
      done: done,
      hurry: function () { rate = 5; },
      cancel: function () { stopped = true; finish(false); }
    };
  }

  window.Ink = { draw: draw, write: write, clearCache: function () { cache = {}; } };
})();
