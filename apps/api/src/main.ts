import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import { AppModule } from './app.module';
import { ApiExceptionFilter } from './common/api-exception.filter';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.setGlobalPrefix('api/v1');
  app.enableCors({
    origin: (process.env.CORS_ORIGIN ?? 'http://localhost:3000').split(','),
    credentials: true,
  });
  app.use((request: { headers: Record<string, string | string[] | undefined>; requestId?: string }, response: { setHeader: (name: string, value: string) => void }, next: () => void) => {
    const suppliedId = request.headers['x-request-id'];
    const requestId = typeof suppliedId === 'string' && /^[a-zA-Z0-9._-]{1,100}$/.test(suppliedId)
      ? suppliedId
      : randomUUID();
    request.requestId = requestId;
    response.setHeader('x-request-id', requestId);
    next();
  });
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: false },
  }));
  app.useGlobalFilters(new ApiExceptionFilter());
  const openApi = new DocumentBuilder()
    .setTitle('OpenLoyalty API')
    .setDescription('Program-scoped loyalty, ledger, rewards, and voucher API')
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, openApi));
  const port = Number(process.env.PORT ?? 4000);
  await app.listen(port, '0.0.0.0');
  app.getHttpAdapter().getInstance().set('trust proxy', false);
  console.log(`OpenLoyalty API listening on http://localhost:${port}`);
}

void bootstrap();
