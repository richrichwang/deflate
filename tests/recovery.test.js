/* Recovery of the durable run (engineering gate 5), 2026-12-30.

   The first two tests are the permanent regression tests for the two faults
   that tools/review/receipt.cjs demonstrates. Both were run against the
   reviewed code first and their failures saved:
     (a) an interruption at release left a journal marked complete with no
         recoverable result;
     (b) a retry approval appended after an interrupted run was ignored,
         because the first matching approval entry was picked.

   Every panel, identity, approval and receipt here is made up. Every file is
   written to a temporary folder. Nothing touches research/approvals.json or
   research/receipts/. */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), {spawn} = require('node:child_process');
const W = require('../research/walkforward.js'), E = require('../research/evaluate.js'), C = require('../research/calendar.js'), K = require('../research/confirm.js');

function make({kind = 'rehearsal', sites = 40, value = (i, j) => (((i + 1) * (j + 1)) % 150 + 1) * 1e8, dark = null} = {}) {
  const days = []; for (let d = '2026-08-09'; d <= '2026-12-20'; d = C.add(d, 1)) days.push(d);
  const off = dark === null ? -1 : days.indexOf(dark);
  return W.loadPanel({format: 'signal-panel-2', kind, availability: 'received', revisionsKept: false, provenance: {label: 'MADE-UP PANEL', identity: 'made-up-salt-1', generation: 'made-up-generation-1', snapshots: {example: 'made-up'}, manifest_version: 3}, days,
    source: days.map((_, j) => j !== off),
    sites: Array.from({length: sites}, (_, i) => ({id: 'fake' + String(i).padStart(3, '0'), bytes: days.map((_, j) => j === off ? null : value(i, j)), arrived: days.map((_, j) => j + 2)}))});
}
// Decisions already made are kept, so the many runs below do not each solve the same boards again. The cache is keyed by what a decision could see.
const small = {...E.PROPOSED.cfg, boardsPerDecision: 2, cache: new Map()};
const specOf = panel => E.specFor(small, {candidate: 'exact+topup', dates: C.MANIFEST.reserved, identity: 'made-up-salt-1', source: E.expectedSource(panel)});
const entry = (spec, more = {}) => ({spec: spec.sha, actor: 'made-up reviewer (not a person)', date: '2026-12-30', ...more});
const gate = (spec, list = [entry(spec)]) => ({approvals: {format: 'signal-approvals-1', approvals: list}, authorization: {spec: spec.sha, phrase: E.PHRASE}});
const folder = t => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'signal-recovery-')); t.after(() => fs.rmSync(dir, {recursive: true, force: true})); return dir; };
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const crashAt = type => e => { if (e.type === type) throw Error('made-up crash at ' + type); };
const lines = file => fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
const listing = dir => fs.readdirSync(dir).sort(), sorted = list => [...list].sort();
const retryOf = (spec, broken, more = {}) => [entry(spec), entry(spec, {date: '2026-12-31', afterInterrupted: broken.last, ...more})];

// A SECOND PROCESS. The competing-runner tests start this same file again with
// SIGNAL_RECOVERY_CHILD set: it runs one confirm() on the same made-up panel
// in the folder it is given, and prints what happened as one line of JSON.
if (process.env.SIGNAL_RECOVERY_CHILD) {
  const job = JSON.parse(process.env.SIGNAL_RECOVERY_CHILD), panel = make(), spec = specOf(panel), out = {pid: process.pid};
  while (Date.now() < job.startAt) { /* wait for the shared starting moment */ }
  const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  try {
    const run = K.confirm(panel, spec, {...gate(spec), receipts: job.dir, at: point => { if (job.holdAt === point) pause(job.holdMs); }});
    Object.assign(out, {state: run.state, result: run.result.sha256});
  } catch (e) { Object.assign(out, {refused: !!e.refusal, error: e.message}); }
  console.log(JSON.stringify(out));
  return;
}
const child = job => new Promise((done, fail) => {
  const p = spawn(process.execPath, [__filename], {env: {...process.env, SIGNAL_RECOVERY_CHILD: JSON.stringify(job)}, stdio: ['ignore', 'pipe', 'pipe']});
  let text = '', err = '';
  p.stdout.on('data', d => { text += d; }); p.stderr.on('data', d => { err += d; });
  p.on('close', code => { try { done({code, ...JSON.parse(text.trim().split('\n').pop())}); } catch { fail(Error('the second process printed no result: ' + err + text)); } });
});

// ------------------------------------------------------------ the two reproduced faults

test('fault (a): an interruption at release leaves the exact result on disk, and a later call returns those bytes', t => {
  const dir = folder(t), panel = make(), spec = specOf(panel);
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir, observer: crashAt('released')}), /made-up crash at released/);
  const file = path.join(dir, spec.sha + '.jsonl'), state = K.state(file);
  assert.deepEqual([state.state, state.outcome], ['complete', 'released']);
  // The reviewed code stopped here: the journal said "complete, released" and the folder held nothing but the journal.
  const saved = fs.readdirSync(dir).filter(f => f.endsWith('.result.json'));
  assert.equal(saved.length, 1, 'the journal is marked complete, so the result must be on disk: ' + fs.readdirSync(dir).join(', '));
  const bytes = fs.readFileSync(path.join(dir, saved[0])), back = K.retrieve(spec.sha, {receipts: dir});
  assert.ok(Buffer.isBuffer(back.bytes) && back.bytes.equals(bytes));          // the exact saved bytes
  assert.equal(back.sha256, sha256(bytes));
  assert.equal(JSON.parse(bytes).released.verdict.complete, true);
});

