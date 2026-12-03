import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { dibujarFigura } from '../src/figuras/registro';
import type { FiguraSpec } from '../src/figuras/types';

/**
 * A figure label is untrusted text.
 *
 * The model fills the label fields, and it takes its cue from the
 * learner's `tema`/`plantilla`. The web draws the figure with
 * `dangerouslySetInnerHTML`, so a label of `</text><script>…` that is
 * not escaped breaks out of the <text> element and runs in another
 * learner's browser — the CSP does not stop it, because it allowed
 * inline script. Four of the six templates interpolated the label
 * straight into the SVG. This test plants that payload into every
 * template and asserts no raw <script> survives.
 *
 * It is written to FAIL against the pre-fix code: run it with any of
 * the `esc()` calls removed and the assertion trips.
 */

const CARGA = '</text><script>alert(document.cookie)</script><text>';

const CASOS: Array<{ nombre: string; spec: FiguraSpec }> = [
  {
    nombre: 'trianguloRectangulo',
    spec: {
      plantilla: 'trianguloRectangulo',
      parametros: {
        base: 3,
        altura: 4,
        etiquetaBase: CARGA,
        etiquetaAltura: CARGA,
        etiquetaHipotenusa: CARGA,
        contexto: CARGA,
      },
    },
  },
  {
    nombre: 'graficaBarras',
    spec: {
      plantilla: 'graficaBarras',
      parametros: {
        datos: [
          { etiqueta: CARGA, valor: 3 },
          { etiqueta: CARGA, valor: 5 },
        ],
        tituloEjeX: CARGA,
        tituloEjeY: CARGA,
      },
    },
  },
  {
    nombre: 'graficaLineas',
    spec: {
      plantilla: 'graficaLineas',
      parametros: {
        puntos: [
          { x: 0, y: 0 },
          { x: 1, y: 2 },
          { x: 2, y: 1 },
        ],
        tituloEjeX: CARGA,
        tituloEjeY: CARGA,
      },
    },
  },
  {
    nombre: 'planoCartesiano',
    spec: {
      plantilla: 'planoCartesiano',
      parametros: {
        puntos: [
          { x: 1, y: 2, etiqueta: CARGA },
          { x: -2, y: -1, etiqueta: CARGA },
        ],
      },
    },
  },
  {
    nombre: 'tablaDatos',
    spec: {
      plantilla: 'tablaDatos',
      parametros: {
        encabezados: [CARGA, CARGA],
        filas: [[CARGA, CARGA]],
        titulo: CARGA,
      },
    },
  },
  {
    nombre: 'montajeExperimental',
    spec: {
      plantilla: 'montajeExperimental',
      parametros: {
        montajes: [
          { nombre: CARGA, tipo: 'vaso', nivel: 0.5, contenido: CARGA, condicion: CARGA },
        ],
      },
    },
  },
  {
    nombre: 'circunferencia',
    spec: {
      plantilla: 'circunferencia',
      parametros: { radio: 5, marca: 'anguloCentral', anguloGrados: 90, etiqueta: CARGA, etiquetaCentro: CARGA },
    },
  },
  {
    nombre: 'figuraCompuesta',
    spec: {
      plantilla: 'figuraCompuesta',
      parametros: {
        ancho: 10,
        alto: 6,
        interior: 'circulo',
        etiquetaAncho: CARGA,
        etiquetaAlto: CARGA,
        etiquetaInterior: CARGA,
      },
    },
  },
  {
    nombre: 'circuitoElectrico',
    spec: {
      plantilla: 'circuitoElectrico',
      parametros: {
        fuente: CARGA,
        disposicion: 'serie',
        componentes: [
          { tipo: 'resistencia', etiqueta: CARGA },
          { tipo: 'bombillo', etiqueta: CARGA },
        ],
      },
    },
  },
  {
    nombre: 'diagramaFuerzas',
    spec: {
      plantilla: 'diagramaFuerzas',
      parametros: {
        fuerzas: [
          { direccion: 'abajo', etiqueta: CARGA },
          { direccion: 'arriba', etiqueta: CARGA },
        ],
        etiquetaCuerpo: CARGA,
      },
    },
  },
  {
    nombre: 'piramidePoblacional',
    spec: {
      plantilla: 'piramidePoblacional',
      parametros: {
        grupos: [
          { edad: CARGA, hombres: 5, mujeres: 6 },
          { edad: CARGA, hombres: 4, mujeres: 4 },
          { edad: CARGA, hombres: 2, mujeres: 3 },
        ],
        titulo: CARGA,
        unidad: CARGA,
      },
    },
  },
  {
    nombre: 'lineaDeTiempo',
    spec: {
      plantilla: 'lineaDeTiempo',
      parametros: {
        eventos: [
          { fecha: 1810, etiqueta: CARGA },
          { fecha: 1819, etiqueta: CARGA },
        ],
        titulo: CARGA,
      },
    },
  },
  {
    nombre: 'graficaCircular',
    spec: {
      plantilla: 'graficaCircular',
      parametros: {
        sectores: [
          { etiqueta: CARGA, valor: 30 },
          { etiqueta: CARGA, valor: 70 },
        ],
        titulo: CARGA,
      },
    },
  },
  {
    nombre: 'diagramaVenn',
    spec: {
      plantilla: 'diagramaVenn',
      parametros: {
        conjuntos: [CARGA, CARGA],
        regiones: { A: 5, B: 7, AB: 3, fuera: 2 },
        titulo: CARGA,
      },
    },
  },
  {
    nombre: 'poligonoRegular',
    spec: {
      plantilla: 'poligonoRegular',
      parametros: {
        lados: 6,
        marca: 'radio',
        etiqueta: CARGA,
        titulo: CARGA,
      },
    },
  },
  {
    nombre: 'cuerpoGeometrico',
    spec: {
      plantilla: 'cuerpoGeometrico',
      parametros: {
        solido: 'cilindro',
        radio: 5,
        altura: 10,
        titulo: CARGA,
      },
    },
  },
  {
    nombre: 'cladograma',
    spec: {
      plantilla: 'cladograma',
      parametros: {
        raiz: {
          hijos: [
            { nombre: CARGA, rasgo: CARGA },
            { nombre: CARGA },
          ],
        },
        titulo: CARGA,
      },
    },
  },
  {
    nombre: 'modeloParticulas',
    spec: {
      plantilla: 'modeloParticulas',
      parametros: {
        especies: [
          { etiqueta: CARGA, cantidad: 5 },
          { etiqueta: CARGA, cantidad: 3 },
        ],
        titulo: CARGA,
      },
    },
  },
];

for (const caso of CASOS) {
  test(`${caso.nombre}: una etiqueta hostil no inyecta <script>`, () => {
    const svg = dibujarFigura(caso.spec);
    assert.ok(
      !svg.includes('<script>'),
      `el SVG de ${caso.nombre} contiene <script> crudo: la etiqueta no se escapó`,
    );
    // The payload must still be present, escaped — the figure is not
    // silently dropping the label, it is neutralising it.
    assert.ok(
      svg.includes('&lt;script&gt;'),
      `el SVG de ${caso.nombre} no contiene la carga escapada: ¿se perdió la etiqueta?`,
    );
  });
}
