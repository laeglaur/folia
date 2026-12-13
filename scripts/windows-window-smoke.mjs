import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
let browser;
for (let attempt = 0; attempt < 30; attempt++) {
  try { browser = await chromium.connectOverCDP('http://localhost:9222'); break; } catch { await new Promise(r => setTimeout(r,1000)); }
}
if (!browser) throw Error('WebView2 debugging endpoint never became available');
try {
  const context = browser.contexts()[0];
  const page = context.pages()[0];
  page.setDefaultTimeout(20000);
  // Match the test-only main WebView environment when the UI creates child windows.
  await page.evaluate(() => {
    const original = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = (command, args, options) => {
      if (command === 'plugin:webview|create_webview_window') {
        args.options.additionalBrowserArgs = '--remote-debugging-port=9222';
      }
      return original(command, args, options);
    };
  });
  page.on('console', message => console.log('App:', message.text()));
  page.on('pageerror', error => console.log('App error:', error.message));
  await page.locator('.composer-card [contenteditable=true]').waitFor();
  await page.keyboard.press('Control+n');
  await page.getByLabel('Page title', {exact:true}).fill('Windows window test');
  const composer = page.locator('.composer-card [contenteditable=true]').first();
  await composer.fill('Portable window content');
  await composer.press('Shift+Enter');
  const pin = page.getByRole('button', {name:'Pin block',exact:true}).last();
  await pin.click();
  // Pin persistence and the sidebar query are asynchronous on the desktop app.
  // Wait for the card to be rendered before asking the app to create its window.
  const sidebarCard = page.locator('.sidebar-pin-card').last();
  await sidebarCard.waitFor({ state: 'visible', timeout: 20000 });
  await sidebarCard.click();
  async function findWindow(param) {
    for(let n=0;n<40;n++) {
      const found = browser.contexts().flatMap(c => c.pages()).find(p => new URL(p.url()).searchParams.has(param));
      if(found) return found;
      await new Promise(r=>setTimeout(r,500));
    }
    throw Error(`Missing ${param} window. URLs: ${browser.contexts().flatMap(c => c.pages()).map(p => p.url()).join(", ")}. Main UI: ${await page.locator('body').innerText()}`);
  }
  const card = await findWindow('card');
  await card.getByText('Portable window content',{exact:true}).first().waitFor();
  const expandedHeight = await card.evaluate(() => window.innerHeight);
  await card.getByLabel('Pinned card controls').dblclick({position:{x:180,y:12}});
  await card.waitForFunction(height => window.innerHeight < height && document.querySelector('.card-window-page.is-collapsed'), expandedHeight);
  assert.ok(await card.evaluate(() => Math.abs(window.innerHeight - document.querySelector('.card-window-page').getBoundingClientRect().height) < 3), 'Collapsed native window must fit the card');
  await card.getByLabel('Pinned card controls').dblclick({position:{x:180,y:12}});
  await card.waitForFunction(height => Math.abs(window.innerHeight - height) < 3, expandedHeight);
  await page.locator('.page-node-content').filter({hasText:'Windows window test'}).first().click({button:'right'});
  await page.getByRole('menuitem',{name:'Open in Window',exact:true}).click();
  const single = await findWindow('page');
  await single.getByLabel('Page title',{exact:true}).waitFor();
  assert.equal(await single.getByLabel('Page title',{exact:true}).inputValue(),'Windows window test');
  await single.getByText('Portable window content',{exact:true}).first().waitFor();
  await page.bringToFront();
  await composer.click();
  const codeText = 'const value = 42;\n  console.log(value);';
  await page.evaluate(text => {
    const editor = window.__notebookActiveMathEditor;
    editor.commands.setContent({ type: 'doc', content: [{ type: 'codeBlock', content: [{type:'text',text}] }] });
    editor.commands.setTextSelection({from:1,to:editor.state.doc.firstChild.nodeSize-1});
    editor.commands.focus();
  }, codeText);
  await page.keyboard.press('Control+c');
  await page.waitForFunction(async text => await navigator.clipboard.readText() === text, codeText);
  await page.evaluate(() => {
    const editor = window.__notebookActiveMathEditor;
    editor.commands.setContent('<pre><code></code></pre>');
    editor.commands.setTextSelection(1);
    editor.commands.focus();
  });
  await page.keyboard.press('Control+v');
  await page.waitForFunction(text => window.__notebookActiveMathEditor.state.doc.textContent === text, codeText);
  console.log('Windows pinned collapse/expand, page windows, and native code clipboard: PASS');
} finally {await browser.close();}
