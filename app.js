(function () {
  'use strict';
  const L = window.Logic, Store = window.Store, Look = window.Look;
  const $ = (id) => document.getElementById(id);
  const KIND_HELP = {
    supports: 'Makes it more believable',
    contradicts: 'Does not fit with it',
    related: 'Checked, but it does not point either way',
  };
  const PLURAL = { clue: 'Clues', idea: 'Ideas', question: 'Questions', test: 'Tests', label: 'Labels', picture: 'Pictures', frame: 'Frames', pin: 'Pins' };
  const narrow = matchMedia('(max-width: 760px)');

  let board = null;
  let view = 'board';
  let selected = null;     // card id shown in the editor
  let linking = null;      // card id a string is being drawn from
  let showNext = false;    // side panel shows what to do next
  let query = '';
  let undo = [], redo = [], textKey = null;
  const urls = new Map();  // imageId -> object URL

  /* ---- Small helpers ---- */

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'value') el.value = v;
      else if (k === 'key') el.dataset.key = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
    return el;
  }
  function s(tag, attrs, ...kids) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.append(...kids);
    return el;
  }
  const byId = (id) => board.cards.find((c) => c.id === id);
  const cap = (w) => w[0].toUpperCase() + w.slice(1);
  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  function kindLabel(c) {
    const st = L.STATUSES[c.type].find(([v]) => v === c.status);
    return L.TYPE_LABEL[c.type] + (st && st[0] !== 'open' && st[0] !== 'todo' ? ', ' + st[1].toLowerCase() : '');
  }

  let toastTimer;
  function toast(text, label, action) {
    $('toast').replaceChildren(h('span', {}, text),
      label ? h('button', { type: 'button', onclick: () => { $('toast').hidden = true; action(); } }, label) : null || '');
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 7000);
  }

  /* ---- Saving ---- */

  let saveTimer, pending = null, saveError = null;
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel('puzzle-board') : null;

  function save(delay) {
    board.updatedAt = Date.now();
    pending = board;
    clearTimeout(saveTimer);
    if (delay) saveTimer = setTimeout(flush, delay); else flush();
    renderStatus();
  }
  async function flush() {
    clearTimeout(saveTimer);
    const b = pending;
    if (!b) return;
    pending = null;
    try {
      await Store.saveBoard(b);
      saveError = null;
      if (channel) channel.postMessage(b.id);
    } catch (e) {
      saveError = e || new Error('unknown');
      pending = pending || b;
    }
    renderStatus();
  }
  // Another tab changed this board: take its version unless this tab has unsaved edits.
  if (channel) channel.onmessage = async (e) => {
    if (!board || e.data !== board.id || pending) return;
    const fresh = await Store.board(board.id);
    if (!fresh || pending || fresh.id !== board.id) return;
    board = L.upgrade(fresh); undo = []; redo = [];
    if (selected && !byId(selected)) selected = null;
    render();
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  addEventListener('pagehide', flush);
  addEventListener('beforeunload', (e) => { if (saveError && pending) e.preventDefault(); });

  function renderStatus() {
    const el = $('status');
    let text, cls = 'status';
    const age = Date.now() - board.backedUpAt;
    if (saveError) { text = 'Not saved. Back up now'; cls += ' bad'; }
    else if (pending) text = 'Saving…';
    else if (!board.cards.length) text = 'Saved on this device';
    else if (!board.backedUpAt) { text = 'Saved. No backup file yet'; if (board.cards.length > 9) cls += ' warn'; }
    else {
      const days = Math.floor(age / 864e5);
      text = 'Saved. Backed up ' + (days < 1 ? 'today' : plural(days, 'day') + ' ago');
      if (days >= 14 && board.updatedAt > board.backedUpAt) cls += ' warn';
    }
    if (el.textContent !== text) el.textContent = text;
    el.className = cls;
  }

  /* ---- Changes and undo ---- */

  const snapshot = () => JSON.stringify({ name: board.name, question: board.question, cards: board.cards, links: board.links });
  function remember() {
    undo.push(snapshot());
    if (undo.length > 100) undo.shift();
    redo = [];
  }
  function change(fn) {
    textKey = null;
    remember();
    const r = fn();
    save();
    render();
    return r;
  }
  // Typing in one field is a single undo step, and does not redraw the field being typed in.
  function typed(key, fn) {
    if (textKey !== key) { remember(); textKey = key; }
    fn();
    save(150);
    renderHeader();
    if (view === 'board') drawBoardView(); else renderView();
  }
  function step(from, to) {
    if (!from.length) return;
    to.push(snapshot());
    Object.assign(board, JSON.parse(from.pop()));
    textKey = null;
    if (selected && !byId(selected)) selected = null;
    if (linking && !byId(linking)) linking = null;
    save();
    render();
  }
  const doUndo = () => step(undo, redo), doRedo = () => step(redo, undo);

  /* ---- Images ---- */

  async function imageUrl(id) {
    if (urls.has(id)) return urls.get(id);
    const blob = await Store.image(id);
    if (!blob) return '';
    if (!urls.has(id)) urls.set(id, URL.createObjectURL(blob));
    return urls.get(id);
  }
  function img(id, cls, alt) {
    const el = h('img', { alt: alt || '', class: cls, draggable: 'false' });
    if (urls.has(id)) el.src = urls.get(id); else imageUrl(id).then((u) => { if (u) el.src = u; });
    return el;
  }
  async function storeImage(file, max = 2000) {
    let bmp;
    try { bmp = await createImageBitmap(file); } catch (e) { throw new Error('That file is not an image this browser can open.'); }
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const ratio = +(bmp.width / bmp.height).toFixed(4);
    let blob = file;
    if (scale < 1 || !/^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
      const c = h('canvas', { width: Math.round(bmp.width * scale), height: Math.round(bmp.height * scale) });
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(bmp, 0, 0, c.width, c.height);
      blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88));
    } else blob = new Blob([await file.arrayBuffer()], { type: file.type });
    bmp.close();
    const id = L.uid();
    await Store.saveImage(id, blob);
    return { imageId: id, ratio };
  }
  async function attachImage(file, cardId) {
    try {
      const pic = await storeImage(file);
      if (cardId && byId(cardId)) change(() => { Object.assign(byId(cardId), pic); });
      else addCard('picture', { ...pic, w: 170 });
    } catch (e) { toast(e.name === 'QuotaExceededError' ? 'This browser is out of storage. The image was not added.' : e.message); }
  }

  /* ---- Cards and strings ---- */

  function centre() {
    const r = $('view').getBoundingClientRect();
    if (view !== 'board' || !board.view) {
      const last = board.cards[board.cards.length - 1];
      return last ? { x: last.x, y: last.y } : { x: 0, y: 0 };
    }
    const v = board.view;
    return { x: (r.width / 2 - v.x) / v.z - 110, y: (r.height / 2 - v.y) / v.z - 70 };
  }
  function addCard(type, fields, quiet) {
    const at = fields && fields.x !== undefined ? fields : centre();
    const card = L.newCard(type, Object.assign({}, fields, fields && fields.exact ? { x: at.x, y: at.y } : L.freeSpot(board, at.x, at.y)));
    delete card.exact;
    change(() => {
      board.cards.push(card);
      if (!quiet) selected = card.id;
    });
    if (!quiet) {
      if (view === 'board') reveal(card);
      focusKey('ed-text');
    }
    if (navigator.storage && navigator.storage.persist && board.cards.length === 3) navigator.storage.persist().catch(() => {});
    return card;
  }
  function select(id, moveFocus) {
    selected = id;
    textKey = null;
    render();
    if (moveFocus && id) focusKey('ed-text');
  }
  function closeEditor() {
    const id = selected;
    select(null);
    focusKey('card-' + id);
  }
  function deleteCard(id) {
    const name = L.cardName(byId(id));
    change(() => { L.removeCard(board, id); if (selected === id) selected = null; if (linking === id) linking = null; });
    toast('Deleted “' + (name.length > 40 ? name.slice(0, 40) + '…' : name) + '”', 'Undo', doUndo);
    (view === 'board' ? canvas : $('addBtn')).focus();
  }
  function startLink(id) {
    linking = id;
    showNext = false;
    if (narrow.matches) { selected = null; if (view === 'grid') view = 'list'; }
    render();
  }
  function stopLink() { const id = linking; linking = null; render(); focusKey('card-' + id); }
  function pickCard(id, moveFocus) {
    if (!linking) return select(id, moveFocus);
    const from = linking;
    if (id === from) return stopLink();
    linking = null;
    render();
    connect(from, id);
  }
  // Strings to labels, pictures, frames and pins mark a place, so there is nothing to ask.
  function connect(idA, idB) {
    const plain = Look.isDecor(byId(idA)) || Look.isDecor(byId(idB));
    if (!plain || L.linkBetween(board, idA, idB)) return linkDialog(idA, idB);
    change(() => L.setLink(board, idA, idB, 'related'));
  }

  /* ---- Rendering ---- */

  function focusKey(key) {
    const el = document.querySelector('[data-key="' + key + '"]');
    if (el) el.focus({ preventScroll: el.closest('.canvas') !== null });
    return !!el;
  }
  function render() {
    const active = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.key : null;
    document.body.classList.toggle('with-side', !!selected || showNext);
    renderHeader();
    renderView();
    renderSide();
    if (active) focusKey(active);
  }
  function renderHeader() {
    $('boardName').textContent = board.name;
    document.title = board.name + ' · Puzzle board';
    $('undoBtn').hidden = !undo.length;
    $('redoBtn').hidden = !redo.length;
    $('nextBtn').setAttribute('aria-expanded', String(showNext && !selected));
    document.querySelectorAll('[data-view]').forEach((b) => {
      if (b.dataset.view === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    $('linkBanner').hidden = !linking;
    if (linking) $('linkText').textContent = 'Choose a card to link to “' + L.cardName(byId(linking)).slice(0, 60) + '”';
    renderStatus();
  }
  function setView(v) {
    view = v;
    if (narrow.matches) { selected = null; showNext = false; }
    localStorage.setItem('puzzle-board.view', v);
    render();
  }
  function renderView() {
    const el = $('view');
    el.classList.toggle('is-board', view === 'board');
    if (view === 'board') {
      if (canvas.parentNode !== el) el.replaceChildren(canvas);
      if (!board.view) fit();
      drawBoardView();
    } else if (view === 'list') renderList(el);
    else renderGrid(el);
  }

  /* ---- Board view ---- */

  const strings = s('svg', { class: 'strings' });
  const cardLayer = h('div');
  const pinLayer = h('div');
  const badges = s('svg', { class: 'strings' });
  const cork = h('div', { class: 'cork-layer' });
  const world = h('div', { class: 'world' }, cardLayer, strings, badges, pinLayer);
  const tools = h('div', { class: 'board-tools' });
  const empty = h('div', { class: 'empty' });
  const canvas = h('div', { class: 'canvas', tabindex: '0', role: 'group', 'aria-label': 'Wall. Arrow keys move the view.' }, cork, world, h('div', { class: 'wood' }), empty, tools);
  let cardEls = new Map(), linkEls = new Map(), pinEls = new Map();

  tools.append(
    h('button', { class: 'btn', type: 'button', 'aria-label': 'Zoom out', onclick: () => zoomBy(1 / 1.25) }, '−'),
    h('button', { class: 'btn', type: 'button', 'aria-label': 'Zoom in', onclick: () => zoomBy(1.25) }, '+'),
    h('button', { class: 'btn', type: 'button', onclick: () => { fit(); applyView(); save(300); } }, 'Fit'));

  const heightOf = (c) => { const el = cardEls.get(c.id); return (el && el.offsetHeight) || c.h || 150; };
  function cardEl(c) {
    const name = L.cardName(c), on = c.id === selected, tilt = Look.tiltOf(c), sheet = c.type !== 'frame' && c.type !== 'pin';
    const photo = c.imageId && (c.type === 'picture' || !c.text.trim());
    const el = h('div', {
      class: ['card', c.type, c.status, sheet && 'sheet ' + Look.paperClass(c), photo && 'photo', Look.isMap(c) && 'map', on && 'selected', c.id === linking && 'linking'].filter(Boolean).join(' '),
      style: `left:${c.x}px;top:${c.y}px;width:${Look.widthOf(c)}px` + (tilt ? `;transform:rotate(${tilt}deg)` : '') + (c.type === 'frame' ? `;height:${c.h || 240}px;--tape:${Look.frameColor(c)}` : ''),
      tabindex: '0', role: 'button', key: 'card-' + c.id, 'data-id': c.id,
      'aria-label': kindLabel(c) + ': ' + name + '. ' + plural(board.links.filter((l) => l.from === c.id || l.to === c.id).length, 'link'),
    });
    if (c.type === 'frame') el.append(h('i', { class: 'edge t' }), h('i', { class: 'edge r' }), h('i', { class: 'edge b' }), h('i', { class: 'edge l' }), c.text ? h('span', { class: 'tab' + (['yellow', 'white', 'orange'].includes(c.color) ? ' dark' : '') }, c.text) : '');
    else if (c.type === 'pin') { if (c.text) el.append(h('span', { class: 'pin-text' }, c.text)); }
    else {
      if (c.imageId) {
        const im = img(c.imageId);
        if (photo && c.ratio) im.style.aspectRatio = c.ratio; // right height before it loads
        el.append(im);
      }
      if (c.text.trim() || !c.imageId) el.append(h('div', { class: 'title' }, name));
      if (c.notes) el.append(h('div', { class: 'notes' }, c.notes));
      if (c.tags.length) el.append(h('div', { class: 'tags' }, c.tags.map((t) => '#' + t).join(' ')));
      if (L.STAMP[c.status]) el.append(h('span', { class: 'stamp' }, L.STAMP[c.status]));
    }
    if (on && c.type !== 'pin') el.append(h('span', { class: 'handle', title: 'Drag to resize' }));
    return el;
  }
  const pinAt = (el, c) => { const a = Look.anchor(c); el.style.left = a.x - Look.PIN.tipX + 'px'; el.style.top = a.y - Look.PIN.tipY + 'px'; };
  const fill = (el, kids) => { if (el.childNodes.length !== kids.length || kids.some((k, i) => el.childNodes[i] !== k)) el.replaceChildren(...kids); };
  function drawBoardView() {
    const active = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.key : null;
    const oldLinks = linkEls;
    cardEls = new Map(); linkEls = new Map(); pinEls = new Map();
    const map = new Map(board.cards.map((c) => [c.id, c]));
    const shown = (c) => !query || L.matches(c, query);
    const stacked = [...board.cards].sort((a, b) => a.z - b.z);
    cardLayer.replaceChildren(...stacked.map((c) => {
      const el = cardEl(c);
      if (!shown(c)) el.classList.add('dim');
      cardEls.set(c.id, el);
      return el;
    }));
    pinLayer.replaceChildren(...stacked.filter((c) => c.type !== 'frame' && !Look.isMap(c)).map((c) => {
      const el = h('span', { class: 'pin-art ' + Look.pinClass(c) + (shown(c) ? '' : ' dim'), 'data-id': c.id, title: 'Drag to another card to tie wool between them' });
      pinAt(el, c);
      pinEls.set(c.id, el);
      return el;
    }));
    const lines = [], marks = [];
    for (const l of board.links) {
      const a = map.get(l.from), b = map.get(l.to), k = Look.curve(a, b), dim = shown(a) && shown(b) ? '' : ' dim';
      const wool = Look.woolName(l), mark = L.MARK[l.kind];
      const label = L.cardName(a) + (l.kind === 'related' ? ' is related to ' : ' ' + l.kind + ' ') + L.cardName(b);
      // Drawing wool is slow, so a strand is rebuilt only when something about it changed.
      const sig = [k.x1, k.y1, k.x2, k.y2, wool, dim].join(), sigBadge = [k.mx, k.my, mark, dim, label, l.note].join();
      const old = oldLinks.get(l.id);
      const same = old && old.sig === sig, sameBadge = old && old.sigBadge === sigBadge;
      const parts = same ? null : Look.strand(k), paths = same ? old.paths : Look.woolStrokes(wool).map(([part, color, width, dx, dy]) => {
        const p = s('path', { d: parts[part], stroke: color, 'stroke-width': width });
        if (dx) p.setAttribute('transform', `translate(${dx} ${dy})`);
        p.part_ = part;
        return p;
      });
      const badge = sameBadge ? old.badge : s('g', {
        class: 'badge' + dim, transform: `translate(${k.mx} ${k.my})`,
        tabindex: '0', role: 'button', 'aria-label': 'Wool: ' + label + '. Change', 'data-key': 'link-' + l.id, 'data-link': l.id,
      }, s('title', {}, label + (l.note ? '. ' + l.note : '')), s('circle', { r: 13, class: 'hit' }), ...(mark ? [s('circle', { r: 9, class: 'tag' }), s('text', { y: 0.5 }, mark)] : []));
      const line = same ? old.line : s('g', { class: 'wool' + dim }, ...paths);
      lines.push(line); marks.push(badge);
      linkEls.set(l.id, { l, paths, badge, line, sig, sigBadge });
    }
    fill(strings, lines);
    fill(badges, marks);
    if (!cork.style.backgroundImage) cork.style.backgroundImage = Look.corkUrl();
    empty.hidden = board.cards.length > 0;
    if (!board.cards.length) empty.replaceChildren(h('div', { class: 'note' },
      h('h2', {}, 'What do you know so far?'),
      h('p', {}, 'Pin up one plain fact, then an idea that might explain it. Tie wool between them.'),
      h('button', { class: 'btn primary', type: 'button', onclick: () => addCard('clue') }, 'Pin the first clue'), ' ',
      h('button', { class: 'btn', type: 'button', onclick: openExample }, 'See an example')));
    applyView();
    if (active) focusKey(active);
  }
  function applyView() {
    const v = board.view;
    world.style.transform = `translate(${v.x}px,${v.y}px) scale(${v.z})`;
    // The cork is its own layer, moved by transform, so panning never repaints it.
    const size = 512 * Math.max(0.35, v.z), wrap = (n) => ((n % size) + size) % size - size;
    if (cork.dataset.size !== String(size)) { cork.dataset.size = size; cork.style.backgroundSize = size + 'px'; cork.style.inset = `0 ${-size}px ${-size}px 0`; }
    cork.style.transform = `translate(${wrap(v.x)}px,${wrap(v.y)}px)`;
  }
  // While the view is moving, let the browser slide one picture instead of redrawing every card.
  let movingTimer;
  function moving() {
    canvas.classList.add('moving');
    clearTimeout(movingTimer);
    movingTimer = setTimeout(() => canvas.classList.remove('moving'), 180);
  }
  function moveEl(c) {
    const el = cardEls.get(c.id), pin = pinEls.get(c.id);
    if (el) { el.style.left = c.x + 'px'; el.style.top = c.y + 'px'; }
    if (pin) pinAt(pin, c);
    for (const link of linkEls.values()) {
      const { l, paths, badge } = link;
      if (l.from !== c.id && l.to !== c.id) continue;
      link.sig = link.sigBadge = '';
      const k = Look.curve(byId(l.from), byId(l.to)), parts = Look.strand(k);
      for (const p of paths) p.setAttribute('d', parts[p.part_]);
      badge.setAttribute('transform', `translate(${k.mx} ${k.my})`);
    }
  }
  function fit() {
    const r = $('view').getBoundingClientRect();
    if (!board.cards.length) { board.view = { x: r.width / 2 - 110, y: r.height / 3, z: 1 }; return; }
    const xs = board.cards.map((c) => c.x), ys = board.cards.map((c) => c.y);
    const x0 = Math.min(...xs) - 20, y0 = Math.min(...ys) - 45, edge = 20; // room for the pins and the wooden frame
    const w = Math.max(...board.cards.map((c) => c.x + Look.widthOf(c))) + 20 - x0, ht = Math.max(...board.cards.map((c) => c.y + heightOf(c))) + 20 - y0;
    const z = Math.max(0.1, Math.min(1.1, (r.width - edge * 2) / w, (r.height - edge * 2) / ht));
    board.view = { x: (r.width - w * z) / 2 - x0 * z, y: (r.height - ht * z) / 2 - y0 * z, z };
  }
  function zoomAt(px, py, z) {
    moving();
    const v = board.view;
    z = Math.max(0.1, Math.min(2.5, z));
    v.x = px - (px - v.x) * (z / v.z); v.y = py - (py - v.y) * (z / v.z); v.z = z;
    applyView();
    save(400);
  }
  function zoomBy(f) {
    const r = canvas.getBoundingClientRect();
    zoomAt(r.width / 2, r.height / 2, board.view.z * f);
  }
  function reveal(c) {
    const r = canvas.getBoundingClientRect(), v = board.view, z = v.z;
    const x = c.x * z + v.x, y = c.y * z + v.y, w = Look.widthOf(c) * z, ht = heightOf(c) * z;
    if (w > r.width || ht > r.height) return; // bigger than the screen: leave the view alone
    if (x < 10) v.x += 10 - x; else if (x + w > r.width - 10) v.x -= x + w - r.width + 10;
    if (y < 24) v.y += 24 - y; else if (y + ht > r.height - 70) v.y -= Math.min(y - 24, y + ht - r.height + 70);
    applyView();
  }

  const pointers = new Map();
  let drag = null, tempLine = null;
  const local = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

  function cardAt(e) {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const card = el && el.closest('.card, .pin-art');
    return card ? card.dataset.id : null;
  }
  function resize(c, w, ht) {
    const [lo, hi] = Look.isDecor(c) && c.type !== 'label' ? [40, 4000] : [70, 700];
    c.w = Math.round(Math.max(lo, Math.min(hi, w)));
    if (c.type === 'frame' && ht) c.h = Math.round(Math.max(40, Math.min(4000, ht)));
  }
  function endDrag() {
    if (tempLine) { tempLine.remove(); tempLine = null; }
    canvas.classList.remove('panning');
    world.querySelectorAll('.target').forEach((x) => x.classList.remove('target'));
    drag = null;
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || e.target.closest('.board-tools, .empty .btn, .badge')) return;
    pointers.set(e.pointerId, local(e));
    canvas.setPointerCapture(e.pointerId);
    if (pointers.size === 2) {
      if (drag && drag.kind === 'card' && drag.moved) save(); // keep what was moved before the pinch
      endDrag();
      const [a, b] = [...pointers.values()];
      drag = { kind: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: board.view.z, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      canvas.classList.add('panning');
      return;
    }
    if (pointers.size > 2) return;
    const el = e.target.closest('.card, .pin-art'), p = local(e);
    if (el) {
      const c = byId(el.dataset.id);
      // A map only moves while it is selected, so dragging across it pans as usual.
      const kind = Look.isMap(c) && c.id !== selected ? 'pan' : e.target.closest('.handle') ? 'size' : e.target.closest('.pin-art') && c.type !== 'pin' ? 'link' : 'card';
      drag = { kind, id: c.id, sx: p.x, sy: p.y, ox: c.x, oy: c.y, ow: Look.widthOf(c), oh: c.h || 240, moved: false };
      if (kind === 'pan') { drag.ox = board.view.x; drag.oy = board.view.y; }
    } else drag = { kind: 'pan', sx: p.x, sy: p.y, ox: board.view.x, oy: board.view.y, moved: false };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId) || !drag) return;
    const p = local(e), v = board.view;
    pointers.set(e.pointerId, p);
    if (drag.kind === 'pinch') {
      const [a, b] = [...pointers.values()];
      if (!b) return;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      v.x += mx - drag.mx; v.y += my - drag.my; drag.mx = mx; drag.my = my;
      zoomAt(mx, my, drag.z * Math.hypot(a.x - b.x, a.y - b.y) / drag.dist);
      return;
    }
    const dx = p.x - drag.sx, dy = p.y - drag.sy;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < (e.pointerType === 'touch' ? 8 : 4)) return;
      drag.moved = true;
      if (drag.kind === 'card' || drag.kind === 'size') {
        textKey = null; remember();
        const c = byId(drag.id);
        if (c.z >= 0 && drag.kind === 'card') { // a card you pick up lands on top
          c.z = Math.max(0, ...board.cards.map((x) => (x.id === c.id ? 0 : x.z))) + 1;
          cardEls.get(c.id).style.zIndex = 1;
        }
      }
      if (drag.kind === 'pan') canvas.classList.add('panning');
      if (drag.kind === 'link') { tempLine = s('path', { stroke: Look.WOOL.red, 'stroke-width': 5 }); badges.append(tempLine); }
    }
    if (drag.kind === 'pan') { moving(); v.x = drag.ox + dx; v.y = drag.oy + dy; applyView(); }
    else if (drag.kind === 'card') {
      const c = byId(drag.id);
      if (!c) return endDrag();
      c.x = Math.round(drag.ox + dx / v.z); c.y = Math.round(drag.oy + dy / v.z);
      moveEl(c);
    } else if (drag.kind === 'size') {
      const c = byId(drag.id);
      if (!c) return endDrag();
      resize(c, drag.ow + dx / v.z, drag.oh + dy / v.z);
      const el = cardEls.get(c.id);
      el.style.width = c.w + 'px';
      if (c.type === 'frame') el.style.height = c.h + 'px';
      moveEl(c);
    } else {
      const c = byId(drag.id);
      const at = Look.anchor(c);
      tempLine.setAttribute('d', `M${at.x} ${at.y}L${(p.x - v.x) / v.z} ${(p.y - v.y) / v.z}`);
      world.querySelectorAll('.target').forEach((x) => x.classList.remove('target'));
      const over = cardAt(e);
      if (over && over !== drag.id) cardEls.get(over).classList.add('target');
    }
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!pointers.delete(e.pointerId) || !drag) return;
    const d = drag;
    if (d.kind === 'pinch') { endDrag(); return; }
    const over = d.kind === 'link' && d.moved ? cardAt(e) : null;
    endDrag();
    if (d.kind === 'card') { if (d.moved) { save(); renderHeader(); } else pickCard(d.id); }
    else if (d.kind === 'link') {
      if (!d.moved) { if (linking) pickCard(d.id); else startLink(d.id); }
      else if (over && over !== d.id) {
        const target = byId(over);
        if (Look.isMap(target)) pinOnMap(d.id, local(e)); else connect(d.id, over);
      }
    } else if (d.kind === 'size') { if (d.moved) { save(); renderHeader(); renderSide(); } }
    else if (d.moved) save(300);
    else if (d.id && linking) pinOnMap(linking, local(e));
    else if (selected) { if (!linking) select(null); }
    else if (d.id) toast('The map stays put unless you select it.', 'Select map', () => select(d.id));
  });
  // A string dropped on a map ends in a new pin at that spot.
  function pinOnMap(id, p) {
    const v = board.view;
    linking = null;
    change(() => {
      const pin = L.newCard('pin', { x: Math.round((p.x - v.x) / v.z - 12), y: Math.round((p.y - v.y) / v.z - 12), z: 1, color: 'red' });
      board.cards.push(pin);
      L.setLink(board, id, pin.id, 'related');
    });
  }
  canvas.addEventListener('pointercancel', (e) => {
    pointers.delete(e.pointerId);
    if (drag && drag.kind === 'card' && drag.moved) save();
    endDrag();
  });
  canvas.addEventListener('dblclick', (e) => {
    if (e.target !== canvas && !e.target.closest('.cork-layer, .empty, .card.map')) return;
    if (e.target.closest('.btn')) return;
    const p = local(e), v = board.view;
    addCard('clue', { x: Math.round((p.x - v.x) / v.z - 95), y: Math.round((p.y - v.y) / v.z - 20), exact: true });
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = local(e), unit = e.deltaMode === 1 ? 18 : 1;
    if (e.ctrlKey || e.metaKey) zoomAt(p.x, p.y, board.view.z * Math.exp(-Math.max(-60, Math.min(60, e.deltaY * unit)) * 0.01));
    else { moving(); board.view.x -= e.deltaX * unit; board.view.y -= e.deltaY * unit; applyView(); save(400); }
  }, { passive: false });
  // Badge clicks, plus clicks sent by assistive technology that never produce pointer events.
  canvas.addEventListener('click', (e) => {
    const badge = e.target.closest('.badge');
    if (badge) { const l = board.links.find((x) => x.id === badge.dataset.link); return linkDialog(l.from, l.to); }
    const card = e.target.closest('.card');
    if (card && e.detail === 0) pickCard(card.dataset.id, true);
  });
  canvas.addEventListener('focusin', (e) => {
    const card = e.target.closest('.card');
    if (card && card.matches(':focus-visible')) reveal(byId(card.dataset.id));
  });
  canvas.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const card = e.target.closest('.card'), badge = e.target.closest('.badge');
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if ((card || badge) && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      if (card) pickCard(card.dataset.id, true);
      else { const l = board.links.find((x) => x.id === badge.dataset.link); linkDialog(l.from, l.to); }
    } else if (card && dir) {
      e.preventDefault();
      const c = byId(card.dataset.id), n = e.shiftKey ? 60 : 12, key = 'move-' + c.id;
      if (textKey !== key) { remember(); textKey = key; }
      c.x += dir[0] * n; c.y += dir[1] * n;
      moveEl(c); reveal(c); save(200); renderHeader();
    } else if (e.target === canvas && dir) {
      e.preventDefault();
      board.view.x -= dir[0] * 60; board.view.y -= dir[1] * 60; applyView(); save(400);
    } else if (e.target === canvas && (e.key === '+' || e.key === '=' || e.key === '-')) zoomBy(e.key === '-' ? 1 / 1.25 : 1.25);
  });
  new ResizeObserver(() => { if (board && view === 'board' && !board.view) { fit(); applyView(); } }).observe(canvas);

  /* ---- List view ---- */

  let quickType = 'clue';
  function linkSummary(c) {
    const n = { supports: 0, contradicts: 0, related: 0 };
    const ls = board.links.filter((l) => l.from === c.id || l.to === c.id);
    if (c.type === 'idea') {
      const w = L.weigh(board).get(c.id);
      return w.supports.length || w.contradicts.length
        ? w.supports.length + ' for, ' + w.contradicts.length + ' against' : 'Untested';
    }
    ls.forEach((l) => n[l.kind]++);
    const parts = L.KINDS.filter((k) => n[k]).map((k) => k[0].toUpperCase() + k.slice(1) + ' ' + n[k]);
    return parts.length ? parts.join(', ') : 'Not linked';
  }
  function renderList(el) {
    const top = el.scrollTop;
    const quick = el.querySelector('.quick'); // keep the entry form so typing is never interrupted
    const form = quick || h('form', {
      class: 'quick', onsubmit: (e) => {
        e.preventDefault();
        const input = form.querySelector('input');
        if (!input.value.trim()) return;
        addCard(quickType, { text: input.value.trim() }, true);
        input.value = '';
        input.focus();
      },
    },
      h('select', { 'aria-label': 'Card type', onchange: (e) => { quickType = e.target.value; } },
        L.TYPES.map((t) => h('option', { value: t }, L.TYPE_LABEL[t]))),
      h('input', { type: 'text', 'aria-label': 'New card', placeholder: 'Type a card and press Enter', enterkeyhint: 'done' }),
      h('button', { class: 'btn', type: 'submit' }, 'Add'));
    form.querySelector('select').value = quickType;
    const groups = L.TYPES.map((t) => {
      const cards = board.cards.filter((c) => c.type === t && L.matches(c, query));
      const done = (c) => ['ruledout', 'answered', 'done'].includes(c.status);
      cards.sort((a, b) => done(a) - done(b));
      return h('section', {},
        h('h2', {}, PLURAL[t] + ' ', h('span', {}, String(cards.length))),
        cards.length ? cards.map((c) => h('button', {
          type: 'button', class: ['row', c.type, c.status, c.id === selected && 'selected'].filter(Boolean).join(' '),
          key: 'card-' + c.id, 'data-id': c.id, onclick: (e) => pickCard(c.id, e.detail === 0),
        }, h('strong', {}, L.cardName(c)), h('small', {}, [kindLabel(c), linkSummary(c), c.date, c.tags.map((x) => '#' + x).join(' ')].filter(Boolean).join(' · '))))
          : h('p', { class: 'none' }, query ? 'No matches.' : 'None yet.'));
    });
    const pieces = board.cards.filter((c) => Look.isDecor(c) && L.matches(c, query));
    if (pieces.length) groups.push(h('section', {}, h('h2', {}, 'Board pieces ', h('span', {}, String(pieces.length))),
      pieces.map((c) => h('button', { type: 'button', class: 'row' + (c.id === selected ? ' selected' : ''), key: 'card-' + c.id, 'data-id': c.id, onclick: (e) => pickCard(c.id, e.detail === 0) },
        h('strong', {}, L.cardName(c)), h('small', {}, Look.isMap(c) ? 'Map' : L.TYPE_LABEL[c.type])))));
    const wrap = el.querySelector('.list');
    if (quick) wrap.replaceChildren(form, ...groups); else el.replaceChildren(h('div', { class: 'list' }, form, ...groups));
    el.scrollTop = top;
  }

  /* ---- Grid view ---- */

  function renderGrid(el) {
    const top = el.scrollTop, left = el.scrollLeft;
    const rank = { solved: 0, open: 1, ruledout: 2 };
    const ideas = board.cards.filter((c) => c.type === 'idea').sort((a, b) => rank[a.status] - rank[b.status]);
    const rows = board.cards.filter((c) => L.isEvidence(c) && L.matches(c, query));
    if (!ideas.length || !board.cards.some(L.isEvidence)) {
      el.replaceChildren(h('div', { class: 'list' }, h('h2', {}, 'The grid compares clues with ideas'),
        h('p', { class: 'none' }, 'Add at least one clue and one idea to use it. Finished tests and answered questions count as clues here.'),
        h('div', { class: 'dlg-actions' },
          h('button', { class: 'btn', type: 'button', onclick: () => addCard('clue') }, 'Add a clue'),
          h('button', { class: 'btn', type: 'button', onclick: () => addCard('idea') }, 'Add an idea'))));
      return;
    }
    const w = L.weigh(board);
    const order = ['', 'supports', 'contradicts', 'related'];
    const cell = (e, i) => {
      const l = L.linkBetween(board, e.id, i.id), kind = l ? l.kind : '';
      return h('td', {}, h('button', {
        type: 'button', class: 'cell ' + (kind || 'blank'), key: 'cell-' + e.id + i.id, title: l && l.note,
        'aria-label': L.cardName(e) + ' and ' + L.cardName(i) + ': ' + (kind || 'not checked'),
        onclick: () => change(() => L.setLink(board, e.id, i.id, order[(order.indexOf(kind) + 1) % 4])),
      }, kind ? (L.MARK[kind] + ' ' + cap(kind)).trim() : 'Not checked'));
    };
    const head = (c) => h('button', { class: 'open', type: 'button', key: 'card-' + c.id, onclick: (e) => pickCard(c.id, e.detail === 0) },
      L.cardName(c), c.type !== 'clue' && c.status !== 'open' ? h('small', {}, ' (' + kindLabel(c).toLowerCase() + ')') : null);
    el.replaceChildren(h('div', { class: 'grid-wrap' },
      h('p', { class: 'grid-help' }, 'Take one clue at a time and ask whether it fits each idea. Press a cell to change it.'),
      h('table', {},
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, h('span', { class: 'open', style: 'display:block;padding:10px' }, 'Clue')), ideas.map((i) => h('th', { scope: 'col' }, head(i))))),
        h('tbody', {}, rows.map((r) => h('tr', {}, h('th', { scope: 'row' }, head(r)), ideas.map((i) => cell(r, i))))),
        h('tfoot', {}, h('tr', {}, h('th', { scope: 'row' }, 'Total'), ideas.map((i) => h('td', {}, w.get(i.id).supports.length + ' for, ' + w.get(i.id).contradicts.length + ' against')))))));
    el.scrollTop = top; el.scrollLeft = left;
  }

  /* ---- Side panel: next steps, or the card editor ---- */

  function renderSide() {
    const side = $('side'), top = side.scrollTop, was = side.dataset.for;
    const now = selected || 'next';
    side.replaceChildren(...(selected ? editor(byId(selected)) : showNext ? nextPanel() : []));
    side.dataset.for = now;
    side.scrollTop = was === now ? top : 0;
  }
  function runStep(a) {
    if (a.type === 'open') select(a.card, true);
    else if (a.type === 'check') linkDialog(a.a, a.b);
    else if (a.type === 'add') addCard(a.cardType);
    else if (a.type === 'view') setView(a.view);
  }
  function nextPanel() {
    const steps = L.nextSteps(board);
    const solved = board.cards.find((c) => c.type === 'idea' && c.status === 'solved');
    return [
      h('div', { class: 'ed-head' }, h('h2', {}, solved ? 'Solved' : 'What to do next'), h('button', { class: 'btn', type: 'button', onclick: toggleNext }, 'Close')),
      board.question && h('p', { class: 'asked' }, board.question),
      h('p', { class: 'lead' }, solved ? L.cardName(solved) + (steps.length ? '. These still need explaining:' : '. Nothing on the board contradicts it.')
        : steps.length ? 'Worked out from your cards and strings.' : 'Nothing outstanding. If you are convinced, mark an idea as solved.'),
      ...steps.map((st, i) => h('div', { class: 'step' }, h('strong', {}, st.title), h('p', {}, st.why),
        h('button', { class: 'btn', type: 'button', key: 'step-' + i, 'aria-label': st.action.label + ': ' + st.title, onclick: () => runStep(st.action) }, st.action.label))),
    ].filter(Boolean);
  }
  function toggleNext() {
    showNext = selected ? true : !showNext;
    selected = null;
    render();
    $('nextBtn').focus();
  }
  function segmented(label, options, value, onpick, key) {
    return h('div', { class: 'field', role: 'group', 'aria-label': label }, h('span', { class: 'label' }, label),
      h('div', { class: 'seg' }, options.map(([v, text]) =>
        h('button', { type: 'button', key: key + v, 'aria-pressed': String(v === value), onclick: () => v !== value && onpick(v) }, text))));
  }
  function field(label, id, el) { el.id = id; el.dataset.key = id; return h('div', { class: 'field' }, h('label', { for: id }, label), el); }

  function swatches(label, colors, value, onpick, key) {
    return h('div', { class: 'field', role: 'group', 'aria-label': label }, h('span', { class: 'label' }, label),
      h('div', { class: 'swatches' }, Object.entries(colors).map(([name, hex]) =>
        h('button', { type: 'button', key: key + name, style: 'background:' + hex, title: cap(name), 'aria-label': cap(name), 'aria-pressed': String(name === value), onclick: () => onpick(name) }))));
  }
  let moreOpen = false;

  function editor(c) {
    const on = (name, get) => (e) => typed(c.id + name, () => { const t = byId(c.id); if (t) t[name] = get ? get(e.target.value) : e.target.value; });
    const links = board.links.filter((l) => l.from === c.id || l.to === c.id);
    const linkedIds = new Set(links.flatMap((l) => [l.from, l.to]));
    const others = board.cards.filter((o) => o.id !== c.id && !linkedIds.has(o.id) && o.type !== 'frame' && !Look.isMap(o));
    const decor = Look.isDecor(c), map = Look.isMap(c), bare = c.type === 'frame' || c.type === 'pin';
    const outcome = L.OUTCOME_LABEL[c.status];
    const url = /^https?:\/\/\S+$/i.test(c.source.trim()) ? c.source.trim() : '';
    const phrase = (l) => (l.kind === 'related' ? 'Related' : l.from === c.id ? cap(l.kind) + ' it' : l.kind === 'supports' ? 'Supported by it' : 'Contradicted by it');
    const palette = bare ? Look.WOOL : Look.PAPER, tint = bare ? c.color : Look.paperOf(c);
    const pickImage = () => { $('imageFile').dataset.card = c.id; $('imageFile').click(); };
    return [
      h('div', { class: 'ed-head' }, h('h2', {}, map ? 'Map' : L.TYPE_LABEL[c.type]), h('button', { class: 'btn', type: 'button', onclick: closeEditor }, 'Done')),
      field(decor ? (c.type === 'label' ? 'Text' : 'Caption') : 'What it says', 'ed-text', h('textarea', { rows: decor ? '2' : '3', value: c.text, oninput: on('text') })),
      !decor && segmented('This is a', L.TYPES.map((t) => [t, L.TYPE_LABEL[t]]), c.type, (t) => change(() => { const x = byId(c.id); x.type = t; x.status = L.defaultStatus(t); }), 'type-'),
      L.STATUSES[c.type].length > 0 && segmented('Status', L.STATUSES[c.type], c.status, (v) => {
        change(() => { byId(c.id).status = v; });
        if (L.OUTCOME_LABEL[v]) focusKey('ed-outcome');
      }, 'status-'),
      outcome && field(outcome, 'ed-outcome', h('textarea', { rows: '2', value: c.outcome, oninput: on('outcome') })),
      c.type !== 'picture' && swatches('Colour', palette, tint, (v) => change(() => { byId(c.id).color = v; }), 'col-'),
      c.type !== 'frame' && !map && h('div', { class: 'field' }, h('span', { class: 'label' }, 'Wool'),
        h('ul', { class: 'links' }, links.map((l) => {
          const o = byId(l.from === c.id ? l.to : l.from);
          return h('li', {}, h('button', { class: 'other', type: 'button', key: 'to-' + l.id, onclick: () => linkDialog(l.from, l.to) },
            h('i', { style: 'background:' + Look.WOOL[Look.woolName(l)] }), h('span', {}, L.cardName(o), !decor && !Look.isDecor(o) && h('small', {}, phrase(l)), l.note && h('small', {}, l.note))));
        })),
        others.length > 0 && h('select', { 'aria-label': 'Tie wool to another card', key: 'ed-link', onchange: (e) => e.target.value && connect(c.id, e.target.value) },
          h('option', { value: '' }, 'Tie wool to…'),
          [...L.TYPES, ...L.DECOR].map((t) => { const g = others.filter((o) => o.type === t); return g.length > 0 && h('optgroup', { label: PLURAL[t] }, g.map((o) => h('option', { value: o.id }, L.cardName(o).slice(0, 90)))); }))),
      !bare && h('details', { open: moreOpen, ontoggle: (e) => { moreOpen = e.target.open; } }, h('summary', {}, 'More'),
        field('Size', 'ed-w', h('input', { type: 'range', min: map ? 200 : 70, max: map ? 3000 : 600, value: Look.widthOf(c), oninput: (e) => typed(c.id + 'w', () => { const x = byId(c.id); if (x) resize(x, +e.target.value); }) })),
        !map && field('Small print', 'ed-notes', h('textarea', { rows: '3', value: c.notes, oninput: on('notes') })),
        h('div', { class: 'field' }, h('button', { class: 'btn', type: 'button', key: 'ed-image', onclick: pickImage }, c.imageId ? 'Replace picture' : 'Add a picture'), ' ',
          c.imageId && c.type !== 'picture' && h('button', { class: 'btn', type: 'button', onclick: () => change(() => { byId(c.id).imageId = ''; }) }, 'Remove picture')),
        !decor && field('Source', 'ed-source', h('input', { type: 'text', value: c.source, oninput: on('source') })),
        !decor && url && h('p', { class: 'field' }, h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, 'Open source')),
        !decor && field('Date', 'ed-date', h('input', { type: 'date', value: c.date, onchange: on('date') })),
        !decor && field('Tags, with commas', 'ed-tags', h('input', { type: 'text', value: c.tags.join(', '), oninput: on('tags', L.parseTags) }))),
      h('div', { class: 'ed-foot' }, h('button', { class: 'btn danger', type: 'button', onclick: () => deleteCard(c.id) }, 'Take down')),
    ].filter(Boolean);
  }

  /* ---- Dialogs ---- */

  const dialog = $('dialog');
  let onDialogClose = null;
  function showDialog(title, kids, onclose) {
    dialog.replaceChildren(h('h2', { id: 'dialogTitle' }, title), ...kids.filter(Boolean));
    onDialogClose = onclose || null;
    if (!dialog.open) dialog.showModal();
  }
  dialog.addEventListener('close', () => { const f = onDialogClose; onDialogClose = null; if (f) f(); });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  function ask(title, text, options) { // resolves to the chosen value, or null
    return new Promise((resolve) => {
      let answer = null;
      showDialog(title, [h('p', {}, text), h('div', { class: 'dlg-actions' },
        options.map(([v, label, cls]) => h('button', { type: 'button', class: 'btn ' + (cls || ''), onclick: () => { answer = v; dialog.close(); } }, label)),
        h('button', { type: 'button', class: 'btn quiet push', onclick: () => dialog.close() }, 'Cancel'))], () => resolve(answer));
    });
  }

  function linkDialog(idA, idB) {
    const l = L.linkBetween(board, idA, idB);
    const [a, b] = L.orient(byId(idA), byId(idB));
    const from = l ? byId(l.from) : a, to = l ? byId(l.to) : b;
    const plain = Look.isDecor(from) || Look.isDecor(to);
    const set = (kind) => { dialog.close(); change(() => L.setLink(board, from.id, to.id, kind)); };
    showDialog(plain ? 'Wool' : 'How do these fit together?', [
      h('p', { class: 'pair' }, h('strong', {}, L.cardName(from)), h('span', {}, ' to '), h('strong', {}, L.cardName(to))),
      !plain && h('div', { class: 'kinds' }, L.KINDS.map((k) => h('button', { type: 'button', 'aria-pressed': l ? String(l.kind === k) : null, autofocus: k === (l ? l.kind : 'supports'), onclick: () => set(k) },
        h('i', { 'aria-hidden': 'true' }, L.MARK[k]), h('span', {}, cap(k), h('small', {}, KIND_HELP[k]))))),
      l && swatches('Wool colour', Look.WOOL, Look.woolName(l), (v) => { dialog.close(); change(() => { board.links.find((x) => x.id === l.id).color = v; }); }, 'str-'),
      h('div', { class: 'dlg-actions' },
        l && h('button', { type: 'button', class: 'btn danger', onclick: () => set('') }, 'Cut the wool'),
        h('button', { type: 'button', class: 'btn quiet push', onclick: () => dialog.close() }, 'Cancel')),
    ]);
  }

  function addDialog() {
    const option = (title, text, run) => h('button', { type: 'button', onclick: () => { dialog.close(); run(); } }, h('span', {}, title, h('small', {}, text)));
    const file = (as) => () => { $('imageFile').dataset.card = ''; $('imageFile').dataset.as = as; $('imageFile').click(); };
    showDialog('Pin something up', [h('div', { class: 'kinds' },
      option('Note', 'A clue, an idea, a question or a test', () => addCard('clue')),
      option('Photo', 'A person, a place or a thing', file('photo')),
      option('Map', 'Spread out behind everything else', file('map')),
      option('Label', 'A name, a day or a heading', () => addCard('label')),
      option('Frame', 'Coloured tape around an area', () => { const at = centre(); addCard('frame', { x: Math.round(at.x), y: Math.round(at.y), exact: true, w: 320, h: 240, color: 'red', z: -0.5 }); })),
      h('div', { class: 'dlg-actions' }, h('button', { class: 'btn quiet push', type: 'button', onclick: () => dialog.close() }, 'Cancel'))]);
  }
  async function addPicture(file, as) {
    try {
      const pic = await storeImage(file, as === 'map' ? 4000 : 2000);
      const at = centre();
      if (as === 'map') addCard('picture', { ...pic, w: 1200, z: Math.min(-1, ...board.cards.map((c) => c.z)) - 1, x: Math.round(at.x - 490), y: Math.round(at.y - 330), exact: true });
      else addCard('picture', { ...pic, w: 160 });
      if (as === 'map') { fit(); applyView(); toast('Drag the corner to size it. Press Done and it stays put.'); }
    } catch (e) { toast(e.name === 'QuotaExceededError' ? 'This browser is out of storage. The image was not added.' : e.message); }
  }

  async function switchBoard(b) {
    await flush();
    board = L.upgrade(b); selected = null; linking = null; undo = []; redo = []; textKey = null; showNext = false;
    query = ''; $('search').value = '';
    localStorage.setItem('puzzle-board.current', b.id);
    render();
  }
  async function openExample() {
    const b = await window.exampleWall(Store.saveImage);
    await Store.saveBoard(b);
    dialog.close();
    await switchBoard(b);
  }
  function newBoardDialog() {
    const name = h('input', { type: 'text', id: 'nbName', required: true, autofocus: true, maxlength: '200' });
    const q = h('input', { type: 'text', id: 'nbQ', maxlength: '1000' });
    showDialog('New board', [h('form', {
      onsubmit: async (e) => {
        e.preventDefault();
        const b = L.newBoard(name.value.trim(), q.value.trim());
        await Store.saveBoard(b);
        dialog.close();
        switchBoard(b);
      },
    }, h('div', { class: 'field' }, h('label', { for: 'nbName' }, 'Name'), name),
      h('div', { class: 'field' }, h('label', { for: 'nbQ' }, 'What are you trying to work out? (optional)'), q),
      h('div', { class: 'dlg-actions' }, h('button', { class: 'btn primary', type: 'submit' }, 'Create board'),
        h('button', { class: 'btn quiet push', type: 'button', onclick: () => dialog.close() }, 'Cancel')))]);
  }
  async function boardsDialog() {
    await flush();
    const all = (await Store.boards()).sort((a, b) => b.updatedAt - a.updatedAt);
    showDialog('Boards and backups', [
      h('div', { class: 'field' }, h('label', { for: 'bdName' }, 'Name of this board'),
        h('input', { type: 'text', id: 'bdName', value: board.name, maxlength: '200', oninput: (e) => typed('name', () => { board.name = e.target.value.trim() || 'Untitled board'; }) })),
      h('div', { class: 'field' }, h('label', { for: 'bdQ' }, 'What are you trying to work out?'),
        h('input', { type: 'text', id: 'bdQ', value: board.question, maxlength: '1000', oninput: (e) => typed('question', () => { board.question = e.target.value; }) })),
      h('h3', {}, 'Backup'),
      h('p', {}, 'Boards are kept only in this browser. A backup file holds everything, images included, and can be restored here or in another browser.'),
      h('div', { class: 'dlg-actions' },
        h('button', { class: 'btn primary', type: 'button', onclick: () => backup([board]) }, 'Back up this board'),
        all.length > 1 && h('button', { class: 'btn', type: 'button', onclick: () => backup(all) }, 'Back up all ' + all.length),
        h('button', { class: 'btn', type: 'button', onclick: () => $('backupFile').click() }, 'Restore from file'),
        h('button', { class: 'btn', type: 'button', disabled: !board.cards.length, onclick: savePicture }, 'Save as picture')),
      h('h3', {}, 'All boards'),
      h('ul', { class: 'board-list' }, all.map((b) => h('li', {},
        h('button', { class: 'pick', type: 'button', 'aria-current': b.id === board.id ? 'true' : null, onclick: () => { dialog.close(); if (b.id !== board.id) switchBoard(b); } },
          b.name, h('small', {}, plural(b.cards.length, 'card') + ', changed ' + new Date(b.updatedAt).toLocaleDateString())),
        h('button', { class: 'btn danger', type: 'button', 'aria-label': 'Delete board ' + b.name, onclick: () => removeBoard(b) }, 'Delete')))),
      h('div', { class: 'dlg-actions' },
        h('button', { class: 'btn', type: 'button', onclick: newBoardDialog }, 'New board'),
        h('button', { class: 'btn', type: 'button', onclick: openExample }, 'Example'),
        h('button', { class: 'btn', type: 'button', onclick: helpDialog }, 'Shortcuts'),
        h('button', { class: 'btn quiet push', type: 'button', onclick: () => dialog.close() }, 'Close')),
    ]);
  }
  async function removeBoard(b) {
    const yes = await ask('Delete “' + b.name + '”?', 'This removes the board and its ' + plural(b.cards.length, 'card') + ' from this browser. It cannot be undone unless you have a backup file.', [[true, 'Delete board', 'danger']]);
    if (!yes) return;
    if (b.id === board.id) { clearTimeout(saveTimer); pending = null; }
    await Store.deleteBoard(b.id);
    if (b.id === board.id) {
      const rest = (await Store.boards()).sort((x, y) => y.updatedAt - x.updatedAt);
      const next = rest[0] || L.newBoard('My first board');
      if (!rest.length) await Store.saveBoard(next);
      await switchBoard(next);
    }
    toast('Board deleted');
  }

  /* ---- Files ---- */

  function download(blob, name) {
    const a = h('a', { href: URL.createObjectURL(blob), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  const fileName = (n) => (n.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'board');
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const dataUrl = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(blob); });

  async function backup(boards) {
    try {
      const images = {};
      for (const id of new Set(boards.flatMap((b) => b.cards.map((c) => c.imageId)).filter(Boolean))) {
        const blob = await Store.image(id);
        if (blob) images[id] = await dataUrl(blob);
      }
      const now = Date.now();
      const name = boards.length > 1 ? 'all-boards' : fileName(boards[0].name);
      download(new Blob([L.packBackup(boards, images)], { type: 'application/json' }), name + '-' + today() + '.puzzle.json');
      for (const b of boards) {
        b.backedUpAt = now;
        if (b.id === board.id) board.backedUpAt = now;
        await Store.saveBoard(b.id === board.id ? board : b);
      }
      renderStatus();
      toast('Backup file downloaded');
    } catch (e) { toast('The backup could not be made: ' + (e && e.message || 'unknown error')); }
  }
  async function restore(file) {
    try {
      const { boards, images, missing } = L.readBackup(await file.text());
      await flush();
      const have = new Set((await Store.boards()).map((b) => b.id));
      const clash = boards.filter((b) => have.has(b.id));
      if (clash.length) {
        const how = await ask(clash.length === 1 ? '“' + clash[0].name + '” is already here' : clash.length + ' of these boards are already here',
          'Keep both adds the backup as a separate copy. Replace overwrites what is in this browser now.',
          [['both', 'Keep both', 'primary'], ['replace', 'Replace', 'danger']]);
        if (!how) return;
        if (how === 'both') for (const b of clash) { b.id = L.uid(); b.name = (b.name + ' (restored)').slice(0, 200); }
      }
      const blobs = Object.entries(images).map(([id, url]) => {
        const [head, body] = url.split(',');
        return { id, blob: new Blob([Uint8Array.from(atob(body), (ch) => ch.charCodeAt(0))], { type: head.slice(5, head.indexOf(';')) }) };
      });
      for (const b of boards) b.view = null;
      await Store.restore(boards, blobs);
      for (const { id } of blobs) if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); }
      if (dialog.open) dialog.close();
      await switchBoard(boards[0]);
      toast('Restored ' + plural(boards.length, 'board') + (missing ? '. ' + plural(missing, 'image') + ' could not be read' : ''));
    } catch (e) { toast(e && e.message || 'The file could not be restored.'); }
  }
  async function savePicture() {
    try {
      download(await window.drawBoard(board, Store.image), fileName(board.name) + '-' + today() + '.png');
      toast('Picture downloaded');
    } catch (e) { toast(e.message); }
  }

  function helpDialog() {
    const keys = [['N', 'Pin up a note'], ['/', 'Search'], ['1, 2, 3', 'Wall, list, grid'],
      ['Tab', 'Move between cards and strings'], ['Enter', 'Open the card or string'], ['L', 'Link the current card to another'],
      ['Arrows', 'Move the current card, or the view'], ['Delete', 'Delete the current card'], ['Esc', 'Close or cancel'],
      ['Ctrl or ⌘ Z', 'Undo. Add Shift to redo']];
    showDialog('Shortcuts', [h('dl', {}, keys.flatMap(([k, t]) => [h('dt', {}, k), h('dd', {}, t)])),
      h('h3', {}, 'With a mouse or finger'),
      h('p', {}, 'Drag from a pin to another card to tie wool between them, or to a map to mark that spot. Double-click empty cork to add a note. Paste or drop a picture to pin it up. Select a card and drag its corner to resize it.'),
      h('div', { class: 'dlg-actions' }, h('button', { class: 'btn push', type: 'button', onclick: () => dialog.close() }, 'Close'))]);
  }

  /* ---- Page-level events ---- */

  document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
  $('addBtn').onclick = addDialog;
  $('nextBtn').onclick = toggleNext;
  $('undoBtn').onclick = doUndo;
  $('redoBtn').onclick = doRedo;
  $('boardsBtn').onclick = boardsDialog;
  $('status').onclick = boardsDialog;
  $('linkCancel').onclick = stopLink;
  $('search').oninput = (e) => { query = e.target.value; renderView(); };
  $('imageFile').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; const { card, as } = e.target.dataset; if (f) { if (card) attachImage(f, card); else addPicture(f, as); } };
  $('backupFile').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) restore(f); };
  narrow.addEventListener('change', () => { if (board) render(); });

  const typing = (el) => el && el.matches && el.matches('input, textarea, select');
  document.addEventListener('paste', (e) => {
    const f = [...(e.clipboardData ? e.clipboardData.files : [])].find((x) => x.type.startsWith('image/'));
    if (f && !dialog.open) { e.preventDefault(); attachImage(f, selected); }
  });
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', async (e) => {
    e.preventDefault();
    for (const f of [...e.dataTransfer.files]) {
      if (f.type.startsWith('image/')) await attachImage(f, null);
      else if (/\.json$/i.test(f.name)) return restore(f);
    }
  });
  document.addEventListener('keydown', (e) => {
    if (dialog.open) return;
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (mod && k === 'z' && !typing(e.target)) { e.preventDefault(); return e.shiftKey ? doRedo() : doUndo(); }
    if (mod && k === 'y' && !typing(e.target)) { e.preventDefault(); return doRedo(); }
    if (e.key === 'Escape') { if (linking) stopLink(); else if (selected) closeEditor(); else if (showNext) toggleNext(); else if (e.target === $('search')) e.target.blur(); return; }
    if (mod || e.altKey || typing(e.target)) return;
    const own = e.target.closest && e.target.closest('[data-id]');
    const current = own ? own.dataset.id : selected;
    if (k === 'n') { e.preventDefault(); addCard('clue'); }
    else if (k === '/') { e.preventDefault(); $('search').focus(); }
    else if (k === '1' || k === '2' || k === '3') setView(['board', 'list', 'grid'][k - 1]);
    else if (k === 'l' && current) { e.preventDefault(); startLink(current); }
    else if ((k === 'delete' || k === 'backspace') && current) { e.preventDefault(); deleteCard(current); }
    else if (k === '?') helpDialog();
  });

  /* ---- Start ---- */

  (async function start() {
    try {
      const all = (await Store.boards()).sort((a, b) => b.updatedAt - a.updatedAt);
      board = all.find((b) => b.id === localStorage.getItem('puzzle-board.current')) || all[0];
      if (!board) { board = L.newBoard('My first board'); await Store.saveBoard(board); }
      board = L.upgrade(board);
      const v = localStorage.getItem('puzzle-board.view');
      view = ['board', 'list', 'grid'].includes(v) ? v : narrow.matches ? 'list' : 'board';
      render();
      Store.sweepImages().catch(() => {});
    } catch (e) {
      document.body.replaceChildren(h('div', { class: 'list' }, h('h2', {}, 'This browser is not letting the board save'),
        h('p', {}, 'Puzzle board needs browser storage, which is switched off or blocked here. A private window is the usual cause. Open this page in a normal window.')));
    }
  })();
})();
