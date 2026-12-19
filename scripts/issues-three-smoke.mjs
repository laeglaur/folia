import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
const browser = await chromium.launch();
const page = await browser.newPage();
const md = '| 位置 | 是否执行 | 是否被对应计时覆盖 |\n|---|---|---|\n| begin_forward() 中的 metadata 准备 | 执行，但在采样循环之前 | 不在 core 计时内 |\n| wrapper.forward() 中、core timer 外的处理 | 每轮可能执行 | 不在 core 的窄计时边界内 |\n| core 调用及其内部处理 | 执行 | GPU 计时覆盖；Host 需另外测量 |';
try {
 await page.goto(process.env.APP_URL ?? 'http://127.0.0.1:5173');
 await page.locator('.composer').last().click();
 await page.evaluate(() => {
  const pin = document.querySelector('.sidebar-pin-card > div');
  window.pinOriginalNode = pin.firstChild;
  window.pinMutations = 0;
  new MutationObserver(records => window.pinMutations += records.length).observe(pin,{childList:true,subtree:true,characterData:true});
 });
 await page.keyboard.type('Typing should not repaint pinned content');
 await page.waitForTimeout(300);
 const pin = await page.evaluate(() => ({mutations:window.pinMutations,stable:window.pinOriginalNode === document.querySelector('.sidebar-pin-card > div').firstChild}));
 console.log('Pinned typing',pin);
 assert.equal(pin.mutations,0); assert.equal(pin.stable,true);
 for (const rich of [false,true]) {
  await page.evaluate(({md,rich})=>{
   const e=window.__notebookActiveMathEditor;e.commands.setContent('<p></p>');e.commands.focus();
   const data=new DataTransfer();data.setData('text/plain',md);
   if(rich)data.setData('text/html','<pre><code>'+md+'</code></pre>');
   e.view.dom.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  },{md,rich});
  assert.equal(await page.locator('.composer table tr').count(),4);
  assert.equal(await page.locator('.composer table th').count(),3);
 }
 await page.evaluate(md=>{
  const e=window.__notebookActiveMathEditor;e.commands.setContent('<pre><code></code></pre>');e.commands.setTextSelection(1);e.commands.focus();
  const data=new DataTransfer();data.setData('text/plain',md);e.view.dom.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
 },md);
 assert.equal(await page.locator('.composer table').count(),0);
 assert.equal(await page.evaluate(()=>window.__notebookActiveMathEditor.state.doc.firstChild.textContent),md);
 await page.evaluate(() => {
  document.querySelectorAll('[data-content-theme]').forEach(el => el.setAttribute('data-content-theme','typora-gruvbox-dark'));
  window.__notebookActiveMathEditor.commands.setContent('<table><tr><th>位置</th><th>Result</th></tr><tr><td>第二行</td><td>ok</td></tr></table>');
 });
 const borders = await page.locator('.composer th, .composer td').evaluateAll(cells => cells.map(cell => {
  const css = getComputedStyle(cell); return {width:css.borderBottomWidth,style:css.borderBottomStyle,color:css.borderBottomColor};
 }));
 assert.ok(borders.length === 4 && borders.every(border => parseFloat(border.width) >= 1 && border.style === 'solid' && border.color !== 'rgba(0, 0, 0, 0)'));
 // Editing the actual pinned block must still refresh its preview.
 const firstBlock = page.locator('.block-content[contenteditable=true]').first();
 await firstBlock.fill('Pinned update remains live');
 await page.locator('.sidebar-pin-card').filter({hasText:'Pinned update remains live'}).waitFor();
 console.log('PASS pinned DOM stability; plain and HTML-wrapped Markdown tables; literal paste within code');
} finally { await browser.close(); }
