/* The "What happens after day 14?" replay screen, checked without a browser.

   dist/after.js turns the numbers in dist/weekthree.json plus a small state
   (which step, which day, original or moved, and what the Challenge allows)
   into the text and markup on screen. It is plain functions, so Node can check
   what a visitor is shown at every step. dist/afterview.js is the thin browser
   part: it is run here against a stand-in page to prove it wires up.

   What is promised about the saved game, and tested here:
     The replay never writes, removes or clears the save.
   What is NOT promised:
     That nothing is read. The game reads its save when it starts, and once
     more when the replay opens, to learn which boards the player has revealed.
     The two replay files themselves never touch browser storage at all.

   Nothing here can check how the screen LOOKS: layout, wrapping, the drawn
   chart and focus rings still need a real browser (tests/browser_smoke.py). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const A = require('../dist/after.js');
const F = require('../dist/funding.js');
const facts = require('../dist/weekthree.json');
const rounds = require('../dist/rounds.json');

const dist = name => fs.readFileSync(path.join(__dirname, '..', 'dist', name), 'utf8');
const clone = v => JSON.parse(JSON.stringify(v));
const words = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();       // the text a visitor reads
// The text a visitor reads plus what a screen reader is told (aria-label).
const told = html => words(html.replace(/<[^>]*?aria-label="([^"]*)"[^>]*>/g, ' $1 '));
const count = (text, re) => (text.match(re) || []).length;
const literal = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Is this figure in the text as a figure of its own, not the tail of a longer one?
const shows = (text, figure) => new RegExp('(^|[^\\d.,])' + literal(figure)).test(text);
const DAYS = [14, 15, 16, 17, 18, 19, 20, 21];

// What app.js hands over once the player has revealed week three on the
// example's own board, and what it hands over in other cases.
const OPEN = {version: facts.version, revealed: [facts.move.board]};
const OTHER = {version: facts.version, revealed: rounds.rounds.map(b => b.name).filter(n => n !== facts.move.board)};
const at = (stage, day = 14, moved = false, permit = null) => ({...A.start(permit), stage, day, moved});

// Every state the screen can be in. FORGED is one it should never be in: the
// named example "open" with no permission. It is drawn anyway, to prove that
// even then nothing real is shown.
const pairs = (stage, permit) => DAYS.flatMap(d => [at(stage, d, false, permit), at(stage, d, true, permit)]);
const NONE = [at(0), ...pairs(1, null)];
const FORGED = [...pairs(2, null), ...pairs(2, OTHER)];
const WITH = [at(0, 14, false, OPEN), ...pairs(1, OPEN), ...pairs(2, OPEN)];
const STATES = [...NONE, ...WITH];

// Anything that would give away week three for one board or one hotspot.
const flint = rounds.rounds[0].sites.find(s => s.name === 'Flint');
const flintWeek = flint.bytes.slice(14).map(b => (b / 1e9).toFixed(2));
const EXAMPLE_ONLY = [...flintWeek.map(g => g + ' GB'), '44.27', '272.38', '316.66', '$0.97', '$2.97', '$1.95', '$3.95', '$20.24', '$18.24', '98.50', '991.94'];
const REAL_NAMES = rounds.rounds.flatMap(b => b.sites.map(s => s.name));
// Every real hotspot's reported traffic on each day of week three, as the screen
// would print it. A day of "0.00 GB" is left out: the screen prints "+0.00 GB"
// for "no gain yet", which gives nothing away.
const REAL_DAYS = [...new Set(rounds.rounds.flatMap(b => b.sites.flatMap(s => s.bytes.slice(14).map(v => (v / 1e9).toFixed(2) + ' GB'))))].filter(g => g !== '0.00 GB');

// Nothing from any real hotspot is in this markup.
function nothingReal(html, where) {
  const text = told(html);
  assert.doesNotMatch(html, /Flint|Quartz/, 'a named hotspot in ' + where);
  for (const name of REAL_NAMES) assert.doesNotMatch(text, new RegExp('\\b' + literal(name) + '\\b'), name + ' in ' + where);
  for (const secret of EXAMPLE_ONLY) assert.ok(!shows(text, secret), secret + ' in ' + where);
  for (const day of REAL_DAYS) assert.ok(!shows(text, day), 'a real week-three day (' + day + ') in ' + where);
  // Flint's own week is looked for in the raw markup too, tags and attributes included.
  for (const g of flintWeek) assert.ok(!shows(html, g + ' GB'), 'Flint, ' + g + ' GB, in the markup of ' + where);
  for (const bytes of flint.bytes.slice(14)) assert.ok(!html.includes(String(bytes)), 'Flint, ' + bytes + ' bytes, in the markup of ' + where);
  assert.doesNotMatch(html, /GB: reported/, 'made-up traffic must never be tagged as reported, ' + where);
}

// ---------------------------------------------------------------- steps

test('the replay opens on a notice, and each later step needs its own click', () => {
  const s0 = A.start();
  assert.deepEqual(s0, {stage: 0, day: 14, moved: false, permit: null});
  // Nothing moves before the visitor agrees to look.
  assert.deepEqual(A.step(s0, {type: 'day', value: 21}, facts), s0);
  assert.deepEqual(A.step(s0, {type: 'move', value: true}, facts), s0);
  assert.deepEqual(A.step(A.start(OPEN), {type: 'example'}, facts), A.start(OPEN), 'the named example cannot be opened straight from the notice');
  const s1 = A.step(s0, {type: 'show'}, facts);
  assert.deepEqual(s1, at(1, 14));
  // The practice board is part of step 1, so its switch works there.
  assert.deepEqual(A.step(s1, {type: 'move', value: true}, facts), at(1, 14, true));
  assert.deepEqual(A.step(at(1, 14, true), {type: 'move', value: false}, facts), s1);
  // With permission, the named example is one more click, and it starts on "Original".
  const p1 = A.step(A.step(A.step(A.start(OPEN), {type: 'show'}, facts), {type: 'day', value: 21}, facts), {type: 'move', value: true}, facts);
  assert.deepEqual(p1, at(1, 21, true, OPEN));
  const p2 = A.step(p1, {type: 'example'}, facts);
  assert.deepEqual(p2, at(2, 21, false, OPEN));
  assert.deepEqual(A.step(p2, {type: 'move', value: true}, facts), at(2, 21, true, OPEN));
  assert.deepEqual(A.step(at(2, 21, true, OPEN), {type: 'move', value: false}, facts), p2);
  assert.deepEqual(A.step(p2, {type: 'show'}, facts), p2, 'going back to an earlier step is not a thing');
  // A step never changes the state it was given.
  assert.deepEqual(s0, {stage: 0, day: 14, moved: false, permit: null});
});

test('the day stays a whole number from 14 to 21 whatever is sent', () => {
  const s = at(1, 17);
  for (const [value, want] of [[14, 14], [21, 21], ['19', 19], [13, 14], [0, 14], [-5, 14], [22, 21], [1e9, 21], [15.6, 16]])
    assert.equal(A.step(s, {type: 'day', value}, facts).day, want, String(value));
  for (const junk of [NaN, 'x', null, undefined, {}, [], Infinity]) assert.deepEqual(A.step(s, {type: 'day', value: junk}, facts), s, String(junk));
  for (const junk of [null, undefined, {}, {type: 'nope'}, 'show']) assert.deepEqual(A.step(s, junk, facts), s);
});

// ---------------------------------------------------------------- the spoiler: who may see the named example

test('no permission: no real hotspot name and no real week-three figure, at any step', () => {
  // A fresh visitor, at every step, day and switch position.
  for (const s of NONE) nothingReal(A.page(facts, s), JSON.stringify(s));
  // The parts that are redrawn on their own are held to the same rule.
  for (const s of NONE) nothingReal(Object.values(A.parts(facts, s)).join(' '), 'parts of ' + JSON.stringify(s));
  // Even a state that claims the example is open shows nothing without permission.
  for (const s of FORGED) {
    nothingReal(A.page(facts, s), 'forged ' + JSON.stringify(s));
    nothingReal(Object.values(A.parts(facts, s)).join(' '), 'parts of forged ' + JSON.stringify(s));
    assert.equal(A.example(facts, s), '', 'the function that draws the named example refuses');
  }
  // What they get instead is the practice board, at once, with nothing to unlock.
  const html = A.page(facts, at(1, 21));
  assert.match(words(html), /Move one HNT from Demo A to Demo B/);
  assert.doesNotMatch(html, /data-after="example"/, 'no button for the named example');
});

test('permission for a different round, or of the wrong shape, is no permission', () => {
  const wrong = [OTHER, {version: facts.version, revealed: []}, {version: 'another-dataset', revealed: [facts.move.board]},
    {version: facts.version, revealed: facts.move.board}, {version: facts.version, revealed: ['open field']}, {revealed: [facts.move.board]},
    {version: facts.version}, [facts.move.board], facts.move.board, true, 1, 'yes', {}, null, undefined];
  for (const permit of wrong) {
    const where = 'permit ' + JSON.stringify(permit);
    assert.equal(A.allowed(facts, A.start(permit)), false, where);
    for (const s of [at(1, 21, false, permit), at(1, 21, true, permit), at(2, 21, false, permit), at(2, 21, true, permit)]) {
      nothingReal(A.page(facts, s), where);
      assert.doesNotMatch(A.page(facts, s), /data-after="example"/, where);
      assert.equal(A.example(facts, s), '', where);
    }
  }
  // A list that names the right board among others does count.
  assert.equal(A.allowed(facts, A.start({version: facts.version, revealed: [...OTHER.revealed, facts.move.board]})), true);
});

test('permission for the right round: the named example is offered, then shown on request', () => {
  assert.equal(A.allowed(facts, A.start(OPEN)), true);
  // Offered, not shown: step 1 still has the practice board and nothing real.
  for (const s of pairs(1, OPEN)) {
    const html = A.page(facts, s);
    nothingReal(html, JSON.stringify(s));
    assert.equal(count(html, /<button[^>]*data-after="example"/g), 1);
  }
  const door = words(A.door(facts, at(1, 21, false, OPEN)));
  assert.match(door, /You have revealed week three on Open field/);
  assert.match(door, /names two hotspots/);
  assert.match(door, /Sep 21–27/);
  assert.doesNotMatch(door, /Flint|Quartz/);
  // Shown: the real hotspots and Flint's week, and the practice board is gone.
  const html = A.page(facts, at(2, 21, true, OPEN)), text = words(html);
  assert.match(text, /Move one HNT from Quartz to Flint/);
  for (const g of flintWeek) assert.ok(text.includes(g + ' GB'), g);
  assert.match(text, /GB: reported/);
  assert.doesNotMatch(text, /Demo A|Demo B|GB: made up/);
  assert.notEqual(A.example(facts, at(2, 21, true, OPEN)), '');
});

test('the action that opens the named example checks the permission itself', () => {
  const ask = {type: 'example'};
  // Without permission it refuses from every state, whatever order things are pressed in.
  for (const s of [...NONE, ...FORGED]) assert.equal(A.step(s, ask, facts), s, JSON.stringify(s));
  for (const permit of [OTHER, {version: 'another-dataset', revealed: [facts.move.board]}, true, {}]) {
    const s = at(1, 21, false, permit);
    assert.equal(A.step(s, ask, facts), s, 'the same state back for permit ' + JSON.stringify(permit));
  }
  // It needs the file to know which board the example is on. Without it: no.
  const ok = at(1, 21, false, OPEN);
  assert.equal(A.step(ok, ask), ok);
  assert.equal(A.step(ok, ask, null), ok);
  assert.equal(A.step(ok, ask, {move: {}}), ok);
  // An action cannot carry its own permission in.
  const loud = A.step(at(1, 21), {type: 'example', permit: OPEN, revealed: [facts.move.board], value: OPEN}, facts);
  assert.deepEqual(loud, at(1, 21));
  // With permission it opens, and only from step 1.
  assert.equal(A.step(ok, ask, facts).stage, 2);
  assert.equal(A.step(at(0, 14, false, OPEN), ask, facts).stage, 0);
});

test('a fresh start has no permission, and nothing but a fresh start can bring one in', () => {
  assert.equal(A.start().permit, null);
  assert.equal(A.allowed(facts, A.start()), false);
  // No action adds permission to a state that has none.
  const actions = [{type: 'show'}, {type: 'example'}, {type: 'day', value: 21}, {type: 'move', value: true}, {type: 'permit', value: OPEN},
    {type: 'start', permit: OPEN}, {type: 'show', permit: OPEN}];
  for (const s of [...NONE, ...FORGED]) for (const a of actions) {
    const next = A.step(s, a, facts);
    assert.equal(A.allowed(facts, next), false, JSON.stringify(a));
    assert.deepEqual(next.permit, s.permit);
  }
  // The permission is copied when the visit starts, so a later change to the
  // object that was passed in cannot widen it.
  const given = {version: facts.version, revealed: []};
  const s = A.start(given);
  given.revealed.push(facts.move.board);
  assert.equal(A.allowed(facts, s), false);
  assert.ok(Object.isFrozen(A.start(OPEN).permit) && Object.isFrozen(A.start(OPEN).permit.revealed));
});

// ---------------------------------------------------------------- what is shown when

test('the notice shows no week-three result at all', () => {
  for (const permit of [null, OPEN]) {
    const html = A.page(facts, A.start(permit)), text = words(html);
    for (const p of facts.plans) for (const d of [14, 20]) assert.ok(!text.includes(' ' + p.daily[d] + ' '), 'online count ' + p.daily[d]);
    for (const secret of [...EXAMPLE_ONLY, '2,225.30', '2,808.29', '2,934.98', '594.57', '7,825.46', 'Flint', 'Quartz', 'Open field', 'Demo A', 'Demo B'])
      assert.ok(!text.includes(secret), secret);
    assert.doesNotMatch(html, /<svg|type="range"|polyline/);
    // It says what is coming, in which order, and that nothing is saved.
    assert.match(text, /Sep 21–27/);
    assert.match(text, /week the Challenge asks you to forecast/);
    assert.match(text, /Part 1 .*all six boards.*no board and no hotspot/);
    assert.match(text, /Part 2 .*practice board.*made up, not Helium data/);
    assert.match(text, /real example .*only after you have revealed week three on that board/);
    assert.match(text, /Nothing here is saved/);
    assert.doesNotMatch(text, /reads? nothing|does not read|never reads/i, 'no promise about reading');
    assert.equal(count(html, /<button[^>]*data-after="show"/g), 1);
    assert.match(html, /<a[^>]*href="#draft"/);
  }
});

test('day 14: three plans, one picture', () => {
  const s = at(1, 14), text = words(A.page(facts, s));
  assert.match(words(A.numbers(facts, 14)), /108.*108.*108/);
  assert.equal(count(A.numbers(facts, 14), /<dd>108<\/dd>/g), 3);
  for (const figure of ['600 HNT', '594.57 HNT', '7,825.46 GB', '108 of 120']) assert.ok(words(A.readout(facts, 14)).includes(figure), figure);
  assert.match(text, /Day 14 · Sep 20/);
  assert.match(words(A.phase(facts, 14)), /Last day with a grant/);
  // Week three is not on screen yet: not the counts, not the traffic.
  assert.doesNotMatch(A.numbers(facts, 14) + A.readout(facts, 14) + A.chart(facts, 14), /2,225\.30|2,808\.29|2,934\.98/);
  assert.doesNotMatch(A.chart(facts, 14), /class="(fewest|original|most)"/, 'no separate lines before they separate');
});

test('each day from 15 to 21 shows that day and nothing later', () => {
  for (const day of DAYS) {
    const nums = A.numbers(facts, day), chart = A.chart(facts, day);
    facts.plans.forEach(p => assert.ok(nums.includes('<dd>' + p.daily[day - 1] + '</dd>'), p.key + ' on day ' + day));
    // The drawn lines stop at this day: 14 shared points, then one per day after.
    const points = [...chart.matchAll(/<polyline class="(\w+)" points="([^"]+)"/g)].map(m => [m[1], m[2].trim().split(' ').length]);
    assert.deepEqual(points, day === 14 ? [['shared', 14]] : [['shared', 14], ['fewest', day - 13], ['original', day - 13], ['most', day - 13]]);
    assert.equal(count(chart, /class="dot /g), day === 14 ? 1 : 3);
    // The text alternative says the same thing as the picture, through this day only.
    const label = chart.match(/role="img" aria-label="([^"]+)"/)[1];
    assert.match(label, /120, 120, 120, 120, 116, 115, 113, 113, 113, 112, 112, 112, 110, 108/);
    assert.match(label, new RegExp('through day ' + day + '\\b'));
    for (const p of facts.plans) {
      if (day > 14) assert.ok(label.includes(p.daily.slice(14, day).join(', ')), p.key + ' through day ' + day);
      if (day < 21) assert.ok(!label.includes(p.daily.slice(14, day + 1).join(', ') + '.'), p.key + ' must stop at day ' + day);
    }
    assert.match(words(A.phase(facts, day)), day === 14 ? /Last day with a grant/ : new RegExp('Grants ended ' + (day - 14) + ' day' + (day === 15 ? ' ' : 's ') + 'ago'));
    if (day < 21) assert.doesNotMatch(nums + A.readout(facts, day), /2,225\.30|2,934\.98/, 'week-three totals wait for day 21');
  }
  assert.match(words(A.numbers(facts, 15)), /72.*80.*74/);
});

test('day 21: 18, 28 and 40 online, with the traffic each plan served', () => {
  const nums = words(A.numbers(facts, 21)), read = words(A.readout(facts, 21));
  assert.match(nums, /Fewest.*18.*2,225\.30 GB.*Original.*28.*2,808\.29 GB.*Most.*40.*2,934\.98 GB/);
  assert.match(read, /18, 28 or 40/);
  assert.match(read, /gap of 22/);
  assert.match(read, /hindsight/);
});

// ---------------------------------------------------------------- the practice board

test('the practice board: made up, labelled as made up, open to everyone', () => {
  const p = facts.practice;
  assert.match(p.label, /made up, not Helium data/i);
  // Nobody needs permission for it, and it is there from the first step with a chart.
  for (const s of [...pairs(1, null), ...pairs(1, OTHER), ...pairs(1, OPEN)]) {
    const html = A.page(facts, s), text = words(html), where = JSON.stringify(s);
    assert.match(text, /Part 2 · One transfer · Practice board/, where);
    assert.ok(text.includes(p.label), 'the label, ' + where);
    assert.match(text, /GB: made up/, where);
    assert.match(text, /Open or closed: simulated/, where);
    assert.match(text, /This board has 4 made-up sites that share 10 HNT, under the same cash rules/, where);
    assert.match(text, /Every number on this practice board is made up/, where);
    assert.match(text, /says nothing about any Challenge board/, where);
    assert.doesNotMatch(text, /GB: reported/, where);
    assert.equal(count(html, /<ol class="afterstrip" id="afterstrip"/g), 1, where);
  }
  // Its sites are not on any of the six boards.
  const real = new Set(REAL_NAMES.map(n => n.toLowerCase()));
  for (const name of [p.from.name, p.to.name, p.board]) assert.ok(!real.has(name.toLowerCase()), name);
});

test('the practice move, before and after', () => {
  const before = A.parts(facts, at(1, 21, false)), after = A.parts(facts, at(1, 21, true));
  assert.match(words(before.aftercash), /Demo A · 4 HNT.*\$24\.40 left after day 14.*Demo B · 2 HNT.*\$1\.60 left after day 14/);
  assert.equal(words(before.aftergain), '+0.00 GB in days 15–21');
  const cells = html => [...html.matchAll(/<li class="(\w+)">(.*?)<\/li>/g)].map(m => [m[1], words(m[2])]);
  assert.deepEqual(cells(before.afterstrip).map(c => c[0]), ['open', 'closed', 'closed', 'closed', 'closed', 'closed', 'closed']);
  assert.deepEqual(cells(before.afterstrip).map(c => c[1]), [4, 9, 8, 7, 9, 6, 5].map((g, i) => 'Day ' + (15 + i) + ' ' + g + '.00 GB ' + (i ? 'Closed' : 'Open')));
  assert.match(words(before.aftersay), /Demo B has \$0\.75 on the morning of day 16/);
  assert.match(words(before.aftersay), /less than the \$1\.25 daily cost/);
  assert.match(words(before.aftersay), /misses 9\.00 GB/);
  assert.match(words(before.aftersay), /Demo A stays open all 21 days/);
  assert.match(words(before.aftersay), /227\.00 GB served on the practice board in days 15–21/);

  assert.match(words(after.aftercash), /Demo A · 3 HNT.*\$22\.40 left after day 14.*Demo B · 3 HNT.*\$3\.60 left after day 14/);
  assert.equal(words(after.aftergain), '+33.00 GB in days 15–21');
  assert.deepEqual(cells(after.afterstrip).map(c => c[0]), ['open', 'gained', 'gained', 'gained', 'gained', 'closed', 'closed']);
  assert.match(words(after.aftersay), /Demo B has \$2\.75 on the morning of day 16/);
  assert.match(words(after.aftersay), /4 more days, through day 19/);
  assert.match(words(after.aftersay), /260\.00 GB served on the practice board/);
  assert.match(words(after.aftersay), /33\.00 GB more/);
  for (const parts of [before, after]) {
    assert.match(words(parts.aftersay), /Both versions schedule 10 HNT, pay 9\.36 HNT, serve 551\.00 GB in days 1–14 and end with 2 sites online on day 21/);
    assert.match(words(parts.aftersay), /day-21 count cannot see/);
  }
  assert.match(words(A.page(facts, at(1, 14))), /The other 2 grants stay as they are/);
});

// ---------------------------------------------------------------- the named example (permission given)

test('without permission the page says how the named example opens, and names no hotspot', () => {
  for (const s of pairs(1, null)) {
    const html = A.page(facts, s);
    assert.doesNotMatch(html, /data-after="example"/);
    assert.equal(count(html, /class="panel pad aftergate"/g), 1);
  }
  const door = words(A.door(facts, at(1, 21)));
  // The board has to be named so the visitor knows which round opens it. The
  // hotspots are not, and naming them would already hint at which sites matter.
  assert.doesNotMatch(door, /Flint|Quartz/);
  assert.match(door, /real example from the Open field board/);
  assert.match(door, /after you reveal week three on that board/);
  assert.match(A.door(facts, at(1, 21)), /<a[^>]*href="#draft"/);
});

test('the one-HNT move, before', () => {
  const parts = A.parts(facts, at(2, 21, false, OPEN));
  const cash = words(parts.aftercash), say = words(parts.aftersay);
  assert.match(cash, /Quartz · 2 HNT.*\$20\.24 left after day 14.*Flint · 3 HNT.*\$1\.95 left after day 14/);
  assert.equal(words(parts.aftergain), '+0.00 GB in days 15–21');
  const cells = [...parts.afterstrip.matchAll(/<li class="(\w+)">(.*?)<\/li>/g)].map(m => [m[1], words(m[2])]);
  assert.deepEqual(cells.map(c => c[0]), ['open', 'closed', 'closed', 'closed', 'closed', 'closed', 'closed']);
  assert.deepEqual(cells.map(c => c[1]), flintWeek.map((g, i) => 'Day ' + (15 + i) + ' ' + g + ' GB ' + (i ? 'Closed' : 'Open')));
  assert.match(say, /Flint has \$0\.97 on the morning of day 16/);
  assert.match(say, /less than the \$1\.25 daily cost/);
  assert.match(say, /misses 12\.48 GB/);
  assert.match(say, /Quartz stays open all 21 days/);
  assert.match(say, /272\.38 GB served on Open field in days 15–21/);
  assert.doesNotMatch(say, /316\.66|44\.27/);
});

test('the one-HNT move, after: five more days, +44.27 GB, the same day-21 count', () => {
  const parts = A.parts(facts, at(2, 21, true, OPEN));
  const cash = words(parts.aftercash), say = words(parts.aftersay);
  assert.match(cash, /Quartz · 1 HNT.*\$18\.24 left after day 14.*Flint · 4 HNT.*\$3\.95 left after day 14/);
  assert.equal(words(parts.aftergain), '+44.27 GB in days 15–21');
  const cells = [...parts.afterstrip.matchAll(/<li class="(\w+)">(.*?)<\/li>/g)].map(m => [m[1], words(m[2])]);
  assert.deepEqual(cells.map(c => c[0]), ['open', 'gained', 'gained', 'gained', 'gained', 'gained', 'closed']);
  assert.equal(cells.filter(c => /Open · extra/.test(c[1])).length, 5);
  assert.match(say, /Flint has \$2\.97 on the morning of day 16/);
  assert.match(say, /5 more days, through day 20/);
  assert.match(say, /316\.66 GB served on Open field in days 15–21/);
  assert.match(say, /44\.27 GB more/);
  // Said in both versions, because it is the point.
  for (const moved of [false, true]) {
    const both = words(A.parts(facts, at(2, 21, moved, OPEN)).aftersay);
    assert.match(both, /Both versions schedule 100 HNT, pay 98\.50 HNT, serve 991\.94 GB in days 1–14 and end with 2 sites online on day 21/);
    assert.match(both, /day-21 count cannot see/);
  }
  // The hindsight in the choice of this move is stated next to it.
  assert.match(words(A.page(facts, at(2, 14, true, OPEN))), /largest gain.*36 one-HNT moves on Open field.*853 across the six boards/);
  assert.match(words(A.page(facts, at(2, 14, true, OPEN))), /The other 18 grants stay as they are/);
});

// ---------------------------------------------------------------- reported, simulated, hindsight

test('every state says what is reported, what is simulated and what was picked with hindsight', () => {
  for (const s of STATES) {
    const html = A.page(facts, s), text = words(html), where = JSON.stringify(s);
    // (a) reported usage
    assert.match(text, /reported Helium Mobile usage/, where);
    assert.match(text, /Sep 7–27, 2026/, where);
    // (b) simulated closures, with every assumption of the model
    for (const part of ['is simulated', 'starts with $5.00', '$1.25 a day', '$0.10 per GB', 'HNT is worth $2.00', '100 HNT', '14 daily installments', 'stays closed'])
      assert.ok(text.includes(part), part + ' in ' + where);
    // (c) plans picked with hindsight
    assert.match(text, /picked (with hindsight|after looking at week three)/, where);
    assert.match(text, /No one could have picked them in advance/, where);
    if (s.stage > 0) for (const tag of ['Traffic: reported', 'Closures: simulated', 'Fewest and most: picked with hindsight']) assert.ok(text.includes(tag), tag + ' in ' + where);
  }
  // In the named example the strip separates the two kinds of fact it mixes.
  const strip = words(A.page(facts, at(2, 21, true, OPEN)));
  assert.match(strip, /GB: reported/);
  assert.match(strip, /Open or closed: simulated/);
});

test('only the fewest and most plans used week three to choose their grants, and the screen says so', () => {
  for (const s of STATES) {
    const text = words(A.page(facts, s)), where = JSON.stringify(s);
    assert.match(text, /Only the fewest and most plans used week three to choose their grants/, where);
    assert.match(text, /The original plan did not use week three/, where);
    // The second warning: the boards themselves were picked with hindsight.
    assert.match(text, /The six boards were also picked with hindsight/, where);
    // Nothing may say that all the plans, or all three, were picked with hindsight.
    assert.doesNotMatch(text, /The plans shown were picked|three (lines|plans) (are plans|were) picked|Plans: picked with hindsight/, where);
  }
  for (const day of [15, 18, 20]) assert.match(words(A.readout(facts, day)), /fewest and most plans were picked for how they end on day 21/);
  assert.match(words(A.readout(facts, 21)), /Only the fewest and most plans were picked with hindsight/);
  // The notes say how the original plan was made: from days 1 to 14 alone.
  const notes = words(A.reading(facts));
  assert.match(notes, /original plan is the best plan for days 1–14/);
  assert.match(notes, /never saw days 15–21/);
});

test('each explanation is said once on a screen, and no warning is lost', () => {
  for (const s of STATES) {
    const text = words(A.page(facts, s)), where = JSON.stringify(s);
    for (const once of ['Each site starts with', 'reported Helium Mobile usage', 'No one could have picked them in advance', 'The six boards were also picked with hindsight',
      'A closed site stays closed', 'The original plan did not use week three'])
      assert.equal(count(text, new RegExp(literal(once), 'g')), 1, '"' + once + '" once in ' + where);
    assert.ok(count(text, /\$1\.25 a day/g) === 1, 'the model is described once in ' + where);
  }
  // The line under the heading no longer repeats the figures the day-14 readout gives.
  const day14 = words(A.page(facts, at(1, 14)));
  assert.equal(count(day14, /108 of 120/g), 1);
  assert.equal(count(day14, /594\.57/g), 1);
  // The notes are the same whichever part 2 is on screen, and name no hotspot.
  assert.equal(A.reading.length, 1);
  assert.doesNotMatch(words(A.reading(facts)), /Flint|Quartz|Demo A|Demo B/);
});

test('the reading notes state the tie rule and the rounding', () => {
  for (const s of [at(1, 21), at(2, 21, false, OPEN)]) {
    const text = words(A.page(facts, s));
    assert.match(text, /Where two plans tie on the day-21 count/);
    assert.match(text, /highest site ID/);
    assert.match(text, /Where two one-HNT moves tie/);
    assert.match(text, /examples, not limits/);
    assert.match(text, /before rounding/);
    assert.match(text, /Real operators could react differently/);
  }
  assert.ok(words(A.reading(facts)).includes(facts.tieBreak), 'the rule is the one written by the generator');
});

// ---------------------------------------------------------------- numbers come from the file

test('every figure on screen is read from weekthree.json', () => {
  const other = clone(facts);
  other.plans[0].daily[20] = 17; other.plans[2].daily[20] = 41; other.plans[1].lateBytes = 1234560000000;
  other.plans.forEach(p => { p.paid = 500.25; p.firstBytes = 6000000000000; p.daily[13] = 99; });
  other.sites = 121; other.model.cost = 1.5; other.model.reserve = 6;
  other.move.to.cash14 = [1.11, 3.11]; other.move.to.cashDay16 = [0.5, 2.5]; other.move.lateBytes = [100e9, 150.5e9];
  other.move.qualifying = 35; other.move.from.name = 'Alpha'; other.move.to.name = 'Bravo'; other.move.board = 'Test board'; other.move.sites = 9;
  other.practice.from.name = 'Yankee'; other.practice.to.name = 'Zulu'; other.practice.board = 'Sandbox'; other.practice.label = 'Invented for this test';
  other.practice.to.cash14 = [1.22, 3.22]; other.practice.lateBytes = [10e9, 17.5e9]; other.practice.sites = 5;
  other.tieBreak = 'Ties go to whoever the test says.';
  const permit = {version: other.version, revealed: ['Test board']};
  const text = words(A.page(other, at(2, 21, true, permit))), day14 = words(A.page(other, at(1, 14)));
  for (const want of ['17, 28 or 41', 'gap of 24', '1,234.56 GB', 'starts with $6.00', '$1.50 a day', 'Bravo has $2.50', '$3.11 left after day 14', '150.50 GB served on Test board',
    '50.50 GB more', '35 one-HNT moves on Test board', 'from Alpha to Bravo', 'of 121', 'The other 7 grants', 'Ties go to whoever the test says.'])
    assert.ok(text.includes(want), want);
  for (const want of ['500.25 HNT', '6,000.00 GB', '99 of 121']) assert.ok(day14.includes(want), want);
  const practice = words(A.page(other, at(1, 21, true)));
  for (const want of ['from Yankee to Zulu', 'Part 2 · One transfer · Sandbox', 'Invented for this test', '$3.22 left after day 14', '7.50 GB more', 'The other 3 grants', 'real example from the Test board board'])
    assert.ok(practice.includes(want), want);
  // The old permission is for a board this file does not use.
  assert.equal(A.allowed(other, A.start(OPEN)), false);
  // And the two source files carry none of the headline figures or names themselves.
  for (const file of ['after.js', 'afterview.js'])
    assert.doesNotMatch(dist(file), /594\.57|7,?825|2,?225|2,?808|2,?934|44\.27|272\.38|316\.66|\b108\b|Quartz|Flint|Open field|Demo [A-D]|Practice board/, file);
});

test('a file of the wrong shape is refused instead of half-drawn', () => {
  assert.equal(A.valid(facts), true);
  const broken = change => { const copy = clone(facts); change(copy); return A.valid(copy); };
  for (const junk of [null, undefined, 7, 'x', [], {}]) assert.equal(A.valid(junk), false);
  assert.equal(broken(d => { d.plans.pop(); }), false);
  assert.equal(broken(d => { d.plans[1].daily.pop(); }), false);
  assert.equal(broken(d => { d.plans[1].daily[3] = '120'; }), false);
  assert.equal(broken(d => { d.plans[0].key = 'other'; }), false);
  assert.equal(broken(d => { delete d.model.cost; }), false);
  assert.equal(broken(d => { d.dates.pop(); }), false);
  assert.equal(broken(d => { delete d.move; }), false);
  assert.equal(broken(d => { d.move.to.lateBytes.pop(); }), false);
  assert.equal(broken(d => { d.move.to.open[1] = 'yes'; }), false);
  assert.equal(broken(d => { d.move.to.cashDay16 = [1]; }), false);
  // The sentences assume the receiving site is first shut on day 16. If a new file says otherwise, refuse it.
  assert.equal(broken(d => { d.move.to.openDays[0] = 16; }), false);
  // The three plans must agree through day 14, or the whole premise is false.
  assert.equal(broken(d => { d.plans[2].daily[5]++; }), false);
  assert.equal(broken(d => { d.plans[2].paid++; }), false);
  // The practice board is held to the same shape, and must carry its label.
  assert.equal(broken(d => { delete d.practice; }), false);
  assert.equal(broken(d => { delete d.practice.label; }), false);
  assert.equal(broken(d => { d.practice.label = ''; }), false);
  assert.equal(broken(d => { d.practice.to.open[0].pop(); }), false);
  assert.equal(broken(d => { d.practice.to.openDays[0] = 14; }), false);
  assert.equal(broken(d => { d.practice.from.name = 7; }), false);
  // A practice board that reuses a hotspot from the named example is not a practice board.
  assert.equal(broken(d => { d.practice.to.name = d.move.to.name; }), false);
  assert.equal(broken(d => { d.practice.from.name = d.move.from.name; }), false);
  assert.equal(broken(d => { d.practice.board = d.move.board; }), false);
});

// ---------------------------------------------------------------- keyboard and screen reader

test('controls are real buttons, links and a slider, with their state in the markup', () => {
  for (const s of STATES) {
    const html = A.page(facts, s), where = JSON.stringify(s);
    assert.doesNotMatch(html, /\son\w+="|javascript:|tabindex="[1-9]/, 'no inline handlers or forced tab order in ' + where);
    assert.doesNotMatch(html, /animation|transition|<marquee|autoplay/, where);
    // Everything that can be clicked is a button or a link, so Tab, Enter and Space work.
    for (const tag of html.match(/<[a-z0-9]+[^>]*data-after=[^>]*>/g) || []) assert.match(tag, /^<(button|input) /, tag);
    for (const tag of html.match(/<a [^>]*>/g) || []) assert.match(tag, /href="#draft"/, tag);
    assert.equal(count(html, /<h1 /g), 1, where);
    assert.match(html, /<h1 id="afterhead" tabindex="-1">/, 'focus can be moved to the heading');
    if (s.stage === 0) continue;
    const slider = html.match(/<input[^>]*id="afterday"[^>]*>/)[0];
    for (const attr of ['type="range"', 'min="14"', 'max="21"', 'step="1"', 'value="' + s.day + '"', 'aria-label="Replay through day"', 'data-after="slide"'])
      assert.ok(slider.includes(attr), attr + ' in ' + slider);
    assert.match(slider, new RegExp('aria-valuetext="Day ' + s.day + ', '));
    const jumps = [...html.matchAll(/<button data-after="day" data-value="(\d+)" aria-pressed="(true|false)">/g)].map(m => [+m[1], m[2] === 'true']);
    assert.deepEqual(jumps, [14, 15, 21].map(d => [d, d === s.day]), where);
    for (const [kind, value] of [['day', '14'], ['day', '15'], ['day', '21']]) assert.equal(A.pressed(s, kind, value), +value === s.day);
    // Changing numbers are announced.
    assert.match(html, /<dl class="afternums" id="afternums" aria-live="polite" aria-atomic="true">/);
    assert.match(html, /<p class="statement" id="afterread" aria-live="polite">/);
    assert.match(html, /<output id="afterdayout" for="afterday">/);
    assert.match(html, /<svg[^>]*role="img" aria-label="[^"]{80,}"/, 'the chart has a text alternative');
    assert.match(html, /role="group" aria-label="Jump to a day"/);
    // Part 2 is always there: the practice board, or the named example once it is opened.
    const moves = [...html.matchAll(/<button data-after="move" data-value="([01])" aria-pressed="(true|false)">([^<]+)</g)].map(m => [m[1], m[2] === 'true', m[3]]);
    assert.deepEqual(moves, [['0', !s.moved, 'Original'], ['1', s.moved, 'Move 1 HNT']], where);
    assert.equal(A.pressed(s, 'move', '1'), s.moved);
    assert.equal(A.pressed(s, 'move', '0'), !s.moved);
    assert.match(html, /<output id="aftergain">/);
    assert.match(html, /<div id="aftersay" aria-live="polite">/);
    assert.match(html, /<h2 id="aftermovehead" tabindex="-1">/);
    assert.match(html, /<ol class="afterstrip" id="afterstrip" aria-label="[^"]+">/);
  }
});

test('the page is its parts: a redraw of one part matches a full draw', () => {
  for (const s of STATES.filter(x => x.stage > 0)) {
    const html = A.page(facts, s), parts = A.parts(facts, s);
    assert.deepEqual(Object.keys(parts).sort(), ['aftercash', 'afterdayout', 'aftergain', 'afternums', 'afterphase', 'afterplot', 'afterread', 'aftersay', 'afterstrip']);
    for (const [id, inner] of Object.entries(parts)) {
      assert.equal(count(html, new RegExp('id="' + id + '"', 'g')), 1, id + ' appears once');
      assert.ok(html.includes(inner), id + ' in ' + JSON.stringify(s));
    }
  }
  assert.deepEqual(A.parts(facts, A.start()), {});
  assert.deepEqual(A.parts(facts, A.start(OPEN)), {});
});

// ---------------------------------------------------------------- the saved game

test('neither replay file mentions storage, the save key or any game state', () => {
  const banned = /localStorage|sessionStorage|indexedDB|cookie|signal-|\bsaved?\(|\bsaveFlex\b|\bswitchRound\b|\bchosen\b|\blocked\b|\bfund\b|\bflex\b|\bboard\.sites\b|rounds\.json|SIGNAL_ROUNDS|SignalFunding|SignalPlanner|window\.Signal\b|\.bytes\b|\beval\(|innerHTML\s*\+=|setItem|removeItem|\.clear\(/;
  for (const file of ['after.js', 'afterview.js']) {
    const code = dist(file);
    const hit = code.match(banned);
    assert.equal(hit, null, file + ' mentions ' + (hit && hit[0]));
  }
  // after.js is pure: it does not touch the page at all.
  assert.doesNotMatch(dist('after.js'), /\bdocument\b|\bfetch\b|\blocation\b|addEventListener/);
  // The only file the browser part asks for is the replay's own.
  assert.deepEqual(dist('afterview.js').match(/fetch\([^)]*\)/g), ["fetch('weekthree.json')"]);
});

test('no comment or sentence in the replay promises that the save is not read', () => {
  // The honest promise is that the save is never changed. app.js does read it.
  const promise = /reads? nothing|(?:does(?: not|n't)|never|cannot|can't) reads? (?:the |your |any |a |browser )*(?:save|saved|storage|game)|not browser storage|without reading/i;
  // (A screen reader that "does not read it out again" is a different matter.)
  for (const lie of ['it reads nothing else', 'It does not read the save', 'never reads your saved game', 'not the picks, not browser storage']) assert.match(lie, promise);
  for (const file of ['after.js', 'afterview.js']) {
    const hit = dist(file).match(promise);
    assert.equal(hit, null, file + ' says "' + (hit && hit[0]) + '"');
  }
  const view = dist('afterview.js');
  assert.match(view, /never writes, removes or clears/, 'the browser part states the real guarantee');
  assert.match(view, /app\.js does read/, 'and says plainly that the save is read');
});

// One whole top-level function from app.js, by name.
const appSource = dist('app.js');
function lift(name) {
  const found = appSource.match(new RegExp('^function ' + name + '\\([^)]*\\)\\{\\n[\\s\\S]*?\\n\\}$', 'm'));
  assert.ok(found, 'app.js has a function ' + name + '()');
  return found[0];
}
// app.js's own saved() and revealedBoards(), run against a stand-in for
// browser storage that writes down every call made to it.
function challenge(text, {index = 0, locked = false, broken = false} = {}) {
  const KEY = 'signal-' + rounds.version, calls = [], store = text === undefined ? {} : {[KEY]: text};
  const note = (name, key) => { calls.push(name + (key === undefined ? '' : ' ' + key)); if (broken) throw Error('storage is switched off'); };
  const world = vm.createContext({F, data: rounds, index, locked, JSON, Number, Object, Array, localStorage: {
    getItem(k) { note('getItem', k); return k in store ? store[k] : null; },
    setItem(k, v) { note('setItem', k); store[k] = String(v); },
    removeItem(k) { note('removeItem', k); delete store[k]; },
    clear() { note('clear'); for (const k of Object.keys(store)) delete store[k]; },
    key(n) { note('key', n); return Object.keys(store)[n] ?? null; },
    get length() { note('length'); return Object.keys(store).length; },
  }});
  vm.runInContext("'use strict';\n" + lift('saved') + '\n' + lift('revealedBoards'), world);
  return {KEY, calls, store, names: [...vm.runInContext('revealedBoards()', world)]};
}
const picks = n => rounds.rounds[n].sites.slice(0, 5).map(s => s.id);
const entry = (n, locked = true) => ({chosen: picks(n), locked, name: rounds.rounds[n].name});

test('the permission comes from the player\'s own rounds: revealed boards only', () => {
  const name = n => rounds.rounds[n].name;
  // A board is known to the replay by its name, so no two boards may share one.
  assert.equal(new Set(rounds.rounds.map(b => b.name)).size, rounds.rounds.length);
  // Nothing saved, nothing revealed on screen: no board.
  assert.deepEqual(challenge(undefined).names, []);
  // The round on screen is revealed (in memory), with no save to back it up.
  assert.deepEqual(challenge(undefined, {index: 0, locked: true}).names, [name(0)]);
  assert.deepEqual(challenge(undefined, {index: 3, locked: true}).names, [name(3)]);
  // Revealed earlier and saved, while another round is on screen.
  const save = JSON.stringify({0: entry(0), 2: entry(2), 4: entry(4, false), last: 4});
  assert.deepEqual(challenge(save, {index: 4}).names, [name(0), name(2)]);
  // Picked but not revealed does not count. Nor does a reveal with fewer than five picks.
  assert.deepEqual(challenge(JSON.stringify({0: entry(0, false), last: 0})).names, []);
  assert.deepEqual(challenge(JSON.stringify({0: {chosen: picks(0).slice(0, 4), locked: true}, 1: entry(1), last: 1}), {index: 1, locked: true}).names, [name(1)]);
  // The round on screen goes by what is on screen: a forecast that was just
  // reset is not revealed, whatever an old save says.
  assert.deepEqual(challenge(JSON.stringify({0: entry(0), last: 0}), {index: 0, locked: false}).names, []);
  // Each of these is turned into a replay permission that opens, or does not open, the named example.
  const permit = names => ({version: rounds.version, revealed: names});
  assert.equal(A.allowed(facts, A.start(permit(challenge(save, {index: 4}).names))), true);
  assert.equal(A.allowed(facts, A.start(permit(challenge(JSON.stringify({1: entry(1), 5: entry(5), last: 5}), {index: 5, locked: true}).names))), false);
  assert.equal(A.allowed(facts, A.start(permit(challenge(undefined).names))), false);
});

test('working out the permission never writes, removes or clears the save', () => {
  const good = JSON.stringify({0: entry(0), 2: entry(2), last: 2});
  const saves = [undefined, good, 'true', 'false', '7', '"oops"', 'null', '[]', '[1,2]', '{nope', '', '{}', '-0', '1e999', '"{}"',
    JSON.stringify({0: {chosen: 'x', locked: true}, 1: 7, last: 99}), JSON.stringify({0: {...entry(0), funding: {first: 1, last: 2}}, last: 0})];
  for (const text of saves) for (const locked of [false, true]) {
    const c = challenge(text, {index: 1, locked}), where = JSON.stringify(text);
    // The save is exactly as it was, byte for byte, and no other key appeared.
    assert.deepEqual(c.store, text === undefined ? {} : {[c.KEY]: text}, 'the save after ' + where);
    // Every call was a read of the game's own key.
    assert.ok(c.calls.length > 0 && c.calls.every(call => call === 'getItem ' + c.KEY), 'calls after ' + where + ': ' + c.calls.join(', '));
    assert.deepEqual(c.calls.filter(call => /^(setItem|removeItem|clear)/.test(call)), [], where);
    assert.ok(Array.isArray(c.names) && c.names.every(n => typeof n === 'string'));
  }
  // Storage that throws (private browsing) is survived, and still nothing is written.
  const off = challenge(good, {index: 0, locked: true, broken: true});
  assert.deepEqual(off.names, [rounds.rounds[0].name]);
  assert.deepEqual(off.store, {[off.KEY]: good});
  assert.ok(off.calls.every(call => call.startsWith('getItem ')));
});

test('nothing on the way to the replay can change the save: a strict scan of the source', () => {
  const writes = /\bsave\(|\bsaveFlex\(|setItem|removeItem|\.clear\(/;
  // Opening the page: the route in render(), the permission, and the reads behind it.
  for (const name of ['render', 'revealedBoards', 'saved', 'switchRound']) {
    const hit = lift(name).match(writes);
    assert.equal(hit, null, name + '() in app.js calls ' + (hit && hit[0]));
  }
  // The game's start-up, which is what a direct visit to #after runs first.
  const modes = dist('modes.js'), boot = modes.slice(modes.lastIndexOf('(async()=>{'));
  assert.match(boot, /saved\(\)\.last/, 'start-up reads the save (this is the read that is not promised away)');
  assert.doesNotMatch(boot, writes, 'start-up does not write');
  assert.doesNotMatch(dist('planview.js').match(/^function loadFlex\(\)\{\n[\s\S]*?\n\}$/m)[0], writes, 'loadFlex() does not write');
  // The game's key is written in one place only, and nothing anywhere removes or clears it.
  const all = fs.readdirSync(path.join(__dirname, '..', 'dist')).filter(f => f.endsWith('.js'));
  assert.equal(count(all.map(dist).join('\n'), /localStorage\.setItem\('signal-'\+data\.version/g), 1);
  assert.match(lift('save'), /localStorage\.setItem\('signal-'\+data\.version/);
  for (const file of all) assert.doesNotMatch(dist(file), /removeItem|localStorage\.clear|sessionStorage/, file);
});

// A stand-in for the page, just big enough for afterview.js to run. Any touch
// of browser storage by the two replay files is counted, and throws.
function standIn({json = facts, fail = false} = {}) {
  const touched = [], asked = [], listeners = {}, focus = [];
  const host = {
    html: '', made: new Map(),
    set innerHTML(v) { this.html = v; this.made.clear(); },
    get innerHTML() { return this.html; },
    has(sel) { return this.html.includes('id="' + sel.slice(1) + '"'); },
    querySelector(sel) {
      if (!sel.startsWith('#') || !this.has(sel)) return null;
      if (!this.made.has(sel)) this.made.set(sel, {innerHTML: null, value: null, attrs: {}, setAttribute(k, v) { this.attrs[k] = String(v); }, focus() { focus.push(sel); }});
      return this.made.get(sel);
    },
    querySelectorAll(sel) {
      assert.equal(sel, '[data-after][aria-pressed]');
      return [...this.html.matchAll(/<button data-after="(\w+)" data-value="(\w+)" aria-pressed="(true|false)">/g)].map(m => {
        const key = m[1] + m[2];
        if (!this.made.has(key)) this.made.set(key, {dataset: {after: m[1], value: m[2]}, attrs: {'aria-pressed': m[3]}, setAttribute(k, v) { this.attrs[k] = String(v); }});
        return this.made.get(key);
      });
    },
    contains: () => true,
  };
  const trap = name => ({get() { touched.push(name); throw Error(name + ' was touched'); }});
  const world = {console: {error() {}}, Promise, String, Number, Object, JSON, Math, Array,
    document: {addEventListener: (type, fn) => { listeners[type] = fn; }},
    scrollTo() {},
    fetch: url => { asked.push(url); return fail ? Promise.reject(Error('offline')) : Promise.resolve({ok: true, json: () => Promise.resolve(clone(json))}); }};
  world.window = world;
  for (const name of ['localStorage', 'sessionStorage', 'indexedDB']) Object.defineProperty(world, name, trap(name));
  vm.createContext(world);
  vm.runInContext(dist('after.js'), world);
  vm.runInContext(dist('afterview.js'), world);
  const settle = () => new Promise(r => setTimeout(r, 0));
  const click = (after, value) => listeners.click({target: {closest: () => ({dataset: {after, value}})}});
  const slide = value => listeners.input({target: {id: 'afterday', dataset: {after: 'slide'}, value: String(value)}});
  return {host, world, touched, asked, focus, settle, click, slide, part: id => host.querySelector('#' + id)};
}

test('a visit with no permission: the two replay files run it all without touching storage themselves', async () => {
  const p = standIn();
  assert.equal(typeof p.world.renderAfter, 'function');
  p.world.renderAfter(p.host, facts.version);
  assert.match(words(p.host.html), /Loading/);
  await p.settle();
  assert.match(words(p.host.html), /Before you look/);
  assert.doesNotMatch(p.host.html, /<svg/);
  // Clicks on steps that are not open yet do nothing.
  p.click('example'); p.click('move', '1'); p.slide(21);
  assert.doesNotMatch(p.host.html, /<svg|afterstrip/);

  p.click('show');
  assert.match(p.host.html, /<svg/);
  assert.deepEqual(p.focus, ['#afterhead']);
  nothingReal(p.host.html, 'step 1');
  assert.match(words(p.host.html), /Move one HNT from Demo A to Demo B/);
  const before = p.host.html;
  p.slide(21);
  assert.equal(p.host.html, before, 'moving the day redraws parts, never the slider itself');
  assert.match(words(p.part('afternums').innerHTML), /18.*28.*40/);
  assert.match(words(p.part('afterread').innerHTML), /18, 28 or 40/);
  assert.equal(p.part('afterdayout').innerHTML, 'Day 21 · Sep 27');
  assert.equal(p.part('afterday').value, 21);
  assert.match(p.part('afterday').attrs['aria-valuetext'], /^Day 21, /);
  assert.deepEqual(p.host.querySelectorAll('[data-after][aria-pressed]').slice(0, 3).map(b => b.attrs['aria-pressed']), ['false', 'false', 'true']);
  p.click('day', '15');
  assert.match(words(p.part('afternums').innerHTML), /72.*80.*74/);
  assert.deepEqual(p.host.querySelectorAll('[data-after][aria-pressed]').slice(0, 3).map(b => b.attrs['aria-pressed']), ['false', 'true', 'false']);
  // A part whose text did not change is left alone, so it is not read out twice.
  p.part('afterread').innerHTML = 'untouched';
  p.slide(16);
  assert.equal(p.part('afterread').innerHTML, 'untouched');

  // The practice board's switch works. Nothing is rebuilt, so focus stays put.
  p.click('move', '1');
  assert.equal(p.host.html, before);
  assert.equal(words(p.part('aftergain').innerHTML), '+33.00 GB in days 15–21');
  assert.match(words(p.part('aftersay').innerHTML), /4 more days/);
  assert.deepEqual(p.host.querySelectorAll('[data-after][aria-pressed]').slice(-2).map(b => b.attrs['aria-pressed']), ['false', 'true']);
  p.click('move', '0');
  assert.equal(words(p.part('aftergain').innerHTML), '+0.00 GB in days 15–21');

  // The named example cannot be reached: not by a click, not by a stray event.
  p.click('example'); p.click('example', '1'); p.click('move', '1'); p.click('example');
  assert.equal(p.host.html, before, 'nothing was redrawn');
  for (const id of ['aftergain', 'aftercash', 'afterstrip', 'aftersay']) nothingReal(p.part(id).innerHTML || '', id);
  assert.deepEqual(p.focus, ['#afterhead']);
  assert.deepEqual(p.asked, ['weekthree.json']);
  assert.deepEqual(p.touched, [], 'the replay files never touched browser storage');
});

test('a visit with permission, and every return to the page starts again from nothing', async () => {
  const p = standIn();
  p.world.renderAfter(p.host, facts.version, clone(OPEN));
  await p.settle();
  assert.match(words(p.host.html), /Before you look/);
  nothingReal(p.host.html, 'the notice');
  p.click('example');                                         // out of order: refused
  assert.match(words(p.host.html), /Before you look/);
  p.click('show');
  nothingReal(p.host.html, 'step 1 with permission');
  assert.match(p.host.html, /data-after="example"/);
  p.slide(16); p.click('move', '1');
  p.click('example');
  assert.equal(p.focus.at(-1), '#aftermovehead');
  assert.match(words(p.host.html), /Move one HNT from Quartz to Flint/);
  assert.match(p.host.html, /value="16"/, 'the day chosen so far is kept');
  assert.match(p.host.html, /<output id="aftergain">\+0\.00 GB in days 15–21<\/output>/, 'the named example starts on "Original"');
  p.click('move', '1');
  assert.equal(words(p.part('aftergain').innerHTML), '+44.27 GB in days 15–21');
  assert.match(words(p.part('aftersay').innerHTML), /5 more days/);
  assert.deepEqual(p.host.querySelectorAll('[data-after][aria-pressed]').slice(-2).map(b => b.attrs['aria-pressed']), ['false', 'true']);
  p.click('move', '0');
  assert.equal(words(p.part('aftergain').innerHTML), '+0.00 GB in days 15–21');

  // Leave and come back with the SAME permission: the notice again, nothing real on screen.
  p.host.innerHTML = '<p>some other page</p>';
  p.world.renderAfter(p.host, facts.version, clone(OPEN));
  assert.match(words(p.host.html), /Before you look/);
  assert.doesNotMatch(p.host.html, /afterstrip|<svg/);
  nothingReal(p.host.html, 'back on the notice');

  // Leave and come back with NO permission (the forecast was reset in between):
  // the earlier permission is gone, and the named example cannot be reached.
  p.host.innerHTML = '<p>the Challenge, forecast reset</p>';
  p.world.renderAfter(p.host, facts.version);
  assert.match(words(p.host.html), /Before you look/);
  p.click('example'); p.click('show'); p.click('example'); p.click('move', '1'); p.click('example');
  nothingReal(p.host.html, 'a return visit without permission');
  for (const id of ['aftergain', 'aftercash', 'afterstrip', 'aftersay']) nothingReal(p.part(id).innerHTML || '', id + ' on return');
  assert.doesNotMatch(p.host.html, /data-after="example"/);
  assert.match(words(p.host.html), /Move one HNT from Demo A to Demo B/);

  // And with permission for other rounds only.
  p.world.renderAfter(p.host, facts.version, clone(OTHER));
  p.click('show'); p.click('example');
  nothingReal(p.host.html, 'permission for other rounds');

  assert.deepEqual(p.asked, ['weekthree.json'], 'the numbers file is asked for once');
  assert.deepEqual(p.touched, [], 'the replay files never touched browser storage');
});

test('the browser part fails safe: no file, wrong dataset, or the visitor has moved on', async () => {
  const offline = standIn({fail: true});
  offline.world.renderAfter(offline.host, facts.version, clone(OPEN));
  await offline.settle();
  assert.match(words(offline.host.html), /could not load/);
  assert.match(offline.host.html, /href="#draft"/);
  offline.click('show'); offline.slide(21); offline.click('example');
  assert.doesNotMatch(offline.host.html, /<svg/);

  const stale = standIn({json: {...clone(facts), version: 'another-dataset'}});
  stale.world.renderAfter(stale.host, facts.version, clone(OPEN));
  await stale.settle();
  assert.match(words(stale.host.html), /could not load/);

  const bad = standIn({json: {plans: []}});
  bad.world.renderAfter(bad.host, facts.version);
  await bad.settle();
  assert.match(words(bad.host.html), /could not load/);

  // The file arrives after the visitor went back to the Challenge: that page is left alone.
  const gone = standIn();
  gone.world.renderAfter(gone.host, facts.version);
  gone.host.innerHTML = '<section id="overview">the board</section>';
  await gone.settle();
  assert.equal(gone.host.html, '<section id="overview">the board</section>');
  for (const p of [offline, stale, bad, gone]) assert.deepEqual(p.touched, []);
});

// ---------------------------------------------------------------- how the app reaches it

test('the app opens the replay as its own page and offers it on the first screen', () => {
  const app = dist('app.js'), page = dist('index.html');
  assert.match(app, /\['lab','learn','draft','after'\]/, 'a fourth page name');
  // The replay is handed the page, the dataset name and the list of revealed boards. Nothing else.
  assert.match(app, /page==='after'\)\s*renderAfter\(main,data\.version,\{version:data\.version,revealed:revealedBoards\(\)\}\)/);
  assert.equal(count(app, /renderAfter\(/g), 1);
  // The older pages are all still routed.
  for (const call of ['drawDraft()', 'renderLab()', 'renderLearn()']) assert.ok(app.includes(call), call);
  // The first screen carries a plain link and no result.
  const entry = app.match(/<div class="afterentry">.*?<\/div>/)[0];
  assert.match(entry, /<a class="quiet" href="#after">What happens after day 14\?/);
  assert.match(words(entry), /Optional/);
  const rest = entry.replace('What happens after day 14?', '').replace(/ico\([^)]*\)/, '');
  assert.doesNotMatch(rest, /\d|GB|HNT|Flint|Quartz|online/, 'no figure from the replay on the Challenge screen');
  // Both files are loaded, the plain functions first.
  const order = ['after.js', 'afterview.js'].map(f => page.indexOf('<script src="' + f + '">'));
  assert.ok(order[0] > 0 && order[1] > order[0], 'script tags in index.html');
  // The engine and the saved-game code were not given a way in.
  for (const file of ['engine.js', 'funding.js', 'planner.js', 'policy.js', 'fundview.js', 'planview.js', 'modes.js'])
    assert.doesNotMatch(dist(file), /weekthree|renderAfter|SignalAfter|afterview/, file);
});

test('the styles use the app palette and add no motion', () => {
  const css = dist('style.css');
  const mine = css.slice(css.indexOf('/* Week-three replay'));
  assert.ok(mine.length > 200 && mine.length < css.length, 'a marked block for the replay');
  assert.doesNotMatch(mine, /animation|transition|@keyframes|scroll-behavior/);
  // Colours come from the app's variables. The two written out are ones the app already writes out.
  assert.deepEqual([...new Set(mine.match(/#[0-9a-f]{3,8}\b/gi))].sort(), ['#c9a85c', '#fff']);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)\{\*\{transition:none!important\}\}/);
  // Every class the markup uses that starts with "after" has a rule or is only a hook for scripts.
  const used = new Set([...STATES, ...FORGED].flatMap(s => [...A.page(facts, s).matchAll(/class="([^"]+)"/g)].flatMap(m => m[1].split(' '))).filter(c => c.startsWith('after')));
  for (const c of used) assert.ok(mine.includes('.' + c), 'style for .' + c);
  // No warning is hidden by a style, at any width.
  assert.doesNotMatch(mine, /\.(afterkey|afterhind|afterfake|aftergate|afterhow)[^{]*\{[^}]*display:none/);
});
