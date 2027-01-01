/* Flexible grants: the fourth view of the Funding lab tab, open only after a
   funding draft has been submitted. Any whole number of HNT to any site, up to
   a budget. It is an unranked workspace: nothing here can change the forecast,
   the funding submissions or their ranks. All arithmetic lives in planner.js,
   which is handed the 14 visible days and nothing later. */
const P=window.SignalPlanner;
let flexMemo={key:''}, flexUI=null;
const phone=()=>matchMedia('(max-width:880px)').matches;
const xgb=bytes=>bytes>0&&bytes<5e6?'+<0.01':plus(bytes/1e9);
const flexKey=()=>'signal-flex-'+data.version;
const canFlex=()=>locked&&!!fund.last;

/* ------------------------------------------------------------- saved state */

// Its own storage key. A damaged flexible save can never take a forecast or a
// funding result down with it, and it is read back only for the same dataset,
// board, forecast and first funding attempt.
function savedFlex(){
 try{const v=JSON.parse(localStorage.getItem(flexKey())||'{}');return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch{return {}}
}
const flexCtx=()=>({dataset:data.version,board,link:P.link(chosen,fund.first)});
function loadFlex(){
 flex=locked&&fund.first?P.restore(savedFlex()[index],flexCtx()):null;flexUI=null;
}
function saveFlex(){
 const all=savedFlex();
 if(flex&&locked&&fund.first)all[index]=P.record(flex,flexCtx());else delete all[index];
 try{localStorage.setItem(flexKey(),JSON.stringify(all))}catch{}
}

/* ------------------------------------------------------------ calculations */

// The payoff table depends on the board and the money settings. The solver
// also depends on the budget. Each is rebuilt only when its inputs change, so
// a token edit or a move of the minimum-online slider is lookups only.
function flexCalc(){
 const set=flex.scenario, B=flex.budget, tkey=P.cacheKey(data.version,index,set), key=tkey+'|'+B+'|'+fund.last.ids.join(',');
 if(flexMemo.key===key)return flexMemo;
 const reuse=flexMemo.tkey===tkey, sites=reuse?flexMemo.sites:P.visible(board.sites), table=reuse?flexMemo.table:P.payoffs(sites,set);
 const solution=P.solve(table,B), run=g=>P.evaluate(table,g), best5ids=P.bestFive(table,B);
 const w=P.fractional(sites,'weighted',B,set), c=P.fractional(sites,'capped',B,set);
 const frac=x=>({servedBytes:x.c.funded.servedBytes,demandBytes:x.c.funded.demandBytes,extraBytes:x.c.extraBytes,live:x.c.funded.live,scheduled:x.c.funded.scheduled,paid:x.c.funded.paid});
 return flexMemo={key,tkey,sites,table,solution,curve:P.tradeoffs(table,solution),
  none:run(table.map(()=>0)),equal:run(P.equalPlan(table,B)),mine5:run(P.fivePlan(table,B,fund.last.ids)),best5:run(P.fivePlan(table,B,best5ids)),best5ids,
  weighted:frac(w),capped:frac(c),capIdle:P.sameBones(w.bones,c.bones)};
}
function flexNow(){
 const c=flexCalc(), grants=P.vector(flex,c.table), mine=P.evaluate(c.table,grants);
 return {c,grants,mine,money:P.ledgerTotals(mine,flex.budget),target:c.solution.plan(flex.minimum)};
}
function flexOrder(key,desc){
 const {c,mine}=flexNow();
 const value={name:(t,r)=>t.name,d14:t=>t.demand,extra:(t,r)=>r.extraBytes,days:(t,r)=>r.days,grant:(t,r)=>r.hnt}[key];
 return c.table.map((t,i)=>({id:t.id,v:value(t,mine.rows[i]),d:t.demand}))
  .sort((a,b)=>(desc?-1:1)*(a.v>b.v?1:a.v<b.v?-1:0)||b.d-a.d||(a.id<b.id?-1:1)).map(r=>r.id);
}

/* ----------------------------------------------------------------- screen */

function fiveTag(){
 const s=fund.last.set, place=F.rank(board.sites,F.gains(board.sites,s),fund.last.ids);
 return '<span class="tag five">Five-grant rank · '+(place.allTied?'all tied':(place.tied>1?'tied ':'')+'#'+fmt(place.rank,0))+'</span>';
}
function renderFlex(){
 if(!flex){flex=P.fresh(P.visible(board.sites),fund.last.ids,fund.scenario);saveFlex()}
 const {c}=flexNow(), set=flex.scenario;
 if(!flexUI){flexUI={key:'grant',desc:true,order:flexOrder('grant',true),site:null,note:null,drag:false,applied:null};flexUI.site=flexUI.order[0]}
 const slider=(id,label,min,max,v)=>'<label class="range inline"><span>'+label+'</span><input id="'+id+'" type="range" min="'+min+'" max="'+max+'" step=".25" value="'+v+'" aria-valuetext="'+usd(v)+'"><output for="'+id+'" aria-live="off">'+usd(v)+'</output></label>';
 const head=(key,label,cls='')=>'<button class="'+cls+(flexUI.key===key?' sort':'')+'" data-action="flexsort" data-id="'+key+'">'+label+(flexUI.key===key?ico('down',13):'')+'</button>';
 const rows=flexUI.order.map(id=>{
   const t=c.table.find(x=>x.id===id), s=c.sites.find(x=>x.id===id);
   return '<div class="grid flexgrid row" data-site="'+id+'"><button class="inspect" data-action="flexsite" data-id="'+id+'"><b>'+t.name+'</b></button>'+
    '<button class="trend" tabindex="-1" data-action="flexsite" data-id="'+id+'" aria-label="Inspect '+t.name+'">'+chart([{values:s.bytes}])+'</button>'+
    '<span class="figure d14">'+gb(t.demand)+'</span><span class="xgb"></span><span class="odays"></span>'+
    '<div class="stepper"><button data-action="flexstep" data-id="'+id+'" data-d="-1" aria-label="Remove one HNT from '+t.name+'">−</button>'+
    '<input class="amt" type="text" inputmode="numeric" autocomplete="off" maxlength="4" data-id="'+id+'" aria-label="HNT granted to '+t.name+'">'+
    '<button data-action="flexstep" data-id="'+id+'" data-d="1" aria-label="Add one HNT to '+t.name+'">+</button></div><span class="hint"></span></div>';
 }).join('');
 main.innerHTML='<section class="masthead fundhead flexhead"><div class="context"><div class="kicker">Funding lab <span>·</span> Round '+(index+1)+' <span>·</span> '+board.name+'</div>'+
  '<h1>Flexible grants</h1><p>Give any whole number of HNT to any site, up to the budget. HNT you do not schedule stays unspent.</p></div>'+
  '<div class="roundbar">'+picker()+'<button class="quiet" data-action="flexback">'+ico('undo',15)+'Back to funding results</button></div>'+
  '<div class="tags"><span class="tag sim">Simulation · '+SEEN()+'</span><span class="tag">Exploration · No rank</span>'+forecastTag()+fiveTag()+'</div></section>'+
  '<div class="simbar flexbar" role="group" aria-label="Budget and assumptions"><div class="budgetpick" role="group" aria-label="Budget in HNT"><span>Budget</span><div class="seg">'+
  P.BUDGETS.map(b=>'<button data-action="flexbudget" data-id="'+b+'" aria-pressed="'+(b===flex.budget)+'" aria-label="'+b+' HNT budget">'+b+'</button>').join('')+'</div><i>HNT</i></div>'+
  slider('fprice','HNT price',0,8,set.price)+slider('fcost','Daily cost',.25,5,set.cost)+
  '<label class="switch"><input type="checkbox" id="fcut" '+(set.cut?'checked':'')+'>Stop payouts after day 7</label>'+
  '<button class="link" data-action="flexdefaults">Reset assumptions</button></div>'+
  '<section class="outcome mine flexout" id="flexout" aria-label="Your plan under these settings"></section>'+
  '<div class="layout flexlayout"><section class="panel board" id="flextable"><div class="panelhead"><h2>Hotspots <small>'+c.table.length+'</small></h2>'+
  '<div class="tools"><button class="quiet undo" data-action="flexundo" id="flexundo">'+ico('undo',14)+'Undo</button><button class="quiet" data-action="flexclear">Clear</button>'+
  '<button class="quiet" data-action="flexequal">Split equally</button><button class="quiet" data-action="flexfive">Copy my five</button></div></div>'+
  '<p class="flexnote" id="flexnote" role="status" aria-live="polite"></p>'+
  '<div class="grid flexgrid labels '+(flexUI.desc?'':'asc')+'">'+head('name','Hotspot')+'<span class="trendhead">Daily demand</span>'+head('d14','14 days <i>GB</i>','d14')+head('extra','Extra <i>GB</i>','xgb')+
  head('days','Days','odays')+head('grant','Grant <i>HNT</i>','granthead')+'<span class="hint">Suggested</span></div>'+rows+
  '<div class="footnote">Rows hold their order while you edit. Choose a column heading to sort again. Demand is recorded traffic for '+SEEN()+', and each row’s chart has its own scale. Extra GB compares each site with a zero grant. A grant is scheduled up front and paid in 14 daily installments while the site is open, including the morning it cannot open.</div></section>'+
  '<aside id="flexside"><div class="panel pad" id="flexgoal"><div class="between"><h2>Best plan in hindsight</h2><span class="tag sim">Hindsight</span></div>'+
  '<div class="between minrow"><label for="fmin">Minimum online on day 14</label><output id="fminout" for="fmin"></output></div>'+
  '<input type="range" id="fmin" min="0" max="'+c.table.length+'" step="1" value="'+flex.minimum+'">'+
  '<div id="fcurve"></div><div id="flexpreview" aria-live="polite"></div>'+
  '<button class="primary wide" data-action="flexapply" id="flexapply">Apply suggested plan</button>'+
  '<p class="muted">Moving the slider only previews a plan. Your grants change when you apply it.</p></div>'+
  '<div class="panel pad" id="flexsite"></div></aside></div><div id="flexmore"></div><div id="dock"></div>';
 flexDraw();
}

// Redraw every number from the current plan. Rows are patched in place, so
// the page does not jump and the control in use keeps its focus.
function flexDraw(){
 const now=flexNow(), {c,grants,mine,money,target}=now, set=flex.scenario, B=flex.budget, n=c.table.length;
 const at=id=>c.table.findIndex(t=>t.id===id);
 if(at(flexUI.site)<0)flexUI.site=flexUI.order[0];

 // Outcome, budget and the gap to equal shares.
 const eq=P.gap(mine.servedBytes,c.equal.servedBytes), w=v=>Math.max(0,Math.min(100,100*v/B));
 const fact=(k,v,note,cls='')=>'<div class="'+cls+'"><dt>'+k+'</dt><dd>'+v+'</dd><small>'+note+'</small></div>';
 $('#flexout').innerHTML='<div class="lead"><small>Your plan</small><b>'+xgb(mine.extraBytes)+' GB</b><span>Additional traffic served vs no grants</span></div><dl class="facts2">'+
  fact('Traffic served',P.shareText(mine.servedBytes,mine.demandBytes),mine.demandBytes?P.shareText(c.none.servedBytes,c.none.demandBytes)+' with no grants'+(mine.missedBytes&&mine.share>=99.995?' · '+fmt(mine.missedBytes,0)+' bytes missed':''):'on this board')+
  fact('Online on day 14',mine.live+' of '+n,mine.live-c.none.live?plus(mine.live-c.none.live,0)+' vs no grants':'same as no grants')+
  '<div class="budget"><dt>Budget · up to '+B+' HNT</dt><dd>'+money.scheduled+' <small>scheduled</small> · '+money.left+' <small>left to allocate</small></dd>'+
  '<div class="meter" role="img" aria-label="'+money.scheduled+' of '+B+' HNT scheduled, '+fmt(money.paid)+' paid, '+fmt(money.unpaid)+' scheduled but unpaid, '+money.left+' left to allocate"><i data-bar="paid" style="width:'+w(money.paid)+'%"></i><u data-bar="unpaid" style="width:'+w(money.unpaid)+'%"></u></div>'+
  '<small><span class="k paid">'+fmt(money.paid)+' actually paid</span> <span class="k unpaid">'+fmt(money.unpaid)+' scheduled but unpaid</span></small></div>'+
  '<div class="vsequal"><dt>Against equal shares</dt><dd class="'+(eq.bytes>0?'pos':eq.bytes<0?'neg':'')+'">'+(eq.bytes?F.gbText(Math.abs(eq.bytes))+' GB '+(eq.bytes>0?'ahead':'behind'):'Tied')+'</dd>'+
  '<small>Equal shares gives '+B/n+' HNT to each site and serves '+P.shareText(c.equal.servedBytes,c.equal.demandBytes)+'</small></div></dl>';

 // Table rows.
 const full=money.left<1;
 for(const el of document.querySelectorAll('#flextable .row')){
   const i=at(el.dataset.site), r=mine.rows[i], g=grants[i], want=target.feasible?target.grants[i]:null;
   el.classList.toggle('selected',g>0);el.classList.toggle('focus',el.dataset.site===flexUI.site);
   const [name,,,extra,days,step,hint]=el.children, [less,box,more]=step.children;
   name.setAttribute('aria-label','Inspect '+r.name+(g?', funded with '+g+' HNT':', no grant'));
   name.setAttribute('aria-pressed',el.dataset.site===flexUI.site);
   extra.textContent=r.extraBytes?xgb(r.extraBytes):'0.00';
   days.innerHTML=r.days+'<small>/14</small>'+(r.alive?'':'<span class="sr"> closed early</span>');days.classList.toggle('neg',!r.alive);
   if(document.activeElement!==box||box.dataset.was!==String(g))box.value=g;
   box.dataset.was=g;box.removeAttribute('aria-invalid');
   less.setAttribute('aria-disabled',g<1);more.setAttribute('aria-disabled',full);
   hint.innerHTML=want===null||want===g?'':'<span aria-label="Suggested: '+want+' HNT">→ '+want+'</span>';
 }
 const last=flex.undo[flex.undo.length-1], undoBtn=$('#flexundo');
 undoBtn.disabled=!last;undoBtn.title=last?'Undo: '+last.label:'Nothing to undo';
 for(const b of document.querySelectorAll('.budgetpick button'))b.setAttribute('aria-pressed',+b.dataset.id===B);
 const note=flexUI.note;
 $('#flexnote').className='flexnote'+(note?(note.bad?' bad':' good'):'');
 $('#flexnote').innerHTML=note?'<span>'+note.text+'</span>'+(note.undo&&last?'<button class="link" data-action="flexundo">'+ico('undo',14)+' Undo</button>':''):'';

 flexGoal(now);flexSite(now);flexMore(now);
 $('#dock').innerHTML='<button class="quiet count" data-action="flextop"><b>'+money.left+' left</b><small>'+money.scheduled+' of '+B+' HNT</small></button>'+
  '<button class="quiet" data-action="flexundo" '+(last?'':'disabled')+'>'+ico('undo',15)+'Undo</button><button class="primary" data-action="flexgoal">Best plan'+ico('down',16)+'</button>';
}

// The optimizer panel: what the best whole-HNT plan would have been, the cost
// of a minimum-online target, and exactly what applying it would change.
function flexGoal({c,grants,mine,target}){
 const m=flex.minimum, n=c.table.length, free=c.curve[0], B=flex.budget;
 $('#fmin').value=m;$('#fmin').setAttribute('aria-valuetext',m?'At least '+m+' of '+n+' sites':'Any number of sites');
 $('#fminout').textContent=m?m+' of '+n:'Any';
 // Best share at each target, 0 to 20. Out-of-reach targets are hatched.
 const ok=c.curve.filter(r=>r.feasible), lo=Math.min(...ok.map(r=>r.share)), hi=free.share, span=hi-lo;
 const label='Most traffic any plan could serve at each minimum, from 0 to '+n+' sites: '+c.curve.map(r=>r.minimum+(r.feasible?' '+P.shareText(r.bytes,mine.demandBytes):' out of reach')).join(', ')+'.';
 $('#fcurve').innerHTML='<div class="curve" role="img" aria-label="'+label+'">'+c.curve.map(r=>'<i class="'+(r.feasible?(r.frontier?'edge ':''):'out ')+(r.minimum===m?'at':'')+'" style="height:'+(r.feasible?(span?30+70*(r.share-lo)/span:100):100)+'%"></i>').join('')+'</div>'+
  '<div class="between caption"><span>Any</span><span>'+(span?'Bar height: best traffic share, '+P.shareText(ok.at(-1).bytes,mine.demandBytes)+' to '+P.shareText(free.bytes,mine.demandBytes):c.solution.maxLive<n?'Every reachable target serves the same traffic':'Every target serves the same traffic')+'</span><span>'+n+'</span></div>';
 const btn=$('#flexapply');
 let html;
 if(!target.feasible){
   html='<p class="verdict neg">Out of reach at these settings.</p><p>No plan within '+B+' HNT keeps '+m+' sites online on day 14. The most any plan can keep is '+target.maxLive+'. Your grants are unchanged.</p>';
   btn.disabled=true;btn.textContent='No plan meets this target';
 } else {
   const diff=P.changes(c.table,grants,target.grants), delta=target.bytes-mine.servedBytes, row=c.curve[m];
   html='<div class="between suggested"><b class="score">'+P.shareText(target.bytes,mine.demandBytes)+'</b><span>'+target.live+' of '+n+' online</span></div>'+
    '<p class="sub">'+target.spent+' of '+B+' HNT scheduled · '+(delta?xgb(delta)+' GB vs your plan':'same traffic as your plan')+'</p>'+
    '<p class="statement">'+(!m?'The most traffic any whole-HNT plan could have served, using the least HNT.':
     row.lostBytes?'Keeping at least '+m+' online costs '+F.gbText(row.lostBytes)+' GB, or '+(row.lostPoints<0.005?'less than 0.01':fmt(row.lostPoints))+' percentage points of traffic, against the best plan with no minimum.':
     'This target costs no traffic. '+(target.spent>free.spent?'It takes '+(target.spent-free.spent)+' more HNT than the best plan with no minimum.':'The best plan with no minimum already meets it.'))+'</p>'+
    (diff.length?'<div class="delta"><h3>Applying changes '+diff.length+' '+(diff.length===1?'site':'sites')+'</h3><ul class="chips">'+diff.map(d=>'<li>'+d.name+' <b>'+d.from+' → '+d.to+'</b></li>').join('')+'</ul></div>':
     '<p class="same">'+ico('check',14)+' Your plan already matches this one.</p>'+(flexUI.applied?'<div class="delta"><h3>Last applied · '+flexUI.applied.length+' '+(flexUI.applied.length===1?'site':'sites')+' changed</h3><ul class="chips">'+flexUI.applied.map(d=>'<li>'+d.name+' <b>'+d.from+' → '+d.to+'</b></li>').join('')+'</ul></div>':''));
   btn.disabled=!diff.length;btn.textContent=diff.length?'Apply suggested plan':'Already your plan';
 }
 paint($('#flexpreview'),html);
}

// One site: its days, the first morning it could not open, what one token
// more or less would do, and the cash chart and ledger behind those words.
function sitePanel({c,grants},id,inSheet){
 const i=c.table.findIndex(t=>t.id===id), site=c.sites[i], g=grants[i], set=flex.scenario, B=flex.budget;
 const look=P.inspect(site,g,set), zero=g?P.inspect(site,0,set):look, row=look.row, m=P.marginal(c.table,grants,i,B);
 const cells=Array.from({length:14},(_,d)=>'<i class="'+(d<row.days?'on':row.closed===d?'fail':'off')+'"></i>').join('');
 const effect=s=>[s.bytes?(s.bytes>0?'+':'−')+F.gbText(Math.abs(s.bytes))+' GB':'no change in traffic',
   s.days?(s.days>0?'+':'−')+Math.abs(s.days)+(Math.abs(s.days)===1?' day':' days')+' open':'',
   s.alive>0?'online on day 14':s.alive<0?'no longer online on day 14':''].filter(Boolean).join(' · ').replace(/^n/,'N');
 const lines=g?[{name:'Your plan',row,cls:'mine'},{name:'No grant',row:zero.row,cls:'other'}]:[{name:'No grant',row,cls:'ink'}];
 return (inSheet?'':'<div class="between"><h2>'+site.name+'</h2><b class="amount">'+g+' HNT</b></div>')+
  '<div class="daystrip" role="img" aria-label="Open '+row.days+' of 14 days'+(look.fail?'. Could not open on day '+look.fail.day:'')+'">'+cells+'</div>'+
  '<div class="between caption"><span>Day 1</span><span>'+row.days+' of 14 days open'+(look.fail?' · closed day '+look.fail.day:'')+'</span><span>Day 14</span></div>'+
  '<p class="statement">'+P.liquidity(site.name,look,set)+'</p>'+
  (g?'<p class="muted">'+fmt(row.paid)+' of '+g+' HNT paid ('+usd(row.paid*set.price)+')'+(g-row.paid>1e-9?'. '+fmt(g-row.paid)+' HNT stayed unpaid.':'.')+' Without a grant it opens '+zero.row.days+' of 14 days.</p>':'')+
  '<dl class="marg"><div><dt>One more HNT'+(m.plus?.hypothetical?' <span class="tag">Hypothetical</span>':'')+'</dt><dd>'+(m.plus?effect(m.plus)+(m.plus.hypothetical?'. The budget is fully scheduled, so free one HNT elsewhere to try it.':''):'It already holds the whole budget.')+'</dd></div>'+
  '<div><dt>One HNT less</dt><dd>'+(m.minus?effect(m.minus):'It has no grant to reduce.')+'</dd></div>'+
  '<div><dt>Next threshold</dt><dd>'+(m.threshold?'<b>'+m.threshold.grant+' HNT</b> ('+m.threshold.add+' more): '+effect(m.threshold)+'.'+(m.threshold.affordable?'':' Needs '+m.threshold.free+' HNT freed from other sites.'):
    'No larger grant within the '+B+' HNT budget changes its traffic or its day-14 status.')+'</dd></div></dl>'+
  cashChart(lines,set.cost)+ledgerTable(lines,site,set.cost,inSheet?'flexledger-sheet':'flexledger');
}
function flexSite(now){
 paint($('#flexsite'),sitePanel(now,flexUI.site,false));
 const sheet=modal.open&&modal.querySelector('.flexsheet');
 if(!sheet)return;
 // The phone editor. Its stepper is patched, never rebuilt, so a tap that
 // follows typing still lands on the button it was aimed at.
 const id=sheet.dataset.id, g=now.grants[now.c.table.findIndex(t=>t.id===id)], box=modal.querySelector('.amt'), [less,,more]=modal.querySelector('.bigstep').children, note=flexUI.note;
 if(document.activeElement!==box||box.dataset.was!==String(g))box.value=g;
 box.dataset.was=g;box.removeAttribute('aria-invalid');
 less.setAttribute('aria-disabled',g<1);more.setAttribute('aria-disabled',now.money.left<1);
 $('#sheetnote').className='sheetnote'+(note&&note.bad?' bad':'');
 $('#sheetnote').textContent=note&&note.bad?note.text:now.money.left+' of '+flex.budget+' HNT left to allocate';
 paint(sheet,sitePanel(now,id,true));
}
function flexSheet(id){
 const now=flexNow(), t=now.c.table.find(x=>x.id===id);
 openSheet(t.name,'<p class="sheetset"><span class="tag sim">Simulation · '+SEEN()+'</span> '+setText(flex.scenario)+'</p>'+
  '<div class="bigstep"><button class="quiet" data-action="flexstep" data-id="'+id+'" data-d="-1" aria-label="Remove one HNT from '+t.name+'">−</button>'+
  '<label><input class="amt" type="text" inputmode="numeric" autocomplete="off" maxlength="4" data-id="'+id+'" aria-label="HNT granted to '+t.name+'"><span>HNT</span></label>'+
  '<button class="quiet" data-action="flexstep" data-id="'+id+'" data-d="1" aria-label="Add one HNT to '+t.name+'">+</button></div>'+
  '<p class="sheetnote" id="sheetnote" role="status" aria-live="polite"></p><div class="flexsheet" data-id="'+id+'"></div>','low');
 flexSite(now);
}

// Every rule side by side at this budget, and where each HNT went.
function flexMore({c,grants,mine,money,target}){
 const B=flex.budget, n=c.table.length, m=flex.minimum, demand=mine.demandBytes, namesOf=ids=>ids.map(id=>c.table.find(t=>t.id===id).name).join(', ');
 const best=target.feasible?P.evaluate(c.table,target.grants):null;
 const list=[
  {key:'mine',name:'Your plan',note:'Up to '+B+' HNT · whole tokens, any site',run:mine},
  {key:'best',name:'Best plan in hindsight',note:'Up to '+B+' HNT · '+(m?'at least '+m+' online':'no minimum online'),run:best,missing:'No plan keeps '+m+' online'},
  {key:'equal',name:'Equal shares',note:'All '+B+' HNT · '+B/n+' to each of the '+n+' sites',run:c.equal},
  {key:'five',name:'Your five grants',note:'All '+B+' HNT · '+B/5+' each to '+namesOf(fund.last.ids),run:c.mine5},
  {key:'best5',name:'Best five in hindsight',note:'All '+B+' HNT · '+B/5+' each to '+namesOf(c.best5ids),run:c.best5},
  {key:'weighted',name:'By traffic',note:'All '+B+' HNT · in proportion to 14-day traffic',run:c.weighted,frac:true},
  {key:'capped',name:'15 HNT cap',note:c.capIdle?'Same allocation as by traffic. No site reaches the cap':'All '+B+' HNT · by traffic, at most 15 per site',run:c.capped,frac:true,dup:c.capIdle},
  {key:'none',name:'No grants',note:'Every grant set to zero',run:c.none}];
 // A duplicate allocation is not counted as a second winner.
 const rivals=list.filter(r=>r.run&&r.key!=='none'&&!r.dup), top=Math.max(...rivals.map(r=>r.run.servedBytes));
 const leaders=rivals.filter(r=>r.run.servedBytes===top), lead=demand&&top>c.none.servedBytes?(leaders.length>1?'Tied for most traffic':'Most traffic'):'';
 const row=r=>{
   const f=r.run, me=r.key==='mine';
   const tags=(me?'<span class="you">'+ico('check',12)+'You</span>':'')+(f&&lead&&!r.dup&&f.servedBytes===top?'<span class="best">'+ico('up',12)+lead+'</span>':'')+
     (r.frac?'<span class="vs">Fractional</span>':'')+(r.key==='best'||r.key==='best5'?'<span class="hind">Hindsight</span>':'');
   const label='<div class="rname"><b>'+r.name+'</b><small>'+r.note+'</small></div>'+(tags?'<span class="marks">'+tags+'</span>':'');
   if(!f)return '<tr><th scope="row"><div class="rulecell">'+label+'</div></th><td colspan="5" class="nofit">'+r.missing+' within '+B+' HNT at these settings.</td></tr>';
   const base=demand?100*c.none.servedBytes/demand:0, add=demand?100*(f.servedBytes-c.none.servedBytes)/demand:0;
   return '<tr class="'+(me?'mine subject':'')+'"><th scope="row"><div class="rulecell">'+label+'</div></th>'+
    '<td class="served"><div class="servedcell"><div class="track" aria-hidden="true"><i data-bar="'+r.key+'-base" style="width:'+base+'%"></i><u data-bar="'+r.key+'-add" style="width:'+add+'%"></u></div><b>'+P.shareText(f.servedBytes,demand)+'</b></div></td>'+
    '<td class="extra">'+(r.key==='none'?'<span aria-label="baseline">—</span>':xgb(f.servedBytes-c.none.servedBytes))+'</td><td class="live">'+f.live+'<small> of '+n+'</small></td>'+
    '<td class="sched">'+(r.key==='none'?'—':fmt(f.scheduled,Number.isInteger(f.scheduled)?0:2)+'<small> of '+B+'</small>')+'</td><td class="paid">'+(r.key==='none'?'—':fmt(f.paid))+'</td></tr>';
 };
 const table='<section class="panel compare"><div class="panelhead"><h2>Eight ways to use up to '+B+' HNT</h2><span class="sorted">Same demand, costs and price for every row</span></div>'+
  '<table class="rulestable flexrules"><thead><tr><th scope="col">Rule</th><th scope="col">Traffic served</th><th scope="col">Extra <i>GB</i></th><th scope="col">Online day 14</th><th scope="col" class="sched">HNT scheduled</th><th scope="col" class="paid">HNT paid</th></tr></thead><tbody>'+
  list.map(row).join('')+'</tbody></table>'+
  '<p class="tablenote"><span class="k base">Served with no grants</span><span class="k add">Added by grants</span><span>“Up to” rules may leave HNT unspent. “All” rules always schedule the full budget. The best plan in hindsight is the best whole-HNT plan within the budget. Fractional rules split tokens, so it is not a ceiling on them.</span></p></section>';
 const sites='<details id="flexpaid"><summary>HNT scheduled, paid and unpaid by site</summary><table class="grants"><thead><tr><th>Hotspot</th><th>Scheduled</th><th>Paid</th><th>Unpaid</th><th>Days open</th><th>No grant · days</th><th>Extra GB</th></tr></thead><tbody>'+
  mine.rows.filter(r=>r.hnt).sort((a,b)=>b.hnt-a.hnt||(a.id<b.id?-1:1)).map(r=>'<tr><td><button class="link" data-action="flexsite" data-id="'+r.id+'">'+r.name+'</button></td><td>'+r.hnt+'</td><td>'+fmt(r.paid)+'</td><td>'+fmt(Math.max(0,r.unpaid))+'</td><td>'+r.days+'</td><td>'+r.baseDays+'</td><td>'+(r.extraBytes?xgb(r.extraBytes):'0.00')+'</td></tr>').join('')+
  (money.scheduled?'':'<tr><td colspan="7" class="off">No HNT is scheduled yet.</td></tr>')+
  '<tr class="sum"><td>Total</td><td>'+money.scheduled+'</td><td>'+fmt(money.paid)+'</td><td>'+fmt(money.unpaid)+'</td><td></td><td></td><td></td></tr></tbody></table>'+
  '<p class="muted"><b>'+money.left+' of '+B+' HNT left to allocate.</b> Scheduled plus left equals the budget. Paid plus unpaid equals scheduled. A site that cannot open one morning keeps that morning’s installment and the rest of its grant stays unpaid.'+(flex.scenario.cut?' With payouts stopped after day 7, only the first seven installments are ever paid.':'')+'</p></details>';
 const how='<details id="flexhow"><summary>How the best plan is found</summary><p>Sites do not affect each other in this model, so each one can be worked out alone: for every whole grant from 0 to '+B+' HNT, replay its 14 days and note the traffic served and whether it is still online on day 14. That is '+n+' sites × '+(B+1)+' grants.</p>'+
  '<p>The plan is then built one site at a time. For every pair (HNT scheduled so far, sites online so far) the search keeps only the most traffic reachable, tries each grant for the next site, and remembers which grant it took. After the last site it reads off the best total within the budget. This is exact, not a guess: every whole-HNT plan is covered, including plans that leave HNT unspent.</p>'+
  '<p>Ties go to the plan that schedules less HNT, then to the one with more sites online. A minimum-online target simply ignores end states with too few sites online.</p></details>'+
  '<details id="flexwhy"><summary>Why this is hindsight, not advice</summary><p>The search is told each site’s traffic for all 14 days before it chooses. Nobody funding a real network knows that in advance. It shows what was possible on these two weeks under this cash model, which is useful for judging simpler rules. It says nothing about how the same grants would do on days it has not seen.</p>'+
  '<p>Costs, starting cash and the fee per GB are assumptions. A modeled closure is not evidence that a real site closed, and no real tokens move. The held-out week, '+SCORED()+', is never read here.</p></details>';
 paint($('#flexmore'),table+'<section class="panel pad more"><h2>More detail</h2>'+sites+how+flexWhyFive(c)+'</section>'+
  '<div class="endbar"><button class="quiet" data-action="flexback">'+ico('undo',15)+'Back to funding results</button><button class="quiet" data-action="flexdefaults">'+ico('reset',15)+' Reset assumptions</button><button class="quiet" data-action="next">Next round</button></div>');
}
// The fixed challenge's rank, restated beside what it leaves out.
function flexWhyFive(c){
 const g=P.gap(c.best5.servedBytes,c.equal.servedBytes), B=flex.budget;
 return '<details id="flexrank"><summary>What the five-grant rank does not measure</summary><p>The five-grant rank compares only plans that give five sites '+B/5+' HNT each. At this budget and these settings the best of those serves '+
  P.shareText(c.best5.servedBytes,c.best5.demandBytes)+', which is '+(g.bytes?g.text:'tied with')+' equal shares at '+P.shareText(c.equal.servedBytes,c.equal.demandBytes)+
  '. A plan can be first among five-grant plans and still serve less than a rule outside that set.</p></details>';
}

/* ---------------------------------------------------------------- actions */

// Rows never move while single grants or sliders change. A whole-plan action
// (apply, clear, split, copy, or undoing one) sorts them again by the column
// already chosen, so the new recipients are not left scattered off screen.
const flexBatch=/^(Apply suggested plan|Clear|Split equally|Copy my five|New empty plan)/;
function flexResort(){
 const y=window.scrollY;
 flexUI.order=flexOrder(flexUI.key,flexUI.desc);renderFlex();window.scrollTo(0,y);
}

// One user action, one undo step, one save, one redraw.
function flexCommit(next,label,note){
 flex=P.commit(flex,next,label);flexUI.note=note===undefined?null:note;saveFlex();
}
function flexSet(id,value,from){
 const {c}=flexNow(), res=P.setGrant(flex,c.table,id,value), t=c.table.find(x=>x.id===id);
 if(!res.ok){flexUI.note={text:res.error,bad:true};flexDraw();return false}
 if(res.from===res.to){flexDraw();return true}
 flexUI.applied=null;flexUI.site=id;
 flexCommit(res.plan,t.name+' '+res.from+' → '+res.to,null);flexDraw();return true;
}
// A typed amount. Anything that is not a whole number within the budget is
// refused in full: the box returns to the committed grant and says why.
function flexType(box){
 const id=box.dataset.id, was=Number(box.dataset.was), parsed=P.parseAmount(box.value);
 if(parsed.ok&&parsed.value===was){box.value=was;return}
 if(!parsed.ok){
   const {c}=flexNow(), t=c.table.find(x=>x.id===id), typed=box.value.trim().slice(0,12).replace(/[<>&"]/g,'');
   box.value=was;flexUI.note={text:(typed?'“'+typed+'” is not a whole number of HNT.':parsed.error)+' '+t.name+' stays at '+was+'.',bad:true};flexDraw();
   box.setAttribute('aria-invalid','true');return;
 }
 if(!flexSet(id,parsed.value)){box.value=was;box.setAttribute('aria-invalid','true')}
}
function flexAssume(change,label){
 // One drag of a slider is one undo step, however many values it passes.
 if(!flexUI.drag){flex=P.commit(flex,flex,label);flexUI.drag=true}
 flex={...flex,scenario:{...flex.scenario,...change}};flexUI.note=null;flexUI.applied=null;saveFlex();flexDraw();
}
function flexAction(action,id,btn){
 if(action==='flex'){
   if(!canFlex())return;
   if(modal.open)modal.close();
   if(location.hash!=='#lab/flex')location.hash='lab/flex';else{render();window.scrollTo(0,0)}
   return;
 }
 if(!canFlex()||!flex||!flexUI)return;
 const {c,grants,money,target}=flexNow(), close=()=>{if(modal.open)modal.close()};
 const batch=(vec,label,text)=>{
   if(vec.every((g,i)=>g===grants[i])){flexUI.note={text:'Your plan already matches.'};flexDraw();return}
   flexUI.applied=null;flexCommit({...flex,grants:P.fromVector(c.table,vec)},label,{text,undo:true});flexResort();
 };
 switch(action){
   case 'flexback':close();location.hash='lab';break;
   case 'flexstep':{
     const i=c.table.findIndex(t=>t.id===id), d=+btn.dataset.d;
     if(i<0)break;
     if(d<0&&grants[i]<1)break;
     if(d>0&&money.left<1){flexUI.note={text:'All '+flex.budget+' HNT are scheduled. Remove HNT from another site first.',bad:true};flexDraw();break}
     flexSet(id,grants[i]+d);break;
   }
   case 'flexsite':
     flexUI.site=id;flexDraw();
     if(phone())flexSheet(id);
     break;
   case 'flexundo':{
     const back=P.undo(flex);
     if(!back)break;
     const y=window.scrollY, inSheet=modal.open&&modal.querySelector('.flexsheet');
     flex=back.plan;flexUI.note={text:'Undid: '+back.label};flexUI.applied=null;flexUI.drag=false;saveFlex();
     if(flexBatch.test(back.label))flexUI.order=flexOrder(flexUI.key,flexUI.desc);
     // Budget and assumptions may have changed, so the controls are redrawn too.
     if(inSheet)flexDraw();else{renderFlex();window.scrollTo(0,y);(flex.undo.length?$('#flexundo'):document.querySelector('#flextable .tools button:not(:disabled)'))?.focus({preventScroll:true})}
     break;
   }
   case 'flexclear':batch(grants.map(()=>0),'Clear','Cleared every grant. '+flex.budget+' HNT left to allocate.');break;
   case 'flexequal':batch(P.equalPlan(c.table,flex.budget),'Split equally',flex.budget/c.table.length+' HNT to each of the '+c.table.length+' sites.');break;
   case 'flexfive':batch(P.fivePlan(c.table,flex.budget,fund.last.ids),'Copy my five',flex.budget/5+' HNT each to your five funded sites: '+names(fund.last.ids)+'.');break;
   case 'flexapply':{
     if(!target.feasible)break;
     const diff=P.changes(c.table,grants,target.grants);
     if(!diff.length)break;
     flexCommit({...flex,grants:P.fromVector(c.table,target.grants)},'Apply suggested plan',{text:'Applied the suggested plan. '+diff.length+' '+(diff.length===1?'site':'sites')+' changed.',undo:true});
     flexUI.applied=diff;flexResort();$('#flexapply')?.focus({preventScroll:true});break;
   }
   case 'flexdefaults':{
     if(F.sameSettings(flex.scenario,F.defaults)){flexUI.note={text:'Assumptions are already at the standard settings.'};flexDraw();break}
     const y=window.scrollY;
     flexUI.applied=null;flexCommit({...flex,scenario:{...F.defaults}},'Reset assumptions',{text:'Assumptions reset to the standard settings. Your grants are unchanged.',undo:true});
     renderFlex();window.scrollTo(0,y);document.querySelector('.flexbar [data-action="flexdefaults"]')?.focus({preventScroll:true});break;
   }
   case 'flexbudget':{
     const b=+id, res=P.setBudget(flex,b);
     if(b===flex.budget)break;
     if(res.ok){flexUI.applied=null;flexCommit(res.plan,'Budget '+flex.budget+' → '+b,{text:'Budget is now '+b+' HNT. Your grants are unchanged.',undo:true});flexDraw();break}
     // Too small for the current plan. Nothing is rescaled: explain and offer a clean start.
     flexDraw();
     openSheet('This plan does not fit '+b+' HNT','<p>Your plan schedules '+money.scheduled+' HNT. Remove '+res.over+' HNT to fit a '+b+' HNT budget, or start an empty plan at '+b+' HNT. Grants are never scaled down for you.</p>'+
      '<button class="primary wide" data-action="flexbudgetnew" data-id="'+b+'">Start an empty plan at '+b+' HNT</button><button class="quiet wide" data-action="close" autofocus>Cancel</button>'+
      '<p class="muted">Undo brings this '+flex.budget+' HNT plan back. Your funding results keep their own 100 HNT.</p>','swap low');
     break;
   }
   case 'flexbudgetnew':{
     const b=+id;
     if(!P.BUDGETS.includes(b))break;
     flexUI.applied=null;flexCommit({...flex,budget:b,grants:{}},'New empty plan at '+b+' HNT',{text:'Started an empty plan at '+b+' HNT.',undo:true});close();flexResort();break;
   }
   case 'flexsort':{
     const desc=flexUI.key===id?!flexUI.desc:id!=='name', y=window.scrollY;
     Object.assign(flexUI,{key:id,desc,order:flexOrder(id,desc)});renderFlex();window.scrollTo(0,y);
     document.querySelector('.flexgrid.labels [data-id="'+id+'"]')?.focus({preventScroll:true});break;
   }
   case 'flextop':window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});break;
   case 'flexgoal':$('#flexgoal').scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});$('#fmin').focus({preventScroll:true});break;
 }
}
function flexInput(el){
 if(!flex||!flexUI)return false;
 if(el.id==='fprice'||el.id==='fcost'){
   const v=+el.value;
   el.parentElement.querySelector('output').textContent=usd(v);el.setAttribute('aria-valuetext',usd(v)+(el.id==='fprice'?' per HNT':' a day'));
   flexAssume(el.id==='fprice'?{price:v}:{cost:v},el.id==='fprice'?'HNT price':'Daily cost');return true;
 }
 if(el.id==='fmin'){
   // Preview only. Nothing is scheduled until Apply.
   flex={...flex,minimum:+el.value};saveFlex();
   const now=flexNow();flexGoal(now);flexMore(now);
   for(const row of document.querySelectorAll('#flextable .row')){
     const i=now.c.table.findIndex(t=>t.id===row.dataset.site), want=now.target.feasible?now.target.grants[i]:null;
     row.lastElementChild.innerHTML=want===null||want===now.grants[i]?'':'<span aria-label="Suggested: '+want+' HNT">→ '+want+'</span>';
   }
   return true;
 }
 return false;
}
function flexChange(el){
 if(!flex||!flexUI)return false;
 if(el.id==='fprice'||el.id==='fcost'){flexUI.drag=false;return true}
 if(el.id==='fcut'){flexUI.drag=false;flexAssume({cut:el.checked},'Payout cutoff');flexUI.drag=false;return true}
 // Amounts commit on Enter and on leaving the box (below). The browser's own
 // change event is not reliable after a value has been set from script.
 return el.classList.contains('amt');
}
document.addEventListener('keydown',e=>{
 const el=e.target;
 if(!el.classList?.contains('amt'))return;
 if(e.key==='Enter'){e.preventDefault();flexType(el);el.select()}
 // Escape puts the committed amount back. The plan was never touched.
 if(e.key==='Escape'&&el.value!==el.dataset.was){e.preventDefault();e.stopPropagation();el.value=el.dataset.was;el.removeAttribute('aria-invalid');el.select()}
 if(e.key==='ArrowUp'||e.key==='ArrowDown'){
   e.preventDefault();
   const step=el.closest('.stepper,.bigstep').querySelector('[data-d="'+(e.key==='ArrowUp'?1:-1)+'"]');
   el.value=el.dataset.was;flexAction('flexstep',el.dataset.id,step);
 }
});
document.addEventListener('focusin',e=>{if(e.target.classList?.contains('amt'))e.target.select()});
// Leaving the box commits what was typed, exactly as Enter does.
document.addEventListener('focusout',e=>{
 const el=e.target;
 if(flex&&flexUI&&el.classList?.contains('amt')&&el.isConnected&&el.value!==el.dataset.was)flexType(el);
});

