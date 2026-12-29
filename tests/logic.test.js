// Run: node --test puzzle-board/tests/logic.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../app/logic.js');

function board(...cards) {
  const b = L.newBoard('t');
  b.cards = cards;
  return b;
}
const card = (type, text, f) => L.newCard(type, { text, ...f });
function sample() {
  const c = card('clue', 'c'), d = card('clue', 'd'), i = card('idea', 'i'), j = card('idea', 'j', { status: 'ruledout', outcome: 'no' });
  const b = board(c, d, i, j);
  L.setLink(b, c.id, i.id, 'supports');
  L.setLink(b, d.id, i.id, 'contradicts', 'a note');
  L.setLink(b, d.id, j.id, 'related');
  return b;
}
const rules = (b) => L.nextSteps(b).map((s) => s.rule);

test('an empty board asks for a first clue', () => {
  assert.deepEqual(rules(board()), ['start']);
});

test('links read clue to idea whichever way they were drawn, one per pair', () => {
  const c = card('clue', 'c'), i = card('idea', 'i'), b = board(c, i);
  L.setLink(b, i.id, c.id, 'supports');
  L.setLink(b, c.id, i.id, 'contradicts');
  assert.equal(b.links.length, 1);
  assert.equal(b.links[0].from, c.id);
  assert.equal(b.links[0].kind, 'contradicts');
  L.setLink(b, c.id, i.id, '');
  assert.equal(b.links.length, 0);
  assert.equal(L.setLink(b, c.id, c.id, 'related'), null);
});

test('a clue that bears on one front-runner is suggested for the other', () => {
  const c1 = card('clue', 'c1'), c2 = card('clue', 'c2'), a = card('idea', 'a'), z = card('idea', 'z');
  const b = board(c1, c2, a, z);
  L.setLink(b, c1.id, a.id, 'supports');
  L.setLink(b, c1.id, z.id, 'supports');
  L.setLink(b, c2.id, a.id, 'supports');
  const s = L.nextSteps(b).filter((x) => x.rule === 'separate');
  assert.equal(s.length, 1);
  assert.deepEqual([s[0].action.a, s[0].action.b], [c2.id, z.id]);
  // Marking it "related" counts as checked, so it stops being suggested.
  L.setLink(b, c2.id, z.id, 'related');
  assert.ok(!rules(b).includes('separate'));
});

test('ideas that every clue treats alike prompt a separating test', () => {
  const c = card('clue', 'c'), a = card('idea', 'a'), z = card('idea', 'z'), b = board(c, a, z);
  L.setLink(b, c.id, a.id, 'supports');
  L.setLink(b, c.id, z.id, 'supports');
  assert.equal(L.nextSteps(b).find((s) => s.rule === 'separate').action.cardType, 'test');
});

test('unfinished tests are not evidence; finished ones are', () => {
  const t = card('test', 't'), i = card('idea', 'i'), b = board(t, i);
  L.setLink(b, t.id, i.id, 'supports');
  assert.equal(L.weigh(b).get(i.id).supports.length, 0);
  assert.deepEqual(rules(b), ['test', 'untested']);
  t.status = 'done';
  assert.equal(L.weigh(b).get(i.id).supports.length, 1);
});

test('contradicted, single and all-ruled-out ideas each get their prompt', () => {
  const c = card('clue', 'c'), d = card('clue', 'd'), i = card('idea', 'i'), b = board(c, d, i);
  L.setLink(b, c.id, i.id, 'contradicts');
  assert.deepEqual(rules(b), ['ruleout', 'rival', 'loose']);
  i.status = 'ruledout';
  assert.deepEqual(rules(b), ['idea']);
});

test('a solved board lists only what the answer does not explain', () => {
  const c = card('clue', 'c'), i = card('idea', 'i', { status: 'solved' }), q = card('question', 'q');
  const b = board(c, i, q);
  assert.deepEqual(rules(b), []);
  L.setLink(b, c.id, i.id, 'contradicts');
  assert.deepEqual(rules(b), ['unexplained']);
});

