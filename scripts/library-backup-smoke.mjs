import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';

// Mount the production dialog without initializing a real library.
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  await page.route('**/src/main.tsx*', async route => {
    const source = await (await route.fetch()).text();
    const dep = name => source.match(new RegExp('"([^"]*/' + name + '[.]js[^"]*)"'))[1];
    await route.fulfill({contentType: 'application/javascript', body: `
      import React from "${dep('react')}";
      import ReactDOM from "${dep('react-dom_client')}";
      import { LibraryBackup } from '/src/LibraryBackup.tsx';
      const archiving = window.archiving = {current:false};
      window.__TAURI_INTERNALS__ = {invoke: async (cmd, payload) => {
        if (cmd === 'library_backups') return ['1700000000000'];
        if (cmd !== 'archive_library') throw Error(cmd);
        window.payload = payload;
        if (payload.restoreId) throw Error('备份校验失败');
        return new Promise(resolve => {window.finish = () => resolve('backups/example')});
      }};
      ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(LibraryBackup,{
        archiving, flush:async () => {localStorage.setItem('folia.draft.1','draft')}, close:()=>{}
      }));
    `});
  });
  await page.goto(process.env.APP_URL ?? 'http://127.0.0.1:5173/');
  await page.getByText('创建完整备份').click();
  await page.waitForFunction(() => !!window.finish);
  assert.equal(await page.evaluate(() => window.archiving.current), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('dialog').isVisible(), true);
  assert.equal(await page.getByText('关闭').isDisabled(), true);
  assert.deepEqual(await page.evaluate(() => JSON.parse(window.payload.preferences)), {'folia.draft.1':'draft'});
  await page.evaluate(() => window.finish());
  await page.getByText(/backups\/example/).waitFor();
  assert.equal(await page.evaluate(() => window.archiving.current), false);
  await page.getByLabel('选择备份').selectOption('1700000000000');
  await page.getByText('确认恢复').click();
  await page.getByText(/备份校验失败/).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('folia.draft.1')), 'draft');
  console.log('Backup dialog and failed restore: PASS');
} finally {
  await browser.close();
}
