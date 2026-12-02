import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import helmet from 'helmet';
import { json, static as expressStatic } from 'express';
import { AppModule } from './app.module';
import { RequestIdMiddleware } from './common/middleware/request-id.middleware';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { ConfigService } from '@nestjs/config';
import * as path from 'path';
import { AuthUserMiddleware } from './common/middleware/auth-user.middleware';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);

  /* Behind Traefik the socket peer is the proxy, not the client. Trust
     one proxy hop so `req.ip` is the real client address — the throttler
     and the items rate-limiter key on it, and without this every request
     would share the proxy's single IP and the per-client limits would be
     meaningless. One hop, not `true`: trusting every hop lets a client
     forge `X-Forwarded-For` and pick its own bucket. */
  app.getHttpAdapter().getInstance().set('trust proxy', 1);
  const PORT = Number(config.get('PORT') || 3000);
  const BODY_LIMIT = config.get('BODY_LIMIT') || '1mb';
  const CORS_ORIGIN = config.get('CORS_ORIGIN') || '*';
  const MODEL = config.get('OPENAI_MODEL') || 'gpt-5-mini';

  /* Swagger is a map of every route, including the ones that spend money
     and the moderation surface. In production it is published to anyone;
     it belongs in development only. When it is off, the CSP no longer
     needs to allow the inline/eval script and the jsdelivr CDN that
     Swagger UI pulls in, so the two decisions are made together here. */
  const EXPONER_DOCS = (config.get('NODE_ENV') || 'development') !== 'production';

  if (EXPONER_DOCS) {
    const config_swagger = new DocumentBuilder()
      .setTitle('AICFES Item Generator API')
      .setDescription(
        'API para generar ítems de examen tipo ICFES usando inteligencia artificial. ' +
        'Soporta generación para múltiples áreas (MAT, LC, CN, SOC, ING) con validación estricta y trazabilidad.',
      )
      .setVersion('1.0.0')
      .addTag('Health', 'Estado del servidor')
      .addTag('Items', 'Generación y gestión de ítems de examen')
      .addTag('Dashboard', 'Dashboard, sesiones de estudio y misiones')
      .addTag('Auth', 'Registro y login básico')
      .addTag('TimeTrial', 'Modo contrarreloj')
      .addTag('Feedback', 'Retroalimentación IA personalizada')
      .addTag('Debug', 'Endpoints auxiliares para debugging/admin')
      .setContact('AICFES', 'https://aicfes.deviego.xyz', 'diego.rm.dev@gmail.com')
      .setLicense('Proprietary — all rights reserved', 'https://github.com/diegowritescode/aicfes-backend/blob/main/LICENSE')
      .build();
    const document = SwaggerModule.createDocument(app, config_swagger);
    SwaggerModule.setup('docs', app, document);
  }

  app.setGlobalPrefix('api', {
    exclude: ['docs', 'docs-json'],
  });

  /* The relaxed script sources exist only for Swagger UI. With docs off
     the API serves no inline script of its own, so the policy tightens
     to 'self' and the SVG figures served here cannot carry inline
     script either. (The web client has its own strict CSP in nginx.) */
  const scriptSrc = EXPONER_DOCS
    ? ["'self'", 'https://cdn.jsdelivr.net', "'unsafe-inline'", "'unsafe-eval'"]
    : ["'self'"];

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          baseUri: ["'self'"],
          fontSrc: ["'self'", 'https:', 'data:'],
          formAction: ["'self'"],
          frameAncestors: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          objectSrc: ["'none'"],
          scriptSrc,
          scriptSrcAttr: ["'none'"],
          styleSrc: ["'self'", 'https:', "'unsafe-inline'"],
          upgradeInsecureRequests: [],
        },
      },
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: false,
    }),
  );
  app.use(json({ limit: BODY_LIMIT }));
  const corsOrigins = CORS_ORIGIN.split(',').map((origin) => origin.trim());
  const allowAllOrigins = corsOrigins.includes('*');

  app.enableCors({
    origin: allowAllOrigins
      ? true
      : (origin, callback) => {
          if (!origin || corsOrigins.includes(origin)) {
            callback(null, true);
            return;
          }
          callback(null, false);
        },
    credentials: true,
  });

  // Servir archivos estáticos ANTES del request middleware y prefix global
  const publicPath = path.join(__dirname, '..', 'public');
  app.use(expressStatic(publicPath));
  const expressApp = app.getHttpAdapter().getInstance();
  if (EXPONER_DOCS) {
    expressApp.get('/api/docs', (_req, res) => res.redirect('/docs'));
    expressApp.get('/api/docs-json', (_req, res) => res.redirect('/docs-json'));
  }

  app.use(AuthUserMiddleware);
  app.use(RequestIdMiddleware);
  app.useGlobalFilters(new AllExceptionsFilter());

  await app.listen(PORT);
  console.log(`\n🚀 Server running on port ${PORT} (model=${MODEL})`);
  console.log(`📚 API Docs: http://localhost:${PORT}/api/docs`);
  console.log(`🖥️  UI: http://localhost:${PORT}\n`);
}

bootstrap();
