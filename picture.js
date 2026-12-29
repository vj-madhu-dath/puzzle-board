/* Draws a whole board to a PNG, independent of what is on screen. */
(function () {
  'use strict';
  const FACE = Look.HAND;

  function wrap(ctx, text, width) {
    const lines = [];
    for (const para of text.split('\n')) {
      let line = '';
      for (const word of para.split(/(\s+)/)) {
        if (ctx.measureText(line + word).width <= width) { line += word; continue; }
        if (line.trim()) lines.push(line.trim());
        line = '';
        for (const ch of word.trim()) { // break words longer than the card
          if (line && ctx.measureText(line + ch).width > width) { lines.push(line); line = ''; }
          line += ch;
        }
      }
      lines.push(line.trim());
    }
    return lines;
  }

  // Works out each piece's lines, picture and height before anything is drawn.
  async function layout(ctx, c, imageFor) {
    const w = Look.widthOf(c), box = { c, w, parts: [], img: null, h: 24 };
    if (c.type === 'pin') return box;
    if (c.type === 'frame') { box.h = c.h || 240; return box; }
    const photo = c.imageId && (c.type === 'picture' || !c.text.trim()), pad = photo ? 9 : 15;
    let y = photo ? 9 : 22;
    const put = (text, font, lh, strike) => {
      ctx.font = font;
      for (const line of wrap(ctx, text, w - pad * 2)) { y += lh; box.parts.push({ line, font, y: y - lh * 0.25, strike, x: pad }); }
    };
    const blob = c.imageId && await imageFor(c.imageId);
    if (blob) {
      try {
        const bmp = await createImageBitmap(blob), iw = w - pad * 2;
        box.img = { bmp, x: pad, y, w: iw, h: photo ? iw * bmp.height / bmp.width : 120 };
        y += box.img.h + 5;
      } catch (e) { /* leave an unreadable image out */ }
    }
    if (c.text.trim() || !c.imageId) put(Logic.cardName(c), '700 ' + (c.type === 'label' ? 20 : 17) + 'px ' + FACE, c.type === 'label' ? 24 : 20.7, c.status === 'ruledout');
    if (c.notes) { y += 4; put(c.notes, '700 13.5px ' + FACE, 17.5); }
    if (c.tags.length) { y += 4; put(c.tags.map((t) => '#' + t).join(' '), '700 12px ' + FACE, 16); }
    box.h = y + (photo ? 9 : 15);
    return box;
  }

  function tag(ctx, text, x, y, color, ink) {
    ctx.font = '700 15px ' + FACE;
    ctx.fillStyle = color; ctx.fillRect(x, y, ctx.measureText(text).width + 14, 22);
    ctx.fillStyle = ink; ctx.fillText(text, x + 7, y + 16);
  }

  function drawPiece(ctx, b) {
    const { c, w, h } = b;
    if (c.type === 'pin') { if (c.text) tag(ctx, c.text, c.x + 26, c.y + 8, '#f0e0b4', Look.INK); return; }
    if (c.type === 'frame') {
      ctx.save(); ctx.shadowColor = '#0006'; ctx.shadowBlur = 5; ctx.shadowOffsetY = 2;
      ctx.strokeStyle = Look.frameColor(c); ctx.lineWidth = 10; ctx.strokeRect(c.x + 5, c.y + 5, w - 10, h - 10); ctx.restore();
      if (c.text) tag(ctx, c.text, c.x, c.y - 22, Look.frameColor(c), ['yellow', 'white', 'orange'].includes(c.color) ? Look.INK : '#fff');
      return;
    }
    ctx.save();
    ctx.translate(c.x + w / 2, c.y + Look.PIN_DROP); ctx.rotate(Look.tiltOf(c) * Math.PI / 180); ctx.translate(-w / 2, -Look.PIN_DROP);
    Look.drawPaper(ctx, Look.paperOf(c), Look.paperVariant(c), w, h);
    if (b.img) {
      const { bmp, x, y, w: iw, h: ih } = b.img, r = Math.max(iw / bmp.width, ih / bmp.height), sw = iw / r, sh = ih / r;
      ctx.filter = Look.isMap(c) ? 'sepia(.55) saturate(.85) hue-rotate(-14deg) brightness(.95)' : 'sepia(.32) contrast(.96)';
      ctx.drawImage(bmp, (bmp.width - sw) / 2, (bmp.height - sh) / 2, sw, sh, x, y, iw, ih);
      ctx.filter = 'none';
      bmp.close();
    }
    ctx.fillStyle = Look.INK;
    for (const p of b.parts) {
      ctx.font = p.font; ctx.fillText(p.line, p.x, p.y);
      if (p.strike) ctx.fillRect(p.x, p.y - 5, ctx.measureText(p.line).width, 1.6);
    }
    const stamp = Logic.STAMP[c.status];
    if (stamp) {
      ctx.translate(w - 4, h - 4); ctx.rotate(-0.16); ctx.font = '800 14px system-ui, sans-serif'; ctx.globalAlpha = 0.85;
      const tw = ctx.measureText(stamp).width;
      ctx.strokeStyle = ctx.fillStyle = '#9c2216'; ctx.lineWidth = 2; ctx.strokeRect(-tw - 14, -22, tw + 14, 22); ctx.fillText(stamp, -tw - 7, -6);
    }
    ctx.restore();
  }

  window.drawBoard = async function (board, imageFor) {
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
    const boxes = [];
    for (const c of [...board.cards].sort((a, b) => a.z - b.z)) boxes.push(await layout(ctx, c, imageFor));
    const edge = 95;
    const minX = Math.min(...boxes.map((b) => b.c.x)) - edge, minY = Math.min(...boxes.map((b) => b.c.y)) - edge;
    const w = Math.max(...boxes.map((b) => b.c.x + b.w)) + edge - minX, h = Math.max(...boxes.map((b) => b.c.y + b.h)) + edge - minY;
    // Browsers refuse very large canvases; shrink rather than fail.
    const s = Math.min(2, 8000 / w, 8000 / h, Math.sqrt(16e6 / (w * h)));
    canvas.width = Math.floor(w * s); canvas.height = Math.floor(h * s);
    ctx.scale(s, s); ctx.translate(-minX, -minY);
    ctx.fillStyle = ctx.createPattern(Look.cork(), 'repeat');
    ctx.fillRect(minX, minY, w, h);
    boxes.forEach((b) => drawPiece(ctx, b));

    const byId = new Map(board.cards.map((c) => [c.id, c]));
    ctx.lineCap = 'round';
    for (const l of board.links) {
      const k = Look.curve(byId.get(l.from), byId.get(l.to)), parts = Look.strand(k);
      for (const [part, color, width, dx, dy] of Look.woolStrokes(Look.woolName(l))) {
        ctx.save(); ctx.translate(dx, dy); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(new Path2D(parts[part])); ctx.restore();
      }
      const mark = Logic.MARK[l.kind];
      if (!mark) continue;
      ctx.fillStyle = '#f0e0b4'; ctx.strokeStyle = '#6b4422'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(k.mx, k.my, 9, 0, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = Look.INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '700 13px system-ui, sans-serif'; ctx.fillText(mark, k.mx, k.my + 0.5);
      ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
    }
    const P = Look.PIN;
    for (const { c } of boxes) {
      if (c.type === 'frame' || Look.isMap(c)) continue;
      const a = Look.anchor(c);
      ctx.drawImage(Look.pin(Look.pinColor(c)), a.x - P.tipX, a.y - P.tipY, P.w, P.h);
    }
    for (const [color, width, at] of [['#2c190c', 40, 20], ['#5a3519', 26, 19], ['#734724', 8, 14], ['#1c0f06', 3, 39]]) { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.strokeRect(minX + at, minY + at, w - at * 2, h - at * 2); }
    return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('The picture was too large to save.'))), 'image/png'));
  };
})();
