import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_CTX, DEMO_ROUTES } from '../../src/risk/demo.js';
import { CLIMATE, NOTICES } from '../../src/risk/history/index.js';
import { bandOf, combine } from '../../src/risk/levels.js';
import { rankOptions, score } from '../../src/risk/score.js';

const now = '2026-12-18T04:30:00.000Z';
const quiet = { now, alerts: [], news: [] };
const city = (name) => ({ name });
const leg = (more) => ({ dep: '2026-12-20T10:00', arr: '2026-12-20T18:00', from: city('Patna'), to: city('Delhi'), booking: { status: 'confirmed' }, ...more });
const alert = (more) => ({ id: 'a', level: 'high', from: '2026-12-18', to: '2026-12-22', regions: ['Patna'], simulated: false, source: { name: 'SACHET', url: 'https://sachet.ndma.gov.in/', checked: '2026-12-18' }, ...more });

function sourced(result) {
  assert.equal(result.score, combine(result.findings.filter(item => item.level).map(item => item.level)));
  assert.equal(result.band, bandOf(result.score));
  assert.ok(result.score >= 0 && result.score <= 100);
  for (const item of result.findings) {
    assert.ok(item.reason);
    assert.ok(item.source?.name && item.source.url && item.source.checked);
  }
  for (const source of result.sources) assert.ok(source.name && source.url && source.checked);
}

test('demo routes show ranked options and every number is computed or cited', () => {
  const ranked = rankOptions(DEMO_ROUTES, DEMO_CTX);
  assert.deepEqual(ranked.map(row => row.leg.id), ['bus', 'alliance', 'delhi-jan', 'cyclone', 'july', 'spice', 'srinagar', 'fog']);
  assert.deepEqual(ranked.map(row => row.score), [0, 45, 45, 80, 80, 80, 96, 96]);
  const fog = ranked.find(row => row.leg.id === 'fog');
  const july = ranked.find(row => row.leg.id === 'july');
  const cold = ranked.find(row => row.leg.id === 'delhi-jan');
  const spice = ranked.find(row => row.leg.id === 'spice');
  const coast = ranked.find(row => row.leg.id === 'cyclone');
  assert.match(fog.reasons.join(' '), /14003/);
  assert.match(fog.reasons.join(' '), /Simulated waitlist position 18/);
  assert.match(july.reasons.join(' '), /25\.2 mm/);
  assert.match(july.reasons.join(' '), /15 mm/);
  assert.equal(july.sources.some(source => source.url.includes('open-meteo.com')), true);
  assert.match(cold.reasons.join(' '), /8°C/);
  assert.match(cold.reasons.join(' '), /6\.8°C/);
  assert.match(cold.reasons.join(' '), /coldest night/);
  assert.equal(cold.sources.some(source => source.url.includes('ncei.noaa.gov')), true);
  assert.match(spice.reasons.join(' '), /18%/);
  assert.match(spice.reasons.join(' '), /5%/);
  assert.match(coast.reasons.join(' '), /Simulated alert/);
  for (const row of ranked) sourced(row);
  assert.equal(JSON.stringify(ranked).includes('9876543210'), false);
});

test('a leg on the fog list scores high with its own reason', () => {
  const result = score(leg({ mode: 'train', number: '14003', from: city('Malda') }), quiet);
  sourced(result);
  assert.equal(result.band, 'high');
  assert.equal(result.top.hazard, 'fog');
  assert.match(result.top.reason, /Train 14003 is on the fog cancellation list/);
  assert.equal(result.top.reason.includes('running'), false);
});

test('a leg under a heavy-rainfall alert scores high with its own reason', () => {
  const result = score(leg({ mode: 'bus' }), { ...quiet, alerts: [alert({ kind: 'heavy-rainfall', title: 'Rain over Patna' })] });
  sourced(result);
  assert.equal(result.band, 'high');
  assert.equal(result.top.hazard, 'heavy-rainfall');
  assert.match(result.top.reason, /Rain over Patna/);
  assert.equal(result.top.source.name, 'SACHET');
});

