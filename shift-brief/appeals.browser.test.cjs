'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { existsSync } = require('node:fs');

const entry = pathToFileURL(path.resolve(process.env.RULESHIFT_HTML || path.join(__dirname, 'index.html'))).href;
async function run(options, check) {
  const executablePath = process.env.CHROMIUM_EXECUTABLE || process.env.CHROMIUM_PATH || (existsSync('/usr/lib/chromium/chromium') ? '/usr/bin/chromium' : undefined);
  const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
  try {
    const context = await browser.newContext(options);
    const external = [], errors = [];
    // Deny every HTTP request, including localhost. Open only the local fixture.
    await context.route(/^https?:\/\//, route => {
      external.push(route.request().url());
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(4500);
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(entry);
    await check(page, context);
    assert.deepEqual(external, [], 'local demo must not contact external sites');
    assert.deepEqual(errors, [], 'uncaught page errors');
  } finally {
    await browser.close();
  }
}

test('appeals navigation is available from the actual Shift Brief entry point', () => run({}, async page => {
  const navigation = page.locator('a[href="appeals.html"]');
  assert.equal(await navigation.count(), 1, 'appeals entry is missing from navigation');
  await navigation.click();
  await page.getByRole('heading', { name: /снижение за приветствие/i, level: 1 }).waitFor({ state: 'visible' });
}));

async function openAppeals(page) {
  const link = page.locator('a[href="appeals.html"]');
  assert.equal(await link.count(), 1, 'appeals entry is missing from navigation');
  await link.click();
}

async function example(page, name, status) {
  await page.locator('[data-example="' + name + '"]').click();
  assert.equal(await page.locator('#decision').getAttribute('data-status'), status);
}

test('mobile evidence and six Excel columns match the common closing-time anchor', () => run({ viewport: { width: 390, height: 820 }, isMobile: true, hasTouch: true }, async (page, context) => {
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async text => { window.copiedAppealForTest = text; }
    }});
  });
  await openAppeals(page);
  const before = await page.evaluate(() => JSON.stringify(localStorage));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
  assert.equal(await page.locator('#outcome').isVisible(), false);
  await example(page, 'short', 'not_required');
  assert.equal(await page.locator('#return-min').innerText(), '5 мин');
  assert.equal(await page.locator('#agent-min').innerText(), '6 мин');
  assert.match(await page.locator('#timing').innerText(), /От закрытия до ответа оператора/);
  assert.match(await page.locator('#source').innerText(), /Демо 1\.0/);
  assert.match(await page.locator('#quote').innerText(), /менее чем через 30 минут/);
  assert.ok(await page.locator('#copy').isDisabled());
  await page.locator('#reviewed').check();
  await page.locator('#copy').click();
  const columns = (await page.evaluate(() => window.copiedAppealForTest)).split('\t');
  assert.equal(columns.length, 6);
  assert.deepEqual(columns.slice(0, 4), ['', '', '', '']);
  assert.equal(columns[4], 'Повторное приветствие');
  assert.match(columns[5], /Клиент вернулся через 5 мин после закрытия/);
  assert.match(columns[5], /Оператор ответил через 6 мин после закрытия/);
  assert.equal(await page.evaluate(() => JSON.stringify(localStorage)), before, 'appeals data stored locally');
  assert.equal(await page.evaluate(() => JSON.stringify(sessionStorage)), '{}', 'appeals data stored in session');
  await page.locator('#customerGreeted').selectOption('');
  assert.ok(await page.locator('#copy').isDisabled());
  assert.equal(await page.locator('#reviewed').isChecked(), false);
  await page.locator('#appeal-form button[type=submit]').click();
  assert.equal(await page.locator('#decision').getAttribute('data-status'), 'review');
  assert.equal(await page.locator('#export').isVisible(), false);
}));

test('criterion mismatch and conflicting anchors never emit an appeal, but opposite deduction can', () => run({}, async (page, context) => {
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async () => { throw new Error('test clipboard denial'); }
    }});
  });
  await openAppeals(page);
  await example(page, 'long', 'required');
  assert.equal(await page.locator('#export').isVisible(), false);
  await page.locator('#qa-fault').selectOption('unnecessary');
  await page.locator('#appeal-form button[type=submit]').click();
  assert.ok(await page.locator('#export').isVisible());
  assert.ok(await page.locator('#copy').isDisabled());
  await page.locator('#reviewed').check();
  await page.locator('#copy').click();
  assert.ok(await page.locator('#clipboard-fallback').isVisible());
  assert.match(await page.locator('#clipboard-fallback').inputValue(), /снижение за повторное приветствие/);
  await example(page, 'review', 'review');
  assert.equal(await page.locator('#export').isVisible(), false);
  assert.ok(await page.locator('#copy').isDisabled());
  assert.equal(await page.locator('#clipboard-fallback').inputValue(), '');
  assert.equal(await page.locator('#return-min').innerText(), '29 мин');
  assert.equal(await page.locator('#agent-min').innerText(), '31 мин');
}));
