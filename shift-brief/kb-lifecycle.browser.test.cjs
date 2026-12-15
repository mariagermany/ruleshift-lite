'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const entry=pathToFileURL(path.resolve(process.env.RULESHIFT_HTML||path.join(__dirname,'index.html'))).href;
const fixture={title:'Вымышленная инструкция отмены',sourceUrl:'https://example.invalid/wiki/pages/17',version:'1',scope:'Учебные оплаченные заказы',effectiveFrom:'2026-01-15T10:00+03:00',text:'Самостоятельная отмена заказа доступна 60 минут после оплаты. <b>Текст</b>'};
function browserTest(name,run){test(name,async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
 try {
  const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const external=[];await ctx.route(/^https?:/,route=>{external.push(route.request().url());return route.abort();});
  const page=await ctx.newPage();page.setDefaultTimeout(4000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(entry);await page.locator('[data-view=documents]').click();await run(page);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 } finally {await browser.close();}
});}
const storageKey=process.env.RULESHIFT_HTML?.includes('baseline')?'ruleshift_shift_preview_v1':'ruleshift_kb_lifecycle_preview_v1';
const state=p=>p.evaluate(key=>JSON.parse(localStorage.getItem(key)),storageKey);
async function fill(p,row){
 const fields={'kb-title':row.title,'kb-source-url':row.sourceUrl,'kb-version':row.version,'kb-text':row.text,'kb-effective':row.effectiveFrom?.slice(0,16)||'','kb-zone':row.effectiveFrom?.slice(16)||'','kb-scope':row.scope||''};
 for(const [id,value] of Object.entries(fields)){
  await p.locator('#'+id).evaluate((node,value)=>{node.closest('details')?.setAttribute('open','');node.value=value;node.dispatchEvent(new Event('input',{bubbles:true}));},value);
 }
 await p.locator('#kb-check').click();
}
async function save(p){await p.locator('#kb-confirm').click();}
async function activate(p,version){
 const card=p.locator('#kb-version-list article').filter({hasText:'версия '+version});
 await card.locator('[data-kb-active]').click();
}
browserTest('manual preview leaves state untouched and cancellation is read-only',async p=>{
 const before=await state(p);
 assert.equal(await p.locator('#kb-manual').count(),1);
 await fill(p,fixture);
 assert.ok(await p.locator('#kb-preview').isVisible());
 assert.equal(await p.locator('#kb-rows b').count(),0);
 assert.match(await p.locator('#kb-rows').innerText(),/<b>/);
 assert.deepEqual(await state(p),before);
 await p.locator('#kb-cancel').click();
 assert.deepEqual(await state(p),before);
});
browserTest('new active version archives previous version and preserves old analysis snapshot',async p=>{
 await fill(p,fixture);await save(p);
 let saved=await state(p);
 assert.equal(saved.kbVersions[0].status,'pending');
 assert.equal(saved.documents.filter(x=>x.sourceUrl===fixture.sourceUrl).length,0);
 await activate(p,'1');
 saved=await state(p);
 assert.equal(saved.documents.find(x=>x.sourceUrl===fixture.sourceUrl).sourceVersion,'1');
 assert.ok(await p.locator('#documents-list .doc-item').filter({hasText:fixture.title}).locator('[data-delete]').isDisabled());
 await p.locator('[data-view=analysis]').click();
 await p.locator('#analyze').click();
 const historical=(await state(p)).runs[0];
 assert.equal(historical.corpus.find(x=>x.sourceUrl===fixture.sourceUrl).sourceVersion,'1');
 await p.locator('[data-view=documents]').click();
 await fill(p,{...fixture,version:'2',effectiveFrom:'2026-02-15T10:00+03:00',text:fixture.text.replace('60','30')});
 await save(p);await activate(p,'2');saved=await state(p);
 assert.deepEqual(saved.kbVersions.map(x=>x.status),['archived','active']);
 assert.deepEqual(saved.documents.filter(x=>x.sourceUrl===fixture.sourceUrl).map(x=>x.sourceVersion),['2']);
 assert.deepEqual(saved.runs[0],historical);
 await p.reload();assert.deepEqual((await state(p)).kbVersions,saved.kbVersions);
});
browserTest('duplicates, changed same revision, and unknown times cannot overwrite',async p=>{
 await fill(p,{...fixture,effectiveFrom:''});await save(p);
 const saved=await state(p);
 assert.equal(await p.locator('[data-kb-active]').count(),0);
 await fill(p,{...fixture,effectiveFrom:''});
 assert.ok(await p.locator('#kb-confirm').isDisabled());
 assert.match(await p.locator('#kb-rows').innerText(),/уже сохранена/);
 await fill(p,{...fixture,text:fixture.text+' Изменено.',effectiveFrom:''});
 assert.ok(await p.locator('#kb-confirm').isDisabled());
 assert.match(await p.locator('#kb-rows').innerText(),/Конфликт/);
 assert.deepEqual(await state(p),saved);
});
browserTest('existing JSON takes same preview and pending-save path',async p=>{
 const before=await state(p);
 const bytes=Buffer.from(JSON.stringify({format:'ruleshift-kb-v1',pages:[fixture]}));
 await p.locator('#kb-file').setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer:bytes});
 await p.locator('#kb-confirm').waitFor({state:'visible'});
 assert.deepEqual(await state(p),before);
 await save(p);
 assert.equal((await state(p)).kbVersions[0].status,'pending');
});

browserTest('existing workspace storage is isolated; explicit legacy import keeps same-URL revision',async p=>{
 const isolatedBefore=await state(p);
 const legacy={id:'old-proof',title:fixture.title,body:fixture.text,sourceName:'Confluence',sourceUrl:fixture.sourceUrl,sourceVersion:'1',origin:'deidentified'};
 const oldBackup={...isolatedBefore,documents:[...isolatedBefore.documents,legacy]};
 await p.evaluate(v=>localStorage.setItem('ruleshift_shift_preview_v1',JSON.stringify(v)),oldBackup);
 await p.reload();await p.locator('[data-view=documents]').click();
 assert.deepEqual(await state(p),isolatedBefore);
 p.on('dialog',dialog=>dialog.accept());
 await p.locator('#import-json').setInputFiles({name:'old-backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(oldBackup))});
 await p.waitForFunction(()=>JSON.parse(localStorage.getItem('ruleshift_kb_lifecycle_preview_v1')).documents.some(d=>d.id==='old-proof'));
 await fill(p,{...fixture,text:fixture.text+' Изменено.',effectiveFrom:'',scope:''});
 assert.ok(await p.locator('#kb-confirm').isDisabled());
 await fill(p,{...fixture,version:'2',effectiveFrom:'2026-02-15T10:00+03:00'});
 await save(p);await activate(p,'2');
 const after=await state(p);
 const archive=after.kbVersions.find(x=>x.version==='1');
 assert.equal(archive.status,'archived');
 assert.equal(archive.text,fixture.text);
 assert.equal(archive.effectiveFrom,'');
 assert.deepEqual(after.documents.filter(x=>x.sourceUrl===fixture.sourceUrl).map(x=>x.sourceVersion),['2']);
 assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('ruleshift_shift_preview_v1')).documents.find(d=>d.id==='old-proof').sourceVersion),'1');
});
