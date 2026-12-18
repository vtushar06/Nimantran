import { CHECKED, SOURCES } from '../../../web/fog.js';
import { FEEDS } from './feeds.js';
import { HAZARDS } from './hazards/index.js';
import { consultedSources } from './judge.js';
import { bandOf, combine, higher } from './levels.js';

const fogList = { name: 'Indian Railways fog cancellation list', url: SOURCES.BT, checked: CHECKED };

export function clock(now) {
  if (now instanceof Date) return Number.isNaN(now.getTime()) ? null : now;
  if (typeof now === 'string' || typeof now === 'number') {
    const date = new Date(now);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

function dedupe(sources) {
  const seen = new Set(), out = [];
  for (const source of sources) {
    if (!source?.name || !source?.url || !source?.checked) continue;
    const key = `${source.name}|${source.url}|${source.checked}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name: source.name, url: source.url, checked: source.checked });
  }
  return out;
}

function feedSource(id, checked) {
  const feed = Object.values(FEEDS).find(item => item.id === id) || { name: id, url: FEEDS.GDACS.url };
  return { name: feed.name, url: feed.url, checked };
}

export function score(leg, ctx = {}) {
  const now = clock(ctx.now);
  const context = { ...ctx, now };
  const findings = HAZARDS.map(hazard => hazard.check(leg, context)).filter(Boolean);
  const hits = findings.filter(item => item.level);
  const gaps = findings.filter(item => !item.level);
  const checked = now ? now.toISOString().slice(0, 10) : 'unknown';
  for (const feed of ctx.feedErrors || []) {
    const source = feedSource(feed, checked);
    gaps.push({ hazard: 'alerts', level: null, reason: `${source.name} failed and was not used.`, source, sources: [source] });
  }
  const value = combine(hits.map(item => item.level));
  const reasons = [...hits.map(item => item.reason), ...gaps.map(item => item.reason)];
  if (!hits.length) reasons.push(`Checked ${HAZARDS.map(hazard => hazard.label).join(', ')}. None raised a risk.`);
  const topHit = hits.slice().sort((a, b) => higher(b.level, a.level))[0] || null;
  return {
    score: value,
    band: bandOf(value),
    reasons,
    sources: dedupe([...findings.flatMap(item => item.sources || []), ...gaps.flatMap(item => item.sources || []), ...consultedSources(context), fogList]),
    top: topHit ? { hazard: topHit.hazard, level: topHit.level, reason: topHit.reason, source: topHit.source } : null,
    findings: [...hits, ...gaps].map(item => ({ hazard: item.hazard, level: item.level, reason: item.reason, source: item.source, sources: item.sources || [] }))
  };
}

export function rankOptions(options, ctx = {}) {
  return options
    .map(leg => ({ leg, ...score(leg, ctx) }))
    .sort((a, b) => a.score - b.score || labelOrder(a.leg?.label, b.leg?.label));
}

export function publicLeg(leg) {
  const booking = leg?.booking;
  return {
    id: leg?.id,
    label: leg?.label,
    mode: leg?.mode,
    number: leg?.number,
    carrier: leg?.carrier,
    dep: leg?.dep,
    arr: leg?.arr,
    from: publicPlace(leg?.from),
    to: publicPlace(leg?.to),
    via: publicPlace(leg?.via),
    changes: leg?.changes,
    booking: booking ? { status: booking.status, position: booking.position, ...(booking.status === 'waitlist' ? { simulated: true } : {}) } : undefined
  };
}

function labelOrder(a, b) {
  const left = String(a || ''), right = String(b || '');
  return left < right ? -1 : left > right ? 1 : 0;
}

function publicPlace(place) {
  if (!place) return undefined;
  if (typeof place === 'string') return { name: place };
  const { name, region, lat, lon } = place;
  return { name, region, lat, lon };
}
