import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1024 } });
  await page.goto(process.env.APP_URL ?? 'http://127.0.0.1:5173/');
  await page.locator('.composer').last().click();
  await page.evaluate(() => {
    window.__notebookActiveMathEditor.commands.setContent(
      '<blockquote><p>引用 Quote</p></blockquote><pre><code>abc</code></pre>' +
      '<ul><li><p>中文 bullet</p></li><li><p>Second</p></li></ul>' +
      '<p>路径 /' + 'long_token'.repeat(40) + '</p>' +
      '<table><tr><td>table</td><td>表格</td></tr></table>'
    );
  });
  await page.getByLabel('Open Desk controls').hover();
  await page.getByRole('button', {name:'外观调整', exact:true}).click();
  const select = page.locator('.content-theme-select').first();
  const themes = await select.locator('option').evaluateAll(nodes => nodes.map(n => n.value));
  assert.ok(themes.length >= 27);
  const failures = [];
  for (const theme of themes) {
    await select.selectOption(theme);
    await page.waitForFunction(id => document.documentElement.dataset.contentTheme === id, theme);
    const editor = page.locator('.composer').last();
    const metrics = await editor.evaluate(async root => {
      await document.fonts.ready;
      const find = selector => root.querySelector(selector);
      const rect = el => el.getBoundingClientRect();
      const quote = rect(find('blockquote'));
      const line = rect(find('blockquote p'));
      const code = find('pre code');
      const first = find('li p');
      const path = Array.from(root.querySelectorAll('p')).find(p => p.textContent.startsWith('路径'));
      const range = document.createRange();
      range.selectNodeContents(code);
      return {
        quoteOffset: Math.abs(line.top - quote.top - (quote.bottom - line.bottom)),
        inset: range.getBoundingClientRect().left - rect(find('pre')).left,
        codeBorder: parseFloat(getComputedStyle(code).borderLeftWidth),
        overlap: rect(first).bottom > rect(find('li + li p')).top + 1 || first.scrollHeight > rect(first).height + 2,
        overflow: path.scrollWidth > path.clientWidth + 1,
        table: rect(find('td')).width > 0
      };
    });
    if (process.env.THEME_SCREENSHOTS) await editor.screenshot({path: process.env.THEME_SCREENSHOTS + '/' + theme + '.png'});
    const {quoteOffset, inset, codeBorder, overlap, overflow, table} = metrics;
    if (quoteOffset > 3 || inset < 12 || codeBorder || overlap || overflow || !table) failures.push({theme,...metrics});
  }
  console.log(themes.length, 'themes', failures);
  assert.equal(failures.length, 0);
} finally {
  await browser.close();
}
