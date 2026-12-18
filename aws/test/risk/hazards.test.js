import { test } from 'node:test';
import assert from 'node:assert/strict';
import { airline } from '../../src/risk/hazards/airline.js';
import { coldWave } from '../../src/risk/hazards/cold-wave.js';
import { cyclone } from '../../src/risk/hazards/cyclone.js';
import { fog } from '../../src/risk/hazards/fog.js';
import { heavyRainfall } from '../../src/risk/hazards/heavy-rainfall.js';
import { landslide } from '../../src/risk/hazards/landslide.js';
import { roadClosure } from '../../src/risk/hazards/road-closure.js';
import { snowIce } from '../../src/risk/hazards/snow-ice.js';
import { strike } from '../../src/risk/hazards/strike.js';
import { trainNotice } from '../../src/risk/hazards/train-notice.js';
import { waitlist } from '../../src/risk/hazards/waitlist.js';
import { CLIMATE, NOTICES } from '../../src/risk/history/index.js';
import { score } from '../../src/risk/score.js';

const now = '2026-12-18T04:30:00.000Z';
const quiet = { now, alerts: [], news: [] };
const leg = (more) => ({ mode: 'road', dep: '2026-12-20T10:00', from: { name: 'Patna' }, to: { name: 'Delhi' }, booking: { status: 'confirmed' }, ...more });

