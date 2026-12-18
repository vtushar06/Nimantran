import { CLIMATE, NOAA, DGCA, NOTICES, useTable } from './history/index.js';
import { FEEDS, NEWS } from './feeds.js';
import { findCarrier, findClimate, findNamed, findNotice } from './lookup.js';
import { AIRLINE_HIGH_PCT, AIRLINE_MEDIUM_PCT, COLD_HIGH_C, COLD_MEDIUM_C, FOG_HIGH_SHARE, FOG_MEDIUM_SHARE, RAIN_HIGH_MM, RAIN_MEDIUM_MM, SNOW_HIGH_MM, SNOW_MEDIUM_MM, WAITLIST_HIGH, WAITLIST_MEDIUM, fallingLevel, higher, monthName, risingLevel } from './levels.js';
import { alertHits, legDay, legMonth, legPlaces } from './place.js';

export function finding({ hazard, level = null, reason, source, sources }) {
  const list = sources || (source ? [source] : []);
  return { hazard, level, reason, source: source || list[0] || null, sources: list };
}

export function gap(hazard, reason, source) {
  return finding({ hazard, level: null, reason, source });
}

export function joinHazard(hazard, parts) {
  const present = parts.filter(Boolean);
  const hits = present.filter(part => part.level);
  const gaps = present.filter(part => !part.level);
  if (!hits.length && !gaps.length) return null;
  if (!hits.length) {
    return finding({ hazard, level: null, reason: gaps.map(part => part.reason).join(' '), sources: gaps.flatMap(part => part.sources) });
  }
  const top = hits.slice().sort((a, b) => higher(b.level, a.level))[0];
  const rest = [...hits.filter(part => part !== top), ...gaps];
  return finding({
    hazard,
    level: top.level,
    reason: [top.reason, ...rest.map(part => part.reason)].join(' '),
    source: top.source,
    sources: [top, ...rest].flatMap(part => part.sources)
  });
}

export function liveAlerts(leg, ctx) {
  if (ctx.alerts == null && leg?.alerts == null) return null;
  return [...(ctx.alerts || []), ...(leg?.alerts || [])];
}

export function dayStamp(ctx) {
  const now = ctx.now;
  if (now instanceof Date && !Number.isNaN(now.getTime())) return now.toISOString().slice(0, 10);
  return null;
}

function alertSource() {
  return { name: 'GDACS, SACHET and IMD CAP', url: FEEDS.GDACS.url, checked: '2026-12-18' };
}

export function alertSide(leg, ctx, hazard, kinds) {
  const alerts = liveAlerts(leg, ctx);
  if (alerts == null) return gap(hazard, `${hazardLabel(hazard)}: live alerts were not loaded.`, { ...alertSource(), checked: dayStamp(ctx) || alertSource().checked });
  const hits = alerts.filter(alert => kinds.includes(alert.kind) && alertHits(alert, leg));
  if (!hits.length) return null;
  const alert = hits.slice().sort((a, b) => higher(b.level, a.level))[0];
  const where = alert.regions?.length ? alert.regions.join(', ') : `${alert.lat}, ${alert.lon}`;
  const simulated = alert.simulated ? 'Simulated alert. ' : '';
  const undated = alert.undated ? ` The feed gave no dates, so this applies only on ${alert.from}, the day it was read.` : '';
  const levelNote = alert.severityMissing ? ' The feed did not give a severity, so this stays medium rather than high.' : '';
  return finding({
    hazard,
    level: alert.level,
    reason: `${simulated}${alert.source.name}: "${alert.title}" covers ${where} from ${alert.from} to ${alert.to}.${undated}${levelNote}`,
    source: alert.source
  });
}

function hazardLabel(hazard) {
  if (hazard === 'heavy-rainfall') return 'Heavy rainfall and flooding';
  if (hazard === 'snow-ice') return 'Snow and ice';
  if (hazard === 'cold-wave') return 'Cold wave';
  return hazard.charAt(0).toUpperCase() + hazard.slice(1);
}

function unmatchedPlaces(table, leg, month) {
  return legPlaces(leg).filter(place => !findClimate(table, place, month));
}

function missingPlaceGap(hazard, table, leg, month) {
  const missing = unmatchedPlaces(table, leg, month);
  if (!missing.length || missing.length !== legPlaces(leg).length) return null;
  const names = missing.map(place => place.name).filter(Boolean).join(', ') || 'this place';
  return gap(hazard, `${hazardLabel(hazard)} history: no climate row for ${names} in the table loaded on ${table.source.checked}.`, table.source);
}