test('a leg under a cyclone alert scores high with its own reason', () => {
  const result = score(leg({ mode: 'bus' }), { ...quiet, alerts: [alert({ kind: 'cyclone', title: 'Cyclone over Patna', source: { name: 'GDACS', url: 'https://www.gdacs.org/report.aspx?eventtype=TC&eventid=1', checked: '2026-12-18' } })] });
  sourced(result);
  assert.equal(result.band, 'high');
  assert.equal(result.top.hazard, 'cyclone');
  assert.match(result.top.reason, /Cyclone over Patna/);
  assert.match(result.top.source.url, /gdacs\.org/);
});

test('a leg with no hazards scores low and says which checks ran', () => {
  const result = score(leg({ mode: 'road', from: city('Bengaluru'), to: city('Mysuru') }), quiet);
  sourced(result);
  assert.equal(result.score, 0);
  assert.equal(result.band, 'low');
  assert.equal(result.top, null);
  const summary = result.reasons.at(-1);
  for (const label of ['Fog', 'Heavy rainfall and flooding', 'Cyclone', 'Snow and ice', 'Cold wave', 'Airline cancellations and delays', 'Train cancellations and diversions', 'Waitlist', 'Road closure', 'Strike', 'Landslide']) assert.match(summary, new RegExp(label));
  assert.equal(/\d/.test(summary), false);
});

test('a phone on the leg is not repeated in the score', () => {
  const result = score(leg({ mode: 'road', from: city('Bengaluru'), phone: '9876543210', booking: { status: 'confirmed', phone: '9876543210' } }), quiet);
  assert.equal(JSON.stringify(result).includes('9876543210'), false);
});

test('the same leg scores the same without reading the clock', () => {
  const input = leg({ mode: 'road', from: city('Bengaluru'), to: city('Mysuru') });
  assert.deepEqual(score(input, { alerts: [], news: [] }), score(input, { alerts: [], news: [] }));
});

test('a story about another place does not score this leg', () => {
  const news = [{ type: 'landslide', status: 'confirmed', outlet: 'Example Desk', url: 'https://example.com/hill', checked: '2026-12-18', headline: 'Hill road blocked', places: ['Mumbai'], from: '2026-12-18', to: '2026-12-22' }];
  const result = score(leg({ mode: 'road' }), { ...quiet, news });
  assert.equal(result.findings.some(item => item.hazard === 'landslide'), false);
  assert.equal(result.reasons.join(' ').includes('Hill road blocked'), false);
});

test('an unknown carrier is not given the all-airline rate', () => {
  const result = score(leg({ mode: 'flight', carrier: 'ZZ', number: 'ZZ9001' }), quiet);
  const reason = result.findings.find(item => item.hazard === 'airline').reason;
  assert.match(reason, /No DGCA cancellation rate/);
  assert.equal(reason.includes('0.84'), false);
  assert.equal(result.findings.find(item => item.hazard === 'airline').level, null);
});

test('a report from after the departure is not used', () => {
  const result = score(leg({ mode: 'flight', carrier: 'SG', number: 'SG9001', dep: '2026-09-02T10:00' }), quiet);
  const reason = result.findings.find(item => item.hazard === 'airline').reason;
  assert.match(reason, /after this departure/);
  assert.equal(reason.includes('18%'), false);
});

test('no climate row is said, not filled in', () => {
  const table = { ...CLIMATE, rows: [] };
  const result = score(leg({ mode: 'road', from: city('Nowhere'), to: city('Elsewhere') }), { ...quiet, tables: { [CLIMATE.id]: table, [NOTICES.id]: NOTICES } });
  assert.match(result.reasons.join(' '), /no climate row for Nowhere, Elsewhere/);
  assert.equal(result.reasons.join(' ').includes('25.2'), false);
});
