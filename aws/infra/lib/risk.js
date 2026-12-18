import { CfnOutput, Duration, RemovalPolicy } from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as apigw from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';

export function addRisk(stack, { fn, can, http, alarm }) {
  const history = new s3.Bucket(stack, 'RiskHistory', {
    blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
    encryption: s3.BucketEncryption.S3_MANAGED,
    objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
    enforceSSL: true,
    removalPolicy: RemovalPolicy.DESTROY,
    autoDeleteObjects: true
  });
  const env = { RISK_HISTORY_BUCKET: history.bucketName };
  const scoreFn = fn('RiskScoreFn', 'risk/handler.js', { timeout: 10, memory: 256, env });
  can(scoreFn, ['s3:GetObject'], history.arnForObjects('history/*'), history.arnForObjects('alerts/*'));
  const pullFn = fn('RiskPullFn', 'risk/alerts.js', { timeout: 30, memory: 256, env });
  can(pullFn, ['s3:PutObject'], history.arnForObjects('alerts/*'));
  new events.Rule(stack, 'RiskPullRule', { schedule: events.Schedule.rate(Duration.hours(1)), targets: [new targets.LambdaFunction(pullFn)] });
  http.addRoutes({ path: '/api/risk/{proxy+}', methods: [apigw.HttpMethod.GET, apigw.HttpMethod.POST], integration: new HttpLambdaIntegration('RiskIntegration', scoreFn) });
  alarm('RiskPullAlarm', pullFn.metricErrors({ period: Duration.minutes(5) }), 'Pulling GDACS, SACHET and IMD alerts failed.');
  new CfnOutput(stack, 'RiskHistoryBucket', { value: history.bucketName });
}
