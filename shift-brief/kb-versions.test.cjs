const a=require('node:assert/strict'),k=require('./kb-versions.js');
const p={title:'Demo',text:'First',version:'1',sourceUrl:'https://example.invalid/p/42',scope:'EU',effectiveFrom:'2026-01-01T00:00Z'},now='2026-02-03T00:00Z';
const s=k.apply([],p);a.equal(s.state[0].status,'pending');a.equal(k.apply(s.state,p).state,s.state);
a.equal(k.apply(s.state,{...p,text:'other'}).status,'conflict');
const z=k.activate(s.state,s.key,now);a.equal(z.status,'activated');
for(const effectiveFrom of ['', '2026-03-01T00:00Z']){const f=k.apply(z.state,{...p,version:'2',effectiveFrom});a.equal(k.activate(f.state,f.key,now).status,'clarify');}
const n=k.apply(z.state,{...p,version:'2',effectiveFrom:'2026-02-01T00:00Z'});
a.equal(k.resolve(n.state,p.sourceUrl,now).status,'clarify');
const next=k.activate(n.state,n.key,now);a.deepEqual(next.state.map(x=>x.status),['archived','active']);
a.equal(z.state[0].status,'active');a.equal(k.resolve(next.state,p.sourceUrl,'2026-01-31T23:59Z').page.version,'1');
a.equal(k.resolve(next.state,p.sourceUrl,'2026-02-01T00:00Z').page.version,'2');
console.log('Lifecycle assertions passed');
