import { DESCRIPCIONES } from './registro';

/**
 * The figure fragment the model is constrained to, one branch per
 * template.
 *
 * It used to be a single object with `parametros: { additionalProperties:
 * true }`, on the reasoning that six parameter shapes would be
 * unreadable and each template validates its own input anyway. OpenAI's
 * strict mode rejects that outright:
 *
 *   Invalid schema for response_format 'items_icfes': In
 *   context=(... 'figura' ... 'parametros'), 'additionalProperties' is
 *   required to be supplied and to be false.
 *
 * So every request for an area that may carry a figure failed with a
 * 400 before reaching the model. Maths and Ciencias were dead in
 * production; Sociales and Lectura happened to work because their
 * prompts never offer a figure.
 *
 * Writing the branches out costs more lines and buys two things: the
 * request is accepted, and the model can no longer invent a parameter
 * or mix one template's parameters into another.
 *
 * Strict mode also requires that every property be listed in
 * `required`, so an optional parameter is expressed as a union with
 * null rather than by omission.
 */

/** Optional under strict mode: present, but allowed to be null. */
const opcional = (schema: Record<string, unknown>) => ({
  anyOf: [schema, { type: 'null' }],
});

const texto = { type: 'string' } as const;
const numero = { type: 'number' } as const;

function plantilla(
  id: string,
  propiedades: Record<string, unknown>,
): Record<string, unknown> {
  return {
    type: 'object',
    description: DESCRIPCIONES[id as keyof typeof DESCRIPCIONES],
    properties: {
      plantilla: { type: 'string', enum: [id] },
      parametros: {
        type: 'object',
        properties: propiedades,
        required: Object.keys(propiedades),
        additionalProperties: false,
      },
    },
    required: ['plantilla', 'parametros'],
    additionalProperties: false,
  };
}

const TRIANGULO = plantilla('trianguloRectangulo', {
  altura: numero,
  base: numero,
  etiquetaAltura: opcional(texto),
  etiquetaBase: opcional(texto),
  etiquetaHipotenusa: opcional(texto),
  mostrarAngulo: opcional({ type: 'boolean' }),
  contexto: opcional({
    type: 'string',
    enum: ['ninguno', 'escalera', 'rampa'],
  }),
});

const BARRAS = plantilla('graficaBarras', {
  datos: {
    type: 'array',
    items: {
      type: 'object',
      properties: { etiqueta: texto, valor: numero },
      required: ['etiqueta', 'valor'],
      additionalProperties: false,
    },
  },
  tituloEjeX: opcional(texto),
  tituloEjeY: opcional(texto),
  maximoEjeY: opcional(numero),
  mostrarValores: opcional({ type: 'boolean' }),
});

const TABLA = plantilla('tablaDatos', {
  encabezados: { type: 'array', items: texto },
  filas: { type: 'array', items: { type: 'array', items: texto } },
  titulo: opcional(texto),
});

const LINEAS = plantilla('graficaLineas', {
  puntos: opcional({
    type: 'array',
    items: {
      type: 'object',
      properties: { x: numero, y: numero },
      required: ['x', 'y'],
      additionalProperties: false,
    },
  }),
  forma: opcional({
    type: 'string',
    enum: ['creciente', 'decreciente', 'constante', 'saturacion', 'campana'],
  }),
  tituloEjeX: opcional(texto),
  tituloEjeY: opcional(texto),
  sinEscala: opcional({ type: 'boolean' }),
});

