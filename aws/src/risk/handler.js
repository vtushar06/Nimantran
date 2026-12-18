import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { DEMO_CTX, DEMO_NOTE, DEMO_ROUTES } from './demo.js';
import { TABLES } from './history/index.js';
import { ALERTS_KEY, HISTORY_PREFIX, REGION } from './keys.js';
import { publicLeg, rankOptions, score } from './score.js';

const MAX_BODY = 100_000;
const OPTIONS_MAX = 20;
const HEADERS = {
  'content-type': 'application/json', 'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'", 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex', 'strict-transport-security': 'max-age=31536000', 'permissions-policy': 'camera=(), microphone=(), geolocation=()'
};
let client;

export const io = {
  now: () => new Date(),
  s3: () => client ||= new S3Client({ region: REGION })
};

const json = (body, statusCode = 200) => ({ statusCode, headers: HEADERS, body: JSON.stringify(body) });

async function readKey(Key) {
  const Bucket = process.env.RISK_HISTORY_BUCKET;
  if (!Bucket) return undefined;
  try {
    const out = await io.s3().send(new GetObjectCommand({ Bucket, Key }));
    return JSON.parse(await out.Body.transformToString());
  } catch (error) {
    if (error.name === 'NoSuchKey' || error.$metadata?.httpStatusCode === 404) return undefined;
    throw error;
  }
}

async function loadedTables() {
  const tables = {};
  let any = false;
  for (const table of TABLES) {
    const got = await readKey(`${HISTORY_PREFIX}${table.id}.json`);
    if (got) { tables[table.id] = got; any = true; }
  }
  return any ? tables : undefined;
}

function shown(row) {
  const { leg, ...risk } = row;
  return { leg: publicLeg(leg), ...risk };
}

export async function scoreLeg(leg, ctx) {
  const tables = ctx.tables || await loadedTables();
  let alerts = ctx.alerts;
  let feedErrors = ctx.feedErrors;
  if (alerts == null && process.env.RISK_HISTORY_BUCKET) {
    const snapshot = await readKey(ALERTS_KEY);
    if (snapshot) { alerts = snapshot.alerts || []; feedErrors = (snapshot.errors || []).map(item => item.feed); }
  }
  return score(leg, { ...ctx, alerts, feedErrors, tables });
}

function bodyOf(event) {
  if (!(event.headers?.['content-type'] || '').startsWith('application/json')) return { error: 'Send JSON.', status: 415 };
  const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString() : event.body || '';
  if (raw.length > MAX_BODY) return { error: 'That is too much at once.', status: 413 };
  try {
    const value = JSON.parse(raw || '{}');
    if (value && typeof value === 'object') return { value };
  } catch {}
  return { error: 'That did not arrive properly. Try again.', status: 400 };
}

async function route(event) {
  const method = event.requestContext.http.method;
  const path = event.rawPath;
  if (method === 'GET' && path === '/api/risk/demo') {
    const ranked = rankOptions(DEMO_ROUTES, DEMO_CTX).map(shown);
    return json({ name: 'Safar Kundli', note: DEMO_NOTE, simulatedFeeds: ['waitlist', 'cyclone alert'], now: DEMO_CTX.now, ranked });
  }
  if (method !== 'POST') return json({ error: 'Not found.' }, 404);
  const body = bodyOf(event);
  if (body.error) return json({ error: body.error }, body.status);
  const now = body.value.now || io.now().toISOString();
  const ctx = { now, alerts: body.value.alerts, news: body.value.news, feedErrors: body.value.feedErrors };
  if (path === '/api/risk/score') {
    if (!body.value.leg || typeof body.value.leg !== 'object') return json({ error: 'Say which leg to score.' }, 400);
    return json(await scoreLeg(body.value.leg, ctx));
  }
  if (path === '/api/risk/rank') {
    const options = body.value.options;
    if (!Array.isArray(options) || options.length > OPTIONS_MAX || options.some(leg => !leg || typeof leg !== 'object')) return json({ error: 'Send up to 20 legs.' }, 400);
    const ranked = [];
    for (const leg of options) ranked.push(shown({ leg, ...await scoreLeg(leg, ctx) }));
    ranked.sort((a, b) => {
      const byScore = a.score - b.score;
      if (byScore) return byScore;
      const left = String(a.leg?.label || ''), right = String(b.leg?.label || '');
      return left < right ? -1 : left > right ? 1 : 0;
    });
    return json({ ranked });
  }
  return json({ error: 'Not found.' }, 404);
}

export async function handler(event) {
  try {
    if (event?.requestContext?.http) return await route(event);
    if (!event?.leg || typeof event.leg !== 'object') return { error: 'Say which leg to score.' };
    return scoreLeg(event.leg, { now: event.now || io.now().toISOString(), alerts: event.alerts, news: event.news, feedErrors: event.feedErrors });
  } catch (error) {
    console.error(JSON.stringify({ error: error?.name }));
    if (event?.requestContext?.http) return json({ error: 'Something broke on our side. Nothing was lost. Try again.' }, 500);
    throw error;
  }
}