test('fault (b): an appended retry approval is resolved by its own dated link, not by the first matching entry', t => {
  const dir = folder(t), panel = make(), spec = specOf(panel);
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir, observer: crashAt('decision')}), /made-up crash at decision/);
  const broken = K.state(path.join(dir, spec.sha + '.jsonl'));
  assert.equal(broken.state, 'interrupted');
  // The approval record is appended to, as a real record would be: the original entry stays first.
  const appended = [entry(spec), entry(spec, {date: '2026-12-31', afterInterrupted: broken.last})];
  // The reviewed code picked the first entry (the original), found no link in it, and refused the retry.
  const again = K.confirm(panel, spec, {...gate(spec, appended), receipts: dir});
  assert.equal(again.state, 'complete');
  const head = fs.readFileSync(again.receipt, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))[0];
  assert.deepEqual([head.afterInterrupted, head.approvedOn], [broken.last, '2026-12-31']);   // the retry's own entry, with its own date
});

// ------------------------------------------------------------ an interruption at every transition

// One uninterrupted run, for comparison: the bytes a complete run of this made-up panel saves.
let reference = null;
const referenceBytes = () => {
  if (reference) return reference;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'signal-recovery-ref-'));
  try { const panel = make(), spec = specOf(panel), run = K.confirm(panel, spec, {...gate(spec), receipts: dir}); reference = fs.readFileSync(run.result.file); }
  finally { fs.rmSync(dir, {recursive: true, force: true}); }
  return reference;
};

for (const point of K.TRANSITIONS) test('interrupted at "' + point + '": ' + (point === 'completed' ? 'the saved bytes come back and nothing is scored again' : 'not complete, not resumed, and one dated retry gives the full result'), t => {
  const dir = folder(t), panel = make(), spec = specOf(panel), file = path.join(dir, spec.sha + '.jsonl');
  let hit = 0;
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir, at: p => { if (p === point && !hit++) throw Error('made-up crash at ' + point); }}), /made-up crash at /);
  assert.equal(hit, 1, 'the run passed through "' + point + '"');
  const after = K.state(file), bytes = fs.readFileSync(file), files = listing(dir);
  if (point === 'completed') {
    // After release: complete, and the saved bytes are exactly what an uninterrupted run saves.
    assert.deepEqual([after.state, after.outcome], ['complete', 'released']);
    const back = K.retrieve(spec.sha, {receipts: dir});
    assert.ok(back.bytes.equals(referenceBytes()), 'byte for byte the result of an uninterrupted run');
    assert.equal(back.sha256, lines(file).pop().result.sha256);
    // retrieve() takes no panel at all, so it cannot have scored anything. confirm() refuses to run again, link or no link.
    assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir}), /already been run once \(released\)/);
    assert.throws(() => K.confirm(panel, spec, {...gate(spec, retryOf(spec, after)), receipts: dir}), /already been run once \(released\)/);
    assert.ok(fs.readFileSync(file).equals(bytes));
    return;
  }
  // Before the completion mark: the record is not complete and no result is handed out, whatever is already on disk.
  assert.deepEqual([after.state, after.outcome], ['interrupted', null]);
  assert.equal(lines(file).some(e => e.type === 'released' || e.type === 'withheld'), false);
  assert.throws(() => K.retrieve(spec.sha, {receipts: dir}), /did not complete, so it has no released result/);
  assert.equal(files.includes(spec.sha + '.result.json'), ['saved', 'verified', 'staged'].includes(point), 'the result file exists only once it was saved');
  // No automatic retry, and the stale record is not broken: it is byte for byte what the interrupted run left.
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir}), /interrupted\. It is not resumed and not repeated/);
  assert.ok(fs.readFileSync(file).equals(bytes));
  assert.deepEqual(listing(dir).filter(f => f !== 'refused.jsonl'), files);
  // One dated approval entry that names this record's last hash opens one retry, which gives the full result.
  const again = K.confirm(panel, spec, {...gate(spec, retryOf(spec, after)), receipts: dir});
  assert.deepEqual([again.state, path.basename(again.receipt)], ['complete', spec.sha + '.retry.jsonl']);
  assert.ok(K.retrieve(spec.sha, {receipts: dir}).bytes.equals(referenceBytes()));
  assert.ok(fs.readFileSync(file).equals(bytes), 'the interrupted record is kept as it was');
});

