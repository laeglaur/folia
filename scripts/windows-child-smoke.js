// Imported only by the diagnostic build. WebView2 can expose separate CDP
// targets per window, so measure each native viewport inside its own page.
const params = new URLSearchParams(location.search);
const kind = ['card', 'page'].find(key => params.has(key));
async function until(check, message) {
  for (let n = 0; n < 150; n++) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw Error(message + ' ' + innerHeight + ' ' + document.body.innerText.slice(0, 300));
}
async function test() {
  await until(() => document.body.innerText.includes('Portable window content'), 'Missing content');
  if (kind === 'page') {
    await until(() => document.querySelector('[aria-label="Page title"]')?.value === 'Windows window test', 'Wrong page');
    return;
  }
  const height = innerHeight;
  const toggle = () => document.querySelector('.card-window-grip').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  toggle();
  await until(() => innerHeight < height && document.querySelector('.card-window-page.is-collapsed') &&
    Math.abs(innerHeight - document.querySelector('.card-window-page').getBoundingClientRect().height) < 3, 'Collapse failed');
  toggle();
  await until(() => !document.querySelector('.card-window-page.is-collapsed') && Math.abs(innerHeight - height) < 3, 'Expand failed');
}
if (kind) {
  const report = value => localStorage.setItem('smoke-' + kind, value);
  report('started');
  test().then(() => report('pass'), error => report(String(error)));
}
