/* Source custody (engineering gate 4), 2026-12-30.

   What a real panel must prove before the reserved run reads it, and what the
   specification checksum binds. Every panel, ledger, hash and identity here is
   invented. Nothing reads .cache/, the sealed block or a real approval.

   The first two tests were run against the reviewed code and their failures
   saved. That code compared two COPIED claims: evaluate.js read the expected
   checksum from pipeline/sealed.json, and trusted whatever `receipt` a panel
   wrote in its own provenance. pipeline/panel.py never wrote that field at
   all (it writes `days_sha256`), so the two contracts did not even meet. */
'use strict';
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), {execFileSync, spawnSync} = require('node:child_process');
const ROOT = path.join(__dirname, '..');
// The same file runs a second time inside a throwaway copy of the project (see `inCopy` below). There it loads the COPY's code.
const HOME = process.env.SIGNAL_CUSTODY_COPY || ROOT;
const L = require(path.join(HOME, 'research/lib.js')), W = require(path.join(HOME, 'research/walkforward.js')), E = require(path.join(HOME, 'research/evaluate.js')),
  C = require(path.join(HOME, 'research/calendar.js')), K = require(path.join(HOME, 'research/confirm.js'));
const sha256 = text => crypto.createHash('sha256').update(text).digest('hex');
const BLOCK = ['2026-10-05', '2026-12-20'];
const INVENTED_PINS = {'hotspots.usage_stats': {id: 'invented1', manifest_list: 'invented'}, 'rewards.data_transfer': {id: 'invented2', manifest_list: 'invented'}};

// An invented panel in the shape pipeline/panel.py exports, on the real calendar. `dark` is a day with no usage file.
function invented({provenance = {}, sites = 48, kind = 'history', dark = null} = {}) {
  const pins = E.pinnedSource(), days = [];
  for (let d = '2026-08-09'; d <= BLOCK[1]; d = C.add(d, 1)) days.push(d);
  const off = dark === null ? -1 : days.indexOf(dark);
  return {format: 'signal-panel-2', kind, availability: 'received', revisionsKept: false,
    provenance: {generation: pins.generation, snapshots: pins.snapshots, manifest_version: pins.manifest, range: [days[0], days[days.length - 1]], identity: 'invented-identity', ...provenance},
    days, source: days.map((_, j) => j !== off), rewards: days.map(() => true),
    sites: Array.from({length: sites}, (_, i) => ({id: 'h' + String(i).padStart(12, '0'), bytes: days.map((_, j) => j === off ? null : (((i + 1) * (j + 1)) % 150 + 1) * 1e8 + i * 7919 + j),
      earlier: i % 7 === 3 ? [{day: 70, bytes: 5, arrived: 71}] : [], arrived: days.map((_, j) => j + (i % 7 === 3 && j === 70 ? 3 : i % 11 === 5 ? 2 : 1))}))};
}
// The invented sealed files behind such a panel: one usage and one payments file for each day of the block.
function inventedInputs(raw) {
  return raw.days.filter(d => d >= BLOCK[0]).flatMap((day, n) => ['rewards', 'usage'].filter(side => side === 'rewards' || raw.source[raw.days.indexOf(day)])
    .map(side => ({day, side, part: 0, bytes: 1000 + n, sha256: sha256('invented file ' + day + ' ' + side)})));
}
// What pipeline/decode.py and pipeline/panel.py write, built here by the same arithmetic, so these checks need no Python.
// tests in pipeline/test_decode.py run the real exporter against this same JavaScript.
function withCustody(raw, {spec = null, reservation = null, change = () => {}} = {}) {
  const inputs = inventedInputs(raw), loaded = W.loadPanel(raw);
  const days = raw.days.map((d, i) => [d, raw.source[i] ? 'complete' : 'rewards only', d >= BLOCK[0] ? E.receiptOf(inputs.filter(e => e.day === d)) : sha256('invented saved day ' + d)]);
  const out = {...raw, provenance: {...raw.provenance, contents_sha256: E.contentsSha(loaded), days_sha256: E.daysSha(days),
    custody: {contract: E.CUSTODY, spec, reservation, ledger_file_sha256: sha256('invented ledger file'), receipt: E.receiptOf(inputs), note: 'INVENTED. Not Helium data.',
      sealed: {start: BLOCK[0], end: BLOCK[1]}, inputs, days, salt: raw.provenance.identity,
      transformations: Object.fromEntries(E.CODE.filter(f => f.startsWith('pipeline/')).map(f => [f, E.fileSha(f)]))}}};
  change(out);
  return {raw: out, receipt: E.receiptOf(inputs), daysSha: E.daysSha(days)};
}
const custodyPanel = opt => withCustody(invented(), opt);

