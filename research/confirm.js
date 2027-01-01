/* The durable front door of the confirmatory run.

   evaluate.js sequence() does the run in memory. This file makes it a run
   that can happen ONCE, and whose result survives a crash.

   WHAT IS ON DISK, for a specification with checksum S, in the receipt folder:

     S.jsonl               the run record: one journal entry per line
     S.retry.jsonl         the first approved retry; S.retry-2.jsonl the next
     <record>.result.json  the complete result, or the decision to withhold it
     refused.jsonl         refusals. A refusal uses nothing up

   THE ORDER OF EVENTS

     1. Every check that needs no data is made first. A failure is written to
        refused.jsonl and the run can be put right and tried again.
     2. RESERVE. The run record is created so that creating it fails if it
        exists, with its first entry already in it, and the file and the folder
        are forced to disk. A second runner, in this process or another, is
        refused here and changes nothing. On real history the record is
        reserved BEFORE the sealed files are decoded: reserve(), then the
        decoder, then confirm() with the reservation.
     3. Each journal entry is appended and forced to disk as it happens.
     4. SAVE AND VERIFY. The result is written under a temporary name, forced
        to disk, renamed, and read back and hashed again.
     5. COMPLETE. Only then is the completion entry added, by writing a whole
        new copy of the record and renaming it over the old one. The entry
        carries the checksum of the result file. So a record either says
        "complete" and names a result that is on disk, or it does not say it.

   AFTER A CRASH. A record whose last entry is `released` or `withheld` is
   complete: retrieve() returns the exact saved bytes, and nothing is scored
   again. Any other record is INTERRUPTED. It may already have read outcomes,
   so the program never resumes it, never repeats it and never removes it. It
   cannot tell a crashed run from a slow one, so it does not try: a record that
   is held stays held.

   A RETRY is Richard's decision. He reads the record and, if a new run is
   justified, adds a NEW dated entry to the approval record that names the
   last hash of the interrupted record: {spec, actor, date, afterInterrupted}.
   The retry is found by that link and by nothing else: the entry is looked up
   by the hash it names, never by being the first approval of the
   specification. Two entries naming the same record are ambiguous and open
   nothing. The retry gets a record of its own that points back.

   REFUSED OUTRIGHT: a record with a line that is not a whole entry, a broken
   hash chain, a result that no longer matches its checksum, a completed run,
   and any retry without its own dated link.

   NO NUMBER BEFORE RELEASE. A journal entry holds fingerprints, dates and
   states: no site, no traffic value and no result. An error raised after the
   outcomes were opened is reported by its kind only, because its message
   could carry part of a result.

   The real run keeps its records in research/receipts/ and nowhere else. A
   made-up panel must be given a folder of its own. Nothing here has been run
   on real history: there is no approval, so step 1 refuses. */
'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const L = require('./lib.js'), E = require('./evaluate.js'), W = require('./walkforward.js');

const RECEIPTS = path.join(__dirname, 'receipts');
const DONE = Object.freeze(['released', 'withheld']);
// Every point at which a run can be interrupted, in order. `opt.at(point)` is called at each one (tests/recovery.test.js stops a run at every one of them).
const TRANSITIONS = Object.freeze(['reserved', 'opened', 'decision', 'manifest', 'outcome', 'saved', 'verified', 'staged', 'completed']);
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const stop = why => { throw Object.assign(Error(why), {refusal: true}); };
const recordName = (sha, n) => sha + (n === 0 ? '' : n === 1 ? '.retry' : '.retry-' + n) + '.jsonl';
const recordNumber = (file, sha) => { const m = path.basename(file).slice(sha.length).match(/^\.retry(?:-(\d+))?\.jsonl$/); return !m ? 0 : m[1] ? Number(m[1]) : 1; };
const resultOf = file => file.replace(/\.jsonl$/, '.result.json');

