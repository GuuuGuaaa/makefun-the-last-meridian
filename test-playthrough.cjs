const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const puzzleRules = require('./game/src/puzzle-rules.js');

const root = __dirname;
const screenshotDir = path.join(root, 'screenshots');
const serverPort = 18000 + (process.pid % 1000);
let debugPort = 0;
const profileDir = path.join(root, `.test-profile-${process.pid}`);
const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  `${process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)'}\\Google\\Chrome\\Application\\chrome.exe`,
];
const chromePath = chromeCandidates.find((candidate) => candidate && existsSync(candidate));
let server;
let chrome;
let socket;
let nextId = 0;
const pending = new Map();
const pageErrors = [];
const resourceUrls = [];

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function getJson(port, route) {
  return new Promise((resolve, reject) => {
    http.get({ hostname: '127.0.0.1', port, path: route }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => body += chunk);
      response.on('end', () => {
        try {
          resolve(JSON.parse(body));
        } catch (error) {
          reject(error);
        }
      });
    }).on('error', reject);
  });
}

async function waitFor(check, label, timeout = 15000) {
  const deadline = Date.now() + timeout;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const result = await check();
      if (result) return result;
    } catch (error) {
      lastError = error;
    }
    await wait(100);
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

function command(method, params = {}) {
  const id = ++nextId;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

function jpegDimensions(bytes) {
  assert.equal(bytes[0], 0xff, 'Screenshot must be a JPEG.');
  assert.equal(bytes[1], 0xd8, 'Screenshot must be a JPEG.');
  let offset = 2;
  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1];
    offset += 2;
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    const segmentLength = bytes.readUInt16BE(offset);
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      return { width: bytes.readUInt16BE(offset + 5), height: bytes.readUInt16BE(offset + 3) };
    }
    offset += segmentLength;
  }
  throw new Error('Could not read the JPEG dimensions.');
}

async function evaluate(expression) {
  const response = await command('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (response.result.exceptionDetails) {
    throw new Error(response.result.exceptionDetails.exception?.description || response.result.exceptionDetails.text);
  }
  return response.result.result.value;
}

