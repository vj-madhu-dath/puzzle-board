/* An example "detective wall". Every name and place is invented, and the map and portraits are drawn here. */
(function () {
  'use strict';
  const blobOf = (c) => new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
  function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }

  function map() {
    const [c, x] = canvas(1400, 1500);
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    x.fillStyle = '#eae6da'; x.fillRect(0, 0, 1400, 1500);
    x.fillStyle = '#c9dfb6';
    for (const [a, b, w, h] of [[90, 120, 260, 190], [1010, 560, 200, 420], [180, 980, 210, 150], [960, 90, 260, 140]]) x.fillRect(a, b, w, h);
    const road = (w, color, pts) => { x.strokeStyle = color; x.lineWidth = w; x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.stroke(); };
    for (let i = 0; i < 34; i++) { road(3, '#ffffff', [[0, i * 46 + rnd() * 14], [1400, i * 46 + rnd() * 40 - 10]]); road(3, '#ffffff', [[i * 44 + rnd() * 14, 0], [i * 44 + rnd() * 60 - 30, 1500]]); }
    const river = () => { x.beginPath(); x.moveTo(640, -20); x.bezierCurveTo(480, 380, 860, 620, 700, 940); x.bezierCurveTo(610, 1130, 500, 1260, 560, 1520); };
    x.lineCap = 'round'; x.strokeStyle = '#8fb9da'; x.lineWidth = 170; river(); x.stroke(); x.strokeStyle = '#a9cbe5'; x.lineWidth = 150; river(); x.stroke();
    for (const pts of [[[0, 420], [500, 470], [900, 410], [1400, 520]], [[0, 1130], [420, 1060], [820, 1100], [1400, 1010]], [[330, 0], [390, 700], [300, 1500]], [[1130, 0], [1060, 640], [1190, 1500]]]) { road(13, '#d9a441', pts); road(8, '#f7d98c', pts); }
    x.fillStyle = '#54636b'; x.font = '600 30px sans-serif';
    for (const [t, a, b] of [['OLD HARBOUR', 120, 560], ['NORTHGATE', 900, 330], ['MILL PARK', 1030, 760], ['STATION QUARTER', 120, 1240], ['EASTBANK', 900, 1260]]) x.fillText(t, a, b);
    x.save(); x.translate(690, 560); x.rotate(1.2); x.fillStyle = '#4f7f9f'; x.font = 'italic 34px serif'; x.fillText('River Wend', 0, 0); x.restore();
    return blobOf(c);
  }
  function portrait(bg, skin, hair, coat, long) {
    const [c, x] = canvas(300, 360);
    x.fillStyle = bg; x.fillRect(0, 0, 300, 360);
    if (long) { x.fillStyle = hair; x.beginPath(); x.ellipse(150, 165, 88, 115, 0, 0, 7); x.fill(); }
    x.fillStyle = coat; x.beginPath(); x.ellipse(150, 372, 128, 115, 0, 0, 7); x.fill();
    x.fillStyle = skin; x.fillRect(124, 210, 52, 62); x.beginPath(); x.ellipse(150, 158, 60, 76, 0, 0, 7); x.fill();
    x.fillStyle = hair; x.beginPath(); x.ellipse(150, 104, 68, 44, 0, Math.PI, 7); x.fill();
    return blobOf(c);
  }

  window.exampleWall = async function (saveImage) {
    const L = window.Logic;
    const b = L.newBoard('Example: the missing violin', 'Who took the violin from the concert hall?');
    const keep = async (blob) => { const id = L.uid(); await saveImage(id, blob); return id; };
    const add = (type, text, x, y, more) => { const c = L.newCard(type, Object.assign({ text, x, y }, more)); b.cards.push(c); return c; };
    const tie = (p, q, color, kind, note) => { const l = L.setLink(b, p.id, q.id, kind || 'related', note); l.color = color; };

    add('picture', '', 420, 40, { imageId: await keep(await map()), ratio: 0.9333, w: 860, z: -3 });
    const faces = [
      await keep(await portrait('#6e7f86', '#e3b48f', '#3a241a', '#22303a', true)), await keep(await portrait('#8a7560', '#b77f58', '#191512', '#5a2430')),
      await keep(await portrait('#5d6b57', '#f0c9a8', '#a5622a', '#2f4a3a', true)), await keep(await portrait('#4c4a5e', '#8c5a3c', '#0f0d0d', '#c0b28e')),
    ];
    const mira = add('picture', 'Mira', 70, 110, { imageId: faces[0], ratio: 0.8333, w: 125 });
    const tomas = add('picture', 'Tomas', 215, 145, { imageId: faces[1], ratio: 0.8333, w: 115 });
    const ines = add('picture', 'Ines', 1420, 90, { imageId: faces[2], ratio: 0.8333, w: 130 });
    const guard = add('picture', 'Night guard', 1330, 330, { imageId: faces[3], ratio: 0.8333, w: 110 });

    add('frame', 'Old Harbour', 455, 210, { w: 270, h: 260, color: 'black', z: -1 });
    add('frame', 'Mill Park', 1010, 370, { w: 200, h: 290, color: 'yellow', z: -1 });
    add('frame', 'Station', 470, 650, { w: 230, h: 210, color: 'red', z: -1 });
    const pin = (text, x, y, color) => add('pin', text, x, y, { color, z: 1 });
    const hall = pin('Concert hall', 590, 330, 'red'), park = pin('Case found', 1095, 520, 'yellow');
    const station = pin('Locker 14', 575, 745, 'blue'), bridge = pin('Bridge', 852, 395, 'green');

    add('label', 'MIRA DAY 1', 350, 70, { color: 'yellow', w: 105 });
    add('label', 'INES DAY 2', 1290, 60, { color: 'yellow', w: 105 });
    add('label', 'Motive?', 80, 20, { color: 'green', w: 115 });
    add('label', '?', 500, 80, { color: 'pink', w: 72 });
    add('label', '?', 1235, 250, { color: 'pink', w: 72 });

    const c1 = add('clue', 'Violin last seen at 9:40 pm, stage door unlocked', 700, 110, { w: 185 });
    const c2 = add('clue', 'Mira says she took the tram home at 9:15', 250, 330, { w: 175 });
    const c3 = add('clue', 'Tram line closed from 9 pm that night', 745, 560, { w: 170 });
    const c4 = add('clue', 'Empty case found in Mill Park at dawn', 1230, 560, { w: 175 });
    const c5 = add('clue', 'Guard logged no visitors after 9', 1290, 720, { w: 175 });
    const c6 = add('clue', 'Station camera shows a tall figure with a long bag', 215, 640, { w: 185 });
    const i1 = add('idea', 'Mira took it herself for the insurance', 60, 480, { w: 160, color: 'orange' });
    const i2 = add('idea', 'Tomas hid it at the station', 90, 830, { w: 155, color: 'red' });
    const i3 = add('idea', 'Ines bribed the guard', 1470, 480, { w: 145, color: 'green' });
    add('question', 'Who had a key to the stage door?', 940, 170, { w: 145 });
    const t1 = add('test', 'Ask the station for the locker records', 380, 900, { w: 160 });
    add('clue', 'Hall staff rota', 1420, 860, { w: 190, notes: 'Fri: Ines, late shift\nSat: Tomas, early\nSat: guard, night\nSun: closed' });
    add('label', 'Do not trust', 1500, 330, { color: 'purple', w: 120 });

    tie(c1, hall, 'red'); tie(mira, hall, 'red'); tie(tomas, station, 'blue'); tie(ines, park, 'green'); tie(guard, hall, 'green');
    tie(c4, park, 'yellow'); tie(c6, station, 'blue'); tie(c3, bridge, 'white'); tie(hall, bridge, 'white'); tie(bridge, park, 'white');
    tie(mira, i1, 'yellow'); tie(tomas, i2, 'yellow'); tie(ines, i3, 'yellow'); tie(station, park, 'red'); tie(ines, guard, 'green');
    tie(c2, i1, 'red', 'contradicts'); tie(c3, i1, 'green', 'supports', 'Her tram story cannot be true');
    tie(c6, i2, 'green', 'supports'); tie(c5, i3, 'green', 'supports', 'No entries, though someone got in'); tie(t1, i2, 'green');
    return b;
  };
})();
