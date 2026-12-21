import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const Module = require('node:module');
const originalLoad = Module._load;
Module._load = function (id, ...args) {
  if (id === '../theme-demo.md?raw') return readFileSync(new URL('../theme-demo.md', import.meta.url), 'utf8');
  return originalLoad.call(this, id, ...args);
};
globalThis.window = {
  localStorage: {
    getItem: () => null,
    setItem: () => {}
  }
};
globalThis.document = {
  createElement: () => {
    throw new Error('document.createElement should not be needed for this smoke test');
  }
};
Object.defineProperty(globalThis, 'crypto', {
  value: {
    randomUUID: () => 'smoke-id'
  }
});

const stateModule = await import(new URL('../dist-test/state.js', import.meta.url).href);
const { createInitialState, createQueuedPersistenceSaver } = stateModule;

const baseState = createInitialState();
const olderState = {
  ...baseState,
  pages: baseState.pages.map((page) => ({ ...page, title: 'older snapshot' }))
};
const latestState = {
  ...baseState,
  pages: baseState.pages.map((page) => ({ ...page, title: 'latest snapshot' }))
};

const events = [];
let firstWriteStarted = false;
let releaseFirstWrite;
const firstWriteReleased = new Promise((resolve) => {
  releaseFirstWrite = resolve;
});

const saver = createQueuedPersistenceSaver({
  persistNativeSnapshot: async (stateJson) => {
    const state = JSON.parse(stateJson);
    events.push({ kind: 'write', title: state.pages[0]?.title });
    if (!firstWriteStarted) {
      firstWriteStarted = true;
      await firstWriteReleased;
    }
  },
  cleanupNativeAttachments: async (state) => {
    events.push({ kind: 'cleanup', title: state.pages[0]?.title });
  },
  persistBrowserSnapshot: () => {
    throw new Error('browser persistence should not be used in Tauri smoke mode');
  }
});

globalThis.__TAURI_INTERNALS__ = {};
globalThis.isTauri = true;

const olderSave = saver.saveState(olderState);
await new Promise((resolve) => setTimeout(resolve, 0));
const latestSave = saver.saveState(latestState);
releaseFirstWrite();
await Promise.all([olderSave, latestSave]);

const checks = {
  writesAreSerialized: events.filter((event) => event.kind === 'write').map((event) => event.title).join(' -> ') === 'older snapshot -> latest snapshot',
  staleCleanupSkipped: !events.some((event) => event.kind === 'cleanup' && event.title === 'older snapshot'),
  latestCleanupRuns: events.some((event) => event.kind === 'cleanup' && event.title === 'latest snapshot'),
  latestWriteLast: [...events].reverse().find((event) => event.kind === 'write')?.title === 'latest snapshot'
};

console.log(JSON.stringify({ checks, events }, null, 2));

if (Object.values(checks).some((value) => !value)) {
  process.exit(1);
}

const { PageWrites } = require('../dist-test/page-writes.js');
const assert = require('node:assert/strict');
const eventsByPage = [];
let finish;
const gate = new Promise(resolve => { finish = resolve; });
const queue = new PageWrites(async (request, base) => {
  eventsByPage.push([request.page.id, request.blocks[0].id, base[0]?.id]);
  if (request.blocks[0].id === 'slow') await gate;
  if (request.blocks[0].id === 'retry' && eventsByPage.length === 4) throw new Error('disk busy');
  return {page: request.page, content: {blocks: request.blocks}};
});
const enqueue = (id, block) => queue.enqueue({page: {id}, blocks: [{id:block}]});
const one = enqueue('A', 'slow');
const two = enqueue('A', 'latest');
await enqueue('B', 'other');
assert.equal(eventsByPage.length, 2);
finish();
await Promise.all([one,two]);
assert.deepEqual(eventsByPage[2], ['A','latest','slow']);
await assert.rejects(enqueue('A', 'retry'), /disk busy/);
await queue.drainAll();
assert.deepEqual(eventsByPage[4], ['A','retry','latest']);
console.log('PASS independent pages, serialized saves, failed write recovery');

const { recoverDrafts } = require('../dist-test/page-writes.js');
const storage = {
  getItem(key) { return this[key] ?? null; },
  setItem(key,value) { this[key] = value; },
  removeItem(key) { delete this[key]; },
  'folia.pending.unwritten': JSON.stringify({pageId:'A',html:'<p>Before crash</p>'}),
  'folia.pending.saved': JSON.stringify({pageId:'A',html:'<p>Already saved</p>'}),
  'folia.draft.A':'<p>Newer draft</p>'
};
const pages = [{id:'A',blockIds:['saved']}];
assert.equal(recoverDrafts(storage,pages).A, '<p>Before crash</p><p>Newer draft</p>');
assert.deepEqual(recoverDrafts(storage,pages), {});
storage['folia.pending.again'] = JSON.stringify({pageId:'A',html:'<p>Retry</p>'});
storage.setItem = () => {throw Error('full');};
assert.throws(() => recoverDrafts(storage,pages), /full/);
assert.ok(storage['folia.pending.again']);
console.log('PASS draft recovery, deduplication and storage failure');
