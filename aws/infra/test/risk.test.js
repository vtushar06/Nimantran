import test from 'node:test';
import assert from 'node:assert/strict';
import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { Nimantran } from '../lib/stack.js';

const template = Template.fromStack(new Nimantran(new App(), 'Nimantran', { env: { account: '111111111111', region: 'us-east-1' } }));
const list = value => [value].flat();
const grants = () => Object.entries(template.findResources('AWS::IAM::Policy')).flatMap(([name, policy]) => policy.Properties.PolicyDocument.Statement.map(statement => ({ name, actions: list(statement.Action), on: JSON.stringify(statement.Resource) })));
const fn = (prefix) => Object.entries(template.findResources('AWS::Lambda::Function')).find(([name]) => name.startsWith(prefix))[1];

test('the history bucket is private and the score and pull functions use it', () => {
  template.hasResourceProperties('AWS::S3::Bucket', { PublicAccessBlockConfiguration: { BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true }, BucketEncryption: Match.anyValue() });
  assert.deepEqual(fn('RiskScoreFn').Properties.Environment.Variables.RISK_HISTORY_BUCKET, fn('RiskPullFn').Properties.Environment.Variables.RISK_HISTORY_BUCKET);
  assert.equal(fn('RiskScoreFn').Properties.Runtime, 'nodejs22.x');
  assert.equal(fn('RiskPullFn').Properties.Timeout, 30);
  template.hasResourceProperties('AWS::Events::Rule', { ScheduleExpression: 'rate(1 hour)', State: 'ENABLED' });
  template.hasResourceProperties('AWS::ApiGatewayV2::Route', { RouteKey: 'GET /api/risk/{proxy+}' });
  template.hasResourceProperties('AWS::ApiGatewayV2::Route', { RouteKey: 'POST /api/risk/{proxy+}' });
  assert.ok(template.toJSON().Outputs.RiskHistoryBucket);
});

test('pull can only write alerts, and score can only read history and alerts', () => {
  const pull = grants().filter(grant => grant.name.startsWith('RiskPullFn'));
  const score = grants().filter(grant => grant.name.startsWith('RiskScoreFn'));
  assert.deepEqual([...new Set(pull.flatMap(grant => grant.actions))], ['s3:PutObject']);
  assert.match(pull.map(grant => grant.on).join(' '), /alerts\/\*/);
  assert.equal(pull.some(grant => grant.on.includes('history')), false);
  assert.deepEqual([...new Set(score.flatMap(grant => grant.actions))], ['s3:GetObject']);
  const resources = score.map(grant => grant.on).join(' ');
  assert.match(resources, /history\/\*/);
  assert.match(resources, /alerts\/\*/);
  assert.equal(grants().some(grant => grant.name.startsWith('Risk') && grant.actions.some(action => action.startsWith('dynamodb:'))), false);
});

test('a pull error raises an alarm', () => {
  template.hasResourceProperties('AWS::CloudWatch::Alarm', { MetricName: 'Errors', Threshold: 1, AlarmDescription: 'Pulling GDACS, SACHET and IMD alerts failed.' });
});
