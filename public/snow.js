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
    // Read from a half-size copy: it is quicker, and reading the page's own
    // canvas can make the browser stop drawing it on the graphics chip.
    var w = Math.ceil(canvas.width / 2), h = Math.ceil(canvas.height / 2);
    var copy = document.createElement('canvas');
    copy.width = w; copy.height = h;
    var cctx = copy.getContext('2d');
    cctx.drawImage(canvas, 0, 0, canvas.width / 2, canvas.height / 2);
    var data = cctx.getImageData(0, 0, w, h).data;
    copy.width = copy.height = 1; // Safari is slow to release canvas memory
    var inked = 0, i;
    for (i = 3; i < data.length; i += 16) if (data[i] > 40) inked += 4;
    var cell = Math.max(2, Math.ceil(Math.sqrt(inked / MOST)));
    var k = canvas.width / 1000, rnd = random(7), out = [];
    for (var y = 0; y < h; y += cell) for (var x = 0; x < w; x += cell) {
      var a = 0, r = 0, g = 0, b = 0;
      for (var yy = y; yy < Math.min(h, y + cell); yy++) for (var xx = x; xx < Math.min(w, x + cell); xx++) {
        var o = (yy * w + xx) * 4, al = data[o + 3];
        if (al) { a += al; r += data[o] * al; g += data[o + 1] * al; b += data[o + 2] * al; }
      }
      if (a < 50) continue;
      var across = wind > 0 ? x / w : 1 - x / w;
      out.push({
        x: x * 2, y: y * 2, start: across * SWEEP + rnd() * 0.2, life: 0.9 + rnd() * 0.7,
        vx: wind * (70 + rnd() * 170) * k, vy: (-55 + rnd() * 70) * k, fall: (35 + rnd() * 50) * k,
        sway: (4 + rnd() * 10) * k, phase: rnd() * 6.3, size: Math.max(2, cell) * (1 + rnd() * 1.4) * k * 1.7,
        r: r / a / 255, g: g / a / 255, b: b / a / 255,
        alpha: Math.min(1, a / (255 * cell * cell) * 2.2)
      });
    }
    return { cell: cell * 2, list: out };
  }

  // The graphics chip moves the flakes: each is sent once, as a point, and
  // after that a frame only needs the time.
  var VERTEX = [
    'attribute vec4 place;', // x, y, start, life
    'attribute vec4 drift;', // vx, vy, fall, sway
    'attribute vec3 look;',  // phase, size as a snowflake, alpha
    'attribute vec3 ink;',
    'uniform float time, cell, scale;',
    'uniform vec2 page;',
    'varying vec4 colour;',
    'varying float snow;',
    'void main() {',
    '  float age = time - place.z;',
    '  if (age < 0.0 || age > place.w) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); gl_PointSize = 1.0; return; }',
    '  float pale = min(1.0, age / ' + PALE + '), gone = age / place.w;',
    '  vec2 at = place.xy + drift.xy * age + vec2(sin(age * 3.0 + look.x) * drift.w, 0.5 * drift.z * age * age);',
    '  gl_Position = vec4(at.x / page.x * 2.0 - 1.0, 1.0 - at.y / page.y * 2.0, 0.0, 1.0);',
    '  gl_PointSize = max(1.0, (pale < 1.0 ? cell * (1.0 - 0.4 * pale) : look.y) * scale);',
    '  snow = step(1.0, pale);', // white flakes are round, crumbs of ink square
    '  colour = vec4(mix(ink, vec3(1.0), pale), look.z * (1.0 - gone * gone));',
    '}'].join('\n');
  var FRAGMENT = [
    'precision mediump float;',
    'varying vec4 colour;',
    'varying float snow;',
    'void main() {',
    '  float edge = 1.0 - smoothstep(0.38, 0.5, distance(gl_PointCoord, vec2(0.5)));',
    '  float a = colour.a * mix(1.0, edge, snow);',
    '  gl_FragColor = vec4(colour.rgb * a, a);',
    '}'].join('\n');
  var FIELDS = [['place', 4], ['drift', 4], ['look', 3], ['ink', 3]], STRIDE = 14;

  function glSky(canvas) {
    var gl = canvas.getContext('webgl', { antialias: false, depth: false });
    if (!gl) return null;
    var program, at;
    function setUp() {
      program = gl.createProgram();
      [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]].forEach(function (s) {
        var shader = gl.createShader(s[0]);
        gl.shaderSource(shader, s[1]); gl.compileShader(shader); gl.attachShader(program, shader);
      });
      gl.linkProgram(program); gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      var offset = 0;
      FIELDS.forEach(function (f) {
        var where = gl.getAttribLocation(program, f[0]);
        gl.enableVertexAttribArray(where);
        gl.vertexAttribPointer(where, f[1], gl.FLOAT, false, STRIDE * 4, offset * 4);
        offset += f[1];
      });
      at = {};
      ['time', 'cell', 'scale', 'page'].forEach(function (u) { at[u] = gl.getUniformLocation(program, u); });
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    setUp();
    // The iPad may take the graphics chip back while the book is asleep.
    canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); });
    canvas.addEventListener('webglcontextrestored', setUp);
    var count = 0;
    return {
      load: function (f, w, h) {
        var half = f.cell / 2, all = new Float32Array(f.list.length * STRIDE);
        f.list.forEach(function (p, i) {
          all.set([p.x + half, p.y + half, p.start, p.life, p.vx, p.vy, p.fall, p.sway,
            p.phase, p.size, p.alpha, p.r, p.g, p.b], i * STRIDE);
        });
        count = f.list.length;
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.bufferData(gl.ARRAY_BUFFER, all, gl.STATIC_DRAW);
        gl.uniform1f(at.cell, f.cell); gl.uniform1f(at.scale, canvas.width / w); gl.uniform2f(at.page, w, h);
      },
      draw: function (t) {
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform1f(at.time, t);
        gl.drawArrays(gl.POINTS, 0, count);
      }
    };
  }

  // Without WebGL: the same flight, as plain squares.
  function plainSky(canvas) {
    var ctx = canvas.getContext('2d'), list = [], cell = 0, scale = 1;
    return {
      load: function (f, w) { list = f.list; cell = f.cell; scale = canvas.width / w; },
      draw: function (t) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.scale(scale, scale);
        list.forEach(function (p) {
          var age = t - p.start;
          if (age < 0 || age > p.life) return;
          var white = age >= PALE, size = white ? p.size * 0.8 : cell * (1 - 0.4 * age / PALE);
          ctx.globalAlpha = p.alpha * (1 - Math.pow(age / p.life, 2));
          ctx.fillStyle = white ? '#fff' : '#5a463a';
          ctx.fillRect(p.x + p.vx * age + Math.sin(age * 3 + p.phase) * p.sway, p.y + p.vy * age + 0.5 * p.fall * age * age, size, size);
        });
        ctx.globalAlpha = 1;
      }
    };
  }

  var sky = null;
  // Snow is soft, so one dot per point of the screen is plenty on a Retina iPad.
  function prepare(overlay, ink, f) {
    var shrink = Math.min(1, 1 / (window.devicePixelRatio || 1));
    var w = Math.round(ink.width * shrink), h = Math.round(ink.height * shrink);
    if (overlay.width !== w || overlay.height !== h) { overlay.width = w; overlay.height = h; }
    if (!sky) sky = glSky(overlay) || plainSky(overlay);
    sky.load(f, ink.width, ink.height);
  }

  function run(overlay, f, onFrame) {
    var longest = 0, start = 0;
    f.list.forEach(function (p) { longest = Math.max(longest, p.start + p.life); });
    overlay.style.display = 'block';
    return new Promise(function (resolve) {
      requestAnimationFrame(function frame(now) {
        if (!start) start = now;
        var t = (now - start) / 1000;
        onFrame(Math.min(t, longest), longest);
        if (t < longest) requestAnimationFrame(frame);
        else { overlay.style.display = 'none'; resolve(); }
      });
    });
  }

  // The words on `ink` blow away.
  function disperse(ink, overlay, wind) {
    var f = flakes(ink, wind), ctx = ink.getContext('2d'), gone = 0;
    prepare(overlay, ink, f);
    f.list.sort(function (a, b) { return a.start - b.start; });
    return run(overlay, f, function (t) {
      while (gone < f.list.length && f.list[gone].start <= t) {
        ctx.clearRect(f.list[gone].x, f.list[gone].y, f.cell, f.cell);
        gone++;
      }
      sky.draw(t);
    }).then(function () { ctx.clearRect(0, 0, ink.width, ink.height); });
  }

  // Snow blows in on `wind` and settles into the page drawn on `page`.
  function assemble(ink, overlay, page, wind) {
    var f = flakes(page, -wind), ctx = ink.getContext('2d');
    prepare(overlay, ink, f);
    f.list.sort(function (a, b) { return b.start - a.start; });
    var landed = 0;
    ctx.clearRect(0, 0, ink.width, ink.height);
    return run(overlay, f, function (t, longest) {
      var back = longest - t;
      while (landed < f.list.length && f.list[landed].start >= back) {
        var p = f.list[landed++];
        ctx.drawImage(page, p.x, p.y, f.cell, f.cell, p.x, p.y, f.cell, f.cell);
      }
      sky.draw(back);
    }).then(function () {
      ctx.clearRect(0, 0, ink.width, ink.height);
      ctx.drawImage(page, 0, 0);
    });
  }

  window.Snow = { disperse: disperse, assemble: assemble };
})();
