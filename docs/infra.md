# Infrastructure

Everything runs on AWS in `us-east-1`, created by one CDK stack named `Nimantran` in `aws/infra/`. Commands for sign-in, deploy, cost and teardown are in [aws/README.md](../aws/README.md); this file is the set of rules every lane follows when it adds AWS resources.

## Ground rules

- Region `us-east-1` for everything. The one exception in the PRD, SMS over Indian routes, is not in the demo.
- Serverless first: Lambda, Step Functions, EventBridge Scheduler, DynamoDB on demand, S3, API Gateway HTTP API, CloudFront. Anything that bills by the hour (Fargate, load balancers, Connect numbers) sits behind a CDK context flag that defaults to off, as `voice=true` does today.
- Every resource is in CDK. Nothing is created by hand in the console, not even "just to try". If you tried something by hand, delete it and write it in CDK.
- Removal policy `DESTROY` and log retention two weeks, as in `stack.js`. This is hackathon data.
- No account id, ARN of a real account, key or secret in a file. The account comes from the signed-in profile. Secrets go in Secrets Manager, created by CDK.

## Adding resources for your lane

1. Create `aws/infra/lib/<lane>.js` exporting `add<Lane>(stack, shared)`. Copy the shape of `lib/voice.js`.
2. `shared` is what `stack.js` already built that lanes may use: the table, the `fn(name, file, opts)` Lambda helper, the API, the alarm topic. If you need something it doesn't hand out yet, add it to `shared` in `stack.js` with the smallest change and say so in the PR.
3. Add one import and one call to `stack.js`. Behind a context flag if it costs money while idle.
4. Lambda entry points live in `aws/src/<lane>/` and export `handler`. They are bundled by `fn()` with esbuild; no separate build.
5. Write `aws/infra/test/<lane>.test.js`: assert each resource, its settings, and the exact IAM actions and resources each role gets. `stack.test.js` shows how (`grants`, `holding`).
6. Run `npm test` in `aws/infra`, then `npx cdk synth --quiet` to be sure it builds.

## IAM

- Least privilege: name the action and the resource. No `*` actions. A `*` resource only where the service has no resource-level permissions, and then say so in the PR.
- Bedrock: allow `bedrock:InvokeModel` (or `InvokeModelWithBidirectionalStream`) on the exact foundation-model ARN, not on all models.
- A function that only reads gets only `GetItem` and `Query`. Outreach functions never replace or delete, as now.

## Environment names

Existing: `TABLE`, `AUDIO_BUCKET`, `QUEUE_URL`, `STATE_MACHINE_ARN`, `VOICE_SECRET_ARN`, `DDB_ENDPOINT` (local only), `WAIT_SECONDS`, `RISK_HISTORY_BUCKET` (Safar Kundli history and the latest alert snapshot).

New names are `UPPER_SNAKE`, start with the lane when they belong to one lane (`RISK_ALERTS_URL`, `MAPS_TRACKER_NAME`), and are added to this list in the same PR.

## AWS services by lane

From the PRD. A lane that wants a service not on this list asks first in its PR.

| Lane | Services |
| --- | --- |
| core | DynamoDB, Lambda, API Gateway, CloudFront, S3 |
| flow | Step Functions, SQS, EventBridge Scheduler, Polly |
| risk | Lambda, S3 (history tables), EventBridge (schedules for feed pulls), Bedrock (Nova 2 Lite for news sorting) |
| maps | Amazon Location Service (places, routes, `OptimizeWaypoints`, trackers, geofences) |
| voice | Bedrock (Nova Sonic), Bedrock Knowledge Bases, Bedrock Guardrails, AgentCore (Memory, Observability), Fargate, AWS End User Messaging (WhatsApp), Amazon Connect, Nova Act |
| intake | Bedrock Data Automation, S3 |
| ui | CloudFront, S3, and a live channel to the browser (API Gateway WebSocket or AppSync Events, decided in R11) |

## Cost

- The whole build fits in new-account credits. Before the first deploy, set a budget with an email alert in Billing.
- Every PR that adds a resource states, in its "Cost" section, what it costs idle and per use, with a link to the AWS pricing page and the date read.
- Turn off anything hourly after each demo session (`npm run deploy` without `--voice`).

## Who deploys

There is one shared AWS account and one stack. Agents don't deploy from a branch on their own: two branches deploying the same stack undo each other. A person deploys `main`, or a branch when asked for a "Done when" check that needs real AWS, and says so in the PR.

## CI

`.github/workflows/check.yml` runs `scripts/check.sh` on every PR and on `main`, with DynamoDB Local as a service. It never touches AWS and holds no AWS credentials.
