import { createFaceDisplay } from './faces.js';
import { setupBluetooth } from './bluetooth.js';
import { setupMuse } from './muse.js';
import { setupWeather } from './weather.js';
import { setupUpdates } from './updates.js';
import { setupReleaseControls } from './release-controls.js';
import { setupHardware } from './hardware.js';
import { setupFonts } from './fonts.js';
import { normalizeWatchModel, watch7 } from './watch7.mjs';

const elements = Object.fromEntries(
  [...document.querySelectorAll('[id]')].map((element) => [element.id, element]),
);
const renderFace = createFaceDisplay(elements['current-face'], elements['face-gallery']);
const headers = { 'X-Galaxy-Preview': '1' };
const renderWeather = setupWeather(elements, headers);
const updateControls = setupUpdates(elements, headers);
const renderReleaseControls = setupReleaseControls(elements, headers, updateControls.check);
const renderHardware = setupHardware(elements);
const showFonts = setupFonts(elements);
const renderMuse = setupMuse(elements, headers);
const renderBluetooth = setupBluetooth(elements['ble-host'], elements['ble-host-status'], async (action) => {
  try {
    const result = await fetch(`/control/${action}`, { method: 'POST', headers, keepalive: true });
    return result.ok;
  } catch {
    return false;
  }
});
const buttons = [...document.querySelectorAll('button[data-action], button[data-watch-action]')];
const screens = [...document.querySelectorAll('[data-screen]')];
const batteryIndicator = elements['face-battery'];
const keys = new Map([
  ['m', 'menu'], ['s', 'system'], ['b', 'back'], ['q', 'power'], ['v', 'faces'],
  ['1', 'choice-1'], ['2', 'choice-2'], ['3', 'choice-3'], ['4', 'choice-4'],
  ['5', 'choice-5'], ['6', 'choice-6'], ['7', 'choice-7'], ['8', 'choice-8'],
  ['x', 'toggle-timing'], ['r', 'reset-timing'], ['f', 'clock-format'], ['y', 'simulate-ble'],
  ['w', 'wake-display'], ['~', 'raise-wrist'], ['*', 'jostle-wrist'], ['t', 'wrist-wake'],
  ['9', 'choice-9'], ['0', 'choice-10'], ['-', 'choice-11'], ['=', 'choice-12'],
]);
const statusText = {
  booting: 'Starting guest',
  running: 'Guest running',
  stopping: 'Shutting down',
  off: 'Guest off',
  error: 'Guest error',
  disconnected: 'Connecting to emulator',
};
const idleText = {
  booting: 'Starting BobOS',
  stopping: 'Shutting down',
  off: 'Powered off',
  error: 'Guest could not start',
  disconnected: 'Waiting for emulator',
};
let current = { phase: 'booting' };
let focusScreen = false;
let lastApp;
let bootPreview;

function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

function available(action) {
  if (action === 'restart') return current.phase !== 'disconnected';
  if (action === 'power' && current.phase === 'off') return true;
  if (current.phase !== 'running') return false;
  if (action === 'open-installer') return true;
  if (['wake-display', 'raise-wrist', 'jostle-wrist'].includes(action)) return Boolean(current.display);
  if (current.display?.remaining === 0) return action === 'power';
  const { screen } = current;
  if (action === 'menu') return screen !== 'menu';
  if (action === 'faces') return screen === 'clock';
  if (action === 'system') return current.screen === 'clock';
  if (action === 'back') return screen !== 'clock';
  if (action === 'clock-format') return screen === 'display';
  if (action === 'wrist-wake') return screen === 'display' && Boolean(current.display);
  if (action === 'hardware-test') return screen === 'hardware-detail' && [1, 2, 3, 4, 7].includes(current.hardware?.page);
  if (action === 'toggle-radio') return ['bluetooth', 'nfc', 'wifi'].includes(screen);
  if (action === 'simulate-ble') return screen === 'bluetooth' && current.enabled && current.link !== 'host';
  if (action === 'wifi-scan') return screen === 'wifi' && ['available', 'connected'].includes(current.wifiStatus);
  if (action === 'wifi-disconnect') return screen === 'wifi' && ['joining', 'connected'].includes(current.wifiStatus);
  if (action === 'toggle-timing' || action === 'reset-timing') return screen === 'timer' || screen === 'stopwatch';
  if (action.startsWith('choice-')) {
    const choice = Number(action.slice('choice-'.length));
    if (screen === 'faces') return true;
    if (screen === 'menu') return choice <= 11;
    if (screen === 'hardware') return choice <= 8;
    if (screen === 'connectivity') return choice <= 3;
    if (screen === 'nfc') return choice <= 2 && current.enabled;
    if (choice > 3) return false;
    if (screen === 'wifi') return ['available', 'connected'].includes(current.wifiStatus) &&
      current.network !== choice - 1;
    return screen === 'display' || (screen === 'timer' && current.timerStatus !== 'Running');
  }
  return action === 'power';
}