test('the order of a run: reserved first, result saved and read back before the completion entry, which carries its checksum', t => {
  const dir = folder(t), panel = make(), spec = specOf(panel), seen = [];
  const run = K.confirm(panel, spec, {...gate(spec), receipts: dir, at: p => {
    // What is on disk at each point, as another process would see it.
    seen.push([p, K.state(path.join(dir, spec.sha + '.jsonl')).state, fs.existsSync(path.join(dir, spec.sha + '.result.json'))]);
  }});
  const points = seen.map(x => x[0]);
  assert.deepEqual([...new Set(points)], [...K.TRANSITIONS]);                 // every transition, in the written order
  assert.equal(points[0], 'reserved');
  for (const [p, state, saved] of seen) {
    assert.equal(state, p === 'completed' ? 'complete' : 'interrupted', p);    // never "complete" before the completion mark
    assert.equal(saved, ['saved', 'verified', 'staged', 'completed'].includes(p), p);
  }
  const journal = lines(run.receipt), last = journal[journal.length - 1], bytes = fs.readFileSync(run.result.file);
  assert.deepEqual(journal.slice(-3).map(e => e.type), ['saved', 'verified', 'released']);
  assert.deepEqual(last.result, {file: spec.sha + '.result.json', sha256: sha256(bytes), size: bytes.length});
  assert.equal(journal[journal.length - 3].result, sha256(bytes));
  assert.equal(fs.statSync(run.result.file).mode & 0o077, 0);                  // private: the owner only
  assert.deepEqual(listing(dir), sorted([spec.sha + '.jsonl', spec.sha + '.result.json']));      // no temporary file is left behind
  const saved = JSON.parse(bytes);
  assert.deepEqual([saved.format, saved.outcome, saved.spec, saved.released.verdict.complete], ['signal-result-1', 'released', spec.sha, true]);
});

test('a withheld run saves its withholding decision the same way, with no comparative number in it', t => {
  const dir = folder(t), panel = make({dark: '2026-12-10'}), spec = specOf(panel);
  const run = K.confirm(panel, spec, {...gate(spec), receipts: dir});
  assert.deepEqual([run.state, run.released], ['complete', null]);
  const back = K.retrieve(spec.sha, {receipts: dir}), saved = JSON.parse(back.bytes);
  assert.deepEqual([back.outcome, saved.outcome, saved.released], ['withheld', 'withheld', null]);
  assert.match(saved.withheld.join(' | '), /2026-11-30 was not scored/);
  assert.deepEqual(Object.keys(saved).sort(), ['diagnostics', 'format', 'outcome', 'released', 'spec', 'withheld']);
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir}), /already been run once \(withheld\)/);
});

// ------------------------------------------------------------ retries are found by their link, and only by it

test('a retry needs exactly one dated entry that names the last hash of the interrupted record', t => {
  const dir = folder(t), panel = make(), spec = specOf(panel), file = path.join(dir, spec.sha + '.jsonl');
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir, observer: crashAt('outcome')}), /made-up crash/);
  const broken = K.state(file), bytes = fs.readFileSync(file), refused = why => list => {
    assert.throws(() => K.confirm(panel, spec, {...gate(spec, list), receipts: dir}), why);
    assert.ok(fs.readFileSync(file).equals(bytes));
    assert.deepEqual(listing(dir), sorted(['refused.jsonl', spec.sha + '.jsonl']));    // nothing was opened and nothing was used up
  };
  const first = lines(file)[0].hash;
  refused(/not resumed and not repeated/)([entry(spec)]);                              // the same approval again: an automatic retry
  refused(/not resumed and not repeated/)([entry(spec), entry(spec, {date: '2026-12-31'})]);                        // a second plain entry names nothing
  refused(/not resumed and not repeated/)([entry(spec), entry(spec, {date: '2026-12-31', afterInterrupted: first})]);   // names an entry, but not the last one
  refused(/not resumed and not repeated/)([entry(spec), entry(spec, {date: '2026-12-31', afterInterrupted: '0'.repeat(64)})]);
  refused(/not resumed and not repeated/)([entry(spec), {spec: spec.sha, afterInterrupted: broken.last}]);             // the link is there but the entry says neither who nor when
  // Two entries that name the same interrupted record: ambiguous, so neither opens anything.
  refused(/Two approval entries name the same interrupted run/)([entry(spec), entry(spec, {date: '2026-12-31', afterInterrupted: broken.last}), entry(spec, {date: '2027-01-02', afterInterrupted: broken.last})]);
  // The one good link. Its position in the record does not matter: it is found by the hash it names.
  const run = K.confirm(panel, spec, {...gate(spec, [entry(spec, {date: '2027-01-03', afterInterrupted: '1'.repeat(64)}), entry(spec), entry(spec, {date: '2026-12-31', afterInterrupted: broken.last})]), receipts: dir});
  assert.deepEqual([run.state, lines(run.receipt)[0].approvedOn, lines(run.receipt)[0].afterInterrupted], ['complete', '2026-12-31', broken.last]);
});

