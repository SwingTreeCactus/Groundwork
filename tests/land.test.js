// The garden as a little world (js/land.js): grouping into districts, lots, placement and the land.
const assert = require('assert');
global.RV = {};
const L = require('../js/land.js');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('  ok  ' + name); };
const P = (id, area, m, street) => ({ id, area, m, street: street || '' });
t('street names drop the number and the direction', () => {
  assert.strictEqual(L.streetName('1418 N Oak St, Stockton, CA'), 'Oak St');
  assert.strictEqual(L.streetName('22B West Pershing Ave'), 'Pershing Ave');
  assert.strictEqual(L.streetName(''), '');
});
t('districts: by area; without one, by who lives near; nowhere at all: Home', () => {
  const ds = L.districtsOf([
    P('a', 'Oak Park', [0, 0]), P('b', 'oak park', [50, 0]), P('c', '', [3000, 0], 'Elm St'), P('d', '', [3200, 100], 'Elm St'),
    P('e', '', [3100, 50], 'Ash Ave'), P('f', '', [-4000, 0], 'Pine Rd'), P('g', '', null, ''),
  ]);
  const by = Object.fromEntries(ds.map((d) => [d.name, d.ps.map((p) => p.id).sort().join('')]));
  assert.strictEqual(by['Oak Park'], 'ab');
  assert.strictEqual(by['Elm St'], 'cde', 'neighbours grouped and named after their most common street');
  assert.strictEqual(by['Pine Rd'], 'f');
  assert.strictEqual(by['Home'], 'g');
  assert.strictEqual(ds[0].ps.length, 3, 'biggest first');
});
t('no areas at all still makes districts', () => {
  const ds = L.districtsOf([P('a', '', [0, 0], 'Oak St'), P('b', '', [100, 0], 'Oak St'), P('c', '', [5000, 0], 'Main St')]);
  assert.deepStrictEqual(ds.map((d) => d.name), ['Oak St', 'Main St']);
});
t('lots keep the rough order: north rows first, west to east in a row', () => {
  const d = { ps: [P('s', '', [0, 300]), P('n2', '', [200, 0]), P('n1', '', [0, 10]), P('s2', '', [-50, 310])] };
  d.ps.sort((a, b) => a.m[1] - b.m[1]);
  const lots = L.lotsOf(d);
  const at = (id) => lots.cells.find((c) => c.p.id === id);
  assert(at('n1').gy <= at('s').gy && at('n1').gx < at('n2').gx);
});
t('district lots never overlap, sit in their real direction, and the land is one piece', () => {
  const ds = L.districtsOf([
    ...Array.from({ length: 9 }, (_, i) => P('o' + i, 'Oak Park', [i * 20, 0])),
    ...Array.from({ length: 4 }, (_, i) => P('e' + i, 'East', [3000 + i * 20, 0])),
    ...Array.from({ length: 3 }, (_, i) => P('n' + i, 'North', [0, -3000 - i * 20])),
  ]);
  const pl = L.place(ds);
  for (let i = 0; i < pl.length; i++) for (let j = i + 1; j < pl.length; j++) {
    const a = pl[i], b = pl[j]; // the lots (inside the lawn ring) never overlap; rings may share a row
    assert(!(a.x + 1 < b.x + b.w - 1 && b.x + 1 < a.x + a.w - 1 && a.y + 1 < b.y + b.h - 1 && b.y + 1 < a.y + a.h - 1), 'lots overlap');
  }
  const mid = (q) => [q.x + q.w / 2, q.y + q.h / 2];
  const o = mid(pl.find((q) => q.d.name === 'Oak Park')), e = mid(pl.find((q) => q.d.name === 'East')), nn = mid(pl.find((q) => q.d.name === 'North'));
  assert(e[0] > o[0], 'East is east'); assert(nn[1] < o[1], 'North is north');
  const cells = L.landOf(pl);
  assert.strictEqual(Array.from(cells.values()).filter((v) => v.p).length, 16, 'a lot for everyone');
  // connected
  const keys = new Set(cells.keys()), seen = new Set(), st = [keys.values().next().value];
  while (st.length) { const k = st.pop(); if (seen.has(k)) continue; seen.add(k); const [x, y] = k.split(',').map(Number); [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => { const q = (x + dx) + ',' + (y + dy); if (keys.has(q)) st.push(q); }); }
  assert.strictEqual(seen.size, keys.size, 'one connected land');
});
t('turning keeps every cell and its neighbours, and picks a taller shape for a tall screen', () => {
  const cells = new Map(); for (let x = 0; x < 12; x++) for (let y = 0; y < 2; y++) cells.set(x + ',' + y, { t: 'lot', id: x + '-' + y });
  const tall = L.turnToFit(cells, 390, 600), wide = L.turnToFit(cells, 1200, 200);
  assert.strictEqual(tall.size, cells.size); assert.strictEqual(wide.size, cells.size);
  const span = (m) => { let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity; m.forEach((v, k) => { const [x, y] = k.split(',').map(Number); a = Math.min(a, x - y); b = Math.max(b, x - y); c = Math.min(c, x + y); d = Math.max(d, x + y); }); return [(b - a) * 2, d - c]; };
  const [tw, th] = span(tall), [ww, wh] = span(wide);
  assert(th / tw >= wh / ww, 'the tall screen gets the taller turn');
  // neighbours stay neighbours
  const pos = new Map(); tall.forEach((v, k) => pos.set(v.id, k.split(',').map(Number)));
  const a = pos.get('0-0'), b = pos.get('1-0'); assert.strictEqual(Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]), 1);
});
t('north is straight up on screen, east straight right', () => {
  const scr = (g) => [g[0] - g[1], g[0] + g[1]]; // screen across, down
  const e = scr(L.gridOf([100, 0])), nn = scr(L.gridOf([0, -100]));
  assert(e[0] > 0 && Math.abs(e[1]) < 1e-9, 'east is right');
  assert(nn[1] < 0 && Math.abs(nn[0]) < 1e-9, 'north is up');
});
console.log(n + ' passed');