// ------------------------------------------------------------ inside a throwaway copy of the project
//
// The real project pins the real sealed files, so no invented panel can pass
// its checks (a test below shows that). To see the WHOLE real-history path
// accept a panel, this file copies the public source into a temporary folder,
// gives the copy invented pins, an invented ledger checksum and an invented
// approval, and runs itself there.
if (process.env.SIGNAL_CUSTODY_COPY) {
  const job = JSON.parse(process.env.SIGNAL_CUSTODY_JOB), out = {};
  const small = {...E.PROPOSED.cfg, boardsPerDecision: 2};
  const specFor = identity => E.specFor(small, {candidate: 'exact+topup', dates: C.MANIFEST.reserved, identity, source: E.pinnedSource()});
  const approve = list => fs.writeFileSync(path.join(HOME, 'research', 'approvals.json'), JSON.stringify({format: 'signal-approvals-1', approvals: list}));
  const said = f => { try { f(); return 'passed'; } catch (e) { return e.refusal ? e.message : 'NOT A REFUSAL: ' + e.stack; } };
  const plain = invented({dark: job.dark || null}), spec = specFor(plain.provenance.identity), gate = {authorization: {spec: spec.sha, phrase: E.PHRASE}};
  out.pinned = E.pinnedSource(); out.receiptOfInvented = E.receiptOf(inventedInputs(plain)); out.spec = spec.sha; out.label = spec.basedOn.governedBy;
  // Nothing approved yet: nothing is reserved, and no receipt folder appears.
  out.beforeApproval = said(() => K.reserve(spec, gate));
  out.folderBeforeApproval = fs.existsSync(K.RECEIPTS);
  approve([{spec: spec.sha, actor: 'invented reviewer (not a person)', date: '2026-12-30'}]);
  // A real-history panel is never run without a reservation made first.
  const unbound = W.loadPanel(withCustody(plain, {spec: spec.sha, reservation: '0'.repeat(64)}).raw);
  out.noReservation = said(() => K.confirm(unbound, spec, gate));
  out.sequenceAlone = said(() => E.sequence(unbound, spec, gate));
  out.folderAfterRefusals = fs.existsSync(K.RECEIPTS);
  // The real order: reserve, then "decode" under that reservation, then run.
  const held = K.reserve(spec, gate);
  out.kindOfRecord = JSON.parse(fs.readFileSync(held.record, 'utf8')).kind;
  const attempt = (change, more = {}) => said(() => K.confirm(W.loadPanel(withCustody(plain, {spec: spec.sha, reservation: held.hash, ...more, change}).raw), spec, {...gate, reservation: held}));
  out.claimOnly = attempt(p => { delete p.provenance.custody; p.provenance.receipt = out.pinned.receipt; });
  out.otherReservation = attempt(() => {}, {reservation: '1'.repeat(64)});
  out.otherSpecification = attempt(() => {}, {spec: '2'.repeat(64)});
  out.oneFileSwapped = attempt(p => { p.provenance.custody.inputs[5].sha256 = sha256('another file'); });
  out.oneValueChanged = attempt(p => { p.sites[3].bytes[100] += 1; });
  try { K.confirm(W.loadPanel(invented({kind: 'rehearsal'})), spec, {...gate, reservation: held}); out.aSyntheticPanel = 'passed'; } catch (e) { out.aSyntheticPanel = e.message; }
  out.recordAfterRefusals = fs.readFileSync(held.record, 'utf8').split('\n').filter(Boolean).length;
  const run = K.confirm(W.loadPanel(withCustody(plain, {spec: spec.sha, reservation: held.hash}).raw), spec, {...gate, reservation: held});
  out.state = run.state; out.outcome = run.released ? 'released' : 'withheld'; out.withheld = run.withheld;
  out.complete = run.released ? run.released.verdict.complete : null; out.protocol = run.released ? run.released.protocol : null;
  out.governedBy = run.released ? run.released.governedBy : null;
  out.files = fs.readdirSync(K.RECEIPTS).sort();
  out.again = said(() => K.reserve(spec, gate));
  out.retrieved = K.retrieve(spec.sha).sha256 === run.result.sha256;
  console.log(JSON.stringify(out));
  return;
}
function copyOfTheProject(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'signal-custody-'));
  t.after(() => fs.rmSync(tmp, {recursive: true, force: true}));
  for (const [dir, keep] of [['dist', f => f.endsWith('.js')], ['research', f => f.endsWith('.js') || f.endsWith('.json')], ['pipeline', f => f.endsWith('.py')]]) {
    fs.mkdirSync(path.join(tmp, dir));
    for (const f of fs.readdirSync(path.join(ROOT, dir))) if (keep(f) && fs.statSync(path.join(ROOT, dir, f)).isFile()) fs.copyFileSync(path.join(ROOT, dir, f), path.join(tmp, dir, f));
  }
  fs.writeFileSync(path.join(tmp, 'research', 'approvals.json'), JSON.stringify({format: 'signal-approvals-1', approvals: []}));
  return tmp;
}
// Give a copy invented pins and the ledger checksum of the invented files, then run this file inside it.
function inCopy(t, job = {}) {
  const tmp = copyOfTheProject(t);
  fs.writeFileSync(path.join(tmp, 'pipeline', 'snapshots.json'), JSON.stringify(INVENTED_PINS));
  const snapshots = Object.fromEntries(Object.entries(INVENTED_PINS).map(([k, v]) => [k, v.id]));
  // The invented files do not depend on the pins, so their receipt can be worked out here.
  const files = inventedInputs(invented({dark: job.dark || null}));
  fs.writeFileSync(path.join(tmp, 'pipeline', 'sealed.json'), JSON.stringify({what: 'INVENTED. Not Helium data.', snapshots, start: BLOCK[0], end: BLOCK[1], ledger_sha256: E.receiptOf(files), contents_opened: false}));
  const out = spawnSync(process.execPath, [__filename], {cwd: tmp, encoding: 'utf8', env: {...process.env, SIGNAL_CUSTODY_COPY: tmp, SIGNAL_CUSTODY_JOB: JSON.stringify(job)}});
  assert.equal(out.status, 0, out.stderr);
  return {tmp, ...JSON.parse(out.stdout.trim().split('\n').pop())};
}
const test = require('node:test'), assert = require('node:assert/strict');

