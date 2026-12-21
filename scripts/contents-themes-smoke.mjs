import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1040 } });
  await page.goto(process.env.APP_URL ?? 'http://127.0.0.1:5173/');
  await page.evaluate(async () => {
    const { createInitialState } = await import('/src/state.ts');
    const state = createInitialState();
    state.shell = 'typora-tilted';
    const active = state.pages.find(p => p.id === state.activePageId);
    active.title = '山行笔记 · June';
    const [first, second] = active.blockIds.map(id => state.blocks.find(b => b.id === id));
    first.content = {
      html: '<p>旅行准备</p><h1>路线 Route</h1><h2>Day 1 · 山谷</h2><h2>Day 2 · 松林</h2><h1>装备清单</h1>',
      plainText: '旅行准备'
    };
    second.content = { html: '<p>Notes</p>', plainText: 'Notes · 交通与住宿以及沿途的风景记录' };
    localStorage.setItem('block-first-notebook.state.v1', JSON.stringify(state));
  });
  await page.reload();
  const drawer = page.locator('.outline-drawer');
  await drawer.getByText('山行笔记 · June', {exact:true}).waitFor();
  await page.getByLabel('Open Desk controls').hover();
  await page.getByRole('button', {name:'外观调整', exact:true}).click();
  const select = page.locator('.content-theme-select').first();
  const themes = await select.locator('option').evaluateAll(nodes => nodes.map(n => n.value));
  assert.ok(themes.length >= 27);
  const shell = process.env.UX_SHELL ?? 'typora-tilted';
  await page.locator('.shell-theme-select').first().selectOption(shell);
  const panels = [];
  const failures = [];
  for (const theme of themes) {
    await select.selectOption(theme);
    await page.waitForFunction(id => document.documentElement.dataset.contentTheme === id, theme);
    await page.mouse.move(680, 350);
    const issues = await drawer.evaluate(async root => {
      await document.fonts.ready;
      const rect = el => el.getBoundingClientRect();
      const errors = [];
      const rows = [...root.querySelectorAll('.contents-row')];
      const center = r => r.y + r.height / 2;
      const start = rect(rows[0].querySelector('.contents-label')).x;
      const head = root.querySelector('.outline-drawer-head');
      const handle = root.querySelector('.outline-height-handle');
      if (root.closest('[data-shell="typora-tilted"]')) {
        if (!handle || Math.abs(rect(root).height - 332.8) > 1 || Math.abs(rect(root).width - 244.8) > 1) errors.push('auto size');
      }
      const title = document.createRange();
      title.selectNodeContents(head.querySelector('.panel-title').lastChild);
      if (Math.abs(title.getBoundingClientRect().x - start) > 1) errors.push('title');
      if (head.querySelector('button') || parseFloat(getComputedStyle(head).borderBottomWidth) ||
          (handle && getComputedStyle(handle,'::after').content !== 'none')) errors.push('visible controls');
      if (rows.length !== 7) errors.push('row count');
      for (const row of rows) {
        const marker = rect(row.querySelector('.contents-marker'));
        const label = rect(row.querySelector('.contents-label'));
        const depth = Number(row.style.getPropertyValue('--level')) - 1;
        if (Math.abs(center(marker)-center(label)) > 1 || Math.abs(center(label)-center(rect(row))) > 1) errors.push('vertical');
        if (Math.abs(label.x-start-depth*12) > 1 || Math.abs(label.x-marker.x-24) > 1) errors.push('indent');
        if (label.width < 20 || rect(row).right > rect(root).right || getComputedStyle(row).textDecorationLine !== 'none') errors.push('overflow or decoration');
      }
      return [...new Set(errors)];
    });
    if (issues.length) failures.push([theme,issues]);
    if (process.env.CONTENTS_GALLERY) {
      const png = await drawer.screenshot({animations:'disabled'});
      panels.push(`<section><p>${theme.replace('typora-', '')}</p><img src="data:image/png;base64,${png.toString('base64')}"></section>`);
    }
  }
  if (panels.length) {
    const gallery = await browser.newPage({viewport:{width: 1350,height: 1200}});
    for (let i=0; i<panels.length; i+=15) {
      await gallery.setContent(`<style>body{margin:0;display:grid;grid-template-columns:repeat(5,1fr);background:#deddd9;text-align:center;font:14px system-ui}p{margin:12px}</style>${panels.slice(i,i+15).join('')}`);
      await gallery.setViewportSize({width:1350,height:await gallery.evaluate(()=>document.body.offsetHeight)});
      await gallery.screenshot({fullPage:true,path: process.env.CONTENTS_GALLERY + '-' + i + '.png'});
    }
  }
  console.log(themes.length, 'Contents panels', failures);
  assert.deepEqual(failures, []);
} finally { await browser.close(); }
