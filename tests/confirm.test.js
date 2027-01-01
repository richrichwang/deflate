/* The durable run: one receipt per specification, written as it happens.
   Added for the second independent review, 2026-12-30. Before it, a second
   call of the same run simply ran again and released again (the reviewer's
   "duplicate call"). Every panel, identity and approval here is made up, and
   every receipt is written to a temporary folder. */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const W = require('../research/walkforward.js'), E = require('../research/evaluate.js'), C = require('../research/calendar.js'), K = require('../research/confirm.js');

function make({kind = 'rehearsal', sites = 40} = {}) {
  const days = []; for (let d = '2026-08-09'; d <= '2026-12-20'; d = C.add(d, 1)) days.push(d);
  return W.loadPanel({format: 'signal-panel-2', kind, availability: 'received', revisionsKept: false, provenance: {identity: 'made-up-salt-1', generation: 'made-up-generation-1', snapshots: {example: 'made-up'}, manifest_version: 3}, days,
    sites: Array.from({length: sites}, (_, i) => ({id: 'fake' + String(i).padStart(3, '0'), bytes: days.map((_, j) => (((i + 1) * (j + 1)) % 150 + 1) * 1e8), arrived: days.map((_, j) => j + 2)}))});
}
const small = {...E.PROPOSED.cfg, boardsPerDecision: 2};
const specOf = panel => E.specFor(small, {candidate: 'exact+topup', dates: C.MANIFEST.reserved, identity: 'made-up-salt-1', source: E.expectedSource(panel)});
const entry = (spec, more = {}) => ({spec: spec.sha, actor: 'made-up reviewer (not a person)', date: '2026-12-30', ...more});
const gate = (spec, more) => ({approvals: {format: 'signal-approvals-1', approvals: [entry(spec, more)]}, authorization: {spec: spec.sha, phrase: E.PHRASE}});
const folder = t => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'signal-receipts-')); t.after(() => fs.rmSync(dir, {recursive: true, force: true})); return dir; };
const lines = file => fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));

test('a run leaves one receipt, and the same specification cannot be run twice', t => {
  const dir = folder(t), panel = make(), spec = specOf(panel);
  const run = K.confirm(panel, spec, {...gate(spec), receipts: dir});
  assert.equal(run.state, 'complete');
  assert.equal(run.released.verdict.complete, true);
  const saved = lines(run.receipt);
  assert.deepEqual(saved, run.journal);                              // what is on disk is the journal, entry for entry
  assert.deepEqual([saved[0].type, saved[1].type, saved[saved.length - 1].type], ['started', 'opened', 'released']);
  saved.forEach((e, i) => assert.equal(e.previous, i ? saved[i - 1].hash : null));
  // A receipt holds fingerprints and states: no site name and no traffic figure.
  assert.doesNotMatch(fs.readFileSync(run.receipt, 'utf8'), /fake\d|Bytes|Gb/);
  // The second call stops. The reviewed code ran again and released again.
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir}), /already been run once \(released\)/);
  assert.equal(lines(run.receipt).length, saved.length);             // and the receipt was not touched
  assert.match(lines(path.join(dir, 'refused.jsonl'))[0].why, /already been run once/);
});

test('a refusal uses nothing up: the run can still be made afterwards', t => {
  const dir = folder(t), panel = make(), spec = specOf(panel);
  assert.throws(() => K.confirm(panel, spec, {receipts: dir}), /has not been approved/);
  assert.throws(() => K.confirm(panel, spec, {approvals: gate(spec).approvals, receipts: dir}), /not authorised/);
  assert.equal(K.state(path.join(dir, spec.sha + '.jsonl')).state, 'none');
  assert.equal(lines(path.join(dir, 'refused.jsonl')).length, 2);
  assert.equal(K.confirm(panel, spec, {...gate(spec), receipts: dir}).state, 'complete');
});

test('a run that stops part-way is marked interrupted, is never resumed, and needs a new dated approval to retry', t => {
  const dir = folder(t), panel = make(), spec = specOf(panel);
  // Made-up crash: the process dies as the third decision is written.
  let seen = 0;
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir, observer: e => { if (e.type === 'decision' && ++seen === 3) throw Error('made-up crash'); }}), /made-up crash/);
  const file = path.join(dir, spec.sha + '.jsonl'), broken = K.state(file);
  assert.deepEqual([broken.state, lines(file).filter(e => e.type === 'decision').length, lines(file).some(e => e.type === 'outcome')], ['interrupted', 3, false]);
  // The same approval does not start it again.
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir}), /interrupted\. It is not resumed and not repeated/);
  // A new approval entry that names the interrupted receipt's last hash opens ONE retry, in its own file that points back.
  const again = K.confirm(panel, spec, {...gate(spec, {afterInterrupted: broken.last}), receipts: dir});
  assert.equal(again.state, 'complete');
  assert.equal(path.basename(again.receipt), spec.sha + '.retry.jsonl');
  assert.equal(lines(again.receipt)[0].afterInterrupted, broken.last);
  assert.equal(K.state(file).state, 'interrupted');                  // the interrupted receipt is still there, unchanged
  // Changed 2026-12-30 (recovery gate): the retry completed, so the accurate refusal is "already run once". Before, this said
  // "Another run already holds the receipt", because a retry had one fixed file name and its state was never read.
  assert.throws(() => K.confirm(panel, spec, {...gate(spec, {afterInterrupted: broken.last}), receipts: dir}), /already been run once \(released\)/);
});

test('two runs cannot share a receipt, and an edited receipt is caught', t => {
  const dir = folder(t), panel = make(), spec = specOf(panel), file = path.join(dir, spec.sha + '.jsonl');
  fs.writeFileSync(file, '');                                        // another run has just created it and written nothing yet
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir}), /interrupted/);
  fs.rmSync(file);
  const run = K.confirm(panel, spec, {...gate(spec), receipts: dir}), saved = lines(file);
  saved.splice(3, 1);                                                // one decision removed by hand
  fs.writeFileSync(file, saved.map(e => JSON.stringify(e)).join('\n') + '\n');
  assert.equal(K.state(file).state, 'damaged');
  assert.equal(run.state, 'complete');
});

test('the real run keeps its receipts in one place, is still closed, and a made-up panel cannot write there', t => {
  const panel = make(), spec = specOf(panel);
  assert.throws(() => K.confirm(panel, spec, gate(spec)), /needs a receipt folder of its own/);
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: K.RECEIPTS}), /may not write into the project's receipt folder/);
  // Real history: the caller's approval and folder are both ignored. Nothing is approved, so nothing is created.
  const real = make({kind: 'history'}), rs = specOf(real), dir = folder(t);
  assert.throws(() => K.confirm(real, rs, {...gate(rs), receipts: dir}), /stay closed: this specification has not been approved/);
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.equal(fs.existsSync(K.RECEIPTS), false);
  assert.ok(E.CODE.includes('research/confirm.js'));
});
