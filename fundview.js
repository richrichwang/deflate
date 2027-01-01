/* The Funding lab tab ('#lab'). Its views:
   - the Funding lab itself (planview.js): any amounts, four plans compared.
     '#lab' before a forecast is locked, '#lab/plan' at any time
   - '#lab/rules' before a forecast is locked: explore the standard funding rules
   - after the reveal: the funding draft (who gets the 100 HNT)
   - after a submission: funding results and what-if experiments
   - from those results: flexible grants (planview.js)
   Every number here comes from the 14 visible days. The recorded forecast is
   shown for context and is never recomputed from anything on this page. */
const usd=v=>'$'+fmt(v);
const plus=(v,n=2)=>(v>0?'+':v<0?'−':'')+fmt(Math.abs(v),n);
const hnt=v=>fmt(v,Number.isInteger(v)?0:2)+' HNT';
const ruleNames={mine:'Your grants',forecast:'Forecast five',equal:'Equal shares',weighted:'By traffic',capped:'15 HNT cap',none:'No grants'};
const names=ids=>ids.map(id=>lookup(id).name).join(', ');
const d14=s=>S.sum(s.bytes.slice(0,14));
// The scenario on screen: the saved what-if for this board once funding is
// submitted, the standalone explorer's settings before a forecast exists.
const scene=()=>locked&&fund.last?fund.scenario:explore;
const setText=s=>usd(s.price)+' per HNT · '+usd(s.cost)+' daily cost · payouts '+(s.cut?'stop after day 7':'run all 14 days');
function forecastTag(){
 const o=outcome();
 return '<span class="tag rec">Recorded forecast · '+SCORED()+' · '+fmt(o.me.share)+'% · '+(o.position.tied>1?'tied ':'')+'#'+fmt(o.position.rank,0)+'</span>';
}
function renderLab(){
 // '#lab/plan' is the Funding lab (planview.js): any amounts, four plans side
 // by side. It is also what '#lab' shows until a forecast is locked. It keeps
 // its own state and cannot reach the five challenge grants handled below.
 // '#lab/rules' is the fixed-rule comparison the lab links to.
 const sub=location.hash.slice(1).split('/')[1]||'';
 if(sub.startsWith('plan')||(!locked&&sub!=='rules'))return renderLabPlan();
 if(!locked){document.title='Deflate · Funding lab, fixed rules';return renderResults()}
 if(view==='flex')return renderFlex();
 // Arriving here straight from the nav starts the draft from the forecast.
 if(!fund.last&&(!fund.open||fund.draft===null)){if(fund.draft===null)fund.draft=[...chosen];fund.open=true;save()}
 if(fund.open)renderFundEditor();else renderResults();
}

/* ---------------------------------------------------------- Funding draft */

