const bundled = new Set(['Space Grotesk', 'Barlow Condensed', 'IBM Plex Mono']);
const validFamily = /^[\p{L}\p{N}][\p{L}\p{N} .-]{0,63}$/u;
const key = 'bobos-interface-font';

export function setupFonts(elements) {
  const panel = elements['type-controls'];
  const preset = elements['type-preset'];
  const field = elements['type-family'];
  const label = elements['type-family-label'];
  const apply = elements['type-apply'];
  const status = elements['type-result'];
  let active = 'default';
  let stylesheet;
  let revision = 0;

  function select(name) {
    const custom = name !== 'default' && name !== 'system' && !bundled.has(name);
    preset.value = custom ? 'custom' : name;
    label.hidden = field.hidden = apply.hidden = !custom;
    field.required = custom;
    if (custom) field.value = name;
  }

  function applyFont(name, persist) {
    const root = document.documentElement;
    if (name === 'default') root.style.removeProperty('--font-selection');
    else root.style.setProperty('--font-selection', name === 'system' ? 'var(--system-font)' :
      `${JSON.stringify(name)}, var(--ui-font)`);
    active = name;
    select(name);
    status.textContent = name === 'default' ? 'Using BobOS typography.' :
      name === 'system' ? 'Using the system font.' : `Using ${name}.`;
    if (persist) {
      try {
        localStorage.setItem(key, name);
      } catch {
        status.textContent += ' This browser could not save the preference.';
      }
    }
  }

  async function load(name, persist = true) {
    const turn = ++revision;
    if (name === 'default' || name === 'system' || bundled.has(name)) {
      stylesheet?.remove();
      stylesheet = undefined;
      applyFont(name, persist);
      return;
    }
    if (!validFamily.test(name)) {
      status.textContent = 'Enter a Google Fonts family name.';
      return;
    }
    if (active === name && stylesheet) return;
    status.textContent = `Loading ${name}…`;
    const candidate = document.createElement('link');
    const url = new URL('https://fonts.googleapis.com/css2');
    url.search = new URLSearchParams({ family: name, display: 'swap' });
    candidate.rel = 'stylesheet';
    candidate.href = url.href;
    let timeout;
    try {
      const loaded = new Promise((resolve, reject) => {
        candidate.onload = resolve;
        candidate.onerror = reject;
      }).then(() => document.fonts.load(`400 16px ${JSON.stringify(name)}`, 'BobOS 0123456789'));
      document.head.append(candidate);
      const faces = await Promise.race([loaded, new Promise((_, reject) => { timeout = setTimeout(reject, 10_000); })]);
      if (!faces.length) throw new Error();
      if (turn !== revision) {
        candidate.remove();
        return;
      }
      stylesheet?.remove();
      stylesheet = candidate;
      applyFont(name, persist);
    } catch {
      candidate.remove();
      if (turn === revision) status.textContent = 'Could not load that Google Font. Check the name or try again while online.';
    } finally {
      clearTimeout(timeout);
    }
  }

  preset.onchange = () => {
    if (preset.value === 'custom') {
      revision++;
      label.hidden = field.hidden = apply.hidden = false;
      field.required = true;
      field.focus();
      return;
    }
    void load(preset.value);
  };
  elements['type-form'].onsubmit = (event) => {
    event.preventDefault();
    if (preset.value === 'custom') void load(field.value.trim().replace(/\s+/g, ' '));
  };

  try {
    const saved = localStorage.getItem(key);
    if (saved) {
      select(saved);
      void load(saved, false);
    }
  } catch {
    // Use the bundled fonts if local storage is unavailable.
  }
  return (visible) => { panel.hidden = !visible; };
}
