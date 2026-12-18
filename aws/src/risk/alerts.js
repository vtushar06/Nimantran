import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { FEEDS, feedList } from './feeds.js';
import { ALERTS_KEY, REGION } from './keys.js';
import { gdacsUrl, parseFeed } from './parse.js';

const FETCH_TIMEOUT_MS = 8000;
let client;

export const io = {
  now: () => new Date(),
  fetch: (...args) => fetch(...args),
  s3: () => client ||= new S3Client({ region: REGION })
};

export async function pullFeeds({ fetch: get, now }) {
  const checked = now.toISOString().slice(0, 10);
  const alerts = [];
  const errors = [];
  for (const feed of feedList()) {
    const url = feed.id === 'GDACS' ? gdacsUrl(now) : feed.url;
    try {
      const response = await get(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (!response.ok) { errors.push({ feed: feed.id, error: 'HttpError' }); continue; }
      alerts.push(...parseFeed(feed.id, await response.text(), checked));
    } catch (error) {
      errors.push({ feed: feed.id, error: error.name || 'Error' });
    }
  }
  return { checked: now.toISOString(), alerts, errors };
}

export async function handler() {
  const Bucket = process.env.RISK_HISTORY_BUCKET;
  if (!Bucket) throw new Error('RiskHistoryBucketMissing');
  const snapshot = await pullFeeds({ fetch: io.fetch, now: io.now() });
  if (!snapshot.alerts.length && snapshot.errors.length === feedList().length) {
    console.error(JSON.stringify({ error: 'RiskPullFailed', feeds: snapshot.errors.map(item => item.feed) }));
    throw new Error('RiskPullFailed');
  }
  await io.s3().send(new PutObjectCommand({ Bucket, Key: ALERTS_KEY, Body: JSON.stringify(snapshot), ContentType: 'application/json' }));
  console.log(JSON.stringify({ alerts: snapshot.alerts.length, errors: snapshot.errors.map(item => item.feed) }));
  return { alerts: snapshot.alerts.length, errors: snapshot.errors.length };
}

export { FEEDS };