test('a retry that is itself interrupted is retried by a link to ITS last hash, and a link with no record opens nothing', t => {
  const dir = folder(t), panel = make(), spec = specOf(panel);
  // An entry that names an interrupted run cannot open a first run: there is no such record in the folder.
  assert.throws(() => K.confirm(panel, spec, {...gate(spec, [entry(spec, {afterInterrupted: 'a'.repeat(64)})]), receipts: dir}), /names an interrupted run, and this folder holds no record of one/);
  assert.deepEqual(listing(dir), ['refused.jsonl']);
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir, observer: crashAt('manifest')}), /made-up crash/);
  const one = K.state(path.join(dir, spec.sha + '.jsonl'));
  assert.throws(() => K.confirm(panel, spec, {...gate(spec, retryOf(spec, one)), receipts: dir, observer: crashAt('decision')}), /made-up crash/);
  const two = K.state(path.join(dir, spec.sha + '.retry.jsonl'));
  assert.equal(two.state, 'interrupted');
  // The old link is used up: it names the first record, and the first record is no longer the current one.
  assert.throws(() => K.confirm(panel, spec, {...gate(spec, retryOf(spec, one)), receipts: dir}), /not resumed and not repeated/);
  const list = [...retryOf(spec, one), entry(spec, {date: '2027-01-02', afterInterrupted: two.last})];
  const run = K.confirm(panel, spec, {...gate(spec, list), receipts: dir});
  assert.deepEqual([run.state, path.basename(run.receipt), lines(run.receipt)[0].afterInterrupted], ['complete', spec.sha + '.retry-2.jsonl', two.last]);
  assert.deepEqual(K.chain(dir, spec.sha).records.map(r => r.state), ['interrupted', 'interrupted', 'complete']);
  assert.ok(K.retrieve(spec.sha, {receipts: dir}).bytes.equals(referenceBytes()));
});

test('a run that was replaced by a retry while it was still going cannot mark itself complete', t => {
  const dir = folder(t), panel = make(), spec = specOf(panel), file = path.join(dir, spec.sha + '.jsonl');
  let retried = null;
  // The first run is slow, not dead. While it sits at "verified", a retry is approved against its record and completes.
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir, at: p => {
    if (p === 'verified' && !retried) retried = K.confirm(panel, spec, {...gate(spec, retryOf(spec, K.state(file))), receipts: dir});
  }}), /superseded\. It is not marked complete/);
  assert.equal(retried.state, 'complete');
  assert.deepEqual(K.chain(dir, spec.sha).records.map(r => r.state), ['interrupted', 'complete']);   // one result, from one run
  assert.equal(K.retrieve(spec.sha, {receipts: dir}).record, retried.receipt);
});

// ------------------------------------------------------------ corrupt records

test('a corrupt record is refused: a bad line, a broken chain, a result that changed or is gone', t => {
  const panel = make(), spec = specOf(panel);
  const fresh = (stopAt = null) => {
    const dir = folder(t), file = path.join(dir, spec.sha + '.jsonl');
    if (stopAt) assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir, observer: crashAt(stopAt)}), /made-up crash/);
    else K.confirm(panel, spec, {...gate(spec), receipts: dir});
    return {dir, file, result: path.join(dir, spec.sha + '.result.json')};
  };
  const refusedEverywhere = ({dir, file}, why) => {
    const s = K.state(file);
    assert.deepEqual([s.state, s.last], ['damaged', null]);
    assert.match(s.why, why);
    const bytes = fs.readFileSync(file), link = [entry(spec), entry(spec, {date: '2026-12-31', afterInterrupted: lines0(file)})];
    assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir}), /is damaged .*Nothing is run, and nothing is repaired automatically/);
    assert.throws(() => K.confirm(panel, spec, {...gate(spec, link), receipts: dir}), /is damaged/);
    assert.throws(() => K.retrieve(spec.sha, {receipts: dir}), /is damaged .*No result is returned/);
    assert.ok(fs.readFileSync(file).equals(bytes));                             // and nothing repaired it
  };
  // The last hash a careless reader might still find in a damaged record. A link to it opens nothing.
  const lines0 = file => { const good = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); return good.length ? good[good.length - 1].hash : null; };

  // A line that is not a whole entry, in the middle and at the end (a write cut short).
  let x = fresh('outcome'), text = fs.readFileSync(x.file, 'utf8').split('\n');
  fs.writeFileSync(x.file, [...text.slice(0, 3), '{"type":"decision","da', ...text.slice(3)].join('\n'));
  refusedEverywhere(x, /line 4 is not a whole entry/);
  x = fresh('outcome'); text = fs.readFileSync(x.file, 'utf8');
  fs.writeFileSync(x.file, text.slice(0, text.length - 40));
  refusedEverywhere(x, /is not a whole entry/);
  x = fresh('outcome'); fs.appendFileSync(x.file, '[1,2,3]\n');
  refusedEverywhere(x, /is not a whole entry/);
  // A broken hash chain: an entry removed, an entry edited, two entries swapped.
  x = fresh('outcome'); let all = lines(x.file);
  fs.writeFileSync(x.file, all.filter((_, i) => i !== 3).map(e => JSON.stringify(e)).join('\n') + '\n');
  refusedEverywhere(x, /does not follow from the one before/);
  x = fresh('outcome'); all = lines(x.file); all[2] = {...all[2], date: '2026-10-06'};
  fs.writeFileSync(x.file, all.map(e => JSON.stringify(e)).join('\n') + '\n');
  refusedEverywhere(x, /entry 3 does not follow/);
  x = fresh('outcome'); all = lines(x.file); [all[2], all[3]] = [all[3], all[2]];
  fs.writeFileSync(x.file, all.map(e => JSON.stringify(e)).join('\n') + '\n');
  refusedEverywhere(x, /does not follow from the one before/);
  // A complete record whose result no longer matches: one byte changed, the same length; then gone.
  x = fresh(); const saved = fs.readFileSync(x.result);
  saved[saved.length - 10] ^= 1; fs.writeFileSync(x.result, saved);
  refusedEverywhere(x, /does not match the checksum in the completion entry/);
  x = fresh(); fs.rmSync(x.result);
  refusedEverywhere(x, /its saved result is missing/);
  // A completion entry that names no result (what the reviewed code wrote) is not a completed run.
  x = fresh(); all = lines(x.file); const {result, hash, ...body} = all[all.length - 1];
  all[all.length - 1] = {...body, hash: require('../research/lib.js').digest(body)};
  fs.writeFileSync(x.file, all.map(e => JSON.stringify(e)).join('\n') + '\n');
  refusedEverywhere(x, /marked complete but names no saved result/);
  // Something appended after completion, and a stray record that no chain of retries explains.
  x = fresh(); all = lines(x.file); const extra = {type: 'outcome', spec: spec.sha, previous: all[all.length - 1].hash};
  fs.appendFileSync(x.file, JSON.stringify({...extra, hash: require('../research/lib.js').digest(extra)}) + '\n');
  refusedEverywhere(x, /entries after the completion entry/);
  x = fresh('outcome'); fs.copyFileSync(x.file, path.join(x.dir, spec.sha + '.retry-3.jsonl'));
  assert.throws(() => K.confirm(panel, spec, {...gate(spec, retryOf(spec, K.state(x.file))), receipts: x.dir}), /is damaged \(the folder holds a run record that is not part of the chain/);
  // A retry record that points somewhere else than the last entry of the record before it.
  x = fresh('outcome'); fs.copyFileSync(x.file, path.join(x.dir, spec.sha + '.retry.jsonl'));
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: x.dir}), /is damaged \(.*does not point at the last entry of the interrupted record before it/);
});