const fundCols={
 l7:{label:'last 7 days',value:s=>S.weekly(s.bytes)},
 d14:{label:'14-day total',value:d14},
 typ:{label:'typical day',value:s=>S.typical(s.bytes)},
 name:{label:'name',value:s=>s.name},
};
function renderFundEditor(){
 main.innerHTML='<section class="masthead fundhead"><div class="context"><div class="kicker">Funding draft <span>·</span> Round '+(index+1)+' <span>·</span> '+board.name+'</div>'+
  '<h1>Who needs the 100 HNT?</h1><p>Give 20 HNT each to five sites. Keep as much traffic running as possible.</p>'+
  '<div class="tags"><span class="tag sim">Simulation · '+SEEN()+'</span>'+forecastTag()+
  '<details class="aside"><summary>Why the earlier dates?</summary><p>Funding replays the two weeks you studied, '+SEEN()+', because the model needs to know each day’s demand. Your forecast was scored on the week after and does not change here.</p></details>'+
  '<a class="link labentry" href="#lab/plan">Funding lab: try any amounts'+ico('next',14)+'</a></div></div>'+
  '<div class="roundbar">'+picker()+'</div></section>'+
  '<div class="layout fund"><section class="panel board" id="fundboard"></section><aside id="grantslip"></aside></div><div id="dock"></div>';
 drawFund();
}
function drawFund(){
 const d=fund.draft, full=d.length===5, col=fundCols[fsort], set=fund.last?fund.scenario:F.defaults;
 const rows=board.sites.slice().sort((a,b)=>{
   const x=col.value(a), y=col.value(b);
   return (fdesc?-1:1)*(x>y?1:x<y?-1:0)||a.id.localeCompare(b.id);
 });
 const head=(key,label,cls='')=>'<button class="'+cls+(fsort===key?' sort':'')+'" data-action="fsort" data-id="'+key+'">'+label+(fsort===key?ico('down',13):'')+'</button>';
 const order=fsort==='name'?(fdesc?'Z to A':'A to Z'):(fdesc?'highest first':'lowest first');
 $('#fundboard').innerHTML='<div class="panelhead"><h2>Hotspots <small>'+rows.length+'</small></h2>'+
  '<span class="sorted">Sorted by '+col.label+', '+order+'</span>'+
  '<label class="select sortpick"><select id="fsort" aria-label="Sort hotspots by">'+Object.entries(fundCols).map(([k,c])=>'<option value="'+k+'"'+(k===fsort?' selected':'')+'>Sort: '+c.label+'</option>').join('')+'</select>'+ico('down')+'</label></div>'+
  '<div class="grid fundgrid labels '+(fdesc?'':'asc')+'">'+head('name','Hotspot')+'<span>Daily demand<em> · '+SEEN()+'</em></span>'+
  head('l7','Last 7 days <i>GB</i>','l7')+head('d14','14 days <i>GB</i>','d14')+head('typ','Typical day <i>GB</i>','typ')+'<span></span></div>'+
  rows.map(s=>{
    const on=d.includes(s.id), fc=chosen.includes(s.id);
    const act=on?'Remove '+s.name+'’s grant':full?'Give '+s.name+' a grant in place of another site':'Give '+s.name+' a 20 HNT grant';
    return '<div class="grid fundgrid row'+(on?' selected':'')+'"><button class="inspect" data-action="fundsite" data-id="'+s.id+'" aria-label="Inspect '+s.name+(fc?', one of your forecast picks':'')+'"><b>'+s.name+'</b>'+(fc?'<small class="fc">Forecast</small>':'')+'</button>'+
     '<button class="trend" tabindex="-1" data-action="fundsite" data-id="'+s.id+'" aria-label="View '+s.name+' daily demand">'+chart([{values:s.bytes.slice(0,14),cls:on?'mine':''}])+'</button>'+
     '<span class="figure l7">'+gb(S.weekly(s.bytes))+'</span><span class="figure d14">'+gb(d14(s))+'<small>7d · '+gb(S.weekly(s.bytes))+'</small></span><span class="typ">'+gb(S.typical(s.bytes))+'</span>'+
     '<button class="pick grant" data-action="grant" data-id="'+s.id+'" aria-pressed="'+on+'" aria-label="'+act+'" title="'+act+'">'+ico(on?'check':full?'swap':'add',17)+'</button></div>';
  }).join('')+
  '<div class="footnote">Demand is recorded traffic for '+SEEN()+'. Each row’s chart has its own scale. Typical day is the median of the 14 days. At the assumed '+usd(S.model.fee)+' per GB, a site needs '+fmt(set.cost/S.model.fee,1)+' GB in a day to earn back its '+usd(set.cost)+' daily cost. “Forecast” marks your five forecast picks. They stay locked whatever you choose here.</div>';
 $('#grantslip').innerHTML=grantSlip();
 $('#dock').innerHTML='<button class="quiet count" data-action="fundreview"><b>'+d.length+' of 5</b><small>'+d.length*20+' of 100 HNT</small></button>'+
  '<button class="primary" data-action="'+(full?'fundrun':'fundreview')+'">'+(full?'Run funding simulation':'Review grants')+ico('next',16)+'</button>';
}
function grantSlip(){
 const d=fund.draft, n=d.length, full=n===5, first=!fund.last, set=first?F.defaults:fund.scenario;
 const slots=Array.from({length:5},(_,i)=>{
   const s=lookup(d[i]);
   if(!s)return '<li class="empty"><span>'+(i+1)+'</span><i>Open slot</i><u>20 HNT unassigned</u></li>';
   return '<li><span>'+(i+1)+'</span><b>'+s.name+'</b><em>'+gb(d14(s))+'</em><u>20 HNT</u>'+
    '<button class="drop" aria-label="Remove '+s.name+'’s grant" data-action="grant" data-id="'+s.id+'">'+ico('close',14)+'</button></li>';
 });
 const lead=fund.swap?'<p class="swapnote" role="status"><b>'+fund.swap+'</b>'+(fund.undo?'<button class="link" data-action="fundundo">'+ico('undo',14)+' Undo</button>':'')+'</p>':
  '<p class="origin">'+(!first?'Editing your last submission. Cancel leaves it as it was.':full&&F.sameSet(d,chosen)?'Starting from your forecast. Submitting the same five is a valid answer.':'Your forecast stays locked. Grants are a separate choice.')+'</p>';
 const why=full?S.model.budget+' HNT is scheduled in 14 daily installments. What is actually paid depends on each site opening each morning'+(set.cut?' and on payouts stopping after day 7':'')+'.':
  'Add '+F.word(5-n).toLowerCase()+' more '+(5-n===1?'site':'sites')+'. All five grants must be assigned before the simulation can run.';
 return '<div class="panel slip grants"><div class="between"><h2>Your grants</h2><span class="counter" aria-live="polite">'+n+' of 5 · '+n*20+' of 100 HNT</span></div>'+lead+
  '<div class="slothead"><span></span><span>Recipient</span><span>14-day GB</span><span>Grant</span><span></span></div><ol class="slots">'+slots.join('')+'</ol>'+
  '<button class="primary wide" data-action="fundrun" aria-describedby="fundwhy" '+(full?'':'disabled')+'>'+ico('play',15)+'Run funding simulation</button>'+
  '<p class="muted" id="fundwhy">'+why+'</p>'+
  '<div class="actions"><button class="quiet" data-action="fundforecast" '+(n===5&&d.every((id,i)=>id===chosen[i])?'disabled':'')+'>Use forecast five</button>'+
  '<button class="quiet" data-action="fundclear" '+(n?'':'disabled')+'>Clear</button>'+(first?'':'<button class="quiet" data-action="fundcancel">Cancel</button>')+'</div>'+
  '<dl class="settings"><dt>'+(first?'Standard settings for a first attempt':'Settings for this run')+'</dt>'+
  '<dd><span>HNT price</span><b>'+usd(set.price)+'</b></dd><dd><span>Daily cost per site</span><b>'+usd(set.cost)+'</b></dd>'+
  '<dd><span>Starting cash per site</span><b>'+usd(S.model.reserve)+'</b></dd><dd><span>Fee income, assumed</span><b>'+usd(S.model.fee)+' per GB</b></dd>'+
  '<dd><span>Payouts</span><b>'+(set.cut?'stop after day 7':'all 14 days')+'</b></dd></dl>'+
  '<p class="muted">'+(first?'Every first attempt uses these, so results compare across rounds. You can change them as soon as you submit.':'These are the settings on your results screen. Change them there.')+'</p></div>';
}
// Record the draft before each change so Undo restores it exactly.
function setDraft(next,note){
 fund.undo={draft:[...fund.draft],label:note};fund.swap=note;fund.draft=next;save();drawFund();
 if(modal.open&&modal.querySelector('.fundreview'))fundReview();
}
function fundReview(){
 openSheet('Review your grants','<div class="fundreview">'+grantSlip()+'</div>','low');
}
function replaceSheet(id){
 const s=lookup(id);
 openSheet('Who should '+s.name+' replace?','<p class="lede">'+s.name+' takes over that site’s 20 HNT. Your forecast does not change.</p>'+
  '<div class="swaphead"><span></span><span>Current recipient</span><span>14-day GB</span><span>Gives up</span></div><ol class="swaplist">'+
  fund.draft.map((out,i)=>{
    const o=lookup(out);
    return '<li><button data-action="fundswap" data-id="'+out+'" data-in="'+id+'"'+(i?'':' autofocus')+' aria-label="Replace '+o.name+' with '+s.name+'"><span>'+(i+1)+'</span><b>'+o.name+'</b><em>'+gb(d14(o))+'</em><i>−20 HNT</i></button></li>';
  }).join('')+'</ol><button class="quiet wide" data-action="close">Cancel</button>','swap low');
}
// Day-by-day demand for one site. Shows evidence only: no simulated outcome.
function fundSite(id){
 const s=lookup(id), on=fund.draft.includes(id), full=fund.draft.length===5, h=s.bytes.slice(0,14);
 const set=fund.last?fund.scenario:F.defaults, need=set.cost/S.model.fee;
 const facts=[['Last 7 days · GB',gb(S.weekly(s.bytes))],['14 days · GB',gb(d14(s))],['Typical day · GB',gb(S.typical(s.bytes))],
  ['Days with at least '+fmt(need,1)+' GB',h.filter(v=>v/1e9>=need).length+' of 14']];
 openSheet(s.name,'<p class="lede">Daily demand · GB · recorded '+SEEN()+(chosen.includes(id)?' · one of your forecast picks':'')+'</p>'+
  '<div class="chart" role="img" aria-label="Daily demand in GB from '+period(0,0).split('–')[0]+': '+h.map(v=>fmt(v/1e9)).join(', ')+'">'+chart([{values:h,cls:on?'mine':'ink'}],{w:480,h:120,grid:true})+'</div>'+
  '<div class="between caption"><span>'+period(0,0).split('–')[0]+'</span><span>'+period(13,13).split('–')[0]+'</span></div>'+
  '<table class="facts"><tbody>'+facts.map(([k,v])=>'<tr><td>'+k+'</td><td>'+v+'</td></tr>').join('')+'</tbody></table>'+
  '<p class="muted">'+fmt(need,1)+' GB is what a day must carry to earn back the '+usd(set.cost)+' daily cost at the assumed '+usd(S.model.fee)+' per GB. Each site also starts with '+usd(S.model.reserve)+'.</p>'+
  '<details><summary>Day by day</summary><table><thead><tr><th>Day</th><th>Demand · GB</th><th>Fee income at '+usd(S.model.fee)+' per GB, assumed</th></tr></thead><tbody>'+
  h.map((v,i)=>'<tr><td>'+(i+1)+'</td><td>'+fmt(v/1e9)+'</td><td>'+usd(S.model.fee*v/1e9)+'</td></tr>').join('')+'</tbody></table></details>'+
  '<button class="primary wide" data-action="grant" data-id="'+id+'">'+(on?'Remove '+s.name+'’s grant':full?'Give '+s.name+' a grant in place of another site':'Give '+s.name+' a 20 HNT grant')+'</button>');
}

