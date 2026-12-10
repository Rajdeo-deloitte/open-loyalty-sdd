import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { REQUIRED_ROLES } from './roles.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(REQUIRED_ROLES, [
      context.getHandler(),
      context.getClass(),
    ]) ?? [];
    const request = context.switchToHttp().getRequest<Request>();
    const roles = request.user?.roles ?? [];
    if (!required.some((role) => roles.includes(role))) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'The caller is not allowed to perform this operation' });
    }
    return true;
  }
}
