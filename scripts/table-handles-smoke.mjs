import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
const browser = await chromium.launch();
try {
  const page = await browser.newPage({viewport: {width: 1340, height: 850}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(5000);
  await page.goto(process.env.APP_URL ?? 'http://127.0.0.1:5173');
  await page.locator('.composer').last().click();
  await page.evaluate(() => {
    const rows = Array.from({length: 38}, (_, n) => '<tr><td>A'+n+'</td><td>B'+n+'</td><td>C'+n+'</td></tr>');
    const editor = window.__notebookActiveMathEditor;
    editor.commands.setContent('<table>'+rows.join('')+'</table>');
    editor.commands.setTextSelection(4);
  });
  const button = name => page.getByRole('button',{name,exact:true});
  const item = name => page.getByRole('menuitem',{name,exact:true});
  const table = page.locator('.composer table');
  const target = table.getByText('B25',{exact:true});
  const rows = table.locator('tr');
  await target.scrollIntoViewIfNeeded();
  await target.hover();
  await button('在下方插入行').click();
  assert.equal(await rows.count(),39);
  assert.equal(await rows.nth(26).textContent(),'');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  assert.equal(await rows.count(),38);
  await target.hover();
  await button('在右侧插入列').click();
  assert.deepEqual(await rows.nth(25).locator('td').allTextContents(),['A25','B25','','C25']);
  await target.hover();
  await button('列操作').click();
  await item('删除当前列').click();
  assert.deepEqual(await rows.nth(25).locator('td').allTextContents(),['A25','','C25']);
  await rows.nth(25).locator('td').first().hover();
  await button('行操作').click();
  await item('删除当前行').click();
  assert.equal(await rows.nth(25).locator('td').first().textContent(),'A26');
  await page.evaluate(() => {
    const editor = window.__notebookActiveMathEditor;
    editor.commands.setContent('<table><tr><td>甲</td><td>乙</td></tr><tr><td>丙</td><td>丁</td></tr></table>');
    editor.commands.focus('start');
  });
  const drag = async index => {
    const cells = table.locator('td');
    await cells.first().scrollIntoViewIfNeeded();
    const start = await cells.first().boundingBox();
    const end = await cells.nth(index).boundingBox();
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, {steps:12});
    await page.mouse.up();
    await button('合并单元格').click();
  };
  for (const [index, span] of [[1,'colspan'], [2,'rowspan']]) {
    await drag(index);
    assert.equal(await table.locator('td').first().getAttribute(span),'2');
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
    assert.deepEqual(await table.locator('td').allTextContents(),['甲','乙','丙','丁']);
  }
  await drag(3);
  await button('拆分单元格').waitFor();
  await page.keyboard.press('Shift+Enter');
  const merged = page.locator('.block-content td[colspan="2"][rowspan="2"]');
  await merged.waitFor();
  await page.waitForTimeout(500);
  await page.reload();
  await merged.click();
  await button('拆分单元格').click();
  assert.deepEqual(await page.locator('.block-content table').last().locator('td').allTextContents(),['甲乙丙丁','','','']);
  assert.deepEqual(errors,[]);
  console.log('PASS long table, quick insert, undo, targeted deletion, merge, reload and split');
} finally { await browser.close(); }
