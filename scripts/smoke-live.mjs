/**
 * Headless smoke test for the deployed site.
 *
 * Verifies that the live page actually renders (not just returns HTML), that
 * the main bundle executed, and that the browser reported no page exceptions,
 * console errors or failed same-origin requests. Uses the Chrome DevTools
 * Protocol directly, so the CI job needs no Playwright/Puppeteer dependency.
 *
 * Run: PAGE_URL=https://example.github.io/repo/ bun scripts/smoke-live.mjs
 *      CHROME_BIN=/path/to/chrome bun scripts/smoke-live.mjs
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const url = (process.env.PAGE_URL ?? 'https://erdalbirinci.github.io/SokeriCycle/').replace(/\/?$/, '/');
const origin = new URL(url).origin;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const CANDIDATES = [
  process.env.CHROME_BIN,
  'google-chrome',
  'google-chrome-stable',
  'chromium',
  'chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);

function findBrowser() {
  for (const bin of CANDIDATES) {
    const probe = spawnSync(bin, ['--version'], { encoding: 'utf8', timeout: 10_000, windowsHide: true });
    if (probe.status === 0) return bin;
  }
  return null;
}

const failures = [];
const fail = (message) => {
  failures.push(message);
  console.error(`::error::${message}`);
};

const browser = findBrowser();
if (!browser) {
  fail('No Chrome/Chromium binary found. Set CHROME_BIN.');
  process.exit(1);
}

const profile = mkdtempSync(join(tmpdir(), 'sokericycle-smoke-'));
const port = 9300 + Math.floor(Math.random() * 500);
const child = spawn(
  browser,
  [
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--window-size=1280,800',
    'about:blank',
  ],
  { stdio: 'ignore', windowsHide: true },
);

let socket;
let seq = 0;
const pending = new Map();
const consoleErrors = [];
const pageExceptions = [];
const networkFailures = [];
const logErrors = [];

const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });

async function evaluate(expression) {
  const response = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.text);
  return response.result.value;
}

async function waitFor(expression, label, timeout = 20_000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      if (await evaluate(expression)) return;
    } catch {
      // The execution context can be replaced during navigation.
    }
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

function sameOrigin(value) {
  if (!value) return true;
  try {
    return new URL(value).origin === origin;
  } catch {
    return true;
  }
}

try {
  let version;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (response.ok) {
        version = await response.json();
        break;
      }
    } catch {
      // Chrome is still starting.
    }
    await sleep(250);
  }
  if (!version) throw new Error('Chrome did not open its debugging port.');

  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = pages.find((item) => item.type === 'page');
  if (!page) throw new Error('Chrome exposed no page target.');

  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('Could not attach to the browser target.')), { once: true });
  });
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
      return;
    }
    if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params.exceptionDetails;
      pageExceptions.push(details.exception?.description ?? details.text ?? 'Unknown page exception');
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      const text = message.params.args.map((arg) => arg.value ?? arg.description ?? arg.type).join(' ');
      consoleErrors.push(text);
    }
    if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
      const entry = message.params.entry;
      if (sameOrigin(entry.url)) logErrors.push(`${entry.source}: ${entry.text}${entry.url ? ` (${entry.url})` : ''}`);
    }
    if (message.method === 'Network.responseReceived') {
      const { response } = message.params;
      if (response.status >= 400 && sameOrigin(response.url)) {
        networkFailures.push(`HTTP ${response.status} ${response.url}`);
      }
    }
    if (message.method === 'Network.loadingFailed') {
      const { requestId, errorText, blockedReason } = message.params;
      if (blockedReason) return;
      if (errorText === 'net::ERR_ABORTED') return;
      const request = requests.get(requestId);
      if (request && sameOrigin(request)) networkFailures.push(`${errorText} ${request}`);
    }
  });

  const requests = new Map();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Network.requestWillBeSent') requests.set(message.params.requestId, message.params.request.url);
  });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url });

  await waitFor(`document.readyState === 'complete'`, 'page load');
  await waitFor(`!!document.querySelector('.landing h1')`, 'landing heading');
  await sleep(2000);

  const state = await evaluate(`(() => {
    const root = document.querySelector('#root');
    const heading = document.querySelector('.landing h1');
    const rect = heading ? heading.getBoundingClientRect() : null;
    const bundle = performance.getEntriesByType('resource')
      .map((entry) => entry.name)
      .find((name) => /assets\\/index-[A-Za-z0-9_-]+\\.js/.test(name));
    return {
      title: document.title,
      rootChildren: root ? root.childElementCount : 0,
      heading: heading ? heading.textContent.trim() : '',
      headingVisible: !!rect && rect.width > 80 && rect.height > 20,
      bodyText: (document.body.innerText || '').trim().length,
      landing: !!document.querySelector('.landing'),
      bundle: bundle || null,
      bodyBackground: getComputedStyle(document.body).backgroundColor,
    };
  })()`);

  if (!state.title.includes('SokeriCycle')) fail(`Unexpected document title: ${JSON.stringify(state.title)}`);
  if (state.rootChildren < 1) fail('React root is empty; the app did not mount.');
  if (!state.headingVisible) fail('The landing heading is missing or has no layout box.');
  if (state.bodyText < 500) fail(`Rendered text is suspiciously short (${state.bodyText} characters).`);
  if (!state.landing) fail('The landing view is not present in the rendered DOM.');
  if (!state.bundle) fail('The main assets/index-*.js bundle did not load.');
  if (logErrors.length > 0) fail(`Browser log errors: ${logErrors.join(' | ')}`);
  if (consoleErrors.length > 0) fail(`Console errors: ${consoleErrors.join(' | ')}`);
  if (pageExceptions.length > 0) fail(`Uncaught page exceptions: ${pageExceptions.join(' | ')}`);
  if (networkFailures.length > 0) fail(`Failed same-origin requests: ${networkFailures.join(' | ')}`);

  console.log(`Browser: ${version.Browser}`);
  console.log(`Rendered: "${state.heading.slice(0, 80)}"`);
  console.log(`Main bundle: ${state.bundle ?? 'missing'}`);
  console.log(`Rendered text: ${state.bodyText} characters`);
  console.log(`Console errors: ${consoleErrors.length}, exceptions: ${pageExceptions.length}, failed requests: ${networkFailures.length}`);
  if (failures.length > 0) {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync('smoke-live.png', Buffer.from(shot.data, 'base64'));
    process.exitCode = 1;
  } else {
    console.log('Headless render smoke test passed.');
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  try {
    socket?.close();
  } catch {
    // Ignore.
  }
  child.kill('SIGKILL');
  await sleep(500);
  rmSync(profile, { recursive: true, force: true });
}