test('a panel that only CLAIMS the pinned checksum is not the pinned source', () => {
  const pins = E.pinnedSource();
  // The reviewed code read `receipt` straight out of the panel, so writing the public value from pipeline/sealed.json into a panel was enough.
  const claimed = W.loadPanel(invented({provenance: {receipt: pins.receipt}}));
  assert.equal(E.expectedSource(claimed).receipt, null, 'a copied claim gives no receipt');
  assert.notEqual(L.digest(E.expectedSource(claimed)), L.digest(pins));
});

test('the receipt a panel is checked by is computed from its custody record: the verified inputs and the panel contents', () => {
  const made = custodyPanel(), panel = W.loadPanel(made.raw), read = E.custodyOf(panel);
  assert.deepEqual(read.problems, []);
  assert.equal(read.receipt, made.receipt);                                     // the same arithmetic as pipeline/seal.py digest(), over the inputs the decoder read
  assert.equal(E.expectedSource(panel).receipt, made.receipt);
  // The panel.py field and the receipt are now one contract: days_sha256 is the per-day view of the same verified inputs.
  assert.equal(panel.provenance.days_sha256, made.daysSha);
});

test('every part of a custody record is checked: what changed is named, and no receipt is computed', () => {
  const refusedFor = (why, change) => {
    const {raw} = custodyPanel({change}), panel = W.loadPanel(raw), read = E.custodyOf(panel);
    assert.match(read.problems.join(' | '), why);
    assert.equal(read.receipt, null);
    assert.equal(E.expectedSource(panel).receipt, null);
  };
  refusedFor(/carries no custody record/, p => { delete p.provenance.custody; });
  refusedFor(/not a signal-custody-1 record/, p => { p.provenance.custody.contract = 'signal-custody-0'; });
  // The rows: one value, one arrival, one earlier version, one site.
  refusedFor(/contents are not the contents the exporter hashed/, p => { p.sites[0].bytes[90] += 1; });
  refusedFor(/contents are not the contents/, p => { p.sites[0].arrived[90] += 1; });
  refusedFor(/contents are not the contents/, p => { p.sites[3].earlier[0].bytes += 1; });
  refusedFor(/contents are not the contents/, p => { p.sites.pop(); });
  refusedFor(/contents are not the contents/, p => { p.rewards[80] = false; p.provenance.custody.days[80][1] = 'usage only'; p.provenance.days_sha256 = E.daysSha(p.provenance.custody.days); });
  refusedFor(/contents are not the contents/, p => { delete p.provenance.contents_sha256; });
  // The verified files.
  refusedFor(/list of verified sealed files is missing or malformed/, p => { delete p.provenance.custody.inputs; });
  refusedFor(/list of verified sealed files is missing or malformed/, p => { p.provenance.custody.inputs = []; });
  refusedFor(/list of verified sealed files is missing or malformed/, p => { p.provenance.custody.inputs[0].sha256 = 'not-a-checksum'; });
  refusedFor(/list of verified sealed files is missing or malformed/, p => { p.provenance.custody.inputs[0].bytes = '1000'; });
  refusedFor(/sealed file is listed twice/, p => { p.provenance.custody.inputs.push({...p.provenance.custody.inputs[0]}); });
  refusedFor(/outside the sealed days/, p => { p.provenance.custody.inputs[0].day = '2026-10-04'; });
  refusedFor(/outside the sealed days/, p => { p.provenance.custody.sealed = {start: '2026-10-06', end: BLOCK[1]}; });
  refusedFor(/2026-10-07 does not carry the checksum of its own sealed files/, p => { p.provenance.custody.inputs.find(e => e.day === '2026-10-07').sha256 = sha256('swapped'); });
  refusedFor(/does not carry the checksum of its own sealed files/, p => { p.provenance.custody.inputs.pop(); });
  refusedFor(/does not carry the checksum of its own sealed files/, p => { p.provenance.custody.inputs[9].bytes += 1; });
  refusedFor(/does not carry the checksum of its own sealed files/, p => { p.provenance.custody.inputs[9].part = 1; });
  // The days.
  refusedFor(/does not list every day of the panel/, p => { p.provenance.custody.days.pop(); });
  refusedFor(/does not list every day of the panel/, p => { p.provenance.custody.days[5][0] = '2026-01-01'; });
  refusedFor(/does not list every day of the panel/, p => { p.provenance.custody.days[5][1] = 'fine'; });
  refusedFor(/days_sha256 is not the checksum of the days/, p => { p.provenance.days_sha256 = sha256('claimed'); });
  refusedFor(/days_sha256 is not the checksum of the days/, p => { p.provenance.custody.days[5][2] = sha256('another saved day'); });
  refusedFor(/2026-11-01 is marked differently in the panel and in its custody record/, p => { const c = p.provenance.custody; c.days[p.days.indexOf('2026-11-01')][1] = 'rewards only'; p.provenance.days_sha256 = E.daysSha(c.days); });
  // A day that claims a table with no sealed file behind it.
  refusedFor(/2026-11-02 claims a table that has no sealed file/, p => {
    const c = p.provenance.custody, i = p.days.indexOf('2026-11-02');
    c.inputs = c.inputs.filter(e => !(e.day === '2026-11-02' && e.side === 'usage'));
    c.days[i][2] = E.receiptOf(c.inputs.filter(e => e.day === '2026-11-02')); p.provenance.days_sha256 = E.daysSha(c.days);
  });
  // Who sampled it, which ledger file was read, and which code decoded it.
  refusedFor(/names a different sampling identity/, p => { p.provenance.custody.salt = 'someone-else'; });
  refusedFor(/does not name the ledger file that was read/, p => { delete p.provenance.custody.ledger_file_sha256; });
  for (const f of E.CODE.filter(f => f.startsWith('pipeline/'))) refusedFor(new RegExp('decoded by a different ' + f.replace('.', '\\.')), p => { p.provenance.custody.transformations[f] = sha256('another version'); });
  refusedFor(/decoded by a different pipeline\/source\.py/, p => { delete p.provenance.custody.transformations; });
  // And the record it is all compared with: nothing changed, nothing wrong.
  assert.deepEqual(E.custodyOf(W.loadPanel(custodyPanel().raw)).problems, []);
  // A gap at the source is a fact, not a fault: the day has a payments file and no usage file, and says so.
  const gap = withCustody(invented({dark: '2026-12-10'}));
  assert.deepEqual(E.custodyOf(W.loadPanel(gap.raw)).problems, []);
});

