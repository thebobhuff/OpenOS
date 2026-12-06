import { spawn } from 'node:child_process';
import { readFile, readFileSync, renameSync, watchFile, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { askMuse, museStatus } from './muse-bridge.mjs';
import { saveWeather, searchWeather, weatherForecast, weatherSettings } from './weather-service.mjs';
import { bootUpdate, checkUpdate, confirmUpdate, failUpdate, readPublisherKey, rollbackUpdate, selectUpdateChannel,
  serveRelease, stageUpdate, trustUpdateKey, updateStatus } from './updates.mjs';
import { closeSharing, operatorStatus, publishFromPreview, startSharing, stopSharing } from './release-operator.mjs';
import { probeWatch } from './watch-probe.mjs';

const root = new URL('../', import.meta.url);
const port = Number(process.env.GALAXY_PREVIEW_PORT || 4174);
const pages = new Map([
  ['/', ['preview/index.html', 'text/html; charset=utf-8']],
  ['/preview.css', ['preview/preview.css', 'text/css; charset=utf-8']],
  ['/preview.js', ['preview/preview.js', 'text/javascript; charset=utf-8']],
  ['/faces.css', ['preview/faces.css', 'text/css; charset=utf-8']],
  ['/faces.js', ['preview/faces.js', 'text/javascript; charset=utf-8']],
  ['/bluetooth.js', ['preview/bluetooth.js', 'text/javascript; charset=utf-8']],
  ['/muse.js', ['preview/muse.js', 'text/javascript; charset=utf-8']],
  ['/voice-note.js', ['preview/voice-note.js', 'text/javascript; charset=utf-8']],
  ['/weather.js', ['preview/weather.js', 'text/javascript; charset=utf-8']],
  ['/updates.js', ['preview/updates.js', 'text/javascript; charset=utf-8']],
  ['/release-controls.js', ['preview/release-controls.js', 'text/javascript; charset=utf-8']],
  ['/boot.css', ['preview/boot.css', 'text/css; charset=utf-8']],
  ['/fonts.css', ['preview/fonts.css', 'text/css; charset=utf-8']],
  ['/fonts.js', ['preview/fonts.js', 'text/javascript; charset=utf-8']],
  ['/fonts/barlow-condensed-700.woff2', ['preview/fonts/barlow-condensed-700.woff2', 'font/woff2']],
  ['/fonts/space-grotesk.woff2', ['preview/fonts/space-grotesk.woff2', 'font/woff2']],
  ['/fonts/ibm-plex-mono-400.woff2', ['preview/fonts/ibm-plex-mono-400.woff2', 'font/woff2']],
  ['/hardware.js', ['preview/hardware.js', 'text/javascript; charset=utf-8']],
  ['/watch7.mjs', ['preview/watch7.mjs', 'text/javascript; charset=utf-8']],
]);
const preference = new URL('.watch-face', root);
const preferenceTemporary = new URL('.watch-face.tmp', root);
const clients = new Set();
let state = { phase: 'booting' };
let guest;
let restartPending = false;
let restartTimer;
let watchdog;
let buildLog = '';
let preferredFace = 'meridian';
try {
  const saved = readFileSync(preference, 'utf8').trim();
  if (/^[a-z]+$/.test(saved)) preferredFace = saved;
} catch (error) {
  if (error.code !== 'ENOENT') console.warn('Could not read the watch face preference:', error.message);
}

function broadcast(event, message) {
  const data = `event: ${event}\ndata: ${JSON.stringify(message)}\n\n`;
  for (const client of clients) {
    if (client.writableLength > 64 * 1024) client.destroy();
    else client.write(data);
  }
}

function publish(next) {
  state = next;
  broadcast('watch', state);
}

function boot() {
  restartPending = false;
  buildLog = '';
  publish({ phase: 'booting' });
  const slot = bootUpdate();
  const args = ['--no-print-directory', '-s', 'run-preview', `WATCH_FACE=${preferredFace}`];
  if (slot.path) args.push(`WATCH_INITRAMFS=${slot.path}`);
  const process = spawn('make', args, {
    cwd: root,
    detached: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  guest = process;
  let failure;
  let confirmation;
  let display;
  let hardware;
  process.once('error', (error) => { failure = error.message; });
  process.stdin.on('error', () => {});
  const log = (line) => { buildLog = (buildLog + line + '\n').slice(-4000); };
  const serial = createInterface({ input: process.stdout });
  createInterface({ input: process.stderr }).on('line', log);
  serial.on('line', (line) => {
    if (restartPending) return;
    if (line === 'Powering off') {
      publish({ phase: 'stopping' });
      return;
    }
    if (line === '@boot\tBobOS') {
      publish({ phase: 'booting', bobos: true });
      return;
    }
    if (line.startsWith('@display\t')) {
      const [, remaining, wrist, reason, battery, charging] = line.split('\t');
      display = { remaining: Number(remaining), wrist: wrist === '1', reason };
      if (battery !== undefined) {
        display.battery = Number(battery);
        display.charging = charging === '1';
      }
      return;
    }
    if (line.startsWith('@hardware\t')) {
      const [, page, ax, ay, az, gx, gy, gz, movement, raises, gps, lux, pressure, heart,
        battery, charging, inputs, panel, wifi, ble, nfc, ram, uptime] = line.split('\t');
      hardware = {
        page: +page, acceleration: [+ax, +ay, +az], rotation: [+gx, +gy, +gz], movement,
        raises: +raises, gps: gps === '1', lux: +lux, pressure: +pressure, heart: +heart, battery: +battery,
        charging: charging === '1', inputs: +inputs, panel: panel === '1',
        wifi: wifi === '1', bluetooth: +ble, nfc: nfc === '1', ram: +ram, uptime: +uptime,
      };
      return;
    }
    const [marker, screen, brightness, clock12, first, second, third, fourth, fifth] = line.split('\t');
    if (marker !== '@watch') {
      log(line);
      return;
    }
    const next = { phase: 'running', screen, brightness: Number(brightness), clock12: clock12 === '1' };
    if (display) next.display = display;
    switch (screen) {
      case 'clock':
      case 'faces':
        Object.assign(next, { time: first, date: second, meridiem: third, face: fourth });
        if (/^[a-z]+$/.test(fourth || '') && fourth !== preferredFace) {
          preferredFace = fourth;
          try {
            writeFileSync(preferenceTemporary, `${preferredFace}\n`, 'utf8');
            renameSync(preferenceTemporary, preference);
          } catch (error) {
            console.warn('Could not save the watch face preference:', error.message);
          }
        }
        break;
      case 'system':
        Object.assign(next, { kernel: first, architecture: second, uptime: Number(third) });
        break;
      case 'timer':
        Object.assign(next, { seconds: Number(first), timerStatus: second, preset: Number(third) });
        break;
      case 'stopwatch':
        Object.assign(next, { tenths: Number(first), timing: second === '1' });
        break;
      case 'connectivity':
        Object.assign(next, { bluetooth: first === '1', nfc: second === '1', wifi: third === '1' });
        break;
      case 'bluetooth':
        Object.assign(next, { enabled: first === '1', link: second });
        break;
      case 'nfc':
        Object.assign(next, { enabled: first === '1', tagType: second, tagValue: third });
        break;
      case 'wifi':
        Object.assign(next, { wifiStatus: first, network: Number(second), networks: [third, fourth, fifth] });
        break;
      case 'menu':
      case 'display':
      case 'muse':
      case 'weather':
      case 'updates':
        break;
      case 'hardware':
      case 'hardware-detail':
        next.hardware = hardware;
        break;
      default:
        log(line);
        return;
    }
    clearTimeout(watchdog);
    if (slot.trial && !confirmation) {
      confirmation = confirmUpdate(slot.trial).catch(() => {
        failUpdate(slot.trial);
        restart();
      });
    }
    publish(next);
  });
  watchdog = setTimeout(() => {
    failure = 'Guest did not start within 60 seconds.';
    stopGuest();
  }, 60_000);
  process.once('close', async (code) => {
    clearTimeout(watchdog);
    await confirmation;
    guest = undefined;
    if (slot.trial && bootUpdate().trial === slot.trial) {
      failUpdate(slot.trial);
      boot();
    } else if (restartPending) {
      boot();
    } else if (code === 0 && state.phase === 'stopping') {
      publish({ phase: 'off' });
    } else {
      publish({
        phase: 'error',
        message: [failure || `Guest stopped (exit ${code ?? 'signal'}).`, buildLog.trim()]
          .filter(Boolean).join('\n'),
      });
    }
  });
}

function stopGuest() {
  if (guest?.pid) {
    try {
      process.kill(-guest.pid, 'SIGTERM');
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }
}

function restart() {
  if (!guest) {
    boot();
    return;
  }
  restartPending = true;
  publish({ phase: 'booting' });
  stopGuest();
}

const actions = new Map([
  ['open-installer', 'wm0'],
  ['menu', 'm'], ['system', 's'], ['back', 'b'], ['power', 'q'],
  ['faces', 'v'], ['choice-1', '1'], ['choice-2', '2'], ['choice-3', '3'],
  ['choice-4', '4'], ['choice-5', '5'], ['choice-6', '6'], ['choice-7', '7'],
  ['choice-8', '8'], ['choice-9', '9'], ['choice-10', '0'], ['choice-11', '-'], ['choice-12', '='],
  ['toggle-timing', 'x'], ['reset-timing', 'r'], ['clock-format', 'f'],
  ['toggle-radio', 'x'], ['simulate-ble', 'y'], ['ble-linked', '+'], ['ble-lost', '!'],
  ['wifi-scan', 'y'], ['wifi-disconnect', 'r'],
  ['raise-wrist', '~'], ['jostle-wrist', '*'], ['wake-display', 'w'], ['wrist-wake', 't'], ['hardware-test', 'x'],
]);

async function handleReleaseControls(request, response) {
  function reply(code, body) {
    response.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify(body));
  }
  const action = request.url.slice('/updates/operator/'.length);
  if (request.method === 'GET' && action === 'status') {
    try {
      return reply(200, await operatorStatus(port));
    } catch {
      return reply(500, { message: 'Release tools are unavailable.' });
    }
  }
  if (request.method === 'GET' && action === 'public-key') {
    const key = await readPublisherKey().catch(() => null);
    if (!key) return response.writeHead(404).end();
    return response.writeHead(200, { 'Content-Type': 'application/x-pem-file',
      'Content-Disposition': 'attachment; filename="bobos-update-public.pem"' }).end(key);
  }
  if (request.method !== 'POST' || request.headers['x-galaxy-preview'] !== '1') {
    return response.writeHead(403).end();
  }
  try {
    const size = Number(request.headers['content-length']);
    if (!Number.isInteger(size) || size < 2 || size > 4096) return response.writeHead(400).end();
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks));
    switch (action) {
      case 'publish': await publishFromPreview(body.version, port); break;
      case 'channel': await selectUpdateChannel(body.url); break;
      case 'trust': await trustUpdateKey(body.pem); break;
      case 'share': await startSharing(body.address, body.port); break;
      case 'stop': await stopSharing(); break;
      default: return response.writeHead(404).end();
    }
    return reply(200, await operatorStatus(port));
  } catch (error) {
    return reply(400, { message: error.message });
  }
}

async function handleUpdate(request, response) {
  function reply(code, data) {
    response.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify(data));
  }
  if (request.method === 'GET' && request.url === '/updates/status') return reply(200, updateStatus());
  if (request.method !== 'POST' || request.headers['x-galaxy-preview'] !== '1') {
    return response.writeHead(403).end();
  }
  if (state.phase !== 'running' || state.screen !== 'updates') return reply(409, updateStatus());
  try {
    if (request.url === '/updates/check') return reply(200, await checkUpdate(port));
    if (request.url === '/updates/install') {
      if (await stageUpdate(port)) restart();
      return reply(200, updateStatus());
    }
    if (request.url === '/updates/rollback') {
      if (await rollbackUpdate()) restart();
      return reply(200, updateStatus());
    }
    return response.writeHead(404).end();
  } catch {
    return reply(500, { ...updateStatus(), status: 'offline' });
  }
}

