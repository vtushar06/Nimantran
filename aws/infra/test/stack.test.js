// Builds the whole stack offline with a made-up account and checks the parts that keep guests' data safe.
import test from 'node:test';
import assert from 'node:assert/strict';
import { App } from 'aws-cdk-lib';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { Nimantran } from '../lib/stack.js';

const build = props => Template.fromStack(new Nimantran(new App(), 'Nimantran', { env: { account: '111111111111', region: 'us-east-1' }, ...props }));
const off = build({}), on = build({ voice: true, siteHost: 'example.cloudfront.net' });
const all = (t, type) => Object.entries(t.findResources(type)), cdn = t => all(t, 'AWS::CloudFront::Distribution')[0][1].Properties.DistributionConfig;
const list = v => [v].flat();
// Every permission our own code holds, with the role it belongs to. The bucket-emptying helper CDK adds is not ours.
const grants = t => all(t, 'AWS::IAM::Policy').flatMap(([name, p]) => p.Properties.PolicyDocument.Statement.map(s => ({ name, actions: list(s.Action), on: JSON.stringify(s.Resource), s })));
const holding = (t, action) => grants(t).filter(g => g.actions.some(a => a === action));

test('buckets are private, encrypted and HTTPS-only', () => {
  const buckets = all(off, 'AWS::S3::Bucket'); assert.equal(buckets.length, 3);
  off.allResourcesProperties('AWS::S3::Bucket', { PublicAccessBlockConfiguration: { BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true }, BucketEncryption: Match.anyValue() });
  for (const [, p] of all(off, 'AWS::S3::BucketPolicy')) assert.ok(p.Properties.PolicyDocument.Statement.some(s => s.Effect === 'Deny' && s.Condition.Bool['aws:SecureTransport'] === 'false'));
});
test('voice notes erase themselves', () => off.hasResourceProperties('AWS::S3::Bucket', { LifecycleConfiguration: { Rules: [Match.objectLike({ ExpirationInDays: 30, Status: 'Enabled' })] } }));
test('only this CloudFront can read the site bucket', () => off.hasResourceProperties('AWS::S3::BucketPolicy', { PolicyDocument: { Statement: Match.arrayWith([Match.objectLike({ Action: 's3:GetObject', Principal: { Service: 'cloudfront.amazonaws.com' }, Condition: { StringEquals: { 'AWS:SourceArn': Match.anyValue() } } })]) } }));
test('the table streams, expires, keeps no backups of erased books and is pay-per-use', () => off.hasResourceProperties('AWS::DynamoDB::Table', { BillingMode: 'PAY_PER_REQUEST', StreamSpecification: { StreamViewType: 'NEW_IMAGE' }, TimeToLiveSpecification: { AttributeName: 'ttl', Enabled: true }, PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: false } }));

test('the API is never cached and keeps Authorization', () => {
  const b = cdn(off).CacheBehaviors.find(b => b.PathPattern === '/api/*');
  assert.equal(b.CachePolicyId, '4135ea2d-6df8-44a3-9df3-4b5a84be39ad'); // CachingDisabled
  assert.equal(b.OriginRequestPolicyId, 'b689b0a8-53d0-40ab-baf2-68738e2966ac'); // AllViewerExceptHostHeader
  assert.equal(b.ViewerProtocolPolicy, 'https-only'); assert.equal(b.FunctionAssociations[0].EventType, 'viewer-request');
});
test('API errors pass through CloudFront unchanged', () => assert.equal(cdn(off).CustomErrorResponses, undefined));
test('CloudFront and ApiFn share the origin secret, and it is never written in the template', () => {
  const header = cdn(off).Origins.flatMap(o => o.OriginCustomHeaders || []).find(h => h.HeaderName === 'x-origin-secret').HeaderValue;
  const fn = all(off, 'AWS::Lambda::Function').find(([n]) => n.startsWith('ApiFn'))[1];
  assert.deepEqual(fn.Properties.Environment.Variables.ORIGIN_SECRET, header); assert.match(JSON.stringify(header), /resolve:secretsmanager/);
});
test('security headers match web/_headers, plus microphone, live calls and voice notes', () => {
  const p = all(on, 'AWS::CloudFront::ResponseHeadersPolicy')[0][1].Properties.ResponseHeadersPolicyConfig, csp = JSON.stringify(p.SecurityHeadersConfig.ContentSecurityPolicy);
  for (const part of ["default-src 'none'", "script-src 'self'", "frame-ancestors 'none'", "connect-src 'self' wss://example.cloudfront.net;", "media-src 'self' blob: https://"]) assert.ok(csp.includes(part), part);
  const custom = Object.fromEntries(p.CustomHeadersConfig.Items.map(i => [i.Header, i.Value]));
  assert.equal(custom['Permissions-Policy'], 'camera=(), microphone=(self), geolocation=()'); assert.equal(custom['X-Robots-Tag'], 'noindex');
  for (const b of [cdn(on).DefaultCacheBehavior, ...cdn(on).CacheBehaviors]) assert.ok(b.ResponseHeadersPolicyId);
});

