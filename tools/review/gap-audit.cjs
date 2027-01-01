'use strict';
// Aggregate accounting using only the supplied report. No records or network.
const root = require('node:path').resolve(process.argv[2]||'.');
const assert = require('node:assert/strict');
const {gaps} = require(root+'/research/reports/2026-12-30-gap-study.json');
const sum = (rows,field) => rows.reduce((s,r)=>s+r[field],0);
const percent = (a,b) => b ? +(a*100/b).toFixed(3) : null;
for (const t of gaps.results){
  const complete=t.months.filter(m=>m.observable);
  const pooled=(g)=>Object.fromEntries(['atRisk','incidentSites','baselineGb','incidentBaselineGb'].map(k=>[k,sum(g,k)]));
  const tot=pooled(complete);
  for (const m of complete){
    assert.equal(m.gapsStarting, m.incidentSites+m.repeatGaps+m.gapsOutsideAtRisk);
    for (const k of Object.keys(tot))assert.ok(Math.abs(sum(m.groups,k)-m[k])<1e-6);
  }
  assert.equal(t.gaps,t.fullyFollowed+t.partlyFollowed.gaps);
  assert.equal(t.fullyFollowed,t.returned+t.notReturned);
  assert.equal(t.gaps,sum(t.groups,'gaps'));
  assert.equal(t.gaps,t.sitesAffected+t.repeatGaps);
  console.log('Threshold', t.threshold, 'days. Fully observable months only.',complete.map(m=>m.month));
  console.log('Incident site-months and 28-day pre-month traffic',tot,'incidence (%)',percent(tot.incidentSites,tot.atRisk),'affected share (%)',percent(tot.incidentBaselineGb,tot.baselineGb));
  console.log('Gap episodes in all observable months',sum(complete,'gapsStarting'),'outside cohort',sum(complete,'gapsOutsideAtRisk'),'within-month repeats in cohort',sum(complete,'repeatGaps'));
  console.log('Return after full 28-day follow-up by event-specific prior-traffic group', t.groups.map(g=>[g.name,g.returned,g.fullyFollowed,percent(g.returned,g.fullyFollowed)]));
  console.log('Event counts (all dates). Repeat fraction (%)',percent(t.repeatGaps,t.gaps),'came back (%)',percent(t.returned,t.fullyFollowed),'alerts later resolved (%)',percent(t.seenAtTheTime.vanishedLater,t.seenAtTheTime.alertsAtTheTime));
  const rows=complete[0].groups.map((s,j)=>{
    const x=pooled(complete.map(m=>m.groups[j]));
    return {stratum:s.name,...x,shareOfAtRiskSites:percent(x.atRisk,tot.atRisk),incidence:percent(x.incidentSites,x.atRisk),shareOfIncidents:percent(x.incidentSites,tot.incidentSites),shareOfBaseline:percent(x.baselineGb,tot.baselineGb),shareOfAffectedTraffic:percent(x.incidentBaselineGb,tot.incidentBaselineGb),pctOfOwnTrafficAffected:percent(x.incidentBaselineGb,x.baselineGb)};
  });
  console.log(rows);
  for(const g of [1,3]){
    const omit=complete.map(m=>percent(rows[g].incidentBaselineGb-m.groups[g].incidentBaselineGb,tot.incidentBaselineGb-m.incidentBaselineGb));
    console.log(rows[g].stratum, 'share of affected prior traffic omitting any one month', [Math.min(...omit),Math.max(...omit)]);
    console.log(rows[g].stratum, 'monthly share of incidents',complete.map(m=>percent(m.groups[g].incidentSites,m.incidentSites)),
      'monthly share of affected prior traffic',complete.map(m=>percent(m.groups[g].incidentBaselineGb,m.incidentBaselineGb)));
  }
}