function placeText(found) {
  if (!found.distanceKm) return found.row.place;
  return `${found.row.place} (${found.distanceKm} km from the named place)`;
}

export function climateSide(leg, ctx, hazard, read) {
  const month = legMonth(leg);
  const table = useTable(ctx, CLIMATE);
  if (!month) return gap(hazard, `${hazardLabel(hazard)} history: no departure date, so it was not scored.`, table.source);
  if (!legPlaces(leg).length) return gap(hazard, `${hazardLabel(hazard)} history: no place on this leg, so it was not scored.`, table.source);
  let best = null;
  for (const place of legPlaces(leg)) {
    const found = findClimate(table, place, month);
    if (!found) continue;
    const value = read.value(found.row);
    const level = read.level(value);
    if (!level) continue;
    if (!best || higher(level, best.level) > 0 || (level === best.level && read.worse(value, best.value))) best = { found, value, level };
  }
  if (!best) return missingPlaceGap(hazard, table, leg, month);
  return finding({
    hazard,
    level: best.level,
    reason: read.reason({ place: placeText(best.found), month: monthName(month), value: best.value, level: best.level, days: best.found.row.days }),
    source: table.source
  });
}

export const rainRead = {
  value: row => row.meanDailyPrecipMm,
  level: value => risingLevel(value, RAIN_HIGH_MM, RAIN_MEDIUM_MM),
  worse: (value, other) => value > other,
  reason: ({ place, month, value, level, days }) => `Open-Meteo 2015-2024 mean daily rain at ${place} in ${month} was ${value} mm over ${days} days. Our ${level} bar is ${level === 'high' ? RAIN_HIGH_MM : RAIN_MEDIUM_MM} mm or more.`
};

export const snowRead = {
  value: row => row.meanDailySnowMm,
  level: value => risingLevel(value, SNOW_HIGH_MM, SNOW_MEDIUM_MM),
  worse: (value, other) => value > other,
  reason: ({ place, month, value, level, days }) => `Open-Meteo 2015-2024 mean daily snowfall at ${place} in ${month} was ${value} mm over ${days} days. Our ${level} bar is ${level === 'high' ? SNOW_HIGH_MM : SNOW_MEDIUM_MM} mm or more.`
};

export const fogShareRead = {
  value: row => row.fogDayShare,
  level: value => risingLevel(value, FOG_HIGH_SHARE, FOG_MEDIUM_SHARE),
  worse: (value, other) => value > other,
  reason: ({ place, month, value, level, days }) => `Open-Meteo 2015-2024 fog-day share at ${place} in ${month} was ${value} over ${days} days. Our ${level} bar is ${level === 'high' ? FOG_HIGH_SHARE : FOG_MEDIUM_SHARE}.`
};

export function coldSide(leg, ctx) {
  const month = legMonth(leg);
  const table = useTable(ctx, CLIMATE);
  const noaa = useTable(ctx, NOAA);
  if (!month) return gap('cold-wave', 'Cold wave history: no departure date, so it was not scored.', table.source);
  if (!legPlaces(leg).length) return gap('cold-wave', 'Cold wave history: no place on this leg, so it was not scored.', table.source);
  let best = null;
  for (const place of legPlaces(leg)) {
    const found = findClimate(table, place, month);
    if (!found) continue;
    const value = found.row.meanTminC;
    const level = fallingLevel(value, COLD_HIGH_C, COLD_MEDIUM_C);
    if (!level) continue;
    if (!best || higher(level, best.level) > 0 || (level === best.level && value < best.value)) best = { found, value, level };
  }
  if (!best) return missingPlaceGap('cold-wave', table, leg, month);
  const station = findNamed(noaa, { name: best.found.row.place }, month);
  const noaaText = station ? ` NOAA station ${noaa.source.station}, the mean of ${station.years} yearly ${monthName(month)} minimums, was ${station.meanMonthlyExtremeMinC}°C. That is the coldest night of each month, not the typical night.` : '';
  const sources = station ? [table.source, noaa.source] : [table.source];
  return finding({
    hazard: 'cold-wave',
    level: best.level,
    reason: `Open-Meteo 2015-2024 mean daily minimum at ${placeText(best.found)} in ${monthName(month)} was ${best.value}°C over ${best.found.row.days} days. Our ${best.level} bar is ${best.level === 'high' ? COLD_HIGH_C : COLD_MEDIUM_C}°C or lower.${noaaText}`,
    source: table.source,
    sources
  });
}

