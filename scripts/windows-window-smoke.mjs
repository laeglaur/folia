import { checkFlattenedTable } from './issue-six-fixture.mjs';
import { execFileSync } from 'node:child_process';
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
  const sidebarCard = page.locator('.sidebar-pin-card').filter({hasText:'Portable window content'}).first();
  await sidebarCard.waitFor({ state: 'visible', timeout: 20000 });
  await page.bringToFront();
  await composer.click();
  const codeText = 'const value = 42;\n  console.log(value);';
  await page.evaluate(text => {
    const editor = window.__notebookActiveMathEditor;
    editor.commands.setContent({ type: 'doc', content: [{ type: 'codeBlock', content: [{type:'text',text}] }] });
    editor.commands.setTextSelection({from:1,to:editor.state.doc.firstChild.nodeSize-1});
    editor.commands.focus();
  }, codeText);
  await page.waitForFunction(() => !window.getSelection().isCollapsed);
  await page.keyboard.press('Control+c');
  // Read the real Windows clipboard without triggering WebView2's permission dialog.
  let copied;
  for (let attempt = 0; attempt < 8; attempt++) {
    await page.waitForTimeout(250);
    copied = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command',
      '[Console]::Write((Get-Clipboard -Raw))'], { encoding: 'utf8', windowsHide: true }).replace(/\r\n/g, '\n');
    if (copied === codeText) break;
  }
  assert.equal(copied, codeText, 'Windows clipboard should hold the exact code text');
  await page.evaluate(() => {
    const editor = window.__notebookActiveMathEditor;
    editor.commands.setContent('<pre><code></code></pre>');
    editor.commands.setTextSelection(1);
    editor.commands.focus();
  });
  await page.waitForTimeout(150);
  await page.evaluate(() => {
    window.pasteSeen = false;
    document.addEventListener('paste', event => {
      window.pasteSeen = true;
      console.log('Native paste formats', JSON.stringify(Array.from(event.clipboardData.types)));
    }, {capture:true, once:true});
  });
  await page.keyboard.press('Control+v');
  await page.waitForTimeout(500);
  if (!await page.evaluate(() => window.pasteSeen)) {
    // Some WebView2 hosts do not translate CDP keystrokes into menu commands.
    const session = await context.newCDPSession(page);
    await session.send('Input.dispatchKeyEvent', { type:'rawKeyDown', key:'v', code:'KeyV', windowsVirtualKeyCode:86, modifiers:2, commands:['Paste'] });
    await session.send('Input.dispatchKeyEvent', { type:'keyUp', key:'v', code:'KeyV', windowsVirtualKeyCode:86 });
    await session.detach();
  }
  await page.waitForTimeout(500);
  console.log('Paste result', await page.evaluate(() => JSON.stringify(window.__notebookActiveMathEditor.getHTML())));
  assert.ok(await page.evaluate(() => window.pasteSeen), 'WebView2 must dispatch a native paste');
  await page.waitForFunction(text => window.__notebookActiveMathEditor.state.doc.textContent === text, codeText);
  await page.evaluate(() => window.__notebookActiveMathEditor.commands.setContent('<p></p>'));
  await checkFlattenedTable(page, 'Control');
  await sidebarCard.click();
  await page.waitForTimeout(1500);
  console.log('Native windows', await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:window|get_all_windows')));

  async function checkWindow(kind) {
    for (let n = 0; n < 90; n++) {
      const result = await page.evaluate(k => localStorage.getItem('smoke-' + k), kind);
      if (result && result !== 'started') {
        assert.equal(result, 'pass', kind + ': ' + result);
        return;
      }
      await page.waitForTimeout(500);
    }
    throw Error('No result from ' + kind + ': ' + await page.locator('body').innerText());
  }
  await checkWindow('card');
  await page.locator('.page-node-content').filter({hasText:'Windows window test'}).first().click({button:'right'});
  await page.getByRole('menuitem',{name:'Open in Window',exact:true}).click();
  await checkWindow('page');
  console.log('Windows pinned collapse/expand, page windows, and native code clipboard: PASS');
} finally {await browser.close();}
