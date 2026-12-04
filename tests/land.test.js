// The garden map's geometry (js/land.js): the flat frame, the three-quarter view, and the uncovered land.
const assert = require('assert');
global.RV = {};
const L = require('../js/land.js');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('  ok  ' + name); };
t('metres from the origin: east is +x, south is +y', () => {
  const f = L.frame(37.97, -121.3);
  const e = L.toM(f, 37.97, -121.299), s = L.toM(f, 37.969, -121.3);
  assert(e[0] > 80 && e[0] < 95 && Math.abs(e[1]) < 1e-6);
  assert(s[1] > 105 && s[1] < 115 && Math.abs(s[0]) < 1e-6);
});
t('north points up and to the right; the view is half as tall as wide', () => {
  const n0 = L.isoOf(0, -100); assert(n0[0] > 0 && n0[1] < 0);
  const a = L.isoOf(100, 0), b = L.isoOf(0, 100); assert(Math.abs(a[1] - b[1]) < 1e-9 && Math.abs(a[0] + b[0]) < 1e-9);
  assert(Math.abs(Math.abs(a[0]) - 2 * Math.abs(a[1])) < 1e-9);
});
t('areas with shapes are land; contacts outside every shape get a clearing; inside ones do not', () => {
  const shapes = [{ area: 'Oak Park', pts: [[-121.301, 37.969], [-121.299, 37.969], [-121.299, 37.971], [-121.301, 37.971]] }];
  const r = L.regionsOf(shapes, [{ lat: 37.97, lng: -121.3, area: 'Oak Park' }, { lat: 37.98, lng: -121.3, area: '' }]);
  assert.strictEqual(r.regions.length, 2);
  assert(r.regions[0].shaped && r.regions[0].name === 'Oak Park');
  assert(!r.regions[1].shaped && r.regions[1].ring.length === 20);
  const c = L.toM(r.f, 37.98, -121.3); assert(L.inRing(c[0], c[1], r.regions[1].ring));
});
t('nothing placed: no land', () => { assert.strictEqual(L.regionsOf([], []), null); });
t('the seeded random numbers repeat', () => { const a = L.rng('x'), b = L.rng('x'); for (let i = 0; i < 5; i++) assert.strictEqual(a(), b()); });
console.log(n + ' passed');
