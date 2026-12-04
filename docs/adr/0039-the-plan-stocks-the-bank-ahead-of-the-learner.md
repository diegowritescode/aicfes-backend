# 39. The weekly plan stocks the bank ahead of the learner

Date: 2026-12-04

## Status

Accepted.

## Context

AICFES already knows, per learner, which topics they are weak at. The
weakness profile (`PerfilDebilidad`, ADR 0036) records one row per
`{userId, area, tema}` with a recency-decayed priority, and
`DebilidadesService.temasDebiles` ranks them. The weekly report
(`InformeSemanal`, ADR 0035) turns the top of that ranking into a
`plan[]` of at most three `{area, tema, titulo, detalle}` actions,
validated so the plan can only point at topics the profile actually
holds. The training screen reads the plan and preselects the topic it
names.

That is the recommendation half. The practice half is missing. When a
learner opens the plan and taps a weak topic, the bank may have no
verified items for that exact `{area, tema, dificultad}`, so the
request falls through to synchronous generation: a model call, a
cross-model verification, a dedup check, done while the learner waits —
the seven-minute wait that bank-first serving (ADR, PR #28) removed
everywhere else. The plan sends the learner precisely to the corner of
the bank most likely to be empty, because a weak topic is one they have
not drilled, so nobody has stocked it for them.

Two shapes were considered and rejected before this one:

- **A Sunday-night sweep that generates for every learner.** The weekly
  report deliberately does not do this (`informe.service.ts`): a
  schedule spends model credits for learners who have not opened the app
  in a month, and credit-burn-for-ghosts is exactly the attack the quota
  work hardened against. Pre-generating questions for everyone has the
  same cost and the same failure.

- **Generating inline when the learner taps the topic.** This is the
  status quo. It works, but it is the slow path, and it is slowest for
  precisely the learners the plan is trying to help.

The plumbing for a middle path already exists. `ScheduleModule` is
wired; the hourly-cron-plus-idempotency-key pattern is established twice
(`alerta-gasto`, `recordatorio`); `CostosService.porOperacion(desde)`
reports the day's model spend by operation, which is how a budget cap is
read; `ItemGeneratorService.generate` is the synchronous generator a
background job can call; `ItemBankService.draw({temaEstricto})` serves a
topic without padding from the area. What is absent is a durable queue
(no Redis, no BullMQ) and any notion of pre-generation.

## Decision

The plan enqueues; an hourly cron drains the queue within a budget; the
training screen serves what the cron has stocked. No learner waits on a
model call, and no credit is spent for a learner who is not active.

**A queue table, not a message broker.** A new Prisma model
`ColaGeneracionDirigida` holds one row per `{userId, area, tema,
dificultad}` with a status (`pendiente | generando | hecho | fallido`),
a priority copied from the weakness profile, timestamps, and an attempt
count. `@@unique([userId, area, tema, dificultad])` makes enqueueing
idempotent: opening the plan twice in a week leaves one row, the way
`InformeSemanal`'s unique key leaves one report. A table is enough at
this scale — tens of rows per active learner per week, drained hourly —
and it survives a restart, which an in-memory queue does not. A broker
is the thing to add when the table is the bottleneck, not before.

**Enqueue is lazy, riding the report the learner already triggered.**
When `informeDeEstaSemana` generates the week's report (first open of
the week), it enqueues the plan's weak topics. This keeps the
no-credit-for-ghosts rule: a learner who never opens the app never has a
report generated, so never enqueues, so costs nothing. Enqueueing writes
rows; it does not call the model.

**The cron drains, bounded three ways.**
`GeneracionDirigidaService.drenar`, `@Cron(EVERY_HOUR)`:

1. **Active learners only.** A queued row is skipped unless its learner
   answered a question in the last 14 days. A learner who enqueued and
   then vanished does not get credits spent on them. Rows for inactive
   learners are left `pendiente`, not deleted: they drain the week the
   learner returns.

2. **Stock check before spend.** Before generating for a row, count the
   verified bank items already matching `{area, tema, dificultad}`
   (`tags array_contains`, `verified: true`). At or above the per-topic
   target, the row is marked `hecho` with no model call — the bank may
   have filled from another learner's plan, or from the bulk stocker.

3. **A daily budget.** The cron stops for the UTC day once the day's
   `generacion_dirigida` spend reaches `GEN_DIRIGIDA_USD` (default
   small). The cap is read the same way the spend alert reads it, from
   `CostosService`. A runaway plan cannot drain the OpenAI account; it
   waits for tomorrow. The operation is tagged `generacion_dirigida` in
   `ConsumoLlm` so its spend is visible separately from a learner's own
   generation.

It takes a bounded number of rows per tick (highest priority first), so
one tick is one predictable burst of work, not an unbounded fan-out. A
row that fails `MAX_INTENTOS` times is marked `fallido` and left for
inspection rather than retried forever.

**Serving is unchanged in spirit.** The training screen keeps drawing
from the bank with `temaEstricto`. The only difference is that, for a
weak topic on the plan, the bank is now likely to be stocked by the time
the learner arrives. If it is not — the cron has not run yet, or the
budget was spent — the existing synchronous fallback still applies:
nothing regresses, the plan just gets faster as the queue drains.

## Consequences

- The plan becomes a working loop, not only a recommendation: weak topic
  detected, questions stocked, questions served, answers feed the
  profile, the profile reshapes next week's plan. This is the "RAG of
  the learner" made to actually generate practice, which was the goal.

- Spend stays governed. Pre-generation costs nothing for inactive
  learners (lazy enqueue), nothing when the bank is already stocked
  (stock check), and is capped per day (budget). The three bounds are
  independent, so removing one does not uncap the others.

- The queue is a table, so it is inspectable with the same tools as the
  rest of the data, and a failed row is visible rather than lost. The
  cost is that draining is pull-on-a-timer, not push: a topic enqueued
  at 10:05 is not stocked until the 11:00 tick. For practice material a
  learner will reach next session, an hour is nothing; if it ever
  matters, the tick interval is one line.

- No new infrastructure in the deployment: no Redis, no worker
  container. The cron runs in the single API process, like the two that
  already do, and relies on the same idempotency to be safe there.

- This is the backend half only. How the stocked questions are
  surfaced — a "practise my plan" button, periodic injection into normal
  flows — is deferred: the queue and cron are measured in production
  first, so the delivery is designed against real data on what the plan
  actually stocks.

See ADR 0035 (the report is written, not deduced), ADR 0036 (the plan
gets a topic), and the quota-hardening work for why spending credits on
inactive learners is the failure this design is shaped to avoid.
