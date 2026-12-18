# Nimantran on AWS: shared design

Region `us-east-1`. Node 22, ES modules, plain JavaScript, AWS SDK v3. Reuse `src/wedding.js` (`Book`, `Problem`, `newId`, `hash`, `mins`) and `web/plan.js`; never copy their rules.

## Pieces
CloudFront (one domain) serves:
- default: private S3 bucket holding `web/`. A CloudFront Function maps `/w/<id>` to `/host.html`, `/g/<id>` to `/guest.html`, `/new` to `/new.html`, `/privacy` to `/privacy.html`.
- `/api/*`: API Gateway HTTP API -> `ApiFn`. Never cached; Authorization forwarded.
- `/voice`: WebSocket to the voice server (Fargate behind an ALB). Optional part of the stack: CDK context `voice=true`, because it costs money while running.

When a plan is approved: DynamoDB write -> stream -> `StartFn` -> Step Functions (one run per plan) -> one branch per household -> SQS -> `OutreachFn` -> waits for an answer -> `WatchFn` settles it.

## Storage (`aws/src/store.js`, agent CORE)
One table, env `TABLE`, string keys `pk`, `sk`, TTL attribute `ttl`, stream NEW_IMAGE.
- `pk = W#<weddingId>`
- `sk = META`: `{ v, data }`, v is the book version
- `sk = G#<00..31>`: `{ data: { <guestId>: guest } }`, shard = stable hash of guest id mod 32. Sharded so any change, even 800 guests, fits in ONE transaction.
- `sk = R#<replanId>`: `{ data: replan }`
- `sk = OUT#<replanId>`: the outbox, written in the SAME transaction as the approval: `{ type: 'replan.approved', weddingId, replanId, guestIds: [...] }`
- `sk = O#<replanId>#<guestId>`: outreach state, owned by agent FLOW, one small item per household
- `sk = L#...`: rate-limit counters may use `pk = L#<ip-hash>`

Exports:
```js
export async function read(weddingId, fn, opts)    // loads the book, returns fn(book); 404 Problem if it doesn't exist
export async function change(weddingId, fn, opts)  // loads, runs fn(book), writes only changed items in one TransactWrite conditioned on META.v, retries conflicts with jitter; returns fn's result
export async function createBook(details)          // -> { id, key }
export async function removeBook(weddingId)        // removes every item under the pk
export const ddb, TABLE                            // document client (honours env DDB_ENDPOINT for DynamoDB Local)
```
`fn` may run more than once, so it must have no side effects. `ttl` = 90 days after the ceremony on every item.

## API (`aws/src/api.js`, agent CORE)
Lambda handler (payload 2.0). `test/smoke.js` checks every route on a running site. Extra host-only routes (same Bearer host key):
- `GET /api/w/:id/outreach/:replanId` -> `{ running, startedAt, households: [{ guestId, state, tries, audio, updatedAt }] }`, via `listOutreach(weddingId, replanId)` from `aws/src/flow/state.js`
- `POST /api/w/:id/outreach/:replanId/crash` `{ on: true|false }` -> `setCrash(weddingId, replanId, on)` from the same file. Demo switch: makes the worker fail, so people can watch the queue recover. Scoped to that one plan and expires by itself after 60 seconds.
Extra guest routes (Bearer guest token):
- `GET /api/g/:id/audio` -> `{ url|null }`, short-lived presigned URL to their voice note
- `POST /api/g/:id/voice` -> `{ ticket }|{ ticket: null }`, see Voice. Null when env `VOICE_SECRET_ARN` is unset.
`GET /api/health` also returns `{ aws: true, voice: boolean }`. The frontend uses `voice` to show live calls only when they are on.

Safar Kundli (`aws/src/risk/`, agent RISK) is a separate Lambda, `RiskScoreFn`, on the same HTTP API:

- `GET /api/risk/demo` -> fictional routes ranked safest first. `note` says which feeds are simulated.
- `POST /api/risk/score` `{ leg, now?, alerts?, news? }` -> `{ score, band, reasons, sources, top, findings }`.
- `POST /api/risk/rank` `{ options, now?, alerts?, news? }` -> `{ ranked }`, at most 20 legs.