test('removing a card removes its links', () => {
  const b = sample();
  L.removeCard(b, b.links[0].from);
  const ids = new Set(b.cards.map((c) => c.id));
  assert.ok(b.links.every((l) => ids.has(l.from) && ids.has(l.to)));
});

test('backup round trip keeps the board and images', () => {
  const b = sample();
  b.cards[0].imageId = 'img1';
  const images = { img1: 'data:image/png;base64,AAAA' };
  const r = L.readBackup(L.packBackup([b], images));
  assert.ok(r.boards[0].backedUpAt > 0);
  assert.deepEqual({ ...r.boards[0], backedUpAt: 0 }, b);
  assert.deepEqual(r.images, images);
  assert.equal(r.missing, 0);
});

test('restore rejects foreign files and drops bad content', () => {
  assert.throws(() => L.readBackup('nope'), /not a puzzle board/);
  assert.throws(() => L.readBackup('{"a":1}'), /not a puzzle board/);
  assert.throws(() => L.readBackup(JSON.stringify({ format: 'puzzle-board', version: 99, boards: [{}] })), /newer/);
  const b = sample();
  b.cards[0].imageId = 'evil';
  b.cards[1].x = 'far';
  b.cards.push({ id: 'zz', type: 'script' });
  b.links.push({ id: 'l', from: 'gone', to: b.cards[0].id, kind: 'supports' });
  const r = L.readBackup(L.packBackup([b], { evil: 'data:image/svg+xml;base64,AAAA' }));
  assert.equal(r.missing, 1);
  assert.equal(r.boards[0].cards.length, 4);
  assert.equal(r.boards[0].cards[1].x, 0);
  assert.equal(r.boards[0].links.length, 3);
});

test('new cards never land on existing ones', () => {
  const b = L.newBoard('t');
  for (let i = 0; i < 80; i++) b.cards.push(L.newCard(L.TYPES[i % 4], L.freeSpot(b, 0, 0)));
  const clash = () => b.cards.some((a, i) => b.cards.some((c, j) => j > i && Math.abs(a.x - c.x) < 220 && Math.abs(a.y - c.y) < 150));
  assert.ok(!clash());
});

test('search needs every word and reads tags', () => {
  const c = card('clue', 'Red door', { tags: ['house'] });
  assert.ok(L.matches(c, 'door #house'));
  assert.ok(!L.matches(c, 'door blue'));
});

test('board pieces never count as evidence, and strings to them do not place a clue', () => {
  const c = card('clue', 'c'), d = card('clue', 'd'), i = card('idea', 'i'), p = card('pin', ''), m = card('picture', '');
  const b = board(c, d, i, p, m);
  L.setLink(b, c.id, p.id, 'related');
  L.setLink(b, i.id, m.id, 'supports');
  assert.equal(L.weigh(b).get(i.id).supports.length, 0);
  assert.equal(rules(b).filter((r) => r === 'loose').length, 2);
  assert.deepEqual(rules(board(p, m)), ['start']);
});

test('appearance survives a backup and bad values are dropped; version 1 files still open', () => {
  const b = L.newBoard('t');
  b.cards.push(card('picture', 'map', { w: 900, z: -2, tilt: 0 }), card('label', 'x', { color: 'pink', tilt: -7 }));
  const l = L.setLink(b, b.cards[0].id, b.cards[1].id, 'related');
  l.color = 'teal';
  const r = L.readBackup(L.packBackup([b], {})).boards[0];
  assert.deepEqual({ ...r, backedUpAt: 0 }, b);
  Object.assign(b.cards[1], { color: 'url(x)', w: -4, tilt: 900 });
  const x = L.readBackup(L.packBackup([b], {})).boards[0].cards[1];
  assert.deepEqual([x.color, x.w, x.tilt], ['', 0, 45]);
  const old = { id: 'a', name: 'old', cards: [{ id: 'c', type: 'clue', text: 'hi' }], links: [] };
  assert.equal(L.readBackup(JSON.stringify({ format: 'puzzle-board', version: 1, boards: [old] })).boards[0].cards[0].text, 'hi');
});