test('fog: a listed train is high, a possible one is medium, a shortened one names the cut, and a miss is not a promise', () => {
  const listed = fog.check(leg({ mode: 'train', number: '14003', from: { name: 'Malda' } }), quiet);
  assert.equal(listed.level, 'high');
  assert.match(listed.reason, /14003/);
  assert.match(listed.source.url, /^https:\/\//);
  const possible = fog.check(leg({ mode: 'train', number: '12505', dep: '2026-12-20T10:00' }), quiet);
  assert.equal(possible.level, 'medium');
  assert.match(possible.reason, /may be on the fog cancellation list/);
  const short = fog.check(leg({ mode: 'train', number: '14681' }), quiet);
  assert.equal(short.level, 'high');
  assert.match(short.reason, /Ambala Cantt to Jalandhar City/);
  const miss = fog.check(leg({ mode: 'train', number: '12963' }), quiet);
  assert.equal(miss.level, null);
  assert.match(miss.reason, /does not mean it is running/);
  assert.equal(fog.check(leg({ mode: 'bus' }), quiet), null);
});

test('heavy rainfall: a live alert is high, and July rain in Mumbai is the cited 25.2 mm', () => {
  const live = heavyRainfall.check(leg(), { ...quiet, alerts: [{ id: 'r', kind: 'heavy-rainfall', level: 'high', title: 'Flood', from: '2026-12-18', to: '2026-12-22', regions: ['Patna'], source: { name: 'SACHET', url: 'https://sachet.ndma.gov.in/', checked: '2026-12-18' } }] });
  assert.equal(live.level, 'high');
  assert.match(live.reason, /Flood/);
  const july = heavyRainfall.check(leg({ dep: '2026-07-15T08:00', from: { name: 'Mumbai' }, to: { name: 'Pune' } }), quiet);
  assert.equal(july.level, 'high');
  assert.match(july.reason, /25\.2 mm over 310 days/);
  assert.match(july.source.url, /open-meteo\.com/);
});

test('cyclone, snow and cold each return their own reason', () => {
  const storm = cyclone.check(leg(), { ...quiet, alerts: [{ id: 'c', kind: 'cyclone', level: 'high', title: 'Bay storm', from: '2026-12-18', to: '2026-12-22', regions: ['Delhi'], simulated: true, source: { name: 'Simulated cyclone alert', url: 'https://www.gdacs.org/', checked: '2026-12-18' } }] });
  assert.equal(storm.level, 'high');
  assert.match(storm.reason, /Simulated alert/);
  const snow = snowIce.check(leg({ dep: '2027-01-10T09:00', from: { name: 'Srinagar' }, to: { name: 'Srinagar' } }), quiet);
  assert.equal(snow.level, 'high');
  assert.match(snow.reason, /2\.3 mm/);
  const cold = coldWave.check(leg({ dep: '2027-01-12T08:00', from: { name: 'Delhi' }, to: { name: 'Delhi' } }), quiet);
  assert.equal(cold.level, 'medium');
  assert.match(cold.reason, /6\.8°C/);
  assert.match(cold.reason, /not the typical night/);
});

test('airline, waitlist and a railway notice', () => {
  assert.equal(airline.check(leg({ mode: 'flight', carrier: '6E', number: '6E9001' }), quiet), null);
  const spice = airline.check(leg({ mode: 'flight', carrier: 'SG', number: 'SG9001' }), quiet);
  assert.equal(spice.level, 'high');
  assert.match(spice.reason, /SpiceJet cancelled 18%/);
  const low = waitlist.check(leg({ booking: { status: 'waitlist', position: 2 } }), quiet);
  const mid = waitlist.check(leg({ booking: { status: 'waitlist', position: 6 } }), quiet);
  const high = waitlist.check(leg({ booking: { status: 'waitlist', position: 18 } }), quiet);
  const blank = waitlist.check(leg({ booking: { status: 'waitlist' } }), quiet);
  assert.deepEqual([low.level, mid.level, high.level, blank.level], ['low', 'medium', 'high', null]);
  assert.match(high.reason, /This feed is simulated/);
  assert.match(blank.reason, /no position/);
  const notices = { ...NOTICES, rows: [{ number: '12963', from: '2026-12-01', to: '2026-12-31', kind: 'diverted', summary: 'Diverted past the usual stop.', source: { name: 'Northern Railway notice', url: 'https://enquiry.indianrail.gov.in/ntes/', checked: '2026-12-18' } }] };
  const diverted = trainNotice.check(leg({ mode: 'train', number: '12963' }), { ...quiet, tables: { [NOTICES.id]: notices } });
  assert.equal(diverted.level, 'medium');
  assert.match(diverted.reason, /diverted/);
  assert.equal(diverted.source.name, 'Northern Railway notice');
});

test('road closures, strikes and landslides follow the story status', () => {
  const story = (type, status) => ({ type, status, outlet: 'Example Desk', url: 'https://example.com/story', checked: '2026-12-18', headline: `${type} on the road`, place: 'Patna', from: '2026-12-18', to: '2026-12-22' });
  const closed = roadClosure.check(leg(), { ...quiet, news: [story('closure', 'reported')] });
  const walked = strike.check(leg(), { ...quiet, news: [story('strike', 'confirmed')] });
  const hill = landslide.check(leg(), { ...quiet, news: [story('landslide', 'confirmed')] });
  assert.equal(closed.level, 'medium');
  assert.match(closed.reason, /reported by Example Desk/);
  assert.equal(walked.level, 'high');
  assert.equal(hill.level, 'high');
  assert.match(hill.reason, /confirmed/);
  assert.match(roadClosure.check(leg(), { now, alerts: [] }).reason, /not loaded/);
});

test('a seasonal fog share is scored from an injected row', () => {
  const table = { ...CLIMATE, rows: [{ place: 'Testpur', month: 12, days: 40, fogDayShare: 0.2, meanDailyPrecipMm: 0, meanDailySnowMm: 0, meanTminC: 20, lat: 1, lon: 1 }] };
  const result = score({ mode: 'road', dep: '2026-12-20T10:00', from: { name: 'Testpur' }, to: { name: 'Testpur' }, booking: { status: 'confirmed' } }, { ...quiet, tables: { [CLIMATE.id]: table } });
  const hit = result.findings.find(item => item.hazard === 'fog');
  assert.equal(hit.level, 'medium');
  assert.match(hit.reason, /0\.2/);
});

test('the nearest climate row is named, with the distance we computed', () => {
  const result = score({ mode: 'road', dep: '2027-01-12T08:00', from: { name: 'Testabad', lat: 28.62, lon: 77.19 }, to: { name: 'Testabad', lat: 28.62, lon: 77.19 }, booking: { status: 'confirmed' } }, quiet);
  const cold = result.findings.find(item => item.hazard === 'cold-wave');
  assert.match(cold.reason, /Delhi \(\d+ km from the named place\)/);
});
