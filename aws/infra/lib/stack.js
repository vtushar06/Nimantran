import { join } from 'node:path';
import { Stack, ArnFormat, Duration, RemovalPolicy, CfnOutput } from 'aws-cdk-lib';
import * as ddb from 'aws-cdk-lib/aws-dynamodb';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction, OutputFormat } from 'aws-cdk-lib/aws-lambda-nodejs';
import { DynamoEventSource, SqsDlq, SqsEventSource } from 'aws-cdk-lib/aws-lambda-event-sources';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as apigw from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as cf from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import { Secret } from 'aws-cdk-lib/aws-secretsmanager';
import * as cw from 'aws-cdk-lib/aws-cloudwatch';
import { SnsAction } from 'aws-cdk-lib/aws-cloudwatch-actions';
import { EmailSubscription } from 'aws-cdk-lib/aws-sns-subscriptions';
import { ROOT, edge, pagesCode, siteHeaders } from './pages.js';
import { addVoice } from './voice.js';
import { addRisk } from './risk.js';

// Seconds. Lambda wants a queue to hide a message for six times as long as the function that reads it may run.
const SPEAK = 20, SETTLE = 60;
const SRC = join(ROOT, 'aws/src');
// A transaction needs the permission of each write inside it.
export const READ = ['dynamodb:GetItem', 'dynamodb:Query'];
const ADVANCE = ['dynamodb:UpdateItem', 'dynamodb:ConditionCheckItem']; // the outreach functions never replace or delete an item

export class Nimantran extends Stack {
  // Without this, CDK would ask a real account which zones it has. lib/voice.js picks the actual zones.
  get availabilityZones() { return ['us-east-1a', 'us-east-1b']; }

  constructor(scope, id, { voice = false, siteHost, alarmEmail, waitSeconds, ...props }) {
    super(scope, id, { description: 'Nimantran: wedding guest travel', ...props });
    const DESTROY = RemovalPolicy.DESTROY;

    // Storage
    const table = this.table = new ddb.Table(this, 'Table', {
      partitionKey: { name: 'pk', type: ddb.AttributeType.STRING }, sortKey: { name: 'sk', type: ddb.AttributeType.STRING },
      billingMode: ddb.BillingMode.PAY_PER_REQUEST, stream: ddb.StreamViewType.NEW_IMAGE, timeToLiveAttribute: 'ttl',
      // No point-in-time backups: the family is told that erasing is for good.
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: false }, removalPolicy: DESTROY
    });
    const bucket = (name, more) => new s3.Bucket(this, name, { blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL, encryption: s3.BucketEncryption.S3_MANAGED, objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED, enforceSSL: true, removalPolicy: DESTROY, autoDeleteObjects: true, ...more });
    const site = bucket('Site'), audio = this.audio = bucket('Audio', { lifecycleRules: [{ expiration: Duration.days(30), abortIncompleteMultipartUploadAfter: Duration.days(1) }] });

    // Queues. The dead-letter queue of a FIFO queue has to be FIFO as well.
    const queue = (name, more) => new sqs.Queue(this, name, { encryption: sqs.QueueEncryption.SQS_MANAGED, enforceSSL: true, removalPolicy: DESTROY, ...more });
    const dead = queue('OutreachDead', { fifo: true, retentionPeriod: Duration.days(14), visibilityTimeout: Duration.seconds(6 * SETTLE) });
    const outreach = queue('Outreach', { fifo: true, visibilityTimeout: Duration.seconds(6 * SPEAK), deadLetterQueue: { queue: dead, maxReceiveCount: 10 } });
    const lostEvents = queue('LostEvents', { retentionPeriod: Duration.days(14) }); // stream records no function could handle

    // Functions. No reserved concurrency: a new account may have only 10 in total, and AWS won't let us reserve below what it holds back.
    // This secret guards only the rate limits (see api.js), so CloudFormation may fill it into both ends at deploy time.
    const originSecret = new Secret(this, 'OriginSecret', { description: 'Proves to ApiFn that a request came through CloudFront', generateSecretString: { passwordLength: 40, excludePunctuation: true }, removalPolicy: DESTROY });
    const fn = (name, file, { timeout = 30, memory = 256, env = {} } = {}) => new NodejsFunction(this, name, {
      entry: join(SRC, file), handler: 'handler', projectRoot: ROOT, depsLockFilePath: join(ROOT, 'aws/package-lock.json'),
      runtime: lambda.Runtime.NODEJS_22_X, architecture: lambda.Architecture.ARM_64, timeout: Duration.seconds(timeout), memorySize: memory,
      environment: { TABLE: table.tableName, NODE_OPTIONS: '--enable-source-maps', ...env },
      logGroup: new LogGroup(this, name + 'Logs', { retention: RetentionDays.TWO_WEEKS, removalPolicy: DESTROY }),
      bundling: { format: OutputFormat.ESM, target: 'node22', minify: true, sourceMap: true, sourcesContent: false, externalModules: [], mainFields: ['module', 'main'], banner: "import{createRequire}from'node:module';const require=createRequire(import.meta.url);" }
    });
    const can = (who, actions, ...resources) => who.addToRolePolicy(new iam.PolicyStatement({ actions, resources }));
    const audioObjects = audio.arnForObjects('audio/*');

