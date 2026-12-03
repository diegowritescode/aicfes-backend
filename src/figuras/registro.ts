import type { FiguraSpec, PlantillaId, ValidacionFigura } from './types';
import { trianguloRectangulo } from './triangulo-rectangulo';
import { graficaBarras } from './grafica-barras';
import { tablaDatos } from './tabla-datos';
import { graficaLineas } from './grafica-lineas';
import { planoCartesiano } from './plano-cartesiano';
import { montajeExperimental } from './montaje-experimental';
import { circunferencia } from './circunferencia';
import { figuraCompuesta } from './figura-compuesta';
import { circuitoElectrico } from './circuito-electrico';
import { diagramaFuerzas } from './diagrama-fuerzas';
import { piramidePoblacional } from './piramide-poblacional';
import { lineaDeTiempo } from './linea-de-tiempo';
import { graficaCircular } from './grafica-circular';
import { diagramaVenn } from './diagrama-venn';
import { poligonoRegular } from './poligono-regular';
import { cuerpoGeometrico } from './cuerpo-geometrico';
import { cladograma } from './cladograma';
import { modeloParticulas } from './modelo-particulas';

/**
 * Every template, in one place.
 *
 * The model picks a name from here and supplies values; nothing else
 * can be asked for. Adding a template means adding one entry, and the
 * JSON Schema the model sees is generated from this map rather than
 * written beside it, so the two cannot drift apart.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const PLANTILLAS: Record<PlantillaId, any> = {
  trianguloRectangulo,
  graficaBarras,
  tablaDatos,
  graficaLineas,
  planoCartesiano,
  montajeExperimental,
  circunferencia,
  figuraCompuesta,
  circuitoElectrico,
  diagramaFuerzas,
  piramidePoblacional,
  lineaDeTiempo,
  graficaCircular,
  diagramaVenn,
  poligonoRegular,
  cuerpoGeometrico,
  cladograma,
  modeloParticulas,
};

export const IDS_PLANTILLA = Object.keys(PLANTILLAS) as PlantillaId[];

/** What each template is for, shown to the model so it can choose. */
export const DESCRIPCIONES: Record<PlantillaId, string> = {
  trianguloRectangulo:
    'Triángulo rectángulo con sus lados rotulados. Sirve para escaleras apoyadas, rampas, sombras, cables tensados y cualquier pregunta de ángulos o Pitágoras.',
  graficaBarras: 'Gráfica de barras con ejes rotulados, para comparar cantidades entre categorías.',
  tablaDatos: 'Tabla de datos con encabezados y filas, para presentar mediciones o registros.',
  graficaLineas:
    'Gráfica de líneas, para mostrar cómo cambia una magnitud. Acepta una serie de puntos o una tendencia con nombre.',
  planoCartesiano: 'Plano cartesiano con puntos, rectas o parábolas sobre una cuadrícula rotulada.',
  montajeExperimental:
    'Montaje de laboratorio: varios recipientes con su contenido y la condición de cada uno, para comparar tratamientos.',
  circunferencia:
    'Circunferencia con un elemento marcado: radio, diámetro, cuerda o un ángulo central con su arco. Para área, perímetro, longitud de arco y ángulos.',
  figuraCompuesta:
    'Rectángulo con una figura más simple (círculo, triángulo, rectángulo o semicírculo) recortada o marcada dentro, y una región sombreada. Para áreas de regiones compuestas.',
  circuitoElectrico:
    'Circuito de corriente continua: una fuente y varias resistencias o bombillos en serie o en paralelo. Para preguntas de corriente y voltaje.',
  diagramaFuerzas:
    'Diagrama de cuerpo libre: un cuerpo con vectores de fuerza rotulados (peso, normal, fricción, tensión, fuerza aplicada). Para equilibrio y dinámica.',
  piramidePoblacional:
    'Pirámide poblacional: bandas de edad con hombres a la izquierda y mujeres a la derecha, para leer la estructura por edades de una población.',
  lineaDeTiempo:
    'Línea de tiempo: eventos fechados ubicados sobre un eje en proporción a cuándo ocurrieron, para ordenarlos y comparar los periodos entre ellos.',
  graficaCircular:
    'Gráfica circular o de pastel: un círculo dividido en sectores proporcionales, cada uno con su etiqueta y porcentaje. Para repartos, participaciones y preguntas de estadística sobre partes de un todo.',
  diagramaVenn:
    'Diagrama de Venn de 2 o 3 conjuntos con el conteo de cada región (solo A, solo B, intersección, fuera). Para problemas de conjuntos y de conteo (quiénes practican ambos, ninguno, los tres).',
  poligonoRegular:
    'Polígono regular de 3 a 12 lados, opcionalmente inscrito en una circunferencia, con su radio, lado o ángulo interior marcado. Para suma de ángulos, apotema y figuras inscritas.',
  cuerpoGeometrico:
    'Cuerpo geométrico en perspectiva (cilindro, cono, esfera, cubo o prisma rectangular) con sus dimensiones rotuladas. Para volumen y área superficial.',
  cladograma:
    'Cladograma o árbol filogenético: ramas que se bifurcan con los taxones en las hojas, leído de ancestral a reciente. Para preguntas de clasificación y ancestro común.',
  modeloParticulas:
    'Modelo de partículas: un recipiente con círculos de colores según su cantidad y disposición (dispersa como gas, compacta como sólido, mezclada como líquido o mezcla). Para estados de la materia, mezclas y composición.',
};

export function existePlantilla(id: string): id is PlantillaId {
  return Object.prototype.hasOwnProperty.call(PLANTILLAS, id);
}

/**
 * Checks a spec before anything is stored. A figure whose parameters
 * do not describe a real drawing is rejected like a wrong answer is:
 * the question would be unanswerable either way.
 */
export function validarFigura(spec: unknown): ValidacionFigura {
  const s = spec as Partial<FiguraSpec> | null;
  if (!s || typeof s !== 'object') {
    return { valida: false, error: 'la figura debe ser un objeto' };
  }
  if (typeof s.plantilla !== 'string' || !existePlantilla(s.plantilla)) {
    return {
      valida: false,
      error: `plantilla desconocida: ${String(s.plantilla)}. Disponibles: ${IDS_PLANTILLA.join(', ')}`,
    };
  }
  return PLANTILLAS[s.plantilla].validar(s.parametros);
}

/** Draws a spec that has already passed validation. */
export function dibujarFigura(spec: FiguraSpec): string {
  const plantilla = PLANTILLAS[spec.plantilla];
  if (!plantilla) throw new Error(`plantilla desconocida: ${spec.plantilla}`);
  return plantilla.dibujar(spec.parametros);
}

/** The text alternative, for a learner using a screen reader. */
export function describirFigura(spec: FiguraSpec): string {
  const plantilla = PLANTILLAS[spec.plantilla];
  if (!plantilla) return '';
  return spec.alt ?? plantilla.describir(spec.parametros);
}

