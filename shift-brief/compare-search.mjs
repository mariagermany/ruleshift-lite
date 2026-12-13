import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';

const [fixturePath, semanticPath] = process.argv.slice(2);
if (!fixturePath) throw Error('Usage: node compare-search.mjs <heldout.json> [semantic-rankings.json]');
const fixtureRaw = readFileSync(fixturePath, 'utf8');
const fixture = JSON.parse(fixtureRaw);
const semantic = semanticPath ? JSON.parse(readFileSync(semanticPath, 'utf8')) : null;
const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const js = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const sandbox = { localStorage: {getItem:()=>null,setItem:()=>{}}, console };
runInNewContext(js.replace('initialize();', 'globalThis.analyze = analyzeDocuments;'), sandbox);
assert.equal(typeof sandbox.analyze, 'function');

const K=2; // Fixed review budget, decided before judging held-out predictions.
const metric=(counts) => {
  const {shown,hits,positives}=counts;
  const precision=shown?hits/shown:null;
  const recall=positives?hits/positives:null;
  const f1=precision===null||recall===null?null:precision+recall?2*precision*recall/(precision+recall):0;
  return {...counts,precision,recall,f1};
};
const unique=ids=>new Set(ids).size===ids.length;
const labelSet=new Set(['outdated','related','unrelated']);
assert.ok(Array.isArray(fixture.cases)&&fixture.cases.length>0);
assert.ok(unique(fixture.cases.map(x=>x.id)));
if(semantic) {
  assert.ok(typeof semantic.model==='string'&&semantic.model.length>0,'Missing model');
  assert.ok(typeof semantic.revision==='string'&&semantic.revision.length>0,'Missing model revision');
  assert.deepEqual(Object.keys(semantic.rankings).sort(),fixture.cases.map(c=>c.id).sort(),'The ranking file must refer to exactly this corpus.');
  if(semantic.fixtureSha256)assert.equal(semantic.fixtureSha256,createHash('sha256').update(fixtureRaw).digest('hex'));
}
const result={protocol:'fixed-maximum-2-documents-per-change-v1', k:K, fixtureSha256:createHash('sha256').update(fixtureRaw).digest('hex'), semanticModel:semantic?{model:semantic.model,revision:semantic.revision}:null, cases:[], totals:{}};
for(const c of fixture.cases) {
  assert.ok(c.id&&c.before&&c.after&&Array.isArray(c.documents));
  const byId=new Map(c.documents.map(d=>[d.id,d]));
  assert.equal(byId.size,c.documents.length);
  assert.ok(c.documents.every(d=>d.id&&d.title&&d.body&&labelSet.has(d.label)));
  assert.ok(c.documents.some(d=>d.label==='outdated'));
  const clean=c.documents.map(({id,title,body})=>({id,title,body,origin:'demo'}));
  const run=sandbox.analyze(c.before,c.after,clean);
  // One authored rule change can yield several literal diffs after a rewrite.
  // Rank the union of their document candidates without spending review slots twice.
  const byCandidate = new Map();
  for (const f of run.findings) byCandidate.set(f.docId, Math.max(byCandidate.get(f.docId)??-1, +(f.kind==='old_value')));
  const lexical=clean.filter(d=>byCandidate.has(d.id)).map(({id})=>({id,score:byCandidate.get(id)}))
    .sort((a,b)=>b.score-a.score).slice(0,K);
  const methods={lexical};
  if(semantic) {
    const full=semantic.rankings[c.id];
    assert.ok(Array.isArray(full)&&full.length===clean.length&&unique(full.map(x=>x.id)));
    assert.ok(full.every(row=>byId.has(row.id)&&Number.isFinite(row.score)));
    assert.ok(full.every((row,i)=>!i||full[i-1].score>=row.score),'Scores must be sorted descending.');
    methods.semantic=full.slice(0,K);
  }
  const out={id:c.id, docCount:clean.length, lexicalSubchanges:run.changes.length, methods:{}};
  for(const [name,rank] of Object.entries(methods)){
    out.methods[name]={shown:rank.map(({id,score})=>({id,score,label:byId.get(id).label})), metrics:{}};
    for(const target of ['outdated','on-topic']){
      const positive=d=>target==='outdated'?d.label==='outdated':d.label!=='unrelated';
      const counts={shown:rank.length,hits:rank.filter(x=>positive(byId.get(x.id))).length,positives:c.documents.filter(positive).length};
      out.methods[name].metrics[target]=metric(counts);
      const total=(result.totals[name]??={})[target]??={shown:0,hits:0,positives:0};
      for(const key of Object.keys(counts)) total[key]+=counts[key];
    }
  }
  result.cases.push(out);
}
for (const vals of Object.values(result.totals)) for (const target of Object.keys(vals)) vals[target]=metric(vals[target]);
console.log(JSON.stringify(result,null,2));
