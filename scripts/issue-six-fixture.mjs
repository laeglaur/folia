export const flattened = "功能 Ontos vllm_v1 external_vllm external_sglang ━━━━━━━━━━━━━━━━━━ ━━━━━━━━━━━━━━━ ━━━━━━━━━━━━━━━ ━━━━━━━━━━━━━━━━━ KV Cache Offload 支持 支持 未接入 ────────────────── ─────────────── ─────────────── ───────────────── PD 分离 支持 不支持 不支持 ────────────────── ─────────────── ─────────────── ───────────────── Spec Decode 支持 支持 不支持";
export const expectedCells = [
  ['功能', 'Ontos vllm_v1', 'external_vllm', 'external_sglang'],
  ['KV Cache Offload', '支持', '支持', '未接入'],
  ['PD 分离', '支持', '不支持', '不支持'],
  ['Spec Decode', '支持', '支持', '不支持']
];

// Exercise the actual selection and clipboard paths. Only the old note is seeded.
export async function checkFlattenedTable(page, modifier) {
  const {default: assert} = await import('node:assert/strict');
  const composer = page.locator('.composer-card [contenteditable=true]').first();
  const check = async () => {
    await composer.locator('table tr').nth(3).waitFor();
    assert.deepEqual(await composer.locator('tr').evaluateAll(rows =>
      rows.map(row => Array.from(row.cells, cell => cell.innerText.trim()))), expectedCells);
  };
  await page.locator('label.view-toggle',{hasText:'Toolbar'}).locator('input').evaluate(input=>{if(!input.checked)input.click()});
  await composer.click();
  await composer.fill(flattened);
  await page.keyboard.press(modifier+'+a');
  await page.keyboard.press(modifier+'+c');
  await page.waitForTimeout(300);
  await composer.click({button:'right'});
  await page.getByRole('button',{name:'转为表格',exact:true}).click();
  await check();
  await page.keyboard.press(modifier+'+z');
  await composer.locator('table').waitFor({state:'detached'});
  assert.equal((await composer.innerText()).trim(),flattened);
  await page.keyboard.press(modifier+'+a');
  await page.keyboard.press('Backspace');
  await page.keyboard.press(modifier+'+v');
  await check();
  console.log('PASS #6 manual conversion, undo and native paste, all 16 cells');
}
