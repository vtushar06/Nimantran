import { FEEDS } from './feeds.js';
import { CYCLONE_RADIUS_KM, WEATHER_RADIUS_KM, insideIndia } from './place.js';

const DAY_MS = 86400000;
const LOOKBACK_DAYS = 14;
const LOOKAHEAD_DAYS = 7;
const GDACS_LEVEL = { red: 'high', orange: 'high', green: 'medium' };
const CAP_LEVEL = { extreme: 'high', severe: 'high', moderate: 'medium', minor: 'low' };
const COUNTRY = new Set(['india', 'in', 'ind', 'indian']);

export function gdacsUrl(now) {
  const start = new Date(now.getTime() - LOOKBACK_DAYS * DAY_MS);
  const end = new Date(now.getTime() + LOOKAHEAD_DAYS * DAY_MS);
  const query = new URLSearchParams({ eventlist: 'TC;FL', alertlevel: 'red;orange;green', fromdate: start.toISOString().slice(0, 10), todate: end.toISOString().slice(0, 10) });
  return `${FEEDS.GDACS.url}?${query}`;
}

export function kindFromText(text) {
  const value = text || '';
  if (/cyclone|cyclonic storm/i.test(value)) return 'cyclone';
  if (/cold wave/i.test(value)) return 'cold-wave';
  if (/snow|snowfall|frost|hail/i.test(value)) return 'snow-ice';
  if (/heavy rain|extremely heavy|very heavy rain|flood/i.test(value)) return 'heavy-rainfall';
  return null;
}

function decode(value) {
  return String(value || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
}

function tag(block, name) {
  const match = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i'));
  return match ? decode(match[1]) : '';
}

function regionsFrom(value) {
  return String(value || '').split(/,|;| and /).map(part => part.trim()).filter(part => part && part.length < 40 && !COUNTRY.has(part.toLowerCase()));
}

function datesFrom(text, checked) {
  const found = [...String(text || '').matchAll(/\d{4}-\d\d-\d\d/g)].map(match => match[0]);
  if (!found.length) return { from: checked, to: checked, undated: true };
  return { from: found[0], to: found[found.length - 1], undated: false };
}

export function gdacsAlerts(payload, checked) {
  const alerts = [];
  for (const feature of payload?.features || []) {
    const props = feature.properties || {};
    const kind = props.eventtype === 'TC' ? 'cyclone' : props.eventtype === 'FL' ? 'heavy-rainfall' : null;
    const level = GDACS_LEVEL[String(props.alertlevel || '').toLowerCase()];
    const [lon, lat] = feature.geometry?.coordinates || [];
    const from = String(props.fromdate || '').slice(0, 10);
    const to = String(props.todate || '').slice(0, 10);
    if (!kind || !level || lat == null || lon == null || !insideIndia(lat, lon) || !from || !to) continue;
    alerts.push({
      id: `gdacs-${props.eventtype}-${props.eventid}`,
      kind, level,
      title: String(props.name || props.description || kind).slice(0, 140),
      from, to, lat, lon,
      radiusKm: kind === 'cyclone' ? CYCLONE_RADIUS_KM : WEATHER_RADIUS_KM,
      regions: [],
      simulated: false,
      source: { name: 'GDACS', url: props.url?.report || FEEDS.GDACS.url, checked }
    });
  }
  return alerts;
}

export function capAlerts(xml, source, checked) {
  const alerts = [];
  for (const block of String(xml || '').split(/<alert[\s>]/i).slice(1)) {
    const info = `${tag(block, 'headline')} ${tag(block, 'event')} ${tag(block, 'description')}`;
    const kind = kindFromText(info);
    if (!kind) continue;
    const severity = tag(block, 'severity').toLowerCase();
    const level = CAP_LEVEL[severity] || 'medium';
    const onset = tag(block, 'onset') || tag(block, 'effective');
    const expires = tag(block, 'expires');
    const dated = datesFrom(`${onset} ${expires}`, checked);
    const regions = regionsFrom(tag(block, 'areaDesc') || info);
    alerts.push({
      id: tag(block, 'identifier') || `${source.id}-${alerts.length}`,
      kind, level,
      title: (tag(block, 'headline') || tag(block, 'event') || kind).slice(0, 140),
      from: dated.from, to: dated.to, undated: dated.undated,
      regions,
      severityMissing: !CAP_LEVEL[severity],
      simulated: false,
      source: { name: source.name, url: tag(block, 'web') || source.url, checked }
    });
  }
  return alerts;
}

export function rssAlerts(xml, source, checked) {
  if (/<alert[\s>]/i.test(xml)) return capAlerts(xml, source, checked);
  const alerts = [];
  for (const block of String(xml || '').split(/<item[\s>]/i).slice(1)) {
    const text = `${tag(block, 'title')} ${tag(block, 'description')}`;
    const kind = kindFromText(text);
    if (!kind) continue;
    const dated = datesFrom(text, checked);
    alerts.push({
      id: `${source.id}-${alerts.length}`,
      kind, level: 'medium', severityMissing: true,
      title: (tag(block, 'title') || kind).slice(0, 140),
      from: dated.from, to: dated.to, undated: dated.undated,
      regions: regionsFrom(text),
      simulated: false,
      source: { name: source.name, url: tag(block, 'link') || source.url, checked }
    });
  }
  return alerts;
}

export function parseFeed(id, text, checked) {
  if (id === 'GDACS') return gdacsAlerts(JSON.parse(text), checked);
  if (id === 'SACHET') return rssAlerts(text, FEEDS.SACHET, checked);
  if (id === 'WMO') return rssAlerts(text, FEEDS.WMO, checked);
  return [];
}
