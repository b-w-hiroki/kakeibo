const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true, ...(process.env.CSV_QA_CHROME ? {channel:"chrome"} : {})});
 try {
  for(const width of [390,320]){
   const context=await browser.newContext({viewport:{width,height:844}});
   await context.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:4394/')||r.request().url().startsWith('https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/')?r.continue():r.abort());
   const page=await context.newPage();await page.goto('http://127.0.0.1:4394/');
   const csv=amount=>Buffer.from('日付,内容,金額（円）,大項目,ID\n2026/11/09,合成テスト,'+amount+',食費,qa-1\n');
   async function upload(name,amount,accept){let text='';const dialog=page.waitForEvent('dialog');const upload=page.locator('#csvfile').setInputFiles({name,mimeType:'text/csv',buffer:csv(amount)});const d=await dialog;text=d.message();await (accept?d.accept():d.dismiss());await upload;return text;}
   let text=await upload('test.csv',-500,false);assert.match(text,/取引 1件/);assert.match(text,/支出 500円/);
   await page.waitForFunction(()=>JSON.parse(localStorage.getItem('kakeibo_csv')||'{}')['test.csv']===undefined);
   await upload('test.csv',-500,true);
   await page.waitForFunction(()=>JSON.parse(localStorage.getItem('kakeibo_csv')||'{}')['test.csv']?.[0]?.amt===-500);
   const saved=await page.evaluate(()=>localStorage.getItem('kakeibo_csv'));
   text=await upload('test.csv',-900,false);assert.match(text,/既存 1件を置き換え/);
   assert.equal(await page.evaluate(()=>localStorage.getItem('kakeibo_csv')),saved);
   text=await upload('other.csv',-500,false);assert.match(text,/重複の可能性：1件/);
   assert.equal(await page.evaluate(()=>localStorage.getItem('kakeibo_csv')),saved);
   const officialHead='投資信託（円）,債券（円）,日付,合計（円）,預金・現金・暗号資産（円）\n';
   const asset=(rows)=>Buffer.from(officialHead+rows);
   async function assetUpload(selector,body,accept){
    const event=page.waitForEvent('dialog');
    const pending=page.locator(selector).setInputFiles({name:'assets.csv',mimeType:'text/csv',buffer:asset(body)});
    const d=await event;const text=d.message();await (accept?d.accept():d.dismiss());await pending;return text;
   }
   const state=()=>page.evaluate(()=>localStorage.getItem('kakeibo_ah'));
   text=await assetUpload('#assethistfile','10,2,2026/10/30,100,88\n',false);assert.match(text,/新規 1ヶ月 \/ 更新 0ヶ月 \/ 維持 0ヶ月/);
   assert.equal(await state(),null);
   await assetUpload('#csvfile','10,2,2026/10/30,100,88\n',true);
   await page.waitForFunction(()=>JSON.parse(localStorage.getItem('kakeibo_ah'))?.[0]?.total===100);
   text=await assetUpload('#assethistfile','20,3,2026/11/01,200,177\n40,5,2026/11/30,300,255\n',true);
   assert.match(text,/最も新しい日付/);
   await page.waitForFunction(()=>JSON.parse(localStorage.getItem('kakeibo_ah'))?.[1]?.total===300);
   const oldAssets=await state();
   const stored=JSON.parse(oldAssets);assert.deepEqual(stored.map(x=>[x.month,x.total,x.funds,x.other]),[['2026/10',100,10,2],['2026/11',300,40,5]]);
   text=await assetUpload('#assethistfile','20,3,2026/11/30,240,217\n',false);assert.match(text,/新規 0ヶ月 \/ 更新 1ヶ月 \/ 維持 1ヶ月/);
   assert.equal(await state(),oldAssets);
   await page.locator('#assethistfile').setInputFiles({name:'old.csv',mimeType:'text/csv',buffer:asset('20,3,2026/11/02,200,177\n')});
   await page.waitForFunction(()=>document.body.textContent.includes('反映する変更はありません'));
   assert.equal(await state(),oldAssets);
   await page.evaluate(()=>{window.originalSet=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='kakeibo_ah')throw Error('synthetic quota');return window.originalSet.call(this,k,v);};});
   await assetUpload('#assethistfile','40,5,2026/11/30,400,355\n',true);
   assert.equal(await state(),oldAssets);
   assert.equal(await page.evaluate(()=>assetHistory[1].total),300);
   await page.evaluate(()=>{Storage.prototype.setItem=window.originalSet;});
   await page.locator('#assethistfile').setInputFiles({name:'broken.csv',mimeType:'text/csv',buffer:asset('40,5,2026/11/30,invalid,255\n')});
   await page.waitForFunction(()=>document.body.textContent.includes('金額が不正'));
   assert.equal(await state(),oldAssets);
   assert.equal(await page.evaluate(()=>localStorage.getItem('kakeibo_csv')),saved);
   await page.reload();
   assert.equal(await state(),oldAssets);
   const stale=await context.newPage();
   await stale.goto('http://127.0.0.1:4394/');
   await stale.evaluate(()=>switchTab('manual'));
   await assetUpload('#assethistfile','35,2,2026/12/19,350,313\n',true);
   await page.waitForFunction(()=>JSON.parse(localStorage.getItem('kakeibo_ah'))?.[2]?.month==='2026/12');
   const three=await state();
   await stale.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.getAttribute('onclick')==="addRow('exp')").click());
   await stale.evaluate(()=>updManual('exp',manualExp.at(-1).id,'amt','140'));
   await stale.waitForFunction(()=>JSON.parse(localStorage.getItem('kakeibo_exp'))?.at(-1)?.amt===140);
   const expense=await stale.evaluate(()=>localStorage.getItem('kakeibo_exp'));
   assert.equal(await state(),three,'manual save in stale tab must not undo import');
   // A stale clear is refused, even while the old tab still shows the remove button.
   await stale.evaluate(()=>clearAssetHist());
   assert.equal(await state(),three);
   await stale.close();
   const short='日付,合計\n2026/12/19,200\n';
   await page.locator('#assethistfile').setInputFiles({name:'incomplete.csv',mimeType:'text/csv',buffer:Buffer.from(short)});
   await page.waitForFunction(()=>document.body.textContent.includes('保存済みの残高がある内訳列がありません'));
   assert.equal(await state(),three);
   text=await assetUpload('#assethistfile','34,2,2026/12/19,349,313\n',false);
   assert.match(text,/合計 350→349円/);
   assert.match(text,/投信 35→34円/);
   assert.equal(await state(),three);
   await page.reload();
   assert.equal(await state(),three);
   assert.equal(await page.evaluate(()=>localStorage.getItem('kakeibo_exp')),expense);
   if(width===390){
    page.once('dialog', d=>d.dismiss());
    await page.evaluate(()=>clearAssetHist());
    assert.equal(await state(),three);
    page.once('dialog', d=>d.accept());
    await page.evaluate(()=>clearAssetHist());
    assert.equal(await state(),'[]');
    assert.equal(await page.evaluate(()=>localStorage.getItem('kakeibo_exp')),expense);
    page.once('dialog', d=>d.accept());
    await page.evaluate(()=>loadSampleData());
    const sample=JSON.parse(await state());
    assert.equal(sample.length,14);
    page.once('dialog', d=>d.accept());
    await page.evaluate(history=>importBackup([new File([JSON.stringify({_app:'kakeibo',_version:1,store:{kakeibo_ah:history}})],'test-backup.json',{type:'application/json'})]),three);
    await page.waitForFunction(history=>localStorage.getItem('kakeibo_ah')===history,three);
    assert.equal(await page.evaluate(()=>localStorage.getItem('kakeibo_exp')),expense);

   }
   await page.screenshot({path:`asset-import-${width}.png`,fullPage:true});
   await context.close();
  }
  console.log('PASS: 390/320 CSV preview, cancel, accept, same-name cancel, duplicate cancel; asset month delta, reordered columns, preserve missing months, older/cancel/quota/malformed, reload, two tabs, missing columns, clear and sample');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
