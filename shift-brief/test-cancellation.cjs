const fs=require('fs'), vm=require('vm'), a=require('assert/strict');
const s=fs.readFileSync(process.argv[2] || require('path').join(__dirname,'index.html'),'utf8');
const block=(head)=>s.match(new RegExp('^'+head+'[\\s\\S]*?^\\}','m'))[0];
const state={passport:{effective:'2026-12-14T09:00',zone:'UTC+08:00',scope:'demo',transition:'demo',source:'demo'},caseProfile:'demo.cancel-paid.v1',old:'old',updated:'new'};
const ctx=vm.createContext({state,esc:String,teachingDocument:()=>true,PASSPORT_DEMO:{...state.passport},LEGACY_TRANSITION:'legacy',CASE_PROFILE_ID:state.caseProfile,CASE_WINDOW:{old:60,updated:30},latest:()=>({changes:[state]}),hasFact:x=>!!x});
vm.runInContext(['sameTeachingPassport','validEffective','validZone','passportTime','caseQuestion','caseHint','evaluateCase'].map(x=>block('function '+x+'\\(')).join('\n'), ctx);
function run(paid,elapsed) {
 const log={}, elem=(value)=>({value,removeAttribute(){},setAttribute(k,v){log[k]=v},focus(){log.focus=true}});
 const output={id:'r',innerHTML:'',textContent:''}, body={};
 ctx.form={dataset:{caseForm:'0'},elements:{paid:elem(paid),elapsed:elem(elapsed)},closest:()=>({querySelector:()=>body}),querySelector:()=>output};
 vm.runInContext('evaluateCase(form)',ctx); return {...output,body,log};
}
const cases=[['2026-12-14T08:59','45',/Можно предложить/],['2026-12-14T09:00','45',/Ровно.*30/],['2026-12-14T09:01','30',/Уточните/],['2026-12-14T08:59','60',/Уточните/],['2026-12-14T09:01','29',/Можно предложить/],['2026-12-14T09:01','31',/Нельзя обещать/],['2026-02-30T09:00','0',/Укажите дату/],['2026-12-14T08:59','-1',/целое число/],['2026-12-14T08:59','1.5',/целое число/]];
for(const [p,t,r] of cases){const x=run(p,t);a.match(x.innerHTML+x.textContent,r)}
state.passport.source='';a.equal(vm.runInContext('caseQuestion({},state)',ctx).includes('источник'),true);
state.passport.source='demo';state.passport.effective='2026-12-14T09:01';
const stale=run('2026-12-14T09:00','45');
a.match(stale.body.innerHTML,/Дата или часовой пояс отличаются/);
a.equal(stale.innerHTML,'');
console.log('11 cancellation checks passed (real JS functions in Node VM, DOM stub; no browser or storage effects checked)')