    const api = this.api = fn('ApiFn', 'api.js', { timeout: 25, memory: 1024, env: { AUDIO_BUCKET: audio.bucketName, ORIGIN_SECRET: originSecret.secretValue.unsafeUnwrap() } });
    can(api, [...READ, ...ADVANCE, 'dynamodb:PutItem', 'dynamodb:DeleteItem', 'dynamodb:BatchWriteItem'], table.tableArn);
    can(api, ['s3:GetObject', 's3:DeleteObject'], audioObjects);
    api.addToRolePolicy(new iam.PolicyStatement({ actions: ['s3:ListBucket'], resources: [audio.bucketArn], conditions: { StringLike: { 's3:prefix': 'audio/*' } } }));

    // These two AWS actions can't be limited to one resource. A task token is itself unguessable.
    const speak = 'polly:SynthesizeSpeech', answer = 'states:SendTaskSuccess';
    const work = fn('OutreachFn', 'flow/outreach.js', { timeout: SPEAK, memory: 512, env: { AUDIO_BUCKET: audio.bucketName, QUEUE_URL: outreach.queueUrl } });
    can(work, [...READ, ...ADVANCE], table.tableArn); can(work, ['s3:PutObject', 's3:DeleteObject'], audioObjects); can(work, [speak, answer], '*');
    const watch = fn('WatchFn', 'flow/settle.js', { timeout: SETTLE, memory: 512, env: { QUEUE_URL: outreach.queueUrl } });
    can(watch, [...READ, ...ADVANCE], table.tableArn); can(watch, ['sqs:SendMessage'], outreach.queueArn); can(watch, [answer], '*');

    const machine = new sfn.StateMachine(this, 'OutreachFlow', {
      definitionBody: sfn.DefinitionBody.fromFile(join(SRC, 'flow/definition.asl.json')), definitionSubstitutions: { QueueUrl: outreach.queueUrl, SettleFunctionArn: watch.functionArn },
      logs: { destination: new LogGroup(this, 'OutreachFlowLogs', { logGroupName: `/aws/vendedlogs/states/${id}-outreach`, retention: RetentionDays.TWO_WEEKS, removalPolicy: DESTROY }), level: sfn.LogLevel.ERROR, includeExecutionData: false }, removalPolicy: DESTROY
    });
    can(machine, ['sqs:SendMessage'], outreach.queueArn); can(machine, ['lambda:InvokeFunction'], watch.functionArn);
    // The map starts one child run per household. Its own policy, because a machine can't wait for a policy that names it.
    const runs = name => this.formatArn({ service: 'states', resource: 'execution', resourceName: machine.stateMachineName + name, arnFormat: ArnFormat.COLON_RESOURCE_NAME });
    new iam.Policy(this, 'OutreachFlowChildren', { roles: [machine.role], statements: [
      new iam.PolicyStatement({ actions: ['states:StartExecution'], resources: [machine.stateMachineArn] }),
      new iam.PolicyStatement({ actions: ['states:DescribeExecution', 'states:StopExecution'], resources: [runs(':*'), runs('/*')] })
    ] });
    const start = fn('StartFn', 'flow/start.js', { timeout: 60, memory: 512, env: { STATE_MACHINE_ARN: machine.stateMachineArn, ...(waitSeconds && { WAIT_SECONDS: String(waitSeconds) }) } });
    can(start, [...READ, ...ADVANCE], table.tableArn); can(start, ['states:StartExecution'], machine.stateMachineArn); can(start, [answer], '*');

    // Wiring
    const when = (events, prefix) => lambda.FilterCriteria.filter({ eventName: events, dynamodb: { Keys: { sk: { S: lambda.FilterRule.beginsWith(prefix) } } } });
    const stream = (filters, more) => new DynamoEventSource(table, { startingPosition: lambda.StartingPosition.TRIM_HORIZON, filters, batchSize: 10, retryAttempts: 10, maxRecordAge: Duration.hours(1), bisectBatchOnError: true, reportBatchItemFailures: true, onFailure: new SqsDlq(lostEvents), ...more });
    start.addEventSource(stream([when(['INSERT'], 'OUT#')], { retryAttempts: 100, maxRecordAge: Duration.hours(6) }));
    watch.addEventSource(stream([when(['MODIFY', 'REMOVE'], 'G#')], { batchSize: 100, maxBatchingWindow: Duration.seconds(1) })); // one approval can change 32 items at once
    watch.addEventSource(new SqsEventSource(dead, { batchSize: 5, reportBatchItemFailures: true }));
    work.addEventSource(new SqsEventSource(outreach, { batchSize: 5, maxConcurrency: 4, reportBatchItemFailures: true }));

