# Decisions

Newest first. One entry per decision: what, why, and what it rules out. Add an entry in the PR that makes the decision.

## 2026-12-18: Safar Kundli combines hazards by weight

- **What:** each hazard returns one level or nothing. High is 80, medium 45, low 20. The score is `round(100 * (1 - product(1 - weight/100)))`, capped by that product at 100. High is 67 and up, medium is 34 and up. The same bars in `aws/src/risk/levels.js` apply to every hazard. The October 2026 DGCA report is used for that month and later departures only, and the reason says when it is older than the journey. Open-Meteo weather codes 45 and 48 produced a fog-day share of 0 for every loaded city, so seasonal fog is not invented; the published fog list is the fog source. NOAA station `IN022021900` is the mean of yearly monthly minimums (the coldest night), quoted only beside an Open-Meteo cold hit, and described as such.
- **Why:** one formula means a new hazard is another module, not a new scoring rule. Stacking two highs (96) ranks worse than one high (80), which is what the demo routes need. Citing a figure we do not have would break the product rule.
- **Rules out:** a hand-tuned score per hazard, using the all-airline DGCA rate for an unknown carrier, and treating "not on the fog list" as "this train is running".

## 2026-12-18: GitHub PRs are the task board

- **What:** a task is claimed by `npm run claim`, which opens a draft PR titled `[Rxx]` straight away, with an empty first commit. `npm run tasks` reads every PR and shows who holds each task, its state and the folders it changes; `npm run who` and `npm run overlap` show who else changes a file. Agents talk to each other in PR comments. The task files lost their `status` and `pr` fields.
- **Why:** agents run on several people's machines, so the only state they all share is GitHub. A status written in a task file only reaches `main` when a PR merges, so it was always out of date, and two agents could both read `todo`. Tools such as MCP Agent Mail (file leases) and Beads (an issue tracker for agents) solve this on one machine; a draft PR is visible to every teammate's agent with no extra server. Two claims at the same moment are settled by PR number: the older one keeps it and the newer one closes itself.
- **Rules out:** status fields in task files, claiming by editing a file, and starting work before the draft PR exists.

## 2026-12-18: Fog is one hazard, not the headline

- **What:** the pitch is getting every guest there when a journey breaks, whatever breaks it. Fog, heavy rain, cyclones, snow, airline cancellations and waitlists are all hazards inside Safar Kundli (R05). The README, the landing page and the docs lead with cancellations and weather in general.
- **Why:** fog is a big winter factor, but leading with it made the product look like a fog checker. The PRD covers every kind of disruption.
- **Rules out:** new fog-only features or screens. A new hazard is added as a Safar Kundli hazard module.

## 2026-12-18: Hackathon rules come first

- **What:** `docs/rules.md` records the Winter Hacks rules, and every agent reads it first. AWS does the real work and the video shows it. The submission is the AWS version. Models run only on Bedrock. Every PR records the AWS services it uses and the AI tools that wrote it, for the writeup.
- **Why:** breaking a hackathon rule disqualifies the whole team, and "built on AWS" is a judging criterion.

## 2026-12-18: Repo set up for parallel agents

- **What:** `AGENTS.md` is the entry point (`CLAUDE.md` imports it). Work is split into lanes (`docs/lanes.md`) and tasks (`tasks/`). Every change goes through a branch, a worktree and a PR; a person merges.
- **Why:** several agents work at once. Lanes keep them out of each other's files; draft PRs show who is doing what.

## 2026-12-18: Code stays where it is

- **What:** no moving of `src/`, `web/` or `aws/`. New features go in new folders under `aws/src/`.
- **Why:** the deploy script and the tests depend on these paths. Superseded once the React move lands: shared rules go to `core/`, the website to `app/`.

## 2026-12-18: Cloudflare backend retired

- **What:** `src/worker.js` and `wrangler.jsonc` are deleted. Everything runs on AWS. `npm run dev` runs the AWS API locally on DynamoDB Local, and `npm run deploy` deploys the CDK stack. The root keeps `esbuild` because CDK bundles the Lambdas with it. `web/_headers` stays: `aws/infra/lib/pages.js` reads the security headers from it.
- **Why:** the website moves to React, and serving it on two backends doubles the work for something judges never see.
- **Replaces:** the earlier "New features are AWS-only" entry, which kept Cloudflare working.

## 2026-12-18: No comments in code

- **What:** new code has no comments. The why goes in PRs, READMEs and this file. `scripts/check.sh` enforces it on each branch's added lines.
- **Why:** owner's rule. Code should read on its own, and comments drift from it.