async function handleWeather(request, response, url) {
  function reply(code, data) {
    response.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify(data));
  }
  try {
    if (request.method === 'GET' && url.pathname === '/weather/settings') return reply(200, weatherSettings());
    if (request.method === 'GET' && url.pathname === '/weather/forecast') return reply(200, await weatherForecast());
    if (request.method === 'GET' && url.pathname === '/weather/search') {
      const query = (url.searchParams.get('q') || '').trim();
      if (query.length < 2 || query.length > 80) return reply(400, { error: 'Enter a city name.' });
      return reply(200, await searchWeather(query));
    }
    if (request.method === 'POST' && url.pathname === '/weather/settings') {
      if (request.headers['x-galaxy-preview'] !== '1') return response.writeHead(403).end();
      const size = Number(request.headers['content-length']);
      if (!Number.isInteger(size) || size < 1 || size > 2048) return response.writeHead(400).end();
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      return reply(200, await saveWeather(JSON.parse(Buffer.concat(chunks))));
    }
    return response.writeHead(404).end();
  } catch (error) {
    if (error instanceof SyntaxError || (error instanceof TypeError && request.method === 'POST'))
      return reply(400, { error: 'Invalid settings.' });
    return reply(503, { error: 'Weather is unavailable.' });
  }
}

