(function(root){
'use strict';
const instant=x=>{
 if(typeof x!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/.test(x)||x.endsWith('-00:00'))return NaN;
 const [y,m,d]=x.slice(0,10).split('-').map(Number);
 const calendar=new Date(0);calendar.setUTCFullYear(y,m,0);
 if(m<1||m>12||d<1||d>calendar.getUTCDate()||Number(x.slice(11,13))>23)return NaN;
 return Date.parse(x);
};
const nowValue=x=>typeof x==='number'?x:instant(x);
function normalized(page){
 if(!page||!['title','text','version','sourceUrl'].every(k=>typeof page[k]==='string'&&page[k].trim()))return null;
 const limits={title:120,text:16000,version:80,sourceUrl:2048,scope:240,effectiveFrom:50};
 for(const [k,n] of Object.entries(limits))if(page[k]!=null&&(typeof page[k]!=='string'||page[k].length>n))return null;
 let url;try{url=new URL(page.sourceUrl);}catch{return null;}
 if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)return null;
 const version=page.version.trim(), effectiveFrom=(page.effectiveFrom??'').trim(), scope=(page.scope??'').trim();
 if(effectiveFrom&&!Number.isFinite(instant(effectiveFrom)))return null;
 return {key:JSON.stringify([url.href,version]),title:page.title,text:page.text,version,sourceUrl:url.href,effectiveFrom,scope,status:'pending'};
}
function preview(state,page){
 const candidate=normalized(page);
 if(!candidate)return {status:'conflict',key:null,state,reason:'invalid'};
 const original=state.find(r=>r.key===candidate.key);
 if(!original)return {status:'new',key:candidate.key,state};
 const equal=['title','text','effectiveFrom','scope'].every(k=>(original[k]??'')===candidate[k]);
 return {status:equal?'duplicate':'conflict',key:candidate.key,state,reason:equal?undefined:'same-version-changed'};
}
function apply(state,page){
 const result=preview(state,page);
 return result.status==='new'?{...result,state:[...state,normalized(page)]}:result;
}
function activate(state,key,now=Date.now()){
 const candidate=state.find(r=>r.key===key), at=nowValue(now), start=instant(candidate?.effectiveFrom);
 const clarify=reason=>({status:'clarify',state,reason});
 if(!candidate||candidate.status!=='pending'||!Number.isFinite(start)||!Number.isFinite(at)||start>at)return clarify('unconfirmed-date-or-status');
 const same=state.filter(r=>r.sourceUrl===candidate.sourceUrl&&r.status==='active');
 if(same.length>1||same.some(r=>!Number.isFinite(instant(r.effectiveFrom))||instant(r.effectiveFrom)>=start))return clarify('version-order');
 return {status:'activated',state:state.map(r=>r.key===key?{...r,status:'active'}:
  r.sourceUrl===candidate.sourceUrl&&r.status==='active'?{...r,status:'archived',effectiveTo:candidate.effectiveFrom}:r)};
}
function resolve(state,url,at){
 const t=nowValue(at),clarify={status:'clarify',page:null};
 if(!Number.isFinite(t))return clarify;
 const same=state.filter(r=>r.sourceUrl===url);
 const matches=same.filter(r=>(r.status==='active'||r.status==='archived')&&instant(r.effectiveFrom)<=t&&
    (!r.effectiveTo||instant(r.effectiveTo)>t));
 if(matches.length!==1)return clarify;
 // Unapproved candidates can block certainty, but never replace approved text.
 if(same.some(r=>r.status==='pending'&&(!r.effectiveFrom||(instant(r.effectiveFrom)<=t&&instant(r.effectiveFrom)>=instant(matches[0].effectiveFrom)))))return clarify;
 return {status:'active',page:{...matches[0]}};
}
const api={preview,apply,activate,resolve};
if(typeof module==='object'&&module.exports)module.exports=api;else root.RuleShiftKB=api;
})(globalThis);