test('in this project an invented panel never passes as the real source, however complete its custody record is', () => {
  // The project pins the real sealed files. The receipt of invented files is a different value, so the two can never be confused.
  const identity = 'invented-identity', spec = E.proposedSpec(identity), gate = {authorization: {spec: spec.sha, phrase: E.PHRASE}};
  const perfect = W.loadPanel(custodyPanel({spec: spec.sha, reservation: 'a'.repeat(64)}).raw);
  assert.deepEqual(E.custodyOf(perfect).problems, []);
  assert.notEqual(E.expectedSource(perfect).receipt, E.pinnedSource().receipt);
  assert.equal(E.pinnedSource().receipt, JSON.parse(fs.readFileSync(path.join(ROOT, 'pipeline', 'sealed.json'), 'utf8')).ledger_sha256);
  const refused = (panel, s, opt, why) => {
    const reader = E.reader(panel), log = [];
    assert.throws(() => E.sequence(reader, s, {...opt, journal: log}), why);
    assert.equal(reader.opened.length, 0);
    assert.deepEqual(log.map(x => x.type), ['refused']);
  };
  // Nothing is approved here, so that is the first refusal. The checks behind it are shown with the approval check answered.
  refused(perfect, spec, {...gate, reservedAs: 'a'.repeat(64)}, /stay closed: this specification has not been approved/);
  const preflightPast = (panel, s, opt) => {
    // E.preflight with the project's approval record standing in as approved, for the length of one call. No file is written.
    const real = fs.readFileSync;
    fs.readFileSync = (f, ...a) => String(f) === E.APPROVALS_FILE ? JSON.stringify({format: 'signal-approvals-1', approvals: [{spec: s.sha, actor: 'invented reviewer (not a person)', date: '2026-12-30'}]}) : real(f, ...a);
    try { E.preflight(panel, s, opt); return 'passed'; } catch (e) { return e.message; } finally { fs.readFileSync = real; }
  };
  assert.match(preflightPast(perfect, spec, {...gate, reservedAs: 'a'.repeat(64)}), /not the source this specification names: its kind, generation, snapshots, file format or sealed-file receipt differ/);
  // A specification written around the invented panel instead is not the pinned one.
  const around = E.specFor(E.PROPOSED.cfg, {candidate: 'exact+topup', dates: C.MANIFEST.reserved, identity, source: E.expectedSource(perfect)});
  assert.match(preflightPast(perfect, around, {authorization: {spec: around.sha, phrase: E.PHRASE}, reservedAs: 'a'.repeat(64)}), /does not name the snapshots and sealed files pinned in this project/);
  // The strongest forgery: a whole, self-consistent custody record of OTHER files, which also writes the pinned checksum everywhere a claim could go.
  const pinned = E.pinnedSource().receipt;
  const forged = W.loadPanel(custodyPanel({spec: spec.sha, reservation: 'a'.repeat(64), change: p => { p.provenance.receipt = pinned; p.provenance.custody.receipt = pinned; }}).raw);
  assert.deepEqual(E.custodyOf(forged).problems, []);
  assert.equal(E.expectedSource(forged).receipt, E.expectedSource(perfect).receipt);   // computed from the files it lists, whatever it claims
  assert.notEqual(E.expectedSource(forged).receipt, pinned);
  assert.match(preflightPast(forged, spec, {...gate, reservedAs: 'a'.repeat(64)}), /not the source this specification names/);
  // A panel that copies the pinned checksum into its own record, which the reviewed code accepted.
  const claimed = W.loadPanel(invented({provenance: {receipt: E.pinnedSource().receipt}}));
  assert.match(preflightPast(claimed, spec, {...gate, reservedAs: 'a'.repeat(64)}), /does not prove where it came from: it carries no custody record from the decoder/);
  assert.deepEqual(E.approvals().approvals, []);                                 // the project's record was never written
  assert.equal(fs.existsSync(K.RECEIPTS), false);
});