const PLANO = plantilla('planoCartesiano', {
  puntos: opcional({
    type: 'array',
    items: {
      type: 'object',
      properties: { x: numero, y: numero, etiqueta: opcional(texto) },
      required: ['x', 'y', 'etiqueta'],
      additionalProperties: false,
    },
  }),
  funciones: opcional({
    type: 'array',
    items: {
      anyOf: [
        {
          type: 'object',
          properties: {
            tipo: { type: 'string', enum: ['recta'] },
            m: numero,
            b: numero,
            etiqueta: opcional(texto),
          },
          required: ['tipo', 'm', 'b', 'etiqueta'],
          additionalProperties: false,
        },
        {
          type: 'object',
          properties: {
            tipo: { type: 'string', enum: ['parabola'] },
            a: numero,
            b: numero,
            c: numero,
            etiqueta: opcional(texto),
          },
          required: ['tipo', 'a', 'b', 'c', 'etiqueta'],
          additionalProperties: false,
        },
      ],
    },
  }),
  xMin: opcional(numero),
  xMax: opcional(numero),
  yMin: opcional(numero),
  yMax: opcional(numero),
});

const MONTAJE = plantilla('montajeExperimental', {
  montajes: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        nombre: texto,
        tipo: opcional({ type: 'string', enum: ['vaso', 'tubo', 'matraz'] }),
        nivel: opcional(numero),
        contenido: opcional(texto),
        condicion: opcional(texto),
      },
      required: ['nombre', 'tipo', 'nivel', 'contenido', 'condicion'],
      additionalProperties: false,
    },
  },
});

const CIRCUNFERENCIA = plantilla('circunferencia', {
  radio: numero,
  marca: opcional({ type: 'string', enum: ['radio', 'diametro', 'cuerda', 'anguloCentral'] }),
  etiqueta: opcional(texto),
  anguloGrados: opcional(numero),
  etiquetaCentro: opcional(texto),
});

const FIGURA_COMPUESTA = plantilla('figuraCompuesta', {
  ancho: numero,
  alto: numero,
  interior: { type: 'string', enum: ['circulo', 'triangulo', 'rectangulo', 'semicirculo'] },
  sombrearResto: opcional({ type: 'boolean' }),
  etiquetaAncho: opcional(texto),
  etiquetaAlto: opcional(texto),
  etiquetaInterior: opcional(texto),
});

const CIRCUITO = plantilla('circuitoElectrico', {
  fuente: opcional(texto),
  disposicion: opcional({ type: 'string', enum: ['serie', 'paralelo'] }),
  componentes: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        tipo: { type: 'string', enum: ['resistencia', 'bombillo'] },
        etiqueta: opcional(texto),
      },
      required: ['tipo', 'etiqueta'],
      additionalProperties: false,
    },
  },
});

const FUERZAS = plantilla('diagramaFuerzas', {
  fuerzas: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        direccion: {
          type: 'string',
          enum: ['arriba', 'abajo', 'izquierda', 'derecha', 'noreste', 'noroeste', 'sureste', 'suroeste'],
        },
        etiqueta: opcional(texto),
        magnitud: opcional(numero),
      },
      required: ['direccion', 'etiqueta', 'magnitud'],
      additionalProperties: false,
    },
  },
  conSuelo: opcional({ type: 'boolean' }),
  etiquetaCuerpo: opcional(texto),
});

const PIRAMIDE = plantilla('piramidePoblacional', {
  grupos: {
    type: 'array',
    items: {
      type: 'object',
      properties: { edad: texto, hombres: numero, mujeres: numero },
      required: ['edad', 'hombres', 'mujeres'],
      additionalProperties: false,
    },
  },
  titulo: opcional(texto),
  unidad: opcional(texto),
});

const LINEA_TIEMPO = plantilla('lineaDeTiempo', {
  eventos: {
    type: 'array',
    items: {
      type: 'object',
      properties: { fecha: numero, etiqueta: texto },
      required: ['fecha', 'etiqueta'],
      additionalProperties: false,
    },
  },
  titulo: opcional(texto),
});

const CIRCULAR = plantilla('graficaCircular', {
  sectores: {
    type: 'array',
    items: {
      type: 'object',
      properties: { etiqueta: texto, valor: numero },
      required: ['etiqueta', 'valor'],
      additionalProperties: false,
    },
  },
  titulo: opcional(texto),
  mostrarPorcentaje: opcional({ type: 'boolean' }),
});