async function injectNdef(request, response) {
  const size = Number(request.headers['content-length']);
  if (!Number.isInteger(size) || size < 1 || size > 128) {
    response.writeHead(413).end();
    return;
  }
  const chunks = [];
  try {
    for await (const chunk of request) chunks.push(chunk);
  } catch {
    return;
  }
  if (state.phase !== 'running' || state.screen !== 'nfc' || !state.enabled || !guest?.stdin.writable) {
    response.writeHead(409).end();
    return;
  }
  guest.stdin.write(`@${Buffer.concat(chunks).toString('hex')}\n`);
  response.writeHead(204).end();
}

async function handleMuse(request, response) {
  function reply(code, data) {
    response.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify(data));
  }
  if (request.method === 'GET' && request.url === '/muse/status') {
    reply(200, await museStatus());
    return;
  }
  const voice = request.url === '/muse/voice';
  if (request.method !== 'POST' || (!voice && request.url !== '/muse/message')) {
    response.writeHead(404).end();
    return;
  }
  if (request.headers['x-galaxy-preview'] !== '1') {
    response.writeHead(403).end();
    return;
  }
  const size = Number(request.headers['content-length']);
  if (!Number.isInteger(size) || size < (voice ? 46 : 1) || size > (voice ? 960044 : 2048)) {
    reply(400, { status: 'invalid' });
    return;
  }
  const chunks = [];
  try {
    for await (const chunk of request) chunks.push(chunk);
  } catch {
    return;
  }
  const body = Buffer.concat(chunks);
  const message = voice ? '' : body.toString('utf8').trim();
  if ((!voice && (!message || message.length > 280)) ||
      (voice && (body.toString('ascii', 0, 4) !== 'RIFF' || body.toString('ascii', 8, 12) !== 'WAVE'))) {
    reply(400, { status: 'invalid' });
    return;
  }
  if (state.phase !== 'running' || state.screen !== 'muse') {
    reply(409, { status: 'closed' });
    return;
  }
  const result = await askMuse(message, voice ? body : undefined);
  reply(result.status === 'busy' ? 409 : 200, result);
}

