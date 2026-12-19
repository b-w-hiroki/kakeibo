import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const html=readFileSync('index.html','utf8');
const section=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
const code=section('function splitCSVLine(', '\nfunction ')+section('function isAssetHistCSV(', '/* 既に取り込み済み')+section('const AH_COLS =','function loadAssetHistFile(');
const csv=(rows)=>'日付,合計,現金,株式,信用,投信,年金,ポイント,その他\n'+rows;
const row=(date,amt=10)=>[date,amt,0,0,0,0,0,0,0].join(',');
const original=[{month:'2025/01',date:'2025/01/25',total:3},{month:'2026/11',date:'2026/11/20',total:99}];
function setup({accept=true,fail=false,concurrent=false}={}){
 let prompt='',writes=0;const old=structuredClone(original);
 const store={kakeibo_ah:JSON.stringify(old),kakeibo_csv:'unrelated',kakeibo_assets:'manual'};
 const ctx={assetHistory:old,pendingBackupRecovery:false,confirm:t=>{prompt=t;if(concurrent)store.kakeibo_ah='[]';return accept;},showToast:()=>{},renderAssetHistSummary:()=>{},switchTab:()=>{},localStorage:{getItem:k=>store[k]??null,setItem(k,v){if(fail)throw Error('quota');store[k]=v;writes++;}}};
 const api=runInNewContext(code+';({applyAssetHistData,parseAssetHistCSV,isAssetHistCSV})',ctx);
 return {api,ctx,store,prompt:()=>prompt,writes:()=>writes};
}
test('preserves missing month; adds and updates other months using latest dated row',()=>{
 const t=setup();assert.equal(t.api.applyAssetHistData(csv([row('2026/11/30',200),row('2026/11/25',100),row('2026/12/02',210)].join('\n')),'sample.csv'),true);
 assert.match(t.prompt(),/新規 1ヶ月 \/ 更新 1ヶ月 \/ 維持 1ヶ月/);assert.match(t.prompt(),/最も新しい日付/);
 assert.deepEqual(JSON.parse(t.store.kakeibo_ah).map(x=>x.total),[3,200,210]);
 assert.equal(t.store.kakeibo_csv,'unrelated');assert.equal(t.store.kakeibo_assets,'manual');assert.equal(t.writes(),1);
});
test('older month snapshots and exact reruns do not write; same-day corrections do',()=>{
 const t=setup();assert.equal(t.api.applyAssetHistData(csv(row('2026/11/01'))),null);assert.equal(t.writes(),0);
 const update=csv(row('2026/11/20',12));assert.equal(t.api.applyAssetHistData(update),true);
 assert.equal(t.api.applyAssetHistData(update),null);assert.equal(t.writes(),1);
});
test('official reordered headers and optional categories: routes each balance by label',()=>{
 const t=setup(), data='投資信託（円）,債券（円）,日付,合計（円）,保険（円）,預金・現金・暗号資産（円）,株式(現物)（円）\n25,10,2026/11/30,200,5,50,110';
 assert.equal(t.api.isAssetHistCSV(data),true);
 const [a]=t.api.parseAssetHistCSV(data);assert.equal(a.funds,25);assert.equal(a.other,15);assert.equal(a.stocksM,0);assert.equal(a.stocks,110);assert.equal(a.cash,50);assert.equal(a.pension,0);
 assert.equal(t.api.isAssetHistCSV('日付,内容,金額（円）\n2026/11/01,合計,-10'),false);
});
test('cancel, quota and visible intervening writes preserve previous memory and storage',()=>{
 for(const options of [{accept:false},{fail:true},{concurrent:true}]){
   const t=setup(options), old=t.ctx.assetHistory, saved=t.store.kakeibo_ah;
   assert.equal(t.api.applyAssetHistData(csv(row('2026/11/30',12))),null);
   assert.equal(t.ctx.assetHistory,old);assert.equal(t.store.kakeibo_ah,options.concurrent?'[]':saved);assert.equal(t.writes(),0);
 }
 const t=setup();t.store.kakeibo_ah='[]';
 assert.equal(t.api.applyAssetHistData(csv(row('2026/11/30',12))),null);assert.equal(t.prompt(),'');assert.equal(t.writes(),0);
});
test('invalid dates, numbers, truncated rows and conflicting same dates reject without writes',()=>{
 for(const bad of [row('2026/02/30'),row('2026/13/01'),row('2026/12/01','12abc'),row('2026/12/01','9007199254740992'),'2026/11/01,10',row('2026/11/30',20),row('2026/12/01','"1,2"'),row('2026/12/01').slice(0,-1)+'"0']){
   const t=setup();assert.equal(t.api.applyAssetHistData(csv(row('2026/11/30')+'\n'+bad)),null);assert.equal(t.writes(),0);
 }
});
test('unknown headers and aliases duplicated are rejected; zero and quoted commas accepted',()=>{
 const t=setup();
 for(const header of ['日付,合計,謎の資産','日付,合計,資産総額','日付,合計,投信,投資信託']){
   assert.throws(()=>t.api.parseAssetHistCSV(header+'\n2026/11/01,10,2,2'),/列/);
 }
 assert.equal(t.api.parseAssetHistCSV(csv(row('2026/11/01',0)))[0].total,0);
 assert.equal(t.api.parseAssetHistCSV(csv(row('2026/11/01','"1,200"')))[0].total,1200);
});