export function airlineSide(leg, ctx) {
  const table = useTable(ctx, DGCA);
  if (leg?.mode !== 'flight') return null;
  const carrier = leg.carrier;
  const day = legDay(leg);
  if (!carrier) return gap('airline', 'No carrier on this flight, so the DGCA cancellation rate was not looked up.', table.source);
  if (!day) return gap('airline', 'No departure date, so the DGCA month was not compared.', table.source);
  const row = findCarrier(table, carrier);
  const report = table.source.month;
  if (!row) return gap('airline', `No DGCA cancellation rate for this carrier is in the ${report} report loaded on ${table.source.checked}.`, table.source);
  if (day.slice(0, 7) < report) return gap('airline', `The loaded DGCA report is ${report}, which is after this departure, so it was not used as this flight's rate.`, table.source);
  const level = risingLevel(row.cancellationRate, AIRLINE_HIGH_PCT, AIRLINE_MEDIUM_PCT);
  if (!level) return null;
  const later = day.slice(0, 7) > report ? ` ${report} is the latest month loaded, and this leg departs ${day}.` : '';
  const name = row.names?.[0] || row.carrier;
  return finding({
    hazard: 'airline',
    level,
    reason: `DGCA ${report}: ${name} cancelled ${row.cancellationRate}% of scheduled domestic flights. Our medium bar is ${AIRLINE_MEDIUM_PCT}% and our high bar is ${AIRLINE_HIGH_PCT}%.${later}`,
    source: table.source
  });
}

export function noticeSide(leg, ctx) {
  const table = useTable(ctx, NOTICES);
  if (leg?.mode !== 'train') return null;
  const row = findNotice(table, leg);
  if (!row) return null;
  const level = row.kind === 'cancelled' ? 'high' : 'medium';
  const source = row.source || table.source;
  return finding({
    hazard: 'train-notice',
    level,
    reason: `Railway notice: train ${row.number} is ${row.kind}. ${row.summary} Checked ${source.checked}.`,
    source
  });
}

export function waitlistSide(leg, ctx) {
  const booking = leg?.booking;
  if (!booking || booking.status !== 'waitlist') return null;
  const source = { name: 'Simulated waitlist', url: 'https://enquiry.indianrail.gov.in/ntes/', checked: dayStamp(ctx) || 'unknown' };
  if (booking.position == null || Number.isNaN(Number(booking.position))) {
    return gap('waitlist', 'Simulated waitlist, but no position was given, so no odds were computed. This feed is simulated.', source);
  }
  const position = Number(booking.position);
  const level = position > WAITLIST_HIGH ? 'high' : position > WAITLIST_MEDIUM ? 'medium' : 'low';
  return finding({
    hazard: 'waitlist',
    level,
    reason: `Simulated waitlist position ${position}. Our medium bar is a position above ${WAITLIST_MEDIUM} and our high bar is a position above ${WAITLIST_HIGH}. This feed is simulated.`,
    source
  });
}

export function newsSide(leg, ctx, hazard, type, label) {
  if (ctx.news == null) return gap(hazard, `${label}: news matches were not loaded.`, { ...NEWS, checked: dayStamp(ctx) || NEWS.checked });
  const day = legDay(leg);
  const names = legPlaces(leg).map(place => place.name).filter(Boolean);
  const hit = ctx.news.find(story => story.type === type && storyTouches(story, names) && storyCovers(story, day));
  if (!hit) return null;
  const confirmed = hit.status === 'confirmed';
  return finding({
    hazard,
    level: confirmed ? 'high' : 'medium',
    reason: `${label}, ${confirmed ? 'confirmed' : 'reported'} by ${hit.outlet}: ${hit.headline}`,
    source: { name: hit.outlet, url: hit.url, checked: hit.checked || dayStamp(ctx) || NEWS.checked }
  });
}

function storyTouches(story, names) {
  const places = story.places || (story.place ? [story.place] : []);
  return places.some(place => names.some(name => String(place).trim().toLowerCase() === String(name).trim().toLowerCase()));
}

function storyCovers(story, day) {
  if (!day || !story.from || !story.to) return false;
  return day >= story.from && day <= story.to;
}

export function consultedSources(ctx) {
  return [useTable(ctx, CLIMATE).source, useTable(ctx, NOAA).source, useTable(ctx, DGCA).source, useTable(ctx, NOTICES).source];
}
