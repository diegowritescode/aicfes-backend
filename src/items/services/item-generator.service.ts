import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { PromptLoaderService } from './prompt-loader.service';
import { OpenaiService } from './openai.service';
import { NormalizerService } from './normalizer.service';
import { ValidatorsService } from './validators.service';
import { AnswerVerifierService } from './answer-verifier.service';
import { ItemBankService } from './item-bank.service';
import { ReferenciaService } from './referencia.service';
import { ITEMS_JSON_SCHEMA } from '../schemas/item.json-schema';
import { ItemSchema } from '../schemas/item.schema';
import { GRUPO_JSON_SCHEMA } from '../schemas/grupo.json-schema';
import { GrupoSchema, type Estimulo } from '../schemas/grupo.schema';
import type { FiguraSpec } from '../../figuras/types';
import { z } from 'zod';
import { ConfigService } from '@nestjs/config';

/**
 * Servicio de generación de ítems ICFES
 * Orquesta: prompts → OpenAI → normalización → validación → retorno
 */
@Injectable()
export class ItemGeneratorService {
  constructor(
    private promptLoader: PromptLoaderService,
    private openai: OpenaiService,
    private normalizer: NormalizerService,
    private validators: ValidatorsService,
    private verifier: AnswerVerifierService,
    private bank: ItemBankService,
    private referencia: ReferenciaService,
    private config: ConfigService
  ) {}

  /**
   * Randomiza la posición de la respuesta correcta en las opciones
   * Reorganiza opciones, respuesta_correcta, distractores y explicaciones
   */
  private randomizeCorrectAnswerPosition(item: any): any {
    const positions = ['A', 'B', 'C', 'D'];
    // Seleccionar posición aleatoria para la respuesta correcta (0-3)
    const randomIndex = Math.floor(Math.random() * 4);
    const newCorrectPosition = positions[randomIndex];

    // Si ya está en la posición aleatoria, no hacer nada
    if (item.respuesta_correcta === newCorrectPosition) {
      return item;
    }

    // Mapeo: vieja posición → nueva posición
    const mapping: Record<string, string> = {};
    const oldPositions = [...positions];
    const newPositions = [...positions];

    // Reordenar: mover respuesta correcta a newCorrectPosition
    const oldCorrectPos = item.respuesta_correcta;
    const indexOfNew = newPositions.indexOf(newCorrectPosition);
    const indexOfOld = oldPositions.indexOf(oldCorrectPos);

    // Swap: posición vieja de correcta ↔ nueva posición de correcta
    [newPositions[indexOfOld], newPositions[indexOfNew]] = [newPositions[indexOfNew], newPositions[indexOfOld]];

    // Construir mapeo: newPositions[i] es donde va oldPositions[i]
    for (let i = 0; i < 4; i++) {
      mapping[oldPositions[i]] = newPositions[i];
    }

    // Crear nuevas opciones reordenadas
    const newOpciones: Record<string, string> = {};
    const newDistractores: Record<string, string> = {};
    const newExplicaciones: Record<string, string> = {};

    for (const oldPos of positions) {
      const newPos = mapping[oldPos];
      newOpciones[newPos] = item.opciones[oldPos];
      newDistractores[newPos] = item.distractores[oldPos];
      newExplicaciones[newPos] = item.explicaciones[oldPos];
    }

    return {
      ...item,
      opciones: newOpciones,
      respuesta_correcta: newCorrectPosition,
      distractores: newDistractores,
      explicaciones: newExplicaciones,
    };
  }

  private getCorrectiveMessageForValidation(errors: string[]): string {
    // Si los errores son sobre "Plantilla muy corta"
    if (errors[0] && errors[0].includes('Plantilla muy corta')) {
      return `ERROR CRÍTICO: La propiedad "plantilla" es INVÁLIDA.
LA PLANTILLA DEBE SER UN NOMBRE DESCRIPTIVO DE MÍNIMO 3 CARACTERES.
Ejemplos válidos: "suma simple", "problemas con context", "conversiones", "multiplicacion basica", etc.
NO devuelvas plantilla vacía ni "string" ni "plantilla sugerida".
Devuelve plantillas DESCRIPTIVAS de mínimo 3 caracteres.`;
    }
    
    // Si los errores son sobre tipos de distractores, dar mensaje específico
    if (errors[0] && errors[0].includes('tipo') && errors[0].includes('no permitido')) {
      return `ERROR: Tipos de distractores incorrectos. 
Los tipos deben coincidir EXACTAMENTE con los permitidos para el área.
Revisa el mensaje de error anterior y usa SOLO los tipos listados como "Permitidos".
Cada opción (A, B, C, D) debe tener UN SOLO tipo de distractor.`;
    }
    
    // Si son errores de opciones muy cortas
    if (errors[0] && errors[0].includes('muy corta')) {
      return `ERROR: Opciones MUY CORTAS.
CADA opción (A, B, C, D) DEBE tener MÍNIMO 5 caracteres significativos.
Las opciones deben ser frases o valores completos, no palabras sueltas.
Ejemplo correcto: "El valor de x es 15" (más de 5 caracteres).`;
    }

    // Mensaje genérico de validación
    return `Tu salida anterior no pasó validación.
Devuelve JSON VÁLIDO con EXACTAMENTE el esquema requerido.
Revisa los tipos de distractores y las longitudes de opciones.
Si n=1 devuelve objeto, si n>1 devuelve array de n objetos.`;
  }

