/* A rehearsal of the WHOLE reserved run, on invented files.

     node research/rehearsal.js

   NOT DATA. Every hotspot, byte count, payment, snapshot number, salt and
   approval used here is invented by pipeline/test_decode.py. Nothing below is
   evidence about Helium, and nothing here reads the real cache, the real
   sealed block or the real approval record.

   WHAT IT DOES. It copies the project's public code into a temporary folder
   and runs every step of the reserved run there, in the real order, with the
   real code:

     invented raw files
       -> an invented sealed generation and its ledger     (pipeline/seal.py)
       -> an invented approval, in the COPY's approval record
       -> the run record is reserved                        (research/confirm.js)
       -> the gate                                          (pipeline/authorize.py)
       -> every sealed file is verified, then decoded       (pipeline/decode.py)
       -> the panel is exported with its custody record     (pipeline/panel.py)
       -> the checks that need no data                      (research/evaluate.js)
       -> the durable run, once                             (research/confirm.js)
       -> the released report, or a named refusal

   Four paths: a run that is released; a run that is withheld because one
   usage day has no file at the source; a run that is stopped right after its
   completion mark, whose saved bytes a later process gets back; and a run
   that is stopped before any outcome, then retried under a new dated approval.

   The copy is its own project: its approval record, its pins, its cache and
   its receipt folder are all inside the temporary folder, which is removed at
   the end. The project's own research/approvals.json stays empty and no
   research/receipts/ is created. The last line printed says whether that held.

   IT STARTS OTHER PROGRAMS. This is the one research file that does: the
   decoder is Python, so the chain cannot be run from JavaScript alone. It
   starts exactly two programs, this Node and one Python, always inside the
   temporary copy, and it opens no network connection. tests/research.test.js
   asks every other research file not to load child_process and names this
   file as the one exception. tests/custody.test.js holds it to the narrower
   rule: two programs, no shell, no network.

   It needs a Python that has pyarrow and fastavro. It looks at SIGNAL_PYTHON,
   then the active virtual environment, then .venv/ and venv/ in the project,
   then python3 and python. If none has them it says so and stops: it does not
   pretend the Python steps ran. */
'use strict';
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const ROOT = path.join(__dirname, '..');
const INVENTED = 'INVENTED FILES';
const STOPPED = 3;       // exit code of a step that was stopped on purpose

// ------------------------------------------------------------ the steps, run INSIDE the temporary copy
//
// `node research/rehearsal.js step <name> ...` is how the copy's own code is
// run. A step runs only where the pinned summary of the sealed files says, in
// its first words, that they are invented. The project's own summary does not
// say that, so a step cannot be pointed at the project by mistake.
function step(name, args) {
  let what = '';
  try { what = String(JSON.parse(fs.readFileSync(path.join(ROOT, 'pipeline', 'sealed.json'), 'utf8')).what); } catch { /* no summary: not a rehearsal copy */ }
  if (!what.startsWith(INVENTED)) throw Error('A rehearsal step runs only inside the temporary copy that node research/rehearsal.js makes.');
  const L = require('./lib.js'), W = require('./walkforward.js'), E = require('./evaluate.js'), K = require('./confirm.js');
  const [identity, ...rest] = args, spec = E.proposedSpec(identity), gate = {authorization: {spec: spec.sha, phrase: E.PHRASE}};
  const out = {step: name, spec: spec.sha};
  if (name === 'spec') Object.assign(out, {phrase: E.PHRASE, governedBy: spec.basedOn.governedBy, receiptPinned: spec.source.receipt, generation: spec.source.generation, bound: E.CODE.length});
  else if (name === 'reserve') Object.assign(out, K.reserve(spec, gate));
  else if (name === 'state') { const s = K.state(rest[0]); Object.assign(out, {state: s.state, last: s.last, entries: s.entries}); }
  else if (name === 'retrieve') { const r = K.retrieve(spec.sha); Object.assign(out, {sha256: r.sha256, outcome: r.outcome, bytes: r.bytes.toString('base64')}); }
  else if (name === 'run') {
    const [file, record, token, stopAt] = rest, panel = W.loadPanel(JSON.parse(fs.readFileSync(file, 'utf8'))), reader = E.reader(panel);
    const custody = E.custodyOf(panel), progress = [];
    const run = K.confirm(reader, spec, {...gate, reservation: {record, token}, observer: e => progress.push(K.describe(e)),
      at: point => { if (point === stopAt) process.exit(STOPPED); }});   // an abrupt stop: nothing after this line runs
    const v = run.released;
    Object.assign(out, {state: run.state, outcome: v ? 'released' : 'withheld', withheld: run.withheld, result: run.result.sha256, progress: progress.length,
      panel: {kind: panel.kind, sites: panel.sites.length, days: panel.days.length, range: [panel.days[0], panel.days[panel.days.length - 1]], note: panel.provenance.custody.note},
      custody: {problems: custody.problems, receiptComputed: custody.receipt, receiptPinned: E.pinnedSource().receipt, sealedFiles: panel.provenance.custody.inputs.length,
        sameSource: L.digest(E.expectedSource(panel)) === L.digest(E.pinnedSource())},
      opened: reader.opened.map(o => [o.date, o.lastDay]),
      report: v ? {protocol: v.protocol, original: v.governedBy && v.governedBy.original.version, complete: v.verdict.complete, boards: v.policies[spec.candidate].boards,
        dates: v.decision.byDate.length, expected: spec.dates.length * spec.settings.boardsPerDecision} : null});
  } else throw Error('Unknown step: ' + name);
  console.log(JSON.stringify(out));
}

