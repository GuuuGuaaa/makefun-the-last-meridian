const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { existsSync, readFileSync, rmSync } = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const root = __dirname;
const port = 19000 + (process.pid % 1000);
const profileDir = path.join(root, `.timeout-profile-${process.pid}`);
const chromePath = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  `${process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)'}\\Google\\Chrome\\Application\\chrome.exe`,
].find((candidate) => candidate && existsSync(candidate));
let server;
let chrome;
let socket;
let debugPort;
let nextId = 0;
const pending = new Map();

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function getJson(route) {
  return new Promise((resolve, reject) => {
    http.get({ hostname: '127.0.0.1', port: debugPort, path: route }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (error) { reject(error); }
      });
    }).on('error', reject);
  });
}

async function waitFor(check, label, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try {
      if (await check()) return;
    } catch {}
    await wait(80);
  }
  throw new Error(`Timed out waiting for ${label}.`);
}

function command(method, params = {}) {
  const id = ++nextId;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

async function evaluate(expression) {
  const response = await command('Runtime.evaluate', { expression, returnByValue: true });
  if (response.result.exceptionDetails) {
    throw new Error(response.result.exceptionDetails.exception?.description || response.result.exceptionDetails.text);
  }
  return response.result.result.value;
}

async function click(selector) {
  const point = await evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!element) throw new Error('Missing test selector: ' + ${JSON.stringify(selector)});
    const rect = element.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`);
  await command('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
  await command('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
  await wait(80);
}

async function press(key) {
  const digit = /^[0-9]$/.test(key);
  const code = digit ? `Digit${key}` : key;
  const virtualCode = digit ? 48 + Number(key) : key === 'Enter' ? 13 : key === 'Escape' ? 27 : 8;
  await command('Input.dispatchKeyEvent', {
    type: 'keyDown', key, code, text: digit ? key : undefined, unmodifiedText: digit ? key : undefined,
    windowsVirtualKeyCode: virtualCode,
  });
  await command('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: virtualCode });
  await wait(40);
}

async function playUntilAcceptedCipher() {
  await click('[data-action="shelf"]');
  await click('[data-close]');
  await click('[data-item="brass-key"]');
  await click('[data-action="desk"]');
  await press('Escape');
  await click('[data-item="lens"]');
  await click('[data-action="chart"]');
  await click('[data-close]');
  await click('[data-action="cabinet"]');
  for (const [wheel, count] of [[0, 4], [1, 8], [2, 2]]) {
    for (let index = 0; index < count; index += 1) await click(`[data-wheel="${wheel}"] [data-step="up"]`);
  }
  await click('#alignDial');
  await press('Escape');
  await click('[data-item="orbit-token"]');
  await click('[data-action="door"]');
  await click('#openCipher');
  for (const digit of '935') await press(digit);
  await press('Enter');
  assert.equal(await evaluate(`document.querySelector('#keyFeedback').textContent`), 'Cipher accepted. Now turn the cabinet key.');
  assert.ok(await evaluate(`document.querySelector('#turnKey')`));
}

async function run() {
  assert.ok(chromePath, 'Chrome is required; set CHROME_PATH if it is not installed in the standard location.');
  server = spawn(process.execPath, ['serve.ts', '--port', String(port)], {
    cwd: root, stdio: 'ignore', windowsHide: true,
  });
  await waitFor(() => new Promise((resolve) => {
    http.get(`http://127.0.0.1:${port}/`, (response) => {
      response.resume();
      response.on('end', () => resolve(response.statusCode === 200));
    }).on('error', () => resolve(false));
  }), 'the local server');

  chrome = spawn(chromePath, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--no-sandbox', '--remote-debugging-port=0', `--user-data-dir=${profileDir}`,
    '--window-size=1280,720', '--force-device-scale-factor=1', `http://127.0.0.1:${port}/`,
  ], { stdio: 'ignore', windowsHide: true });
  await waitFor(() => {
    const portFile = path.join(profileDir, 'DevToolsActivePort');
    if (!existsSync(portFile)) return false;
    debugPort = Number(readFileSync(portFile, 'utf8').split(/\r?\n/, 1)[0]);
    return Number.isInteger(debugPort) && debugPort > 0;
  }, 'Chrome DevTools port');
  await waitFor(() => getJson('/json/version'), 'Chrome DevTools');
  const page = (await getJson('/json/list')).find((target) => target.type === 'page' && target.url.includes(`127.0.0.1:${port}`));
  assert.ok(page, 'The isolated timeout browser should have a game page.');
  socket = new WebSocket(page.webSocketDebuggerUrl);
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const waiter = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) waiter.reject(new Error(message.error.message));
      else waiter.resolve(message);
    }
  });
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  await command('Page.enable');
  await command('Runtime.enable');
  await command('Page.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await command('Page.navigate', { url: `http://127.0.0.1:${port}/` });
  await waitFor(() => evaluate(`document.readyState === 'complete' && document.querySelector('.room-art')?.naturalWidth > 0`), 'the game page');

  await playUntilAcceptedCipher();
  assert.notEqual(await evaluate(`document.querySelector('#timer').textContent`), '0:00');
  await evaluate(`window.__staleTurnAction = document.querySelector('#turnKey')`);
  await evaluate(`window.__staleDigitAction = document.querySelector('[data-key="9"]')`);

  // Virtual time is restricted to this isolated expiry test; no screenshot is captured.
  await command('Emulation.setVirtualTimePolicy', {
    policy: 'advance', budget: 610000, maxVirtualTimeTaskStarvationCount: 1000,
  });
  await waitFor(() => evaluate(`document.querySelector('#timer').textContent === '0:00' &&
    document.querySelector('#modalContent h2')?.textContent === 'The sky has gone dark'`), 'the terminal timeout state');
  await assertTerminalFailure();
  await command('Emulation.setVirtualTimePolicy', { policy: 'pauseIfNetworkFetches' });
  await click('[data-action="restart"]');
  await waitFor(() => evaluate(`document.querySelector('#timer')?.textContent === '10:00' &&
    !document.querySelector('#modal').classList.contains('open')`), 'restart to return to a fresh game');
  assert.equal(await evaluate(`document.querySelector('#roomStatus').textContent`), 'THE NIGHT WATCH');
  assert.equal(await evaluate(`document.querySelector('#room').classList.contains('victorious')`), false);
  console.log('PASS: isolated virtual-time expiry is terminal; stale accepted-key action, mouse, keyboard, hints, inventory and restart behave correctly. No screenshots captured.');
}

