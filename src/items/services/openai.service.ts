import { Injectable, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import { CostosService, type Operacion } from '../../calidad/costos.service';

export interface StructuredRequest {
  /** What this request was for, so cost can be attributed. */
  readonly operacion?: Operacion;
  /** Whose request it was; omitted for background work. */
  readonly userId?: string | null;
  /** The JSON Schema the reply must satisfy. */
  readonly schema: Record<string, unknown>;
  /** A name for the schema, required by the API. */
  readonly schemaName: string;
  readonly temperature?: number;
  /**
   * Reasoning effort for this one request, overriding the configured
   * default. Used to spend more reasoning where it pays — a hard item
   * the model has to solve correctly to label — without slowing the
   * easy ones. Ignored for models that do not reason.
   */
  readonly esfuerzo?: 'low' | 'medium' | 'high';
}

@Injectable()
export class OpenaiService {
  private readonly log = new Logger(OpenaiService.name);
  private client: OpenAI;

  constructor(
    private config: ConfigService,
    private readonly costos: CostosService,
  ) {
    const key = this.config.get<string>('OPENAI_API_KEY');
    if (!key) throw new Error('OPENAI_API_KEY not set');
    const timeoutMs = Number(this.config.get('OPENAI_TIMEOUT_MS') || 180000);
    this.client = new OpenAI({ apiKey: key, timeout: timeoutMs });
  }

  /**
   * Free-form text. Kept for the feedback path, which reads as prose.
   */
  async createResponse(
    messages: Array<{ role: 'developer' | 'user'; content: string }>,
    overrideModel?: string,
    /** Whose request this is. Without it the spend has no owner, and a
     *  per-user quota reading unowned rows always sees zero. */
    userId?: string | null,
    operacion: Operacion = 'retroalimentacion',
  ): Promise<string> {
    const model = overrideModel || this.config.get('OPENAI_MODEL') || 'gpt-5-mini';
    try {
      const resp = await this.client.responses.create({
        model,
        input: messages.map((m) => ({
          role: m.role === 'developer' ? ('system' as const) : ('user' as const),
          content: m.content,
        })),
        // Mismo criterio que en createStructured: fijar el razonamiento
        // bajo para los modelos que lo aceptan, omitirlo para el resto.
        ...(this.modeloRazona(model)
          ? { reasoning: { effort: this.esfuerzoRazonamiento() } }
          : {}),
      } as Parameters<typeof this.client.responses.create>[0]);
      this.registrar(operacion, model, resp, userId);
      return (resp as { output_text?: string }).output_text ?? '';
    } catch (error) {
      // The provider's message says which limit or key failed; losing it
      // turns every failure into the same unactionable 500.
      const detail = error instanceof Error ? error.message : String(error);
      this.log.error(`OpenAI request failed: ${detail}`);
      this.registrarFallo(operacion, model, error, userId);
      throw new HttpException(
        `OpenAI request failed: ${detail}`,
        HttpStatus.BAD_GATEWAY,
      );
    }
  }

  /** Records a request's cost, never letting that failure surface. */
  private registrar(
    operacion: Operacion,
    modelo: string,
    resp: unknown,
    userId?: string | null,
  ): void {
    const usage = (resp as { usage?: { input_tokens?: number; output_tokens?: number } }).usage;
    void this.costos.registrar({
      userId: userId ?? null,
      operacion,
      modelo,
      tokensEntrada: usage?.input_tokens ?? 0,
      tokensSalida: usage?.output_tokens ?? 0,
      exito: true,
    });
  }

  /**
   * Records a failed attempt, marked `exito: false`.
   *
   * A provider error after the input was sent still costs input tokens,
   * and a learner forcing repeated parse failures is a cheap denial-of-
   * wallet that left no trace, because the cost row was written only on
   * success. The error rarely carries usage, so the token counts are
   * what the error gives or zero — the value is the row's existence and
   * its `exito: false`, so a burst of failures is visible as itself and
   * not mistaken for nothing happening.
   */
  private registrarFallo(
    operacion: Operacion,
    modelo: string,
    error: unknown,
    userId?: string | null,
  ): void {
    const usage = (error as { usage?: { input_tokens?: number; output_tokens?: number } })?.usage;
    void this.costos.registrar({
      userId: userId ?? null,
      operacion,
      modelo,
      tokensEntrada: usage?.input_tokens ?? 0,
      tokensSalida: usage?.output_tokens ?? 0,
      exito: false,
    });
  }

  /**
   * A reply the API constrains to a JSON Schema.
   *
   * This is what removes the recovery work downstream: the model cannot
   * return a markdown fence, prose around the object, or a missing field,
   * because generation itself is constrained to the schema.
   */
  /* Los modelos que aceptan el parámetro `reasoning`: la familia gpt-5 y
     los de razonamiento o1/o3/o4. Para cualquier otro (p.ej. gpt-4o) el
     parámetro es inválido y la llamada fallaría, así que se omite. */
  private modeloRazona(model: string): boolean {
    return /^(gpt-5|o1|o3|o4)/.test(model);
  }

  private esfuerzoRazonamiento(
    override?: 'low' | 'medium' | 'high',
  ): 'low' | 'medium' | 'high' {
    // A per-request override wins over the configured default, so a hard
    // item can ask for more reasoning without changing the floor for
    // every other call.
    return override ?? this.config.get('OPENAI_REASONING_EFFORT') ?? 'low';
  }

  async createStructured<T>(
    messages: Array<{ role: 'developer' | 'user'; content: string }>,
    request: StructuredRequest,
    overrideModel?: string,
    userId?: string | null,
  ): Promise<T> {
    const model = overrideModel || this.config.get('OPENAI_MODEL') || 'gpt-5-mini';

    try {
      const resp = await this.client.responses.create({
        model,
        input: messages.map((m) => ({
          role: m.role === 'developer' ? ('system' as const) : ('user' as const),
          content: m.content,
        })),
        /* Fijar el esfuerzo de razonamiento, si el modelo es de los que
           razonan (gpt-5*, o1/o3/o4). Sin esto, gpt-5-mini razona por
           defecto y añade decenas de segundos por llamada; un ítem de
           opción múltiple no lo necesita. El parámetro solo es válido en
           esos modelos, así que se omite para cualquier otro. */
        ...(this.modeloRazona(model)
          ? { reasoning: { effort: this.esfuerzoRazonamiento(request.esfuerzo) } }
          : {}),
        text: {
          format: {
            type: 'json_schema',
            name: request.schemaName,
            schema: request.schema as Record<string, unknown>,
            strict: true,
          },
        },
      } as Parameters<typeof this.client.responses.create>[0]);

      const text = (resp as { output_text?: string }).output_text;
      if (!text) {
        throw new Error('the model returned an empty response');
      }

      this.registrar(request.operacion ?? 'generar', model, resp, userId);

      // Under strict mode this parse cannot fail on shape, only on a
      // refusal or a truncated reply, both of which are worth surfacing.
      return JSON.parse(text) as T;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      this.log.error(`Structured request failed: ${detail}`);
      this.registrarFallo(request.operacion ?? 'generar', model, error, userId);
      throw new HttpException(
        `OpenAI structured request failed: ${detail}`,
        HttpStatus.BAD_GATEWAY,
      );
    }
  }
}

export default OpenaiService;
