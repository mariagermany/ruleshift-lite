import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const comparison = fileURLToPath(new URL('./compare-search.mjs', import.meta.url));
const fixturePath = fileURLToPath(new URL('./heldout.json', import.meta.url));
const cases = JSON.parse(readFileSync(fixturePath,'utf8')).cases;
const run = (...args) => JSON.parse(execFileSync(process.execPath,[comparison,fixturePath,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}));

test('lexical review counts all human labels, with at most two documents per change',()=>{
  const result=run();
  assert.equal(result.cases.length,3);
  assert.equal(cases.reduce((sum,c)=>sum+c.documents.length,0),15);
  assert.equal(result.totals.lexical.outdated.positives,6);
  assert.equal(result.totals.lexical['on-topic'].positives,11);
  assert.equal(result.semanticModel,null);
  assert.ok(result.cases.every(c=>c.methods.lexical.shown.length<=2));
});

test('comparison rejects duplicate ranked documents instead of double-counting them',()=>{
  const tmp=mkdtempSync(join(tmpdir(),'ruleshift-ranks-'));
  try {
    const rankings=Object.fromEntries(cases.map(c=>[c.id,c.documents.map((d,i)=>({id:d.id,score:1-i/100}))]));
    rankings[cases[0].id][1].id=rankings[cases[0].id][0].id;
    const bad=join(tmp,'bad.json');
    writeFileSync(bad,JSON.stringify({model:'test-stub',revision:'test',rankings}));
    assert.throws(()=>run(bad),{status:1});
  } finally {
    rmSync(tmp,{recursive:true,force:true});
  }
});