test('the whole real-history path, in a throwaway copy with invented pins: reserve, bind, run, release', t => {
  const r = inCopy(t);
  assert.equal(r.pinned.receipt, r.receiptOfInvented);                           // the copy pins the invented files
  assert.equal(r.pinned.generation, 'uinvented1-rinvented2');
  assert.match(r.beforeApproval, /stay closed: this specification has not been approved/);
  assert.equal(r.folderBeforeApproval, false);                                   // a refusal with nothing approved creates no receipt folder
  assert.match(r.noReservation, /run record is reserved first and the sealed files are decoded under it/);
  assert.match(r.sequenceAlone, /run record is reserved first/);
  assert.equal(r.folderAfterRefusals, false);                                    // nor does a refused run
  assert.equal(r.kindOfRecord, 'history');
  assert.match(r.claimOnly, /does not prove where it came from: it carries no custody record/);
  assert.match(r.otherReservation, /was not decoded under this run record/);
  assert.match(r.otherSpecification, /decoded under a different specification/);
  assert.match(r.oneFileSwapped, /does not carry the checksum of its own sealed files/);
  assert.match(r.oneValueChanged, /contents are not the contents the exporter hashed/);
  assert.match(r.aSyntheticPanel, /made-up panel needs a receipt folder of its own/);        // a rehearsal panel cannot use the real run's record
  assert.equal(r.recordAfterRefusals, 1);                                        // after all of those the reservation is as it was
  assert.deepEqual([r.state, r.outcome, r.complete], ['complete', 'released', true]);
  assert.deepEqual(r.files, ['refused.jsonl', r.spec + '.jsonl', r.spec + '.result.json'].sort());      // the five refused panels are listed
  assert.match(r.again, /already been run once \(released\)/);
  assert.equal(r.retrieved, true);
  // The released report says which document governed it.
  assert.match(r.protocol, /^2\.\d+-draft, not approved$/);
  assert.equal(r.label, r.protocol);
  assert.deepEqual([r.governedBy.document, r.governedBy.original.version, r.governedBy.original.document], ['research/protocol-2.draft.json', '1.0', 'research/protocol.json']);
  // And none of it touched the project.
  assert.deepEqual(E.approvals().approvals, []);
  assert.equal(fs.existsSync(K.RECEIPTS), false);
});

test('the same path with a usage day missing at the source: the run completes as withheld, with the reason and no number', t => {
  const r = inCopy(t, {dark: '2026-12-10'});
  assert.deepEqual([r.state, r.outcome, r.complete], ['complete', 'withheld', null]);
  assert.match(r.withheld.join(' | '), /2026-11-30 was not scored/);
});

// ------------------------------------------------------------ what the specification checksum binds

const specIn = (dir, more = {}) => spawnSync(process.execPath, ['research/evaluate.js', 'spec', 'invented-identity', '--json'], {cwd: dir, encoding: 'utf8', ...more});

test('an edit to any one bound file changes the specification checksum, and so does any pinned record', t => {
  const tmp = copyOfTheProject(t);
  for (const f of ['snapshots.json', 'sealed.json']) fs.copyFileSync(path.join(ROOT, 'pipeline', f), path.join(tmp, 'pipeline', f));
  const sha = () => { const out = specIn(tmp); assert.equal(out.status, 0, out.stderr); return JSON.parse(out.stdout).sha; };
  const before = sha(), seen = new Set([before]);
  assert.equal(before, E.proposedSpec('invented-identity').sha);                 // the copy builds what the project builds
  const bound = [...E.CODE, E.AMENDMENT, 'research/protocol.json', 'pipeline/snapshots.json', 'pipeline/sealed.json'];
  for (const f of bound) {
    const file = path.join(tmp, f), kept = fs.readFileSync(file), json = f.endsWith('.json');
    // One more line in a code file. One more field in a protocol text. In the two pin files, one digit of a pinned value:
    // the specification binds the snapshot IDs and the ledger checksum, not the notes beside them.
    fs.writeFileSync(file, f === 'pipeline/snapshots.json' ? kept.toString().replace('"id": "6', '"id": "7')
      : f === 'pipeline/sealed.json' ? kept.toString().replace(/"ledger_sha256": "(.)/, (_, c) => '"ledger_sha256": "' + (c === '0' ? '1' : '0'))
      : json ? kept.toString().replace(/\}\s*$/, ', "one_more_field": 1}\n') : Buffer.concat([kept, Buffer.from(f.endsWith('.py') ? '\n# one more line\n' : '\n// one more line\n')]));
    assert.notEqual(fs.readFileSync(file).toString(), kept.toString(), f);
    if (f === 'pipeline/snapshots.json') { assert.notEqual(specIn(tmp).status, 0, 'pins that disagree with the sealed files build no specification'); }
    else { const now = sha(); assert.equal(seen.has(now), false, 'an edit to ' + f + ' gave a checksum already seen'); seen.add(now); }
    fs.writeFileSync(file, kept);
  }
  assert.equal(seen.size, bound.length);                                         // every edit gave a checksum of its own (the first one is the unedited copy)
  // The two pin files together, as a real change of snapshot would be: a different specification.
  const pins = JSON.parse(fs.readFileSync(path.join(tmp, 'pipeline', 'snapshots.json'), 'utf8')), sealed = JSON.parse(fs.readFileSync(path.join(tmp, 'pipeline', 'sealed.json'), 'utf8'));
  const table = Object.keys(pins)[0], keptPins = JSON.stringify(pins), keptSealed = JSON.stringify(sealed);
  pins[table].id = sealed.snapshots[table] = '7';
  fs.writeFileSync(path.join(tmp, 'pipeline', 'snapshots.json'), JSON.stringify(pins)); fs.writeFileSync(path.join(tmp, 'pipeline', 'sealed.json'), JSON.stringify(sealed));
  assert.equal(seen.has(sha()), false);
  fs.writeFileSync(path.join(tmp, 'pipeline', 'snapshots.json'), keptPins); fs.writeFileSync(path.join(tmp, 'pipeline', 'sealed.json'), keptSealed);
  assert.equal(sha(), before);                                                   // and with every file back, the first one again
  // A bound file that is not there builds no specification at all. It is never skipped.
  for (const f of ['pipeline/decode.py', 'research/prices.js', 'research/compare.js', 'dist/planner.js']) {
    const file = path.join(tmp, f), kept = fs.readFileSync(file);
    fs.rmSync(file);
    const out = specIn(tmp);
    assert.notEqual(out.status, 0, f);
    if (f.startsWith('pipeline/')) assert.match(out.stderr, new RegExp('A specification binds ' + f.replace('.', '\\.') + ', and that file is not on this computer'));
    fs.writeFileSync(file, kept);
  }
  // Recording an approval is not an edit to the specification.
  fs.writeFileSync(path.join(tmp, 'research', 'approvals.json'), JSON.stringify({format: 'signal-approvals-1', approvals: [{spec: before, actor: 'invented reviewer (not a person)', date: '2026-12-30'}]}));
  assert.equal(sha(), before);
});

