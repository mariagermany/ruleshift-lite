const assert=require('node:assert/strict');const {chromium}=require('playwright');
const path=require('node:path');const {pathToFileURL}=require('node:url');const root=pathToFileURL(path.resolve(process.env.RULESHIFT_COMPARE_DIR||__dirname)+path.sep).href;
const url='https://example.invalid/wiki/pages/777';
const base={title:'Учебное правило',sourceUrl:url,version:'1',text:'Самостоятельная отмена заказа доступна 60 минут после оплаты.'};
async function run(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
 try {for(const prior of [true,false]){
  const c=await browser.newContext();await c.route(/^https?:/,r=>r.abort());
  const p=await c.newPage();await p.goto('file://'+root+(prior?'baseline-index.html':'index.html'));
  await p.locator('[data-view=documents]').click();
  const ingest=async item=>{
   await p.locator('#kb-file').setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'ruleshift-kb-v1',pages:[item]}))});
   await p.locator('#kb-preview').waitFor({state:'visible'});
  };
  const save=()=>p.locator('#kb-confirm').click();
  const activate=v=>p.locator('#kb-version-list').getByText('Сделать действующей').last().click();
  const st=()=>p.evaluate(key=>JSON.parse(localStorage.getItem(key)),prior?'ruleshift_shift_preview_v1':'ruleshift_kb_lifecycle_preview_v1');
  const first=prior?base:{...base,effectiveFrom:'2026-01-01T10:00+03:00'};
  await ingest(first);await save();if(!prior)await activate(1);
  await ingest({...first,text:first.text.replace('60','45')});
  const conflict=await p.locator('#kb-rows').innerText();
  const flagged=/Конфликт/i.test(conflict);
  if(prior){await save();}else{await p.locator('#kb-cancel').click();}
  const next={...first,version:'2',text:first.text.replace('60','30')};
  if(!prior)next.effectiveFrom='2026-02-01T10:00+03:00';
  await ingest(next);await save();if(!prior)await activate(2);
  const dates=(await st()).documents.filter(x=>x.sourceUrl===url).map(x=>x.sourceVersion);
  console.log(JSON.stringify({prior,flagged,current:dates}));
  assert.deepEqual([flagged,dates],prior?[false,['1','2']]:[true,['2']]);await c.close();
 }}finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1});
