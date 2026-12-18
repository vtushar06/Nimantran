# Data model

One DynamoDB table (env `TABLE`), string keys `pk` and `sk`, TTL attribute `ttl`, stream `NEW_IMAGE`. Only `aws/src/store.js` and each lane's own state module build key strings. Every other module goes through those.

## Today

Exact detail in [aws/DESIGN.md](../aws/DESIGN.md).

| pk | sk | Holds | Owner |
| --- | --- | --- | --- |
| `W#<eventId>` | `META` | `{ v, data }`: event details and book version | core |
| `W#<eventId>` | `G#00`..`G#31` | guests, sharded by guest id so any change fits one transaction | core |
| `W#<eventId>` | `R#<replanId>` | a re-plan | core |
| `W#<eventId>` | `OUT#<replanId>` | outbox, written with the approval | core |
| `W#<eventId>` | `O#<replanId>#<guestId>` | outreach state per household | flow |
| `W#<eventId>` | `CRASH#<replanId>` | demo crash switch | flow |
| `L#<ip-hash>` | ... | rate limits | core |

Every item expires 90 days after the event starts.

## Target: any event (R18)

Proposed. The R18 PR settles it and updates this file.

| Term | Meaning | Replaces |
| --- | --- | --- |
| event | One gathering: a wedding, a fest, a meetup. Has a template, a venue, a time zone, sessions, hosts | wedding, book |
| session | One part of an event with its own time and place: haldi, sangeet, a keynote | ceremony, `start` |
| host | Someone who runs the event and gets alerts | family, `host`, `hostPhone` |
| guest | A household invited to the event, with size, language, needs (`elder`, `stepFree`), trip | guest |
| template | Wording, session types, roles and helpline facts for a kind of event | (wedding words in code) |
| traveller | A Mehmaan Mode user, across events and personal trips (R19) | new |
| trip | One journey: legs, each with mode, number, times, booking status | `trip` |

Proposed keys:

| pk | sk | Holds | Owner |
| --- | --- | --- | --- |
| `E#<eventId>` | `META` | event, incl. `template`, `tz`, venue | core |
| `E#<eventId>` | `S#<sessionId>` | session | core |
| `E#<eventId>` | `H#<hostId>` | host | core |
| `E#<eventId>` | `G#00`..`G#31` | guests, unchanged | core |
| `E#<eventId>` | `PLACE#<placeId>` | gates, lots, landmarks marked by hosts | maps |
| `E#<eventId>` | `NEWS#<storyId>` | matched story: headline, link, our summary, status | risk |
| `E#<eventId>` | `KB#<factId>` | helpline facts: schedule, parking, menu, rooms | voice |
| `U#<travellerId>` | `TRIP#<tripId>` | a traveller's trip, event or personal | intake |
| `U#<travellerId>` | `RAD#<tripId>#<kind>` | booking radar reminder state | flow |
| `U#<travellerId>` | `DOC#<docId>` | a forwarded invite or ticket, fields with confidence | intake |

Templates are files in `aws/src/templates/<name>.js` (wedding first, then `fest` or `meetup`), not table items, so switching a template needs no data change.

## S3 (risk)

The history bucket is private. `RiskScoreFn` reads it. `RiskPullFn` writes only the alert key. The load script writes the history keys, with `source-name`, `source-url` and `source-checked` on each object.

| Key | Holds |
| --- | --- |
| `history/<tableId>.json` | One cited table: climate, NOAA monthly minimums, DGCA cancellation rates, or railway notices. The same files are bundled with the scorer and used when the object is not there yet. |
| `alerts/latest.json` | The latest GDACS, SACHET and IMD CAP snapshot: `{ checked, alerts, errors }`. A failed pull does not replace it. |

## Rules

- A guest's trip, location and room are readable by that guest and the hosts only.
- Location history is deleted when the guest arrives; invites, tickets and locations are deleted after the event (`ttl`).
- Add your key prefixes to the tables above in the same PR as the code that writes them.