test('the bound list holds the Python steps, the price and comparison code and everything a bound file loads', () => {
  for (const f of ['pipeline/source.py', 'pipeline/ingest.py', 'pipeline/history.py', 'pipeline/panel.py', 'pipeline/authorize.py', 'pipeline/seal.py', 'pipeline/decode.py',
    'research/prices.js', 'research/compare.js', 'research/paired.js', 'research/price.js', 'research/confirm.js', 'research/evaluate.js', 'research/walkforward.js', 'research/lib.js', 'dist/engine.js', 'dist/planner.js', 'dist/funding.js'])
    assert.ok(E.CODE.includes(f), f + ' is bound');
  assert.equal(new Set(E.CODE).size, E.CODE.length);
  for (const f of E.CODE) assert.ok(fs.statSync(path.join(ROOT, f)).isFile(), f);
  // Load every bound JavaScript file in a fresh process and list what came with it.
  const loaded = JSON.parse(execFileSync(process.execPath, ['-e', `
    const path = require('path'), root = process.cwd();
    for (const f of ${JSON.stringify(E.CODE.filter(f => f.endsWith('.js')))}) require(path.join(root, f));
    console.log(JSON.stringify(Object.keys(require.cache).map(f => path.relative(root, f).split(path.sep).join('/'))));`], {cwd: ROOT, encoding: 'utf8'}));
  // A JSON record a bound file loads is bound by a checksum of its own inside the specification.
  const own = ['research/protocol.json'];
  for (const f of loaded) assert.ok(E.CODE.includes(f) || own.includes(f), f + ' is loaded by a bound file, so it must be bound too');
  for (const found of ['research/fixtures.js', 'research/price.js', 'dist/funding.js']) assert.ok(loaded.includes(found));       // the three this check found on 2026-12-30
  // The Python side: every project module a bound Python file imports is bound.
  const modules = fs.readdirSync(path.join(ROOT, 'pipeline')).filter(f => f.endsWith('.py')).map(f => f.slice(0, -3));
  for (const f of E.CODE.filter(f => f.endsWith('.py'))) {
    const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
    for (const m of text.matchAll(/^(?:import|from)\s+([A-Za-z_]+)/gm)) if (modules.includes(m[1])) assert.ok(E.CODE.includes('pipeline/' + m[1] + '.py'), f + ' imports ' + m[1] + '.py');
  }
});

test('what the checksum deliberately does NOT bind is written down, each with its reason, and nothing is left unclassified', () => {
  for (const {files, why} of E.NOT_COVERED) { assert.ok(Array.isArray(files) && files.length); assert.ok(typeof why === 'string' && why.length > 20, files.join(', ')); }
  const named = E.NOT_COVERED.flatMap(e => e.files);
  assert.equal(named.filter(f => E.CODE.includes(f)).length, 0, 'a file cannot be both bound and listed as not bound');
  for (const must of ['research/approvals.json', 'research/reports/*', 'research/receipts/*', 'dist/*', 'tests/*', 'Python', 'pyarrow']) assert.ok(named.includes(must), must);
  const like = (pattern, f) => { const [a, b] = pattern.split('*'); return b === undefined ? pattern === f : f.startsWith(a) && f.endsWith(b) && f.length >= a.length + b.length; };
  const ownChecksum = [E.AMENDMENT, 'research/protocol.json', 'pipeline/snapshots.json', 'pipeline/sealed.json'];
  // Code files are sorted by the two loading checks in the test above, so a new study or tool needs no entry here.
  // A JSON record is different: code reads it by name, at run time. So every JSON record that a bound file NAMES
  // must be bound by a checksum of its own or be listed by name with its reason. A pattern is not enough for these.
  const boundText = E.CODE.map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
  let namedByBoundCode = 0;
  for (const dir of ['research', 'pipeline', 'dist']) for (const f of fs.readdirSync(path.join(ROOT, dir)).filter(f => f.endsWith('.json'))) {
    if (!boundText.includes(f)) continue;
    namedByBoundCode++;
    assert.ok(ownChecksum.includes(dir + '/' + f) || named.includes(dir + '/' + f) || (dir === 'dist' && named.includes('dist/*')),
      dir + '/' + f + ' is named in a bound file: bind it by its own checksum, or list it in E.NOT_COVERED with the reason');
  }
  assert.ok(namedByBoundCode >= 5);
  for (const f of ['research/approvals.json', 'pipeline/history.json']) assert.ok(boundText.includes(path.basename(f)) && named.includes(f));
  assert.ok(like('research/*.js', 'research/run.js') && like('dist/*', 'dist/app.js') && !like('research/*.js', 'research/x.json'));
  // The printed specification says what it binds.
  const out = execFileSync(process.execPath, ['research/evaluate.js', 'spec', 'invented-identity'], {cwd: ROOT, encoding: 'utf8'});
  for (const f of [...E.CODE, E.AMENDMENT, 'pipeline/sealed.json']) assert.ok(out.includes(f), f);
});

