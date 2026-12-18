import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capAlerts, gdacsAlerts, gdacsUrl, kindFromText, rssAlerts } from '../../src/risk/parse.js';
import { pullFeeds } from '../../src/risk/alerts.js';

const checked = '2026-12-18';
const feature = (more) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [85.1, 25.6] }, properties: { eventtype: 'FL', eventid: 7, name: 'Flood in Bihar', alertlevel: 'Orange', fromdate: '2026-12-18T00:00:00', todate: '2026-12-21T00:00:00', url: { report: 'https://www.gdacs.org/report.aspx?eventtype=FL&eventid=7' } }, ...more });

test('GDACS keeps an India flood and drops a distant one', () => {
  const alerts = gdacsAlerts({ features: [feature(), feature({ geometry: { type: 'Point', coordinates: [110, -6] }, properties: { ...feature().properties, eventtype: 'TC', eventid: 9, name: 'Far cyclone', alertlevel: 'Red' } })] }, checked);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].kind, 'heavy-rainfall');
  assert.equal(alerts[0].level, 'high');
  assert.equal(alerts[0].radiusKm, 200);
  assert.equal(alerts[0].source.url.includes('eventid=7'), true);
  assert.equal(alerts[0].simulated, false);
});

test('a cyclone inside the India box gets the wider radius', () => {
  const [alert] = gdacsAlerts({ features: [feature({ properties: { ...feature().properties, eventtype: 'TC', alertlevel: 'Green', name: 'Depression' } })] }, checked);
  assert.equal(alert.kind, 'cyclone');
  assert.equal(alert.level, 'medium');
  assert.equal(alert.radiusKm, 500);
});

test('CAP and RSS items become the same alert shape', () => {
  const cap = `<alert><identifier>cap-1</identifier><info><event>Heavy Rain</event><severity>Severe</severity><headline>Heavy rain over Patna</headline><onset>2026-12-20T06:00:00+05:30</onset><expires>2026-12-21T06:00:00+05:30</expires><web>https://sachet.ndma.gov.in/a/1</web><area><areaDesc>Patna, Bihar</areaDesc></area></info></alert>`;
  const [alert] = capAlerts(cap, { id: 'SACHET', name: 'SACHET', url: 'https://sachet.ndma.gov.in/' }, checked);
  assert.equal(alert.kind, 'heavy-rainfall');
  assert.equal(alert.level, 'high');
  assert.deepEqual(alert.regions, ['Patna', 'Bihar']);
  assert.equal(alert.from, '2026-12-20');
  assert.equal(alert.source.url, 'https://sachet.ndma.gov.in/a/1');
  const rss = `<rss><channel><item><title>Cold wave over Srinagar</title><description>Cold wave on 2026-12-20</description></item></channel></rss>`;
  const [item] = rssAlerts(rss, { id: 'WMO', name: 'IMD CAP (WMO Register of Alerting Authorities)', url: 'https://cap-sources.s3.amazonaws.com/in-imd-en/rss.xml' }, checked);
  assert.equal(item.kind, 'cold-wave');
  assert.equal(item.severityMissing, true);
  assert.equal(item.level, 'medium');
});

test('wording picks cyclone and cold before rain', () => {
  assert.equal(kindFromText('Cyclonic storm with heavy rain'), 'cyclone');
  assert.equal(kindFromText('Cold wave and thunderstorm'), 'cold-wave');
  assert.equal(kindFromText('Heavy rain likely'), 'heavy-rainfall');
  assert.equal(kindFromText('School closed for a holiday'), null);
});

test('the GDACS url asks for cyclones and floods', () => {
  const url = gdacsUrl(new Date('2026-12-18T00:00:00.000Z'));
  assert.match(url, /eventlist=TC(%3B|;)FL/);
  assert.match(url, /fromdate=2026-12-04/);
  assert.match(url, /todate=2026-12-25/);
});

test('one failed feed is kept, and the others are still parsed', async () => {
  const gdacs = JSON.stringify({ features: [feature()] });
  const fetched = [];
  const snapshot = await pullFeeds({
    now: new Date('2026-12-18T00:00:00.000Z'),
    fetch: async (url) => {
      fetched.push(url);
      if (url.includes('gdacs')) return { ok: true, text: async () => gdacs };
      if (url.includes('sachet')) return { ok: false, status: 503, text: async () => '' };
      throw Object.assign(new Error('down'), { name: 'TimeoutError' });
    }
  });
  assert.equal(snapshot.alerts.length, 1);
  assert.deepEqual(snapshot.errors.map(item => item.feed).sort(), ['SACHET', 'WMO']);
  assert.equal(fetched.length, 3);
});