function syncFolder(dir) {
  let fd;
  try { fd = fs.openSync(dir, 'r'); fs.fsyncSync(fd); }
  catch (e) { if (process.platform !== 'win32') throw e; }             // Windows cannot open a folder this way
  finally { if (fd !== undefined) fs.closeSync(fd); }
}
function append(file, entry) { const fd = fs.openSync(file, 'a'); try { fs.writeSync(fd, JSON.stringify(entry) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); } }
// Write temp, force to disk, rename, force the folder. `staged` runs when the new copy is whole but not yet in place.
function putAtomic(file, bytes, staged) {
  const tmp = file + '.tmp', fd = fs.openSync(tmp, 'w', 0o600);
  try { fs.writeSync(fd, bytes); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  if (staged) staged();
  fs.renameSync(tmp, file);
  syncFolder(path.dirname(file));
}

// What one run record says happened. It checks that every line is a whole
// entry, that no entry was removed, reordered or edited, and that a record
// marked complete still has the exact result it names.
function state(file) {
  if (!fs.existsSync(file)) return {state: 'none', entries: 0, last: null, outcome: null};
  const damaged = (why, n = 0) => ({state: 'damaged', entries: n, last: null, outcome: null, why});
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean), entries = [];
  for (const [i, line] of lines.entries()) {
    let entry = null;
    try { entry = JSON.parse(line); } catch { /* handled below */ }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return damaged('line ' + (i + 1) + ' is not a whole entry', entries.length);
    entries.push(entry);
  }
  const n = entries.length;
  for (let i = 0; i < n; i++) {
    const {hash, ...body} = entries[i];
    if (L.digest(body) !== hash || body.previous !== (i ? entries[i - 1].hash : null)) return damaged('entry ' + (i + 1) + ' does not follow from the one before', n);
    if (body.spec !== entries[0].spec) return damaged('entry ' + (i + 1) + ' belongs to another specification', n);
    if (i < n - 1 && DONE.includes(body.type)) return damaged('there are entries after the completion entry', n);
  }
  if (!n) return {state: 'interrupted', entries: 0, last: null, outcome: null, why: 'the record was created and nothing was written to it'};
  const head = entries[0], last = entries[n - 1];
  if (!DONE.includes(last.type)) return {state: 'interrupted', entries: n, last: last.hash, outcome: null, head};
  const named = last.result;
  if (!named || typeof named.sha256 !== 'string') return damaged('the record is marked complete but names no saved result', n);
  let bytes;
  try { bytes = fs.readFileSync(resultOf(file)); } catch { return damaged('the record is marked complete but its saved result is missing', n); }
  if (bytes.length !== named.size || sha256(bytes) !== named.sha256) return damaged('the saved result does not match the checksum in the completion entry', n);
  return {state: 'complete', entries: n, last: last.hash, outcome: last.type, head, result: {file: resultOf(file), sha256: named.sha256, size: named.size}};
}

// Every record of one specification: the first run, then each retry in order.
// Each retry must point at the last entry of the interrupted record before it.
function chain(dir, sha) {
  // Another process may link its record into the folder while this one is reading. The folder is counted
  // before and after the records are read, and the reading is repeated until both counts agree, so a
  // record that arrives in between is read as what it is (a run in progress) and never taken for damage.
  const count = () => fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.startsWith(sha + '.') && f.endsWith('.jsonl')).length : 0;
  let records = [], onDisk = 0;
  for (let look = 0; look < 5; look++) {
    const before = count();
    records = [];
    for (let n = 0; ; n++) {
      const file = path.join(dir, recordName(sha, n)), s = state(file);
      if (s.state === 'none') break;
      records.push({file, n, ...s});
    }
    onDisk = count();
    if (before === onDisk && onDisk === records.length) break;                // a settled folder that matches what was read
    if (before === onDisk && look) break;                                     // settled twice and still not matching: a stray record
  }
  let fault = null;
  if (onDisk !== records.length) fault = 'the folder holds a run record that is not part of the chain of retries';
  records.forEach((r, i) => {
    if (fault) return;
    if (r.state === 'damaged') fault = path.basename(r.file) + ': ' + r.why;
    else if (!i && r.head && r.head.afterInterrupted) fault = path.basename(r.file) + ': the first record claims to be a retry';
    else if (i && (records[i - 1].state !== 'interrupted' || !records[i - 1].last || !r.head || r.head.afterInterrupted !== records[i - 1].last))
      fault = path.basename(r.file) + ' does not point at the last entry of the interrupted record before it';
  });
  return {records, current: records[records.length - 1] || null, fault};
}

