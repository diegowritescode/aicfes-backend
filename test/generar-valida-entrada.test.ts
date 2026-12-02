import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { GenerateRequestSchema } from '../src/items/dto/generate-request.schema';
import { GenerateMixedSchema } from '../src/items/dto/generate-mixed.schema';

/**
 * The generation request is the one place a learner's free text enters
 * the model prompt and, through the model, a figure label. The schema
 * is the boundary where a hostile `tema`/`plantilla` and an oversized
 * `n` must die — not a clamp four layers into the handler.
 *
 * Written to FAIL against the pre-fix schema (no `.max()`, no regex).
 */

test('rechaza tema con caracteres de ruptura (< > backtick)', () => {
  const r = GenerateRequestSchema.safeParse({
    area: 'MAT',
    dificultad: 'media',
    tema: '</text><script>alert(1)</script>',
  });
  assert.equal(r.success, false, 'un tema con <script> debe rechazarse en el borde');
});

test('acepta un tema normal con acentos y puntuación', () => {
  const r = GenerateRequestSchema.safeParse({
    area: 'MAT',
    dificultad: 'media',
    tema: 'Áreas de triángulos, ¿cómo calcularlas? (nivel 2)',
  });
  assert.equal(r.success, true, 'un tema real en español debe pasar');
});

test('rechaza n por encima del tope', () => {
  const r = GenerateRequestSchema.safeParse({
    area: 'MAT',
    dificultad: 'media',
    n: 100000,
  });
  assert.equal(r.success, false, 'n=100000 debe rechazarse, no clamparse en el handler');
});

test('rechaza tema demasiado largo', () => {
  const r = GenerateRequestSchema.safeParse({
    area: 'MAT',
    dificultad: 'media',
    tema: 'a'.repeat(5000),
  });
  assert.equal(r.success, false, 'un tema de 5000 caracteres debe rechazarse');
});

test('mixed: rechaza más de 10 secciones', () => {
  const seccion = { area: 'MAT', dificultad: 'media', n: 1 };
  const r = GenerateMixedSchema.safeParse({
    sections: Array.from({ length: 50 }, () => seccion),
  });
  assert.equal(r.success, false, '50 secciones debe rechazarse en el borde');
});

test('mixed: rechaza n de sección por encima del tope', () => {
  const r = GenerateMixedSchema.safeParse({
    sections: [{ area: 'MAT', dificultad: 'media', n: 100000 }],
  });
  assert.equal(r.success, false, 'n=100000 por sección debe rechazarse');
});
