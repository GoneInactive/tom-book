/* Handwriting. Each word is drawn from the font as a whole, so joined letters
   keep their proper shapes, then thinned to the path a pen would take
   (Zhang-Suen) and traced into strokes. Every pixel of the word appears when
   the pen passes the nearest point of that path.
   The thin-and-trace approach comes from riddle by Maxime Rivest (MIT). */
(function () {
  'use strict';
  var INK = [43, 26, 18];
  var DX = [0, 1, 1, 1, 0, -1, -1, -1], DY = [-1, -1, 0, 1, 1, 1, 0, -1];
  var cache = {}, cached = 0;
  var face = window.FONTS.dancing;
  var scratch = document.createElement('canvas');
  var sctx = scratch.getContext('2d');

  function fontOf(size) { return face.weight + ' ' + size + 'px "' + face.family + '"'; }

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
    function key(s) {
      var min = w;
      for (var j = 0; j < s.length; j++) min = Math.min(min, s[j] % w);
      return min + (s.length < 8 ? 2 * w : 0); // dots and other small marks last
    }
    return strokes.map(function (s) { return [key(s), s]; })
      .sort(function (a, b) { return a[0] - b[0]; }).map(function (s) { return s[1]; });
  }

  // When each pixel of the word appears, in pen travel from the start of the word.
  function shape(word, size) {
    var id = face.family + '|' + size + '|' + word;
    if (cache[id]) return cache[id];
    if (++cached > 120) { cache = {}; cached = 1; } // old iPads have little memory
    sctx.font = fontOf(size);
    var pad = Math.ceil(size * 0.6);
    var w = Math.ceil(sctx.measureText(word).width) + pad * 2, h = Math.ceil(size * 2.1), base = Math.ceil(size * 1.3);
    scratch.width = w; scratch.height = h;
    sctx.font = fontOf(size); sctx.textBaseline = 'alphabetic'; sctx.fillStyle = '#000';
    sctx.fillText(word, pad, base);
    var px = sctx.getImageData(0, 0, w, h).data;
    var alpha = new Uint8Array(w * h), mask = new Uint8Array(w * h), x, y, i;
    for (y = 1; y < h - 1; y++) for (x = 1; x < w - 1; x++) {
      i = y * w + x; alpha[i] = px[i * 4 + 3]; mask[i] = alpha[i] > 127 ? 1 : 0;
    }
    thin(mask, w, h);

    // Strokes start once the pen has reached the place they begin, so loops
    // and joins fill in as the word goes along instead of all at the end.
    var rank = new Int32Array(w * h).fill(-1), queue = new Int32Array(w * h), qn = 0;
    var reached = new Float64Array(w).fill(-1), end = 0;
    trace(mask, w).forEach(function (s, n) {
      var dot = s.length < 8, from = reached[s[0] % w];
      var t = n === 0 ? 0 : dot || from < 0 ? end : from;
      s.forEach(function (at) {
        rank[at] = t; queue[qn++] = at;
        var col = at % w;
        if (reached[col] < 0) reached[col] = t;
        t++;
      });
      end = Math.max(end, t);
    });
    for (var q = 0; q < qn; q++) { // spread each pen position out to the edge of the stroke
      for (var d = 0; d < 8; d++) {
        var to = queue[q] + DY[d] * w + DX[d];
        if (alpha[to] && rank[to] < 0) { rank[to] = rank[queue[q]]; queue[qn++] = to; }
      }
    }
    for (i = 0; i < alpha.length; i++) if (alpha[i] && rank[i] < 0) { rank[i] = end; queue[qn++] = i; }

    var counts = new Int32Array(end + 2), order = new Int32Array(qn), ranks = new Int32Array(qn);
    for (i = 0; i < qn; i++) counts[rank[queue[i]] + 1]++;
    for (i = 1; i < counts.length; i++) counts[i] += counts[i - 1];
    for (i = 0; i < qn; i++) {
      var r = rank[queue[i]], slot = counts[r]++;
      order[slot] = queue[i]; ranks[slot] = r;
    }
    return (cache[id] = { w: w, pad: pad, base: base, alpha: alpha, order: order, ranks: ranks, length: end + 1 });
  }

  function layout(text, w, h) {
    var maxW = w * 0.76, maxH = h * 0.74, size = Math.round(Math.min(w * 0.088, h * 0.085) * face.scale), lines;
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
        var best = breakUp(para.trim(), maxW), count = best.length;
        // Even out the lines, so that no word is left alone on the last one.
        for (var limit = maxW * 0.95; count > 1 && limit > maxW * 0.4; limit *= 0.95) {
          var tighter = breakUp(para.trim(), limit);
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
      var widest = Math.max.apply(null, text.split('\n').map(function (l) { return sctx.measureText(l.trim()).width; }));
      var snug = Math.floor(size * maxW / widest * 0.98);
      if (snug < size && snug > size * 0.75) size = snug;
    }
    function height() { return lines.reduce(function (s, l) { return s + (l ? 1.36 : 0.7); }, 0) * size; }
    while ((!wrap() || height() > maxH) && size > 14) size = Math.floor(size * 0.94);
    var y = (h - height()) / 2 + size * 0.98, marks = [];
    lines.forEach(function (line) {
      var x0 = w * 0.515 - sctx.measureText(line).width / 2, re = /\S+/g, m;
      while ((m = re.exec(line))) {
        var last = m[0].charAt(m[0].length - 1);
        // Measured up to the end of the word: Safari drops trailing spaces.
        var upTo = sctx.measureText(line.slice(0, m.index + m[0].length)).width - sctx.measureText(m[0]).width;
        marks.push({
          word: m[0], x: Math.round(x0 + upTo), y: Math.round(y),
          pause: /[.!?]/.test(last) ? 0.45 : /[,;:]/.test(last) ? 0.25 : 0.09
        });
      }
      if (marks.length) marks[marks.length - 1].pause += line ? 0.12 : 0.4;
      y += size * (line ? 1.36 : 0.7);
    });
    return { size: size, marks: marks };
  }

  // Puts the pixels of g from position `from` up to pen travel `until` on the page.
  function lay(ctx, g, mark, from, until) {
    var end = from, n = g.order.length;
    while (end < n && g.ranks[end] <= until) end++;
    if (end === from) return from;
    var x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, i, at, x, y;
    for (i = from; i < end; i++) {
      at = g.order[i]; x = at % g.w; y = (at - x) / g.w;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    var bw = x1 - x0 + 1, bh = y1 - y0 + 1, img = sctx.createImageData(bw, bh), out = img.data;
    for (i = from; i < end; i++) {
      at = g.order[i]; x = at % g.w; y = (at - x) / g.w;
      var o = ((y - y0) * bw + x - x0) * 4;
      out[o] = INK[0]; out[o + 1] = INK[1]; out[o + 2] = INK[2]; out[o + 3] = g.alpha[at] * 0.93;
    }
    // Resizing resets the canvas. Safari can otherwise copy it lazily, after
    // the next putImageData has already replaced what was there.
    scratch.width = bw; scratch.height = bh;
    sctx.putImageData(img, 0, 0);
    ctx.drawImage(scratch, 0, 0, bw, bh, mark.x - g.pad + x0, mark.y - g.base + y0, bw, bh);
    return end;
  }

  function draw(ctx, text, w, h) {
    var l = layout(text, w, h);
    ctx.font = fontOf(l.size); ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(' + INK.join(',') + ',0.93)';
    l.marks.forEach(function (m) { ctx.fillText(m.word, m.x, m.y); });
  }

  // Returns { done: Promise, hurry(), cancel() }.
  function write(ctx, text, w, h) {
    var l = layout(text, w, h), n = 0, pixel = 0, pen = 0, rest = 0.35, last = 0, rate = 1, stopped = false;
    var speed = l.size * (text.length > 140 ? 34 : 25) / face.scale; // pen travel per second
    var finish;
    var done = new Promise(function (resolve) { finish = resolve; });
    function frame(now) {
      if (stopped) return;
      var time = Math.min(0.05, last ? (now - last) / 1000 : 0) * rate;
      last = now;
      while (time > 0 && n < l.marks.length) {
        if (rest > 0) { var r = Math.min(rest, time); rest -= r; time -= r; continue; }
        var g = shape(l.marks[n].word, l.size);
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

  // Loads a font from FONTS; resolves once it can be drawn.
  var loading = {};
  function loadFont(id) {
    var f = window.FONTS[id] || window.FONTS.dancing;
    if (!loading[f.family]) {
      var faceObj = new FontFace(f.family, 'url(/static/fonts/' + f.file + ')', { weight: f.range });
      loading[f.family] = faceObj.load().then(function (loaded) { document.fonts.add(loaded); return f; });
      loading[f.family].catch(function () { delete loading[f.family]; });
    }
    return loading[f.family];
  }
  function useFont(id) {
    return loadFont(id).then(function (f) { var changed = f !== face; face = f; return changed; });
  }

  window.Ink = { draw: draw, write: write, loadFont: loadFont, useFont: useFont, clearCache: function () { cache = {}; cached = 0; } };
})();
