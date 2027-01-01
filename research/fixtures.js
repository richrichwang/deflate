/* Made-up panels for exercising the walk-forward harness.

   NOT DATA. Every number below is invented. The shapes are chosen to stress
   the harness (weekday rhythm, swings shared by every site, sites that go
   quiet, sites that stop reporting, late reports, one missing source day),
   not to resemble Helium. A result on a fixture says the harness runs. It
   says nothing about any real network.

   The settings were fixed before the first run and have not been adjusted to
   favour any policy. */
'use strict';
const L = require('./lib.js');
const {FORMAT} = require('./walkforward.js');

const GENERATOR = 'fixture-1';
const DEFAULTS = Object.freeze({
  sites: 240, weeks: 26, start: '2031-01-06',        // a Monday in a year with no real data
  medianGb: 3, spread: 1.4,                           // daily traffic per site, log-normal. Break-even is 12.5 GB a day.
  dayNoise: 0.35, weekShock: 0.15, drift: 0.03,       // site-day noise, network-wide weekly swing, per-site weekly trend
  quiet: 0.02,                                        // weekly chance a site goes quiet for good (half report zeros, half stop reporting)
  surge: 0.01,                                        // weekly chance of a two-week tripling
  missing: 0.01, late: 0.02, maxLag: 3,               // share of site-days with no report; share arriving 1-3 days late
  gapDay: 100,                                        // one day with no verified source
});

function makePanel(seed, options = {}) {
  const o = {...DEFAULTS, ...options}, random = L.rng(GENERATOR + '|' + seed), n = o.weeks * 7;
  const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const first = Date.parse(o.start + 'T00:00:00Z');
  const days = Array.from({length: n}, (_, d) => new Date(first + d * 86400000).toISOString().slice(0, 10));
  const source = days.map((_, d) => d !== o.gapDay);
  const swing = Array.from({length: o.weeks}, () => Math.exp(o.weekShock * normal()));
  const weekend = [1, 1, 1, 1, 1.05, 0.9, 0.85];
  const sites = Array.from({length: o.sites}, (_, i) => {
    const level = o.medianGb * Math.exp(o.spread * normal()), trend = o.drift * normal();
    const shape = weekend.map(w => w * (0.6 + 0.8 * random()));
    let state = 'on', surgeLeft = 0;
    const bytes = [], arrived = [];
    for (let d = 0; d < n; d++) {
      const w = Math.floor(d / 7);
      if (d % 7 === 0) {
        if (state === 'on' && random() < o.quiet) state = random() < 0.5 ? 'zero' : 'silent';
        if (surgeLeft) surgeLeft--; else if (random() < o.surge) surgeLeft = 2;
      }
      const gb = level * Math.exp(trend * w) * shape[d % 7] * swing[w] * Math.exp(o.dayNoise * normal()) * (surgeLeft ? 3 : 1);
      const lag = random() < o.late ? 1 + Math.floor(random() * o.maxLag) : 0, lost = random() < o.missing;
      const value = !source[d] || state === 'silent' || lost ? null : state === 'zero' ? 0 : Math.round(gb * 1e9);
      bytes.push(value); arrived.push(d + 1 + lag);
    }
    return {id: 'f' + String(i + 1).padStart(4, '0'), bytes, arrived};
  });
  return {format: FORMAT, kind: 'fixture', provenance: {generator: GENERATOR, seed: String(seed), settings: o,
    note: 'Invented numbers. Not Helium data.'}, days, source, sites};
}

// Add corrections to a made-up panel: now and then a value is replaced days
// later by a different one. The first value stays on record as the earlier
// version. Its own random stream, so makePanel's numbers are untouched.
function withCorrections(raw, seed, options = {}) {
  const o = {rate: 0.01, maxLag: 20, ...options}, random = L.rng(GENERATOR + '|corrections|' + seed);
  const sites = raw.sites.map(s => {
    const bytes = s.bytes.slice(), arrived = s.arrived.slice(), earlier = [];
    s.bytes.forEach((v, d) => {
      const pick = random(), size = random(), lag = random();
      if (v === null || pick >= o.rate) return;
      earlier.push({day: d, bytes: v, arrived: s.arrived[d]});
      bytes[d] = Math.round(v * (0.25 + 1.5 * size));
      arrived[d] = s.arrived[d] + 2 + Math.floor(lag * o.maxLag);
    });
    return {id: s.id, bytes, arrived, earlier};
  });
  return {...raw, availability: 'published', revisionsKept: true, sites,
    provenance: {...raw.provenance, corrections: {seed: String(seed), settings: o}}};
}
// Add reporting gaps: a site stops reporting for a stretch, and usually comes
// back. Again its own random stream. `length` is [shortest, longest] in days.
function withGaps(raw, seed, options = {}) {
  const o = {rate: 0.004, length: [3, 60], stay: 0.25, ...options}, random = L.rng(GENERATOR + '|gaps|' + seed), n = raw.days.length;
  const sites = raw.sites.map(s => {
    const bytes = s.bytes.slice();
    for (let d = 14; d < n; d++) {
      const start = random(), size = random(), gone = random();
      if (start >= o.rate) continue;
      const end = gone < o.stay ? n : Math.min(n, d + o.length[0] + Math.floor(size * (o.length[1] - o.length[0] + 1)));
      for (let x = d; x < end; x++) bytes[x] = null;
      d = end + 7;
    }
    return {...s, bytes};
  });
  return {...raw, sites, provenance: {...raw.provenance, gaps: {seed: String(seed), settings: o}}};
}

module.exports = {GENERATOR, DEFAULTS, makePanel, withCorrections, withGaps};