`RiskPullFn` writes `alerts/latest.json` in the history bucket. Env `RISK_HISTORY_BUCKET`. The response drops any phone or other extra field on the leg. Contract: `aws/src/risk/README.md`.

## Outreach flow (`aws/src/flow/`, agent FLOW)
Outreach states: `queued`, `preparing`, `ready` (voice note made, waiting for the guest), `confirmed`, `help`, `noreply` (timed out: the family should ring them), `failed` (gave up after retries: the family should ring them). Final: confirmed, help, noreply, failed.
- `start.js` `StartFn`: stream events for new `OUT#` items. Execution name = `<weddingId>-<replanId>`, so a repeat is harmless. Writes `queued` items.
- `outreach.js` `OutreachFn`: SQS FIFO (group = household, dedupe id = replan+guest+try), partial batch responses. Makes a Hindi or English voice note with Amazon Polly into S3 at `audio/<weddingId>/<replanId>/<guestId>.mp3`, fixed wording templates only (no model writes travel facts). Safe to run twice.
- `state.js`: `listOutreach`, `setCrash`, `audioKey`, and every state change. States only move forward.
- `settle.js` `WatchFn`: table stream for guest shards (or a better design if it finds one): when a household confirms, asks for help, is removed or is replanned, finishes its waiting Step Functions task. Timeout -> `noreply`. Dead-letter queue -> `failed`. Nobody may ever be left in a non-final state when the execution ends.
- `definition.asl.json`: the state machine, with `${...}` substitutions listed at the top of `aws/src/flow/README.md`. Use a Map with bounded concurrency and `waitForTaskToken`; respect the 25,000-event history limit and 256 KB payload limit for 800 households.
Guests are never contacted automatically on WhatsApp: the family still presses send. Say so honestly.

## Voice (`aws/voice/`, agent VOICE)
Container, port 8080, `GET /voice/health` and WebSocket `/voice?ticket=...`. Bridges browser audio to Amazon Nova 2.5 Sonic (`amazon.nova-2-5-sonic`) bidirectional streaming on Bedrock, Hindi and English.
- `ticket.js`: `sign({ weddingId, guestId }, secret)` / `verify(ticket, secret)`, HMAC, 60-second life. The API imports this. Secret in Secrets Manager (`VOICE_SECRET_ARN`).
- The model gets only this guest's own view and the tools `get_plan`, `confirm_plan`, `ask_for_help`, each done through `change()`/`read()` and `Book`. It can never pick a route or state travel facts outside the plan. Server enforces this, not the prompt. Confirming needs the option id the guest was told.
- Browser -> server: binary frames, 16 kHz mono PCM16 LE. Server -> browser: binary frames, 24 kHz mono PCM16 LE, plus JSON text frames `{type:'ready'}`, `{type:'text',who:'guest'|'nimantran',text}`, `{type:'interrupted'}`, `{type:'plan',state}`, `{type:'end',reason}`, `{type:'error',message}`. Browser may send `{type:'stop'}`. Max call length 4 minutes.

## Infra (`aws/infra/`, agent INFRA)
AWS CDK in JavaScript, own `package.json`. One stack `Nimantran`. Outputs: `SiteUrl`, `TableName`, `StateMachineArn`. Least-privilege IAM, encryption, log retention 14 days, alarms on the dead-letter queue, a budget-conscious default, removal policy DESTROY (hackathon data). Lambdas bundled with esbuild.
Lambda entry points: `aws/src/api.js`, `aws/src/flow/start.js`, `outreach.js`, `settle.js`, each exporting `handler`.
Env names: `TABLE`, `AUDIO_BUCKET`, `QUEUE_URL`, `STATE_MACHINE_ARN`, `VOICE_SECRET_ARN`, `DDB_ENDPOINT` (local only).

## Frontend (`web/`, agent UI)
Same Indian theme. No AWS features shown unless `/api/health` says so.

## Dependencies
`aws/package.json` (CORE owns) holds Lambda dependencies. `aws/infra/package.json` INFRA. `aws/voice/package.json` VOICE.