// ------------------------------------------------------------ a simultaneous runner

test('a second call while a run holds its record is refused, uses nothing up and does not disturb the first', t => {
  const dir = folder(t), panel = make(), spec = specOf(panel), file = path.join(dir, spec.sha + '.jsonl'), inner = [];
  const run = K.confirm(panel, spec, {...gate(spec), receipts: dir, at: p => {
    if (p !== 'reserved' && p !== 'manifest' && p !== 'staged') return;
    const before = fs.readFileSync(file);
    try { K.confirm(panel, spec, {...gate(spec), receipts: dir}); inner.push('ran'); } catch (e) { inner.push(e.refusal ? e.message : 'not a refusal: ' + e.message); }
    assert.ok(fs.readFileSync(file).equals(before));
  }});
  assert.equal(inner.length, 3);
  for (const why of inner) assert.match(why, /in progress or was interrupted\. It is not resumed and not repeated/);
  assert.deepEqual([run.state, K.state(file).state], ['complete', 'complete']);
  assert.equal(lines(path.join(dir, 'refused.jsonl')).length, 3);
  assert.ok(K.retrieve(spec.sha, {receipts: dir}).bytes.equals(referenceBytes()));
});

test('two reservations of one specification: the second is refused, and only the holder of the token can run', t => {
  const dir = folder(t), panel = make(), spec = specOf(panel), opt = {...gate(spec), receipts: dir, kind: 'rehearsal'};
  assert.throws(() => K.reserve(spec, {receipts: dir, kind: 'rehearsal'}), /has not been approved/);       // refused before anything is reserved
  assert.deepEqual(listing(dir), ['refused.jsonl']);
  const held = K.reserve(spec, opt), file = path.join(dir, spec.sha + '.jsonl'), bytes = fs.readFileSync(file);
  assert.deepEqual([held.record, K.state(file).state, lines(file).length, lines(file)[0].hash], [file, 'interrupted', 1, held.hash]);
  assert.doesNotMatch(bytes.toString(), new RegExp(held.token));                // the record holds a fingerprint of the token, never the token
  assert.throws(() => K.reserve(spec, opt), /in progress or was interrupted/);
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir}), /in progress or was interrupted/);                    // no reservation: an ordinary second runner
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir, reservation: {record: held.record, token: 'f'.repeat(64)}}), /not the open reservation/);
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir, reservation: {record: path.join(dir, 'other.jsonl'), token: held.token}}), /not the open reservation/);
  assert.throws(() => K.confirm(make({kind: 'fixture'}), specOf(make({kind: 'fixture'})), {...gate(spec), receipts: dir, reservation: held}), /not the open reservation/);
  assert.ok(fs.readFileSync(file).equals(bytes));                               // five refusals and the reservation is untouched
  const run = K.confirm(panel, spec, {...gate(spec), receipts: dir, reservation: held});
  assert.deepEqual([run.state, lines(file)[0].hash], ['complete', held.hash]);
  // A reservation is good for one run.
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir, reservation: held}), /not the open reservation/);
});