// ------------------------------------------------------------ which document governed a run

test('a run on the draft clock is never labelled protocol 1.0', () => {
  const draft = JSON.parse(fs.readFileSync(path.join(ROOT, E.AMENDMENT), 'utf8')), label = draft.version + ', not approved';
  assert.match(draft.version, /^2\.\d+-draft$/);
  assert.notEqual(draft.version, '1.0');
  const days = []; for (let d = '2026-08-09'; d <= BLOCK[1]; d = C.add(d, 1)) days.push(d);
  const make = () => W.loadPanel({format: 'signal-panel-2', kind: 'rehearsal', availability: 'received', revisionsKept: false, provenance: {label: 'MADE-UP PANEL', identity: 'made-up-salt-1', generation: 'made-up', snapshots: {made: 'up'}, manifest_version: 0}, days,
    sites: Array.from({length: 40}, (_, i) => ({id: 'fake' + String(i).padStart(3, '0'), bytes: days.map((_, j) => (((i + 1) * (j + 1)) % 150 + 1) * 1e8), arrived: days.map((_, j) => j + 2)}))});
  const panel = make(), small = {...E.PROPOSED.cfg, boardsPerDecision: 2};
  // The draft settings: a buffer day and the one new method.
  const g = E.governing(small);
  assert.deepEqual([g.label, g.document, g.version, g.status], [label, 'research/protocol-2.draft.json', draft.version, 'DRAFT. Not approved. Not in force.']);
  assert.equal(g.sha256, E.amendmentSha());
  assert.deepEqual([g.original.document, g.original.version, g.original.sha256], ['research/protocol.json', '1.0', E.protocolSha()]);
  assert.match(g.original.status, /preserved original/);
  // A released report, the specification behind it and a lock all carry that label.
  const spec = E.specFor(small, {candidate: 'exact+topup', dates: C.MANIFEST.reserved, identity: 'made-up-salt-1', source: E.expectedSource(panel)});
  const run = E.sequence(panel, spec, {approvals: {format: 'signal-approvals-1', approvals: [{spec: spec.sha, actor: 'made-up reviewer (not a person)', date: '2026-12-30'}]}, authorization: {spec: spec.sha, phrase: E.PHRASE}});
  assert.equal(run.released.protocol, label);
  assert.equal(run.released.governedBy.original.version, '1.0');
  assert.equal(spec.basedOn.governedBy, label);
  assert.equal(spec.basedOn.protocol, '1.0');                                    // what the draft amends, named as such
  assert.equal(E.lock(panel, ['2026-10-05'], small).protocol, label);
  // Either change on its own is already not protocol 1.0: the buffer day, or a method 1.0 never listed.
  assert.equal(E.governing({...W.PROTOCOL, buffer: 1}).label, label);
  assert.equal(E.governing({...W.PROTOCOL, policies: ['none', 'equal', 'exact+topup']}).label, label);
  // Protocol 1.0's own clock and methods keep the name 1.0.
  assert.equal(E.governing(W.PROTOCOL).label, '1.0');
  assert.equal(E.governing(W.PROTOCOL).document, 'research/protocol.json');
  const old = {...W.PROTOCOL, boardsPerDecision: 2, policies: ['none', 'equal', 'flex']};
  assert.equal(E.summarize(E.measure(panel, E.lock(panel, ['2026-10-05'], old), old)).protocol, '1.0');
  // A summary of periods that say nothing about their settings does not guess.
  assert.equal(E.summarize([]).protocol, 'not stated');
  // The development plan's own rehearsal goes through the same summary.
  const D = require('../research/development.js');
  assert.equal(typeof D.rehearse, 'function');
});

// ------------------------------------------------------------ the draft text, and the rehearsal file