// Where the records live, and whether this is the real run.
function place(kind, opt) {
  const real = !E.SYNTHETIC.includes(kind);
  if (!real && !opt.receipts) throw Error('A made-up panel needs a receipt folder of its own. The project\'s receipt folder is for the real run only.');
  const dir = real ? RECEIPTS : path.resolve(opt.receipts), now = opt.now || (() => new Date().toISOString());
  if (!real && dir === RECEIPTS) throw Error('A made-up panel may not write into the project\'s receipt folder.');
  const refuse = (spec, why) => { append(path.join(dir, 'refused.jsonl'), {type: 'refused', at: now(), spec: spec && spec.sha, why}); stop(why); };
  return {real, dir, now, refuse};
}

// Which record a run may open, and under which approval entry. Refuses with the reason when there is none.
function resolve(dir, spec, record, refuse) {
  const {current, records, fault} = chain(dir, spec.sha), entries = E.approvalsOf(spec, record);
  if (fault) refuse(spec, 'The run record of this specification is damaged (' + fault + '). Nothing is run, and nothing is repaired automatically.');
  if (!current) {
    // A first run is opened by an entry of its own. An entry that names an interrupted record is a retry of THAT record and of nothing else.
    const plain = entries.filter(a => a.afterInterrupted === undefined || a.afterInterrupted === null);
    if (!plain.length) refuse(spec, 'The approval of this specification names an interrupted run, and this folder holds no record of one. A first run needs an approval entry of its own. Nothing is run.');
    return {file: path.join(dir, recordName(spec.sha, 0)), link: null, approval: plain[0]};
  }
  if (current.state === 'complete') refuse(spec, 'This specification has already been run once (' + current.outcome + '). It is not run again. Its saved result is returned by retrieve(), exactly as saved and with no rescoring.');
  // Interrupted, or still running: the program cannot tell which, and does not try.
  const linked = current.last ? entries.filter(a => a.afterInterrupted === current.last) : [];
  if (linked.length > 1) refuse(spec, 'Two approval entries name the same interrupted run. The link is ambiguous, so no retry is opened.');
  if (!linked.length) refuse(spec, 'A run of this specification is in progress or was interrupted. It is not resumed and not repeated, and its record is never broken automatically. See the recovery note in research/confirm.js.');
  return {file: path.join(dir, recordName(spec.sha, records.length)), link: current.last, approval: linked[0]};
}

