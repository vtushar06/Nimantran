import { trainNumber } from '../../../web/fog.js';
import { NEAREST_STATION_KM, asPlace, haversineKm, legDay, sameName } from './place.js';

export function findNamed(table, place, month) {
  const named = asPlace(place);
  if (!named || !month) return null;
  const names = [named.name, named.region].filter(Boolean);
  return (table.rows || []).find(row => row.month === month && names.some(name => sameName(name, row.place) || (row.aliases || []).some(alias => sameName(name, alias)))) || null;
}

export function findClimate(table, place, month) {
  const named = asPlace(place);
  if (!named || !month) return null;
  const namedRow = findNamed(table, named, month);
  if (namedRow) return { row: namedRow, distanceKm: 0 };
  if (named.lat == null || named.lon == null) return null;
  let best = null;
  for (const row of (table.rows || []).filter(row => row.month === month && row.lat != null)) {
    const distanceKm = haversineKm(named, row);
    if (distanceKm <= NEAREST_STATION_KM && (!best || distanceKm < best.distanceKm)) best = { row, distanceKm };
  }
  return best ? { row: best.row, distanceKm: Math.round(best.distanceKm) } : null;
}

export function findCarrier(table, carrier) {
  const code = String(carrier || '').trim().toLowerCase();
  if (!code || code === 'all') return null;
  return (table.rows || []).find(row => {
    if (String(row.carrier || '').toLowerCase() === 'all') return false;
    const names = [row.carrier, ...(row.names || []), ...(row.also || [])].filter(Boolean).map(name => String(name).toLowerCase());
    return names.includes(code);
  }) || null;
}

export function findNotice(table, leg) {
  const number = trainNumber(leg?.number);
  const day = legDay(leg);
  if (!number || !day) return null;
  return (table.rows || []).find(row => row.number === number && day >= row.from && day <= row.to) || null;
}