const VENN = plantilla('diagramaVenn', {
  conjuntos: { type: 'array', items: texto },
  // Region counts. Strict mode cannot take a free-keyed object, so the
  // regions are named explicitly; every one is optional (a missing
  // region draws empty, not zero). Three-set keys are a superset of the
  // two-set keys, and the validator rejects a key that does not belong
  // to the chosen number of sets.
  regiones: {
    type: 'object',
    properties: {
      A: opcional(numero),
      B: opcional(numero),
      C: opcional(numero),
      AB: opcional(numero),
      AC: opcional(numero),
      BC: opcional(numero),
      ABC: opcional(numero),
      fuera: opcional(numero),
    },
    required: ['A', 'B', 'C', 'AB', 'AC', 'BC', 'ABC', 'fuera'],
    additionalProperties: false,
  },
  titulo: opcional(texto),
});

const POLIGONO = plantilla('poligonoRegular', {
  lados: numero,
  inscrito: opcional({ type: 'boolean' }),
  marca: opcional({ type: 'string', enum: ['radio', 'lado', 'anguloInterior', 'ninguna'] }),
  etiqueta: opcional(texto),
  titulo: opcional(texto),
});

const CUERPO = plantilla('cuerpoGeometrico', {
  solido: { type: 'string', enum: ['cilindro', 'cono', 'esfera', 'cubo', 'prisma'] },
  radio: opcional(numero),
  altura: opcional(numero),
  arista: opcional(numero),
  ancho: opcional(numero),
  profundidad: opcional(numero),
  titulo: opcional(texto),
});

// A cladogram node is recursive (a node has children that are nodes).
// OpenAI strict mode does not allow $ref self-reference, so the tree is
// declared to a fixed depth of nesting — deep enough for a readable
// cladogram (the validator caps real depth at 6). Each level repeats the
// same shape: a name, an optional trait, and children.
const hojaNodo = {
  type: 'object',
  properties: { nombre: opcional(texto), rasgo: opcional(texto) },
  required: ['nombre', 'rasgo'],
  additionalProperties: false,
};
function nodoConHijos(hijoSchema: Record<string, unknown>): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      nombre: opcional(texto),
      rasgo: opcional(texto),
      hijos: opcional({ type: 'array', items: hijoSchema }),
    },
    required: ['nombre', 'rasgo', 'hijos'],
    additionalProperties: false,
  };
}
const nivel5 = nodoConHijos(hojaNodo);
const nivel4 = nodoConHijos(nivel5);
const nivel3 = nodoConHijos(nivel4);
const nivel2 = nodoConHijos(nivel3);
const nivel1 = nodoConHijos(nivel2);

const CLADOGRAMA = plantilla('cladograma', {
  raiz: nivel1,
  titulo: opcional(texto),
});

const PARTICULAS = plantilla('modeloParticulas', {
  especies: {
    type: 'array',
    items: {
      type: 'object',
      properties: { etiqueta: texto, cantidad: numero, color: opcional(numero) },
      required: ['etiqueta', 'cantidad', 'color'],
      additionalProperties: false,
    },
  },
  disposicion: opcional({ type: 'string', enum: ['dispersa', 'compacta', 'aleatoria'] }),
  titulo: opcional(texto),
});

export const FIGURA_JSON_SCHEMA = {
  description:
    'Figura que acompaña al ítem. Inclúyela SOLO si la pregunta no se puede responder sin ella.',
  anyOf: [
    TRIANGULO, BARRAS, TABLA, LINEAS, PLANO, MONTAJE,
    CIRCUNFERENCIA, FIGURA_COMPUESTA, CIRCUITO, FUERZAS, PIRAMIDE, LINEA_TIEMPO,
    CIRCULAR, VENN, POLIGONO, CUERPO, CLADOGRAMA, PARTICULAS,
  ],
} as const;
