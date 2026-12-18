import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { handler as pull, io as pullIo } from '../../src/risk/alerts.js';
import { handler as api, io as scoreIo } from '../../src/risk/handler.js';
import { TABLES } from '../../src/risk/history/index.js';
import { ALERTS_KEY, HISTORY_PREFIX } from '../../src/risk/keys.js';
import { uploadTables } from '../../src/risk/load-history.js';

const now = '2026-12-18T04:30:00.000Z';
const feature = { type: 'Feature', geometry: { type: 'Point', coordinates: [85.1, 25.6] }, properties: { eventtype: 'FL', eventid: 7, name: 'Flood in Bihar', alertlevel: 'Orange', fromdate: '2026-12-18T00:00:00', todate: '2026-12-21T00:00:00', url: { report: 'https://www.gdacs.org/report.aspx?eventtype=FL&eventid=7' } } };

function fakeS3(objects = new Map()) {
  return {
    objects,
    async send(command) {
      const input = command.input;
      if (command instanceof PutObjectCommand) { objects.set(input.Key, input); return {}; }
      if (command instanceof GetObjectCommand) {
        const hit = objects.get(input.Key);
        if (!hit) { const error = new Error('missing'); error.name = 'NoSuchKey'; throw error; }
        return { Body: { transformToString: async () => hit.Body } };
      }
      throw new Error('unexpected');
    }
  };
}

function http(method, path, body) {
  return { rawPath: path, headers: { ...(body !== undefined && { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body), requestContext: { http: { method } } };
}

test('a failed pull leaves the previous alert snapshot where it is', async () => {
  const store = fakeS3(new Map([[ALERTS_KEY, { Body: '{"alerts":[{"id":"old"}]}' }]]));
  const previous = { fetch: pullIo.fetch, now: pullIo.now, s3: pullIo.s3, bucket: process.env.RISK_HISTORY_BUCKET };
  process.env.RISK_HISTORY_BUCKET = 'history-bucket';
  pullIo.now = () => new Date(now);
  pullIo.s3 = () => store;
  pullIo.fetch = async () => { throw Object.assign(new Error('down'), { name: 'TypeError' }); };
  try {
    await assert.rejects(() => pull(), /RiskPullFailed/);
    assert.match(store.objects.get(ALERTS_KEY).Body, /old/);
  } finally {
    pullIo.fetch = previous.fetch; pullIo.now = previous.now; pullIo.s3 = previous.s3;
    if (previous.bucket === undefined) delete process.env.RISK_HISTORY_BUCKET; else process.env.RISK_HISTORY_BUCKET = previous.bucket;
  }
});

test('a second pull writes the same alert key', async () => {
  const store = fakeS3();
  const previous = { fetch: pullIo.fetch, now: pullIo.now, s3: pullIo.s3, bucket: process.env.RISK_HISTORY_BUCKET };
  process.env.RISK_HISTORY_BUCKET = 'history-bucket';
  pullIo.now = () => new Date(now);
  pullIo.s3 = () => store;
  pullIo.fetch = async (url) => url.includes('gdacs') ? { ok: true, text: async () => JSON.stringify({ features: [feature] }) } : { ok: true, text: async () => '<rss></rss>' };
  try {
    const first = await pull();
    const second = await pull();
    assert.deepEqual(first, second);
    assert.deepEqual([...store.objects.keys()], [ALERTS_KEY]);
    const saved = JSON.parse(store.objects.get(ALERTS_KEY).Body);
    assert.equal(saved.alerts[0].kind, 'heavy-rainfall');
    assert.equal(saved.alerts[0].source.name, 'GDACS');
  } finally {
    pullIo.fetch = previous.fetch; pullIo.now = previous.now; pullIo.s3 = previous.s3;
    if (previous.bucket === undefined) delete process.env.RISK_HISTORY_BUCKET; else process.env.RISK_HISTORY_BUCKET = previous.bucket;
  }
});

test('history tables upload with their source and the date they were checked', async () => {
  const store = fakeS3();
  const keys = await uploadTables({ client: store, bucket: 'history-bucket' });
  assert.deepEqual(keys, TABLES.map(table => `${HISTORY_PREFIX}${table.id}.json`));
  for (const table of TABLES) {
    const saved = store.objects.get(`${HISTORY_PREFIX}${table.id}.json`);
    assert.equal(saved.Metadata['source-name'], table.source.name);
    assert.equal(saved.Metadata['source-url'], table.source.url);
    assert.equal(saved.Metadata['source-checked'], table.source.checked);
    assert.equal(JSON.parse(saved.Body).source.checked, table.source.checked);
  }
});

test('the demo route ranks fictional routes and labels the simulated feeds', async () => {
  const previous = process.env.RISK_HISTORY_BUCKET;
  delete process.env.RISK_HISTORY_BUCKET;
  try {
    const response = await api(http('GET', '/api/risk/demo'));
    const body = JSON.parse(response.body);
    assert.equal(response.statusCode, 200);
    assert.equal(body.name, 'Safar Kundli');
    assert.match(body.note, /simulated/i);
    assert.deepEqual(body.simulatedFeeds, ['waitlist', 'cyclone alert']);
    assert.deepEqual(body.ranked.map(row => [row.leg.id, row.score]), [['bus', 0], ['alliance', 45], ['delhi-jan', 45], ['cyclone', 80], ['july', 80], ['spice', 80], ['srinagar', 96], ['fog', 96]]);
    assert.equal(response.body.includes('9876543210'), false);
  } finally {
    if (previous === undefined) delete process.env.RISK_HISTORY_BUCKET; else process.env.RISK_HISTORY_BUCKET = previous;
  }
});

test('scoring drops a phone and can read an alert snapshot from the bucket', async () => {
  const store = fakeS3(new Map([[ALERTS_KEY, { Body: JSON.stringify({ alerts: [{ id: 'live', kind: 'cyclone', level: 'high', title: 'Live cyclone', from: '2026-12-18', to: '2026-12-22', regions: ['Patna'], simulated: false, source: { name: 'GDACS', url: 'https://www.gdacs.org/report.aspx?eventid=3', checked: '2026-12-18' } }], errors: [{ feed: 'SACHET', error: 'HttpError' }] }) }]]));
  const previous = { s3: scoreIo.s3, bucket: process.env.RISK_HISTORY_BUCKET };
  process.env.RISK_HISTORY_BUCKET = 'history-bucket';
  scoreIo.s3 = () => store;
  const leg = { mode: 'bus', dep: '2026-12-20T10:00', from: { name: 'Patna', phone: '9876543210' }, to: { name: 'Delhi' }, phone: '9876543210', booking: { status: 'confirmed' } };
  try {
    const posted = await api(http('POST', '/api/risk/score', { now, leg }));
    const body = JSON.parse(posted.body);
    assert.equal(posted.statusCode, 200);
    assert.equal(body.band, 'high');
    assert.match(body.reasons.join(' '), /Live cyclone/);
    assert.match(body.reasons.join(' '), /SACHET failed/);
    assert.equal(posted.body.includes('9876543210'), false);
    const again = await api({ leg, now });
    assert.equal(again.score, body.score);
    const missing = await api(http('POST', '/api/risk/score', { now }));
    assert.equal(missing.statusCode, 400);
    const nope = await api(http('GET', '/api/risk/missing'));
    assert.equal(nope.statusCode, 404);
  } finally {
    scoreIo.s3 = previous.s3;
    if (previous.bucket === undefined) delete process.env.RISK_HISTORY_BUCKET; else process.env.RISK_HISTORY_BUCKET = previous.bucket;
  }
});