/* ============ The Funding lab ============
   '#lab' before a forecast is locked, and '#lab/plan' at any time. Any whole
   number of HNT to any of the 20 sites, and four plans replayed side by side:
   equal shares, your plan, the historical-forecast plan and the
   perfect-information reference.

   It is an experiment bench and nothing more. Its state is `labState`, kept
   under its own storage key through Lab.read and Lab.write. Nothing below
   reads or writes the challenge's picks, its five grants, its submissions or
   the older flexible plan above, so no experiment can change a scored result.
   All arithmetic is in policy.js (SignalLab), which sees days 1 to 14 only
   unless this board's forecast is locked. */
const Lab=window.SignalLab;
let labState=null, labFor=null, labRec=null, labLink=null, labOpened=null, labPinned=false, labView=null, labSeenMemo={at:null,vis:null};
let labUI={note:null,frozen:false,why:null,capwhy:null,flash:null,pending:null};
const labEsc=s=>String(s).replace(/[&<>"]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));
const labGb=v=>v>0&&v<5e6?'&lt;0.01':fmt(v/1e9);
const labAdd=v=>v>0&&v<5e6?'+&lt;0.01':plus(v/1e9);
const labHnt=v=>fmt(v,Number.isInteger(v)?0:2);
const labOn=()=>!!document.getElementById('labsites');
const labSay=text=>{const el=$('#labsay');if(el)el.textContent=text};
// The board as the lab may see it: 14 days of traffic and nothing later.
function labSeen(){
 if(labSeenMemo.at!==board)labSeenMemo={at:board,vis:Lab.seen(board.sites)};
 return labSeenMemo.vis;
}

/* ------------------------------------------------------------- share links */

// '#lab?board=2&price=recorded&plan=5,5,...' is taken out of the address
// before the app reads it, and opened once the round file is in. Afterwards
// the address keeps only the board ('#lab/plan?board=2'), so a reload shows
// the same board and its saved experiment without opening the plan twice.
function labCatch(){
 if(!/^#lab(\/[a-z]*)?\?/.test(location.hash)){labPinned=false;return}
 labLink=location.hash;history.replaceState(null,'','#lab/plan');
}
labCatch();
window.addEventListener('hashchange',labCatch,true);

/* ------------------------------------------------------------- saved state */

function labLoad(){
 if(labFor===board&&labState)return;
 let kept=null;
 try{kept=Lab.read(localStorage,data.version)[index]}catch{}
 labFor=board;labState=Lab.restore(kept,board)||Lab.fresh();
 labUI={note:null,frozen:false,why:null,capwhy:null,flash:null,pending:null};
}
// Every change to the experiment goes through here: memory first, then the
// lab's own storage key. No other key is written.
function labPut(next){labState=next;try{Lab.write(localStorage,data.version,index,next,board)}catch{}}
// The app's reset says it clears the Funding lab too. This runs before the
// app's own handler, so the screen it draws next finds no experiment. Only the
// lab's key is emptied here. The challenge keys are the app's to clear.
document.addEventListener('click',e=>{
 if(!data||!e.target.closest?.('[data-action="wipeok"]'))return;
 try{Lab.forget(localStorage,data.version)}catch{}
 labState=null;labFor=null;labLink=null;labOpened=null;
},true);
// Recorded daily prices come from the evidence file. If it does not load, or a
// day has no price, the setting stays switched off and the reason is shown.
function labPrices(){
 if(labRec)return;
 labRec={ok:false,loading:true,reason:'Recorded daily prices are still loading.'};
 fetch('evidence.json').then(r=>r.ok?r.json():null).catch(()=>null).then(file=>{labRec=Lab.recorded(file,data.dates);if(labOn())labDraw()});
}

/* ------------------------------------------------------------------ screen */

function renderLabPlan(){
 if(labLink){
   const link=Lab.parseLink(labLink,data.rounds);labLink=null;
   if(link.present){
     labOpened=link;
     // A link names its board. Showing that board only reads. Nothing is saved.
     if(link.ok&&link.board!==index){switchRound(link.board);return render()}
   }
 }
 labLoad();labPrices();
 // Arriving on the screen starts with no leftover message from an earlier visit.
 labUI.note=null;labUI.frozen=false;labUI.why=null;labUI.capwhy=null;labUI.pending=null;
 if(labOpened){
   const link=labOpened, had=Lab.total(labState);labOpened=null;
   if(!link.ok)labUI.flash={bad:true,text:link.reason+' This is the lab as it was.'};
   else if(!link.plan&&!link.price&&!link.ref&&!link.size)labPinned=true;
   else {
     labPinned=true;
     labPut(Lab.applyLink(labState,link,labSeen()));
     labUI.flash={bad:false,text:'Opened from a shared link as an experiment'+(link.plan?': '+S.sum(link.plan)+' of 100 HNT placed':'')+
       '. It is not a challenge submission and it is not scored.'+(link.plan&&had?' The plan that was here comes back with Undo.':'')};
   }
 }
 if(labPinned)history.replaceState(null,'','#lab/plan?board='+(index+1));
 document.title='Deflate · Funding lab';
 const head=(label,cls='')=>'<span class="'+cls+'">'+label+'</span>';
 main.innerHTML='<section class="masthead fundhead labhead"><div class="context"><div class="kicker">Funding lab <span>·</span> Round '+(index+1)+' <span>·</span> '+board.name+'</div>'+
  '<h1>Share 100 HNT across 20 sites</h1><p>Give any whole number of HNT to any site. The lab replays '+SEEN()+' and sets your plan beside three others.</p>'+
  '<div class="tags"><span class="tag sim">Simulation · '+SEEN()+'</span><span class="tag">Experiment · not scored</span></div></div>'+
  '<div class="roundbar">'+picker()+(locked?'<a class="quiet" href="#lab">Challenge grants'+ico('next',15)+'</a>':'')+'</div></section>'+
  '<p id="labsay" class="sr" role="status"></p><div id="labflash"></div>'+
  '<div class="lablayout"><section class="panel" id="labsites" aria-labelledby="labsitesh">'+
   '<div class="labtop"><div class="panelhead"><h2 id="labsitesh">Sites and grants</h2><p class="lableft" id="lableft"></p></div><p id="labnote" class="labnote"></p></div>'+
   '<div class="labtools"><button class="quiet" data-action="labundo">'+ico('undo',15)+'Undo</button>'+
   '<label class="select"><select id="labstart" aria-label="Load a plan into Your plan"><option value="">Load a plan…</option><option value="empty">Empty: 0 HNT at every site</option>'+
   '<option value="equal">Equal shares: 5 HNT each</option><option value="forecast">The historical-forecast plan</option></select>'+ico('down')+'</label></div>'+
   '<div class="labgrid lablabels" aria-hidden="true">'+head('Site')+head('Daily traffic')+head('14 days · GB','num')+head('Days open','num')+head('Added · GB','num')+head('Grant · HNT','mid')+'</div>'+
   '<div id="labrows"></div>'+
   '<p class="footnote">Days open and added GB are for Your plan at this replay price, against the same site with no grant. Select a site’s name for its day-by-day ledger. Each small chart has its own scale.</p></section>'+
  '<div class="labside"><section class="panel pad" id="labprice" aria-label="Replay price and re-planning"></section><section class="panel pad" id="sim" tabindex="-1" aria-label="Four plans compared"></section></div></div>'+
  '<section class="panel pad" id="labmetrics" aria-label="Every figure for every plan"></section><section class="panel pad more" id="labmore"></section><div id="dock"></div>';
 labDraw();
}
function labDraw(){
 const st=labState, vis=labSeen(), left=Lab.left(st), note=labUI.note;
 const c=Lab.compare({sites:board.sites,dates:data.dates,state:st,recorded:labRec,revealed:locked});
 labView={c,vis};
 labMorph($('#labflash'),labUI.flash?'<p class="labflash '+(labUI.flash.bad?'bad':'good')+'"><span>'+labEsc(labUI.flash.text)+'</span><button class="link" data-action="labflashoff">Dismiss</button></p>':'');
 $('#lableft').innerHTML='<b>'+left+'</b> of 100 HNT left<span class="labmeter" aria-hidden="true"><i style="width:'+(100-left)+'%"></i></span>';
 $('#labsites [data-action="labundo"]').setAttribute('aria-disabled',!st.undo.length);
 const noteEl=$('#labnote');
 noteEl.className='labnote'+(note?(note.bad?' bad':' good'):'');noteEl.textContent=note?note.text:'';
 labMorph($('#labrows'),labRows(vis,c,left));
 labMorph($('#labprice'),labPriceHtml(c));
 labMorph($('#sim'),labSimHtml(c));
 labMorph($('#labmetrics'),labMetricsHtml(c));
 labMorph($('#labmore'),labMoreHtml(c,vis));
 const link=Lab.makeLink(index,st,vis);
 $('#lablinkbox').value=(location.protocol==='file:'?'':location.origin+location.pathname)+link;
 $('#labjson').value=c.ok?JSON.stringify(Lab.exportCase({version:data.version,dates:data.dates,index,board,state:st,comparison:c}),null,1):'';
 labMorph($('#dock'),'<span class="quiet count"><b>'+left+' HNT left</b><small>of 100</small></span><button class="quiet" data-action="labundo" aria-disabled="'+!st.undo.length+'">'+ico('undo',15)+'Undo</button>'+
  '<button class="primary" data-action="labjump">Compare plans'+ico('down',16)+'</button>');
}
// Redraw a block without replacing the controls inside it. The new markup is
// laid over the old node by node: text and attributes are updated where they
// differ, and a node is swapped only when its kind changed. A button that is
// being pressed, a box that has focus and an open section all stay the same
// element, so no click or keystroke is lost to a redraw.
function labMorph(el,html){
 const next=document.createElement('template');next.innerHTML=html;
 labSync(el,next.content);
}
function labSync(old,next){
 const was=[...old.childNodes], now=[...next.childNodes];
 now.forEach((y,i)=>{
   const x=was[i];
   if(!x)return old.appendChild(y);
   if(x.nodeType!==y.nodeType||x.nodeName!==y.nodeName||x.nodeName==='svg')return x.isEqualNode(y)?null:old.replaceChild(y,x);
   if(x.nodeType!==1){if(x.data!==y.data)x.data=y.data;return}
   for(const a of [...x.attributes])if(!y.hasAttribute(a.name)&&a.name!=='open')x.removeAttribute(a.name);
   for(const a of [...y.attributes])if(x.getAttribute(a.name)!==a.value)x.setAttribute(a.name,a.value);
   if(x.nodeName==='INPUT'){if(x.type==='checkbox')x.checked=y.hasAttribute('checked');else if(y.hasAttribute('value'))x.value=y.getAttribute('value')}
   labSync(x,y);
 });
 was.slice(now.length).forEach(x=>x.remove());
}
// The 20 sites. The grant box is the thing being changed, so it comes with
// what that site's grant did under Your plan.
function labRows(vis,c,left){
 const st=labState, mine=c.ok?c.plans[1].m.rows:null, none=c.ok?c.none.rows:null;
 return vis.map((s,i)=>{
   const g=st.grants[s.id]||0, held=st.held.includes(s.id), row=mine&&mine[i], shut=row&&row.closed!==null;
   return '<div class="labgrid labrow'+(g?' has':'')+'" data-site="'+s.id+'">'+
    '<button class="inspect labsite" data-action="labledger" data-id="'+s.id+'" aria-label="'+s.name+', open the day-by-day ledger"><b>'+s.name+'</b>'+(held?'<small>'+ico('lock',11)+'held</small>':'')+'</button>'+
    '<span class="labspark" aria-hidden="true">'+chart([{values:s.bytes,cls:g?'mine':''}],{w:120,h:26})+'</span>'+
    '<span class="labmeta"><span class="num"><small class="lablabel">Demand </small>'+labGb(S.sum(s.bytes))+'<small> GB</small></span>'+
    '<span class="num'+(shut?' neg':'')+'"><small class="lablabel">Open </small>'+(row?row.days+'<small> of 14 days</small>'+(shut?'<span class="sr">, could not pay on the morning of day '+(row.closed+1)+'</span>':''):'—')+'</span>'+
    '<span class="num"><small class="lablabel">Added </small>'+(row?labAdd(row.served-none[i].served)+'<small> GB</small>':'—')+'</span></span>'+
    '<div class="labstep"><button data-action="labstep" data-id="'+s.id+'" data-d="-1" aria-label="One HNT less for '+s.name+'"'+(g===0?' aria-disabled="true"':'')+'>−</button>'+
    '<input class="labamt" id="labamt-'+s.id+'" data-id="'+s.id+'" data-was="'+g+'" value="'+g+'" inputmode="numeric" autocomplete="off" maxlength="6" aria-label="Grant to '+s.name+', whole HNT" aria-describedby="labnote">'+
    '<button data-action="labstep" data-id="'+s.id+'" data-d="1" aria-label="One HNT more for '+s.name+'"'+(left===0?' aria-disabled="true"':'')+'>+</button></div></div>';
 }).join('');
}
// Replay price, then re-planning as its own step. A price change is only a
// revaluation. A re-plan is a different button with its inputs in its name.
function labPriceHtml(c){
 const st=labState, rec=labRec, on=rec&&rec.ok, price=Lab.priceFor(st.price,rec), held=st.held.length;
 const opt=(key,big,small,off)=>'<button data-action="labprice" data-id="'+key+'" aria-pressed="'+(st.price===key)+'"'+(off?' disabled aria-describedby="labrecwhy"':'')+'><b>'+big+'</b><span>'+small+'</span></button>';
 const limits=[st.cap===null?'':'cap '+st.cap+' HNT',held?held+' held':'',st.all?'place all 100':''].filter(Boolean).join(', ');
 return '<h2>Replay price</h2><p class="muted">What one HNT is worth each morning. Changing it never moves a grant.</p>'+
  '<div class="labprices" role="group" aria-label="Replay price">'+opt('usd2','$2.00 per HNT','fixed, the planning benchmark')+opt('usd1','$1.00 per HNT','fixed')+
  opt('recorded','Recorded daily',on?Lab.money(rec.min)+' to '+Lab.money(rec.max)+' per HNT':rec.loading?'loading':'not available',!on)+'</div>'+
  (!on&&!rec.loading?'<p id="labrecwhy" class="labwhy">Recorded daily prices are switched off. '+labEsc(rec.reason)+'</p>':'')+
  (labUI.frozen?'<p id="labfrozen" class="labfrozen">'+ico('lock',14)+'<span>'+Lab.FROZEN+'</span></p>':'')+
  '<div class="labreplan">'+(price.ok?'<button class="quiet wide" data-action="labreplan">'+Lab.replanLabel(price)+'</button>':'<button class="quiet wide" data-action="labreplan" disabled>Re-plan needs a replay price</button>')+
  '<p class="muted">A separate step. It needs hindsight, and it asks before it replaces your plan.</p>'+
  (labUI.why?'<p id="labwhy" class="labwhy bad">'+labEsc(labUI.why)+'</p>':'')+'</div>'+
  '<details id="lablimits"><summary>Limits for a re-plan'+(limits?'<span> · '+limits+'</span>':'')+'</summary>'+
  '<label class="field">Most HNT for one site<input id="labcap" inputmode="numeric" autocomplete="off" maxlength="6" placeholder="No cap" value="'+(st.cap===null?'':st.cap)+'" aria-describedby="labcapwhy"></label>'+
  '<p id="labcapwhy" class="labwhy'+(labUI.capwhy?' bad':'')+'">'+(labUI.capwhy?labEsc(labUI.capwhy):'')+'</p>'+
  '<label class="switch"><input type="checkbox" id="laball"'+(st.all?' checked':'')+'>Place all 100 HNT</label>'+
  '<fieldset class="labholds"><legend>Hold these sites at the grant they have now</legend>'+
  labSeen().map(s=>'<label><input type="checkbox" data-hold="'+s.id+'"'+(st.held.includes(s.id)?' checked':'')+'><span>'+s.name+'</span><small>'+(st.grants[s.id]||0)+' HNT</small></label>').join('')+'</fieldset></details>';
}
const labKey=key=>'<i class="labkey '+key+'" aria-hidden="true"></i>';
// The one setting of the historical-forecast plan: the price it is sized for.
// It sits under that plan's bar, because that bar is what it moves. The last
// known price is one named day's recorded price. When that day has no price
// the setting says so and stays where it is.
function labSizeHtml(p){
 const st=labState, last=Lab.sizeFor('last',labRec), on=(st.size||'usd2')==='last';
 const opt=(key,label,off)=>'<button data-action="labsize" data-id="'+key+'" aria-pressed="'+(on===(key==='last'))+'"'+(off?' disabled aria-describedby="labsizewhy"':'')+'>'+label+'</button>';
 return '<div class="labsize"><span id="labsizelabel">Sized for</span><div class="seg" role="group" aria-labelledby="labsizelabel">'+
  opt('usd2',Lab.money(Lab.PLAN_PRICE)+' planning price')+opt('last',last.ok?'Last known price, '+Lab.money(last.price):'Last known price',!last.ok&&!on)+'</div>'+
  (on&&last.ok?'<p class="labsizenote">'+Lab.money(last.price)+' is the recorded price of '+Lab.dayText(last.day)+', two days before day 1. '+Lab.SIZING_ASSUMPTION+
    ' <a class="link" href="findings.html#sizing">What this change did on 14 past dates</a></p>':
   !last.ok&&!on?'<p id="labsizewhy" class="labwhy">Last known price is switched off. '+labEsc(last.reason)+'</p>':'')+'</div>';
}
// What each plan knew, in a few words. The full sentence is under the table.
function labKnew(p){
 const st=labState;
 return p.key==='equal'?'uses no traffic and no price':p.key==='forecast'?'uses days 1 to 7, sized for '+Lab.money(p.sizedAt):
  p.key==='reference'?'uses days 1 to 14 at '+({usd2:'$2.00',usd1:'$1.00',recorded:'recorded prices'})[st.ref]+', in hindsight':
  st.basis?(/^Re-planned/.test(st.basis.text)?'re-planned with days 1 to 14':/shared link/.test(st.basis.text)?'opened from a shared link':st.basis.text.toLowerCase())+(st.basis.edited?', then edited by hand':''):
  Lab.total(st)?'entered by hand':'nothing placed yet';
}
// The primary picture: how much traffic each plan adds, on one scale that
// runs from nothing to all the traffic that is lost with no grants.
function labSimHtml(c){
 if(!c.ok)return '<h2>Four plans, one replay</h2><p class="labwhy bad">'+labEsc(c.reason)+'</p><p class="muted">No plan is replayed at some other price in its place. Choose a fixed price to see the four plans.</p>';
 const st=labState, risk=c.demandBytes-c.none.servedBytes, w=v=>risk>0?Math.max(0,Math.min(100,100*v/risk)).toFixed(2)+'%':'0%';
 const [equal,mine,forecast,ref]=c.plans, price=c.price;
 const bar=p=>{
   if(!p.ok)return '<div class="labbar '+p.key+'"><div class="labbarhead"><span class="labname">'+labKey(p.key)+p.name+'</span></div><p class="labwhy">'+labEsc(p.reason)+'</p>'+(p.key==='forecast'?labSizeHtml(p):'')+'</div>';
   const m=p.m;
   return '<div class="labbar '+p.key+'"><div class="labbarhead"><span class="labname">'+labKey(p.key)+p.name+'</span><b>'+labAdd(m.extraBytes)+' GB</b></div>'+
    '<div class="labtrack" aria-hidden="true"><i class="'+p.key+'" data-bar="'+p.key+'" style="width:'+w(m.extraBytes)+'"></i></div>'+
    '<p class="labfoot">'+labHnt(m.paidHnt)+' HNT paid · '+labKnew(p)+'</p>'+
    (p.key==='reference'&&p.stale?'<p class="labstale">Sized for '+Lab.priceFor(st.ref,labRec).token+', not for this replay’s price. '+
      '<button class="link" data-action="labrework">Re-plan the reference using days 1 to 14 of traffic at '+price.token+'</button></p>':'')+
    (p.key==='forecast'?labSizeHtml(p):'')+'</div>';
 };
 const gap=(a,b,name)=>{const d=a.m.extraBytes-b.m.extraBytes;return d===0?'the same as '+name:labGb(Math.abs(d))+' GB '+(d>0?'more':'less')+' than '+name};
 const verdict=!Lab.total(st)?'Your plan is empty, so it adds nothing yet. Give a site some HNT to see it move.':
  'Your plan adds '+gap(mine,equal,'equal shares')+(forecast.ok?' and '+gap(mine,forecast,'the historical forecast'):'')+'.';
 return '<h2>Traffic the grants add</h2>'+
  '<p class="muted">With no grants, '+labGb(c.none.servedBytes)+' of '+labGb(c.demandBytes)+' GB is served. '+
  (risk>0?'Each bar runs from 0 to the '+labGb(risk)+' GB that is lost without grants.':'Nothing is lost without grants here, so no plan can add traffic.')+'</p>'+
  '<div class="labbars">'+bar(equal)+bar(mine)+bar(forecast)+'</div>'+
  '<p class="labverdict">'+verdict+'</p>'+
  '<div class="labref"><p class="labreftitle">Reference only. No decision could have used it.</p>'+bar(ref)+'</div>'+
  '<p class="muted labcaveat">Replayed at '+price.text+'. A model of known demand. It cannot show what real operators would do. <button class="link" data-action="labassume">Assumptions</button></p>';
}
// Every figure for every plan, each with its unit. The reference keeps its own
// column and is never ranked against the plans.
function labMetricsHtml(c){
 if(!c.ok)return '<h2>Every figure, for every plan</h2><p class="labwhy bad">'+labEsc(c.reason)+'</p>';
 const plans=c.plans, short={equal:'Equal',mine:'Yours',forecast:'Forecast',reference:'Reference'};
 const cell=(p,html)=>'<td data-h="'+short[p.key]+'" class="'+p.key+'">'+html+'</td>';
 const line=(label,unit,value)=>'<tr><th scope="row">'+label+(unit?' <small>'+unit+'</small>':'')+'</th>'+plans.map(p=>cell(p,p.ok?value(p.m,p):'<span class="off">none</span>')).join('')+'</tr>';
 const wide=(label,text)=>'<tr class="labwide"><th scope="row">'+label+'</th><td colspan="4">'+text+'</td></tr>';
 const noRatio=plans.filter(p=>p.ok&&p.m.perPaidHnt===null).map(p=>p.name);
 const post=plans.some(p=>p.ok&&p.post);
 return '<h2>Every figure, for every plan</h2><p class="muted">Days 1 to 14, '+SEEN()+', replayed at '+c.price.text+'. '+(c.plans[3].ok?'The reference is shown for scale. It is not a competitor.':'')+'</p>'+
  '<div class="labtablewrap"><table class="labtable"><thead><tr><th scope="col"><span class="sr">Figure</span></th>'+plans.map(p=>'<th scope="col" class="'+p.key+'">'+labKey(p.key)+(p.key==='reference'?'Reference<small> hindsight only</small>':p.name)+'</th>').join('')+'</tr></thead><tbody>'+
  line('Demand, days 1 to 14','GB',m=>labGb(m.demandBytes))+
  line('Traffic served','GB',m=>labGb(m.servedBytes))+
  line('Added over no grants','GB',m=>labAdd(m.extraBytes))+
  line('Scheduled','HNT',m=>labHnt(m.scheduledHnt))+
  line('Paid','HNT',m=>labHnt(m.paidHnt))+
  line('Unpaid after a site closed','HNT',m=>labHnt(m.unpaidHnt))+
  line('Unspent, never scheduled','HNT',m=>labHnt(m.unspentHnt))+
  line('Value paid out','$',m=>Lab.money(m.disbursedUsd))+
  line('Site-days open','of '+plans[0].m.siteDaysMax,m=>fmt(m.siteDays,0))+
  line('Sites open on day 14','of '+plans[0].m.sites,m=>fmt(m.live,0))+
  line('Added per paid HNT','GB per HNT',m=>m.perPaidHnt===null?'<span class="off" aria-label="No figure">—</span>':labAdd(m.perPaidHnt))+
  (post?line('Traffic after the grants, days 15 to 21','GB',(m,p)=>p.post?labGb(p.post.bytes):'<span class="off">none</span>'):wide('Traffic after the grants, days 15 to 21',Lab.NO_POST))+
  wide('Regional presence',Lab.NO_REGION)+'</tbody></table></div>'+
  '<p class="muted labnotes">Value paid out adds up each paid instalment at that morning’s price, from the site ledgers. '+
  (noRatio.length?'A dash under added per paid HNT: '+Lab.NO_RATIO.replace('No HNT was paid','no HNT was paid under '+noRatio.join(' or '))+' ':'')+
  (post?'Days 15 to 21 have no grant: each site still open carries on with the cash it holds. These days are shown because this board’s forecast is locked.':'')+'</p>'+
  '<h3>What each plan used</h3><dl class="labuses">'+plans.map(p=>'<dt>'+labKey(p.key)+p.name+'</dt><dd>'+labEsc(p.ok?p.uses:p.reason)+
   (p.key==='forecast'&&p.ok?' It expected '+labGb(p.expectedBytes)+' GB of demand. '+labGb(c.demandBytes)+' GB arrived.':'')+'</dd>').join('')+'</dl>';
}
function labMoreHtml(c,vis){
 const plans=c.ok?c.plans:[];
 return '<h2>More detail</h2>'+
  (c.ok?'<details id="labgrants"><summary>Grants by site, all four plans</summary><div class="labtablewrap"><table class="labtable labbysite"><thead><tr><th scope="col">Site · HNT</th>'+
   plans.map(p=>'<th scope="col" class="'+p.key+'">'+labKey(p.key)+({equal:'Equal',mine:'Yours',forecast:'Forecast',reference:'Reference'})[p.key]+'</th>').join('')+'</tr></thead><tbody>'+
   vis.map((s,i)=>'<tr><th scope="row"><button class="link" data-action="labledger" data-id="'+s.id+'" data-d="t">'+s.name+'</button></th>'+plans.map(p=>'<td class="'+p.key+'">'+(p.ok?p.grants[i]:'—')+'</td>').join('')+'</tr>').join('')+
   '<tr class="labsum"><th scope="row">Scheduled</th>'+plans.map(p=>'<td class="'+p.key+'">'+(p.ok?S.sum(p.grants):'—')+'</td>').join('')+'</tr></tbody></table></div></details>':'')+
  '<details id="labassume"><summary>Assumptions and limits</summary>'+
  '<p>The budget is 100 HNT. A grant is paid in 14 equal morning instalments, each worth its HNT at that morning’s price. Every site starts with '+Lab.money(S.model.reserve)+'. '+
  'Each morning an open site receives its instalment. If its cash is then below the '+Lab.money(Lab.COST)+' daily cost it closes for good: that morning’s instalment counts as paid and the later ones are not paid. '+
  'Otherwise it pays the cost and earns '+Lab.money(S.model.fee)+' for each GB of that day’s recorded traffic. These closures are modeled. They are not reports about real hotspots.</p>'+
  '<p>Daily traffic is recorded Helium Mobile usage for '+SEEN()+'. The $2.00 and $1.00 prices are assumed. Recorded daily prices are the reward price published for each of those 14 dates. A missing price is never filled in.</p>'+
  '<p>The board file holds no traffic from before day 1. So the historical-forecast plan is given days 1 to 7 exactly as they happened and has to guess days 8 to 14. That makes it a little better informed than a plan made before day 1 could be.</p>'+
  '<p>The historical-forecast plan can be sized for the $2.00 planning price or for the last known price: the recorded price two days before day 1. '+Lab.SIZING_ASSUMPTION+' One board cannot say which sizing is better. The comparison on 14 past dates is in the <a class="link" href="findings.html#sizing">Findings</a>.</p>'+
  '<p>What this cannot show: how real operators would respond to a grant, whether traffic would move between sites, or what any plan would do in another fortnight. The reference plan needs all 14 days in advance, so it is a ceiling and not a choice.</p>'+
  '<p><a class="link" href="#lab/rules">Compare fixed rules and change the daily cost</a></p></details>'+
  '<details id="labshare"><summary>Export and share</summary>'+
  '<label class="field">Link to this board, price and plan<input id="lablinkbox" readonly></label>'+
  '<button class="quiet" data-action="labcopylink">'+ico('share',15)+'Copy link</button>'+
  '<label class="field">This comparison as JSON<textarea id="labjson" readonly rows="9" spellcheck="false"></textarea></label>'+
  '<button class="quiet" data-action="labcopyjson"'+(c.ok?'':' disabled')+'>'+ico('share',15)+'Copy JSON</button>'+
  '<p class="muted">Both hold the board, the replay price, what the forecast plan is sized for and the grants. The JSON adds each plan’s figures. Neither holds anything from this browser’s storage. A plan opened from a link loads here as an experiment. It is never a challenge submission.</p></details>';
}

/* ------------------------------------------------------------------ ledger */

// One site, one plan, 14 mornings: the engine's own ledger rows for that site
// as they came out of the replay on screen. Nothing is worked out again here.
function labLedger(id,key='mine'){
 const {c}=labView, i=c.ok?c.vis.findIndex(s=>s.id===id):-1;
 if(i<0)return openSheet('Ledger','<p>'+labEsc(c.ok?'That site is not on this board.':c.reason)+'</p>');
 const s=c.vis[i], choices=[...c.plans.filter(p=>p.ok).map(p=>({key:p.key,name:p.name,row:p.m.rows[i],hnt:p.grants[i]})),{key:'none',name:'No grant',row:c.none.rows[i],hnt:0}];
 const pick=choices.find(x=>x.key===key)||choices[0], row=pick.row, daily=Array.isArray(c.price.price);
 const day=d=>'<th scope="row">'+(d+1)+'<small> '+Lab.dayText(data.dates[d])+'</small></th>', cols=daily?7:6;
 const lines=row.ledger.map(l=>'<tr'+(l.open?'':' class="labshut"')+'>'+day(l.day)+(daily?'<td>'+fmt(l.price,4)+'</td>':'')+'<td>'+fmt(l.start)+'</td><td>'+fmt(l.grant)+'</td>'+
   (l.open?'<td>'+fmt(l.cost)+'</td><td>'+fmt(l.income)+'<small> '+labGb(l.gb*1e9)+' GB</small></td><td>'+fmt(l.end)+'</td>':
    '<td colspan="3" class="why">Held '+Lab.money(l.ready)+'. Could not pay '+Lab.money(Lab.COST)+'. Closed.</td>')+'</tr>').join('')+
  Lab.unpaid(row).map(u=>'<tr class="labshut later">'+day(u.day)+'<td colspan="'+(cols-1)+'" class="why">Closed. '+(u.hnt?'Instalment of '+fmt(u.hnt)+' HNT not paid.':'No instalment was due.')+'</td></tr>').join('');
 openSheet(s.name,'<p class="lede"><span class="tag sim">Simulation · '+SEEN()+'</span> '+c.price.text+'</p>'+
  '<label class="field">Plan<select id="labledgerplan" data-id="'+id+'" autofocus>'+choices.map(x=>'<option value="'+x.key+'"'+(x===pick?' selected':'')+'>'+x.name+' · '+x.hnt+' HNT</option>').join('')+'</select></label>'+
  '<p class="labclosing">'+labEsc(Lab.closing(row,Lab.COST,data.dates))+'</p>'+
  '<p class="muted">Each morning in dollars: cash at the start, the instalment paid in, the daily cost paid out, the fees earned on that day’s traffic and cash at the end.</p>'+
  '<div class="labtablewrap labledger" tabindex="0" role="region" aria-label="Day-by-day ledger for '+s.name+'"><table class="labtable"><thead><tr><th scope="col">Morning</th>'+(daily?'<th scope="col">Price <small>$ per HNT</small></th>':'')+
  '<th scope="col">Start <small>$</small></th><th scope="col">Instalment <small>$</small></th><th scope="col">Cost <small>$</small></th><th scope="col">Fees <small>$</small></th><th scope="col">End <small>$</small></th></tr></thead><tbody>'+lines+'</tbody></table></div>'+
  '<p class="muted">'+labHnt(row.paid)+' of '+pick.hnt+' HNT paid over '+row.paidDays+' of 14 mornings. '+labGb(row.served)+' GB served on '+row.days+' open days. These rows are the model’s own ledger for this site. Closures are modeled.</p>','labsheet');
}

/* ----------------------------------------------------------------- actions */

// Replace the whole plan. A plan that holds HNT is never replaced without asking.
function labOffer(grants,text,what,basis=true){
 const st=labState, vis=labSeen(), now=Lab.vector(st,vis), moved=Lab.changes(vis,now,grants).length;
 if(!moved){labUI.note={bad:false,text:'Your plan already is '+what+'. Nothing changed.'};labSay(labUI.note.text);return labDraw()}
 labUI.pending={grants,text,basis};
 if(!Lab.total(st))return labApply();
 openSheet('Replace your plan?','<p>Your plan has '+Lab.total(st)+' HNT on '+now.filter(Boolean).length+' sites. This replaces it with '+what+'. '+moved+' of the 20 grants change.</p>'+
  '<p class="muted">The replay price stays as it is. You can bring your plan back with Undo.</p>'+
  '<button class="primary wide" data-action="labok" autofocus>Replace my plan</button><button class="quiet wide" data-action="close">Keep my plan</button>','swap');
}
function labApply(){
 const p=labUI.pending, st=labState, vis=labSeen();
 if(!p)return;
 labUI.pending=null;
 labPut(p.basis?Lab.applyPlan(st,vis,p.grants,p.text):Lab.commit(st,{...st,grants:Lab.fromVector(vis,p.grants),basis:null},p.text));
 labUI.note={bad:false,text:p.text+'. '+Lab.left(labState)+' of 100 HNT left. Undo brings the old plan back.'};labUI.frozen=false;labUI.why=null;
 labSay(labUI.note.text);labDraw();
}
// One typed or stepped amount. A refused amount changes nothing and says why.
function labSet(id,value,el){
 const st=labState, vis=labSeen(), s=vis.find(x=>x.id===id), was=st.grants[id]||0;
 const res=Lab.setGrant(st,vis,id,value);
 if(!res.ok){
   labUI.note={bad:true,text:res.error+' '+s.name+' stays at '+was+' HNT.'};
   labSay(labUI.note.text);labDraw();
   const box=$('#labamt-'+CSS.escape(id));
   if(el&&box){box.setAttribute('aria-invalid','true');if(document.activeElement===box){box.value=String(value);box.select()}}
   return false;
 }
 if(!res.same){labPut(res.state);labUI.note={bad:false,text:s.name+' '+res.from+' → '+res.to+' HNT. '+Lab.left(res.state)+' of 100 HNT left.'};labUI.frozen=false;labUI.why=null;labSay(labUI.note.text)}
 labDraw();return true;
}
function labType(el,leaving){
 const id=el.dataset.id, s=labSeen().find(x=>x.id===id), was=el.dataset.was, a=Lab.amount(el.value);
 if(!a.ok){
   labUI.note={bad:true,text:'“'+el.value.trim().slice(0,12)+'” is not a whole number of HNT. '+a.error+' '+s.name+' stays at '+was+' HNT.'};
   labSay(labUI.note.text);
   const typed=el.value;labDraw();
   const box=$('#labamt-'+CSS.escape(id));
   // While the box has focus the typed text stays so it can be corrected. On
   // leaving, the box goes back to the amount that is really in the plan.
   if(box&&!leaving){box.value=typed;box.setAttribute('aria-invalid','true');box.select()}
   return;
 }
 labSet(id,a.value,el);
}
function labCopy(text,what){
 const done=ok=>{labUI.note={bad:false,text:ok?what+' copied.':'Copying is blocked here. Select the text in the box and copy it by hand.'};labSay(labUI.note.text);$('#labnote').className='labnote good';$('#labnote').textContent=labUI.note.text};
 try{navigator.clipboard.writeText(text).then(()=>done(true),()=>done(false))}catch{done(false)}
}
function labAct(action,id,btn){
 const st=labState, vis=labSeen();
 switch(action){
   case 'labstep':{
     const s=vis.find(x=>x.id===id), g=st.grants[id]||0, d=+btn.dataset.d;
     if(!s)break;
     if(btn.getAttribute('aria-disabled')==='true'){
       labUI.note={bad:true,text:d>0?'All 100 HNT are placed. Take HNT from another site before adding to '+s.name+'.':s.name+' is already at 0 HNT.'};
       labSay(labUI.note.text);labDraw();break;
     }
     labSet(id,g+d);break;
   }
   case 'labundo':{
     const back=Lab.undo(st);
     labUI.note=back?{bad:false,text:'Undone: '+back.label+'. '+Lab.left(back.state)+' of 100 HNT left.'}:{bad:false,text:'Nothing to undo.'};
     if(back){labPut(back.state);labUI.frozen=false;labUI.why=null}
     labSay(labUI.note.text);labDraw();break;
   }
   case 'labprice':
     if(btn.disabled||st.price===id)break;
     // Only the price setting changes. Every grant, the reference included, stays.
     labPut(Lab.setPrice(st,id));labUI.frozen=true;labUI.why=null;labUI.note=null;labSay(Lab.FROZEN);labDraw();break;
   case 'labreplan':{
     const plan=Lab.replan({sites:board.sites,state:st,recorded:labRec});
     // A request that cannot be met leaves the plan alone and says why.
     if(!plan.ok){labUI.why=plan.reason;labSay(plan.reason);labDraw();break}
     labUI.why=null;
     const used=plan.label.replace(/^Re-plan /,'')+(plan.limits?', with '+plan.limits:'');
     labOffer(plan.grants,'Re-planned '+used,'the best whole-HNT plan '+used+'. It needs hindsight');break;
   }
   case 'labok':if(modal.open)modal.close();labApply();break;
   case 'labsize':{
     if(btn.disabled||!Lab.SIZES[id]||(st.size||'usd2')===id)break;
     // Only the historical-forecast plan is sized again. Your plan, the reference and the replay price stay.
     const to=Lab.sizeFor(id,labRec);
     labPut(Lab.setSize(st,id));labUI.frozen=false;labUI.why=null;
     labUI.note={bad:false,text:'The historical-forecast plan is now sized for '+(to.ok?to.text:'the last known price')+'. Your plan did not change.'};labSay(labUI.note.text);labDraw();break;
   }
   case 'labrework':labPut(Lab.rework(st));labUI.note={bad:false,text:'Reference re-planned for this replay price. Your plan did not change.'};labSay(labUI.note.text);labDraw();break;
   case 'labledger':labLedger(id);break;
   case 'labjump':case 'labassume':{
     const to=action==='labjump'?$('#sim'):$('#labassume');
     if(to.tagName==='DETAILS')to.open=true;
     to.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth',block:'start'});
     (to.querySelector('summary')||to).focus({preventScroll:true});break;
   }
   case 'labcopylink':labCopy($('#lablinkbox').value,'Link');break;
   case 'labcopyjson':labCopy($('#labjson').value,'JSON');break;
   case 'labflashoff':labUI.flash=null;labDraw();break;
 }
}
document.addEventListener('click',e=>{
 const btn=e.target.closest('[data-action^="lab"]');
 if(btn&&data&&labState&&labOn())labAct(btn.dataset.action,btn.dataset.id,btn);
});
document.addEventListener('change',e=>{
 const el=e.target;
 if(!data||!labState||!labOn())return;
 const st=labState, vis=labSeen();
 if(el.id==='labstart'&&el.value){
   // The sheet that may open hands focus back to whatever had it. Make that this menu: some browsers do not focus a menu
   // when it is used with a pointer, and focus left on Undo would let one stray key empty the plan.
   const v=el.value;el.value='';el.focus({preventScroll:true});
   if(v==='empty')labOffer(vis.map(()=>0),'Cleared to 0 HNT at every site','an empty plan',false);
   if(v==='equal')labOffer(vis.map(()=>5),'Copied from equal shares','equal shares, 5 HNT at each site');
   if(v==='forecast'){
     // The plan on screen is the one that is copied: sized for whatever the setting says, or not copied at all.
     const to=Lab.sizeFor(st.size||'usd2',labRec);
     if(!to.ok){labUI.note={bad:true,text:'No historical-forecast plan to copy. '+to.reason};labSay(labUI.note.text);labDraw()}
     else labOffer(Lab.forecastPlan(board.sites,Lab.COST,to.price),'Copied from the historical-forecast plan, sized for '+to.short,'the historical-forecast plan, which uses days 1 to 7 and is sized for '+to.text);
   }
 }
 if(el.id==='labcap'){
   const text=el.value.trim(), a=text===''?{ok:true,value:null}:Lab.amount(text);
   if(!a.ok||a.value>100)labUI.capwhy='“'+text.slice(0,12)+'” is not a cap. A cap is a whole number of HNT from 0 to 100. The cap stays '+(st.cap===null?'off':'at '+st.cap+' HNT')+'.';
   else {labUI.capwhy=null;labUI.why=null;labPut({...st,cap:a.value})}
   labDraw();if(labUI.capwhy)labSay(labUI.capwhy);
 }
 if(el.id==='laball'){labUI.why=null;labPut({...st,all:el.checked});labDraw()}
 if(el.dataset.hold){labUI.why=null;labPut({...st,held:el.checked?[...st.held,el.dataset.hold]:st.held.filter(x=>x!==el.dataset.hold)});labDraw()}
 if(el.id==='labledgerplan'){labLedger(el.dataset.id,el.value);$('#labledgerplan')?.focus({preventScroll:true})}
});
document.addEventListener('keydown',e=>{
 const el=e.target;
 if(!el.classList?.contains('labamt')||!labState)return;
 if(e.key==='Enter'){e.preventDefault();labType(el,false)}
 // Escape puts the amount in the plan back in the box. The plan was not touched.
 if(e.key==='Escape'&&el.value!==el.dataset.was){e.preventDefault();e.stopPropagation();el.value=el.dataset.was;el.removeAttribute('aria-invalid');el.select()}
 if(e.key==='ArrowUp'||e.key==='ArrowDown'){
   e.preventDefault();el.value=el.dataset.was;
   labAct('labstep',el.dataset.id,el.parentElement.querySelector('[data-d="'+(e.key==='ArrowUp'?1:-1)+'"]'));
 }
});
document.addEventListener('focusin',e=>{if(e.target.classList?.contains('labamt'))e.target.select()});
// Leaving the box commits what was typed, exactly as Enter does.
document.addEventListener('focusout',e=>{
 const el=e.target;
 if(labState&&el.classList?.contains('labamt')&&el.isConnected&&el.value!==el.dataset.was)labType(el,true);
});
