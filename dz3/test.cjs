const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const grid=()=>({rows:[],appendRow(r){this.rows.push(r);},getLastRow(){return this.rows.length;},setFrozenRows(){},getRange(row,col,n,len){const rows=this.rows;return {getValues(){return [rows[row-1].slice(col-1,col-1+len)];},createTextFinder(value){return {matchEntireCell(){return this;},findNext(){const i=rows.findIndex((r,k)=>k>=row-1&&r[col-1]===value);return i<0?null:{getRow:()=>i+1};}};}};}});
const tables={},props={};
const book={getId:()=> 'study',getSheetByName:n=>tables[n],insertSheet:n=>(tables[n]=grid())};
const c={SpreadsheetApp:{getActiveSpreadsheet:()=>book,openById:()=>book,flush(){}},PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k],setProperty:(k,v)=>props[k]=v})},LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},console};
vm.createContext(c);
vm.runInContext(readFileSync('Code.gs','utf8'),c);
c.setup_();
const queue=tables['Очередь ДЗ3'].rows, log=tables['Журнал ДЗ3'].rows;
const q={code:'QA',c:'L',mode:'auto',fail:false};
assert.equal(c.saveQueue({...q,c:'__proto__'}).ok,false);
assert.equal(c.saveQueue({...q,code:'P1',mode:'auto'}).ok,false);
assert.equal(c.saveQueue({...q,code:'P1',mode:'manual',fields:['malformed','500 USD','300 USD']}).ok,false);
const orders=[['Lmanual','Kauto'],['Lauto','Kmanual'],['Kmanual','Lauto'],['Kauto','Lmanual'],['Lmanual','Kauto']];
orders.forEach((order,i)=>order.forEach(x=>assert.equal(c.isAssigned_('P'+(i+1),x[0],x.slice(1)),true)));
assert.equal(queue.length,1);

const script=readFileSync('Index.html','utf8').split('<script>')[1].split('</script>')[0];
new vm.Script(script);
assert.equal(c.saveQueue({...q,fail:true}).ok,false);
assert.equal(queue.length,1);
const a=c.saveQueue(q),b=c.saveQueue(q);
assert.equal(a.outcome,'created');
assert.equal(b.outcome,'reused');
assert.equal(a.row,b.row);
assert.equal(queue.length,2);
assert.equal(c.saveQueue({code:'P1',c:'L',mode:'manual',fail:false,fields:['FAQ: лимиты вывода',' 500   USD ','300 USD']}).ok,true);
assert.equal(c.saveQueue({code:'P1',c:'K',mode:'auto',fail:false}).ok,true);
assert.equal(queue.length,4);
assert.equal(log.length,6);
console.log('PASS: JS parses; server mock: input checks, all ten assignments, failure without write, successful retry and duplicate check, manual input normalization, both study modes, logged outcomes.');


const badLabels=c.saveQueue({code:'P1',c:'L',mode:'manual',fail:false,fields:['Подсказка: FAQ: лимиты вывода','500 USD','Стало: 300 USD']});
assert.equal(badLabels.ok,false);
assert.deepEqual(Array.from(badLabels.invalidFields),[0,2]);
console.log('PASS: names fields with copied labels; does not create a row');
