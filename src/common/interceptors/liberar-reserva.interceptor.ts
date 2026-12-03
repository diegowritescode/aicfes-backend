import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { finalize } from 'rxjs/operators';
import { CuotaService } from '../../calidad/cuota.service';

/**
 * Releases the quota reservation CuotaGuard placed, once the request is
 * done — whether it succeeded or threw.
 *
 * The reservation is a hold written before the model was called so
 * concurrent requests see each other's intent. Once the request
 * finishes, the real cost has been recorded (or there is none, because
 * it failed), and the hold is no longer needed. Releasing it here, in
 * `finalize`, covers both the success and the error path. If this never
 * runs — the process dies mid-request — the reservation falls out of the
 * quota on its own after RESERVA_TTL_MS, so a crash cannot lock a learner
 * out, it only delays their next request by a few minutes.
 */
@Injectable()
export class LiberarReservaInterceptor implements NestInterceptor {
  constructor(private readonly cuota: CuotaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest();
    return next.handle().pipe(
      finalize(() => {
        const reservaId = req?.reservaCuotaId;
        if (reservaId) {
          /* Fire and forget: releasing a hold must never delay or fail
             the response the learner already has. A failed release
             expires by TTL. */
          void this.cuota.liberarReserva(reservaId);
        }
      }),
    );
  }
}