    // API. CloudFront sends ORIGIN_SECRET with each request; the address API Gateway gives us is not secret and can be called directly.
    const http = new apigw.HttpApi(this, 'Api', { createDefaultStage: false, description: 'Nimantran API' });
    http.addRoutes({ path: '/api/{proxy+}', methods: [apigw.HttpMethod.ANY], integration: new HttpLambdaIntegration('ApiIntegration', api) });
    new apigw.HttpStage(this, 'ApiStage', { httpApi: http, stageName: '$default', autoDeploy: true, throttle: { rateLimit: 100, burstLimit: 200 } });

    // Website
    const h = siteHeaders(), https = cf.ViewerProtocolPolicy.REDIRECT_TO_HTTPS;
    const csp = h['content-security-policy'].replace("connect-src 'self'", `connect-src 'self'${siteHost ? ' wss://' + siteHost : ''}`) + `; media-src 'self' blob: https://${audio.bucketRegionalDomainName}`;
    const security = new cf.ResponseHeadersPolicy(this, 'SecurityHeaders', {
      securityHeadersBehavior: {
        contentSecurityPolicy: { contentSecurityPolicy: csp, override: true }, contentTypeOptions: { override: true },
        referrerPolicy: { referrerPolicy: h['referrer-policy'], override: true },
        strictTransportSecurity: { accessControlMaxAge: Duration.days(365), override: true }
      },
      customHeadersBehavior: { customHeaders: [{ header: 'X-Robots-Tag', value: h['x-robots-tag'], override: true }, { header: 'Permissions-Policy', value: h['permissions-policy'].replace('microphone=()', 'microphone=(self)'), override: true }] }
    });
    const edgeFn = (name, code) => [{ eventType: cf.FunctionEventType.VIEWER_REQUEST, function: new cf.Function(this, name, { code: cf.FunctionCode.fromInline(code), runtime: cf.FunctionRuntime.JS_2_0 }) }];
    const viewerIp = edgeFn('ViewerIp', edge('viewer-ip.js'));
    const live = { viewerProtocolPolicy: cf.ViewerProtocolPolicy.HTTPS_ONLY, cachePolicy: cf.CachePolicy.CACHING_DISABLED, responseHeadersPolicy: security, functionAssociations: viewerIp };
    const cdn = this.cdn = new cf.Distribution(this, 'Cdn', {
      comment: 'Nimantran', httpVersion: cf.HttpVersion.HTTP2_AND_3, priceClass: cf.PriceClass.PRICE_CLASS_200, // includes India
      defaultBehavior: { origin: origins.S3BucketOrigin.withOriginAccessControl(site), viewerProtocolPolicy: https, cachePolicy: cf.CachePolicy.CACHING_OPTIMIZED, responseHeadersPolicy: security, functionAssociations: edgeFn('Pages', pagesCode()) },
      additionalBehaviors: {
        '/api/*': { ...live, allowedMethods: cf.AllowedMethods.ALLOW_ALL, originRequestPolicy: cf.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
          origin: new origins.HttpOrigin(`${http.apiId}.execute-api.${this.region}.${this.urlSuffix}`, { protocolPolicy: cf.OriginProtocolPolicy.HTTPS_ONLY, customHeaders: { 'x-origin-secret': originSecret.secretValue.unsafeUnwrap() } }) }
      }
    });

    // Alarms, with an email only if one is given: -c alarmEmail=...
    const topic = alarmEmail && new sns.Topic(this, 'Alarms', { enforceSSL: true }); if (topic) topic.addSubscription(new EmailSubscription(alarmEmail));
    this.alarm = (name, metric, description, threshold = 1, periods = 1) => { const a = new cw.Alarm(this, name, { metric, threshold, evaluationPeriods: periods, comparisonOperator: cw.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD, treatMissingData: cw.TreatMissingData.NOT_BREACHING, alarmDescription: description }); if (topic) a.addAlarmAction(new SnsAction(topic)); };
    const minute = { period: Duration.minutes(1) };
    // WatchFn empties the dead-letter queue within seconds, so this counts messages read, not messages waiting.
    this.alarm('DeadLetterAlarm', dead.metricNumberOfMessagesReceived({ ...minute, statistic: 'sum' }), 'A household’s voice note failed every retry. Ring them.');
    this.alarm('LostEventsAlarm', lostEvents.metricApproximateNumberOfMessagesVisible({ ...minute, statistic: 'max' }), 'A table change was never handled: an approval may not have started, or an answer may not have been noticed.');
    this.alarm('FlowFailedAlarm', machine.metricFailed({ period: Duration.minutes(5) }), 'An outreach run failed.');
    this.alarm('ApiErrorAlarm', api.metricErrors({ period: Duration.minutes(5) }), 'The API crashed or timed out.', 3);

    if (voice) addVoice(this, { live, can });
    addRisk(this, { fn, can, http, alarm: this.alarm });
    new CfnOutput(this, 'SiteUrl', { value: 'https://' + cdn.distributionDomainName });
    new CfnOutput(this, 'TableName', { value: table.tableName });
    new CfnOutput(this, 'StateMachineArn', { value: machine.stateMachineArn });
    new CfnOutput(this, 'SiteBucket', { value: site.bucketName });
    new CfnOutput(this, 'DistributionId', { value: cdn.distributionId });
    new CfnOutput(this, 'Voice', { value: String(voice) });
  }
}
