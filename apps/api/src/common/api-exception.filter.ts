import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request & { requestId?: string }>();
    const response = http.getResponse<Response>();
    const requestId = request.requestId ?? 'unknown';
    const status = exception instanceof HttpException
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;

    if (!(exception instanceof HttpException)) {
      this.logger.error(`Unhandled request error (${requestId})`, exception instanceof Error ? exception.stack : undefined);
    }

    const safeMessage = exception instanceof HttpException
      ? this.safeMessage(exception)
      : 'An unexpected error occurred';
    const errorCode = exception instanceof HttpException
      ? this.errorCode(exception, status)
      : 'INTERNAL_ERROR';

    response.status(status).json({
      error: {
        code: errorCode,
        message: safeMessage,
        requestId,
      },
    });
  }

  private safeMessage(exception: HttpException): string {
    const body = exception.getResponse();
    if (typeof body === 'string') return body;
    if (typeof body === 'object' && body !== null && 'message' in body) {
      const message = (body as { message?: unknown }).message;
      if (typeof message === 'string') return message;
      if (Array.isArray(message)) return message.join('; ');
    }
    return exception.message;
  }

  private errorCode(exception: HttpException, status: number): string {
    const body = exception.getResponse();
    if (typeof body === 'object' && body !== null && 'code' in body) {
      const code = (body as { code?: unknown }).code;
      if (typeof code === 'string') return code;
    }
    switch (status) {
      case HttpStatus.UNAUTHORIZED: return 'UNAUTHENTICATED';
      case HttpStatus.FORBIDDEN: return 'FORBIDDEN';
      case HttpStatus.NOT_FOUND: return 'NOT_FOUND';
      case HttpStatus.CONFLICT: return 'CONFLICT';
      case HttpStatus.UNPROCESSABLE_ENTITY: return 'BUSINESS_RULE_REJECTED';
      case HttpStatus.BAD_REQUEST: return 'INVALID_REQUEST';
      case HttpStatus.TOO_MANY_REQUESTS: return 'RATE_LIMITED';
      default: return exception instanceof HttpException && status < 500 ? 'REQUEST_REJECTED' : 'INTERNAL_ERROR';
    }
  }
}
