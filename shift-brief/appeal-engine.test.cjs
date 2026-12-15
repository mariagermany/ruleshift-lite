'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { evaluateGreeting, DEMO_RULES } = require('./appeal-engine.js');

const demoCase = {
  project: 'demo-support',
  closeAt: '2026-05-10T12:00:00Z',
  returnedAt: '2026-05-10T12:10:00Z',
  firstAgentAt: '2026-05-10T12:20:00Z',
  customerGreeted: false,
  differentAgent: false,
  previousAgentSaidGoodbye: false,
  transferred: false
};
const evaluate = (overrides = {}, rules) => evaluateGreeting({ ...demoCase, ...overrides }, rules);
const review = result => {
  assert.equal(result.status, 'review');
  assert.ok(result.reasons.some(reason => typeof reason === 'string' && reason.trim()));
  return result;
};

test('reports both intervals with a concrete rule source, version, and quote', () => {
  const result = evaluate();
  assert.notEqual(result.status, 'review');
  assert.deepEqual(result.intervals, { returnMinutes: 10, agentMinutes: 20 });
  for (const key of ['source', 'version', 'quote']) assert.ok(result.evidence[key].trim(), key);
});

test('treats unknown facts differently from explicit false', () => {
  assert.notEqual(evaluate().status, 'review');
  for (const input of ['customerGreeted', 'differentAgent', 'previousAgentSaidGoodbye', 'transferred']) {
    review(evaluate({ [input]: undefined }));
    review(evaluate({ [input]: null }));
    review(evaluate({ [input]: 'false' }));
  }
});

test('rejects unknown, absent, or out-of-scope revisions', () => {
  for (const result of [
    evaluate({ project: 'outside-demo' }), evaluate({}, []),
    evaluate({}, [{ ...DEMO_RULES[0], effectiveFrom: '2026-06-01T00:00:00Z' }])
  ]) assert.equal(review(result).evidence, null);
});

test('does not pick arbitrarily when two same-project revisions overlap', () => {
  const original = DEMO_RULES[0];
  const rival = { ...original, version: 'synthetic-rival', effectiveFrom: '2026-05-01T00:00:00Z', thresholdMinutes: 45 };
  assert.equal(review(evaluate({}, [original, rival])).evidence, null);
  assert.equal(review(evaluate({}, [rival, original])).evidence, null);
  const otherProject = { ...rival, project: 'other-demo-project' };
  assert.equal(evaluate({}, [original, otherProject]).status, evaluate().status);
});

test('rejects impossible chronology and invalid or zone-less timestamps', () => {
  const badTimes = [
    { returnedAt: '2026-05-10T11:59:59Z' },
    { firstAgentAt: '2026-05-10T12:09:59Z' },
    { closeAt: '2026-05-10T12:00:00' },
    { closeAt: '2026-02-30T12:00:00Z' },
    { firstAgentAt: '2026-05-10T12:20:00+00:99' },
    { returnedAt: '' }
  ];
  for (const times of badTimes) assert.equal(review(evaluate(times)).intervals, null);
});

test('equivalent instants in distinct time zones give the same decision and intervals', () => {
  const normalized = evaluate({
    closeAt: '2026-05-11T00:00:00+12:00',
    returnedAt: '2026-05-10T08:10:00-04:00',
    firstAgentAt: '2026-05-10T20:20:00+08:00'
  });
  assert.equal(normalized.status, evaluate().status);
  assert.deepEqual(normalized.intervals, evaluate().intervals);
});

test('requiring flags are independent while a different agent and goodbye must both be true', () => {
  assert.equal(evaluate().status, 'not_required');
  for (const flags of [
    { customerGreeted: true }, { transferred: true },
    { differentAgent: true, previousAgentSaidGoodbye: true }
  ]) assert.equal(evaluate(flags).status, 'required');
  for (const flags of [{ differentAgent: true }, { previousAgentSaidGoodbye: true }]) {
    assert.equal(evaluate(flags).status, 'not_required');
  }
});

test('subminute below threshold works; exact threshold, conflicting anchors and unsupported outside stop', () => {
  assert.equal(evaluate({ firstAgentAt: '2026-05-10T12:29:59.999Z' }).status, 'not_required');
  review(evaluate({ firstAgentAt: '2026-05-10T12:30:00Z' }));
  const straddle = review(evaluate({ firstAgentAt: '2026-05-10T12:30:00.001Z' }));
  assert.ok(straddle.intervals.returnMinutes < 30 && straddle.intervals.agentMinutes > 30);
  review(evaluate({ returnedAt: '2026-05-10T12:30:00Z', firstAgentAt: '2026-05-10T12:35:00Z' }));
  const beyond = { returnedAt: '2026-05-10T12:31:00Z', firstAgentAt: '2026-05-10T12:35:00Z' };
  review(evaluate(beyond));
  assert.equal(evaluate(beyond, [{ ...DEMO_RULES[0], outsideWindow: 'required' }]).status, 'required');
  review(evaluate({ firstAgentAt: '2026-05-10T12:35:00Z' }, [{ ...DEMO_RULES[0], outsideWindow: 'required' }]));
});

test('adjacent revisions resolve exactly at a new start but not mid-case', () => {
  const from = demoCase.closeAt;
  const old = { ...DEMO_RULES[0], effectiveTo: from };
  const next = { ...DEMO_RULES[0], effectiveFrom: from, version: 'synthetic-next' };
  assert.equal(evaluate({}, [old, next]).evidence.version, 'synthetic-next');
  const mid = demoCase.returnedAt;
  review(evaluate({}, [{ ...old, effectiveTo: mid }, { ...next, effectiveFrom: mid }]));
});
