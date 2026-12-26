import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
const browser = await chromium.launch();
try {
 const page = await browser.newPage({viewport:{width:1440,height:950}});
 page.on('pageerror', err=>console.error(err));
 await page.goto(process.env.APP_URL ?? 'http://127.0.0.1:5173');
 await page.locator('.composer').last().click();
 const reset = html=>page.evaluate(html=>{
   const e=window.__notebookActiveMathEditor;
   e.commands.setContent(html);e.commands.focus('end');
 },html);
 const read = ()=>page.evaluate(()=>window.__notebookActiveMathEditor.getHTML());
 const paste = text=>page.evaluate(text=>{
   const data=new DataTransfer();data.setData('text/plain',text);
   window.__notebookActiveMathEditor.view.dom.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
 },text);
 await page.keyboard.type('[] test');
 await page.keyboard.press('Enter');
 await page.keyboard.type('- bullet wide text here');
 assert.match(await read(), /<ul class="md-list"><li class="md-list-item/);
 assert.ok(await page.locator('.composer li').last().evaluate(li=>li.querySelector('p').offsetWidth>200));
 await reset('<p></p>');
 await paste(String.raw`A \(i\)

\[
C_n=\max_{1\le k\le n}
\]`);
 assert.match(await read(),/data-type="inline-math"/);
 assert.match(await read(),/data-type="block-math"/);
 await reset('<ul><li><p>here</p></li></ul>');
 await page.evaluate(()=>window.__notebookActiveMathEditor.commands.setTextSelection(7));
 await paste('|A|B|\n|---|---|\n|a|b|');
 assert.equal(await page.locator('.composer li table tr').count(),2,await read());
 await page.locator('.composer td').first().click();
 for(const [key,count] of [['ArrowDown',3],['ArrowUp',4],['Backspace',3]]){
   await page.keyboard.press('Control+Alt+'+key);
   assert.equal(await page.locator('.composer tr').count(),count,key);
 }
 await reset('<p></p>');
 await paste('  文件    性质\n  ━━━━━  ━━━━━\n   a.py    采集入口\n  ─────  ─────\n   b.py    工具');
 assert.equal(await page.locator('.composer tr').count(),3);
 await reset('<p>---</p>');
 await page.keyboard.press('Enter');
 assert.match(await read(),/<hr/);
 await reset('<p>alpha</p><p>beta</p><p></p><p>gamma</p>');
 const copied=await page.evaluate(()=>{
   const e=window.__notebookActiveMathEditor;
   e.commands.selectAll();
   const data=new DataTransfer();
   e.view.dom.dispatchEvent(new ClipboardEvent('copy',{clipboardData:data,bubbles:true,cancelable:true}));
   e.commands.setContent('<p></p>');e.commands.setTextSelection(1);
   e.view.dom.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
   return [data.getData('text/plain'),e.state.doc.childCount];
 });
 assert.deepEqual(copied,['alpha\nbeta\n\ngamma',4]);
 await reset('<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><label><input type="checkbox"></label><div><p>文字 test</p><ul><li><p>child</p></li></ul></div></li></ul><ul><li><p>bullet</p><ul><li><p>child</p></li></ul></li></ul>');
 await page.getByLabel('Open Desk controls').hover();
 await page.getByRole('button',{name:'外观调整',exact:true}).click();
 const select=page.locator('.content-theme-select').first();
 const themes=await select.locator('option').evaluateAll(nodes=>nodes.map(n=>n.value));
 const failures=[];
 for(const theme of themes){
   await select.selectOption(theme);
   await page.waitForFunction(t=>document.documentElement.dataset.contentTheme===t,theme);
   const deltas=await page.locator('.composer li:has(ul)').evaluateAll(items=>items.map(li=>{
     const p=li.querySelector('p'),box=li.querySelector('input');
     const mid=p.getBoundingClientRect().top+p.getBoundingClientRect().height/2;
     const fold=li.getBoundingClientRect().top+parseFloat(getComputedStyle(li,'::before').top);
     return [Math.round(fold-mid),box?Math.round(box.getBoundingClientRect().top+box.getBoundingClientRect().height/2-mid):0];
   }));
   if(deltas.length!==2 || deltas.flat().some(x=>!Number.isFinite(x)||Math.abs(x)>2)) failures.push([theme,...deltas]);
 }
 console.log(themes.length,JSON.stringify(failures));
 await page.locator('.shell-theme-select').first().selectOption('typora-tilted');
 await select.selectOption('typora-gruvbox-dark');
 await page.getByLabel("关闭外观调整").click();
 await page.mouse.click(680,350);
 await page.waitForTimeout(350);
 await page.screenshot({path:'/tmp/f4paper.png'});
 assert.equal(failures.length,0);
} finally {await browser.close()}
