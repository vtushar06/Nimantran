export const LEVEL_WEIGHT = { high: 80, medium: 45, low: 20 };
export const BAND_HIGH = 67;
export const BAND_MEDIUM = 34;
export const RAIN_HIGH_MM = 15;
export const RAIN_MEDIUM_MM = 8;
export const COLD_HIGH_C = 2;
export const COLD_MEDIUM_C = 8;
export const SNOW_HIGH_MM = 2;
export const SNOW_MEDIUM_MM = 0.2;
export const FOG_HIGH_SHARE = 0.25;
export const FOG_MEDIUM_SHARE = 0.1;
export const AIRLINE_HIGH_PCT = 5;
export const AIRLINE_MEDIUM_PCT = 2;
export const WAITLIST_HIGH = 10;
export const WAITLIST_MEDIUM = 3;
export const LEVEL_RANK = { high: 3, medium: 2, low: 1 };
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const monthName = month => MONTHS[month - 1] || String(month);

export function weight(level) {
  return LEVEL_WEIGHT[level] || 0;
}

export function higher(a, b) {
  return (LEVEL_RANK[a] || 0) - (LEVEL_RANK[b] || 0);
}

export function combine(levels) {
  let clear = 1;
  for (const level of levels) {
    const share = weight(level);
    if (!share) continue;
    clear *= 1 - share / 100;
  }
  return Math.round((1 - clear) * 100);
}

export function bandOf(score) {
  if (score >= BAND_HIGH) return 'high';
  if (score >= BAND_MEDIUM) return 'medium';
  return 'low';
}

export function risingLevel(value, high, medium) {
  if (value == null || Number.isNaN(Number(value))) return null;
  if (value >= high) return 'high';
  if (value >= medium) return 'medium';
  return null;
}

export function fallingLevel(value, high, medium) {
  if (value == null || Number.isNaN(Number(value))) return null;
  if (value <= high) return 'high';
  if (value <= medium) return 'medium';
  return null;
}
