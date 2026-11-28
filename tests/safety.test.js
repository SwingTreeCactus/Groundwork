// node tests/safety.test.js — when the backup card is due (v2.63)
const assert = require('assert');
require('../js/safety.js');
const { nudgeDue } = globalThis.RV.safety;
let n = 0;
const test = (name, fn) => { fn(); n++; console.log('  ok  ' + name); };
const base = { n: 2, first: '2026-11-27', last: null, later: null, laterN: 0, today: '2026-11-28' };
const due = (o) => nudgeDue(Object.assign({}, base, o));

test('nothing with no contacts', () => { assert.equal(due({ n: 0, first: null }), false); });
test('no backup: from 5 contacts, or 3 days after the first', () => {
  assert.equal(due({}), false);
  assert.equal(due({ n: 5 }), true);
  assert.equal(due({ first: '2026-11-25' }), true);
  assert.equal(due({ first: '2026-11-26' }), false);
});
test('a recent backup hides it; one 14 days old brings it back', () => {
  assert.equal(due({ n: 30, last: '2026-11-20' }), false);
  assert.equal(due({ n: 1, last: '2026-11-14' }), true);
});
test('Not now waits a week the first time, then three weeks', () => {
  assert.equal(due({ n: 9, later: '2026-11-22', laterN: 1 }), false);
  assert.equal(due({ n: 9, later: '2026-11-21', laterN: 1 }), true);
  assert.equal(due({ n: 9, later: '2026-11-21', laterN: 2 }), false);
  assert.equal(due({ n: 9, later: '2026-11-07', laterN: 2 }), true);
});
test('across a month and year end', () => {
  assert.equal(due({ first: '2026-12-30', today: '2027-01-02' }), true);
});
console.log(n + ' passed');
