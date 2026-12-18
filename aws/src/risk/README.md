# Safar Kundli

`score(leg, ctx)` is the only risk score. Fog, rain, cyclones, snow, cold, airline cancellations, railway notices, waitlists, road closures, strikes and landslides are the same shape: a hazard module returns `{ hazard, level, reason, source }` or nothing. `score` never special-cases one of them.

```js
import { score, rankOptions } from './score.js';

score(leg, { now, alerts, news });
rankOptions([leg, leg], { now, alerts, news });
```

`now` is an instant. A leg's `dep` is a local timestamp, and only its date is used, the same way `web/fog.js` reads a train. Pass `alerts: []` or `news: []` when that feed was checked and was empty. Leave them out when the feed was not loaded: the reason says so, and no number is filled in.

## Result

| Field | Meaning |
| --- | --- |
| `score` | 0 to 100. Each hit has a weight, high 80, medium 45, low 20. Weights combine as `1 - product(1 - weight/100)`, rounded. One high is 80. Two highs are 96. |
| `band` | `high` from 67, `medium` from 34, otherwise `low` |
| `reasons` | One line per hit, then one line per missing input. With no hits, the last line names every check. |
| `sources` | `{ name, url, checked }` for every figure and every table that was opened |
| `top` | The highest hit, with its source. Equal levels keep the earlier module. |
| `findings` | The hits and the missing-input notes |

`rankOptions` sorts the safer leg first (lower score), then by label.

Nothing here books, pays, or changes a ticket. A waitlist position is a simulated feed and the reason says so.

## Bars

These are our bars, named in `levels.js`. A cited figure is what gets compared with them.

| Check | High | Medium |
| --- | --- | --- |
| Mean daily rain | 15 mm or more | 8 mm or more |
| Mean daily minimum | 2°C or lower | 8°C or lower |
| Mean daily snowfall | 2 mm or more | 0.2 mm or more |
| Fog-day share | 0.25 or more | 0.1 or more |
| DGCA cancellation rate | 5% or more | 2% or more |
| Waitlist position | above 10 | above 3 |

GDACS Red and Orange, and CAP Extreme and Severe, are high. GDACS Green, and CAP Moderate, are medium. A CAP alert with no severity stays medium and says the severity was missing. A story stays `reported` (medium) until its `status` is `confirmed` (high).

The latest DGCA month in the table is used only for a departure in that month or later, and the reason says when the report is older than the journey. It is not used for an earlier month.

## History

`history/*.json` is the snapshot. Each file has `source.name`, `source.url` and `source.checked`.

- Open-Meteo Historical Weather API, daily, 2015-01-01 to 2024-12-31, for Delhi, Patna, Kolkata, Mumbai, Chennai, Jaipur, Lucknow, Amritsar, Srinagar, Bengaluru and Malda. The coordinates are the grid point Open-Meteo returned. Fog-day share counts weather codes 45 and 48. In this extract that share is 0 at every city, so the published fog list is what scores fog. We do not invent a fog-day rate.
- NOAA Global Summary of the Month, station `IN022021900`, mean of each year's monthly minimum temperature. That is the coldest night of the month, not the typical night, and the reason says so. It is added only when the Open-Meteo cold bar is already crossed.
- DGCA domestic traffic report for October 2026. The all-airline row is stored and is not applied to an unnamed carrier.
- Railway notices beyond the fog list. None were loaded on 2026-12-18.

Upload them after deploy:

```bash
RISK_HISTORY_BUCKET=<RiskHistoryBucket output> node aws/src/risk/load-history.js
```

The script writes `history/<id>.json` and sets metadata `source-name`, `source-url` and `source-checked`. `RiskScoreFn` reads those keys when they exist and otherwise uses the copy bundled with the function. `RiskPullFn` writes `alerts/latest.json` every hour from GDACS, SACHET and the IMD CAP feed listed by the WMO Register of Alerting Authorities. A pull that fails on every feed leaves the previous object in place.

## Routes

API Gateway sends these to `RiskScoreFn`:

- `GET /api/risk/demo` ranks the fictional routes in `demo.js`. The note says the waitlist and the coast cyclone are simulated.
- `POST /api/risk/score` with `{ leg, now, alerts, news }`
- `POST /api/risk/rank` with `{ options, now, alerts, news }`

The response leg keeps mode, number, times, place names and booking status. It drops a phone, a room, or any other field that was hanging on the leg.

## Video

Show `GET /api/risk/demo` (the ranked list and the cited percents and millimetres) and the hourly rule on `RiskPullFn`. The host banner that names `top.hazard` is the UI lane.
