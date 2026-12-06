import { readFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const directory = join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'galaxy-os');
const filename = join(directory, 'weather-settings.json');
const defaults = {
  location: { name: 'Houston', region: 'Texas', country: 'United States', latitude: 29.76, longitude: -95.37 },
  units: 'F',
  onFace: false,
};
const cacheDuration = 10 * 60_000;
let settings = defaults;
let cache;
let writeQueue = Promise.resolve();

function parsePlace(place) {
  if (!place || typeof place.name !== 'string' || !place.name.trim() || place.name.length > 100 ||
      !Number.isFinite(place.latitude) || Math.abs(place.latitude) > 90 ||
      !Number.isFinite(place.longitude) || Math.abs(place.longitude) > 180) return;
  return {
    name: place.name.trim(),
    region: typeof place.region === 'string' ? place.region.slice(0, 100) : '',
    country: typeof place.country === 'string' ? place.country.slice(0, 100) : '',
    latitude: place.latitude,
    longitude: place.longitude,
  };
}

try {
  const saved = JSON.parse(readFileSync(filename, 'utf8'));
  settings = {
    location: parsePlace(saved.location) || defaults.location,
    units: saved.units === 'C' ? 'C' : 'F',
    onFace: saved.onFace === true,
  };
} catch {
  // Missing or invalid preferences use the default city.
}

export function weatherSettings() {
  return settings;
}

export function saveWeather(changes) {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) throw new TypeError();
  const location = Object.hasOwn(changes, 'location') ? parsePlace(changes.location) : undefined;
  if ((Object.hasOwn(changes, 'location') && !location) ||
      (Object.hasOwn(changes, 'units') && !['F', 'C'].includes(changes.units)) ||
      (Object.hasOwn(changes, 'onFace') && typeof changes.onFace !== 'boolean')) throw new TypeError();

  const write = writeQueue.then(async () => {
    const next = { location: location || settings.location, units: changes.units ?? settings.units,
      onFace: changes.onFace ?? settings.onFace };
    await mkdir(directory, { recursive: true });
    const temporary = filename + '.tmp';
    await writeFile(temporary, JSON.stringify(next), { mode: 0o600 });
    await rename(temporary, filename);
    settings = next;
    return settings;
  });
  writeQueue = write.catch(() => {});
  return write;
}

async function openMeteo(endpoint, parameters) {
  const url = new URL(endpoint);
  url.search = new URLSearchParams(parameters);
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('Weather provider unavailable');
  return await response.json();
}

export async function searchWeather(query) {
  const data = await openMeteo('https://geocoding-api.open-meteo.com/v1/search',
    { name: query, count: 5, language: 'en', format: 'json' });
  return (data.results || []).map((place) => parsePlace({ ...place, region: place.admin1 })).filter(Boolean);
}

async function fetchForecast(place) {
  const data = await openMeteo('https://api.open-meteo.com/v1/forecast', {
    latitude: place.latitude, longitude: place.longitude, timezone: 'auto', forecast_days: 3,
    current: 'temperature_2m,apparent_temperature,weather_code,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
  });
  const { current, daily } = data;
  if (!current || !Number.isFinite(current.temperature_2m) || !Array.isArray(daily?.time)) {
    throw new Error('Invalid forecast');
  }
  return {
    observedAt: current.time, updatedAt: Date.now(),
    temperature: current.temperature_2m, feelsLike: current.apparent_temperature,
    code: current.weather_code, isDay: current.is_day === 1,
    days: daily.time.map((date, index) => ({
      date, code: daily.weather_code?.[index], high: daily.temperature_2m_max?.[index],
      low: daily.temperature_2m_min?.[index], precipitation: daily.precipitation_probability_max?.[index],
    })),
  };
}

export async function weatherForecast() {
  const snapshot = settings;
  const place = snapshot.location;
  const key = `${place.latitude},${place.longitude}`;
  if (cache?.key !== key) cache = { key, retryAt: 0 };
  const entry = cache;
  if (!entry.pending && Date.now() >= entry.retryAt) {
    entry.pending = fetchForecast(place).then((forecast) => {
      entry.forecast = forecast;
      entry.retryAt = Date.now() + cacheDuration;
      entry.stale = false;
    }).catch(() => {
      entry.retryAt = Date.now() + 60_000;
      entry.stale = true;
    }).finally(() => { entry.pending = undefined; });
  }
  await entry.pending;
  const forecast = entry.forecast;
  const usable = forecast && Date.now() - forecast.updatedAt < 60 * 60_000;
  return { settings: snapshot, forecast: usable ? forecast : null,
    status: usable ? (entry.stale ? 'stale' : 'ready') : 'unavailable' };
}