async function assertTerminalFailure() {
  assert.equal(await evaluate(`document.querySelector('#roomStatus').textContent`), 'THE WATCH HAS ENDED');
  assert.equal(await evaluate(`document.querySelector('#room').classList.contains('victorious')`), false);
  assert.equal(await evaluate(`document.querySelector('#victoryRibbon').classList.contains('visible')`), false);
  assert.equal(await evaluate(`document.querySelector('#closeModal').hidden`), true);
  assert.equal(await evaluate(`document.querySelector('#hintButton').disabled`), true);
  assert.equal(await evaluate(`document.querySelector('#hintCopy').textContent`), 'The watch has ended.');
  assert.equal(await evaluate(`document.querySelector('[data-action="desk"]').disabled`), true);
  assert.equal(await evaluate(`document.querySelector('[data-item="cabinet-key"]').disabled`), true);
  assert.equal(await evaluate(`document.querySelector('.item-card[aria-pressed="true"]')`), null);

  await click('[data-action="desk"]');
  await click('[data-item="cabinet-key"]');
  await click('#hintButton');
  assert.equal(await evaluate(`document.querySelector('#roomStatus').textContent`), 'THE WATCH HAS ENDED');
  assert.equal(await evaluate(`document.querySelector('#modalContent h2').textContent`), 'The sky has gone dark');
  await evaluate(`window.__staleTurnAction.click()`);
  await evaluate(`window.__staleDigitAction.click()`);
  await press('Escape');
  await press('9');
  await press('Enter');
  assert.equal(await evaluate(`document.querySelector('#modal').classList.contains('open')`), true, 'Escape and Enter cannot dismiss or activate a failed room.');
  await command('Input.dispatchMouseEvent', { type: 'mousePressed', x: 100, y: 100, button: 'left', clickCount: 1 });
  await command('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 100, y: 100, button: 'left', clickCount: 1 });
  await wait(60);
  assert.equal(await evaluate(`document.querySelector('#modal').classList.contains('open')`), true, 'The failure dialog cannot close through its backdrop.');
  assert.equal(await evaluate(`document.querySelector('#room').classList.contains('victorious')`), false, 'A detached key action cannot win after expiry.');
  await wait(500);
  assert.equal(await evaluate(`document.querySelector('#timer').textContent`), '0:00', 'The expired clock must remain stopped.');
}

async function cleanup() {
  if (socket && socket.readyState === WebSocket.OPEN) {
    try { await command('Browser.close'); } catch {}
    socket.close();
  }
  if (chrome && chrome.exitCode === null) {
    await Promise.race([new Promise((resolve) => chrome.once('exit', resolve)), wait(2000)]);
    if (chrome.exitCode === null) {
      chrome.kill();
      await Promise.race([new Promise((resolve) => chrome.once('exit', resolve)), wait(5000)]);
    }
  }
  if (server && server.exitCode === null) server.kill();
  if (existsSync(profileDir)) rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
}

run().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
}).finally(cleanup);