function duration(seconds) {
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function selectSegment(screen, selected) {
  elements[screen].querySelectorAll('[aria-pressed]').forEach((button, index) => {
    button.setAttribute('aria-pressed', String(index === selected));
  });
}

function render(state) {
  const previousScreen = current.screen;
  current = state;
  const running = state.phase === 'running';
  const awake = running && state.display?.remaining !== 0;
  const sleeping = running && !awake;
  showFonts(running && state.screen === 'display');
  renderWeather(running ? state.screen : undefined);
  updateControls.show(awake && state.screen === 'updates');
  renderReleaseControls(running && state.screen === 'updates');
  renderHardware(state);
  elements['boot-splash'].hidden = state.phase !== 'booting' && !bootPreview;
  elements['watch-screen'].dataset.asleep = String(sleeping);
  elements['sleep-panel'].hidden = !running;
  elements['sleep-panel'].setAttribute('aria-hidden', String(!sleeping));
  const level = state.display?.battery;
  batteryIndicator.hidden = !Number.isInteger(level) || level < 0 || level > 100;
  if (!batteryIndicator.hidden) {
    const charging = state.display.charging;
    const label = `Simulated battery, ${level} percent${charging ? ', charging' : ''}`;
    batteryIndicator.dataset.charging = String(charging);
    batteryIndicator.style.setProperty('--charge', `${level}%`);
    if (batteryIndicator.getAttribute('aria-label') !== label) {
      batteryIndicator.setAttribute('aria-label', label);
      setText(elements['face-battery-percent'], `${level}%`);
    }
  }
  const upper = elements['upper-button'];
  upper.dataset.watchAction = sleeping ? 'wake-display' : 'menu';
  upper.setAttribute('aria-label', sleeping ? 'Wake display with upper button' : 'Open menu');
  upper.title = sleeping ? 'Wake display (W)' : 'Menu (M)';
  const lower = elements['lower-button'];
  const lowerAction = sleeping ? 'wake-display' : (state.screen === 'clock' ? 'faces' : 'back');
  lower.dataset.watchAction = lowerAction;
  lower.setAttribute('aria-label', sleeping ? 'Wake display with lower button' :
    (lowerAction === 'faces' ? 'Choose a watch face' : 'Go back'));
  lower.title = sleeping ? 'Wake display (W)' : (lowerAction === 'faces' ? 'Watch faces (V)' : 'Back (B)');
  renderMuse(awake && state.screen === 'muse');
  for (const screen of screens) {
    const colorTest = screen.id === 'hardware-detail' && state.hardware?.page === 4 && state.hardware.panel;
    screen.hidden = !running || screen.id !== state.screen || colorTest;
    screen.inert = sleeping;
  }
  elements.idle.hidden = running || state.phase === 'booting';
  elements['watch-screen'].dataset.brightness = running ? state.brightness : 2;
  elements.status.dataset.phase = state.phase;
  setText(elements.status, statusText[state.phase]);
  if (!running) setText(elements['idle-text'], idleText[state.phase]);
  setText(elements['power-label'], state.phase === 'off' ? 'Power on' : 'Power off');
  setText(elements['display-life'], sleeping ? 'Display asleep' : state.display ?
    `Display on · ${Math.ceil(state.display.remaining / 1000)}s · ${{
      wrist: 'Wrist raise', button: 'Button wake', boot: 'Startup',
    }[state.display.reason] || 'Active'}` : (running ? 'Display active' : 'Guest stopped'));
  if (state.screen === 'clock' || state.screen === 'faces') renderFace(state);
  if (state.screen === 'system') {
    setText(elements.kernel, state.kernel ? `Linux ${state.kernel}` : 'Unavailable');
    setText(elements.architecture, state.architecture || 'Unavailable');
    setText(elements.uptime, state.uptime >= 0 ? `${state.uptime} s` : 'Unavailable');
  }
  if (state.screen === 'timer') {
    setText(elements['timer-value'], duration(state.seconds));
    setText(elements['timer-status'], state.timerStatus);
    elements['timer-status'].dataset.status = state.timerStatus;
    const label = { Running: 'Pause', Paused: 'Resume', Done: 'Restart', Ready: 'Start' };
    setText(elements['timer-toggle'], label[state.timerStatus] || 'Start');
    selectSegment('timer', state.preset);
  }
  if (state.screen === 'stopwatch') {
    setText(elements['stopwatch-value'], duration(Math.floor(state.tenths / 10)));
    setText(elements['stopwatch-tenth'], `.${state.tenths % 10}`);
    setText(elements['stopwatch-toggle'], state.timing ? 'Pause' : (state.tenths ? 'Resume' : 'Start'));
  }
  if (state.screen === 'display') {
    selectSegment('display', state.brightness);
    setText(elements['clock-format'], state.clock12 ? '12-hour' : '24-hour');
    elements['wrist-wake'].setAttribute('aria-checked', String(state.display?.wrist === true));
    setText(elements['wrist-wake'], state.display?.wrist ? 'Wrist wake on' : 'Wrist wake off');
  }
  if (state.screen === 'connectivity') {
    setText(elements['menu-ble'], state.bluetooth ? 'On' : 'Off');
    setText(elements['menu-nfc'], state.nfc ? 'On' : 'Off');
    setText(elements['menu-wifi'], state.wifi ? 'On' : 'Off');
  }
  if (state.screen === 'wifi') {
    const { wifiStatus, network, networks } = state;
    const enabled = wifiStatus !== 'off';
    elements['wifi-power'].parentElement.setAttribute('aria-checked', String(enabled));
    setText(elements['wifi-power'], enabled ? 'On' : 'Off');
    const labels = { off: 'Wi-Fi off', scanning: 'Scanning…', available: 'Choose a network',
      joining: `Joining ${networks[network]}…`, connected: `Connected to ${networks[network]}` };
    setText(elements['wifi-status'], labels[wifiStatus]);
    const list = elements['wifi-list'];
    const selected = ['joining', 'connected'].includes(wifiStatus);
    list.hidden = !['available', 'connected'].includes(wifiStatus);
    elements['wifi-disconnect'].hidden = !selected;
    if (!list.hidden) {
      [...list.children].forEach((button, index) => setText(button.firstElementChild, networks[index]));
    }
  }
  const bluetooth = state.screen === 'bluetooth';
  elements['ble-details'].hidden = !bluetooth;
  renderBluetooth(bluetooth && state.enabled);
  if (bluetooth) {
    const { enabled, link } = state;
    elements['ble-power'].parentElement.setAttribute('aria-checked', String(enabled));
    setText(elements['ble-power'], enabled ? 'On' : 'Off');
    setText(elements['ble-status'], {
      simulated: 'Simulated device connected', host: 'PC BLE device connected',
      disconnected: enabled ? 'No device connected' : 'Bluetooth off',
    }[link]);
    setText(elements['ble-demo'], link === 'simulated' ? 'End simulation' : 'Simulate link');
  }
  const nfc = state.screen === 'nfc';
  elements['nfc-details'].hidden = !nfc;
  if (nfc) {
    elements['nfc-import'].disabled = !state.enabled;
    elements['nfc-power'].parentElement.setAttribute('aria-checked', String(state.enabled));
    setText(elements['nfc-power'], state.enabled ? 'On' : 'Off');
    const label = { text: 'Text tag read', uri: 'URL tag read', invalid: 'Invalid NDEF tag',
      unsupported: 'Unsupported NDEF record', empty: state.enabled ? 'Ready for a simulated tap' : 'NFC off' };
    setText(elements['nfc-status'], label[state.tagType]);
    elements['nfc-value'].hidden = !state.tagValue;
    setText(elements['nfc-value'], state.tagValue || '');
    if (!state.enabled) setText(elements['nfc-import-result'], '');
  }
  elements.diagnostics.hidden = state.phase !== 'error';
  if (state.phase === 'error') setText(elements.log, state.message || '');
  for (const button of buttons) {
    button.disabled = !available(button.dataset.action || button.dataset.watchAction);
  }
  if (focusScreen && awake && previousScreen !== state.screen) {
    const first = elements[state.screen].querySelector('[data-initial-focus]');
    (state.screen === 'menu' ? lastApp || first : first)?.focus({ preventScroll: true });
    focusScreen = false;
  }
}

async function send(action) {
  if (!available(action)) return;
  try {
    const response = await fetch(`/control/${action}`, {
      method: 'POST',
      headers,
    });
    if (!response.ok) focusScreen = false;
  } catch {
    focusScreen = false;
    render({ phase: 'disconnected' });
  }
}

for (const button of buttons) {
  button.addEventListener('click', () => {
    if (button.closest('#app-grid')) lastApp = button;
    focusScreen = button.dataset.action === 'open-installer' || Boolean(button.closest('[data-screen]') &&
      (['back', 'menu', 'faces'].includes(button.dataset.watchAction) ||
        ['menu', 'faces', 'connectivity', 'hardware'].includes(current.screen)));
    send(button.dataset.action || button.dataset.watchAction);
  });
}

const modelField = elements['install-model'];
const firmwareField = elements['install-firmware'];
const installResult = elements['install-result'];
setText(elements['watch7-target'], `${watch7.name} · ${watch7.model} · ${watch7.processor} · ${watch7.display}`);
elements['install-preflight'].addEventListener('submit', (event) => {
  event.preventDefault();
  const model = normalizeWatchModel(modelField.value);
  const build = firmwareField.value.trim();
  if (!model) {
    setText(installResult, 'Enter the model number from About watch, for example SM-L315U.');
    return;
  }
  const name = model === watch7.model ? watch7.name : model;
  setText(installResult, `${name}${build ? ` · Build ${build}` : ''}. No BobOS hardware image is available for this model.`);
});

for (const field of [modelField, firmwareField]) {
  field.addEventListener('input', () => setText(installResult, ''));
}

const probeButton = elements['watch-probe'];
const probeStatus = elements['watch-probe-status'];
const probeDetails = elements['watch-probe-details'];
probeButton.addEventListener('click', async () => {
  probeButton.disabled = true;
  probeDetails.hidden = true;
  setText(probeStatus, 'Reading the watch…');
  const warnings = {
    'connect-watch': 'No connected watch. Pair over Wi-Fi and confirm it appears in adb devices.',
    'multiple-devices': 'More than one ADB device is connected. Leave only the watch connected and try again.',
    'model-mismatch': `The connected device is a different model. This probe targets ${watch7.model}.`,
    'adb-unavailable': 'ADB is missing from the emulator host. Install it in the same environment that runs the emulator.',
    'probe-failed': 'ADB could not read the watch. Check the wireless debugging connection and try again.',
  };
  try {
    const response = await fetch('/watch/probe', { method: 'POST', headers });
    if (!response.ok) throw new Error();
    const report = await response.json();
    if (report.status !== 'detected') {
      setText(probeStatus, warnings[report.status] || warnings['probe-failed']);
      return;
    }
    modelField.value = report.model;
    firmwareField.value = report.build || '';
    setText(installResult, '');
    const readings = [
      ['Firmware build', report.build], ['Device', report.device], ['Board', report.platform],
      ['CPU ABI', report.abi], ['Android API', report.api], ['Bootloader', report.bootloader],
      ['Verified Boot', report.verifiedBoot],
    ];
    probeDetails.replaceChildren(...readings.flatMap(([label, value]) => {
      const term = document.createElement('dt');
      const reading = document.createElement('dd');
      term.textContent = label;
      reading.textContent = value || 'Unavailable';
      return [term, reading];
    }));
    probeDetails.hidden = false;
    setText(probeStatus, `${watch7.model} detected in Wear OS.`);
  } catch {
    setText(probeStatus, warnings['probe-failed']);
  } finally {
    probeButton.disabled = false;
  }
});

elements['preview-boot'].onclick = () => {
  elements['boot-splash'].hidden = false;
  elements['boot-splash'].scrollIntoView({ block: 'center', behavior: 'instant' });
  clearTimeout(bootPreview);
  bootPreview = setTimeout(() => {
    bootPreview = undefined;
    elements['boot-splash'].hidden = current.phase !== 'booting';
  }, 2400);
};

window.addEventListener('keydown', (event) => {
  if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]')) return;
  const key = event.key.toLowerCase();
  const wifiActions = { y: 'wifi-scan', r: 'wifi-disconnect' };
  let action = key === 'x' && ['bluetooth', 'nfc', 'wifi'].includes(current.screen) ? 'toggle-radio' :
    ((current.screen === 'wifi' && wifiActions[key]) || keys.get(key));
  if (key === 'x' && current.screen === 'hardware-detail') action = 'hardware-test';
  if (action && current.display?.remaining === 0 && !['power', 'raise-wrist', 'jostle-wrist'].includes(action))
    action = 'wake-display';
  if (action && available(action)) {
    event.preventDefault();
    send(action);
  }
});

elements['nfc-import'].addEventListener('click', () => elements['nfc-file'].click());
elements['nfc-file'].addEventListener('change', async () => {
  const [file] = elements['nfc-file'].files;
  elements['nfc-file'].value = '';
  if (!file) return;
  const result = elements['nfc-import-result'];
  if (!file.size || file.size > 128) {
    setText(result, 'Choose a raw NDEF file from 1 to 128 bytes.');
    return;
  }
  try {
    const response = await fetch('/nfc/ndef', { method: 'POST', headers, body: file });
    setText(result, response.ok ? 'Sent to the watch as a simulated tap.' : 'Turn on NFC with the watch on its NFC screen.');
  } catch {
    setText(result, 'The emulator could not receive the file.');
  }
});

const events = new EventSource('/events');
events.addEventListener('watch', (event) => render(JSON.parse(event.data)));
events.addEventListener('reload', () => location.reload());
events.addEventListener('error', () => render({ phase: 'disconnected' }));