test('really racing: four processes start one run in one folder, and exactly one runs', async t => {
  const dir = folder(t), spec = specOf(make()), startAt = Date.now() + 1500;
  const out = await Promise.all([1, 2, 3, 4].map(() => child({dir, startAt})));
  const won = out.filter(o => o.state === 'complete'), lost = out.filter(o => o.refused);
  assert.deepEqual([won.length, lost.length], [1, 3], JSON.stringify(out));
  for (const o of lost) assert.match(o.error, /Another run already holds the run record|in progress or was interrupted/);
  assert.equal(new Set(out.map(o => o.pid)).size, 4);                           // four separate processes
  // One record, one result, three refusals listed, and the record is whole.
  assert.deepEqual(listing(dir), sorted(['refused.jsonl', spec.sha + '.jsonl', spec.sha + '.result.json']));
  assert.equal(lines(path.join(dir, 'refused.jsonl')).length, 3);
  const back = K.retrieve(spec.sha, {receipts: dir});
  assert.equal(back.sha256, won[0].result);
  assert.ok(back.bytes.equals(referenceBytes()));
});

test('a process that holds the record keeps it: a call from another process is refused meanwhile, and a stale record is never broken', async t => {
  const dir = folder(t), panel = make(), spec = specOf(panel), file = path.join(dir, spec.sha + '.jsonl');
  const holder = child({dir, startAt: 0, holdAt: 'reserved', holdMs: 2500});
  while (!fs.existsSync(file)) await new Promise(r => setTimeout(r, 20));       // the other process has reserved, and is now waiting
  const held = fs.readFileSync(file);
  assert.equal(K.state(file).state, 'interrupted');                             // from outside, a held record and a dead one look the same
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir}), /in progress or was interrupted\. It is not resumed and not repeated, and its record is never broken automatically/);
  assert.throws(() => K.retrieve(spec.sha, {receipts: dir}), /did not complete/);
  assert.ok(fs.readFileSync(file).equals(held));
  const done = await holder;
  assert.equal(done.state, 'complete', JSON.stringify(done));                   // the holder was not disturbed
  assert.equal(K.retrieve(spec.sha, {receipts: dir}).sha256, done.result);
});

// ------------------------------------------------------------ no number before release

