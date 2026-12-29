/* Materials: parchment, wool, push pins, cork and wood, all drawn here.
   The screen and the PNG export use the same sprites, so they match. */
(function () {
  'use strict';
  const PAPER = { cream: '#ecd8a6', yellow: '#e6b95a', pink: '#dfa593', green: '#b9c08a', blue: '#a9bcc0', red: '#cf7d62' };
  const WOOL = { red: '#b3261e', blue: '#2f5d8c', green: '#3f7a4a', yellow: '#d99a1e', black: '#33292a', white: '#e9dcc0' };
  // Names used by boards made before the palette was cut down.
  const OLD = { white: 'cream', orange: 'yellow', teal: 'green', purple: 'blue' };
  const OLD_WOOL = { teal: 'green', orange: 'yellow', purple: 'blue' };
  const TYPE_PAPER = { clue: 'cream', idea: 'yellow', question: 'pink', test: 'green', label: 'yellow', picture: 'cream' };
  const KIND_WOOL = { supports: 'green', contradicts: 'red', related: 'yellow' };
  const INK = '#3a2411';
  const HAND = '"Bradley Hand", "Segoe Print", "Noteworthy", cursive';
  const EDGE = 10, SLICE = 32, PIN_DROP = 9; // CSS px: shadow margin, nine-slice corner, pin's distance below the paper's top

  const isDecor = (c) => Logic.DECOR.includes(c.type);
  const isMap = (c) => c.type === 'picture' && c.z < 0;
  const widthOf = (c) => (c.type === 'pin' ? 24 : c.w || (c.type === 'frame' ? 320 : c.type === 'label' ? 130 : 190));
  const paperOf = (c) => (c.type === 'picture' ? 'cream' : PAPER[c.color] ? c.color : OLD[c.color] || TYPE_PAPER[c.type]);
  const woolName = (l) => (WOOL[l.color] ? l.color : OLD_WOOL[l.color] || KIND_WOOL[l.kind]);
  const frameColor = (c) => WOOL[WOOL[c.color] ? c.color : OLD_WOOL[c.color] || 'red'];
  const hash = (id) => { let n = 7; for (const ch of id) n = (n * 31 + ch.charCodeAt(0)) % 9973; return n; };
  const pinColor = (c) => (c.type === 'pin' ? (WOOL[c.color] ? c.color : OLD_WOOL[c.color] || 'red') : ['red', 'red', 'blue', 'green', 'yellow', 'white'][hash(c.id) % 6]);
  const tiltOf = (c) => (c.type === 'frame' || c.type === 'pin' || isMap(c) ? 0 : Number.isFinite(c.tilt) ? c.tilt : (hash(c.id) % 9) - 4);
  const anchor = (c) => ({ x: c.x + widthOf(c) / 2, y: c.type === 'pin' ? c.y + 12 : c.y + PIN_DROP });

  function random(seed) { let s = seed % 2147483646 + 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
  function shade(hex, by) {
    const n = parseInt(hex.slice(1), 16), to = by < 0 ? 0 : 255, k = Math.abs(by);
    return '#' + [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (to - v) * k).toString(16).padStart(2, '0')).join('');
  }
  function sheet(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
  const cache = new Map();
  const once = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };

  /* Parchment, drawn at double size: torn edge, stains, fibres and darkened rim. */
  const paper = (color, variant) => once('paper' + color + variant, () => {
    const W = 520, H = 420, m = EDGE * 2, [c, x] = sheet(W, H);
    const rnd = random(variant * 977 + color.length * 131 + color.charCodeAt(0));
    const edge = new Path2D();
    let first = true;
    const side = (x0, y0, x1, y1, nx, ny) => {
      const len = Math.hypot(x1 - x0, y1 - y0);
      let drift = 0;
      for (let d = 0; d < len; d += 4 + rnd() * 6) {
        drift = drift * 0.8 + (rnd() - 0.5) * 3.4;
        const bite = Math.max(-1, drift + (rnd() < 0.035 ? 4 + rnd() * 5 : 0)) + 2;
        const px = x0 + (x1 - x0) * d / len + nx * bite, py = y0 + (y1 - y0) * d / len + ny * bite;
        if (first) edge.moveTo(px, py); else edge.lineTo(px, py);
        first = false;
      }
    };
    side(m, m, W - m, m, 0, 1); side(W - m, m, W - m, H - m, -1, 0); side(W - m, H - m, m, H - m, 0, -1); side(m, H - m, m, m, 1, 0);
    edge.closePath();
    const base = PAPER[color];
    x.save(); x.shadowColor = 'rgba(28,14,4,.62)'; x.shadowBlur = 13; x.shadowOffsetX = 3; x.shadowOffsetY = 7; x.fillStyle = base; x.fill(edge); x.restore();
    x.save(); x.clip(edge);
    for (let i = 0; i < 46; i++) { // stains and worn patches
      const r = 25 + rnd() * 110, px = rnd() * W, py = rnd() * H, dark = rnd() < 0.55;
      const g = x.createRadialGradient(px, py, 0, px, py, r), a = 0.05 + rnd() * 0.1;
      g.addColorStop(0, dark ? `rgba(120,72,22,${a})` : `rgba(255,246,214,${a * 1.5})`); g.addColorStop(1, 'rgba(120,72,22,0)');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
    }
    for (let i = 0; i < 900; i++) { // fibres
      const px = rnd() * W, py = rnd() * H, a = rnd() * 6.3, l = 4 + rnd() * 16;
      x.strokeStyle = rnd() < 0.5 ? `rgba(92,54,16,${0.05 + rnd() * 0.11})` : `rgba(255,248,222,${0.08 + rnd() * 0.16})`;
      x.lineWidth = 0.6 + rnd() * 0.8; x.beginPath(); x.moveTo(px, py);
      x.quadraticCurveTo(px + Math.cos(a) * l / 2 + rnd() * 4, py + Math.sin(a) * l / 2, px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke();
    }
    for (let i = 0; i < 90; i++) { x.fillStyle = `rgba(84,46,12,${0.08 + rnd() * 0.22})`; x.beginPath(); x.arc(rnd() * W, rnd() * H, 0.5 + rnd() * 1.4, 0, 7); x.fill(); }
    for (const [w, a] of [[76, 0.05], [50, 0.07], [30, 0.1], [15, 0.16], [6, 0.32], [2.5, 0.5]]) { x.strokeStyle = `rgba(104,56,14,${a})`; x.lineWidth = w; x.stroke(edge); }
    x.restore();
    return c;
  });
  const paperVariant = (c) => hash(c.id) % 3;

  /* A push pin leaning to the right, drawn at three times size. The needle meets the board at PIN.tip. */
  const PIN = { w: 42, h: 46, tipX: 11, tipY: 40 };
  const pin = (color) => once('pin' + color, () => {
    const [c, x] = sheet(PIN.w * 3, PIN.h * 3), base = WOOL[color];
    x.scale(3, 3); x.translate(PIN.tipX, PIN.tipY);
    for (let i = 6; i > 0; i--) { // soft shadow cast across the paper
      x.strokeStyle = 'rgba(25,12,3,.055)'; x.lineCap = 'round'; x.lineWidth = i * 2.2; x.beginPath(); x.moveTo(4, 0.5); x.lineTo(22, -4); x.stroke();
    }
    x.rotate(0.46);
    const metal = x.createLinearGradient(-1.2, 0, 1.2, 0); metal.addColorStop(0, '#6d6d6d'); metal.addColorStop(0.45, '#fafafa'); metal.addColorStop(1, '#777');
    x.fillStyle = metal; x.beginPath(); x.moveTo(0, 0.5); x.lineTo(-1, -4); x.lineTo(-1, -14); x.lineTo(1, -14); x.lineTo(1, -4); x.fill();
    const round = (r) => { const g = x.createLinearGradient(-r, 0, r, 0); g.addColorStop(0, shade(base, -0.42)); g.addColorStop(0.28, shade(base, 0.42)); g.addColorStop(0.5, base); g.addColorStop(1, shade(base, -0.55)); return g; };
    const oval = (y, r, ry, fill) => { x.fillStyle = fill; x.beginPath(); x.ellipse(0, y, r, ry, 0, 0, 7); x.fill(); };
    oval(-13, 8.4, 3.7, shade(base, -0.6)); x.fillStyle = round(8.4); x.fillRect(-8.4, -14.8, 16.8, 1.8); oval(-14.8, 8.4, 3.7, shade(base, 0.08));
    x.fillStyle = round(5.2); x.beginPath(); x.moveTo(-5.4, -15); x.quadraticCurveTo(-3.6, -20, -4.8, -26); x.lineTo(4.8, -26); x.quadraticCurveTo(3.6, -20, 5.4, -15); x.quadraticCurveTo(0, -12.4, -5.4, -15); x.fill();
    oval(-26, 7.6, 3.4, shade(base, -0.5)); x.fillStyle = round(7.6); x.fillRect(-7.6, -28, 15.2, 2); oval(-28, 7.6, 3.4, shade(base, 0.2));
    x.fillStyle = 'rgba(255,255,255,.75)'; x.beginPath(); x.ellipse(-2.6, -28.9, 2.7, 1, -0.2, 0, 7); x.fill();
    return c;
  });

  /* Wool hangs between two pins and is wrapped once round each. */
  function curve(a, b) {
    const { x: x1, y: y1 } = anchor(a), { x: x2, y: y2 } = anchor(b);
    const sag = Math.min(46, Math.hypot(x2 - x1, y2 - y1) * 0.07), cx = (x1 + x2) / 2, cy = (y1 + y2) / 2 + sag;
    return { x1, y1: y1 - 3, x2, y2: y2 - 3, cx, cy, mx: x1 / 4 + cx / 2 + x2 / 4, my: y1 / 4 + cy / 2 + y2 / 4 };
  }
  // Path data for one strand: the core, the lit and shaded turns of the twist, and stray fibres.
  function strand(k) {
    const n = (v) => v.toFixed(1), rnd = random(Math.round(Math.abs(k.x1 * 7 + k.y1 * 13 + k.x2 * 3 + k.y2)) + 1);
    const loop = (x, y) => `M${n(x - 4.5)} ${n(y)}a4.5 2.8 0 1 0 9 0a4.5 2.8 0 1 0 -9 0`;
    const core = `M${n(k.x1)} ${n(k.y1)}Q${n(k.cx)} ${n(k.cy)} ${n(k.x2)} ${n(k.y2)}`;
    const length = Math.hypot(k.cx - k.x1, k.cy - k.y1) + Math.hypot(k.x2 - k.cx, k.y2 - k.cy);
    const turns = Math.max(2, Math.min(420, Math.round(length / 6)));
    let light = '', dark = '', fuzz = '';
    for (let i = 0; i < turns; i++) {
      for (const half of [0, 0.5]) {
        const t = (i + half) / turns, u = 1 - t;
        const x = u * u * k.x1 + 2 * u * t * k.cx + t * t * k.x2, y = u * u * k.y1 + 2 * u * t * k.cy + t * t * k.y2;
        let tx = 2 * u * (k.cx - k.x1) + 2 * t * (k.x2 - k.cx), ty = 2 * u * (k.cy - k.y1) + 2 * t * (k.y2 - k.cy);
        const len = Math.hypot(tx, ty) || 1; tx /= len; ty /= len;
        const ax = -ty * 1.7 + tx * 2.7, ay = tx * 1.7 + ty * 2.7, d = `M${n(x - ax)} ${n(y - ay)}L${n(x + ax)} ${n(y + ay)}`;
        if (half) dark += d; else light += d;
        for (const s of [-1, 1]) { // loose hairs that curl away from the yarn
          if (rnd() < 0.25) continue;
          const out = 3.4 + rnd() * rnd() * 4.5, lean = (rnd() - 0.5) * 9, px = -ty * s, py = tx * s;
          fuzz += `M${n(x + px * 2)} ${n(y + py * 2)}Q${n(x + px * out)} ${n(y + py * out)} ${n(x + px * out * 0.9 + tx * lean)} ${n(y + py * out * 0.9 + ty * lean)}`;
        }
      }
    }
    return { core: core + loop(k.x1, k.y1) + loop(k.x2, k.y2), light, dark, fuzz };
  }
  const woolStrokes = (name) => { // [part, colour, width, dx, dy]
    const c = WOOL[name];
    return [['core', 'rgba(26,12,3,.3)', 6, 2, 5], ['core', c + '38', 8.5, 0, 0], ['core', shade(c, -0.12), 5.4, 0, 0], ['light', shade(c, 0.16), 2.2, 0, 0], ['dark', shade(c, -0.36) + 'b0', 1, 0, 0], ['fuzz', shade(c, 0.12) + 'b8', 0.55, 0, 0]];
  };

  const cork = () => once('cork', () => {
    const S = 512, [c, x] = sheet(S, S), rnd = random(42);
    x.fillStyle = '#b5834c'; x.fillRect(0, 0, S, S);
    const fleck = (px, py, r, sq, a, fill) => {
      x.fillStyle = fill;
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        if (px + ox < -20 || px + ox > S + 20 || py + oy < -20 || py + oy > S + 20) continue;
        x.beginPath(); x.ellipse(px + ox, py + oy, r, r * sq, a, 0, 7); x.fill();
      }
    };
    const tones = ['#c4945c', '#a87541', '#cda06a', '#9c6a38', '#bb8a53'];
    for (let i = 0; i < 5200; i++) fleck(rnd() * S, rnd() * S, 2 + rnd() * 5.5, 0.55 + rnd() * 0.4, rnd() * 3, tones[Math.floor(rnd() * 5)] + '70');
    for (let i = 0; i < 520; i++) { const px = rnd() * S, py = rnd() * S, r = 0.8 + rnd() * 2.2, a = rnd() * 3; fleck(px + 0.8, py + 1, r, 0.6, a, '#dcb47f80'); fleck(px, py, r, 0.6, a, '#5e391899'); }
    return c;
  });

  // Nine-slice drawing, matching what CSS border-image does on screen.
  function drawPaper(ctx, color, variant, w, h) {
    const img = paper(color, variant), W = w + EDGE * 2, H = h + EDGE * 2, s = SLICE * 2, k = Math.min(1, W / (SLICE * 2), H / (SLICE * 2)), d = SLICE * k;
    const sx = [0, s, img.width - s, img.width], sy = [0, s, img.height - s, img.height], dx = [0, d, W - d, W], dy = [0, d, H - d, H];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      if (dx[i + 1] - dx[i] <= 0 || dy[j + 1] - dy[j] <= 0) continue;
      ctx.drawImage(img, sx[i], sy[j], sx[i + 1] - sx[i], sy[j + 1] - sy[j], dx[i] - EDGE, dy[j] - EDGE, dx[i + 1] - dx[i], dy[j + 1] - dy[j]);
    }
  }

  // Gives the page each sprite as a CSS class, the first time it is needed.
  const rules = document.createElement('style');
  document.head.append(rules);
  const cssClass = (name, make) => once('css' + name, () => { rules.append(`.${name}{${make()}}`); return name; });
  const url = (c) => 'url(' + c.toDataURL('image/webp', 0.92) + ')';
  const paperClass = (c) => { const p = paperOf(c), v = paperVariant(c); return cssClass('paper-' + p + '-' + v, () => 'border-image-source:' + url(paper(p, v))); };
  const pinClass = (c) => { const p = pinColor(c); return cssClass('pin-' + p, () => 'background-image:' + url(pin(p))); };

  window.Look = {
    PAPER, WOOL, INK, HAND, EDGE, PIN, PIN_DROP, isDecor, isMap, widthOf, paperOf, paperVariant, woolName, frameColor, pinColor, tiltOf, anchor,
    curve, strand, woolStrokes, cork, corkUrl: () => url(cork()), pin, drawPaper, paperClass, pinClass,
  };
})();