async function click(selector) {
  const bounds = await evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!element) throw new Error('Missing selector: ' + ${JSON.stringify(selector)});
    const rect = element.getBoundingClientRect();
    if (!rect.width || !rect.height) throw new Error('Not visible: ' + ${JSON.stringify(selector)});
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`);
  await command('Input.dispatchMouseEvent', { type: 'mousePressed', x: bounds.x, y: bounds.y, button: 'left', clickCount: 1 });
  await command('Input.dispatchMouseEvent', { type: 'mouseReleased', x: bounds.x, y: bounds.y, button: 'left', clickCount: 1 });
  await wait(210);
}

async function clickPoint(x, y) {
  await command('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await command('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  await wait(210);
}

async function press(key) {
  const digit = /^[0-9]$/.test(key);
  const code = digit ? `Digit${key}` : key;
  const virtualCode = digit ? 48 + Number(key) : key === 'Enter' ? 13 : key === 'Escape' ? 27 : 8;
  await command('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key,
    code,
    text: digit ? key : undefined,
    unmodifiedText: digit ? key : undefined,
    windowsVirtualKeyCode: virtualCode,
  });
  await command('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key,
    code,
    windowsVirtualKeyCode: virtualCode,
  });
  await wait(100);
}

async function capture(name) {
  const response = await command('Page.captureScreenshot', {
    format: 'jpeg',
    quality: 88,
    fromSurface: true,
    captureBeyondViewport: false,
  });
  const bytes = Buffer.from(response.result.data, 'base64');
  assert.ok(bytes.length <= 262144, `${name} exceeds 256 KiB (${bytes.length})`);
  assert.deepEqual(jpegDimensions(bytes), { width: 1280, height: 720 }, `${name} must be 1280×720.`);
  writeFileSync(path.join(screenshotDir, name), bytes);
  return bytes.length;
}

async function assertText(selector, expected) {
  const text = await evaluate(`document.querySelector(${JSON.stringify(selector)})?.innerText || ''`);
  assert.ok(text.toLocaleLowerCase().includes(expected.toLocaleLowerCase()), `${selector} should contain "${expected}", received "${text}"`);
}

async function run() {
  require('./test-puzzle-rules.cjs');
  assert.deepEqual(puzzleRules.deriveExitCipher([4, 8, 2]), [9, 3, 5]);
  assert.ok(chromePath, 'Chrome is required; set CHROME_PATH if it is not installed in the default Windows location.');
  mkdirSync(screenshotDir, { recursive: true });
  server = spawn(process.execPath, ['serve.ts', '--port', String(serverPort)], {
    cwd: root,
    stdio: 'ignore',
    windowsHide: true,
  });
  await waitFor(async () => {
    const response = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${serverPort}/`, (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      }).on('error', reject);
    });
    return response === 200;
  }, 'the local static game server');

  chrome = spawn(chromePath, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--no-sandbox',
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
    '--window-size=1280,720',
    '--force-device-scale-factor=1',
    `http://127.0.0.1:${serverPort}/`,
  ], { stdio: 'ignore', windowsHide: true });
  await waitFor(() => {
    const portFile = path.join(profileDir, 'DevToolsActivePort');
    if (!existsSync(portFile)) return false;
    debugPort = Number(readFileSync(portFile, 'utf8').split(/\r?\n/, 1)[0]);
    return Number.isInteger(debugPort) && debugPort > 0;
  }, 'Chrome DevTools port');
  await waitFor(() => getJson(debugPort, '/json/version'), 'Chrome DevTools');
  const targets = await getJson(debugPort, '/json/list');
  const page = targets.find((target) => target.type === 'page' && target.url.includes(`127.0.0.1:${serverPort}`));
  assert.ok(page, 'The local escape room page should open in Chrome.');
  socket = new WebSocket(page.webSocketDebuggerUrl);
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Network.requestWillBeSent') resourceUrls.push(message.params.request.url);
    if (message.method === 'Runtime.exceptionThrown') {
      pageErrors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    }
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
  await command('Network.enable');
  await command('Page.setDeviceMetricsOverride', {
    width: 1280, height: 720, deviceScaleFactor: 1, mobile: false,
  });
  await command('Page.navigate', { url: `http://127.0.0.1:${serverPort}/` });
  await waitFor(() => evaluate(`document.readyState === 'complete' && document.querySelector('.room-art')?.naturalWidth > 0`), 'the authored room illustration');
  assert.equal(await evaluate('window.innerWidth'), 1280);
  assert.equal(await evaluate('window.innerHeight'), 720);
  assert.equal(await evaluate(`document.querySelector('#timer').textContent`), '10:00');
  assert.equal(await evaluate(`document.querySelector('#modal').classList.contains('open')`), false);
  assert.equal(await evaluate(`document.querySelector('#room').classList.contains('chart-revealed')`), false);
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('.chart-reveal')).display`), 'none');
  assert.equal(await evaluate(`document.querySelector('#chartReveal').textContent.trim()`), '', 'Chart values must not exist in the DOM before lens discovery.');
  assert.equal(await evaluate(`document.querySelector('#chartReveal').getAttribute('aria-hidden')`), 'true');
  assert.notEqual(await evaluate(`document.querySelector('.room-art').getAttribute('aria-label')?.includes('482') ?? false`), true);
  assert.equal(await evaluate(`document.querySelector('.room-art').getAttribute('title')`), null);
  const authoredSvg = readFileSync(path.join(root, 'game', 'assets', 'observatory.svg'), 'utf8');
  const svgText = [...authoredSvg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/gi)].map((match) => match[1]).join(' ');
  assert.doesNotMatch(svgText, /(?:^|\D)482(?:$|\D)|(?:^|\D)935(?:$|\D)/,
    'The authored SVG must not contain either secret sequence as text.');
  assert.equal(await evaluate(`Array.from(document.querySelectorAll('[aria-label], [title]'))
    .some(node => /(?:482|935)/.test((node.getAttribute('aria-label') || '') + (node.getAttribute('title') || '')))`), false,
    'Accessible names and tooltips must not expose either combination before the lens is used.');
  assert.equal(await evaluate(`document.body.innerText.includes('935')`), false);
  assert.ok(Number(await evaluate(`getComputedStyle(document.querySelector('#illustratedKey')).opacity`)) > 0);
  for (const label of ['IV', 'SUNBURST LOCK', 'CHART', 'LENS-READ FAINT INK', 'DIAL', '3 WHEELS', 'KEYPAD', '3 PINS + KEY']) {
    assert.ok(await evaluate(`document.querySelector('.puzzle-etches').innerText.includes(${JSON.stringify(label)})`), `The room engraving should identify ${label}.`);
  }
  const captures = [];

  // Confirm the exit refuses interaction until its clues and physical key are discovered.
  await click('[data-action="door"]');
  await assertText('#modalContent', 'Two safeguards');
  assert.equal(await evaluate(`document.querySelector('#codeDisplay')`), null);
  await click('#closeModal');
  await click('[data-action="desk"]');
  await assertText('#modalContent', 'small lock');
  await click('#closeModal');
  await click('[data-action="cabinet"]');
  await assertText('#modalContent', 'three numbered wheels');
  assert.equal(await evaluate(`document.querySelector('[data-wheel]')`), null);
  await click('#closeModal');
  await click('[data-action="chart"]');
  await assertText('#modalContent', 'too small to read');
  assert.equal(await evaluate(`document.querySelector('#modalContent').innerText.includes('4')`), false);
  await click('#closeModal');
  assert.equal(await evaluate(`document.querySelector('#hintButton').disabled`), true, 'Hints must remain unavailable before 40 seconds.');

  // Discover the shelf key, unlock drawer IV, then compose the cover before revealing the chart.
  await click('[data-action="shelf"]');
  await assertText('#modalContent', 'Key in plain sight');
  await wait(350);
  assert.equal(await evaluate(`document.querySelector('#room').classList.contains('key-discovered')`), true);
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('#illustratedKey')).opacity`), '0');
  await click('[data-close]');
  await waitFor(() => evaluate(`document.querySelector('#hintButton').disabled === false`), 'the keeper note to unlock after 40 seconds', 45000);
  await click('#hintButton');
  await assertText('#modalContent', 'sunburst key');
  assert.equal(await evaluate(`document.querySelector('#modalContent').innerText.includes('935')`), false);
  await press('Escape');
  await click('[data-item="brass-key"]');
  await click('[data-action="desk"]');
  await assertText('#modalContent', 'A lens for the small print');
  assert.ok(await evaluate(`document.querySelector('[data-item="lens"]')`));
  await click('#closeModal');
  await click('[data-item="lens"]');
  await click('[data-item="lens"]');
  await command('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 80, y: 30 });
  assert.equal(await evaluate(`document.querySelector('#room').classList.contains('chart-revealed')`), false);
  assert.ok(await evaluate(`document.querySelector('[data-item="lens"] .item-name strong').textContent === 'Brass lens'`));
  captures.push({ name: '1-cover.jpg', bytes: await capture('1-cover.jpg') });
  await command('Page.setDeviceMetricsOverride', { width: 768, height: 480, deviceScaleFactor: 1, mobile: false });
  assert.equal(await evaluate('window.innerWidth'), 768);
  assert.equal(await evaluate('window.innerHeight'), 480);
  assert.equal(await evaluate('document.documentElement.scrollWidth'), 768, 'The judge-sized cover must not overflow horizontally.');
  assert.ok(Number.parseFloat(await evaluate(`getComputedStyle(document.querySelector('[data-item="lens"] .item-name small')).fontSize`)) >= 10,
    'The found object must remain legible in the 768×480 judge layout.');
  assert.ok(Number.parseFloat(await evaluate(`getComputedStyle(document.querySelector('.etch-chart')).fontSize`)) >= 9);
  await command('Page.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

  // Only the selected lens on the chart exposes the clue.
  await click('[data-item="lens"]');
  await click('[data-action="chart"]');
  assert.equal(await evaluate(`document.querySelector('#room').classList.contains('chart-revealed')`), true);
  assert.equal(await evaluate(`document.querySelector('#chartReveal').getAttribute('aria-hidden')`), 'false');
  assert.equal(await evaluate(`document.querySelector('#chartReveal').textContent.replace(/\\s+/g, ' ').trim()`), '4 8 2 FOLLOW THE GOLD THREAD');
  await assertText('#modalContent', '4');
  await assertText('#modalContent', '8');
  await assertText('#modalContent', '2');
  await click('[data-close]');

  // Show a real, incomplete dial attempt with its chart context; never publish the solved wheel setting.
  await click('[data-action="cabinet"]');
  await click('[data-wheel="0"] [data-step="up"]');
  assert.equal(await evaluate(`Array.from(document.querySelectorAll('.dial-column output')).map(node => node.textContent).join('')`), '100');
  captures.push({ name: '2-meridian-dial.jpg', bytes: await capture('2-meridian-dial.jpg') });
  for (const [wheel, count] of [[0, 3], [1, 8], [2, 2]]) {
    for (let index = 0; index < count; index += 1) await click(`[data-wheel="${wheel}"] [data-step="up"]`);
  }
  for (const [wheel, expected] of [[0, '4'], [1, '8'], [2, '2']]) {
    assert.equal(await evaluate(`document.querySelector('[data-wheel="${wheel}"] output').textContent`), expected);
  }
  await click('#alignDial');
  await assertText('#modalContent', 'Two objects, one new clue');
  assert.ok(await evaluate(`document.querySelector('[data-item="orbit-token"]')`));
  assert.ok(await evaluate(`document.querySelector('[data-item="cabinet-key"]')`));
  assert.equal(await evaluate(`document.querySelector('#room').classList.contains('cabinet-open')`), true);
  await press('Escape');

  // Read the physical token's cyclic order rule, then operate the separate exit cipher.
  await click('[data-item="orbit-token"]');
  await click('[data-action="door"]');
  await assertText('#modalContent', 'Carry the orbit onward');
  await assertText('#modalContent', 'carry the first bearing to the end');
  await assertText('#modalContent', 'advance every bearing one tick');
  assert.equal(await evaluate(`document.querySelector('.token-rule-art svg') !== null`), true);
  assert.equal(await evaluate(`document.querySelector('#modalContent').innerText.includes('935')`), false, 'The token must teach its transformation, not reveal the answer.');
  await click('#openCipher');
  assert.equal(await evaluate(`document.querySelector('.token-rule-art svg') !== null`), true, 'Keep the discovered artifact visible with its keypad rule.');
  assert.equal(await evaluate(`document.querySelector('#codeDisplay').textContent.trim()`), '— — —');
  assert.equal(await evaluate(`document.querySelector('#modalContent').innerText.includes('935')`), false);
  captures.push({ name: '3-exit-cipher.jpg', bytes: await capture('3-exit-cipher.jpg') });
  for (const digit of '000') await press(digit);
  await press('Enter');
  await assertText('#keyFeedback', 'pins do not align');
  await click('[data-key="clear"]');
  for (const digit of '593') await press(digit);
  await press('Enter');
  await assertText('#keyFeedback', 'Rotate the order');
  await click('[data-key="clear"]');
  for (const digit of '935') await press(digit);
  assert.equal(await evaluate(`document.querySelector('#codeDisplay').textContent.trim()`), '9 3 5');
  await press('Enter');
  await assertText('#keyFeedback', 'Cipher accepted');
  assert.ok(await evaluate(`document.querySelector('#turnKey')`));
  await click('#closeModal');
  await click('[data-action="door"]');
  assert.equal(await evaluate(`document.querySelector('#codeDisplay').textContent.trim()`), '9 3 5', 'Reopening an accepted cipher must retain its accepted state.');
  assert.ok(await evaluate(`document.querySelector('#turnKey')`), 'The cabinet-key action must survive close-and-reopen.');
  await press('Escape');
  assert.equal(await evaluate(`document.querySelector('#modal').classList.contains('open')`), false);
  await click('[data-action="door"]');
  assert.ok(await evaluate(`document.querySelector('#turnKey')`));
  await clickPoint(100, 100);
  assert.equal(await evaluate(`document.querySelector('#modal').classList.contains('open')`), false, 'Clicking outside should close the accepted keypad.');
  await click('[data-action="door"]');
  assert.ok(await evaluate(`document.querySelector('#turnKey')`));
  await press('Enter');
  assert.equal(await evaluate(`document.querySelector('#room').classList.contains('victorious')`), true);
  assert.equal(await evaluate(`document.querySelector('#victoryRibbon').classList.contains('visible')`), true);
  assert.notEqual(await evaluate(`getComputedStyle(document.querySelector('#doorOpenState')).display`), 'none');
  await assertText('#roomStatus', 'THE DOOR IS OPEN');
  assert.equal(await evaluate(`document.querySelector('#chartReveal').textContent.trim()`), '', 'The solved chart must not spoil its bearing sequence in the win image.');
  assert.equal(await evaluate(`document.querySelector('#room').classList.contains('chart-revealed')`), false);
  assert.equal(await evaluate(`document.querySelector('#hintButton').disabled`), true);
  assert.equal(await evaluate(`document.querySelector('#hintCopy').textContent`), 'The door is open. Dawn is waiting.');
  assert.ok(await evaluate(`document.querySelector('[data-item="lens"]')`));
  assert.ok(await evaluate(`document.querySelector('[data-item="orbit-token"]')`));
  const remainingAtWin = await evaluate(`document.querySelector('#timer').textContent`);
  const focusedElementAtWin = await evaluate(`document.activeElement.id || document.activeElement.dataset.action || document.activeElement.tagName`);
  await command('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 80, y: 30 });
  captures.push({ name: '4-dawn.jpg', bytes: await capture('4-dawn.jpg') });

  const localPage = pathToFileURL(path.join(root, 'game', 'index.html')).href;
  await command('Page.navigate', { url: localPage });
  await waitFor(() => evaluate(`document.readyState === 'complete' && document.querySelector('.room-art')?.naturalWidth > 0`), 'the direct offline file page');
  await click('[data-action="shelf"]');
  await assertText('#modalContent', 'Key in plain sight');
  await command('Page.setDeviceMetricsOverride', { width: 768, height: 480, deviceScaleFactor: 1, mobile: false });
  assert.equal(await evaluate('window.innerWidth'), 768);
  assert.equal(await evaluate('window.innerHeight'), 480);
  assert.equal(await evaluate('document.documentElement.scrollWidth'), 768, 'The judge-sized cover must not overflow horizontally.');
  assert.ok(await evaluate(`document.querySelector('.inventory').getBoundingClientRect().width >= 180`));
  assert.ok(resourceUrls.every((url) => url.startsWith('file:') || url.startsWith(`http://127.0.0.1:${serverPort}/`)),
    `Unexpected remote resource request: ${resourceUrls.filter((url) => !url.startsWith('file:') && !url.startsWith(`http://127.0.0.1:${serverPort}/`)).join(', ')}`);
  assert.deepEqual(pageErrors, [], `Browser runtime errors: ${pageErrors.join('; ')}`);
  for (const oldName of ['1-start.jpg', '2-play.jpg', '3-end.jpg', '1-room.jpg', '2-lens.jpg', '3-keypad.jpg']) {
    rmSync(path.join(screenshotDir, oldName), { force: true });
  }
  console.log(JSON.stringify({
    result: 'PASS',
    sequence: 'shelf key → desk lens → lens-revealed chart 482 → dial 482 → orbit token + cabinet key → clockwise order rotation → one tick advance → keypad 935 → turn key',
    wrongCodeRejected: true,
    wrongOrderRejected: true,
    itemPrerequisites: 'PASS (desk, chart, cabinet, and exit are gated before the required discoveries; unit checks cover missing token/key)',
    keyboard: 'Escape, digits, Enter',
    viewport: '1280x720',
    screenshots: captures,
    remainingAtWin,
    focusedElementAtWin,
    browserErrors: pageErrors.length,
    remoteRequests: resourceUrls.filter((url) => /^https?:/.test(url) && !url.startsWith(`http://127.0.0.1:${serverPort}/`)).length,
    directFilePlay: 'PASS',
    coverLayout768x480: 'PASS',
  }, null, 2));
}

async function cleanup() {
  if (socket && socket.readyState === WebSocket.OPEN) {
    try {
      await command('Browser.close');
    } catch {}
    socket.close();
  }
  if (chrome && chrome.exitCode === null) {
    await Promise.race([
      new Promise((resolve) => chrome.once('exit', resolve)),
      wait(2500),
    ]);
    if (chrome.exitCode === null) {
      chrome.kill();
      await Promise.race([
        new Promise((resolve) => chrome.once('exit', resolve)),
        wait(5000),
      ]);
    }
  }
  if (server && server.exitCode === null) server.kill();
  if (existsSync(profileDir)) rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
}

run().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
}).finally(cleanup);