  /**
   * Genera ítems ICFES y retorna salida normalizada
   * @param params Parámetros: area, dificultad, tema?, plantilla?, n
   * @param requestId ID de request para logging
   * @returns {items: Item[], rawModelOutput: string, parseStatus: 'OK'|'FAIL', parseError?: string}
   */
  async generate(
    params: { area: string; dificultad: string; tema?: string; plantilla?: string; n: number },
    requestId?: string,
    /** Whose request this is, so the spend lands on their quota. */
    userId?: string | null,
  ): Promise<{
    items: any[];
    rawModelOutput: string;
    parseStatus: 'OK' | 'FAIL';
    parseError?: string;
  }> {
    const { area, dificultad, tema, plantilla, n } = params;
    const maxRetries = 1; // Solo 1 reintento como se especifica

    const developer = await this.promptLoader.loadDeveloper(area);
    const template = await this.promptLoader.loadUserTemplate(area);
    const userPrompt = this.promptLoader.fillUserTemplate(template, {
      AREA: area,
      DIFICULTAD: dificultad,
      TEMA: tema,
      PLANTILLA: plantilla,
      N: n,
    });

    // Real items from the official booklets, shown before the request.
    // Without them the model writes from its training memory, which is
    // the same memory any competitor has; the booklets are not.
    const ejemplos = await this.referencia.ejemplosPara({ area, tema, plantilla });
    const bloqueEjemplos = this.referencia.formatearEjemplos(ejemplos);
    if (ejemplos.length > 0) {
      console.log(`[${requestId}] ${ejemplos.length} ítems oficiales como referencia`);
    }

    let messages: Array<{ role: 'developer' | 'user'; content: string }> = [
      { role: 'developer', content: developer },
      ...(bloqueEjemplos ? [{ role: 'user' as const, content: bloqueEjemplos }] : []),
      { role: 'user', content: userPrompt },
    ];

    let lastRawOutput = '';
    let lastParseError = '';

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        console.log(`[${requestId}] Attempt ${attempt + 1}/${maxRetries + 1}: calling OpenAI`);

        // Constrained to the item schema: the model cannot return a
        // markdown fence, prose around the object, or a missing field.
        const structured = await this.openai.createStructured<{ items: unknown[] }>(
          messages,
          { schema: ITEMS_JSON_SCHEMA as unknown as Record<string, unknown>, schemaName: 'items_icfes' },
          undefined,
          userId,
        );
        const respText = JSON.stringify(structured);
        lastRawOutput = respText;

        console.log(`[${requestId}] Raw output length: ${respText.length} chars`);

        // 1. Normalizar salida del modelo
        let normalized: any;
        try {
          normalized = this.normalizer.normalize(respText);
        } catch (normErr) {
          lastParseError = `Normalization failed: ${normErr.message}`;
          console.warn(`[${requestId}] ${lastParseError}`);
          if (attempt >= maxRetries) {
            return {
              items: [],
              rawModelOutput: respText,
              parseStatus: 'FAIL',
              parseError: lastParseError,
            };
          }
          // Reintento
          const msg = `Tu salida anterior no es JSON válido.
Devuelve SOLO JSON válido sin texto adicional.
${normErr.message}`;
          messages.push({ role: 'user', content: msg });
          continue;
        }

        // Asegurar que es array
        const candidates = Array.isArray(normalized) ? normalized : [normalized];

        // 2. Validar cada ítem
        const validatedItems: any[] = [];
        const validationErrors: string[] = [];

        for (let i = 0; i < candidates.length; i++) {
          const item = candidates[i];

          try {
            // Recortar campos largos
            const trimmed = this.normalizer.trimFieldLengths(item);

            // Validar schema básico
            const validated = ItemSchema.parse(trimmed);

            // Validar distractores por área
            const distRes = this.validators.validateDistractorsByArea(area, validated.distractores);
            if (!distRes.valid) {
              throw new Error(`Distractores inválidos para ${area}: ${distRes.errors.join('; ')}`);
            }

            // Validar que respuesta correcta esté marcada como "correcta"
            const correctRes = this.validators.validateCorrectAnswerType(
              validated.respuesta_correcta,
              validated.distractores
            );
            if (!correctRes.valid) {
              throw new Error(correctRes.error);
            }

            // Validar que opciones y distractores coincidan
            const matchRes = this.validators.validateOpcionesDistractoresMatch(
              validated.opciones,
              validated.distractores
            );
            if (!matchRes.valid) {
              throw new Error(matchRes.error);
            }

            // Rejected before verification, which costs a request: an
            // item already in the bank is not worth checking again.
            const duplicate = await this.bank.findDuplicate(validated);
            if (duplicate) {
              throw new Error(`duplicado: ${duplicate.reason}`);
            }

            // Structural checks only prove the item is self-consistent.
            // Solving it independently is what catches an answer that is
            // confidently wrong.
            const verification = await this.verifier.verify(validated, userId);
            if (!verification.accepted) {
              throw new Error(`verificación: ${verification.reason}`);
            }

            validatedItems.push(validated);
          } catch (itemErr) {
            validationErrors.push(`Ítem ${i}: ${itemErr.message}`);
          }
        }

        // Diagnostic: always report the per-attempt breakdown — how many
        // the model returned, how many survived, and why the rest were
        // dropped. Without this the reasons are only logged when every
        // item fails, so a 5-asked-1-delivered run (the common one)
        // discards its reasons silently. Grouped by cause so a pattern
        // — all duplicates, all verifier rejections — is visible at a
        // glance rather than reconstructed from five separate lines.
        {
          const causa = (m: string) =>
            /duplicad/i.test(m) ? 'duplicado'
            : /verificaci/i.test(m) ? 'verificador'
            : /Distractores|correcta|opciones/i.test(m) ? 'distractores'
            : 'schema/otro';
          const conteo: Record<string, number> = {};
          for (const e of validationErrors) conteo[causa(e)] = (conteo[causa(e)] ?? 0) + 1;
          console.log(
            `[${requestId}] intento ${attempt + 1}: modelo=${candidates.length} pasaron=${validatedItems.length} descartados=${validationErrors.length} ${JSON.stringify(conteo)}`,
          );
          if (validationErrors.length) {
            console.log(`[${requestId}] razones: ${validationErrors.join(' | ')}`);
          }
        }

        // 3. Verificar cantidad de ítems válidos
        if (validatedItems.length === 0) {
          lastParseError = `No items passed validation: ${validationErrors.join('; ')}`;
          console.warn(`[${requestId}] ${lastParseError}`);
          if (attempt >= maxRetries) {
            return {
              items: [],
              rawModelOutput: respText,
              parseStatus: 'FAIL',
              parseError: lastParseError,
            };
          }
          const msg = this.getCorrectiveMessageForValidation(validationErrors);
          messages.push({ role: 'user', content: msg });
          continue;
        }

        // 4. Verificar que tenemos exactamente n ítems
        if (validatedItems.length !== n) {
          lastParseError = `Expected ${n} items but got ${validatedItems.length}`;
          console.warn(`[${requestId}] ${lastParseError}`);
          if (attempt >= maxRetries) {
            /* Hand back what did pass rather than nothing.

               Asking for three and getting two is the normal outcome
               when an item is a duplicate of one already in the bank,
               or when the cross-model verifier refuses to confirm its
               answer — both are the quality checks working. Throwing
               away the two good items in that case means the learner
               is told "no se pudo generar" while we have already paid
               for, and verified, two perfectly usable questions.

               The caller is told how many it actually got; a practice
               session of two questions is worth far more than an
               error. */
            console.log(
              `[${requestId}] Devolviendo ${validatedItems.length} de ${n} ítems pedidos`,
            );
            const parciales = validatedItems.map((item) =>
              this.randomizeCorrectAnswerPosition(item),
            );
            return {
              items: parciales,
              rawModelOutput: respText,
              parseStatus: 'OK',
              parseError: `Se pidieron ${n} ítems y se entregaron ${validatedItems.length}.`,
            };
          }
          // Reintento con mensaje correctivo DETALLADO
          const correctiveMsg = `ERROR CRÍTICO: Se solicitaron EXACTAMENTE ${n} ítems pero solo generaste ${validatedItems.length}.

INSTRUCCIÓN ABSOLUTA: Debe haber EXACTAMENTE ${n} objetos JSON en el array.

CONTEO OBLIGATORIO:
- Ítem 1 de ${n}: {...}
- Ítem 2 de ${n}: {...}
${n > 2 ? `- Ítem 3 de ${n}: {...}` : ''}
${n > 3 ? `- Ítem 4 de ${n}: {...}` : ''}
${n > 4 ? `- Ítem 5 de ${n}: {...}` : ''}
${n > 5 ? `- ... hasta Ítem ${n} de ${n}: {...}` : ''}

Devuelve UN ARRAY JSON con EXACTAMENTE ${n} objetos.
Cada objeto tiene las 10 propiedades: area, dificultad, plantilla, contexto, pregunta, opciones, respuesta_correcta, justificacion, tags, distractores, explicaciones.
NO devuelvas wrapper {"items": ...}. Solo el array.`;
          messages.push({ role: 'user', content: correctiveMsg });
          continue;
        }

        console.log(`[${requestId}] Successfully validated ${validatedItems.length} items`);
        
        // 5. Randomizar posición de respuesta correcta en cada ítem
        const randomizedItems = validatedItems.map((item) => this.randomizeCorrectAnswerPosition(item));

        return {
          items: randomizedItems,
          rawModelOutput: respText,
          parseStatus: 'OK',
        };
      } catch (err) {
        lastParseError = err.message || 'Unknown error';
        console.warn(`[${requestId}] Error on attempt ${attempt + 1}:`, lastParseError);

        if (attempt >= maxRetries) {
          return {
            items: [],
            rawModelOutput: lastRawOutput,
            parseStatus: 'FAIL',
            parseError: lastParseError,
          };
        }

        // Agregar mensaje correctivo y reintentar
        const msg = this.getCorrectiveMessageForValidation([lastParseError]);
        messages.push({ role: 'user', content: msg });
      }
    }

    // Nunca debería llegar aquí
    return {
      items: [],
      rawModelOutput: lastRawOutput,
      parseStatus: 'FAIL',
      parseError: 'Unknown error: exhausted retries',
    };
  }

  /**
   * Generates a group of questions that share one stimulus (ADR 0038).
   *
   * A sibling of `generate`, not a replacement: the single-item path is
   * untouched. The questions are produced in one model call because
   * they have to agree with each other and with the shared text —
   * generating them separately is how they drift apart. Each question is
   * then verified the same way a lone item is, but the verifier is given
   * the stimulus as part of the context, exactly what the learner sees.
   *
   * The whole group is atomic: if fewer than two questions survive
   * validation and verification, the group is rejected rather than
   * stored, because a "group" of one is just an item that paid for a
   * passage it does not need. Returns the stimulus and the surviving
   * questions; the caller persists them with saveGroup.
   */
  async generateGroup(
    params: { area: string; dificultad: string; tema?: string; plantilla?: string; n: number },
    requestId?: string,
    userId?: string | null,
  ): Promise<{
    estimulo: Estimulo | null;
    items: any[];
    rawModelOutput: string;
    parseStatus: 'OK' | 'FAIL';
    parseError?: string;
  }> {
    const { area, dificultad, tema, plantilla, n } = params;
    const maxRetries = 1;

    const developer = await this.promptLoader.loadGrupoDeveloper(area);
    const template = await this.promptLoader.loadGrupoUserTemplate();
    const userPrompt = this.promptLoader.fillUserTemplate(template, {
      AREA: area,
      DIFICULTAD: dificultad,
      TEMA: tema,
      PLANTILLA: plantilla,
      N: n,
    });

    const ejemplos = await this.referencia.ejemplosPara({ area, tema, plantilla });
    const bloqueEjemplos = this.referencia.formatearEjemplos(ejemplos);

    const messages: Array<{ role: 'developer' | 'user'; content: string }> = [
      { role: 'developer', content: developer },
      ...(bloqueEjemplos ? [{ role: 'user' as const, content: bloqueEjemplos }] : []),
      { role: 'user', content: userPrompt },
    ];

    let lastRaw = '';
    let lastError = '';

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const structured = await this.openai.createStructured<{ estimulo: unknown; items: unknown[] }>(
          messages,
          { schema: GRUPO_JSON_SCHEMA as unknown as Record<string, unknown>, schemaName: 'grupo_icfes' },
          undefined,
          userId,
        );
        const respText = JSON.stringify(structured);
        lastRaw = respText;

        // The grouped shape as a whole: estimulo non-empty, 2..4 items,
        // one area. Field lengths are trimmed per item before parsing,
        // the same as the single path.
        const candidato = {
          estimulo: structured.estimulo,
          items: Array.isArray(structured.items)
            ? structured.items.map((it) => this.normalizer.trimFieldLengths(it))
            : structured.items,
        };

        const parsed = GrupoSchema.safeParse(candidato);
        if (!parsed.success) {
          lastError = `grupo inválido: ${parsed.error.issues.map((i) => i.message).join('; ')}`;
          if (attempt >= maxRetries) {
            return { estimulo: null, items: [], rawModelOutput: respText, parseStatus: 'FAIL', parseError: lastError };
          }
          messages.push({
            role: 'user',
            content: `Tu salida no cumple el esquema de grupo: ${lastError}. Devuelve un estímulo no vacío y entre 2 y 4 preguntas, todas de la misma área.`,
          });
          continue;
        }

        const estimulo = parsed.data.estimulo;
        const estimuloContexto = {
          texto: estimulo.texto ?? null,
          figura: (estimulo.figura ?? null) as FiguraSpec | null,
        };

        // Each question is checked the same way a lone item is —
        // per-area distractors, the correct option labelled "correcta",
        // options and distractors matching, not already in the bank —
        // and then solved independently WITH the stimulus in view.
        const aceptados: any[] = [];
        const errores: string[] = [];
        for (let i = 0; i < parsed.data.items.length; i++) {
          const item = parsed.data.items[i];
          try {
            const distRes = this.validators.validateDistractorsByArea(area, item.distractores);
            if (!distRes.valid) throw new Error(`distractores: ${distRes.errors.join('; ')}`);

            const correctRes = this.validators.validateCorrectAnswerType(item.respuesta_correcta, item.distractores);
            if (!correctRes.valid) throw new Error(correctRes.error);

            const matchRes = this.validators.validateOpcionesDistractoresMatch(item.opciones, item.distractores);
            if (!matchRes.valid) throw new Error(matchRes.error);

            const duplicate = await this.bank.findDuplicate(item);
            if (duplicate) throw new Error(`duplicado: ${duplicate.reason}`);

            const verification = await this.verifier.verify(item, userId, estimuloContexto);
            if (!verification.accepted) throw new Error(`verificación: ${verification.reason}`);

            aceptados.push(item);
          } catch (itemErr) {
            errores.push(`Pregunta ${i}: ${itemErr.message}`);
          }
        }

        // A group needs at least two questions to be a group. One
        // surviving question is not stored as a group: it would be a
        // stimulus read by a single item, which is just a heavier item.
        if (aceptados.length < 2) {
          lastError = `Un grupo necesita al menos 2 preguntas válidas; sobrevivieron ${aceptados.length}. ${errores.join('; ')}`;
          if (attempt >= maxRetries) {
            return { estimulo: null, items: [], rawModelOutput: respText, parseStatus: 'FAIL', parseError: lastError };
          }
          messages.push({
            role: 'user',
            content: `Solo ${aceptados.length} de las preguntas pasaron validación. Genera de nuevo el grupo: ${n} preguntas distintas, todas correctas y coherentes con el estímulo.`,
          });
          continue;
        }

        const randomizados = aceptados.map((item) => this.randomizeCorrectAnswerPosition(item));
        const parcial = randomizados.length !== n;
        return {
          estimulo,
          items: randomizados,
          rawModelOutput: respText,
          parseStatus: 'OK',
          parseError: parcial ? `Se pidieron ${n} preguntas y se entregaron ${randomizados.length}.` : undefined,
        };
      } catch (err) {
        lastError = err?.message || 'Unknown error';
        if (attempt >= maxRetries) {
          return { estimulo: null, items: [], rawModelOutput: lastRaw, parseStatus: 'FAIL', parseError: lastError };
        }
        messages.push({ role: 'user', content: `Error en la salida anterior: ${lastError}. Devuelve JSON válido con estimulo e items.` });
      }
    }

    return { estimulo: null, items: [], rawModelOutput: lastRaw, parseStatus: 'FAIL', parseError: 'exhausted retries' };
  }
}