test('no permission covers everything', () => {
  for (const t of [off, on]) for (const g of grants(t)) {
    assert.ok(!g.actions.some(a => a === '*' || /^[a-z0-9]+:\*$/.test(a)), g.name + ' ' + g.actions);
    // AWS offers no narrower resource for these: log delivery, stream listing, the registry sign-in, speech, and answering a task token.
    if (g.on === '"*"') for (const a of g.actions) assert.match(a, /^(logs:(\w+LogDelivery|ListLogDeliveries|PutResourcePolicy|DescribeResourcePolicies|DescribeLogGroups)|dynamodb:ListStreams|ecr:GetAuthorizationToken|polly:SynthesizeSpeech|states:SendTaskSuccess|xray:\w+)$/, g.name);
  }
});
test('the API can delete voice notes but not touch the website', () => {
  const g = holding(off, 's3:DeleteObject').filter(g => g.name.startsWith('ApiFn')); assert.equal(g.length, 1); assert.match(g[0].on, /Audio.*audio\/\*/);
  assert.ok(!grants(off).some(g => /"Site/.test(g.on)));
});
test('no function reserves concurrency, so new accounts can deploy', () => { for (const [n, f] of all(off, 'AWS::Lambda::Function')) assert.equal(f.Properties.ReservedConcurrentExecutions, undefined, n); });
test('each stream reader sees only the items it needs, and failures are kept', () => {
  const s = all(off, 'AWS::Lambda::EventSourceMapping').map(([, m]) => m.Properties).filter(m => m.StartingPosition); assert.equal(s.length, 2);
  const seen = s.map(m => { assert.ok(m.DestinationConfig.OnFailure.Destination); assert.ok(m.MaximumRetryAttempts > 0); return m.FilterCriteria.Filters.map(f => JSON.parse(f.Pattern).dynamodb.Keys.sk.S[0].prefix).join(); });
  assert.deepEqual(seen.sort(), ['G#', 'OUT#']);
});
test('queues: FIFO with a FIFO dead-letter queue, hidden long enough for a slow try', () => {
  const queues = all(off, 'AWS::SQS::Queue').map(([, q]) => q.Properties), q = queues.find(q => q.RedrivePolicy); assert.equal(queues.filter(q => q.FifoQueue).length, 2);
  const work = all(off, 'AWS::Lambda::Function').find(([n]) => n.startsWith('OutreachFn'))[1].Properties;
  assert.equal(q.FifoQueue, true); assert.ok(q.VisibilityTimeout >= 6 * work.Timeout, `${q.VisibilityTimeout} vs ${work.Timeout}`);
  off.hasResourceProperties('AWS::CloudWatch::Alarm', { MetricName: 'NumberOfMessagesReceived' });
});
test('every ${...} in the state machine is filled in, and each function has the settings its code reads', async () => {
  const { readFileSync } = await import('node:fs'), { join } = await import('node:path'), { ROOT } = await import('../lib/pages.js'), read = f => readFileSync(join(ROOT, 'aws/src', f), 'utf8');
  const given = Object.keys(all(off, 'AWS::StepFunctions::StateMachine')[0][1].Properties.DefinitionSubstitutions);
  assert.deepEqual([...new Set([...read('flow/definition.asl.json').matchAll(/\$\{(\w+)\}/g)].map(m => m[1]))].sort(), given.sort());
  const optional = ['DDB_ENDPOINT', 'WAIT_SECONDS'];
  for (const [name, file] of Object.entries({ ApiFn: 'api.js', StartFn: 'flow/start.js', OutreachFn: 'flow/outreach.js', WatchFn: 'flow/settle.js' })) {
    const set = Object.keys(all(on, 'AWS::Lambda::Function').find(([n]) => n.startsWith(name))[1].Properties.Environment.Variables);
    for (const [, v] of read(file).matchAll(/process\.env\.(\w+)/g)) assert.ok(set.includes(v) || optional.includes(v), `${name} needs ${v}`);
  }
});
test('every log is kept 14 days', () => { for (const t of [off, on]) for (const [n, l] of all(t, 'AWS::Logs::LogGroup')) assert.equal(l.Properties.RetentionInDays, 14, n); });
test('nothing is left behind on removal', () => { for (const t of [off, on]) for (const [n, r] of Object.entries(t.toJSON().Resources)) assert.notEqual(r.DeletionPolicy, 'Retain', n); });

test('voice is off unless asked for', () => {
  for (const type of ['AWS::ECS::Service', 'AWS::ElasticLoadBalancingV2::LoadBalancer', 'AWS::EC2::VPC', 'AWS::CloudFront::VpcOrigin']) off.resourceCountIs(type, 0);
  assert.ok(!JSON.stringify(off.toJSON()).includes('VOICE_SECRET_ARN'));
});
test('voice has no NAT gateway, a private load balancer and one small task', () => {
  on.resourceCountIs('AWS::EC2::NatGateway', 0); on.resourceCountIs('AWS::CloudFront::VpcOrigin', 1);
  on.hasResourceProperties('AWS::ElasticLoadBalancingV2::LoadBalancer', { Scheme: 'internal' });
  on.hasResourceProperties('AWS::ECS::TaskDefinition', { Cpu: '256', Memory: '512' }); on.hasResourceProperties('AWS::ECS::Service', { DesiredCount: 1 });
});
test('nothing in the voice network is open to the internet', () => {
  const rules = [...all(on, 'AWS::EC2::SecurityGroup').flatMap(([, g]) => g.Properties.SecurityGroupIngress || []), ...all(on, 'AWS::EC2::SecurityGroupIngress').map(([, r]) => r.Properties)];
  assert.equal(rules.length, 2); for (const r of rules) { assert.ok(!r.CidrIp && !r.CidrIpv6); assert.ok(r.SourcePrefixListId === 'pl-3b927c52' || r.SourceSecurityGroupId); }
});
test('the voice task may call exactly one model', () => {
  const g = grants(on).filter(g => g.actions.some(a => a.startsWith('bedrock:'))); assert.equal(g.length, 1);
  assert.equal(g[0].s.Resource, 'arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-2-5-sonic'); assert.match(g[0].name, /^VoiceTask/);
  on.hasResourceProperties('AWS::ECS::TaskDefinition', { ContainerDefinitions: [Match.objectLike({ Environment: Match.arrayWith([{ Name: 'VOICE_MODEL_ID', Value: 'amazon.nova-2-5-sonic' }, { Name: 'ORIGINS', Value: Match.anyValue() }]) })] });
});
test('voice avoids the one zone CloudFront can’t reach', () => { const s = all(on, 'AWS::EC2::Subnet'); assert.equal(s.length, 4); for (const [, x] of s) { assert.match(x.Properties.AvailabilityZoneId, /^use1-az[12]$/); assert.equal(x.Properties.AvailabilityZone, undefined); } });
