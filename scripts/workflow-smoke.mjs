import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
const browser = await chromium.launch();
const url = process.env.APP_URL ?? 'http://127.0.0.1:5173';
const checks = {};
try {
  const page = await browser.newPage({viewport:{width:1440,height:1000}});
  page.setDefaultTimeout(5000);
  page.on('pageerror', e => console.error(e.message));
  if (process.env.UX_SHELL) {
    await page.goto(url);
    await page.evaluate(async shell => {
      const {createInitialState} = await import('/src/state.ts');
      const state = createInitialState();
      state.shell = shell;
      localStorage.setItem('block-first-notebook.state.v1', JSON.stringify(state));
    }, process.env.UX_SHELL);
  }
  await page.goto(url);
  if (process.env.UX_SHELL) await page.waitForFunction(shell => document.documentElement.dataset.shell === shell, process.env.UX_SHELL);
  const composer = page.locator('.composer').last();
  const type = async (...keys) => { for (const key of keys) await page.keyboard.press(key); };
  const read = () => page.evaluate(() => {
    const editor = window.__notebookActiveMathEditor;
    return {focused:editor.isFocused, text:editor.state.doc.textContent, nested:!!editor.view.dom.querySelector('li li'), count:editor.view.dom.querySelectorAll('li').length};
  });
  await composer.click();
  await type('-', 'Space','Tab','a');
  let state = await read();
  checks.firstTabRetainsFocus = state.focused && state.text === 'a';
  console.log('First Tab', state);
  await page.reload();
  await composer.click();
  await page.evaluate(() => window.__notebookActiveMathEditor.commands.clearContent());
  const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
  await type('-', 'Space','a','Enter','b','Tab','c',mod+'+z',mod+'+z');
  state = await read();
  checks.undoIndent = !state.nested && state.text === 'ab';
  await type(mod+'+z');
  state = await read();
  console.log('Undo second line',state);
  checks.undoTyping = state.text === 'a' && state.count === 2;
  await type(mod+'+Shift+z',mod+'+Shift+z');
  state = await read();
  checks.redoIndent = state.nested && state.text === 'ab';
  await type('Shift+Tab','Control+z');
  state = await read();
  console.log('Ctrl+Z after Shift+Tab',state);
  checks.ctrlUndo = state.nested && state.text === 'ab';
  // A nested bullet must not accidentally indent its enclosing task.
  await page.evaluate(() => {
    const e = window.__notebookActiveMathEditor;
    const items = '<ul><li><p>甲</p></li><li><p>乙</p></li></ul>';
    const task = body => '<li data-type="taskItem" data-checked="false">' + body + '</li>';
    e.commands.setContent('<ul data-type="taskList">' + task('<p>一</p>') + task('<p>二</p>' + items) + '</ul>');
    e.state.doc.descendants((node,pos) => {
      if (node.isText && node.text === '乙') e.commands.setTextSelection(pos+1);
    });
  });
  await type('Tab');
  checks.mixedListIndent = await composer.evaluate(el =>
    el.querySelectorAll(':scope > ul > li').length===2 && el.querySelector('li > div > ul li li')?.textContent==='乙');
  await type('Shift+Tab');
  checks.mixedListOutdent = await composer.evaluate(el => el.querySelectorAll('li > div > ul > li').length===2);
  await page.evaluate(async shell => {
    const {createInitialState, createPage} = await import('/src/state.ts');
    const state = createInitialState();
    if (shell) state.shell=shell;
    const notebook = state.notebooks[0];
    const first = state.pages[0];
    first.title='今日记录';
    const block = state.blocks.find(b=>b.id===first.blockIds[0]);
    block.content = {html:'<h1>准备</h1><p>周一目标</p><ul><li><p>材料</p><ul><li><p>纸张</p></li></ul></li></ul><h1>收尾</h1><p>整理笔记</p>',plainText:'准备\n周一目标\n材料\n纸张\n收尾\n整理笔记'};
    const sibling=createPage(notebook.id,'周计划');
    const parent=createPage(notebook.id,'项目资料');
    const child=createPage(notebook.id,'草案',parent.id);
    notebook.pageIds.push(sibling.id,parent.id,child.id);
    const other=createPage('other','采购清单');
    state.pages.push(sibling,parent,child,other);
    state.notebooks.push({id:'other',name:'生活',pageIds:[other.id],metadata:{}});
    state.notebooks.push({id:'empty',name:'空白',pageIds:[],metadata:{}});
    state.activePageId=first.id;
    localStorage.clear();
    localStorage.setItem('folia:outline-show-lists','true');
    localStorage.setItem('block-first-notebook.state.v1',JSON.stringify(state));
  }, process.env.UX_SHELL);
  await page.reload();
  const tree = page.locator('.page-node-content');
  const row = title => tree.filter({hasText:title}).first();
  const title = () => page.locator('.page-title').inputValue();
  await page.locator('button[data-notebook-id]').first().waitFor();
  checks.currentPageVisible = await row('今日记录').isVisible();
  if (!checks.currentPageVisible) await page.locator('.notebook-disclosure').first().evaluate(el=>el.click());
  await row('今日记录').waitFor();
  await page.mouse.move(700,300);
  const labels = await page.locator('.contents-label').allTextContents();
  console.log('Contents',labels);
  checks.outlineOrder = labels.indexOf('材料') > 0 && labels.indexOf('材料') < labels.indexOf('收尾');
  const x = await page.locator('.page-node-content > span:last-child').evaluateAll(nodes=>nodes.filter(n=>['项目资料','周计划'].includes(n.textContent)).map(n=>n.getBoundingClientRect().left));
  console.log('Sibling x',x);
  checks.siblingAlignment = x.length===2 && Math.abs(x[0]-x[1])<1;
  if (process.env.UX_CAPTURE) {
    for (const [name,q] of [['sidebar','#typora-sidebar'],['contents','.outline-drawer']]) await page.locator(q).screenshot({path:process.env.UX_CAPTURE+'-'+name+'.png'});
  }
  const heading = page.locator('.contents-row').filter({has:page.getByText('准备',{exact:true})});
  await heading.locator('.contents-marker').click();
  checks.collapseScope = !await page.locator('.contents-label').filter({hasText:'材料'}).count() && await page.locator('.contents-label').filter({hasText:'收尾'}).isVisible();
  await heading.locator('.contents-marker').click();
  await row('周计划').click({button:'right'});
  checks.contextNoJump = await title()==='今日记录';
  await type('Escape');
  await row('今日记录').click();
  await row('周计划').click({modifiers:[mod]});
  checks.multiNoJump = await title()==='今日记录';
  await row('周计划').click();
  checks.openPage = await title()==='周计划';
  await row('项目资料').locator('.page-icon-slot').click();
  checks.expandOnly = await row('草案').isVisible() && await title()==='周计划';
  await row('项目资料').focus();
  await type('ArrowRight');
  checks.keyboardFocus = await row('草案').evaluate(el => document.activeElement===el) && await title()==='周计划';
  await type('ArrowLeft','ArrowUp');
  checks.keyboardParent = await row('周计划').evaluate(el => document.activeElement===el);
  await type('ArrowDown','Enter');
  checks.keyboardOpen = await title()==='项目资料';
  await row('周计划').click();
  await page.locator('button[data-notebook-id="other"]').click();
  console.log('Opened 生活',await title());
  checks.notebookTarget = await title()==='采购清单';
  await page.locator('button[data-notebook-id]').first().click();
  checks.rememberPage = await title()==='周计划';
  await page.locator('button[data-notebook-id="empty"]').click();
  checks.emptyNotebook = await page.locator('.empty-notebook').isVisible() && !await page.locator('.page-title').count();
  if (checks.emptyNotebook) {
    await page.getByRole('button',{name:'新建页面',exact:true}).click();
    checks.createInEmpty = await title()==='Untitled page';
  }
  console.log(checks);
  assert.deepEqual(Object.keys(checks).filter(k=>!checks[k]),[]);
} finally {await browser.close();}
