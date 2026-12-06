function conditions(code, day = true) {
  if (!Number.isInteger(code)) return ['·', 'Conditions unavailable'];
  if (code <= 1) return [day ? '☀' : '☾', code === 0 ? 'Clear' : 'Mostly clear'];
  if (code === 2) return ['⛅︎', 'Partly cloudy'];
  if (code === 3) return ['☁', 'Overcast'];
  if ([45, 48].includes(code)) return ['≋', 'Fog'];
  if (code >= 95) return ['ϟ', 'Thunderstorms'];
  if ((code >= 71 && code <= 77) || [85, 86].includes(code)) return ['❄', 'Snow'];
  if (code >= 51) return ['☂', 'Rain'];
  return ['·', 'Conditions unavailable'];
}

export function setupWeather(elements, headers) {
  let settings;
  let forecast;
  let status = 'loading';
  let screen;
  let revision = 0;
  let pendingRevision;
  let saving = false;

  function label(id, value) {
    const node = elements[id];
    if (node.textContent !== value) node.textContent = value;
  }

  function temperature(value, unit = false) {
    if (!Number.isFinite(value)) return '—';
    const rounded = Math.round(settings.units === 'F' ? value * 9 / 5 + 32 : value);
    return `${rounded}°${unit ? settings.units : ''}`;
  }

  function drawForecast() {
    const dayList = elements['weather-days'];
    dayList.replaceChildren();
    for (const day of forecast?.days || []) {
      const row = document.createElement('div');
      const date = document.createElement('span');
      const icon = document.createElement('span');
      const range = document.createElement('strong');
      date.textContent = new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'UTC' })
        .format(new Date(day.date + 'T12:00:00Z'));
      const [symbol, description] = conditions(day.code);
      icon.textContent = symbol;
      icon.title = description;
      range.textContent = `${temperature(day.high)} / ${temperature(day.low)}`;
      row.append(date, icon, range);
      dayList.append(row);
    }
  }

  function draw() {
    elements['weather-details'].hidden = screen !== 'weather';
    elements['weather-reading'].hidden = !forecast;
    elements['weather-on-face'].disabled = !settings || saving;
    if (settings) {
      label('weather-city', settings.location.name);
      elements['weather-f'].setAttribute('aria-pressed', String(settings.units === 'F'));
      elements['weather-c'].setAttribute('aria-pressed', String(settings.units === 'C'));
      elements['weather-on-face'].setAttribute('aria-checked', String(settings.onFace));
      label('weather-on-face', settings.onFace ? 'On watch faces' : 'Show on faces');
    }
    if (!forecast) {
      label('weather-condition', status === 'loading' ? 'Loading weather…' : 'Weather unavailable');
      label('weather-range', '');
      label('weather-update', '');
    } else {
      const [icon, description] = conditions(forecast.code, forecast.isDay);
      label('weather-icon', icon);
      label('weather-temp', temperature(forecast.temperature, true));
      label('weather-condition', description);
      const today = forecast.days[0];
      label('weather-range', today ? `H ${temperature(today.high)} · L ${temperature(today.low)}` : '');
      label('weather-update', status === 'stale' ? 'Showing last available conditions.' :
        `Feels like ${temperature(forecast.feelsLike, true)} · As of ${forecast.observedAt?.split('T')[1] || '—'} local`);
      label('face-weather-icon', icon);
      label('face-weather-temp', temperature(forecast.temperature, true));
      elements['face-weather'].setAttribute('aria-label', `${settings.location.name}, ${description}, ${temperature(forecast.temperature, true)}${status === 'stale' ? ', last available reading' : ''}`);
    }
    drawForecast();
    const complication = Boolean(forecast && settings?.onFace);
    elements['face-weather'].hidden = !complication;
    elements.clock.dataset.weather = complication ? 'on' : 'off';
  }

  async function refresh() {
    const expected = revision;
    if (pendingRevision === expected) return;
    pendingRevision = expected;
    try {
      const response = await fetch('/weather/forecast');
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (revision !== expected) return;
      ({ settings, forecast, status } = result);
    } catch {
      if (revision === expected) {
        forecast = undefined;
        status = 'unavailable';
      }
    } finally {
      if (pendingRevision === expected) pendingRevision = undefined;
      if (revision === expected) draw();
    }
  }

  async function setPreferences(changes) {
    if (saving) return;
    saving = true;
    revision++;
    draw();
    try {
      const response = await fetch('/weather/settings', {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(changes),
      });
      if (!response.ok) throw new Error();
      settings = await response.json();
      label('weather-error', '');
      if (changes.location) {
        forecast = undefined;
        status = 'loading';
        elements['weather-places'].replaceChildren();
        elements['weather-query'].value = '';
      }
    } catch {
      label('weather-error', 'Could not save weather settings.');
    } finally {
      saving = false;
      draw();
    }
    if (screen === 'weather' || settings?.onFace) void refresh();
  }

  elements['weather-on-face'].onclick = () => void setPreferences({ onFace: !settings?.onFace });
  elements['weather-c'].onclick = () => void setPreferences({ units: 'C' });
  elements['weather-f'].onclick = () => void setPreferences({ units: 'F' });
  elements['weather-search'].onsubmit = async (event) => {
    event.preventDefault();
    const query = elements['weather-query'].value.trim();
    const results = elements['weather-places'];
    const submit = elements['weather-search'].querySelector('button');
    results.replaceChildren();
    submit.disabled = true;
    label('weather-error', 'Finding city…');
    try {
      const response = await fetch(`/weather/search?q=${encodeURIComponent(query)}`);
      if (!response.ok) throw new Error();
      const places = await response.json();
      for (const place of places) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = [...new Set([place.name, place.region, place.country].filter(Boolean))].join(', ');
        button.onclick = () => void setPreferences({ location: place });
        results.append(button);
      }
      label('weather-error', places.length ? '' : 'No cities found.');
    } catch {
      label('weather-error', 'City search is unavailable.');
    } finally {
      submit.disabled = false;
    }
  };

  fetch('/weather/settings').then((response) => response.json()).then((value) => {
    if (settings || revision !== 0) return;
    settings = value;
    draw();
    if (settings.onFace) void refresh();
  }).catch(() => {});
  setInterval(() => {
    if (!document.hidden && (screen === 'weather' || settings?.onFace)) void refresh();
  }, 5 * 60_000);

  return (next) => {
    if (screen === next) return;
    screen = next;
    draw();
    if (screen === 'weather' || (screen === 'clock' && settings?.onFace)) void refresh();
  };
}
