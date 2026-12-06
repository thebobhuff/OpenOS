export function setupReleaseControls(elements, headers, checkUpdate) {
  const panel = elements['release-controls'];
  const version = elements['release-number'];
  const adapter = elements['release-adapter'];
  const channel = elements['release-channel'];
  const keyFile = elements['release-key-file'];
  const feedback = elements['release-feedback'];
  let open = false;
  let pending = false;
  let model;

  function render(populate) {
    if (!model) return;
    elements['release-summary'].textContent = model.published ? `Published release ${model.published}` : 'No release published';
    version.min = model.nextVersion;
    if (populate || Number(version.value) < model.nextVersion) version.value = model.nextVersion;

    const last = adapter.value;
    const options = model.networks.map(({ name, address }) => new Option(`${name} · ${address}`, address));
    adapter.replaceChildren(...(options.length ? options : [new Option('No network adapter found', '')]));
    if (model.networks.some(({ address }) => address === last)) adapter.value = last;
    const sharing = model.sharing;
    elements['release-share'].hidden = Boolean(sharing);
    elements['release-url'].value = sharing?.url || '';
    for (const id of ['release-url', 'release-copy', 'release-stop']) elements[id].hidden = !sharing;
    if (populate || !channel.value) channel.value = model.channel;
    elements['release-public-key'].hidden = !model.publisherKey;
    elements['release-publisher-fingerprint'].textContent = model.publisherKey ? `Publisher SHA-256 ${model.publisherKey}` : 'The first release creates the publisher key.';
    elements['release-receiver-fingerprint'].textContent = model.receiverKey ? `Receiver SHA-256 ${model.receiverKey}` : 'No receiving key is trusted yet.';

    for (const button of panel.querySelectorAll('button')) button.disabled = pending;
    elements['release-start'].disabled ||= !adapter.value;
    elements['release-trust'].disabled ||= !model.canChangeTrust;
    elements['release-reset-key'].disabled ||= !model.canChangeTrust || !model.publisherKey;
  }

  async function request(action, body, working, done, refreshWatch = false) {
    if (pending) return;
    pending = true;
    if (working) feedback.textContent = working;
    render(false);
    try {
      const response = await fetch(`/updates/operator/${action}`, body === undefined ? {} : {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'The release tools could not complete that action.');
      model = result;
      render(true);
      feedback.textContent = typeof done === 'function' ? done(result) : (done || '');
      if (refreshWatch) void checkUpdate();
    } catch (error) {
      feedback.textContent = error.message || 'The release tools are unavailable.';
    } finally {
      pending = false;
      render(false);
    }
  }

  elements['release-form'].onsubmit = (event) => {
    event.preventDefault();
    void request('publish', { version: Number(version.value) }, 'Building and signing…',
      ({ published }) => `Release ${published} published.`, true);
  };
  elements['release-share'].onsubmit = (event) => {
    event.preventDefault();
    void request('share', { address: adapter.value, port: Number(elements['release-port'].value) },
      'Starting Wi-Fi sharing…', 'Signed release files are being shared.');
  };
  elements['release-stop'].onclick = () =>
    void request('stop', {}, 'Stopping Wi-Fi sharing…', 'Wi-Fi sharing stopped.');
  elements['release-copy'].onclick = async () => {
    try {
      await navigator.clipboard.writeText(elements['release-url'].value);
      feedback.textContent = 'Release address copied.';
    } catch {
      elements['release-url'].select();
      feedback.textContent = 'Copy the selected release address.';
    }
  };
  elements['release-channel-form'].onsubmit = (event) => {
    event.preventDefault();
    void request('channel', { url: channel.value.trim() }, 'Saving channel…', 'Receiving channel updated.', true);
  };
  elements['release-local'].onclick = () =>
    void request('channel', { url: null }, 'Switching channel…', 'Using the local release channel.', true);
  elements['release-trust'].onclick = () => keyFile.click();
  keyFile.onchange = async () => {
    const [file] = keyFile.files;
    keyFile.value = '';
    if (!file) return;
    if (file.size > 2048) {
      feedback.textContent = 'Choose an Ed25519 public key in PEM format.';
      return;
    }
    try {
      await request('trust', { pem: (await file.text()).trim() }, 'Updating trust…', 'Receiving key updated.', true);
    } catch {
      feedback.textContent = 'The public key file could not be read.';
    }
  };
  elements['release-reset-key'].onclick = () =>
    void request('trust', { pem: null }, 'Updating trust…', 'Trusting the local publisher.', true);

  return (visible) => {
    if (open === visible) return;
    open = visible;
    panel.hidden = !open;
    if (open) void request('status');
  };
}
