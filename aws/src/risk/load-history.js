import { pathToFileURL } from 'node:url';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { TABLES } from './history/index.js';
import { HISTORY_PREFIX, REGION } from './keys.js';

export async function uploadTables({ client, bucket }) {
  const keys = [];
  for (const table of TABLES) {
    const Key = `${HISTORY_PREFIX}${table.id}.json`;
    await client.send(new PutObjectCommand({
      Bucket: bucket,
      Key,
      Body: JSON.stringify(table),
      ContentType: 'application/json',
      Metadata: { 'source-name': table.source.name, 'source-url': table.source.url, 'source-checked': table.source.checked }
    }));
    keys.push(Key);
  }
  return keys;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const bucket = process.env.RISK_HISTORY_BUCKET;
  if (!bucket) {
    console.error(JSON.stringify({ error: 'RiskHistoryBucketMissing' }));
    process.exit(1);
  }
  const keys = await uploadTables({ client: new S3Client({ region: REGION }), bucket });
  console.log(JSON.stringify({ keys }));
}
