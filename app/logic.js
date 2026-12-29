/* Pure board logic: no DOM, no storage. Shared by the page and tests/logic.test.js. */
(function (root) {
  'use strict';

  const TYPES = ['clue', 'idea', 'question', 'test'];
  // Pieces that dress the board. They can hold strings but never count as evidence.
  const DECOR = ['label', 'picture', 'frame', 'pin'];
  const TYPE_LABEL = {
    clue: 'Clue', idea: 'Idea', question: 'Question', test: 'Test',
    label: 'Label', picture: 'Picture', frame: 'Frame', pin: 'Pin',
  };
  const KINDS = ['supports', 'contradicts', 'related'];
  const MARK = { supports: '✓', contradicts: '✕', related: '' }; // tag hung on the string
  const STAMP = { solved: 'SOLVED', answered: 'ANSWERED', done: 'DONE' };
  // First status in each list is the default.
  const STATUSES = {
    clue: [],
    idea: [['open', 'Open'], ['ruledout', 'Ruled out'], ['solved', 'Solved']],
    question: [['open', 'Open'], ['answered', 'Answered']],
    test: [['todo', 'To do'], ['done', 'Done']],
    label: [], picture: [], frame: [], pin: [],
  };
  const OUTCOME_LABEL = {
    ruledout: 'Why is it ruled out?',
    solved: 'What settled it?',
    answered: 'What is the answer?',
    done: 'What happened?',
  };
  const FORMAT = 'puzzle-board';
  const VERSION = 2;

  function uid() {
    const b = new Uint8Array(12);
    root.crypto.getRandomValues(b);
    return Array.from(b, (n) => n.toString(16).padStart(2, '0')).join('');
  }

  const defaultStatus = (type) => (STATUSES[type][0] ? STATUSES[type][0][0] : '');

  function newCard(type, fields) {
    return Object.assign({
      id: uid(), type, text: '', notes: '', source: '', date: '', tags: [],
      imageId: '', status: defaultStatus(type), outcome: '', x: 0, y: 0,
      // Appearance. Empty, zero or null means automatic.
      color: '', w: 0, h: 0, ratio: 0, tilt: null, z: 0,
    }, fields);
  }

  function newBoard(name, question) {
    const now = Date.now();
    return {
      id: uid(), name: name || 'Untitled board', question: question || '',
      createdAt: now, updatedAt: now, backedUpAt: 0, cards: [], links: [], view: null,
    };
  }

  // Fills in fields added since a board was saved.
  function upgrade(b) {
    delete b.style;
    b.cards = b.cards.map((c) => Object.assign(newCard(c.type, {}), c));
    for (const l of b.links) l.color = l.color || '';
    return b;
  }

  const cardName = (c) => (c.text.trim() || (c.imageId || c.type === 'picture' ? 'Picture' : 'Untitled ' + TYPE_LABEL[c.type].toLowerCase()));

  // Something established: a clue, a finished test or an answered question.
  const isEvidence = (c) =>
    c.type === 'clue' || (c.type === 'test' && c.status === 'done') ||
    (c.type === 'question' && c.status === 'answered');

  function linkBetween(board, a, b) {
    return board.links.find((l) => (l.from === a && l.to === b) || (l.from === b && l.to === a));
  }

  // "Clue supports idea" reads the same way whichever end was dragged first.
  function orient(a, b) {
    const rank = { clue: 0, test: 1, question: 2, idea: 3 };
    return (rank[a.type] ?? -1) > (rank[b.type] ?? -1) ? [b, a] : [a, b];
  }

  function setLink(board, idA, idB, kind, note) {
    if (idA === idB) return null;
    const a = board.cards.find((c) => c.id === idA);
    const b = board.cards.find((c) => c.id === idB);
    if (!a || !b) return null;
    const existing = linkBetween(board, idA, idB);
    if (!kind) {
      board.links = board.links.filter((l) => l !== existing);
      return null;
    }
    if (existing) {
      existing.kind = kind;
      if (note !== undefined) existing.note = note;
      return existing;
    }
    const [from, to] = orient(a, b);
    const link = { id: uid(), from: from.id, to: to.id, kind, note: note || '', color: '' };
    board.links.push(link);
    return link;
  }

  function removeCard(board, id) {
    board.cards = board.cards.filter((c) => c.id !== id);
    board.links = board.links.filter((l) => l.from !== id && l.to !== id);
  }

  // Map of ideaId -> { supports: [], contradicts: [], related: [] } holding evidence cards.
  function weigh(board) {
    const byId = new Map(board.cards.map((c) => [c.id, c]));
    const out = new Map();
    for (const c of board.cards) {
      if (c.type === 'idea') out.set(c.id, { supports: [], contradicts: [], related: [] });
    }
    for (const l of board.links) {
      for (const [ideaId, otherId] of [[l.to, l.from], [l.from, l.to]]) {
        const other = byId.get(otherId);
        if (out.has(ideaId) && other && isEvidence(other)) out.get(ideaId)[l.kind].push(other);
      }
    }
    return out;
  }

  // What to do next. Plain rules, each with its reason. No scores, no probabilities.
  function nextSteps(board) {
    const steps = [];
    const q = (c) => '“' + cardName(c) + '”';
    const of = (type) => board.cards.filter((c) => c.type === type);
    const ideas = of('idea');
    const open = ideas.filter((c) => c.status === 'open');
    const solved = ideas.filter((c) => c.status === 'solved');
    const evidence = board.cards.filter(isEvidence);
    const weights = weigh(board);
    const add = (rule, title, why, action) => steps.push({ rule, title, why, action });
    const openCard = (c, label) => ({ type: 'open', card: c.id, label: label || 'Open' });

    if (solved.length) {
      for (const idea of solved) {
        for (const e of weights.get(idea.id).contradicts) {
          add('unexplained', 'Explain ' + q(e),
            'It contradicts ' + q(idea) + ', which you marked solved.', openCard(e));
        }
      }
      return steps;
    }

    if (!board.cards.some((c) => TYPES.includes(c.type))) {
      add('start', 'Add the first thing you know',
        'Start with one plain fact. Guesses can come after.', { type: 'add', cardType: 'clue', label: 'Add a clue' });
      return steps;
    }

    for (const t of of('test').filter((c) => c.status === 'todo')) {
      const target = board.links
        .filter((l) => l.from === t.id || l.to === t.id)
        .map((l) => board.cards.find((c) => c.id === (l.from === t.id ? l.to : l.from)))
        .find((c) => c && c.type === 'idea');
      add('test', 'Do ' + q(t),
        target ? 'It checks ' + q(target) + '.' : 'You planned this and have not done it yet.', openCard(t));
    }

    // Fewest contradictions first, then most support.
    const leading = open
      .filter((i) => weights.get(i.id).supports.length + weights.get(i.id).contradicts.length)
      .sort((a, b) =>
        weights.get(a.id).contradicts.length - weights.get(b.id).contradicts.length ||
        weights.get(b.id).supports.length - weights.get(a.id).supports.length);
    if (leading.length >= 2) {
      const [a, b] = leading;
      const kind = (e, i) => { const l = linkBetween(board, e.id, i.id); return l ? l.kind : ''; };
      const separates = evidence.some((e) => {
        const ka = kind(e, a), kb = kind(e, b);
        return ka && kb && ka !== kb;
      });
      const candidates = [];
      for (const e of evidence) {
        const ka = kind(e, a), kb = kind(e, b);
        if (ka && ka !== 'related' && !kb) candidates.push([e, b, ka, a]);
        else if (kb && kb !== 'related' && !ka) candidates.push([e, a, kb, b]);
      }
      for (const [e, idea, k, other] of candidates.slice(0, 3)) {
        add('separate', 'Check ' + q(e) + ' against ' + q(idea),
          'It ' + k + ' ' + q(other) + '. If it says something different here, it tells your two front-runners apart.',
          { type: 'check', a: e.id, b: idea.id, label: 'Check it' });
      }
      if (!separates && !candidates.length) {
        add('separate', 'Find something that separates ' + q(a) + ' and ' + q(b),
          'Everything so far treats them the same way.', { type: 'add', cardType: 'test', label: 'Plan a test' });
      }
    }

    for (const i of open) {
      const w = weights.get(i.id);
      if (!w.supports.length && !w.contradicts.length) {
        add('untested', 'Test ' + q(i), 'Nothing on the board supports or contradicts it yet.', openCard(i));
      } else if (w.contradicts.length && !w.supports.length) {
        add('ruleout', 'Rule out ' + q(i) + '?',
          'Contradicted by ' + w.contradicts.length + ', supported by nothing.', openCard(i, 'Decide'));
      }
    }

    for (const c of of('question').filter((c) => c.status === 'open')) {
      add('question', 'Answer ' + q(c), 'This question is still open.', openCard(c));
    }

    if (evidence.length && !open.length) {
      add('idea', ideas.length ? 'Think of another idea' : 'Write down a first idea',
        ideas.length ? 'Every idea so far is ruled out.' : 'You have clues but nothing that explains them yet.',
        { type: 'add', cardType: 'idea', label: 'Add an idea' });
    } else if (open.length === 1 && evidence.length >= 2) {
      add('rival', 'Name a rival to ' + q(open[0]),
        'With only one idea, every clue can seem to fit it.', { type: 'add', cardType: 'idea', label: 'Add an idea' });
    }

    if (open.length) {
      const thinking = new Set(board.cards.filter((c) => TYPES.includes(c.type)).map((c) => c.id));
      const linked = new Set(board.links.filter((l) => thinking.has(l.from) && thinking.has(l.to)).flatMap((l) => [l.from, l.to]));
      const loose = evidence.filter((e) => !linked.has(e.id));
      for (const e of loose.slice(0, 3)) {
        add('loose', 'Place ' + q(e), 'It is not linked to anything yet.', openCard(e));
      }
      if (loose.length > 3) {
        add('loose', 'Place ' + (loose.length - 3) + ' more loose ' + (loose.length === 4 ? 'card' : 'cards'),
          'The grid shows every gap at once.', { type: 'view', view: 'grid', label: 'Open grid' });
      }
    }
    return steps;
  }

  function matches(card, query) {
    const words = (query || '').toLowerCase().split(/\s+/).filter(Boolean);
    const hay = [card.text, card.notes, card.source, card.outcome, card.tags.map((t) => '#' + t).join(' ')]
      .join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  }

  const parseTags = (s) =>
    [...new Set(s.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean))];

  // Nearest free slot to a point, so new cards never land on top of others.
  function freeSpot(board, cx, cy) {
    const W = 250, H = 190;
    const taken = (x, y) => board.cards.some((c) => c.type !== 'frame' && !(c.z < 0) && Math.abs(c.x - x) < W - 10 && Math.abs(c.y - y) < H - 10);
    // Within each ring try right and below first, so cards read in the order they were added.
    for (let r = 0; r < 60; r++) {
      const span = [0];
      for (let n = 1; n <= r; n++) span.push(n, -n);
      for (const j of span) {
        for (const i of span) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
          const x = Math.round(cx + i * W), y = Math.round(cy + j * H);
          if (!taken(x, y)) return { x, y };
        }
      }
    }
    return { x: Math.round(cx), y: Math.round(cy) };
  }

  /* ---- Backup files ---- */

  const IMAGE_URL = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max || 100000) : '');
  const num = (v) => (Number.isFinite(v) ? Math.max(-1e6, Math.min(1e6, v)) : 0);
  const validId = (v) => typeof v === 'string' && /^[\w-]{1,64}$/.test(v);

  // Rebuilds a board from untrusted JSON, keeping only known fields.
  function cleanBoard(raw) {
    if (!raw || typeof raw !== 'object' || !validId(raw.id) || !Array.isArray(raw.cards)) {
      throw new Error('This file does not contain a readable board.');
    }
    const b = newBoard(str(raw.name, 200), str(raw.question, 1000));
    b.id = raw.id;
    b.createdAt = num0(raw.createdAt) || b.createdAt;
    b.updatedAt = num0(raw.updatedAt) || b.updatedAt;
    b.backedUpAt = num0(raw.backedUpAt);
    const ids = new Set();
    for (const c of raw.cards) {
      if (!c || !validId(c.id) || ids.has(c.id) || !(TYPES.includes(c.type) || DECOR.includes(c.type))) continue;
      ids.add(c.id);
      const okStatus = STATUSES[c.type].some(([s]) => s === c.status);
      b.cards.push(newCard(c.type, {
        id: c.id, text: str(c.text), notes: str(c.notes), source: str(c.source),
        date: /^\d{4}-\d{2}-\d{2}$/.test(c.date) ? c.date : '',
        tags: Array.isArray(c.tags) ? c.tags.filter((t) => typeof t === 'string').slice(0, 100) : [],
        imageId: validId(c.imageId) ? c.imageId : '',
        status: okStatus ? c.status : defaultStatus(c.type),
        outcome: str(c.outcome), x: num(c.x), y: num(c.y),
        color: word(c.color),
        w: size(c.w), h: size(c.h), ratio: size(c.ratio), z: num(c.z),
        tilt: Number.isFinite(c.tilt) ? Math.max(-45, Math.min(45, c.tilt)) : null,
      }));
    }
    for (const l of Array.isArray(raw.links) ? raw.links : []) {
      if (!l || !validId(l.id) || !ids.has(l.from) || !ids.has(l.to) || l.from === l.to) continue;
      if (!KINDS.includes(l.kind) || linkBetween(b, l.from, l.to)) continue;
      b.links.push({ id: l.id, from: l.from, to: l.to, kind: l.kind, note: str(l.note), color: word(l.color) });
    }
    return b;
  }
  const word = (v) => (/^[a-z]{1,12}$/.test(v) ? v : '');
  const size = (v) => (Number.isFinite(v) && v > 0 ? Math.min(6000, v) : 0);
  const num0 = (v) => (Number.isFinite(v) && v > 0 ? v : 0);

  function packBackup(boards, images) {
    return JSON.stringify({ format: FORMAT, version: VERSION, exportedAt: Date.now(), boards, images });
  }

  function readBackup(text) {
    let data;
    try { data = JSON.parse(text); } catch (e) { throw new Error('This is not a puzzle board backup file.'); }
    if (!data || data.format !== FORMAT || !Array.isArray(data.boards) || !data.boards.length) {
      throw new Error('This is not a puzzle board backup file.');
    }
    if (data.version > VERSION) throw new Error('This backup was made by a newer version of the app.');
    const boards = data.boards.map(cleanBoard);
    for (const b of boards) b.backedUpAt = num0(data.exportedAt);
    const images = {};
    for (const [id, url] of Object.entries(data.images || {})) {
      if (validId(id) && typeof url === 'string' && IMAGE_URL.test(url)) images[id] = url;
    }
    let missing = 0;
    for (const b of boards) for (const c of b.cards) {
      if (c.imageId && !images[c.imageId]) { c.imageId = ''; missing++; }
    }
    return { boards, images, missing };
  }

  const api = {
    TYPES, DECOR, TYPE_LABEL, MARK, STAMP, KINDS, STATUSES, OUTCOME_LABEL, uid, defaultStatus, newCard, newBoard, upgrade, cardName,
    isEvidence, linkBetween, orient, setLink, removeCard, weigh, nextSteps, matches, parseTags, freeSpot,
    cleanBoard, packBackup, readBackup,
  };
  root.Logic = api;
  if (typeof module !== 'undefined') module.exports = api;
})(globalThis);