/* -------------------------------------------------- Results and experiments */

let gainCache={key:''};
// Per-site gains are recomputed only when the board or a money input changes.
function gainsNow(set){
 const key=[data.version,index,set.cost,set.price,set.cut].join('|');
 if(gainCache.key!==key)gainCache={key,g:F.gains(board.sites,set)};
 return gainCache.g;
}
function buildRuns(set){
 const mine=locked&&fund.last?fund.last.ids:null;
 const go=(rule,ids)=>S.compare(board.sites,rule,set.cost,set.price,set.cut,ids);
 const list=[];
 if(mine){
   // The same five as the forecast is one row with a label, not two rows.
   const same=F.sameSet(mine,chosen);
   list.push({key:'mine',c:go('draft',mine),ids:mine,note:names(mine),same});
   if(!same)list.push({key:'forecast',c:go('draft',chosen),ids:chosen,note:names(chosen)});
 }
 list.push({key:'equal',c:go('equal'),note:'5 HNT to each of the 20 sites'},{key:'weighted',c:go('weighted'),note:'In proportion to 14-day traffic'},
  {key:'capped',c:go('capped'),note:'By traffic, at most 15 HNT per site'},{key:'none',c:go('none'),note:'Every grant set to zero'});
 return list;
}
function renderResults(){
 const mine=locked&&fund.last, set=scene();
 const slider=(id,label,min,max,v)=>'<label class="range inline"><span>'+label+'</span><input id="'+id+'" type="range" min="'+min+'" max="'+max+'" step=".25" value="'+v+'"><output for="'+id+'" aria-live="off">'+usd(v)+'</output></label>';
 const kicker=(mine?'Funding results':'Funding lab <span>·</span> Fixed rules')+' <span>·</span> Round '+(index+1)+' <span>·</span> '+board.name;
 main.innerHTML='<section class="masthead fundhead'+(mine?' res':'')+'"><div class="context"><div class="kicker">'+kicker+'</div>'+
  '<h1>'+(mine?'Your grants, replayed':'Share 100 HNT across 20 sites')+'</h1>'+
  (mine?'':'<p>Hold demand and costs fixed, change only who gets the grant, and compare each rule with no grants at all.</p>')+
  '<div class="tags"><span class="tag sim">Simulation · '+SEEN()+'</span><span id="attempt"></span>'+(mine?forecastTag():'')+'</div></div>'+
  '<div class="roundbar">'+picker()+(mine?'<button class="iconBtn" title="Copy funding result" aria-label="Copy funding result" data-action="fundcopy">'+ico('share')+'</button><button class="primary headedit" data-action="fundedit">'+ico('edit',15)+'Edit grants</button>':
   '<a class="primary" href="#draft">Start a forecast'+ico('next',16)+'</a>')+'</div></section>'+
  '<div class="simbar" role="group" aria-label="Assumptions">'+slider('price','HNT price',0,8,set.price)+slider('cost','Daily cost',.25,5,set.cost)+
  '<label class="switch"><input type="checkbox" id="cut" '+(set.cut?'checked':'')+'>Stop payouts after day 7</label>'+
  '<span id="whatif"></span><button class="link" data-action="defaults">Reset assumptions</button></div>'+
  '<div id="sim"></div>'+(mine?'<div id="dock"><button class="primary" data-action="fundedit">'+ico('edit',15)+'Edit grants</button><button class="quiet" data-action="flex">Flexible grants'+ico('next',15)+'</button></div>':'');
 simUpdate();
}
// Swap in new results without losing the reader's place: open sections stay
// open, focus stays put, and bars glide from their old width to the new one.
function paint(el,html){
 const old=new Map([...el.querySelectorAll('[data-bar]')].map(b=>[b.dataset.bar,b.style.width]));
 const open=[...el.querySelectorAll('details[open]')].map(d=>d.id);
 const active=el.contains(document.activeElement)?trigger(document.activeElement):null;
 el.innerHTML=html;
 open.forEach(id=>{const d=id&&document.getElementById(id);if(d)d.open=true});
 if(active)el.querySelector(active)?.focus({preventScroll:true});
 for(const b of el.querySelectorAll('[data-bar]')){
   const from=old.get(b.dataset.bar), to=b.style.width;
   if(from===undefined||from===to)continue;
   b.style.transition='none';b.style.width=from;b.offsetWidth;b.style.transition='';b.style.width=to;
 }
}
// Cash each morning after the installment, the number the cost check reads.
// A line stops, with a ring, on the first morning its site cannot open.
function cashChart(runs,cost){
 const top=Math.max(cost*1.6,...runs.flatMap(r=>r.row.ledger.map(l=>l.ready)));
 const w=560,h=150, x=d=>6+d*(w-12)/13, y=v=>h-4-v/top*(h-12);
 const lines=runs.map(r=>'<polyline class="'+r.cls+'" points="'+r.row.ledger.map(l=>x(l.day).toFixed(1)+','+y(l.ready).toFixed(1)).join(' ')+'"/>').join('');
 const marks=runs.filter(r=>r.row.closed!==null).map(r=>'<span class="shut '+r.cls+'" style="left:'+x(r.row.closed)/w*100+'%;top:'+y(r.row.ledger.at(-1).ready)/h*100+'%"></span>').join('');
 const level=(v,label,cls='')=>'<span class="'+cls+'" style="top:'+y(v)/h*100+'%">'+label+'</span>';
 const fate=r=>r.row.closed===null?'open all 14 days':'cannot open on day '+(r.row.closed+1);
 return '<div class="cash"><div class="legend">'+runs.map(r=>'<span class="k '+r.cls+'">'+r.name+' · '+fate(r)+'</span>').join('')+'<span class="k need">Daily cost</span><span class="k ring">First morning it cannot open</span></div>'+
  '<div class="plot"><div class="levels" aria-hidden="true">'+level(top,usd(top))+level(cost,usd(cost),'need')+(y(0)-y(cost)>14?level(0,'$0'):'')+'</div>'+
  '<svg viewBox="0 0 '+w+' '+h+'" preserveAspectRatio="none" role="img" aria-label="Cash on hand each morning after that day’s installment. '+
  runs.map(r=>r.name+', '+fate(r)+': '+r.row.ledger.map(l=>usd(l.ready)).join(', ')).join('. ')+'. Daily cost '+usd(cost)+'.">'+
  '<path class="rule" d="M0 '+y(0)+'H'+w+'"/><path class="need" d="M0 '+y(cost).toFixed(1)+'H'+w+'"/>'+lines+'</svg>'+marks+'</div>'+
  '<div class="ticks"><span>Day 1 · '+period(0,0).split('–')[0]+'</span><span>Cash each morning, after that day’s installment</span><span>Day 14</span></div></div>';
}
function ledgerTable(runs,site,cost,id){
 const cell=(row,d)=>{
   const l=row.ledger[d];
   return !l?'<td class="off">closed</td>':'<td class="'+(l.open?'':'neg')+'">'+usd(l.ready)+(l.open?'':' · cannot open')+'</td>';
 };
 return '<details id="'+id+'"><summary>Day-by-day ledger for '+site.name+'</summary><table class="ledger"><thead><tr><th>Day</th><th>Demand · GB</th>'+
  runs.map(r=>'<th>'+r.name+' · cash at open</th>').join('')+'</tr></thead><tbody>'+
  Array.from({length:S.model.days},(_,d)=>'<tr><td>'+(d+1)+'</td><td>'+fmt(site.bytes[d]/1e9)+'</td>'+runs.map(r=>cell(r.row,d)).join('')+'</tr>').join('')+
  '</tbody></table><p class="muted">Cash at open includes that morning’s installment. Each open day the site pays '+usd(cost)+' and earns '+usd(S.model.fee)+' per GB. Demand is recorded traffic. Everything else is modeled.</p></details>';
}
// One site under the subject rule, the reference rule and no grants. The
// sentences come from F.siteStory, so the chart, the ledger and the words
// all read the same three ledgers.
function siteCard(i,subject,ref,none,set,id='ledger'){
 const site=board.sites[i], pair=[subject,...(ref.key==='none'||ref.key===subject.key?[]:[ref])];
 const story=F.siteStory({name:site.name,none:none.rows[i],cost:set.cost,runs:pair.map(r=>({label:ruleNames[r.key],row:r.c.funded.rows[i]}))});
 const lines=[...pair.map((r,n)=>({name:ruleNames[r.key],row:r.c.funded.rows[i],cls:r.key==='mine'?'mine':n?'alt':'ink'})),{name:'No grants',row:none.rows[i],cls:'other'}];
 return '<dl class="story"><dt>Without a grant</dt><dd>'+story[0]+'</dd>'+pair.map((r,n)=>'<dt class="'+(r.key==='mine'?'mine':'')+'">'+ruleNames[r.key]+'</dt><dd>'+story[n+1]+'</dd>').join('')+'</dl>'+
  cashChart(lines,set.cost)+ledgerTable(lines,site,set.cost,id);
}
let lastView=null;
function simUpdate(){
 const set=scene(), list=buildRuns(set), by=Object.fromEntries(list.map(r=>[r.key,r]));
 const mine=by.mine, subject=mine||by[strategy]||by.capped;
 let refKey=mine?fund.reference:'none';
 if(!by[refKey]||refKey===subject.key)refKey=mine?'equal':'none';
 const ref=by[refKey], none=by.none.c.funded, c=subject.c, f=c.funded;
 const funded=list.filter(r=>r.key!=='none'), top=Math.max(...funded.map(r=>r.c.funded.servedBytes));
 const leaders=funded.filter(r=>r.c.funded.servedBytes===top), lead=top>none.servedBytes?(leaders.length>1?'Tied for most traffic':'Most traffic'):'';
 const g=mine?gainsNow(set):null, place=mine?F.rank(board.sites,g,mine.ids):null;

 // Labels that say which attempt and which settings are on screen.
 if(mine){
   const what=!F.sameSettings(set,fund.last.set);
   $('#attempt').innerHTML='<span class="tag">'+(fund.last.n===1?'First attempt':(fund.last.informed?'Retry after seeing the answer':'Retry')+' · attempt '+fund.last.n)+'</span>';
   $('#whatif').innerHTML=what?'<span class="tag sim">What if</span> <small>Submitted at '+setText(fund.last.set)+'</small>':'';
 } else $('#whatif').innerHTML=F.sameSettings(set,F.defaults)?'':'<small>Standard settings: '+setText(F.defaults)+'</small>';

 const extra=bytes=>bytes>0&&bytes<5e6?'+<0.01':plus(bytes/1e9);
 const fact=(k,v,note,cls='')=>'<div class="'+cls+'"><dt>'+k+'</dt><dd>'+v+'</dd><small>'+note+'</small></div>';
 let changed='';
 if(mine&&!mine.same){
   const out=chosen.filter(id=>!mine.ids.includes(id)), into=mine.ids.filter(id=>!chosen.includes(id)), gap=c.extraBytes-by.forecast.c.extraBytes;
   changed='<p class="change"><b>Your change · '+names(out)+' → '+names(into)+'</b> '+(gap===0?'serves the same traffic as':(gap>0?'serves '+F.gbText(gap)+' GB more than':'serves '+F.gbText(-gap)+' GB less than'))+' funding your forecast five.</p>';
 } else if(mine)changed='<p class="change">The same five as your forecast.</p>';
 let firstLine='';
 if(mine&&(fund.last.n!==1||!F.sameSettings(set,fund.first.set))){
   const fs=fund.first.set, fc=S.compare(board.sites,'draft',fs.cost,fs.price,fs.cut,fund.first.ids);
   firstLine='<p class="firstline"><b>First attempt</b> · '+names(fund.first.ids)+' at '+setText(fs)+': '+extra(fc.extraBytes)+' GB, '+
    F.standing(F.rank(board.sites,F.gains(board.sites,fs),fund.first.ids))+'. It is kept as you submitted it.</p>';
 }
 // The gap to equal shares on exact bytes, and the way into flexible grants.
 // When the five lose to equal shares the rank's limit is said outright.
 // It is its own block so that a phone can show it under the comparison table,
 // where it does not push the first two rules off the first screen.
 let flexLine='';
 if(mine){
   const eq=P.gap(f.servedBytes,by.equal.c.funded.servedBytes);
   flexLine='<div class="flexcta"><p><b class="'+(eq.bytes>0?'pos':eq.bytes<0?'neg':'')+'">'+eq.text+' equal shares.</b>'+
    (eq.bytes<0?' The five-grant rank compares only the '+fmt(place.total,0)+' ways to give five 20 HNT grants. Equal shares is not one of them'+(place.rank===1&&!place.allTied?', so even first place can serve less.':'.'):'')+
    ' <span>What if you could choose the amounts? Both scores stay as they are.</span></p>'+
    '<button class="primary" data-action="flex">'+(flex?'Continue flexible grants':'Try flexible grants')+ico('next',16)+'</button></div>';
 }
 const outcomeHtml='<section class="outcome'+(mine?' mine':'')+'" aria-label="Outcome under these settings"><div class="lead"><small>'+ruleNames[subject.key]+(mine?' · '+subject.note:'')+'</small>'+
  '<b>'+extra(c.extraBytes)+' GB</b><span>Additional traffic served vs no grants</span></div><dl class="facts2">'+
  fact('Traffic served',P.shareText(f.servedBytes,f.demandBytes),P.shareText(none.servedBytes,none.demandBytes)+' with no grants')+
  fact('Online on day 14',f.live+' of 20',c.extraLive?plus(c.extraLive,0)+' vs no grants':'same as no grants')+
  fact('Site-days added',plus(c.extraDays,0)||'0','extra days open, all sites','sd')+
  (mine?(place.allTied?fact('Five-grant rank','All tied',F.standing(place)+'.','frank'):
    fact('Five-grant rank',(place.tied>1?'Tied for ':'')+'#'+fmt(place.rank,0),'of '+fmt(place.total,0)+'<span class="wide"> ways to give five 20 HNT grants</span>'+(place.tied>1?' · '+fmt(place.tied-1,0)+' others tie':''),'frank')):'')+
  '</dl>'+changed+'</section>';

 const row=r=>{
   const rf=r.c.funded, isSubject=r.key===subject.key, isRef=r.key===ref.key, me=r.key==='mine';
   const tags=(me?'<span class="you">'+ico('check',12)+'You</span>':'')+(me&&r.same?'<span class="same">Same as forecast</span>':'')+
     (lead&&rf.servedBytes===top?'<span class="best">'+ico('up',12)+lead+'</span>':'')+(isRef&&!isSubject?'<span class="vs">Compared</span>':'');
   const label='<b>'+ruleNames[r.key]+'</b><small>'+r.note+'</small>';
   const pickable=mine?!me:r.key!=='none';
   const action=mine?'reference':'policy';
   return '<tr class="'+(me?'mine ':'')+(isSubject?'subject ':'')+(isRef&&!isSubject?'ref':'')+'"><th scope="row"><div class="rulecell">'+
    (pickable?'<button class="rname" data-action="'+action+'" data-id="'+r.key+'" aria-pressed="'+(mine?isRef:isSubject)+'" title="'+(mine?'Compare your grants with '+ruleNames[r.key]:'Show '+ruleNames[r.key]+' in detail')+'">'+label+'</button>':'<div class="rname">'+label+'</div>')+
    (tags?'<span class="marks">'+tags+'</span>':'')+'</div></th>'+
    '<td class="served"><div class="servedcell"><div class="track" aria-hidden="true"><i data-bar="'+r.key+'-base" style="width:'+none.share+'%"></i><u data-bar="'+r.key+'-add" style="width:'+r.c.extraShare+'%"></u></div><b>'+P.shareText(rf.servedBytes,rf.demandBytes)+'</b></div></td>'+
    '<td class="extra">'+(r.key==='none'?'<span aria-label="baseline">—</span>':extra(r.c.extraBytes))+'</td>'+
    '<td class="live">'+rf.live+'<small> of 20</small></td><td class="paid">'+(r.key==='none'?'<span aria-label="none scheduled">—</span>':fmt(rf.paid)+'<small> of '+fmt(rf.scheduled,0)+'</small>')+'</td></tr>';
 };
 const table='<section class="panel compare"><div class="panelhead"><h2>'+(mine?'Six ways to spend 100 HNT':'Funding rules')+'</h2><span class="sorted">'+(mine?'Select a rule to compare it with your grants':'Select a rule to see it in detail')+'</span></div>'+
  '<table class="rulestable"><thead><tr><th scope="col">Rule</th><th scope="col">Traffic served</th><th scope="col">Extra <i>GB</i></th><th scope="col">Online day 14</th><th scope="col" class="paid">HNT paid</th></tr></thead><tbody>'+
  list.map(row).join('')+'</tbody></table>'+
  '<p class="tablenote"><span class="k base">Served with no grants</span><span class="k add">Added by grants</span><span>'+F.baseline(none)+'</span></p></section>';

 // Signed explanation, oriented to whichever rule serves more traffic.
 const d=S.decompose(f,ref.c.funded), v=F.verdict(d,{a:ruleNames[subject.key],b:ruleNames[ref.key]},{a:f,b:ref.c.funded});
 const winner=d.winner==='a'?subject:d.winner==='b'?ref:null;
 // Movers are signed from the winner's side: + is traffic the winner gained, − is traffic it gave up.
 const mover=(s,label,up)=>!s?'':'<button class="mover" data-action="focus" data-id="'+s.id+'" aria-pressed="'+(s.id===site.id)+'"><small>'+label+'</small><b>'+s.name+'</b>'+
   '<span class="'+(up?'pos':'neg')+'">'+(up?'+':'−')+F.gbText(s.bytes)+' GB</span></button>';
 const fallback=mine?mine.ids[0]:f.rows.slice().sort((a,b)=>b.hnt-a.hnt||a.id.localeCompare(b.id))[0].id;
 const siteId=lookup(focusSite)?focusSite:(d.gains.sites[0]?.id??d.losses.sites[0]?.id??fallback);
 const site=lookup(siteId), si=board.sites.indexOf(site);
 const gainFor=winner?v.gainLabel+' · '+ruleNames[winner.key]:v.gainLabel, lossFor=winner?v.lossLabel+' · '+ruleNames[winner.key]:v.lossLabel;
 const pickRef=mine?'<label class="select refpick"><select id="reference" aria-label="Compare your grants with">'+list.filter(r=>r.key!=='mine').map(r=>'<option value="'+r.key+'"'+(r.key===ref.key?' selected':'')+'>'+ruleNames[r.key]+'</option>').join('')+'</select>'+ico('down')+'</label>':
  '<label class="select refpick"><select id="policy" aria-label="Rule shown in detail">'+funded.map(r=>'<option value="'+r.key+'"'+(r.key===subject.key?' selected':'')+'>'+ruleNames[r.key]+'</option>').join('')+'</select>'+ico('down')+'</label>';
 const explain='<section class="panel pad explain"><div class="between"><h2>'+(mine?'Your grants compared with':'In detail')+' '+pickRef+(mine?'':' <span class="vsnone">compared with no grants</span>')+'</h2><span class="tag sim">Simulation</span></div>'+
  '<div class="split"><div class="verdictbox"><p class="verdict">'+v.headline+'</p>'+(v.detail?'<p>'+v.detail+'</p>':'')+'<p class="muted">'+v.online+'</p>'+
  '<div class="movers">'+mover(d.gains.sites[0],gainFor,true)+mover(d.losses.sites[0],lossFor,false)+'</div>'+
  '<p class="muted">Select a site to follow its cash. '+(mine?'Your forecast score has not moved.':'')+'</p></div>'+
  '<div class="sitecard"><h3>'+site.name+(mine&&mine.ids.includes(site.id)?'<small class="fc you2">Your grant</small>':'')+(locked&&chosen.includes(site.id)?'<small class="fc">Forecast</small>':'')+'</h3>'+siteCard(si,subject,ref,none,set)+'</div></div></section>';

 // After submission only: the answers. Asking for one marks later attempts as retries.
 let improve='';
 if(mine){
   const swap=F.bestSwap(board.sites,g,mine.ids), five=F.bestFive(board.sites,g), best=F.rank(board.sites,g,five);
   const swapHtml=!shown.swap?'':'<div class="answer">'+(place.allTied?'<p>'+F.standing(place)+', so no swap changes anything.</p>':
     swap?'<p><b>'+F.swapText(swap,board.sites)+'</b>'+(swap.ties>1?' '+F.word(swap.ties-1)+' other '+(swap.ties===2?'swap adds':'swaps add')+' exactly as much.':'')+'</p><button class="quiet" data-action="tryswap" data-id="'+swap.out+'" data-in="'+swap.in+'">Try this swap</button>':
     '<p><b>No single swap adds traffic.</b> Sites are independent in this model, so your five are already one of the best possible sets at these settings.</p>')+'</div>';
   const fiveHtml=!shown.five?'':'<div class="answer">'+(place.allTied?'<p>'+F.standing(place)+'.</p>':
     '<p><b>'+(best.tied>1?'One of the best fives':'The best five')+': '+names(five)+'.</b> Together they add '+F.gbText(best.bytes)+' GB over no grants'+(best.tied>1?', as do '+fmt(best.tied-1,0)+' other lineups':'')+'. This is hindsight on a known two weeks, not a rule for funding real operators.</p>'+
     (F.sameSet(five,mine.ids)?'':'<button class="quiet" data-action="tryfive">Try these five</button>'))+'</div>';
   improve='<section class="panel pad improve"><div class="between"><h2>Could it do better?</h2><span class="tag sim">Under these settings</span></div>'+
    '<p class="muted">These show answers for this board. Anything you submit afterwards is labeled a retry. Your first attempt is not changed.</p>'+firstLine+
    '<div class="actions"><button class="quiet" data-action="reveal" data-id="swap" aria-expanded="'+shown.swap+'">Best single swap</button><button class="quiet" data-action="reveal" data-id="five" aria-expanded="'+shown.five+'">Show best five</button></div>'+swapHtml+fiveHtml+'</section>';
 }

 const refCol=ref.key!=='none'&&ref.key!==subject.key;
 const allSites='<details id="grants"><summary>All 20 sites</summary><p class="muted">Select a site for its cash chart and ledger.</p><table class="grants"><thead><tr><th>Hotspot</th><th>'+ruleNames[subject.key]+' · HNT paid</th><th>Days online</th>'+(refCol?'<th>'+ruleNames[ref.key]+' · days</th>':'')+'<th>No grants · days</th><th>Extra GB vs no grants</th></tr></thead><tbody>'+
  c.rows.slice().sort((x,y)=>y.hnt-x.hnt||x.id.localeCompare(y.id)).map(r=>{
    const i=board.sites.findIndex(s=>s.id===r.id);
    return '<tr><td><button class="link" data-action="ledger" data-id="'+r.id+'">'+r.name+'</button></td><td>'+fmt(r.paid,2)+(r.hnt-r.paid>1e-9?'<small> of '+fmt(r.hnt,2)+'</small>':'')+'</td><td>'+r.days+'</td>'+(refCol?'<td>'+ref.c.funded.rows[i].days+'</td>':'')+'<td>'+r.baseDays+'</td><td>'+(r.extraBytes?extra(r.extraBytes):'0.00')+'</td></tr>';
  }).join('')+'</tbody></table></details>';
 const money='<details id="hnt"><summary>HNT scheduled, paid and unpaid</summary><table class="grants"><thead><tr><th>Rule</th><th>Scheduled</th><th>Paid</th><th>Unpaid</th><th>Paid to sites that gained no operating days</th><th>Paid to sites that served no extra traffic</th><th>Top five’s share of grants</th></tr></thead><tbody>'+
  funded.map(r=>'<tr><td>'+ruleNames[r.key]+'</td><td>'+fmt(r.c.funded.scheduled)+'</td><td>'+fmt(r.c.funded.paid)+'</td><td>'+fmt(r.c.funded.unpaid)+'</td><td>'+fmt(r.c.idle)+'</td><td>'+fmt(r.c.idleGb)+'</td><td>'+fmt(r.c.funded.top,1)+'%</td></tr>').join('')+
  '</tbody></table><p class="muted">Scheduled is the full grant, split into 14 daily installments. A site that cannot open one morning keeps that morning’s installment and the rest stays unpaid. An operating day is a day the site was open, even if no traffic was recorded on it, so the two “paid to sites” columns can differ. Top five’s share is how concentrated the schedule is.</p></details>';
 const daily='<details id="daily"><summary>Sites online by day under '+F.say(ruleNames[subject.key]).mid+'</summary><div class="daily">'+f.daily.map((n,i)=>'<div><b>'+n+'</b><span class="'+(set.cut&&i>=7?'late':'')+'" style="height:'+Math.max(n*5,2)+'px"></span><small>'+(i+1)+'</small></div>').join('')+'</div><div class="caption">Sites open each day · '+SEEN()+(set.cut?' · no payouts on the darker days':'')+'</div></details>';
 const curve='<details id="curve"><summary>Price sensitivity</summary>'+SignalPolicy.render(board.sites,set.cost,set.price,set.cut,mine?'draft':subject.key,mine?mine.ids:undefined)+'</details>';
 const method='<details id="model"><summary>How the model works</summary><p>This is a replay of the two weeks you could see, using their recorded traffic as demand. It does not predict Helium payouts and it never reads the held-out week. Each funded rule schedules 100 hypothetical HNT: five grants of 20, equal shares, in proportion to traffic, or in proportion with a 15 HNT cap that hands any excess to the remaining sites. Grants are fixed upfront and paid in 14 daily installments.</p>'+
  '<p>Every site starts with '+usd(S.model.reserve)+'. Each morning an active site receives its installment, unless payouts have stopped. If its cash is below the daily cost it closes for good. That morning’s installment counts as paid and later ones stay unpaid. Otherwise it pays the cost, then earns '+usd(S.model.fee)+' per GB on that day’s traffic. There is no rerouting, no re-entry and no change in operator behavior, so each site’s result depends only on its own grant.</p>'+
  '<p>The five-grant rank compares the 15,504 ways to give five 20 HNT grants, by extra traffic served. It says nothing about plans outside that set, such as equal shares or the amounts you choose under Flexible grants. It is separate from the forecast rank, which uses the recorded week of '+SCORED()+'. This is a look back at known demand, not evidence about what real operators would do. A modeled closure is not evidence that a real business closed. No real tokens move.</p></details>';
 const actions=mine?'<div class="endbar"><button class="primary" data-action="fundedit">'+ico('edit',15)+'Edit grants</button><button class="quiet" data-action="defaults">'+ico('reset',15)+' Reset assumptions</button>'+
   '<button class="quiet" data-action="restorefirst" '+(fund.last.n===1&&F.sameSettings(set,fund.first.set)?'disabled':'')+'>Restore first attempt</button><button class="quiet" data-action="next">Next round</button><a class="quiet labentry" href="#lab/plan">Funding lab'+ico('next',15)+'</a></div>':
   '<div class="endbar"><a class="primary" href="#draft">Start a forecast'+ico('next',16)+'</a><a class="quiet labentry" href="#lab">'+ico('undo',15)+'Back to the Funding lab</a><button class="quiet" data-action="defaults">'+ico('reset',15)+' Reset assumptions</button><span class="muted">Lock five picks in Challenge to draft your own five grants here.</span></div>';
 lastView={subject,ref,none,set,by,place,c};
 paint($('#sim'),outcomeHtml+flexLine+table+explain+improve+'<section class="panel pad more"><h2>More detail</h2>'+allSites+money+daily+curve+method+'</section>'+actions);
}
function ledgerSheet(id){
 const {subject,ref,none,set}=lastView, i=board.sites.findIndex(s=>s.id===id);
 openSheet(board.sites[i].name,'<span class="tag sim">Simulation · '+SEEN()+' · '+setText(set)+'</span>'+siteCard(i,subject,ref,none,set,'ledger-sheet'));
}
function fundSummary(){
 const {c,place,set}=lastView, o=outcome();
 return 'Deflate · Round '+(index+1)+' · '+board.name+'\nFunding: '+names(fund.last.ids)+'\n'+(c.extraBytes>0&&c.extraBytes<5e6?'+<0.01':plus(c.extraBytes/1e9))+' GB served vs no grants · '+F.standing(place)+
  ' funding lineups\nSimulation of '+SEEN()+', 2026 at '+setText(set)+'\nForecast: '+o.standing+' possible lineups · '+fmt(o.me.share)+'% of traffic, recorded '+SCORED()+'\nA model on known demand, not a prediction';
}
