const messages = {
  idle: 'Check the release channel.',
  checking: 'Checking signatures…',
  available: 'Signed update ready',
  downloading: 'Downloading update…',
  'booting-update': 'Restarting to test the update…',
  installed: 'Update installed',
  current: 'No newer update',
  'rolled-back': 'Previous build restored',
  'boot-failed': 'Update failed to boot. Restored the previous build.',
  'invalid-release': 'Update failed verification.',
  'no-key': 'No trusted signing key.',
  'no-release': 'No update published.',
  offline: 'Update source unavailable.',
};

export function setupUpdates(elements, headers) {
  const check = elements['update-check'];
  const install = elements['update-install'];
  const rollback = elements['update-rollback'];
  let active = false;
  let pending = false;
  let model = { status: 'idle' };

  function render() {
    elements['update-version'].textContent = model.version ? `Release ${model.version}` : 'Workspace build';
    elements['update-result'].textContent = model.status === 'available' ?
      `Release ${model.versionAvailable} verified` : messages[model.status];
    install.hidden = !model.versionAvailable;
    rollback.hidden = !model.canRollback;
    for (const button of [check, install, rollback]) button.disabled = pending ||
      ['checking', 'downloading', 'booting-update'].includes(model.status);
  }

  async function request(action, phase) {
    if (!active || pending) return;
    pending = true;
    if (phase) model.status = phase;
    render();
    try {
      const response = await fetch(`/updates/${action}`,
        { method: action === 'status' ? 'GET' : 'POST', headers });
      model = await response.json();
    } catch {
      model.status = 'offline';
    } finally {
      pending = false;
      render();
    }
  }

  check.onclick = () => void request('check', 'checking');
  install.onclick = () => void request('install', 'downloading');
  rollback.onclick = () => void request('rollback', 'booting-update');

  function show(next) {
    if (next === active) return;
    active = next;
    if (active) void request('status');
  }
  return { show, check: () => request('check', 'checking') };
}
