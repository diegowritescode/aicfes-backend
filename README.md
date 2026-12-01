<div align="center">

# AICFES — the API

**A model returns prose. An exam cannot be built from prose.**

Everything between those two points is this service.

[![CI](https://github.com/diegowritescode/aicfes-backend/actions/workflows/ci.yml/badge.svg)](https://github.com/diegowritescode/aicfes-backend/actions/workflows/ci.yml)
[![Live](https://img.shields.io/badge/live-aicfes.deviego.xyz-5643cf)](https://aicfes.deviego.xyz)
[![Tests](https://img.shields.io/badge/tests-460-7a69ec)](src/)
[![Decision records](https://img.shields.io/badge/decision%20records-37-34d399)](docs/adr)
[![License](https://img.shields.io/badge/license-proprietary-555)](LICENSE)

[**Live**](https://aicfes.deviego.xyz) ·
[Web and Android client](https://github.com/diegowritescode/aicfes-frontend) ·
[Architecture](docs/ARQUITECTURA.md) ·
[Decisions](docs/adr) ·
[Leer en español](README.es.md)

</div>

---

An API that generates Colombian Saber 11 exam items with a language model,
and refuses the ones the model gets wrong.

The interesting part is not the generation. It is the boundary. Generation
is one request; deciding what is allowed through is the product.

- **Stack** — NestJS · TypeScript · PostgreSQL · Prisma · pgvector · Zod · OpenAI
- **Scale** — 17,355 lines of TypeScript, 460 tests, 25 tables, 37 ADRs
- **Status** — in production at [aicfes.deviego.xyz](https://aicfes.deviego.xyz)

## The problem

An ICFES item is not free text. It has a context, a question, four options,
exactly one correct answer, a justification, and distractors that have to be
wrong *in the way that area expects* — a maths distractor is a plausible
arithmetic slip, a reading distractor is a plausible misreading.

A language model will happily return four options where two are correct, or
a distractor that is simply another right answer worded differently. Asking
it more nicely does not fix this. Checking its output does.

## How the boundary works

Three layers, each answering one way the model fails.

```mermaid
flowchart TB
    R["Request: area, difficulty"] --> G["Model generates<br/>under a strict JSON Schema"]
    G --> S{"Shape"}
    S -->|malformed| X1["Rejected<br/>raw output kept"]
    S -->|valid| V["Verifier solves it again<br/>without the answer,<br/>the justification or<br/>the explanations"]
    V --> C{"Same verdict?<br/>Unambiguous?<br/>Confident?"}
    C -->|no| X2["Rejected<br/>raw output kept"]
    C -->|yes| H{"Seen before?<br/>hash, then cosine<br/>distance on pgvector"}
    H -->|duplicate| X3["Rejected"]
    H -->|new| B[("Bank<br/>served again,<br/>least recently used first")]
```

**Shape** is handled by the API. The request carries a JSON Schema in
strict mode, so generation is constrained to the item structure: a
markdown fence, prose around the object or a missing field cannot come
back at all.

**Correctness** is checked by solving the item a second time. The
verifier sees the question and the options, but not the answer, the
justification or the explanations. An item is rejected when the verdict
disagrees, when the verifier reports it as ambiguous or
multiply-correct, or when it is right but unconfident. This is what
catches an item claiming 2+2=5 with that option marked correct — it
passes every structural check, because it does agree with itself.

**Repetition** is caught twice: a hash of the normalised question
catches an exact repeat for nothing, and cosine distance over pgvector
embeddings catches a reworded one. Numbers survive normalisation, since
three apples and four apples are different items.

Verified items are kept in a bank and served again, least recently used
first. What the model produced is stored either way: a rejected
generation keeps its raw output and a `ParseStatus`, so a failure can be
read back rather than guessed at.

## Figures

Much of the exam cannot be asked in text alone: an angle needs its
triangle, a reading question needs its chart. Figures are drawn from
parameters rather than generated — a template is a function that takes
the question's numbers and returns the SVG.

The model names a template and supplies values; it never draws. An
image model asked for a diagram puts the wrong number on the wrong
side, which makes the question invalid rather than ugly.

Six templates so far, ordered by what the official booklets use: right
triangle, bar chart, data table, line chart, cartesian plane and
laboratory setup. Each costs nothing, weighs 1–4 KB, and produces its
own text alternative from the same values.

The specification is stored, not the image, so correcting a template
corrects every item that uses it.

## Practice sittings

A sitting mirrors a real Saber 11 — five areas weighted as they are
officially, across two sessions of four and a half hours — scaled to the
length the learner has. Scaling hands the rounding remainder back out,
so the parts sum to the whole.

Questions come from the bank, so starting a sitting is a query rather
than dozens of model requests. Grading reports accuracy per area,
weakest first, and the areas under 70% become the study plan.

## What else it serves

The item boundary is the hard part, but it is not the whole API. The same
service backs everything the clients show:

| Module | What it owns |
|---|---|
| `items` | generation, verification, the bank, and the LRU that serves from it |
| `figuras` | six parametric SVG templates — the model names one and supplies values, it never draws |
| `simulacro` | practice sittings weighted like the real exam, scaled to the time available |
| `duelos` | head-to-head duels and time trials, under the real exam's 64 seconds per question |
| `push` | Web Push — subscriptions per browser, four preference switches, and the scheduler |
| `informe` | the weekly report: the model writes the prose, the API computes every number |
| `dashboard` | progress, streaks and the weakest-area plan, over SSE with a polling fallback |
| `tutoria` | explanations after a wrong answer |
| `calidad` | moderation: learner reports, and the review queue they land in |
| `auth` | JWT access tokens with a refresh cookie, and the friend graph's privacy rules |

Two rules hold across all of them. **The model writes prose, never
numbers** — the weekly report reads figures the API computed, because a
model asked to total a column will confidently get it wrong. And **what a
minor can see about another minor is opt-in**, which is why the friend
graph has its own privacy module rather than a flag on a row.

## By the numbers

- **460 tests**, including the normalizer — which decides what counts as
  model output — and the dashboard maths, which decides what a learner is
  told about their progress.
- **37 decision records** in [`docs/adr`](docs/adr), each with its context,
  the alternatives rejected, and what is lived with as a result.
- **25 tables and their migrations**, verified in CI to build the schema
  from scratch without drifting from `schema.prisma`.
- **6 parametric SVG figure templates**: 1–4 KB each, each producing its own
  text alternative from the same values.
- **17,355 lines** of TypeScript across 16 modules.
- **2 CI jobs**: verify and image, on every pull request.

## Tech

![NestJS](https://img.shields.io/badge/NestJS_10-E0234E?style=flat-square&logo=nestjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-2D3748?style=flat-square&logo=prisma&logoColor=white)
![pgvector](https://img.shields.io/badge/pgvector-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Zod](https://img.shields.io/badge/Zod-3E67B1?style=flat-square&logo=zod&logoColor=white)
![OpenAI](https://img.shields.io/badge/OpenAI-412991?style=flat-square&logo=openai&logoColor=white)
![Web Push](https://img.shields.io/badge/Web_Push-FF6F00?style=flat-square&logo=googlechrome&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white)
![Traefik](https://img.shields.io/badge/Traefik-24A1C1?style=flat-square&logo=traefikproxy&logoColor=white)
![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-2088FF?style=flat-square&logo=githubactions&logoColor=white)

## Running it

```bash
cp .env.example .env     # set OPENAI_API_KEY and JWT_SECRET
docker compose -f deploy/compose.yml up -d
```

Or against a local database:

```bash
npm ci
npx prisma migrate deploy
npm run start:dev
```

The API documents itself at `/api/docs`.

## Tests

```bash
npm test                 # 460 tests
```

The suite covers the places where being almost right is not good
enough: the normalizer, which decides what counts as model output, and the
dashboard maths, which decides what a learner is told about their progress.

CI additionally asserts that the migrations build the schema from scratch
and that none of it has drifted from `schema.prisma`. That gap shipped
once — nine tables lived in the schema and in no migration, so a clean
database could not authenticate anyone — and the check is what keeps it
from shipping twice.

## Deployment

Images are built once in CI and deployed by commit SHA. Postgres stays on
an internal network and is never published. The API container runs
read-only with all capabilities dropped, and Traefik terminates TLS.

## Documentation

[`docs/`](docs/README.md) is the index. The four pages worth knowing
about:

| Page | What it answers |
|---|---|
| [Arquitectura](docs/ARQUITECTURA.md) | how this is built, with diagrams |
| [Modelo de datos](docs/MODELO-DE-DATOS.md) | the 25 tables and their relations |
| [Infraestructura](docs/INFRAESTRUCTURA.md) | the server, the env vars, the runbook |
| [Visión de producto](docs/VISION_PRODUCTO.md) | where this is going and why |

## Decisions

Written up as ADRs in [`docs/adr`](docs/adr): what the problem was,
which alternatives were rejected, and what we live with as a result.
They are not edited when something changes — a new one supersedes the
old, because the value is in knowing what was thought at the time.

## License

**All rights reserved.** See [LICENSE](LICENSE). The source is published so
it can be read and reviewed; it is not published for reuse. AICFES is an
operating product with real learners on it.
