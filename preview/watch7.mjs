export const watch7 = Object.freeze({
  model: 'SM-L315U',
  name: 'Galaxy Watch7 LTE, 44 mm (U.S.)',
  processor: 'Exynos W1000',
  display: '480 × 480 AMOLED',
});

export function normalizeWatchModel(value) {
  const code = value.toUpperCase().trim().replace(/^SM-?/, '');
  if (/^L315UZ[A-Z0-9]+$/.test(code)) return watch7.model;
  return /^[A-Z]\d{3}[A-Z0-9]*$/.test(code) ? `SM-${code}` : '';
}
