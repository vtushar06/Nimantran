# Lanes

A lane is a slice of the repo that one agent can work in without stepping on another. Each agent works in one lane at a time. The PRD's people map onto lanes in the last column.

| Lane | Owns | PRD requirements | Person in the PRD |
| --- | --- | --- | --- |
| core | `src/wedding.js`, `aws/src/store.js`, `aws/src/api.js`, `aws/src/templates/`, `aws/package.json` | R18 | Backend |
| flow | `aws/src/flow/`, `aws/src/radar/`, `web/plan.js` | R4, R9 | Backend |
| risk | `aws/src/risk/`, `aws/src/news/`, `web/fog.js` | R5, R6, R14, R15 | Backend (R5, R14), AI (R6, R15) |
| maps | `aws/src/maps/` | R8, R10, R13 | Backend |
| voice | `aws/voice/`, `aws/src/helpline/` | R1, R7, R16, R17 | AI |
| intake | `aws/src/intake/` | R2, R3, R12, R19 | AI |
| ui | `web/` except `plan.js` and `fog.js` | R11, the screens of every other requirement | Kanishk |
| infra | `aws/infra/lib/stack.js`, `aws/infra/app.js`, `aws/infra/deploy.js`, `aws/infra/package.json` | wiring for all of the above | shared, see below |

Each lane also owns its tests: `test/` for the root, `aws/test/<lane>/` for the Lambda code, `aws/voice/test/`, `aws/infra/test/<lane>.test.js`.

## Shared files, and how not to collide on them

| File | Rule |
| --- | --- |
| `aws/infra/lib/stack.js` | Each lane puts its resources in its own `aws/infra/lib/<lane>.js`, exporting `add<Lane>(stack, shared)`. `stack.js` gets one import and one call per lane. `lib/voice.js` is the model to copy |
| `aws/package.json` | Add a dependency in its own small commit, so a rebase conflict is one line |
| `aws/src/api.js` | New routes live in the lane's own module, which exports a route table. Core mounts it with one line |
| `src/wedding.js` | Core only. Other lanes ask core for a new `Book` action in their PR's "Questions" |
| `web/*.css`, `web/common.js` | UI only. Other lanes describe what a screen needs in the task file |
| `docs/data-model.md` | Each lane adds its own key prefixes to the registry in the same PR as the code |

## Contracts each lane provides

Write these down in the lane's `README.md` (`aws/src/<lane>/README.md`) as soon as they exist, so other lanes can build against them before the code is merged.

### core

- `read(eventId, fn)` and `change(eventId, fn)` from `aws/src/store.js` are the only way to load or change an event. `fn` may run twice, so it has no side effects.
- The event, session, host and template model (R18). Until R18 merges, the code says `weddingId`; new code names its parameters `eventId` and passes them straight through.
- Every API route is listed in `aws/DESIGN.md` and checked end to end by `test/smoke.js`.

### flow

- Booking radar: schedules in EventBridge Scheduler, one per trip deadline. Emits `radar.due`, `radar.waitlist.stuck`, `radar.planb`.
- Re-plan: a Step Functions run per disruption. Input `{ eventId, trigger, guestIds }`. Includes the host approval step (`waitForTaskToken`).

### risk

- `score(leg, ctx)` returns `{ score: 0..100, band: 'low'|'medium'|'high', reasons: [string], sources: [{ name, url, checked }], top, findings }`. `ctx` includes `now`, and `alerts` or `news` when that feed was loaded (`[]` means it was checked and empty). `rankOptions(legs, ctx)` puts the safer leg first. Bars are in `aws/src/risk/levels.js`. Every number in `reasons` has a source or is one of those bars. See `aws/src/risk/README.md`.
- News watch emits `news.match { eventId, guestIds, story: { headline, url, outlet, status: 'reported'|'confirmed' } }`. It stores only headline, link and our own one-line summary.

### maps

- Venue, gates and host-marked landmarks per event. `directions(eventId, from)` returns a Google Maps link to the right gate plus spoken landmark steps.
- Geofence entry emits `guest.arrived { eventId, guestId, gate }`.
- Pickups: `groupPickups(arrivals)` returns cars, using Location Service `OptimizeWaypoints`.

### voice

- RSVP call tools write through `change()` only, for the guest named by the call ticket, never by the model.
- Helpline: `answer({ eventId, guestId, channel, question })` returns `{ text, grounded: boolean, handover: boolean }`. The same function serves calls (R7) and WhatsApp (R16).

### intake

- `readInvite(file)` and `readTicket(file)` return fields, each with `{ value, confidence }` from Bedrock Data Automation.
- Mehmaan Mode calendar and `clashes(calendar)` returning overlaps with a leave-by time or a connecting route.

### ui

- No AWS-only feature shows unless `GET /api/health` says it is available.
- The control room updates without a page refresh.
- All wording comes from the event's template.

### infra

- Each lane's construct file follows [infra.md](infra.md). The person who merges a lane's PR checks `npm test` in `aws/infra` passed and that the stack still synthesises.