// A made-up panel from the project's fixture generator: every date gives a different figure with digits of its own,
// so a leaked figure cannot be mistaken for a round number. `dark` takes the usage source away from one day.
function rich({dark = null} = {}) {
  const raw = require('../research/fixtures.js').makePanel(5, {sites: 60, weeks: 20, gapDay: -1, start: '2026-08-03', missing: 0, late: 0, quiet: 0});
  raw.provenance = {...raw.provenance, label: 'MADE-UP PANEL', identity: 'made-up-salt-1', generation: 'made-up-generation-1', snapshots: {example: 'made-up'}, manifest_version: 3};
  if (dark) { const d = raw.days.indexOf(dark); raw.source[d] = false; raw.sites.forEach(x => { x.bytes[d] = null; }); }
  return W.loadPanel(raw);
}
// Every figure in a result, as the pieces of text it could be printed as.
function figures(value, out = new Set()) {
  if (Array.isArray(value)) value.forEach(v => figures(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach(v => figures(v, out));
  else if (typeof value === 'number' && Number.isFinite(value)) {
    const a = Math.abs(value), whole = Number.isInteger(a);
    if (whole && a < 1000) return out;                                           // a count of boards or dates is not a figure of the result
    for (const text of whole ? [String(a), (a / 1e9).toFixed(2), (a / 1e9).toFixed(3)] : [String(a), a.toFixed(2), a.toFixed(3)])
      if (text.replace(/\D/g, '').replace(/^0+/, '').length >= 4) out.add(text);
  } else if (typeof value === 'string' && /^-?\d{4,}$/.test(value)) out.add(value.replace('-', ''));
  return out;
}
// A line with the things that are allowed to hold digits taken out: fingerprints, dates and times.
const bare = line => line.replace(/[0-9a-f]{64}/g, '#').replace(/\d{4}-\d\d-\d\d(T[\d:.]+Z)?/g, '@');
const KEYS = {started: ['afterInterrupted', 'approvedBy', 'approvedOn', 'at', 'holder', 'kind'], opened: ['approvedBy', 'code', 'dates', 'kind', 'settings', 'source'],
  decision: ['date', 'decision', 'inputs', 'lastHistoryDay', 'roster', 'skipped'], missing: ['date', 'why'], manifest: ['boards', 'digest', 'expected'], outcome: ['date', 'state', 'why'],
  saved: ['result', 'size'], verified: ['result'], released: ['reasons', 'result'], withheld: ['reasons', 'result']};

test('no figure of the result is written anywhere before the release entry: not in the journal, a progress line or an error', t => {
  const dir = folder(t), panel = rich(), spec = specOf(panel), progress = [], before = [];
  const run = K.confirm(panel, spec, {...gate(spec), receipts: dir, observer: e => {
    progress.push(K.describe(e));
    // What is on disk at this moment, as it would be found after a crash right here.
    if (e.type !== 'released') before.push(fs.readFileSync(path.join(dir, spec.sha + '.jsonl'), 'utf8'));
  }});
  const found = figures(run.released);
  assert.ok(found.size > 40 && found.has(run.released.decision.pooledBytes.replace('-', '')), 'the result holds figures to look for');
  const journal = lines(run.receipt), early = journal.filter(e => e.type !== 'released');
  assert.equal(early.length, journal.length - 1);
  // Every journal entry holds only the fields listed above: fingerprints, dates, states and counts of boards.
  for (const e of journal) assert.deepEqual(Object.keys(e).filter(k => !['type', 'spec', 'previous', 'hash'].includes(k)).sort(), KEYS[e.type], e.type);
  const text = [...before, ...early.map(e => JSON.stringify(e)), ...progress].map(bare).join('\n');
  for (const f of found) assert.equal(text.includes(f), false, 'the figure ' + f + ' was written before release');
  assert.doesNotMatch(text, /\d\.\d/);                                           // and no decimal number at all
  // The check itself works: the saved result does hold those figures.
  assert.ok([...found].some(f => fs.readFileSync(run.result.file, 'utf8').includes(f)));
});

test('a run that fails after outcomes were opened leaks no partial figure: the journal, the folder and the error stay clean', t => {
  // What four complete dates of this made-up panel would show. The failed run below scores the same four before it stops.
  const full = rich(), fullSpec = specOf(full), whole = E.sequence(full, fullSpec, gate(fullSpec)).released;
  const partial = figures([whole.decision.byDate.slice(0, 4).map(d => [d.bytes, d.carryBytes]), whole.policies['exact+topup'].periods.slice(0, 4)]);
  assert.ok(partial.size >= 8, 'four scored dates give figures to look for: ' + [...partial].join(' '));
  const clean = (dir, messages) => {
    const text = [...fs.readdirSync(dir).map(f => fs.readFileSync(path.join(dir, f), 'utf8')), ...messages].map(bare).join('\n');
    for (const f of partial) assert.equal(text.includes(f), false, 'the partial figure ' + f + ' leaked');
  };
  // 1. The last date cannot be scored: the run completes as withheld. Its saved decision names the reason and no number.
  let dir = folder(t), panel = rich({dark: '2026-12-10'}), spec = specOf(panel), progress = [];
  const run = K.confirm(panel, spec, {...gate(spec), receipts: dir, observer: e => progress.push(K.describe(e))});
  assert.equal(run.released, null);
  assert.match(progress[progress.length - 1], /^withheld: 2026-11-30 was not scored/);
  clean(dir, progress);
  // 2. The scorer breaks while reading the fourth outcome, with a message that carries a figure. The message is not passed on.
  dir = folder(t); panel = rich(); spec = specOf(panel);
  const reader = E.reader(panel), real = reader.outcome, leak = [...partial][0];
  let n = 0; reader.outcome = date => { if (++n === 4) throw RangeError('made-up fault: the pooled difference so far is ' + leak + ' bytes'); return real(date); };
  let message = null;
  try { K.confirm(reader, spec, {...gate(spec), receipts: dir}); } catch (e) { message = e.message; }
  assert.match(message, /stopped after the outcomes were opened \(RangeError, after the "outcome" entry\)\. Its record is interrupted/);
  assert.equal(message.includes(leak), false);
  assert.equal(K.state(path.join(dir, spec.sha + '.jsonl')).state, 'interrupted');
  clean(dir, [message]);
  // An error BEFORE any outcome is opened cannot carry a result, and is passed on unchanged so the cause can be read.
  dir = folder(t); const early = E.reader(panel), prefix = early.prefix;
  early.prefix = date => { if (date === '2026-11-02') throw RangeError('made-up fault while deciding'); return prefix(date); };
  assert.throws(() => K.confirm(early, spec, {...gate(spec), receipts: dir}), /^RangeError: made-up fault while deciding$/);
});

// ------------------------------------------------------------ the checks before the completion mark

test('a result that does not read back as it was written is never marked complete', t => {
  const dir = folder(t), panel = make(), spec = specOf(panel), file = path.join(dir, spec.sha + '.jsonl'), result = path.join(dir, spec.sha + '.result.json');
  // Between the write and the check, one byte of the saved result changes (a bad disk, another program).
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir, at: p => {
    if (p !== 'saved') return;
    const bytes = fs.readFileSync(result); bytes[bytes.length - 10] ^= 1; fs.writeFileSync(result, bytes);
  }}), /saved result did not read back as it was written\. The run is not marked complete/);
  assert.deepEqual([K.state(file).state, lines(file).map(e => e.type).slice(-1)[0]], ['interrupted', 'saved']);
  assert.throws(() => K.retrieve(spec.sha, {receipts: dir}), /did not complete/);
});

test('a run record that was altered while the run was going is never marked complete', t => {
  const dir = folder(t), panel = make(), spec = specOf(panel), file = path.join(dir, spec.sha + '.jsonl');
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir, at: p => {
    if (p !== 'verified') return;
    const kept = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
    fs.writeFileSync(file, kept.filter((_, i) => i !== 2).join('\n') + '\n');           // one entry taken out behind the run's back
  }}), /run record on disk is not the journal this run wrote\. The run is not marked complete/);
  assert.equal(lines(file).some(e => e.type === 'released'), false);
  assert.equal(K.state(file).state, 'damaged');
});

