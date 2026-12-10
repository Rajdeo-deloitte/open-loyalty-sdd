import { UnauthorizedException } from '@nestjs/common';
import { Request } from 'express';
import { AuthenticatedPrincipal } from './principal';

export function currentPrincipal(request: Request): AuthenticatedPrincipal {
  if (!request.user) {
    throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'A valid access token is required' });
  }
  return request.user;
}
