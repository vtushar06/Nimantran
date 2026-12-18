export const EARTH_KM = 6371;
export const CYCLONE_RADIUS_KM = 500;
export const WEATHER_RADIUS_KM = 200;
export const NEAREST_STATION_KM = 80;
export const INDIA_BOX = { minLat: 6, maxLat: 37.5, minLon: 68, maxLon: 98 };

export function sameName(a, b) {
  return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
}

export function asPlace(place) {
  if (!place) return null;
  if (typeof place === 'string') return { name: place };
  return place;
}

export function legDay(leg) {
  const match = /^(\d{4}-\d\d-\d\d)/.exec(leg?.dep || '');
  return match ? match[1] : null;
}

export function legMonth(leg) {
  const day = legDay(leg);
  return day ? Number(day.slice(5, 7)) : null;
}

export function legPlaces(leg) {
  return [leg?.from, leg?.to, leg?.via].map(asPlace).filter(place => place && (place.name || place.lat != null));
}

export function haversineKm(a, b) {
  const rad = degrees => degrees * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const lat1 = rad(a.lat), lat2 = rad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function insideIndia(lat, lon) {
  return lat >= INDIA_BOX.minLat && lat <= INDIA_BOX.maxLat && lon >= INDIA_BOX.minLon && lon <= INDIA_BOX.maxLon;
}

export function alertCovers(alert, place) {
  const names = [place.name, place.region].filter(Boolean);
  const regions = alert.regions || [];
  if (names.some(name => regions.some(region => sameName(name, region)))) return true;
  if (alert.lat == null || place.lat == null || place.lon == null) return false;
  return haversineKm(alert, place) <= (alert.radiusKm ?? WEATHER_RADIUS_KM);
}

export function alertHits(alert, leg) {
  const day = legDay(leg);
  if (!day || !alert?.from || !alert?.to || day < alert.from || day > alert.to) return false;
  return legPlaces(leg).some(place => alertCovers(alert, place));
}
