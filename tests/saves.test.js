/* A damaged save must never make the board stop responding.

   The browser keeps the game under one storage key as JSON text. Any valid
   JSON used to be accepted, so a stored `true`, `7` or `"oops"` made the first
   pick throw and nothing happened on screen.

   Two kinds of check here. The first runs the app's own saved() and save()
   functions, lifted out of dist/app.js, against a stand-in for the browser's
   storage: pick, save, reload. The second checks F.readSave on its own. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const F = require('../dist/funding.js');
const data = require('../dist/rounds.json');

const KEY = 'signal-' + data.version;
const source = fs.readFileSync(path.join(__dirname, '..', 'dist', 'app.js'), 'utf8');
// One whole top-level function from app.js, by name.
function lift(name) {
  const found = source.match(new RegExp('^function ' + name + '\\(\\)\\{\\n[\\s\\S]*?\\n\\}$', 'm'));
  assert.ok(found, 'app.js still has a function ' + name + '()');
  return found[0];
}
// A page load: the two functions, the variables they read, and a storage that
// lives in `store` so it can outlast the "page".
function page(store, index = 0) {
  const board = data.rounds[index];
  const world = vm.createContext({
    F, data, index, board, chosen: [], locked: false, fund: F.blank(), JSON, Number, Object, Array,
    localStorage: {getItem: k => k in store ? store[k] : null, setItem: (k, v) => { store[k] = String(v); }},
  });
  vm.runInContext("'use strict';\n" + lift('saved') + '\n' + lift('save') +
    // What switchRound() does on load, and what a click on a plus button does.
    '\nfunction load(){({chosen,locked,funding:fund}=F.restore(saved()[index],board))}' +
    '\nfunction pick(id){chosen.push(id);save()}', world);
  vm.runInContext('load()', world);
  return {pick: id => vm.runInContext('pick(' + JSON.stringify(id) + ')', world), chosen: () => [...vm.runInContext('chosen', world)],
    last: () => vm.runInContext('saved().last', world)};
}
const first = data.rounds[0].sites[0].id, second = data.rounds[0].sites[1].id;
const BAD_ROOTS = ['true', 'false', '7', '"oops"', 'null', '[]', '[1,2]', '{nope', '', '{}', '-0', '1e999', '"{}"'];

test('pick, save, reload: a bad save of any shape is replaced and the pick is kept', () => {
  for (const raw of BAD_ROOTS) {
    const store = {[KEY]: raw};
    const a = page(store);
    assert.deepEqual(a.chosen(), [], JSON.stringify(raw) + ' loads as an empty board');
    assert.doesNotThrow(() => a.pick(first), 'first pick after ' + JSON.stringify(raw));
    assert.deepEqual(a.chosen(), [first]);
    // What was written is a plain object again, with this board and nothing odd.
    const written = JSON.parse(store[KEY]);
    assert.ok(written && typeof written === 'object' && !Array.isArray(written), 'stored ' + store[KEY]);
    assert.deepEqual(Object.keys(written).sort(), ['0', 'last']);
    assert.equal(written.last, 0);
    // Reload: a new page over the same storage.
    const b = page(store);
    assert.deepEqual(b.chosen(), [first], 'the pick survives a reload after ' + JSON.stringify(raw));
    assert.equal(b.last(), 0);
    b.pick(second);
    assert.deepEqual(page(store).chosen(), [first, second]);
  }
});

test('no save at all, and storage that refuses to answer, both start clean', () => {
  const a = page({});
  a.pick(first);
  assert.deepEqual(a.chosen(), [first]);
  const world = vm.createContext({F, data, index: 0, JSON, localStorage: {getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); }}});
  vm.runInContext("'use strict';\n" + lift('saved'), world);
  assert.deepEqual({...vm.runInContext('saved()', world)}, {});
});

test('a partly bad save keeps its good boards and drops the rest', () => {
  const good = n => ({chosen: data.rounds[n].sites.slice(0, 5).map(s => s.id), locked: true, name: data.rounds[n].name});
  const store = {[KEY]: JSON.stringify({0: 'junk', 1: good(1), 2: 7, 3: null, 4: [good(4)], 5: {chosen: 'x', locked: true}, 9: good(1), last: 1, extra: {a: 1}})};
  // Board 2 (index 1) is intact.
  const b = page(store, 1);
  assert.deepEqual(b.chosen(), good(1).chosen);
  assert.equal(b.last(), 1);
  // Board 1 (index 0) was junk: it opens empty, takes a pick, and board 2 is still there afterwards.
  const a = page(store, 0);
  assert.deepEqual(a.chosen(), []);
  a.pick(first);
  const written = JSON.parse(store[KEY]);
  assert.deepEqual(Object.keys(written).sort(), ['0', '1', 'last']);
  assert.deepEqual(written[1], good(1));
  assert.deepEqual(page(store, 1).chosen(), good(1).chosen);
  assert.deepEqual(page(store, 0).chosen(), [first]);
});

test('F.readSave: only a plain object counts, and it never throws', () => {
  const rounds = data.rounds, entry = {chosen: [first], locked: false, name: rounds[0].name};
  for (const raw of [...BAD_ROOTS, null, undefined, 'undefined', 'NaN', '{"last":0}'.slice(0, 5)])
    assert.deepEqual(F.readSave(raw, rounds), {}, JSON.stringify(raw));
  assert.deepEqual(F.readSave(JSON.stringify({0: entry, last: 0}), rounds), {0: entry, last: 0});
  // The old shape, from before entries carried a board name, still loads.
  assert.deepEqual(F.readSave(JSON.stringify({2: {chosen: [], locked: false}}), rounds), {2: {chosen: [], locked: false}});
  // `last` must be a round that exists.
  for (const last of [-1, 6, 1.5, '0', null, true, [0], {}])
    assert.equal('last' in F.readSave(JSON.stringify({0: entry, last}), rounds), false, JSON.stringify(last));
  // An entry must be a plain object with a list of picks. What is inside the list is F.restore's job.
  for (const bad of [true, 7, 'x', null, [entry], {}, {chosen: 'x'}, {chosen: null, locked: true}, {locked: true}])
    assert.deepEqual(F.readSave(JSON.stringify({0: bad, 1: entry}), rounds), {1: entry}, JSON.stringify(bad));
  // A key named like a built-in cannot change how objects behave afterwards.
  const out = F.readSave('{"__proto__":{"polluted":true},"constructor":7,"0":' + JSON.stringify(entry) + '}', rounds);
  assert.deepEqual(Object.keys(out), ['0']);
  assert.equal({}.polluted, undefined);
  assert.equal(out.polluted, undefined);
});

test('F.readSave output is always safe to hand to F.restore', () => {
  const rounds = data.rounds;
  const junk = [true, 7, 'x', null, [], {}, {chosen: [1, 2, {}, first, first]}, {chosen: [first], locked: 'yes', funding: 'garbage'}];
  for (const a of junk) for (const b of junk) {
    const state = F.readSave(JSON.stringify({0: a, 1: b, last: a === true ? 0 : 'x'}), rounds);
    for (const n of [0, 1]) {
      const r = F.restore(state[n], rounds[n]);
      assert.ok(Array.isArray(r.chosen) && r.chosen.every(id => rounds[n].sites.some(s => s.id === id)));
      assert.equal(typeof r.locked, 'boolean');
    }
  }
});
