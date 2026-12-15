// Bound Google Apps Script. Run setup_ once from the editor of a new, separate spreadsheet.
const CASES=Object.freeze({
  L:'FAQ: лимиты вывода|500 USD|300 USD'.split('|'),
  K:'Скрипт поддержки: проверка KYC|48 часов|24 часа'.split('|')
});
const QUEUE=['ID','UTC','Документ','Было','Стало','Режим','Статус'];
const LOG=['Ключ события','UTC','ID','Итог'];
function setup_(){
  const s=SpreadsheetApp.getActiveSpreadsheet();
  if(!s) throw Error('Откройте Apps Script из новой таблицы.');
  [['Очередь ДЗ3',QUEUE],['Журнал ДЗ3',LOG]].forEach(([name,head])=>{
    const tab=s.getSheetByName(name)||s.insertSheet(name);
    if(tab.getLastRow()===0){tab.appendRow(head);tab.setFrozenRows(1);}
    if(JSON.stringify(tab.getRange(1,1,1,head.length).getValues()[0])!==JSON.stringify(head)) throw Error('Неожиданные колонки: '+name);
  });
  PropertiesService.getScriptProperties().setProperty('DZ3_SHEET_ID',s.getId());
}
function doGet(e){
  const link=e&&e.parameter?e.parameter.p:'';
  const page=HtmlService.createTemplateFromFile('Index');
  page.participant=/^(P[1-5]|T1)$/.test(link)?link:'';
  return page.evaluate().setTitle('RuleShift Lite | ДЗ №3');
}
function isAssigned_(code,c,mode){
  if(code==='QA') return mode==='auto';
  if(code==='T1') return (c==='L'&&mode==='manual')||(c==='K'&&mode==='auto');
  const n=Number(code.slice(1));
  // (mode order, case order): AB/LK, BA/LK, AB/KL, BA/KL, AB/LK.
  const manualFirst=[1,3,5].includes(n), limitFirst=[1,2,5].includes(n);
  return (mode==='manual')===(manualFirst===(limitFirst===(c==='L')));
}
function saveQueue(r){
  if(!r||typeof r.code!=='string'||! /^(QA|P[1-5]|T1)$/.test(r.code)||
    !['L','K'].includes(r.c)||!['auto','manual'].includes(r.mode)||
    typeof r.fail!=='boolean'||!isAssigned_(r.code,r.c,r.mode)||(r.fail&&r.code!=='QA'))
    return {ok:false,error:'Неизвестный сценарий. Проверьте код и порядок заданий.'};
  const fields=CASES[r.c], key=[r.code==='QA'?'DZ3':'DZ3V2',r.code,r.c,r.mode].join('-');
  if(r.mode==='manual'){
    const submitted=Array.isArray(r.fields)?r.fields:[];
    const normalize=v=>String(v).trim().replace(/\s+/g,' ').toLowerCase();
    const invalidFields=fields.map((expected,i)=>i).filter(i=>
      typeof submitted[i]!=='string'||submitted[i].length>150||normalize(submitted[i])!==normalize(fields[i]));
    if(invalidFields.length||submitted.length!==3)
      return {ok:false,key,invalidFields,error:'Карточка ещё не отправлена.'};
  }
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(5000)) return {ok:false,key,error:'Очередь занята. Повторите тот же запрос.'};
  let journal;
  try{
    const sheetId=PropertiesService.getScriptProperties().getProperty('DZ3_SHEET_ID');
    if(!sheetId) throw Error('Missing deployment setup');
    const s=SpreadsheetApp.openById(sheetId);
    const queue=s.getSheetByName('Очередь ДЗ3');
    journal=s.getSheetByName('Журнал ДЗ3');
    if(!queue||!journal) throw Error('Missing roster tabs');
    if(r.fail){log_(journal,key,'simulated_error');SpreadsheetApp.flush();return {ok:false,key,error:'Учебный сбой перед записью. Строка не создана. Повторите без имитации.'};}
    const found=find_(queue,key);
    if(found){log_(journal,key,'reused');SpreadsheetApp.flush();return {ok:true,key,outcome:'reused',row:found};}
    queue.appendRow([key,new Date().toISOString(),...fields,r.mode,'К исправлению']);
    SpreadsheetApp.flush();
    const row=queue.getLastRow();
    log_(journal,key,'created');
    SpreadsheetApp.flush();
    return {ok:true,key,outcome:'created',row};
  }catch(e){
    console.error(String(e));
    return {ok:false,key,error:'Не удалось подтвердить запись. Повторите тот же запрос: если строка уже есть, система вернёт её без дубля.'};
  }finally{lock.releaseLock();}
}
function find_(sheet,value){
  const n=sheet.getLastRow();
  if(n<2)return 0;
  const found=sheet.getRange(2,1,n-1,1).createTextFinder(value).matchEntireCell(true).findNext();
  return found?found.getRow():0;
}
function log_(sheet,key,outcome){
  const event=key+':'+outcome;
  if(!find_(sheet,event))sheet.appendRow([event,new Date().toISOString(),key,outcome]);
}
