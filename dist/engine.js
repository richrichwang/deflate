/* Browser and Node use this exact model. All byte totals are integers. */
(function (root) {
  'use strict';
  const sum = a => a.reduce((x,y)=>x+y,0);
  const weekly = a => sum(a.slice(7,14));
  const growth = a => weekly(a)-sum(a.slice(0,7));
  const typical = a => {
    const ordered = a.slice(0,14).sort((x,y)=>x-y);
    return (ordered[6] + ordered[7]) / 2;
  };
  const rules = {volume:weekly, growth, typical};
  const future = s => sum(s.bytes.slice(14,21));
  function stats(s) {
    const history = s.bytes.slice(0,14);
    const last = weekly(history), prev = sum(history.slice(0,7));
    const change = prev ? 100*(last-prev)/prev : (last?Infinity:0);
    const hnt = s.bones.includes(null) ? null : sum(s.bones)/1e8;
    return {history,last,prev,change,hnt};
  }
  function rank(sites, value) {
    return [...sites].sort((a,b)=>value(b)-value(a) || a.id.localeCompare(b.id));
  }
  function pick(sites, rule) {
    if (!rules[rule]) throw Error('Unknown selection rule');
    return rank(sites, s=>rules[rule](s.bytes.slice(0,14))).slice(0,5).map(s=>s.id);
  }
  function score(sites, ids) {
    const chosen = new Set(ids);
    if (chosen.size!==5 || ids.length!==5 || sites.filter(s=>chosen.has(s.id)).length!==5)
      throw Error('Choose five different hotspots');
    if (sites.length!==20 || sites.some(s=>s.bytes.length!==21 || s.bytes.some(v=>!Number.isSafeInteger(v)||v<0)))
      throw Error('Incomplete round');
    const total = sum(sites.map(future));
    if (total<=0) throw Error('Empty round');
    const bytes=sum(sites.filter(s=>chosen.has(s.id)).map(future));
    return {total,bytes,share:100*bytes/total};
  }
  // Reveal only. Compare all 20-choose-5 lineups on integer byte totals so
  // two shares that round to the same percentage can still rank differently.
  function standing(sites, ids) {
    const selected = score(sites, ids);
    if (new Set(sites.map(s=>s.id)).size!==sites.length || !Number.isSafeInteger(selected.total))
      throw Error('Invalid round for exact ranking');
    const traffic = sites.map(future);
    const distribution = [];
    let rank=1, tied=0, beaten=0;
    function visit(start, remaining, bytes) {
      if (!remaining) {
        if (bytes>selected.bytes) rank++;
        else if (bytes===selected.bytes) tied++;
        else beaten++;
        distribution.push(100*bytes/selected.total);
        return;
      }
      // Increasing indices count each set once regardless of pick order.
      for (let i=start; i<=traffic.length-remaining; i++)
        visit(i+1, remaining-1, bytes+traffic[i]);
    }
    visit(0, ids.length, 0);
    distribution.sort((a,b)=>a-b);
    return {total:distribution.length,rank,tied,beaten,distribution};
  }

  // Redistribute any excess over the cap, then use largest remainders to
  // assign the last whole bones (one bone = 0.00000001 HNT).
  function allocate(weights,budget=100,cap=100) {
    if (weights.some(w=>!Number.isFinite(w)||w<0) || !weights.length ||
      !Number.isFinite(budget)||!Number.isFinite(cap)||budget<0 || weights.length*cap<budget)
      throw Error('Infeasible budget');
    let left=Math.round(budget*1e8);
    const ceiling=Math.round(cap*1e8), result=weights.map(()=>0);
    let pool=weights.map((_,i)=>i);
    while (pool.length && left) {
      const w=sum(pool.map(i=>weights[i]));
      const parts=pool.map(i=>({i,n:left*(w ? weights[i]/w : 1/pool.length)}));
      const over=parts.filter(p=>p.n>=ceiling);
      if(over.length) {
        for (const p of over) {result[p.i]=ceiling; left-=ceiling;}
        pool=pool.filter(i=>!over.some(p=>p.i===i));
        continue;
      }
      for (const {i,n} of parts) {result[i]=Math.floor(n);left-=result[i];}
      const frac=p=>p.n-Math.floor(p.n);
      const order=parts.sort((a,b)=>frac(b)-frac(a)||a.i-b.i);
      for (let j=0;j<left;j++) result[order[j].i]++;
      break;
    }
    return result;
  }
  // Every money assumption in one place, so the page copy, the tests and the
  // replay all read the same numbers. Dollars except budget and cap (HNT).
  const model = Object.freeze({days:14, budget:100, cap:15, reserve:5, fee:0.10});
  const policies = ['none','draft','equal','weighted','capped'];

  // THE ONE DAILY STEP. Every ledger in the project is this function, run once
  // per site per day: the fixed-price replay, the daily-price replay and the
  // days after funding. In order: the instalment arrives; cash is checked
  // against the day's cost; an open site pays the cost; then it earns the fee
  // on that day's traffic. A site that cannot pay closes and nothing more
  // happens to it that day. `bytes` is a whole number and is never rounded.
  function step(cash,grant,cost,bytes) {
    const ready=cash+grant;
    if (ready+1e-10<cost) return {open:false,start:cash,grant,ready,cost:0,income:0,end:ready};
    const income=model.fee*(bytes/1e9);
    return {open:true,start:cash,grant,ready,cost,income,end:ready-cost+income};
  }

  // One site, one grant, 14 visible days. Every screen, ledger, comparison and
  // rank goes through this function, so they cannot disagree. Each morning the
  // installment arrives first. A site that then holds less than the daily cost
  // closes for good: that morning's installment counts as paid, later ones
  // stay unpaid. An open site pays the cost, then earns the fee on its traffic.
  // `price` is dollars per HNT: one number for every day, or a list with one
  // price per day. A list must have a real price for each of the 14 days.
  function runSite(bytes,bones,cost,price,cut) {
    const daily=Array.isArray(price);
    if (daily ? price.length<model.days || price.slice(0,model.days).some(p=>typeof p!=='number'||!Number.isFinite(p)||p<0)
              : typeof price!=='number'||!Number.isFinite(price)||price<0)
      throw Error('One price for each of the '+model.days+' days, as a number that is not negative');
    let cash=model.reserve, days=0, paidDays=0, served=0, closed=null;
    const ledger=[];
    for (let d=0;d<model.days && closed===null;d++) {
      const pays=!(cut && d>=7), at=daily?price[d]:price, grant=pays?bones/1e8*at/model.days:0, gb=bytes[d]/1e9;
      if (pays) paidDays++;
      const s=step(cash,grant,cost,bytes[d]);
      ledger.push({day:d,start:s.start,grant:s.grant,ready:s.ready,open:s.open,gb,cost:s.cost,income:s.income,end:s.end,price:at});
      cash=s.end;
      if (!s.open) { closed=d; break; }
      served+=bytes[d];days++;
    }
    // paidBones: what was actually handed over, in bones. The budget is what was scheduled; this is what left it.
    return {days,paidDays,paidBones:bones*paidDays/model.days,served,closed,cash,ledger};
  }

  // Stress-test the 14 visible days only. A historical replay would otherwise
  // leak information about the seven hidden days. The grant is fixed upfront.
  // 'none' runs the same demand and costs with every grant set to zero.
  // `served` and `servedBytes` are exact integers. GB and shares derive from them.
  function simulate(sites,policy,cost,price,cut,ids=[]) {
    if(!policies.includes(policy)) throw Error('Unknown grant rule');
    const selected=new Set(ids);
    if(policy==='draft' && (ids.length!==5 || selected.size!==5 ||
       new Set(sites.filter(s=>selected.has(s.id)).map(s=>s.id)).size!==5))
      throw Error('Choose five different hotspots from this board');
    const weights=sites.map(s=>{
      if(policy==='draft') return Number(selected.has(s.id));
      return policy==='equal'?1:sum(s.bytes.slice(0,model.days));
    });
    return replay(sites,allocate(weights,policy==='none'?0:model.budget,policy==='capped'?model.cap:model.budget),cost,price,cut);
  }

  // Replay one board under any grant schedule. `grants` holds one whole number
  // of bones per site, in the same order as `sites`. simulate() above and the
  // flexible planner both end here, so a fixed rule and a hand-made plan can
  // never be scored by different arithmetic.
  function replay(sites,grants,cost,price,cut) {
    if(!Array.isArray(grants) || grants.length!==sites.length || grants.some(g=>!Number.isSafeInteger(g)||g<0))
      throw Error('One whole grant per site');
    const daily=Array(model.days).fill(0);
    const rows=sites.map((s,i)=>{
      const r=runSite(s.bytes,grants[i],cost,price,cut), asked=sum(s.bytes.slice(0,model.days));
      for (const l of r.ledger) if(l.open) daily[l.day]++;
      return {...s,hnt:grants[i]/1e8,days:r.days,paidDays:r.paidDays,paid:grants[i]*r.paidDays/model.days/1e8,
        served:r.served,gb:r.served/1e9,demand:asked/1e9,closed:r.closed,cash:r.cash,ledger:r.ledger};
    });
    const servedBytes=sum(rows.map(r=>r.served)), demandBytes=sum(sites.map(s=>sum(s.bytes.slice(0,model.days))));
    const scheduled=sum(grants)/1e8, paid=sum(rows.map(r=>r.paid));
    return {rows,daily,live:daily[model.days-1],share:demandBytes?100*servedBytes/demandBytes:0,
      top:sum(grants.slice().sort((a,b)=>b-a).slice(0,5))/1e8,
      servedBytes,demandBytes,gb:servedBytes/1e9,demand:demandBytes/1e9,
      siteDays:sum(daily),scheduled,paid,unpaid:scheduled-paid};
  }

  // What one site's ledger adds up to. Staying online, covering costs and the
  // closing day are three separate facts: a site can last all 14 days purely
  // by spending its starting cash. Classification uses full precision. Money
  // here is a sum of at most 42 doubles, so a millionth of a dollar is far
  // above rounding error and far below a cent. Round only when displaying.
  const CENT_DUST=1e-6;
  function accounts(row) {
    const open=row.ledger.filter(l=>l.open);
    const fees=sum(open.map(l=>l.income)), expenses=sum(open.map(l=>l.cost));
    const operating=fees-expenses, grants=sum(row.ledger.map(l=>l.grant));
    return {fees,expenses,operating,grants,start:model.reserve,end:row.cash,
      survived:row.closed===null,closed:row.closed,
      result:operating>CENT_DUST?'surplus':operating<-CENT_DUST?'shortfall':'even',
      drew:row.cash<model.reserve-CENT_DUST};
  }

  // What the grants changed. Run the rule, run the same board with no grants,
  // and subtract. Both idle figures use HNT actually paid, not scheduled:
  // `idle` is paid to sites that gained no operating days (a day with zero
  // traffic still counts as an operating day), `idleGb` is paid to sites that
  // served no extra traffic.
  function compare(sites,policy,cost,price,cut,ids=[]) {
    return versus(simulate(sites,policy,cost,price,cut,ids),simulate(sites,'none',cost,price,cut));
  }
  // The same subtraction for any two replays of one board.
  function versus(funded,base) {
    const rows=funded.rows.map((r,i)=>{
      const b=base.rows[i];
      return {id:r.id,name:r.name,hnt:r.hnt,paid:r.paid,days:r.days,baseDays:b.days,
        gb:r.gb,baseGb:b.gb,extraDays:r.days-b.days,extraBytes:r.served-b.served,extraGb:(r.served-b.served)/1e9};
    });
    return {funded,base,rows,
      extraBytes:funded.servedBytes-base.servedBytes,extraGb:(funded.servedBytes-base.servedBytes)/1e9,
      extraShare:funded.share-base.share,
      extraDays:funded.siteDays-base.siteDays,extraLive:funded.live-base.live,
      idle:sum(rows.filter(r=>r.extraDays===0).map(r=>r.paid)),
      idleGb:sum(rows.filter(r=>r.extraBytes===0).map(r=>r.paid))};
  }

  // The single site whose served traffic differs most between two runs of
  // the same board. `gap` is GB served in `a` minus GB served in `b`. It says
  // nothing about who won, so verdicts use decompose() below instead.
  function pivot(a,b) {
    let best=null;
    a.rows.forEach((r,index)=>{
      const gap=r.gb-b.rows[index].gb;
      if (gap!==0 && (!best || Math.abs(gap)>Math.abs(best.gap))) best={index,id:r.id,name:r.name,gap};
    });
    return best;
  }

  // Split the gap between two runs into what the winner gained and what it
  // gave up, site by site. Rows are matched by ID, never by position. Exact
  // byte totals decide the winner. `gains` and `losses` are both positive and
  // both from the winner's side (from `a`'s side when traffic ties). Equal
  // gaps are ordered by site ID so the same input always names the same site.
  function decompose(a,b) {
    const other=new Map(b.rows.map(r=>[r.id,r]));
    if (other.size!==b.rows.length || a.rows.length!==other.size || a.rows.some(r=>!other.has(r.id)))
      throw Error('Both runs must cover the same sites');
    const gaps=a.rows.map(r=>({id:r.id,name:r.name,bytes:r.served-other.get(r.id).served}));
    const total=sum(gaps.map(g=>g.bytes)), flip=total<0?-1:1;
    const side=keep=>{
      const sites=gaps.filter(g=>keep(g.bytes*flip)).map(g=>({...g,bytes:Math.abs(g.bytes)}))
        .sort((x,y)=>y.bytes-x.bytes || (x.id<y.id?-1:x.id>y.id?1:0));
      return {bytes:sum(sites.map(s=>s.bytes)),count:sites.length,sites};
    };
    const gains=side(v=>v>0), losses=side(v=>v<0);
    return {winner:total>0?'a':total<0?'b':null,net:Math.abs(total),gains,losses,
      identical:gains.count+losses.count===0,offsetting:total===0&&gains.count>0};
  }
  const api={sum,weekly,growth,typical,future,stats,rank,pick,score,standing,allocate,step,runSite,simulate,replay,accounts,compare,versus,pivot,decompose,model,policies};
  if(typeof module!=='undefined') module.exports=api;
  else root.Signal=api;
})(globalThis);
