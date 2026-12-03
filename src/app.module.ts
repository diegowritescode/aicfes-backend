import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { ConfigModule } from '@nestjs/config';
import { CalidadModule } from './calidad/calidad.module';
import { LiberarReservaInterceptor } from './common/interceptors/liberar-reserva.interceptor';
import { HealthModule } from './health/health.module';
import { FigurasModule } from './figuras/figuras.module';
import { SimulacroModule } from './simulacro/simulacro.module';
import { ItemsModule } from './items/items.module';
import { PersistenceModule } from './persistence/persistence.module';
import { validateEnv } from './config/env.validation';
import { DashboardModule } from './dashboard/dashboard.module';
import { AuthModule } from './auth/auth.module';
import { TimeTrialModule } from './time-trial/time-trial.module';
import { DuelosModule } from './duelos/duelos.module';
import { TutoriaModule } from './tutoria/tutoria.module';
import { InformeModule } from './informe/informe.module';
import { PushModule } from './push/push.module';
import { ScheduleModule } from '@nestjs/schedule';
import { FeedbackModule } from './feedback/feedback.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env', validate: validateEnv }),
    /* A global default ceiling on every route: 120 requests per minute
       per client. Routes that need a tighter bound set it with
       `@Throttle` (registration does, in AuthController), and the paid
       routes keep their own money-denominated CuotaGuard on top. The
       limiter keys on the client IP, which is why main.ts sets
       `trust proxy` — behind Traefik the socket peer is the proxy, and
       without that every user would share one bucket. */
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    CalidadModule,
    PersistenceModule,
    HealthModule,
    ItemsModule,
    SimulacroModule,
    FigurasModule,
    DashboardModule,
    AuthModule,
    TimeTrialModule,
    DuelosModule,
    TutoriaModule,
    FeedbackModule,
    InformeModule,
    PushModule,
    /* The hourly reminder sweep lives in PushModule and needs this. */
    ScheduleModule.forRoot(),
  ],
  providers: [
    /* Applies the throttler to every route by default. */
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    /* Releases the quota reservation CuotaGuard placed, on every route,
       once the request finishes. */
    { provide: APP_INTERCEPTOR, useClass: LiberarReservaInterceptor },
  ],
})
export class AppModule {}