// RESERVE. The record appears under its real name with its first entry already inside, or not at all.
function begin(slot, spec, {kind, now, holder}, refuse) {
  const body = {type: 'started', at: now(), kind, approvedBy: slot.approval.actor, approvedOn: slot.approval.date, afterInterrupted: slot.link, holder, spec: spec.sha, previous: null};
  const head = {...body, hash: L.digest(body)}, tmp = slot.file + '.' + process.pid + '.' + crypto.randomBytes(6).toString('hex') + '.tmp';
  const fd = fs.openSync(tmp, 'wx', 0o600);
  try { fs.writeSync(fd, JSON.stringify(head) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  let taken = false;
  try { fs.linkSync(tmp, slot.file); }                                  // exclusive: fails if another runner got there first
  catch (e) { if (e.code !== 'EEXIST') throw e; taken = true; }
  finally { fs.unlinkSync(tmp); }
  if (taken) refuse(spec, 'Another run already holds the run record of this specification. A second run is not started.');
  syncFolder(path.dirname(slot.file));
  return head;
}

// Step 2 on its own, for the real order of events: reserve, THEN decode, THEN
// run. Returns the record, the hash of its first entry (the decoder binds the
// panel to it) and a one-time token that only the caller holds.
function reserve(spec, opt = {}) {
  const kind = opt.kind === undefined ? 'history' : opt.kind, {real, dir, now, refuse} = place(kind, opt);
  let ready;
  try { ready = E.admit(spec, opt, real); }
  catch (e) {
    if (e.refusal && (!real || fs.existsSync(dir))) { fs.mkdirSync(dir, {recursive: true}); append(path.join(dir, 'refused.jsonl'), {type: 'refused', at: now(), spec: spec && spec.sha, why: e.message}); }
    throw e;
  }
  fs.mkdirSync(dir, {recursive: true});
  const slot = resolve(dir, spec, ready.record, refuse), token = crypto.randomBytes(32).toString('hex');
  const head = begin(slot, spec, {kind, now, holder: sha256(token)}, refuse);
  if (opt.observer) opt.observer(head);
  if (opt.at) opt.at('reserved');
  return {record: slot.file, hash: head.hash, token, afterInterrupted: slot.link};
}

function confirm(input, spec, opt = {}) {
  const made = W.isPanel(input) ? E.reader(input) : input, kind = made && made.kind, {real, dir, now, refuse} = place(kind, opt);
  let held = null;
  if (opt.reservation) {
    // The caller reserved earlier and decoded since. It must hold the token, and the record must still be exactly as it was reserved.
    if (!fs.existsSync(dir)) stop('This is not the open reservation of this specification: there is no receipt folder. Nothing is run.');
    const {current, fault} = chain(dir, spec.sha), r = opt.reservation;
    if (fault) refuse(spec, 'The run record of this specification is damaged (' + fault + '). Nothing is run, and nothing is repaired automatically.');
    if (!current || path.resolve(String(r.record)) !== current.file || current.state !== 'interrupted' || current.entries !== 1 || !current.head.holder
      || current.head.holder !== sha256(String(r.token)) || current.head.kind !== kind)
      refuse(spec, 'This is not the open reservation of this specification: the record, its one-time token or the kind of panel differs, or the record has moved on. Nothing is run.');
    held = {file: current.file, head: current.head};
    // The same checks as below, against the panel that was decoded since. A refusal here is listed and leaves the reservation exactly as it was.
    try { E.preflight(made, spec, {...opt, reservedAs: held.head.hash}); }
    catch (e) { if (e.refusal) append(path.join(dir, 'refused.jsonl'), {type: 'refused', at: now(), spec: spec && spec.sha, why: e.message}); throw e; }
  } else {
    // 1. Checks that need no data. A refusal is listed, and uses nothing up.
    let ready;
    try { ready = E.preflight(made, spec, opt); }
    catch (e) {
      if (e.refusal && (!real || fs.existsSync(dir))) { fs.mkdirSync(dir, {recursive: true}); append(path.join(dir, 'refused.jsonl'), {type: 'refused', at: now(), spec: spec && spec.sha, why: e.message}); }
      throw e;
    }
    fs.mkdirSync(dir, {recursive: true});
    // 2. Reserve the run record before any decision is made.
    const slot = resolve(dir, spec, ready.record, refuse);
    held = {file: slot.file, head: begin(slot, spec, {kind, now, holder: null}, refuse)};
  }
  const file = held.file, journal = [held.head], successor = path.join(dir, recordName(spec.sha, recordNumber(file, spec.sha) + 1));
  // An error raised by the caller's own hooks is the caller's and is passed on as it is. So is one of this file's own, which names a step and no figure.
  const theirs = new WeakSet(), call = (f, ...a) => { if (!f) return; try { f(...a); } catch (e) { if (e && typeof e === 'object') theirs.add(e); throw e; } };
  const fail = why => { const e = Error(why); theirs.add(e); throw e; };
  const at = point => call(opt.at, point);
  let fd = fs.openSync(file, 'a'), opened = false;
  const close = () => { if (fd !== null) { fs.closeSync(fd); fd = null; } };
  // 5. The completion entry, put in place whole.
  const finish = entry => {
    close();
    const before = journal.slice(0, -1).map(e => JSON.stringify(e) + '\n').join('');
    if (fs.readFileSync(file, 'utf8') !== before) fail('The run record on disk is not the journal this run wrote. The run is not marked complete.');
    if (fs.existsSync(successor)) fail('A retry of this run has been opened, so this run is superseded. It is not marked complete.');
    putAtomic(file, before + JSON.stringify(entry) + '\n', () => at('staged'));
  };
  // 3. Every entry goes to disk before the run moves on.
  const write = entry => {
    const done = DONE.includes(entry.type);
    if (done) finish(entry); else { fs.writeSync(fd, JSON.stringify(entry) + '\n'); fs.fsyncSync(fd); }
    if (entry.type === 'manifest') opened = true;                       // from here on the outcomes are being read
    call(opt.observer, entry);
    at(done ? 'completed' : entry.type);
  };
  // 4. The complete result, or the decision to withhold it: saved, then read back and hashed again.
  const save = (result, note) => {
    const bytes = Buffer.from(JSON.stringify({format: 'signal-result-1', outcome: result.released ? 'released' : 'withheld', ...result}) + '\n'), sum = sha256(bytes), target = resultOf(file);
    putAtomic(target, bytes);
    note({type: 'saved', result: sum, size: bytes.length});
    const back = fs.readFileSync(target);
    if (back.length !== bytes.length || sha256(back) !== sum) fail('The saved result did not read back as it was written. The run is not marked complete.');
    note({type: 'verified', result: sum});
    return {file: path.basename(target), sha256: sum, size: bytes.length};
  };
  try {
    if (!opt.reservation) { call(opt.observer, held.head); at('reserved'); }
    const run = E.sequence(made, spec, {...opt, reservedAs: held.head.hash, journal, onEntry: write, save});
    const end = state(file);
    return {...run, receipt: file, state: end.state, result: end.result || null};
  } catch (e) {
    if (!opened || (e && (e.refusal || theirs.has(e)))) throw e;
    throw Error('The run stopped after the outcomes were opened (' + ((e && e.name) || 'Error') + ', after the "' + journal[journal.length - 1].type + '" entry). Its record is interrupted. '
      + 'The original message is not repeated here, because a message written at that point could carry part of a result.');
  } finally { close(); }
}

// After a completed run, at any later time and in any process: the exact bytes
// that were saved. It takes no panel, so it cannot score anything.
function retrieve(sha, opt = {}) {
  const dir = opt.receipts ? path.resolve(opt.receipts) : RECEIPTS, {current, fault} = chain(dir, String(sha));
  if (fault) stop('The run record of this specification is damaged (' + fault + '). No result is returned.');
  if (!current) stop('There is no run record of this specification in this folder.');
  if (current.state !== 'complete') stop('The run of this specification did not complete, so it has no released result. Nothing is returned, and nothing is scored.');
  const bytes = fs.readFileSync(current.result.file);
  if (sha256(bytes) !== current.result.sha256) stop('The saved result does not match the checksum in the completion entry. No result is returned.');
  return {bytes, sha256: current.result.sha256, outcome: current.outcome, record: current.file, file: current.result.file};
}

// One line of progress for a journal entry: what happened, never what it showed.
function describe(e) {
  const what = {started: 'run record reserved' + (e.afterInterrupted ? ' (a retry, approved on ' + e.approvedOn + ')' : ''), opened: 'checks passed, nothing opened yet', decision: 'decision frozen' + (e.skipped ? ' (no boards: ' + e.skipped + ')' : ''),
    missing: 'decision date is not in the panel', manifest: 'boards written down before any outcome', outcome: 'outcome ' + e.state, saved: 'result saved', verified: 'result read back and checked',
    released: 'released', withheld: 'withheld: ' + (e.reasons || []).join('; '), refused: 'refused: ' + e.why}[e.type] || e.type;
  return (e.date ? e.date + '  ' : '') + what;
}

module.exports = {RECEIPTS, TRANSITIONS, state, chain, reserve, confirm, retrieve, describe};
