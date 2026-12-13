import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';

const html = readFileSync(process.env.RULESHIFT_HTML ? resolve(process.env.RULESHIFT_HTML) : new URL('./index.html', import.meta.url), 'utf8');
const js = html.match(/<script>([\s\S]*?)<\/script>/)[1];
function app() {
  const elements = new Map(), storage = new Map();
  const el = id => {
    if (!elements.has(id)) elements.set(id, { value: '', textContent: '', innerHTML: '', hidden: true, focus() {} });
    return elements.get(id);
  };
  const sandbox = {
    document: { getElementById: el }, window: { confirm: () => true }, structuredClone, TextEncoder, console,
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
  };
  runInNewContext(js.replace('initialize();', 'globalThis.api={changedRules,analyzeDocuments,seed,latest,openDraft,importJSON,getStore:()=>store,setStore:x=>store=x};'), sandbox, { filename: 'shift-brief/index.html' });
  return { ...sandbox.api, el, storage };
}
const oldPolicy = 'Самостоятельная отмена оплаченного заказа доступна в течение 60 минут после оплаты.';
const newPolicy = oldPolicy.replace('60', '30');
const doc = (id, body, title=id) => ({ id, body, title, origin:'demo' });
const compact = changes => JSON.parse(JSON.stringify(changes.map(({old, updated}) => [old, updated])));
function draft(app, findings) {
  const state = app.seed();
  const changes=app.changedRules(oldPolicy, newPolicy);
  changes[0].passport={effective:'2026-12-14T09:00',zone:'UTC+08:00',scope:'Оплаченные заказы',transition:'Ранние заказы по старому правилу.',source:'Учебный регламент, редакция 2'};
  state.runs.push({ changes, findings });
  app.setStore(state);
  app.openDraft(0);
  return app.el('shift-text').value;
}

test('line insertion does not turn unchanged paragraphs into replacements', () => {
  const a=app();
  assert.deepEqual(compact(a.changedRules('Правило А\nПравило Б','Вводная строка\nПравило А\nПравило Б')), [['','Вводная строка']]);
});

test('moving unchanged clauses is not a policy change', () => {
  const a=app();
  assert.equal(a.changedRules('Правило А\nПравило Б', 'Правило Б\nПравило А').length, 0);
});

test('same value on an unrelated topic and a numeric prefix are not conflicts', () => {
  const a=app();
  const r=a.analyzeDocuments(oldPolicy,newPolicy,[
    doc('different-topic','Доставка продуктов занимает 60 минут.'),
    doc('different-value','Самостоятельная отмена заказа доступна в течение 600 минут.'),
    doc('different-value-2','Самостоятельная отмена заказа доступна в течение 160 минут.'),
    doc('positive','Вы можете самостоятельно отменить оплаченный заказ в течение 60 минут.'),
  ]);
  assert.deepEqual([...r.findings.filter(x=>x.kind==='old_value').map(x=>x.docId)], ['positive']);
});

test('equivalent decimal formatting does not create an outdated numeric value', () => {
  const a=app();
  const r=a.analyzeDocuments('Отмена заказа доступна в течение 1,5 часа.','Отмена заказа доступна в течение 1.5 часа.',[
    doc('same','Отмена заказа доступна в течение 1,5 часа.'),
  ]);
  assert.equal(r.findings.some(x=>x.kind==='old_value'), false);
});

test('one document can be affected by two distinct changes', () => {
  const a=app();
  const r=a.analyzeDocuments(oldPolicy+'\nВозврат товара принимается в течение 30 дней.',newPolicy+'\nВозврат товара принимается в течение 14 дней.',[
    doc('both',oldPolicy+' Возврат товара принимается в течение 30 дней.'),
  ]);
  assert.equal(r.findings.filter(x=>x.kind==='old_value').length, 2);
});

test('draft warns only about explicitly verified outdated instructions', () => {
  const a=app();
  const r=a.analyzeDocuments(oldPolicy,newPolicy,[
    doc('valid','Проверьте время оплаты перед ответом об отмене оплаченного заказа.','Актуальная памятка'),
    doc('legacy',oldPolicy,'Старая отметка'),
    doc('verified',oldPolicy,'Проверенный конфликт'),
  ]);
  assert.equal(r.findings.length,3);
  for (const f of r.findings) {
    f.status=f.docId==='verified'?'outdated':f.docId==='valid'?'related_reviewed':'confirmed';
  }
  const text=draft(a,r.findings);
  assert.match(text,/30 минут/);
  assert.match(text,/Проверенный конфликт/);
  assert.doesNotMatch(text,/Актуальная памятка|Старая отметка/);
});

test('new rule can be communicated even when there are no matches', () => {
  const a=app();
  const text=draft(a,[]);
  assert.match(text,/30 минут/);
  assert.doesNotMatch(text,/Не копируйте/);
});

test('malformed backup does not replace working storage', async () => {
  const a=app(), before=a.getStore();
  const storageBefore=[...a.storage];
  const corrupt={ ...before, runs:[{id:'missing-findings',at:'2026-12-13T00:00:00.000Z'}] };
  await a.importJSON({text:async()=>JSON.stringify(corrupt)});
  assert.equal(a.getStore(), before);
  assert.deepEqual([...a.storage],storageBefore);
  assert.match(a.el('notice').textContent,/Ошибка импорта/);
});

const { reviewFixture } = await import('./evaluation-fixture.mjs');
test('synthetic benchmark records a full confusion matrix for conflict candidates', t => {
  const a=app();
  const r=a.analyzeDocuments(oldPolicy,newPolicy,reviewFixture);
  const prediction=new Set(r.findings.filter(f=>f.kind==='old_value').map(f=>f.docId));
  const counts={ TP:0, FP:0, FN:0, TN:0 };
  for(const d of reviewFixture) {
    const hit=prediction.has(d.id);
    counts[d.outdated?(hit?'TP':'FN'):(hit?'FP':'TN')]++;
  }
  const precision=counts.TP/(counts.TP+counts.FP);
  const recall=counts.TP/(counts.TP+counts.FN);
  const f1=2*precision*recall/(precision+recall);
  t.diagnostic(JSON.stringify({ ...counts, precision, recall, f1 }));
  assert.equal(reviewFixture.length,12);
  assert.equal(counts.TP+counts.FN,3);
  assert.deepEqual(counts,{TP:2,FP:0,FN:1,TN:9});
});

test('exact short clause still detects the old value without an unrelated hit', () => {
  const a=app();
  const r=a.analyzeDocuments('Отмена: 60 минут.','Отмена: 30 минут.',[
    doc('short-exact','Отмена: 60 минут.'),
    doc('short-unrelated','Доставка: 60 минут.'),
  ]);
  assert.deepEqual([...r.findings.filter(f=>f.kind==='old_value').map(f=>f.docId)],['short-exact']);
});