// ------------------------------------------------------------ the rehearsal

function main() {
  const {spawnSync} = require('node:child_process');
  const lines = [], say = text => { lines.push(text); console.log(text); };
  const fail = why => { throw Object.assign(Error(why), {rehearsal: true}); };
  const check = (ok, what) => { if (!ok) fail('NOT AS EXPECTED: ' + what); };
  // Only two programs are ever started: this Node and the chosen Python. Never through a shell.
  const start = (program, args, cwd, allow = [0]) => {
    const r = spawnSync(program, args, {cwd, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 15 * 60 * 1000, env: {...process.env, PYTHONDONTWRITEBYTECODE: '1'}});
    if (r.error || !allow.includes(r.status)) fail('A step did not finish (' + path.basename(args[0] || program) + ' ' + (args[1] || '') + ' ' + (args[2] || '') + '): ' + String((r.error && r.error.message) || r.stderr || r.stdout).trim().split('\n').slice(-3).join(' '));
    return r;
  };
  const last = r => JSON.parse(r.stdout.trim().split('\n').pop());

  // 1. A Python that can read the files.
  const venv = dir => [path.join(dir, 'bin', 'python'), path.join(dir, 'Scripts', 'python.exe')];
  const candidates = [process.env.SIGNAL_PYTHON, ...(process.env.VIRTUAL_ENV ? venv(process.env.VIRTUAL_ENV) : []), ...venv(path.join(ROOT, '.venv')), ...venv(path.join(ROOT, 'venv')), 'python3', 'python'].filter(Boolean);
  let python = null, versions = null;
  for (const c of candidates) {
    if (path.isAbsolute(c) && !fs.existsSync(c)) continue;
    const r = spawnSync(c, ['-c', 'import sys, pyarrow, fastavro; print(sys.version.split()[0], pyarrow.__version__)'], {encoding: 'utf8', timeout: 60000});
    if (!r.error && r.status === 0) { python = c; versions = r.stdout.trim().split(' '); break; }
  }
  if (!python) fail('NOT REHEARSED: no Python with pyarrow and fastavro was found, so the Python steps (seal, authorize, decode, export) cannot run. '
    + 'Set SIGNAL_PYTHON to one that has them. Nothing was run and nothing was created.');

  const made = [];
  const unlock = dir => { const sealed = path.join(dir, '.cache', 'sealed'); if (fs.existsSync(sealed)) for (const f of fs.readdirSync(sealed)) { try { fs.chmodSync(path.join(sealed, f), 0o700); } catch { /* a ledger file */ } } };
  // A copy of the public code and nothing else: no cache, no receipts, an empty approval record.
  const copy = () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'signal-rehearsal-')));
    made.push(dir);
    for (const [part, keep] of [['dist', f => f.endsWith('.js')], ['research', f => f.endsWith('.js') || f === 'protocol.json' || f === 'protocol-2.draft.json'], ['pipeline', f => f.endsWith('.py')]]) {
      fs.mkdirSync(path.join(dir, part));
      for (const f of fs.readdirSync(path.join(ROOT, part))) if (keep(f) && fs.statSync(path.join(ROOT, part, f)).isFile()) fs.copyFileSync(path.join(ROOT, part, f), path.join(dir, part, f));
    }
    fs.writeFileSync(path.join(dir, 'research', 'approvals.json'), JSON.stringify({format: 'signal-approvals-1', approvals: []}) + '\n');
    return dir;
  };
  // The same invented project again, as it stood before anything was approved.
  const twin = from => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'signal-rehearsal-')));
    made.push(dir);
    unlock(from);
    fs.cpSync(from, dir, {recursive: true});
    for (const d of [from, dir]) { const sealed = path.join(d, '.cache', 'sealed'); for (const f of fs.readdirSync(sealed)) if (fs.statSync(path.join(sealed, f)).isDirectory()) fs.chmodSync(path.join(sealed, f), 0o000); }
    return dir;
  };
  const node = (dir, name, ...args) => last(start(process.execPath, [path.join(dir, 'research', 'rehearsal.js'), 'step', name, ...args], dir));
  const invent = (dir, ...more) => last(start(python, [path.join(dir, 'pipeline', 'test_decode.py'), 'invent', dir, '--sites', '420', ...more], dir));
  const approve = (dir, entries) => {
    if (dir === ROOT || !made.includes(dir)) fail('An invented approval is only ever written into the temporary copy.');
    fs.writeFileSync(path.join(dir, 'research', 'approvals.json'), JSON.stringify({format: 'signal-approvals-1', approvals: entries}, null, 1) + '\n');
  };
  const entry = (spec, more = {}) => ({spec, actor: 'rehearsal on invented files (not a person)', date: '2026-12-30', ...more});
  const decode = (dir, spec, phrase, record) => last(start(python, [path.join(dir, 'pipeline', 'decode.py'), '--spec', spec, '--phrase', phrase, '--reservation', record], dir));
  // approve -> reserve -> gate and decode -> run. `stopAt` stops the run at that point, as a crash would.
  const chain = (dir, source, {stopAt = null, approvals = null} = {}) => {
    const spec = node(dir, 'spec', source.identity);
    approve(dir, approvals || [entry(spec.spec)]);
    const held = node(dir, 'reserve', source.identity), decoded = decode(dir, spec.spec, spec.phrase, held.record);
    const r = start(process.execPath, [path.join(dir, 'research', 'rehearsal.js'), 'step', 'run', source.identity, decoded.panel, held.record, held.token, ...(stopAt ? [stopAt] : [])], dir, stopAt ? [STOPPED] : [0]);
    return {spec, held, decoded, run: stopAt ? null : last(r)};
  };
  const untouched = () => {
    const record = JSON.parse(fs.readFileSync(path.join(ROOT, 'research', 'approvals.json'), 'utf8'));
    return Array.isArray(record.approvals) && record.approvals.length === 0 && !fs.existsSync(path.join(ROOT, 'research', 'receipts'));
  };

  try {
    check(untouched(), 'the project must start with an empty approval record and no receipt folder');
    say('REHEARSAL ON ' + INVENTED + '. Nothing below is evidence about Helium. Python ' + versions[0] + ', pyarrow ' + versions[1] + ', Node ' + process.versions.node + '.');

    // ---- 1. released
    const a = copy(), source = invent(a), before = twin(a), retried = twin(a);
    check(source.note.startsWith(INVENTED), 'the source says it is invented');
    const one = chain(a, source), r1 = one.run;
    check(r1.panel.kind === 'history' && r1.panel.note.startsWith(INVENTED), 'the panel is a history panel that says it is invented');
    check(r1.custody.problems.length === 0 && r1.custody.receiptComputed === r1.custody.receiptPinned && r1.custody.sameSource, 'the receipt computed from the verified files is the pinned one');
    check(r1.state === 'complete' && r1.outcome === 'released' && r1.report.complete === true && r1.report.boards === r1.report.expected && r1.report.dates === 5, 'every pair on every date');
    check(/-draft, not approved$/.test(r1.report.protocol) && r1.report.original === '1.0' && r1.report.protocol === one.spec.governedBy, 'the report names the draft that governed it');
    check(r1.opened.every(([date, lastDay]) => lastDay < date), 'no decision saw its own day');
    const saved1 = node(a, 'retrieve', source.identity);
    check(saved1.sha256 === r1.result && saved1.outcome === 'released', 'the saved result is the released one');
    say('1. RELEASED. ' + r1.custody.sealedFiles + ' invented sealed files checked against their ledger, then decoded once. Panel: ' + r1.panel.sites + ' invented sites, ' + r1.panel.days + ' days ('
      + r1.panel.range.join(' to ') + '). Receipt computed by the run = receipt pinned in the copy. ' + r1.report.boards + ' of ' + r1.report.expected + ' boards paired on ' + r1.report.dates
      + ' of 5 dates. Governed by "' + r1.report.protocol + '" (original: protocol ' + r1.report.original + '). Result ' + r1.result.slice(0, 12) + '…, saved and read back before the run was marked complete.');

    // ---- 2. withheld
    const b = copy(), gap = invent(b, '--no-usage', '2026-12-10'), r2 = chain(b, gap).run;
    check(r2.state === 'complete' && r2.outcome === 'withheld' && r2.report === null && r2.withheld.some(w => /^2026-11-30 was not scored/.test(w)), 'a named refusal and no report');
    const saved2 = Buffer.from(node(b, 'retrieve', gap.identity).bytes, 'base64').toString();
    check(JSON.parse(saved2).released === null && !/\d\.\d/.test(saved2.replace(/[0-9a-f]{64}/g, '')), 'the saved decision holds no comparative number');
    say('2. WITHHELD. One invented usage day (2026-12-10) had no file at the source. The decoder kept the gap as unknown, and the run completed as withheld: "'
      + r2.withheld.find(w => /2026-11-30/.test(w)) + '". No comparative number was released or saved.');

    // ---- 3. stopped right after the completion mark; a later process gets the saved bytes back
    const three = chain(before, source, {stopAt: 'completed'});
    const back = node(before, 'retrieve', source.identity), state3 = node(before, 'state', source.identity, three.held.record);
    check(state3.state === 'complete' && back.outcome === 'released', 'the record is complete although the process never returned');
    check(back.bytes === saved1.bytes && back.sha256 === saved1.sha256, 'the bytes that came back are byte for byte the result of path 1');
    let again = null;
    try { node(before, 'reserve', source.identity); } catch (e) { again = e.message; }
    check(again && /already been run once \(released\)/.test(again), 'a completed run is not run again');
    say('3. INTERRUPTED AFTER RELEASE. The run was stopped right after its completion mark and reported nothing. A later process got the saved bytes back: '
      + Buffer.from(back.bytes, 'base64').length + ' bytes, checksum ' + back.sha256.slice(0, 12) + '…, byte for byte the result of path 1. Nothing was scored again, and a second run was refused.');

    // ---- 4. stopped before any outcome; not resumed; retried under a new dated approval
    const four = chain(retried, source, {stopAt: 'manifest'}), state4 = node(retried, 'state', source.identity, four.held.record);
    check(state4.state === 'interrupted', 'a run stopped part-way is interrupted');
    let resumed = null, nothing = null;
    try { node(retried, 'reserve', source.identity); } catch (e) { resumed = e.message; }
    try { node(retried, 'retrieve', source.identity); } catch (e) { nothing = e.message; }
    check(resumed && /not resumed and not repeated/.test(resumed) && nothing && /did not complete/.test(nothing), 'no automatic retry and no result');
    let twice = null;
    try { decode(retried, four.spec.spec, four.spec.phrase, four.held.record); } catch (e) { twice = e.message; }
    check(twice && /already been used by a run|already been decoded under once/.test(twice), 'the same record is not decoded under twice');
    const r4 = chain(retried, source, {approvals: [entry(four.spec.spec), entry(four.spec.spec, {date: '2026-12-31', afterInterrupted: state4.last})]});
    check(r4.held.afterInterrupted === state4.last && /\.retry\.jsonl$/.test(r4.held.record) && r4.run.outcome === 'released' && r4.run.result === r1.result, 'the retry is found by its link and gives the same result');
    say('4. INTERRUPTED BEFORE ANY OUTCOME. The run was stopped after its boards were written down. It was not resumed, it gave no result, and its record was not decoded under again. '
      + 'A new dated approval entry naming that record opened one retry with a record of its own, a fresh decode and the full result (same checksum as path 1).');

    check(untouched(), 'the project must end with an empty approval record and no receipt folder');
  } finally {
    for (const dir of made) { try { unlock(dir); fs.rmSync(dir, {recursive: true, force: true}); } catch { /* reported below */ } }
  }
  const left = made.filter(dir => fs.existsSync(dir));
  check(!left.length, 'a temporary folder could not be removed');
  say('The project is unchanged: research/approvals.json is empty, there is no research/receipts/, and the ' + made.length + ' temporary copies have been removed.');
}

if (require.main === module) {
  try {
    if (process.argv[2] === 'step') step(process.argv[3], process.argv.slice(4));
    else main();
  } catch (e) {
    // A step that is refused says why in one line, which the rehearsal reads. Anything else is a fault and keeps its trace.
    if (e && (e.rehearsal || e.refusal || /^A rehearsal step runs only/.test(e.message))) { console.error(e.message); process.exit(e.refusal ? 2 : 1); }
    throw e;
  }
}
module.exports = {step};
