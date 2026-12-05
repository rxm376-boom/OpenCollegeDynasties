// Deterministic delegated management career; writes one machine-readable report.
const E=require('../.sites-runtime/depth-tests/engine.js'),assert=require('node:assert/strict'),fs=require('node:fs');
const user=process.argv[2]||'Coral Gables',seed=process.argv[3]||'management-1',years=Number(process.argv[4]||20),output=process.argv[5]||'.sites-runtime/balance.json';
const activePolicy=process.argv[6]==='active';
const T=require('../.sites-runtime/depth-tests/school-tree.js'),M=require('../.sites-runtime/depth-tests/management.js');
let w=E.createWorld({name:'Management balance',user,seed,delegate:true});
// The active AD's offseason: renew the sponsor, set a sustainable player allocation within the
// revenue-sharing cap, build training facilities from reserves, and buy school tree nodes with
// what is left above the reserve. Each choice goes through the same actions and limits a player has.
const BRANCH_ORDER=['facilities','collective','brand','academics','influence'];
function manage(){
  let s=E.schoolOf(w);
  if(!s.sponsor||s.sponsor.end<=w.year)w=E.act(w,{type:'sponsor',years:3});
  let f=E.finance(w);s=E.schoolOf(w);
  const committed=Math.max(E.budget(w).current-M.collectiveIncome(w,w.user),...Array.from({length:5},(_,i)=>s.nil-E.futureBudget(w,w.user,i))),
    wanted=Math.max(committed,Math.round(Math.max(1000000,(f.income-f.operations-(f.coach||0))*.65))),
    target=Math.min(wanted,M.shareRoom(w,w.user),Math.max(0,s.cash)+s.nil);
  if(target>=committed&&target!==s.nil)w=E.act(w,{type:'nil',amount:target});
  f=E.finance(w);s=E.schoolOf(w);
  const quote=E.projectQuote(w,'training');
  if(!s.project&&s.attributes.facilities<85&&!M.projectAvailable(w,'training')&&s.cash>quote.cost+f.reserveTarget)w=E.act(w,{type:'project',kind:'training'});
  for(;;){
    const open=T.NODES.filter(n=>!T.blocked(w,w.user,n.key)).sort((a,b)=>a.tier-b.tier||BRANCH_ORDER.indexOf(a.branch)-BRANCH_ORDER.indexOf(b.branch)||(a.key<b.key?-1:1));
    if(!open.length||E.schoolOf(w).cash-T.price(w,w.user,open[0].key)<E.finance(w).reserveTarget)break;
    w=E.act(w,{type:'treeBuy',key:open[0].key});
  }
}const original=new Set(w.players.map(p=>p.id)),rows=[],start=Date.now();
for(let y=0;y<years;y++){const year=w.year;if(activePolicy)manage();for(let n=0;n<40&&w.year===year;n++){if(w.phase==='playoff'&&!E.bracket(w).champion)w=E.act(w,{type:'simulateRound'});else w=E.act(w,{type:'advance',target:E.seasonWeeks(w)+1});}assert.equal(w.year,year+1);E.validateWorld(w);assert.equal(new Set(w.players.map(p=>p.id)).size,w.players.length);assert.ok(w.players.every(p=>p.year<5&&p.played<4));let floor=w.rosterLimit,minRoom=Infinity;for(const s of w.schools){const ps=E.roster(w,s.name);assert.ok(ps.length>=E.floorOf(w,s.name)&&ps.length<=w.rosterLimit,s.name+' roster '+ps.length);assert.ok(E.depth(w,s.name).every(d=>d.players.length>0));const room=E.budget(w,s.name).available;assert.ok(room>=0,s.name+' unfunded commitments '+room);minRoom=Math.min(minRoom,room);floor=Math.min(floor,ps.length);}if(y>=5)assert.ok(!w.players.some(p=>original.has(p.id)));const h=w.history[0],r=h.records.find(r=>r.team===user),cash=w.schools.map(s=>s.cash),bytes=Buffer.byteLength(JSON.stringify(w));assert.ok(bytes<50000000);rows.push({year:h.year,champion:h.champion,userWins:r.wins,userPower:r.power,userCash:r.closing,minCash:Math.min(...cash),maxCash:Math.max(...cash),negativeSchools:cash.filter(c=>c<0).length,rosterFloor:floor,minRoom,bytes,treeNodes:T.treeOf(E.schoolOf(w)).nodes.length,allocation:E.schoolOf(w).nil,sponsor:E.schoolOf(w).sponsor?.annual??0});console.log(JSON.stringify(rows.at(-1)));}
const counts={};rows.forEach(r=>counts[r.champion]=(counts[r.champion]||0)+1);const report={policy:activePolicy?'active management':'recruiting delegation only',user,seed,years,seconds:Math.round((Date.now()-start)/1000),invariants:'PASS',champions:counts,largestChampionShare:Math.max(...Object.values(counts))/years,rows};fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({user,seed,years,invariants:report.invariants,champions:counts,seconds:report.seconds}));