test('the draft states the eligibility rule and the clock exactly, and they are what the code runs', () => {
  const draft = JSON.parse(fs.readFileSync(path.join(ROOT, E.AMENDMENT), 'utf8')), text = fs.readFileSync(path.join(ROOT, 'research', 'PROTOCOL-2-DRAFT.md'), 'utf8');
  // Still a draft, with its own label and a dated list of what changed.
  assert.match(draft.status, /^DRAFT\. Not approved\. Not in force\./);
  assert.equal(draft.version, '2.1-draft');
  assert.match(draft['changesSince2.0-draft'].dated, /^\d{4}-\d\d-\d\d$/);
  assert.ok(draft['changesSince2.0-draft'].list.length >= 4);
  assert.match(text, /\*\*Version 2\.1-draft\. DRAFT\. Not approved\. Not in force\.\*\*/);
  assert.match(text, /## Changes since 2\.0-draft \(\d{4}-\d\d-\d\d\)/);
  // Both halves of the rule, in the data file and in the text.
  assert.match(draft.eligibility.rule, /every one of the 14 days t-15 to t-2, AND more than zero bytes in total over those 14 days/);
  assert.match(text, /every one of the 14 days t−15 to t−2 \*\*and\*\* those 14 days add up to more than zero bytes/);
  const counts = draft.eligibility.developmentPlanCounts;
  assert.deepEqual([counts.complete, counts.eligible, counts.completeAllZeroExcluded, counts.complete - counts.eligible], [172905, 172464, 441, 441]);
  assert.match(text, /172,905 complete site-dates, 172,464 eligible, 441 complete all-zero site-dates left out/);
  // The clock: what the draft says is what W.clock() computes under the draft settings, on any panel.
  const days = []; for (let d = '2026-08-09'; d <= BLOCK[1]; d = C.add(d, 1)) days.push(d);
  const panel = W.loadPanel({format: 'signal-panel-2', kind: 'rehearsal', days, sites: [{id: 'made-up', bytes: days.map(() => 1)}]}), t = days.indexOf('2026-10-05'), k = W.clock(panel, t, E.PROPOSED.cfg);
  assert.equal(draft.clock.decisionAt, '00:00 UTC on day t');
  assert.equal(k.cutoff, '2026-10-05T00:00:00Z');
  assert.deepEqual([k.bufferDays, k.elapsedDays, k.verifiedUsageDays], [draft.clock.buffer, 57, 56]);
  assert.match(draft.clock.elapsedDaysRequired, /^57 elapsed days before day t \(t-57 to t-1\)/);
  assert.match(draft.clock.verifiedUsageDays, /^56, t-57 to t-2 inclusive/);
  assert.deepEqual(k.lookback, [days[t - 57], days[t - 2]]);
  assert.deepEqual(k.eligibilityWindow, [days[t - 15], days[t - 2]]);
  assert.equal(draft.clock.historyNeededDays, W.historyNeeded(E.PROPOSED.cfg));
  assert.match(text, /57 elapsed days before day t \(t−57 to t−1\)/);
  assert.match(text, /56 are the usage days, t−57 to t−2/);
  // A site with 14 visible zeros is complete and not eligible, in the code as in the text.
  const zeros = W.loadPanel({format: 'signal-panel-2', kind: 'rehearsal', days, sites: Array.from({length: 25}, (_, i) => ({id: 'z' + String(i).padStart(2, '0'), bytes: days.map(() => (i < 3 ? 0 : 1e9))}))});
  const d = W.decide(W.snapshot(zeros, t), t, {...E.PROPOSED.cfg, boardsPerDecision: 1});
  assert.deepEqual([d.diagnostics.completeInWindow, d.diagnostics.eligible, d.diagnostics.lost.noTraffic], [25, 22, 3]);
  // The draft changes no pin, and protocol 1.0 is the file that was frozen.
  assert.deepEqual(draft.source, E.pinnedSource());
  assert.equal(E.protocolSha(), 'c5784579e0a5ddb432170a346220217d5164a1166bdd21b892755ea436b55efd');
  assert.equal(draft.basedOn.protocolSha, E.protocolSha());
});

test('the rehearsal file starts two programs, uses no shell and no network, and its steps do not run in the project', () => {
  const text = fs.readFileSync(path.join(ROOT, 'research', 'rehearsal.js'), 'utf8');
  // The network half of the rule in tests/research.test.js, which this file must keep.
  assert.doesNotMatch(text, /https?:\/\/|require\('node:(http|https|net|dgram|tls)'\)|fetch\(/);
  assert.doesNotMatch(text, /writeFileSync\([^)]*dist/);
  // One way of starting a program, never through a shell, and only this Node or the chosen Python.
  assert.doesNotMatch(text, /shell\s*:|execSync|exec\(|spawn\(|fork\(/);
  const started = [...text.matchAll(/start\(([A-Za-z.]+),/g)].map(m => m[1]);
  assert.ok(started.length >= 3);
  for (const program of started) assert.ok(['process.execPath', 'python', 'program'].includes(program), program);
  assert.equal((text.match(/spawnSync\(/g) || []).length, 2);                    // the probe for a Python, and start()
  // The only approval it writes goes into a temporary copy it made itself.
  assert.match(text, /if \(dir === ROOT \|\| !made\.includes\(dir\)\) fail\('An invented approval is only ever written into the temporary copy\.'\)/);
  assert.equal((text.match(/approvals\.json'\), JSON\.stringify/g) || []).length, 2);
  // A step refuses to run here: this is a git working folder, not a temporary copy.
  const out = spawnSync(process.execPath, ['research/rehearsal.js', 'step', 'reserve', 'invented-identity'], {cwd: ROOT, encoding: 'utf8'});
  assert.notEqual(out.status, 0);
  assert.match(out.stderr, /runs only inside the temporary copy/);
  assert.deepEqual(E.approvals().approvals, []);
  assert.equal(fs.existsSync(K.RECEIPTS), false);
});
