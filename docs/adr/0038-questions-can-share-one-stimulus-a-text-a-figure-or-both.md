# 38. Questions can share one stimulus: a text, a figure, or both

Date: 2026-12-03

## Status

Accepted.

## Context

A real Saber 11 booklet does not ask every question on its own. A
passage of four hundred words is followed by three or four questions;
an infographic or a data chart feeds two or three. The instruction
reads *"RESPONDA LAS PREGUNTAS 14 A 17 DE ACUERDO CON EL SIGUIENTE
TEXTO"*, and the learner reads once and answers several times. In
Lectura Crítica this is most of the exam; in Sociales and Ciencias
Naturales a shared chart or map is common; in Matemáticas a single
figure sometimes carries a short series.

AICFES does not model this. A `GeneratedItem` is self-contained: its
`contexto` is a single `String @db.Text` capped at 1200 characters in
`item.schema.ts`, and its `figura` is a `Json?` that belongs to that
one row. There is no way to say "these three questions share that
text". This was a deliberate cut for the beta — a self-contained item
is simpler to generate, verify, dedup and serve — and it was the right
cut then. It has two costs now that the bank is real and the simulacro
is the product:

- **The simulacro does not read like the exam.** A Lectura Crítica
  sitting is a stream of unrelated short contexts, never a passage with
  a cluster of questions. The skill the real exam tests most — hold a
  text in your head, answer several things about it under time — cannot
  be practised here.

- **The reference bank already lost the texts.** The 2374 official
  items in `scripts/banco-referencia.json` were extracted without their
  shared passages: all 211 Lectura Crítica rows have an empty
  `contexto`, and an enunciado like *"Para Aleida, las miradas
  transforman el calor en escalofrío porque son"* points at a text that
  is not there. The shape was never captured because there was nowhere
  to put it.

The obvious workaround — repeat the whole passage inside each item's
`contexto` — is wrong three times over. The model would rewrite it
slightly differently for each question, so the three would not actually
agree; the 1200-character cap is well below a real passage; and dedup
by content hash would treat near-identical copies as distinct, filling
the bank with almost-duplicates.

## Decision

**A stimulus is its own row, and questions point at it.**

Add one table and one nullable column. Nothing else about an item
changes — a question with no shared material keeps working exactly as
today, with its own `contexto` and its own `figura`.

### Data

```
model Estimulo {
  id        String   @id @default(cuid())
  area      Area
  /// The shared reading passage, when there is one. Longer than an
  /// item's contexto: a real passage, not a one-line setup.
  texto     String?  @db.Text
  /// A shared figure, drawn the same way an item's figura is:
  /// {plantilla, parametros}, validated by validarFigura.
  figura    Json?
  /// Content hash over (area, texto, figura) for dedup — the same
  /// reason items are hashed. Two generations that land on the same
  /// passage reuse the row instead of storing it twice.
  hash      String   @unique
  createdAt DateTime @default(now())

  items     GeneratedItem[]

  @@index([area])
}
```

`GeneratedItem` gains `estimuloId String?` and
`estimulo Estimulo? @relation(..., onDelete: SetNull)`. A stimulus
**must carry at least one of `texto` or `figura`** — an empty stimulus
is not a thing, and the check lives in the schema, not only in a
database constraint, so a bad generation is refused at the boundary.

An item keeps its own `contexto` and `figura`. When it belongs to a
stimulus, those hold what is specific to *this* question (a sub-setup,
a per-question diagram); the shared material is read from the stimulus.
The rule the client follows: **render the stimulus once above the
group, then each item's own contexto and figura under its question.**

### Generation

A new shape generates a stimulus and its questions in one model call,
because the questions have to agree with each other and with the text —
generating them separately is how they drift apart:

```
{
  "estimulo": { "texto"?: string, "figura"?: {plantilla, parametros} },
  "items": [ <2..4 items, each in the existing item schema minus the
              shared material> ]
}
```

The existing single-item path is untouched. The grouped path is a
sibling, chosen by the prompt when the area and topic call for it
(Lectura Crítica almost always; Sociales/CN when a chart or map is
shared). The **verifier is unchanged in spirit**: it still solves each
question without seeing the answer, but it is given the stimulus as
part of the question's context — exactly what the learner will see.
Dedup runs twice: the stimulus by its own hash, each item by its
content hash as today.

Cost falls where it matters: one passage generated once for three
questions, not three passages. `ConsumoLlm` records the grouped call
under the existing `generacion` operation; the per-question cost is
lower, not higher.

### Serving — the bank must not break a group

This is the part that is easy to get wrong. `ItemBankService.draw`
takes `limit` items per area ordered by a rotation key. A shared
stimulus means **a group is atomic**: you cannot serve question 2 of 3
without questions 1 and 3, or the learner reads "according to the text
above" with no text above.

So `draw` changes from "take N items" to "take items until N is
reached, never splitting a stimulus":
- Items with `estimuloId = null` are drawn as today, one at a time.
- Items sharing a stimulus are drawn as a unit: the whole group, or
  none of it.
- The per-area count in a simulacro is a target, not an exact: a
  sitting may land on 51 or 53 scored questions rather than 52 because
  the last draw was a group of three. `SimulacroService` already fails
  rather than starting short; it now rounds *up* to keep groups whole,
  and records the real count in `totalPreguntas` (the field already
  exists and is read at grading, so the scaling is honest).

`SimulacroPregunta.orden` keeps a group contiguous: the three questions
of a stimulus get consecutive `orden`, so the exam map and the
back/next navigation present them together.

## Consequences

The simulacro can finally look like the exam: a passage with its
cluster of questions, a chart with the two questions that read it. That
is the point.

An item is no longer always self-contained, which costs a branch
everywhere an item is rendered or exported: the client reads
`estimuloId`, and where it is set it fetches and renders the stimulus
once for the run of items that share it. The API returns the stimulus
inline with the first item of a group rather than as a separate round
trip, so the mobile client's offline queue (`cola.ts`) still stores a
self-sufficient payload.

Dedup gets a second key but not a second system: the stimulus hash is
the same mechanism the item already uses, so two sittings that happen
to generate the same passage share the row.

Deleting is safe by the pattern already in use: `onDelete: SetNull` on
`GeneratedItem.estimuloId` means removing a stimulus orphans its items
rather than deleting them, the same choice ADR made for
`GenerationRequest.userId`. An orphaned grouped item falls back to its
own `contexto` — degraded, not broken.

What this does not solve, and is left open:

- **The reference bank stays textless.** The 211 Lectura Crítica rows
  without their passages are not recovered by this change; they would
  need re-extraction from the booklets with the passage captured. This
  ADR makes the destination exist; filling it is separate work, and
  depends on reading the PDFs (poppler is not installed on this
  machine).

- **A shared figure that is a scan, not a template.** Some official
  infographics are images, not something `validarFigura` can draw. This
  ADR covers a shared *template* figure (a chart, a map once those
  templates exist). A shared raster image is a different store — an
  asset, not a spec — and is out of scope here.

- **Grouped generation quality needs its own eval.** Three questions
  that each pass the verifier can still be three questions that test the
  same thing. A grouped-generation eval (do the questions cover
  distinct aspects of the passage?) is not written yet and should gate
  the prompt before this ships to the learner.
