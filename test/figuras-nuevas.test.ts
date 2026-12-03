import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { dibujarFigura, validarFigura, describirFigura } from '../src/figuras/registro';
import type { FiguraSpec } from '../src/figuras/types';

/**
 * The six templates added for geometry (MAT), physics (CN) and
 * Sociales. Each one: good parameters validate and draw a well-formed
 * <svg> with a non-empty text alternative; bad parameters are refused
 * with a reason rather than drawing a broken or empty figure.
 *
 * These are written to FAIL against a template that forgot a validation
 * guard: the "rejects" cases plant the exact bad input each guard is
 * there to catch.
 */

const BUENOS: Array<{ nombre: string; spec: FiguraSpec }> = [
  {
    nombre: 'circunferencia',
    spec: { plantilla: 'circunferencia', parametros: { radio: 5, marca: 'anguloCentral', anguloGrados: 120, etiqueta: '120°' } },
  },
  {
    nombre: 'figuraCompuesta',
    spec: { plantilla: 'figuraCompuesta', parametros: { ancho: 10, alto: 6, interior: 'circulo', sombrearResto: true } },
  },
  {
    nombre: 'circuitoElectrico',
    spec: {
      plantilla: 'circuitoElectrico',
      parametros: { fuente: '12 V', disposicion: 'paralelo', componentes: [{ tipo: 'resistencia', etiqueta: 'R1' }, { tipo: 'bombillo' }] },
    },
  },
  {
    nombre: 'diagramaFuerzas',
    spec: {
      plantilla: 'diagramaFuerzas',
      parametros: { fuerzas: [{ direccion: 'abajo', etiqueta: 'peso', magnitud: 0.9 }, { direccion: 'arriba', etiqueta: 'normal' }], conSuelo: true },
    },
  },
  {
    // The strict schema sends an omitted optional as null, not as a
    // missing key. A null magnitud (and body label) must be read as
    // "not given", not rejected — this is what the live model produced.
    nombre: 'diagramaFuerzas con opcionales en null',
    spec: {
      plantilla: 'diagramaFuerzas',
      parametros: {
        fuerzas: [
          { direccion: 'abajo', etiqueta: 'peso', magnitud: null as never },
          { direccion: 'arriba', etiqueta: 'normal', magnitud: null as never },
        ],
        conSuelo: true,
        etiquetaCuerpo: null as never,
      },
    },
  },
  {
    // The model sends real forces in newtons, not 0..1 fractions,
    // because the schema advertises a plain number. Those must draw
    // (arrows scaled to the largest), not be rejected — this is the
    // exact shape the live generator produced and that sank the figure.
    nombre: 'diagramaFuerzas con magnitudes en newtons',
    spec: {
      plantilla: 'diagramaFuerzas',
      parametros: {
        fuerzas: [
          { direccion: 'abajo', etiqueta: 'peso', magnitud: 200 },
          { direccion: 'arriba', etiqueta: 'normal', magnitud: 200 },
          { direccion: 'derecha', etiqueta: 'F aplicada', magnitud: 60 },
          { direccion: 'izquierda', etiqueta: 'fricción', magnitud: 48 },
        ],
        conSuelo: true,
      },
    },
  },
  {
    nombre: 'piramidePoblacional',
    spec: {
      plantilla: 'piramidePoblacional',
      parametros: {
        grupos: [
          { edad: '0-14', hombres: 30, mujeres: 29 },
          { edad: '15-64', hombres: 20, mujeres: 21 },
          { edad: '65+', hombres: 5, mujeres: 8 },
        ],
        titulo: 'País A',
      },
    },
  },
  {
    nombre: 'lineaDeTiempo',
    spec: {
      plantilla: 'lineaDeTiempo',
      parametros: { eventos: [{ fecha: 1810, etiqueta: 'Grito' }, { fecha: 1819, etiqueta: 'Boyacá' }, { fecha: 1821, etiqueta: 'Cúcuta' }] },
    },
  },
];

for (const caso of BUENOS) {
  test(`${caso.nombre}: parámetros válidos dibujan un SVG bien formado`, () => {
    const v = validarFigura(caso.spec);
    assert.equal(v.valida, true, `rechazó parámetros válidos: ${v.error}`);
    const svg = dibujarFigura(caso.spec);
    assert.match(svg, /^<svg[\s>]/, 'no empieza con <svg');
    assert.match(svg, /<\/svg>$/, 'no termina con </svg>');
    // Balanced enough to not be a truncated fragment.
    assert.equal((svg.match(/<svg/g) || []).length, 1);
    assert.ok(describirFigura(caso.spec).length > 10, 'descripción vacía o trivial');
  });
}

const MALOS: Array<{ nombre: string; spec: FiguraSpec; porque: string }> = [
  {
    nombre: 'circunferencia sin radio positivo',
    spec: { plantilla: 'circunferencia', parametros: { radio: 0 } },
    porque: 'radio 0 no describe una circunferencia',
  },
  {
    nombre: 'circunferencia anguloCentral fuera de rango',
    spec: { plantilla: 'circunferencia', parametros: { radio: 3, marca: 'anguloCentral', anguloGrados: 400 } },
    porque: '400° no es un ángulo central',
  },
  {
    nombre: 'figuraCompuesta interior desconocido',
    spec: { plantilla: 'figuraCompuesta', parametros: { ancho: 4, alto: 4, interior: 'estrella' } },
    porque: 'no hay plantilla de estrella',
  },
  {
    nombre: 'circuitoElectrico sin componentes',
    spec: { plantilla: 'circuitoElectrico', parametros: { componentes: [] } },
    porque: 'un circuito vacío no se puede dibujar',
  },
  {
    nombre: 'diagramaFuerzas con magnitud negativa',
    spec: { plantilla: 'diagramaFuerzas', parametros: { fuerzas: [{ direccion: 'abajo', etiqueta: 'peso', magnitud: -5 }] } },
    porque: 'una magnitud no puede ser negativa',
  },
  {
    nombre: 'diagramaFuerzas dirección inventada',
    spec: { plantilla: 'diagramaFuerzas', parametros: { fuerzas: [{ direccion: 'adentro' as never }] } },
    porque: 'adentro no es una de las ocho direcciones',
  },
  {
    nombre: 'piramidePoblacional con una sola banda',
    spec: { plantilla: 'piramidePoblacional', parametros: { grupos: [{ edad: '0-14', hombres: 1, mujeres: 1 }] } },
    porque: 'una sola banda no es una pirámide',
  },
  {
    nombre: 'lineaDeTiempo con fechas todas iguales',
    spec: { plantilla: 'lineaDeTiempo', parametros: { eventos: [{ fecha: 2000, etiqueta: 'a' }, { fecha: 2000, etiqueta: 'b' }] } },
    porque: 'sin separación de fechas no hay eje que leer',
  },
];

for (const caso of MALOS) {
  test(`rechaza: ${caso.nombre}`, () => {
    const v = validarFigura(caso.spec);
    assert.equal(v.valida, false, `aceptó algo inválido (${caso.porque})`);
    assert.ok(v.error && v.error.length > 0, 'rechazó sin explicar por qué');
  });
}
