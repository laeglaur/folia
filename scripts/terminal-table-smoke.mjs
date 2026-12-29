import { checkFlattenedTable } from './issue-six-fixture.mjs';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
const sample = "框架             模型                 并行配置                结果\n  ━━━━━━━━━━━━━━━  ━━━━━━━━━━━━━━━━━━━  ━━━━━━━━━━━━━━━━━━━━━━  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n   vLLM 0.27        DeepSeek-V4-Flash    TP2 × DP2 + EP4         ✅ HTTP、SSE、请求时钟\n  ───────────────  ───────────────────  ──────────────────────  ───────────────────────────────────────\n   vLLM 0.27        Qwen3-30B-A3B        TP2 × DP2 + EP4         ✅ 分块 prefill、混合 batch、请求时钟\n  ───────────────  ───────────────────  ──────────────────────  ───────────────────────────────────────\n   SGLang 0.5.21    Qwen3-0.6B           TP2 + attn DP2          ✅ 分批及 graph\n  ───────────────  ───────────────────  ──────────────────────  ───────────────────────────────────────\n   SGLang 0.5.21    Qwen3-30B-A3B        TP4 + attn DP2 + EP4    ✅ 分批及 graph\ncodex terminal的这种输出 还是没有转换成表格";
const browser = await chromium.launch();
try {
 const page = await browser.newPage();
 page.setDefaultTimeout(12000);
 await page.goto(process.env.APP_URL ?? 'http://127.0.0.1:5173');
 await page.locator('label.view-toggle', {hasText:'Toolbar'}).locator('input').evaluate(input => { if (!input.checked) input.click(); });
 const composer = page.locator('.composer').last();
 await composer.click();
 await checkFlattenedTable(page, process.platform === 'darwin' ? 'Meta' : 'Control');
 const check = async () => {
   assert.equal(await composer.locator('tr').count(),5);
   assert.deepEqual(await composer.locator('th').allTextContents(),['框架','模型','并行配置','结果']);
   assert.deepEqual(await composer.locator('tr').last().locator('td').allTextContents(),['SGLang 0.5.21','Qwen3-30B-A3B','TP4 + attn DP2 + EP4','✅ 分批及 graph']);
   assert.match(await composer.innerText(),/codex terminal的这种输出/);
 };
 for(const format of ['plain','html','rtf','compressed','blank','ansi']){
   await page.evaluate(({sample,format})=>{
     const e=window.__notebookActiveMathEditor;
     e.commands.setContent('<p></p>');e.commands.setTextSelection(1);
     if(format==='compressed') sample=sample.replace(/ +/g,' ');
     if(format==='blank') sample=sample.replace(/\n/g,'\n\n');
     if(format==='ansi') sample='\x1b[1m'+sample+'\x1b[0m';
     const c=new DataTransfer();
     if(format!=='html') c.setData('text/plain',sample);
     if(format==='rtf') c.setData('text/rtf','{rtf}');
     if(format==='html') c.setData('text/html','<pre>'+sample.replace(/ /g,'&nbsp;').replaceAll('\n','<br>')+'</pre>');
     e.view.dom.dispatchEvent(new ClipboardEvent('paste',{clipboardData:c,bubbles:true,cancelable:true}));
   },{sample,format});
   await check();
 }
 for (const code of [false,true]) {
   await page.evaluate(({sample,code})=>{
     const e=window.__notebookActiveMathEditor;
     const content=code?[{type:'codeBlock',content:[{type:'text',text:sample}]}]:sample.split('\n').map(text=>({type:'paragraph',content:[{type:'text',text}]}));
     e.commands.setContent({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'before'}]},...content,{type:'paragraph',content:[{type:'text',text:'after'}]}]});
     e.chain().focus().setTextSelection({from:9,to:e.state.doc.content.size-8}).run();
   },{sample,code});
   await page.waitForTimeout(150);
   if (code) await composer.locator('p,pre').nth(1).click({button:'right'});
   else await composer.dispatchEvent('mouseup');
   await page.getByRole('button',{name:'转为表格',exact:true}).click();
   await check();
   assert.match(await composer.innerText(),/before[\s\S]*after/);
   await page.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z');
   assert.equal(await composer.locator('table').count(),0);
   assert.match(await composer.innerText(),/━━/);
 }
 await page.evaluate(sample=>{
   const e=window.__notebookActiveMathEditor;
   e.commands.setContent({type:'doc',content:[{type:'terminalSnippet',attrs:{fragment:{version:1,html:'',plainText:sample}}}]});
 },sample);
 await composer.locator('.terminal-snippet').getByRole('button',{name:'转为表格'}).click();
 await check();
 console.log('PASS issue 5 clipboard, toolbar and undo');
}finally{await browser.close()}
