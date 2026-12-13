import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
const browser = await chromium.launch();
const url = process.env.APP_URL ?? 'http://127.0.0.1:5173';
try {
 for (const shell of ['typora-base', 'native-garden']) {
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url);
  await page.evaluate(async shell => {
   const { createInitialState } = await import('/src/state.ts');
   const state = createInitialState();
   state.shell = shell;
   const source = state.notebooks[0];
   source.metadata.calendarView = { enabled:true, dateSource:'metadata.date', visibleFields:[] };
   state.pages[0].metadata.date = new Date().toISOString().slice(0,10);
   state.pages[0].title = 'Calendar parent';
   state.pages[1].title = 'Child page';
   state.pages[1].parentId = state.pages[0].id;
   state.pages[1].metadata.date = state.pages[0].metadata.date;
   state.expandedPageIds = [state.pages[0].id];
   state.notebooks.push({id:'destination', name:'Destination', pageIds:[], metadata:{}});
   localStorage.setItem('block-first-notebook.state.v1', JSON.stringify(state));
  }, shell);
  await page.reload();
  await page.locator('[data-notebook-id]').first().locator('button').first().click();
  await page.getByRole('button',{name:'Add metadata to Calendar parent',exact:true}).click();
  await page.getByLabel('Field name',{exact:true}).fill('Project');
  await page.getByLabel('Field type',{exact:true}).selectOption('text');
  await page.getByRole('button',{name:'Add field',exact:true}).click();
  await page.getByLabel('Page metadata',{exact:true}).waitFor();
  assert.match(await page.getByLabel('Page metadata',{exact:true}).innerText(), /Project/);
  await page.getByRole('button',{name:'Add metadata field',exact:true}).click();
  await page.getByLabel('Field name',{exact:true}).fill('project');
  await page.getByRole('button',{name:'Add field',exact:true}).click();
  await page.getByRole('alert').waitFor();
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  // The reported desktop failure starts from the existing + in the write view.
  await page.getByRole('button',{name:'Add metadata field',exact:true}).click();
  await page.getByLabel('Field name',{exact:true}).fill('Due');
  await page.getByLabel('Field type',{exact:true}).selectOption('date');
  await page.getByRole('button',{name:'Add field',exact:true}).click();
  await page.getByLabel('Edit Due',{exact:true}).fill('2026-12-20');
  await page.getByLabel('Edit Project',{exact:true}).fill('Folia');
  await page.getByLabel('Edit Project',{exact:true}).press('Tab');
  const source = page.locator('[data-page-id]').filter({has:page.getByText('Calendar parent',{exact:true})}).first();
  await source.locator('button[draggable=true]').first().dragTo(page.locator('[data-notebook-id="destination"]').first());
  await page.waitForFunction(() => {
   const state = JSON.parse(localStorage.getItem('block-first-notebook.state.v1'));
   return state.pages.filter(p => ['Calendar parent','Child page'].includes(p.title)).every(p => p.notebookId === 'destination');
  });
  await page.reload();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('block-first-notebook.state.v1')));
  const parent = saved.pages.find(p => p.title === 'Calendar parent');
  const child = saved.pages.find(p => p.title === 'Child page');
  assert.equal(parent.notebookId,'destination');
  assert.equal(child.parentId,parent.id);
  assert.equal(parent.metadata.frontmatter.Project,'Folia');
  assert.equal(parent.metadata.frontmatter.Due,'2026-12-20');
  assert.equal(parent.blockIds.length,2);
  // Drag the same subtree directly from the calendar back into an occupied notebook.
  await page.evaluate(() => {
   const state = JSON.parse(localStorage.getItem('block-first-notebook.state.v1'));
   state.notebooks.find(n => n.id === 'destination').metadata.calendarView = { enabled:true, dateSource:'metadata.date', visibleFields:[] };
   localStorage.setItem('block-first-notebook.state.v1', JSON.stringify(state));
  });
  await page.reload();
  await page.locator('button[data-notebook-id="destination"]').click();
  const card = page.locator('.calendar-range-entry').filter({has:page.getByText('Calendar parent',{exact:true})}).first();
  await card.waitFor();
  const metadataButton = card.getByRole('button',{name:'Add metadata to Calendar parent',exact:true});
  const visible = await metadataButton.evaluate(button => {
   const b = button.getBoundingClientRect(), c = button.closest('.calendar-range-entry').getBoundingClientRect();
   return b.top >= c.top && b.bottom <= c.bottom;
  });
  assert.ok(visible, 'Metadata action must fit inside the calendar card');
  const sourceNotebook = saved.notebooks.find(n => n.id !== 'destination').id;
  await card.dragTo(page.locator(`div[data-notebook-id="${sourceNotebook}"]`).first());
  await page.waitForFunction(id => {
   const state = JSON.parse(localStorage.getItem('block-first-notebook.state.v1'));
   return state.pages.filter(p => ['Calendar parent','Child page'].includes(p.title)).every(p => p.notebookId === id);
  }, sourceNotebook);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log(`PASS ${shell}: calendar metadata, duplicate validation, drag to empty notebook, subtree/content preservation, reload`);
 }
} finally { await browser.close(); }