const server = createServer((request, response) => {
  const localHosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (!localHosts.includes(request.headers.host)) {
    response.writeHead(403).end();
    return;
  }
  response.setHeader('Cache-Control', 'no-store');
  if (request.method === 'POST' && request.url === '/watch/probe') {
    if (request.headers['x-galaxy-preview'] !== '1') {
      response.writeHead(403).end();
      return;
    }
    void probeWatch().then((result) => response
      .writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
      .end(JSON.stringify(result)));
    return;
  }
  if (request.url.startsWith('/release/')) {
    void serveRelease(request, response);
    return;
  }
  if (request.url.startsWith('/updates/operator/')) {
    void handleReleaseControls(request, response);
    return;
  }
  if (request.url.startsWith('/updates/')) {
    void handleUpdate(request, response);
    return;
  }
  if (request.url.startsWith('/weather/')) {
    void handleWeather(request, response, new URL(request.url, 'http://localhost'));
    return;
  }
  if (request.url.startsWith('/muse/')) {
    void handleMuse(request, response);
    return;
  }
  if (request.method === 'POST' && request.url === '/nfc/ndef') {
    if (request.headers['x-galaxy-preview'] !== '1') response.writeHead(403).end();
    else void injectNdef(request, response);
    return;
  }
  if (request.method === 'GET' && request.url === '/events') {
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    response.write(`event: watch\ndata: ${JSON.stringify(state)}\n\n`);
    clients.add(response);
    response.on('close', () => clients.delete(response));
    return;
  }
  if (request.method === 'POST' && request.url.startsWith('/control/')) {
    if (request.headers['x-galaxy-preview'] !== '1') {
      response.writeHead(403).end();
      return;
    }
    const action = request.url.slice('/control/'.length);
    if (action === 'restart' || (action === 'power' && state.phase === 'off')) {
      restart();
      response.writeHead(204).end();
    } else if (actions.has(action) && state.phase === 'running' && guest?.stdin.writable) {
      guest.stdin.write(actions.get(action));
      response.writeHead(204).end();
    } else {
      response.writeHead(actions.has(action) ? 409 : 404).end();
    }
    return;
  }
  const page = request.method === 'GET' && pages.get(request.url);
  if (!page) {
    response.writeHead(404).end();
    return;
  }
  const [file, type] = page;
  readFile(new URL(file, root), (error, content) => {
    if (error) response.writeHead(500).end('Preview file unavailable');
    else response.writeHead(200, { 'Content-Type': type }).end(content);
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`BobOS emulator · http://localhost:${port}`);
  boot();
  for (const file of ['src/init.c', 'src/ndef.c', 'src/ndef.h', 'Makefile', 'tools/unpack-kernel.py']) {
    watchFile(fileURLToPath(new URL(file, root)), { interval: 350 }, () => {
      clearTimeout(restartTimer);
      restartTimer = setTimeout(restart, 250);
    });
  }
  for (const [file] of pages.values()) {
    watchFile(fileURLToPath(new URL(file, root)), { interval: 350 }, () => broadcast('reload', null));
  }
});

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.once(signal, () => {
    closeSharing();
    stopGuest();
    process.exit();
  });
}
