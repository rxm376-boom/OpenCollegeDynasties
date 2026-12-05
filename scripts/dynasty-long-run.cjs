// Plays N delegated seasons on the shared engine build: node scripts/dynasty-long-run.cjs [years] [seed]
const out=require('path').resolve(__dirname,'..',require('../tests/dynasty-build.cjs')()),E=require(out+'/engine.js'),DIV=require(out+'/divisions.js'),assert=require('node:assert/strict');
const years=Number(process.argv[2]||25),seed=process.argv[3]||'release-balance-1';let w=E.createWorld({name:'Release soak',user:'Coral Gables',seed});w=E.act(w,{type:'settings',delegate:true});const originalIds=new Set(w.players.map(p=>p.id)),start=Date.now(),results=[];
for(let n=0;n<years;n++){
 for(let steps=0;steps<30;steps++){if(w.year===2027+n)break;const phase=w.phase;if(phase==='playoff'&&!E.bracket(w).champion)w=E.act(w,{type:'simulateRound'});else w=E.act(w,{type:'advance',target:15});}
 assert.equal(w.year,2027+n);E.validateWorld(w);assert.ok(w.players.every(p=>p.year<5&&p.played<4));assert.equal(new Set(w.players.map(p=>p.id)).size,w.players.length);
 for(const s of w.schools){const count=E.roster(w,s.name).length;assert.ok(count<=DIV.rosterLimitOf(w,s.name),s.name+' roster '+count);assert.ok(count>=E.floorOf(w,s.name),s.name+' roster '+count);assert.ok(E.depth(w,s.name).every(d=>d.players.length>0),s.name+' has missing positions in '+w.year);assert.ok(E.budget(w,s.name).available>=0);}
 const size=Buffer.byteLength(JSON.stringify(w));assert.ok(size<50000000);if(n>=5)assert.ok(!w.players.some(p=>originalIds.has(p.id)));
 const row={year:w.year,players:w.players.length,alumni:w.alumni.length,bytes:size,champion:w.history[0].champion,minCash:Math.round(Math.min(...w.schools.map(s=>s.cash))),maxCash:Math.round(Math.max(...w.schools.map(s=>s.cash)))};results.push(row);console.log(JSON.stringify(row));
}
console.log(JSON.stringify({years,seed,seconds:Math.round((Date.now()-start)/1000),champions:new Set(results.map(r=>r.champion)).size,maxBytes:Math.max(...results.map(r=>r.bytes)),result:'PASS'}));
