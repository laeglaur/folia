import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
const browser = await chromium.launch({headless:true});
const context = await browser.newContext({permissions:['clipboard-read','clipboard-write']});
await context.addInitScript(() => Object.defineProperty(navigator, 'platform', {get: () => 'Win32'}));
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const url = process.env.APP_URL ?? 'http://127.0.0.1:5173';
try {
  await page.goto(`${url}/scripts/terminal-paste-fixture.html`);
  await page.waitForFunction(() => document.querySelector('#results')?.textContent.includes('oversized fragment rejected'));
  assert.doesNotMatch(await page.locator('#results').innerText(), /FAIL|ERROR /);
  const html = '<html><body><pre style="background-color:#102030;font-family:Consolas"><span style="color:#ff503c;font-weight:bold">ERROR</span>  aligned\n中文😀\n\nlast line</pre></body></html>';
  const text = 'ERROR  aligned\n中文😀\n\nlast line';
  await page.evaluate(async ({html,text}) => {
    window.isTauri = true;
    window.__TAURI_INTERNALS__ = {invoke: async command => {
      if (command !== 'read_terminal_clipboard') throw Error(command);
      window.nativeClipboardCalls = (window.nativeClipboardCalls ?? 0) + 1;
      await new Promise(resolve => setTimeout(resolve, 40));
      return {html,text};
    }};
    window.terminalTestEditor.commands.clearContent();
    await Promise.all([window.terminalTestPaste(window.terminalTestEditor), window.terminalTestPaste(window.terminalTestEditor)]);
  }, {html,text});
  assert.equal(await page.evaluate(() => window.nativeClipboardCalls), 1, 'Repeated shortcut must not duplicate a pending paste');
  assert.equal(await page.locator('.terminal-snippet').count(), 1);
  assert.equal(await page.evaluate(() => window.terminalTestEditor.getJSON().content.find(node => node.type === "terminalSnippet").attrs.fragment.plainText), text);
  await page.getByRole('button', {name:'编辑文字',exact:true}).click();
  const editable = page.getByRole('textbox', {name:'编辑终端片段',exact:true});
  assert.equal(await editable.locator('p').evaluateAll(nodes => nodes.map(node => node.textContent).join('\n')), text);
  assert.equal(await editable.locator('span').first().evaluate(el => getComputedStyle(el).color), 'rgb(255, 80, 60)');
  await editable.press('Control+End');
  await editable.press('Enter');
  await page.keyboard.type('edited on Windows');
  await editable.press('Tab');
  await page.keyboard.type('tail');
  await page.getByRole('button', {name:'完成编辑',exact:true}).click();
  await page.getByRole('button', {name:'Reload saved fragment',exact:true}).click();
  assert.match(await page.evaluate(() => window.terminalTestEditor.getJSON().content.find(node => node.type === "terminalSnippet").attrs.fragment.plainText), /edited on Windows\ttail/);
  assert.match(await page.evaluate(() => window.terminalTestEditor.getHTML()), /rgb\(255, 80, 60\)/);
  await page.evaluate(async () => {
    window.__TAURI_INTERNALS__.invoke = async () => ({html:'',text:'plain terminal\n  indented'});
    window.terminalTestEditor.commands.clearContent();
    await window.terminalTestPaste(window.terminalTestEditor);
  });
  assert.equal(await page.locator('.terminal-snippet').count(), 1);
  assert.equal(await page.evaluate(() => window.terminalTestEditor.getJSON().content.find(node => node.type === "terminalSnippet").attrs.fragment.plainText), 'plain terminal\n  indented');
  // Real application shortcut: HTML clipboard -> dedicated terminal block.
  await page.goto(url, {waitUntil:'domcontentloaded'});
  await page.locator('.composer').last().click();
  await page.evaluate(async ({html,text}) => navigator.clipboard.write([new ClipboardItem({
    'text/html':new Blob([html],{type:'text/html'}), 'text/plain':new Blob([text],{type:'text/plain'})
  })]), {html,text});
  await page.keyboard.press('Control+Alt+v');
  await page.locator('.composer .terminal-snippet').waitFor();
  await page.locator('.composer').getByRole('button',{name:'编辑文字',exact:true}).click();
  await page.getByRole('textbox',{name:'编辑终端片段',exact:true}).waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS: Windows native path, duplicate-paste guard, terminal colors, Unicode/blank lines, editing, Tab, persistence, plain fallback, and Ctrl+Alt+V');
} finally { await browser.close(); }
