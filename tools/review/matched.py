"""Check only aggregate development summaries and compare like dates. No raw panel or held-out input."""
from pathlib import Path
import sys, json, datetime as dt, statistics as stats, math
root=Path(sys.argv[1]) if len(sys.argv)>1 else Path.cwd()
def read(t):
    return json.loads((root/'research/reports'/('2026-12-30-development'+t+'.json')).read_text())
f,r,plan=map(read, ('','-prices','-plan'))
h=json.loads((root/'pipeline/history.json').read_text())
assert h['end']=='2026-10-04'
px={d['day']:d['median_price_raw']/1e8 if d['median_price_raw'] else None for d in h['days']+h['partial']}
assert len(px)==304 and [d for d,v in px.items() if v is None]==['2026-03-29']
assert plan['config']['digest']==r['config']['digest']==f['plan']['config']['digest']
assert plan['panel']['identity']==r['panel']['identity']==f['panel']['identity']
a={x['date']:x for x in f['perDate']}
b={x['date']:x for x in r['dates'] if x['state']=='replayed'}
assert sorted(set(a)-set(b))==['2026-03-23']
assert len(a)==15 and len(b)==14
assert len(h['days'])+len(h['partial'])==len(px)
day=lambda d,i: (dt.date.fromisoformat(d)+dt.timedelta(days=i)).isoformat()
gb=lambda x:round(x['candidateGb']*1e9)-round(x['equalGb']*1e9)
for d,v in b.items():
    assert a[d]['scored']==v['scored'] and a[d]['boards']==v['boards']==10
    assert v['sameScheduled'] and v['demandGb']==a[d]['demandGb']
    assert gb(v)==int(v['bytes'])
    window=[px[day(d,i)] for i in range(14)]
    for m,z in [(stats.mean,'meanPrice'),(min,'minPrice'),(max,'maxPrice')]:
        assert math.isclose(m(window),v[z],rel_tol=1e-12)
    assert v['priceOnLastHistoryDay']==px[day(d,-2)]
assert sum(map(gb,a.values()))==int(f['primary']['pooledBytes'])
assert sum(map(gb,b.values()))==int(r['total']['bytes'])
for label,k in [('All $2 dates',a),('Matched $2 dates',{d:a[d] for d in b}),('Matched daily-price dates',b)]:
    n=sum(x['boards'] for x in k.values())
    total=lambda key:sum(v[key] for v in k.values())
    demand=total('demandGb')
    diff=sum(map(gb,k.values()))/1e9
    wins=sum(x['boardsAhead'] for x in k.values()); losses=sum(x['boardsBehind'] for x in k.values())
    print(label, len(k),'dates',n,'boards',wins,'W',n-wins-losses,'T',losses,'L')
    print(' GB demanded, candidate, equal, delta:', *(round(x,3) for x in [demand,total('candidateGb'),total('equalGb'),diff]))
    print(' candidate%, equal%, delta pp:', *(round(x/demand*100,4) for x in [total('candidateGb'),total('equalGb'),diff]))
    loo=[diff-gb(x)/1e9 for x in k.values()]
    print(' Leave-one-date-out range in GB',round(min(loo),3),round(max(loo),3))
    if 'candidateOnline' in list(k.values())[0]:
        print(' online day 14 totals by candidate and equal',round(total('candidateOnline')*10),round(total('equalOnline')*10))
print('Matched price reversal GB',sum(gb(b[d])-gb(a[d]) for d in b)/1e9)
print('Dates where daily-price candidate beat equal', [d for d in b if gb(b[d])>0])
print('Full demand, $2 paid and persistence')
pol=f['summary']['policies']
for k in ['exact+topup','equal']:
    v=pol[k]
    print(k,'paid',round(v['paidHnt'],3),'GB over no grants per paid HNT',round(v['pooledVsNoneGb']/v['paidHnt'],4))
aa,ee=pol['exact+topup'],pol['equal']
print('Extra payout HNT',aa['paidHnt']-ee['paidHnt'],'extra %',100*(aa['paidHnt']/ee['paidHnt']-1),'hindsight gap captured %',100*aa['pooledVsEqualGb']/ee['hindsightRegretGb'])
clean=f['cleanFollowUpDates']
x,y=aa['afterFunding']['independent'],ee['afterFunding']['independent']
for z in [x,y]:assert z['boards']==70 and z['periods']==7
first=sum(gb(a[d]) for d in clean)/1e9
print('Clean periods',clean)
print('Matched 7 funded GB, week three GB, net GB', first,x['weekThreeVsEqualGb'],first+x['weekThreeVsEqualGb'])
print('Matched 7 grants paid candidate, equal',*(sum(a[d][k] for d in clean) for k in ('candidatePaidHnt','equalPaidHnt')))
for key in ['onlineDay14','onlineDay21']:
    print('Matched 7',key,'candidate / equal',round(70*x[key]),round(70*y[key]))
print('Recorded prices over 196 matched daily dates, mean',stats.mean(px[day(d,i)] for d in b for i in range(14)))

observed=sorted(v for v in px.values() if v is not None)
print('Development prices. n, min, median, max, below 1, below 2:', len(observed), observed[0], stats.median(observed), observed[-1],sum(v < 1 for v in observed),sum(v < 2 for v in observed))
print('Partial coverage',[(v['day'],v['coverage']) for v in h['partial']])
for key in ['completeInWindow','eligible','lookbackVerifiedDays']:
    vals=[row[key] for row in plan['dates']]
    print(key,'total',sum(vals),'min',min(vals),'max',max(vals))
assert sum(row['lost']['noTraffic'] for row in plan['dates'])==441
print('Complete but zero traffic',sum(row['lost']['noTraffic'] for row in plan['dates']))
print('Label in summary.protocol',f['summary']['protocol'])
