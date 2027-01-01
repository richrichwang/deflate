// The product is called Deflate. It was called Signal until January 2027. What a
// person reads uses the new name. The browser's save keys keep the old one, so
// no one's progress is lost. Dated reports and frozen records keep it too.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

// Names inside the code (window.SignalLab, Signal.runSite) are not words on a screen.
const words = text => text.replace(/\b(?:window|root)\.Signal\w*/g, '').replace(/\bSignal\.\w+/g, '').match(/.{0,40}\bSignal\b.{0,40}/g) || [];

test('no screen, page or title uses the old name', () => {
  for (const f of fs.readdirSync(path.join(ROOT, 'dist')).filter(f => /\.(html|js|css|json|svg)$/.test(f))) assert.deepEqual(words(read('dist/' + f)), [], f);
  assert.match(read('dist/index.html'), /<title>Deflate<\/title>/);
  assert.match(read('dist/findings.html'), /<title>Deflate · Findings<\/title>/);
});

test('files the app saves for a person use the new name', () => {
  const made = ['findings.js', 'geoview.js', 'planview.js', 'policy.js'].map(f => read('dist/' + f)).join('\n');
  assert.doesNotMatch(made, /'signal-(?!flex-|lab-)/);
  for (const name of ['deflate-network-', 'deflate-comparison-by-date.csv', 'deflate-case-', 'deflate-example-region-invented-data-']) assert.ok(made.includes("'" + name), name);
});

test('the documents a visitor opens use the new name', () => {
  for (const f of ['README.md', 'FIRST-SESSION.md', 'HELIUM.md', 'CLAUDE.md', 'DEFLATE-MASTER.md', 'docs/ARCHITECTURE.md', 'docs/BENCHMARK.md', 'docs/DEMO.md', 'docs/RESEARCH-NOTE.md', 'docs/STATUS.md', 'pipeline/README.md', 'research/README.md', 'practice/README.md'])
    assert.deepEqual(words(read(f)).filter(l => !/formerly Signal|called Signal|Signal-\w+/.test(l)), [], f);
  assert.ok(!fs.existsSync(path.join(ROOT, 'SIGNAL-MASTER.md')));
});

test('the save keys did not change, so old progress still opens', () => {
  assert.match(read('dist/app.js'), /localStorage\.getItem\('signal-'\+data\.version\)/);
  assert.match(read('dist/planview.js'), /'signal-flex-'\+data\.version/);
  assert.match(read('dist/policy.js'), /'signal-lab-' \+ version/);
});