test('a reservation that a run has already started under is not used again', t => {
  const dir = folder(t), panel = make(), spec = specOf(panel), opt = {...gate(spec), receipts: dir, kind: 'rehearsal'};
  const held = K.reserve(spec, opt), file = held.record;
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir, reservation: held, observer: crashAt('decision')}), /made-up crash/);
  const after = K.state(file), bytes = fs.readFileSync(file);
  assert.deepEqual([after.state, after.entries > 1], ['interrupted', true]);
  // The token is right and the record is the current one, but it has moved on: it holds entries of a run.
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir, reservation: held}), /not the open reservation of this specification/);
  assert.ok(fs.readFileSync(file).equals(bytes));
});

test('a panel that is refused under a reservation leaves the reservation exactly as it was', t => {
  const dir = folder(t), panel = make(), spec = specOf(panel), held = K.reserve(spec, {...gate(spec), receipts: dir, kind: 'rehearsal'}), bytes = fs.readFileSync(held.record);
  // Another generation of the source, and a panel sampled with another salt: refused before the record is touched.
  const other = W.loadPanel({...JSON.parse(JSON.stringify({format: panel.format, kind: panel.kind, availability: panel.availability, revisionsKept: panel.revisionsKept, days: panel.days, sites: panel.sites})),
    provenance: {...panel.provenance, generation: 'made-up-generation-2'}});
  assert.throws(() => K.confirm(other, spec, {...gate(spec), receipts: dir, reservation: held}), /not the source this specification names/);
  assert.throws(() => K.confirm(panel, spec, {approvals: gate(spec).approvals, receipts: dir, reservation: held}), /not authorised/);
  assert.ok(fs.readFileSync(held.record).equals(bytes));
  assert.equal(lines(path.join(dir, 'refused.jsonl')).length, 2);
  assert.equal(K.confirm(panel, spec, {...gate(spec), receipts: dir, reservation: held}).state, 'complete');
});

test('two runners that both find the folder empty: the one that loses the record is refused, and changes nothing', t => {
  const dir = folder(t), panel = make(), spec = specOf(panel), file = path.join(dir, spec.sha + '.jsonl'), link = fs.linkSync;
  // Both runners passed every check and found no record. Just before this one claims the record, the other one does.
  let other = null;
  fs.linkSync = (from, to) => { fs.copyFileSync(from, to); other = fs.readFileSync(to); return link(from, to); };
  t.after(() => { fs.linkSync = link; });
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir}), /Another run already holds the run record of this specification\. A second run is not started/);
  assert.throws(() => K.reserve(spec, {...gate(spec), receipts: dir, kind: 'rehearsal'}), /in progress or was interrupted/);   // by now the record is there, and that is the answer
  fs.linkSync = link;
  assert.ok(other && fs.readFileSync(file).equals(other));                       // the loser wrote nothing into the winner's record
  assert.deepEqual([K.state(file).state, K.state(file).entries], ['interrupted', 1]);
  assert.deepEqual(fs.readdirSync(dir).filter(f => f.endsWith('.tmp')), []);     // and left nothing behind
  assert.equal(fs.existsSync(path.join(dir, spec.sha + '.result.json')), false);
});

// Added 2026-12-31 after the four-process race above failed once in a full run: a loser looked for the
// record (not there yet), the winner then linked it, and the loser's count of the folder saw one file it
// had not read. It was refused, which is safe, but it was told the record was damaged. This test makes
// that exact interleaving happen every time.
test('a record that appears between two looks at the folder is another run in progress, not damage', t => {
  const elsewhere = folder(t), dir = folder(t), panel = make(), spec = specOf(panel), opt = {...gate(spec), kind: 'rehearsal'};
  K.reserve(spec, {...opt, receipts: elsewhere});                              // a whole, valid record of this specification
  const name = spec.sha + '.jsonl', bytes = fs.readFileSync(path.join(elsewhere, name)), mine = path.join(dir, name);
  const real = fs.existsSync;
  let arrived = false;
  fs.existsSync = file => {
    if (file !== mine || arrived) return real(file);
    arrived = true;                                                             // "not there" for this look, and there straight after
    fs.mkdirSync(dir, {recursive: true}); fs.writeFileSync(mine, bytes);
    return false;
  };
  t.after(() => { fs.existsSync = real; });
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir}), /Another run already holds the run record|in progress or was interrupted/);
  fs.existsSync = real;
  assert.equal(arrived, true);
  assert.ok(fs.readFileSync(mine).equals(bytes));                               // the other run's record is untouched
  // A record that really does not belong is still damage.
  fs.writeFileSync(path.join(dir, spec.sha + '.retry-7.jsonl'), bytes);
  assert.throws(() => K.confirm(panel, spec, {...gate(spec), receipts: dir}), /damaged \(the folder holds a run record that is not part of the chain of retries\)/);
});
